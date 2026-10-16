import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { SCENARIOS } from '../scenarios'
import { FORMATIONS, assignStations, formationOffsets, parseStations } from './formation'
import { LIMITS, SEP, clearance, resolveCollisions } from './movement'
import { ENERGY, WaypointMission, lineOfSight, linkQuality } from './models'
import { Simulation } from './sim'
import { OBSTACLES } from './world'

const run = (sim: Simulation, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.1) sim.update(0.1)
}

describe('formations', () => {
  it('produces n distinct stations, none on the leader, for every preset', () => {
    for (const { id } of FORMATIONS)
      for (let n = 1; n <= 7; n++) {
        const off = formationOffsets(id, n, 8, parseStations('-6,6; 6,6')!)
        expect(off).toHaveLength(n)
        for (let i = 0; i < n; i++) {
          expect(off[i].length()).toBeGreaterThan(2.9)
          for (let j = i + 1; j < n; j++) expect(off[i].distanceTo(off[j])).toBeGreaterThan(2.9)
        }
      }
  })

  it('parses custom stations and rejects bad input', () => {
    expect(parseStations('-6, 6; 6,6,2')).toEqual([new Vector3(-6, 0, 6), new Vector3(6, 2, 6)])
    expect(parseStations('')).toBeNull()
    expect(parseStations('1,1')).toBeNull() // on top of the leader
    expect(parseStations('abc,2')).toBeNull()
    expect(parseStations('100,0')).toBeNull()
  })

  it('assigns each UAV a unique station, nearest first', () => {
    const pos = [new Vector3(10, 0, 0), new Vector3(-10, 0, 0)]
    const st = [new Vector3(-9, 0, 0), new Vector3(9, 0, 0)]
    expect(assignStations(pos, st)).toEqual([1, 0])
  })
})

describe('movement', () => {
  it('escorts converge to their stations and stay separated', () => {
    const sim = new Simulation(SCENARIOS.swarm)
    sim.setFormation('ring')
    run(sim, 25)
    const s = sim.snapshot()
    expect(s.formationError!).toBeLessThan(0.5)
    expect(s.minSep!).toBeGreaterThanOrEqual(SEP.hard - 1e-6)
  })

  it('formation follows a moving leader without diverging', () => {
    const sim = new Simulation(SCENARIOS.swarm)
    sim.input.forward = 1
    run(sim, 4) // ~40 m north, still inside the open central area
    const L = sim.leader
    expect(Math.hypot(L.vel.x, L.vel.z)).toBeCloseTo(LIMITS.vMax, 0)
    expect(sim.snapshot().formationError!).toBeLessThan(3)
    for (const u of sim.drones) expect(Math.hypot(u.vel.x, u.vel.z)).toBeLessThanOrEqual(LIMITS.vBoost * 1.25 + 1e-6)
  })

  it('never lets a UAV inside an obstacle', () => {
    const b = OBSTACLES.find((o) => o.kind === 'block')!.box
    const sim = new Simulation(SCENARIOS.free)
    const u = sim.leader
    u.pos.copy(b.getCenter(new Vector3()))
    resolveCollisions(u)
    expect(b.containsPoint(u.pos)).toBe(false)
  })

  it('climb-over rule reports roof clearance only when the path crosses a footprint', () => {
    const b = OBSTACLES.find((o) => o.kind === 'block')!.box
    const c = b.getCenter(new Vector3())
    const far = 200
    expect(clearance(new Vector3(c.x - far, 5, c.z), new Vector3(c.x + far, 5, c.z))).toBeGreaterThan(b.max.y)
    expect(clearance(new Vector3(0, 5, -1), new Vector3(0, 5, 1))).toBe(0)
  })
})

describe('mission', () => {
  it('advances through waypoints and reports progress', () => {
    const m = new WaypointMission()
    m.waypoints = [{ id: 1, pos: new Vector3(0, 10, 0) }, { id: 2, pos: new Vector3(50, 10, 0) }]
    expect(m.update(new Vector3(0, 10, 1), 3)?.id).toBe(2)
    expect(m.progress(new Vector3(25, 10, 0))).toBeCloseTo(0.75)
    expect(m.update(new Vector3(50, 10, 0), 3)).toBeNull()
    expect(m.progress(new Vector3())).toBe(1)
  })

  it('leader flies the whole default mission', () => {
    const sim = new Simulation(SCENARIOS.mission)
    sim.missionRunning = true
    run(sim, 150)
    expect(sim.mission.index).toBe(sim.mission.waypoints.length)
    for (const u of sim.drones) for (const o of OBSTACLES) expect(o.box.containsPoint(u.pos)).toBe(false)
  })
})

describe('simulation', () => {
  it('is deterministic and reset restores the initial state', () => {
    const a = new Simulation(SCENARIOS.swarm)
    const b = new Simulation(SCENARIOS.swarm)
    a.input.forward = b.input.forward = 1
    run(a, 10)
    run(b, 10)
    expect(a.drones.map((u) => u.pos.toArray())).toEqual(b.drones.map((u) => u.pos.toArray()))
    const fresh = new Simulation(SCENARIOS.swarm)
    a.reset()
    expect(a.time).toBe(0)
    expect(a.drones.map((u) => u.pos.toArray())).toEqual(fresh.drones.map((u) => u.pos.toArray()))
  })

  it('pause stops simulation time and motion', () => {
    const sim = new Simulation(SCENARIOS.swarm)
    sim.input.forward = 1
    run(sim, 1)
    sim.paused = true
    const p = sim.leader.pos.clone()
    const t = sim.time
    run(sim, 2)
    expect(sim.time).toBe(t)
    expect(sim.leader.pos).toEqual(p)
  })

  it('energy drains faster at speed than in hover', () => {
    const hover = new Simulation(SCENARIOS.swarm)
    const fast = new Simulation(SCENARIOS.swarm)
    fast.input.forward = 1
    run(hover, 5)
    run(fast, 5)
    expect(fast.leader.energy).toBeLessThan(hover.leader.energy)
  })

  it('battery rule sends a low escort home and hands over a low leader', () => {
    const sim = new Simulation(SCENARIOS.swarm)
    sim.drain(1, 0.85)
    run(sim, 1)
    expect(sim.drones[1].role).toBe('rtb')
    sim.drain(0, 0.95)
    run(sim, 1)
    expect(sim.leaderId).not.toBe(0)
    expect(sim.drones[0].role).toBe('rtb')
    run(sim, 60)
    expect(sim.drones[0].role).toBe('escort') // landed, swapped battery and rejoined
    expect(sim.drones[0].energy).toBeGreaterThan(0.75 * ENERGY.capacityWh)
  })

  it('changing count adds and removes escorts, keeping the leader', () => {
    const sim = new Simulation(SCENARIOS.swarm)
    sim.setCount(8)
    expect(sim.drones).toHaveLength(8)
    sim.setCount(2)
    expect(sim.drones.map((u) => u.id)).toEqual([0, 1])
    expect(sim.drones.filter((u) => u.station >= 0)).toHaveLength(1)
  })
})

describe('link model', () => {
  it('drops with distance and through buildings', () => {
    const b = OBSTACLES.find((o) => o.kind === 'block' && o.box.max.y > 15)!.box
    const c = b.getCenter(new Vector3())
    const a1 = new Vector3(c.x - 20, 5, c.z)
    const a2 = new Vector3(c.x + 20, 5, c.z)
    expect(lineOfSight(a1, a2)).toBe(false)
    expect(linkQuality(a1, a2)).toBeLessThan(linkQuality(new Vector3(0, 50, 0), new Vector3(40, 50, 0)))
    expect(linkQuality(new Vector3(), new Vector3(500, 0, 0))).toBe(0)
  })
})
