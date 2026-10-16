import { Vector3 } from 'three'
import type { ControlInput, FormationId, LeaderControl, MissionController, Role, ScenarioConfig, UAVState } from './types'
import { DEFAULT_CUSTOM, FORMATIONS, assignStations, formationOffsets, parseStations } from './formation'
import {
  LIMITS,
  UP,
  capVelocity,
  clearance,
  headingOf,
  integrate,
  obstacleRepulsion,
  resolveCollisions,
  seek,
  separatePairs,
  separationVelocity,
  turnToward,
  wrapAngle,
} from './movement'
import { ENERGY, WaypointMission, linkQuality, power, returnEnergy, sees } from './models'
import { PAD, WORLD, roofClearance } from './world'

export const STEP = 1 / 60
export const MAX_DRONES = 8
/** Deterministic starting charge per UAV id, varied so the battery rule has something to show. */
const START_CHARGE = [1, 0.92, 0.84, 0.66, 0.48, 0.96, 0.78, 0.58]
const ZERO = new Vector3()

export const label = (u: { id: number }) => `U${u.id + 1}`

/** Landing bay for each UAV: id 0 on the pad centre, others on a ring around it. */
export function padSpot(id: number, out = new Vector3()) {
  if (id === 0) return out.set(PAD.x, 0, PAD.z)
  const a = ((id - 1) * 2 * Math.PI) / 7
  return out.set(PAD.x + Math.sin(a) * 9, 0, PAD.z + Math.cos(a) * 9)
}

export interface DroneSnap {
  id: number
  label: string
  role: Role
  battery: number
  alt: number
  hs: number
  vs: number
  heading: number
  err: number | null
  link: number
  sep: number | null
  desired: [number, number] | null // station offset in the leader frame (right, behind)
  actual: [number, number] // actual offset in the leader frame
  power: number
  distance: number
}

export interface Snapshot {
  time: number
  paused: boolean
  scenario: string
  formation: FormationId
  count: number
  leaderId: number
  leaderControl: LeaderControl
  missionRunning: boolean
  loop: boolean
  progress: number
  wpIndex: number
  waypoints: { id: number; x: number; z: number; alt: number }[]
  formationError: number | null
  minSep: number | null
  leaderPos: [number, number, number]
  drones: DroneSnap[]
  events: string[]
}

export class Simulation {
  cfg!: ScenarioConfig
  drones: UAVState[] = []
  leaderId = 0
  time = 0
  paused = false
  formation: FormationId = 'vee'
  spacing = 8
  customText = DEFAULT_CUSTOM
  custom: Vector3[] = parseStations(DEFAULT_CUSTOM)!
  leaderControl: LeaderControl = 'manual'
  missionRunning = false
  mission: MissionController = new WaypointMission()
  input: ControlInput = { forward: 0, right: 0, up: 0, boost: false, yaw: 0 }
  formationYaw = 0
  offsets: Vector3[] = []
  stations: Vector3[] = []
  trail: Vector3[] = []
  events: { t: number; text: string }[] = []
  /** Bumped whenever waypoints change, so renderers know to rebuild. */
  wpVersion = 0
  /** Bumped on every reset, so the camera can re-sync. */
  resetCount = 0
  /** Swap any of these for a research implementation with the same signature. */
  models = { power, linkQuality, sees, assign: assignStations }

  private acc = 0
  private nextWpId = 1
  private trailClock = 0
  private batteryClock = 0
  private warned = new Set<number>()
  private v = new Vector3()
  private tgt = new Vector3()
  private tmp = new Vector3()

  constructor(cfg: ScenarioConfig) {
    this.load(cfg)
  }

  get leader() {
    return this.drones.find((u) => u.id === this.leaderId) ?? this.drones[0]
  }

  /** Fraction of a fixed step accumulated since the last step, for render interpolation. */
  get alpha() {
    return this.acc / STEP
  }

  /** Load a scenario with all of its defaults (including its waypoints). */
  load(cfg: ScenarioConfig) {
    this.cfg = cfg
    this.formation = cfg.formation
    this.spacing = cfg.spacing
    this.leaderControl = cfg.leaderControl
    this.mission.loop = cfg.loop
    this.mission.waypoints = []
    for (const [x, z, alt] of cfg.waypoints) this.addWaypoint(x, z, alt)
    this.reset(cfg.count)
  }

  /** Restart the scenario: fresh UAVs, time and progress. Keeps the user's waypoints, formation and count. */
  reset(count = this.drones.length || this.cfg.count) {
    this.time = this.acc = this.trailClock = this.batteryClock = 0
    this.paused = false
    this.trail = []
    this.events = []
    this.warned.clear()
    this.mission.reset()
    this.missionRunning = this.cfg.missionRunning
    this.leaderId = 0
    this.formationYaw = 0
    this.input.yaw = 0
    this.drones = []
    for (let id = 0; id < count; id++) this.drones.push(this.spawn(id, this.cfg.startAlt))
    this.drones[0].role = 'leader'
    this.drones[0].pos.set(PAD.x, Math.max(WORLD.ground, this.cfg.startAlt), PAD.z)
    this.reassign()
    // airborne starts begin on station; ground starts take off from the pad bays
    if (this.cfg.startAlt > 1)
      for (const u of this.drones) if (u.station >= 0) u.pos.copy(this.stations[u.station])
    for (const u of this.drones) u.prevPos.copy(u.pos)
    this.resetCount++
  }

  private spawn(id: number, alt: number): UAVState {
    const pos = padSpot(id)
    pos.y = Math.max(WORLD.ground, alt)
    const capacity = ENERGY.capacityWh
    return {
      id,
      pos,
      prevPos: pos.clone(),
      vel: new Vector3(),
      acc: new Vector3(),
      yaw: 0,
      energy: capacity * START_CHARGE[id % START_CHARGE.length],
      capacity,
      role: 'escort',
      station: -1,
      landedAt: 0,
      distance: 0,
    }
  }

  log(text: string) {
    this.events.push({ t: this.time, text })
    if (this.events.length > 30) this.events.shift()
  }

  // ---------------------------------------------------------------- stepping

  update(dt: number) {
    if (this.paused) return
    this.acc = Math.min(this.acc + dt, 0.25)
    while (this.acc >= STEP) {
      for (const u of this.drones) u.prevPos.copy(u.pos)
      this.step(STEP)
      this.acc -= STEP
    }
  }

  step(dt: number) {
    this.time += dt
    const L = this.leader
    this.stepLeader(L, dt)
    // formation heading follows the leader's heading through a 1 s low-pass, so quick yaw flicks don't whip the escorts
    this.formationYaw = wrapAngle(this.formationYaw + wrapAngle(L.yaw - this.formationYaw) * (1 - Math.exp(-dt)))
    this.updateStations()
    for (const u of this.drones) if (u !== L) this.stepFollower(u, dt)
    separatePairs(this.drones)
    for (const u of this.drones) resolveCollisions(u)
    this.updateEnergy(dt)
    this.trailClock += dt
    if (this.trailClock >= 0.25) {
      this.trailClock = 0
      this.trail.push(L.pos.clone())
      if (this.trail.length > 240) this.trail.shift()
    }
  }

  private stepLeader(L: UAVState, dt: number) {
    const v = this.v.set(0, 0, 0)
    if (L.energy <= 0) v.set(0, -2.5, 0)
    else if (this.leaderControl === 'manual') {
      const i = this.input
      v.set(i.right, 0, -i.forward)
      if (v.lengthSq() > 1) v.normalize()
      v.multiplyScalar(i.boost ? LIMITS.vBoost : LIMITS.vMax).applyAxisAngle(UP, i.yaw)
      v.y = i.up * LIMITS.vzMax
      turnToward(L, i.yaw, dt)
      if (this.cfg.checkpoints) this.advance(L, 6)
    } else {
      const wp = this.missionRunning ? this.advance(L, 3) : null
      if (wp) {
        this.steer(L, wp.pos, ZERO, LIMITS.vMax, v)
        if (Math.hypot(L.vel.x, L.vel.z) > 1) turnToward(L, headingOf(L.vel), dt)
      }
    }
    obstacleRepulsion(L.pos, v)
    integrate(L, capVelocity(v, LIMITS.vBoost), dt)
  }

  private stepFollower(u: UAVState, dt: number) {
    const v = this.v.set(0, 0, 0)
    const L = this.leader
    if (u.energy <= 0) v.set(0, -2.5, 0)
    else if (u.role === 'escort') {
      const st = this.stations[u.station]
      if (st) this.steer(u, st, L.vel, LIMITS.vBoost * 1.25, v)
      turnToward(u, this.formationYaw, dt)
    } else if (u.role === 'rtb') {
      const spot = padSpot(u.id, this.tmp)
      const d = Math.hypot(spot.x - u.pos.x, spot.z - u.pos.z)
      spot.y = d > 2 ? 12 : 0
      this.steer(u, spot, ZERO, LIMITS.vMax, v)
      if (d > 2) turnToward(u, headingOf(v), dt)
      if (d < 2.5 && u.pos.y <= WORLD.ground + 0.05) this.land(u)
    } else if (u.role === 'landed') {
      u.vel.set(0, 0, 0)
      const near = padSpot(u.id, this.tmp).setY(u.pos.y).distanceTo(u.pos) < 12
      if (near && this.time - u.landedAt > ENERGY.swapSeconds) {
        u.energy = u.capacity
        u.role = 'escort'
        this.warned.delete(u.id)
        this.log(`${label(u)} battery swapped → rejoins formation`)
        this.reassign()
      }
      return
    }
    separationVelocity(u, this.drones, v)
    obstacleRepulsion(u.pos, v)
    integrate(u, capVelocity(v, LIMITS.vBoost * 1.25), dt)
  }

  private land(u: UAVState) {
    u.role = 'landed'
    u.landedAt = this.time
    u.vel.set(0, 0, 0)
    this.log(`${label(u)} landed`)
    this.reassign()
  }

  /** Seek a target, climbing over any obstacle on the straight path first. */
  private steer(u: UAVState, target: Vector3, ff: Vector3, vMax: number, out: Vector3) {
    const t = this.tgt.copy(target)
    const need = clearance(u.pos, t)
    const blocked = need > t.y
    if (blocked) t.y = need
    seek(u.pos, t, ff, vMax, out)
    if (blocked && u.pos.y < need - 1.5) {
      // climb first, creep horizontally until clear of the roof line
      out.x *= 0.2
      out.z *= 0.2
    }
    return out
  }

  private advance(u: UAVState, accept: number) {
    const before = this.mission.index
    const wp = this.mission.update(u.pos, accept)
    if (this.mission.index !== before) {
      const n = this.mission.waypoints.length
      this.log(this.cfg.checkpoints ? `checkpoint ${before + 1}/${n} ✓` : `waypoint ${before + 1} reached`)
      if (!wp) this.log(this.cfg.checkpoints ? 'all checkpoints cleared!' : 'mission complete')
    }
    return wp
  }

  private updateStations() {
    const L = this.leader
    this.stations.length = this.offsets.length
    for (let k = 0; k < this.offsets.length; k++) {
      const s = (this.stations[k] ??= new Vector3()).copy(this.offsets[k]).applyAxisAngle(UP, this.formationYaw).add(L.pos)
      s.y = Math.max(s.y, 3)
    }
  }

  /** Recompute station offsets and (re)assign escorts to them. */
  reassign() {
    const escorts = this.drones.filter((u) => u.role === 'escort')
    this.offsets = formationOffsets(this.formation, escorts.length, this.spacing, this.custom)
    this.updateStations()
    const pick = this.models.assign(
      escorts.map((u) => u.pos),
      this.stations,
    )
    for (const u of this.drones) u.station = -1
    escorts.forEach((u, i) => (u.station = pick[i]))
  }

  private updateEnergy(dt: number) {
    for (const u of this.drones) {
      u.energy = Math.max(0, u.energy - (this.models.power(u) * dt) / 3600)
      u.distance += u.vel.length() * dt
      if (u.energy <= 0 && u.role !== 'leader' && u.role !== 'landed' && u.pos.y <= WORLD.ground + 0.05) this.land(u)
    }
    this.batteryClock += dt
    if (this.batteryClock >= 0.5) {
      this.batteryClock = 0
      this.batteryRule()
    }
  }

  /**
   * Demonstration reassignment rule: a UAV whose energy, minus what it needs to get home,
   * falls below the reserve returns to the pad. A low leader hands leadership to the escort
   * with the most energy (if that escort is comfortably above its own reserve).
   */
  private batteryRule() {
    const margin = (u: UAVState) => u.energy - returnEnergy(u, padSpot(u.id)) - ENERGY.reserve * u.capacity
    for (const u of this.drones) {
      if ((u.role !== 'escort' && u.role !== 'leader') || margin(u) > 0) continue
      if (u.role === 'escort') {
        u.role = 'rtb'
        this.log(`${label(u)} below reserve → returning to pad`)
        this.reassign()
        continue
      }
      const next = this.drones.filter((e) => e.role === 'escort' && margin(e) > 0.1 * e.capacity).sort((a, b) => b.energy - a.energy || a.id - b.id)[0]
      if (next) {
        next.role = 'leader'
        this.leaderId = next.id
        u.role = 'rtb'
        this.log(`${label(u)} low battery → leadership handed to ${label(next)}`)
        this.reassign()
      } else if (!this.warned.has(u.id)) {
        this.warned.add(u.id)
        this.log(`${label(u)} below reserve — no escort can take over, land soon`)
      }
    }
  }

  // ---------------------------------------------------------------- user actions

  setFormation(id: FormationId) {
    this.formation = id
    this.reassign()
    this.log(`formation → ${FORMATIONS.find((f) => f.id === id)?.label}`)
  }

  setSpacing(s: number) {
    this.spacing = s
    this.reassign()
  }

  setCustom(text: string) {
    const parsed = parseStations(text)
    if (!parsed) return false
    this.customText = text
    this.custom = parsed
    this.reassign()
    return true
  }

  setCount(n: number) {
    n = Math.max(1, Math.min(MAX_DRONES, Math.round(n)))
    while (this.drones.length > n) {
      const victim = [...this.drones].reverse().find((u) => u.id !== this.leaderId)!
      this.drones.splice(this.drones.indexOf(victim), 1)
    }
    while (this.drones.length < n) {
      const ids = new Set(this.drones.map((u) => u.id))
      let id = 0
      while (ids.has(id)) id++
      this.drones.push(this.spawn(id, 0))
    }
    this.drones.sort((a, b) => a.id - b.id)
    this.reassign()
  }

  /** Demo helper: remove a fraction of a UAV's charge to trigger the battery rule. */
  drain(id: number, fraction = 0.2) {
    const u = this.drones.find((d) => d.id === id)
    if (u) u.energy = Math.max(0, u.energy - fraction * u.capacity)
  }

  addWaypoint(x: number, z: number, alt: number) {
    const h = WORLD.half - 5
    x = Math.max(-h, Math.min(h, x))
    z = Math.max(-h, Math.min(h, z))
    const id = this.nextWpId++
    this.mission.waypoints.push({ id, pos: new Vector3(x, Math.max(alt, roofClearance(x, z), 3), z) })
    this.wpVersion++
    return id
  }

  moveWaypoint(id: number, x: number, z: number) {
    const wp = this.mission.waypoints.find((w) => w.id === id)
    if (!wp) return
    const h = WORLD.half - 5
    wp.pos.x = Math.max(-h, Math.min(h, x))
    wp.pos.z = Math.max(-h, Math.min(h, z))
    wp.pos.y = Math.max(wp.pos.y, roofClearance(wp.pos.x, wp.pos.z))
    this.wpVersion++
  }

  setWaypointAlt(id: number, alt: number) {
    const wp = this.mission.waypoints.find((w) => w.id === id)
    if (!wp) return
    wp.pos.y = Math.max(alt, roofClearance(wp.pos.x, wp.pos.z), 3)
    this.wpVersion++
  }

  deleteWaypoint(id: number) {
    const m = this.mission
    const i = m.waypoints.findIndex((w) => w.id === id)
    if (i < 0) return
    m.waypoints.splice(i, 1)
    if (i < m.index) m.index--
    m.index = Math.min(m.index, m.waypoints.length)
    this.wpVersion++
  }

  clearWaypoints() {
    this.mission.waypoints = []
    this.mission.reset()
    this.wpVersion++
  }

  // ---------------------------------------------------------------- telemetry

  snapshot(): Snapshot {
    const L = this.leader
    const rel = this.tmp
    const drones: DroneSnap[] = this.drones.map((u) => {
      let sep = Infinity
      for (const o of this.drones) if (o !== u) sep = Math.min(sep, u.pos.distanceTo(o.pos))
      rel.subVectors(u.pos, L.pos).applyAxisAngle(UP, -this.formationYaw)
      const st = u.station >= 0 ? this.stations[u.station] : null
      const off = u.station >= 0 ? this.offsets[u.station] : null
      return {
        id: u.id,
        label: label(u),
        role: u.role,
        battery: u.energy / u.capacity,
        alt: u.pos.y,
        hs: Math.hypot(u.vel.x, u.vel.z),
        vs: u.vel.y,
        heading: ((((-u.yaw * 180) / Math.PI) % 360) + 360) % 360,
        err: st ? u.pos.distanceTo(st) : null,
        link: u === L ? 1 : this.models.linkQuality(u.pos, L.pos),
        sep: Number.isFinite(sep) ? sep : null,
        desired: off ? [off.x, off.z] : null,
        actual: [rel.x, rel.z],
        power: this.models.power(u),
        distance: u.distance,
      }
    })
    const errs = drones.flatMap((d) => (d.err === null ? [] : [d.err]))
    const air = this.drones.filter((u) => u.role !== 'landed')
    let minSep = Infinity
    for (let i = 0; i < air.length; i++) for (let j = i + 1; j < air.length; j++) minSep = Math.min(minSep, air[i].pos.distanceTo(air[j].pos))
    return {
      time: this.time,
      paused: this.paused,
      scenario: this.cfg.name,
      formation: this.formation,
      count: this.drones.length,
      leaderId: this.leaderId,
      leaderControl: this.leaderControl,
      missionRunning: this.missionRunning,
      loop: this.mission.loop,
      progress: this.mission.progress(L.pos),
      wpIndex: this.mission.index,
      waypoints: this.mission.waypoints.map((w) => ({ id: w.id, x: w.pos.x, z: w.pos.z, alt: w.pos.y })),
      formationError: errs.length ? Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length) : null,
      minSep: Number.isFinite(minSep) ? minSep : null,
      leaderPos: [L.pos.x, L.pos.y, L.pos.z],
      drones,
      events: this.events.slice(-4).map((e) => `${fmtTime(e.t)}  ${e.text}`),
    }
  }
}

export function fmtTime(t: number) {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`
}
