import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { MAX_DRONES } from '../sim/sim'
import { SENSOR, lineOfSight } from '../sim/models'
import { sim, useUI } from '../state'
import { C, circle, fatLines, labelCanvas, loopSegments, pen } from './sketch'

/** A thin line object with a fixed-capacity, rewritable position buffer. */
function dynamicLines(max: number, mat: LineBasicMaterial | LineDashedMaterial, colors = false, strip = false) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(max * 3), 3))
  if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(max * 3), 3))
  const obj = strip ? new Line(g, mat) : new LineSegments(g, mat)
  obj.frustumCulled = false
  let n = 0
  return {
    obj,
    begin() {
      n = 0
    },
    push(p: Vector3, c?: Color) {
      if (n >= max) return
      g.attributes.position.setXYZ(n, p.x, p.y, p.z)
      if (c) g.attributes.color.setXYZ(n, c.r, c.g, c.b)
      n++
    },
    end(visible = true) {
      g.setDrawRange(0, n)
      g.attributes.position.needsUpdate = true
      if (colors) g.attributes.color.needsUpdate = true
      if (mat instanceof LineDashedMaterial) obj.computeLineDistances()
      obj.visible = visible && n > 0
    },
  }
}

const RED = new Color(C.red)
const INK = new Color(C.ink)
const tmpC = new Color()
const a = new Vector3()
const b = new Vector3()

interface WpVisual {
  group: Group
  rings: LineSegments2
  num: Sprite
}

export function Overlays() {
  const o = useMemo(() => {
    const root = new Group()
    const guides = dynamicLines(MAX_DRONES * 2, new LineDashedMaterial({ color: C.sketch, dashSize: 0.8, gapSize: 0.6 }))
    const stations = dynamicLines(MAX_DRONES * 6, new LineBasicMaterial({ color: C.red }))
    const links = dynamicLines(64, new LineBasicMaterial({ vertexColors: true }), true)
    const blocked = dynamicLines(64, new LineDashedMaterial({ color: C.red, dashSize: 1.2, gapSize: 1.2, transparent: true, opacity: 0.6 }))
    const cone = dynamicLines(80, new LineBasicMaterial({ color: C.red, transparent: true, opacity: 0.55 }))
    const seen = dynamicLines(MAX_DRONES * 2, new LineBasicMaterial({ color: C.red }))
    const trail = dynamicLines(240, new LineDashedMaterial({ color: C.sketch, dashSize: 1, gapSize: 0.8 }), false, true)
    const toWp = dynamicLines(2, new LineDashedMaterial({ color: C.red, dashSize: 1.2, gapSize: 0.8 }))
    const wpGroup = new Group()
    root.add(guides.obj, stations.obj, links.obj, blocked.obj, cone.obj, seen.obj, trail.obj, toWp.obj, wpGroup)
    const wpPens = { active: pen(C.red, 2.6), todo: pen(C.ink, 2), done: pen(C.muted, 1.6), path: pen(C.red, 1.8, { dashed: true, dash: 2 }), pole: new LineDashedMaterial({ color: C.sketch, dashSize: 0.8, gapSize: 0.6 }) }
    return { root, guides, stations, links, blocked, cone, seen, trail, toWp, wpGroup, wpPens, wps: [] as WpVisual[], version: -1, statusKey: '' }
  }, [])

  const rebuildWaypoints = () => {
    const { wpGroup, wpPens } = o
    for (const c of wpGroup.children) c.traverse((x) => (x as LineSegments).geometry?.dispose?.())
    wpGroup.clear()
    o.wps = []
    const wps = sim.mission.waypoints
    const path: number[] = []
    wps.forEach((w, i) => {
      const g = new Group()
      g.position.copy(w.pos)
      const rings = fatLines([...loopSegments(circle(0, 0, 0, 2.6, 24)), ...loopSegments(circle(0, -w.pos.y + 0.08, 0, 1.6, 16))], wpPens.todo)
      const pole = new LineSegments(new BufferGeometry().setFromPoints([new Vector3(0, -w.pos.y, 0), new Vector3(0, -2.6, 0)]), wpPens.pole)
      pole.computeLineDistances()
      const num = new Sprite(new SpriteMaterial({ map: new CanvasTexture(labelCanvas(`${i + 1}`, C.red)), depthTest: false, transparent: true, sizeAttenuation: false }))
      num.scale.set(0.16, 0.04, 1)
      num.position.y = 3.4
      num.renderOrder = 10
      g.add(rings, pole, num)
      wpGroup.add(g)
      o.wps.push({ group: g, rings, num })
      if (i > 0) path.push(...wps[i - 1].pos.toArray(), ...w.pos.toArray())
    })
    if (sim.mission.loop && wps.length > 2) path.push(...wps[wps.length - 1].pos.toArray(), ...wps[0].pos.toArray())
    if (path.length) wpGroup.add(fatLines(path, wpPens.path))
    o.version = sim.wpVersion
    o.statusKey = ''
  }

  useFrame(() => {
    const ui = useUI.getState()
    const L = sim.leader
    const al = sim.alpha
    const at = (u: (typeof sim.drones)[number], out: Vector3) => out.lerpVectors(u.prevPos, u.pos, al)

    // waypoints: rebuild on change, recolour by mission status
    if (o.version !== sim.wpVersion || o.wps.length !== sim.mission.waypoints.length) rebuildWaypoints()
    const statusKey = `${sim.mission.index}|${ui.selectedWp}|${ui.editMode}`
    if (statusKey !== o.statusKey) {
      o.statusKey = statusKey
      sim.mission.waypoints.forEach((w, i) => {
        const vis = o.wps[i]
        if (!vis) return
        const sel = ui.editMode && w.id === ui.selectedWp
        vis.rings.material = sel || i === sim.mission.index ? o.wpPens.active : i < sim.mission.index ? o.wpPens.done : o.wpPens.todo
        vis.group.scale.setScalar(sel ? 1.3 : 1)
      })
    }
    const showWp = ui.screen === 'play' && (ui.scenario !== 'swarm' || sim.leaderControl === 'mission')
    o.wpGroup.visible = showWp
    const wp = sim.mission.waypoints[sim.mission.index]
    o.toWp.begin()
    if (showWp && wp && (sim.missionRunning || sim.cfg.checkpoints)) {
      o.toWp.push(at(L, a))
      o.toWp.push(wp.pos)
    }
    o.toWp.end()

    // formation guides: dashed line to each escort's station plus a red station cross
    o.guides.begin()
    o.stations.begin()
    if (ui.guides)
      for (const u of sim.drones) {
        const st = sim.stations[u.station]
        if (u.role !== 'escort' || !st) continue
        o.guides.push(at(u, a))
        o.guides.push(st)
        for (const d of [new Vector3(0.8, 0, 0), new Vector3(0, 0.8, 0), new Vector3(0, 0, 0.8)]) {
          o.stations.push(b.copy(st).add(d))
          o.stations.push(b.copy(st).sub(d))
        }
      }
    o.guides.end()
    o.stations.end()

    // link estimates between all airborne pairs
    o.links.begin()
    o.blocked.begin()
    if (ui.links) {
      const air = sim.drones.filter((u) => u.role !== 'landed')
      for (let i = 0; i < air.length; i++)
        for (let j = i + 1; j < air.length; j++) {
          at(air[i], a)
          at(air[j], b)
          const q = sim.models.linkQuality(a, b)
          if (q < 0.05) continue
          if (!lineOfSight(a, b)) {
            o.blocked.push(a)
            o.blocked.push(b)
            continue
          }
          tmpC.copy(RED).lerp(INK, q)
          o.links.push(a, tmpC)
          o.links.push(b, tmpC)
        }
    }
    o.links.end()
    o.blocked.end()

    // sensor cone of the selected UAV, and lines to what it can see
    o.cone.begin()
    o.seen.begin()
    const sel = sim.drones.find((u) => u.id === ui.selected)
    if (ui.vision && sel) {
      const p = at(sel, a).clone()
      const fwd = new Vector3(-Math.sin(sel.yaw), -Math.tan(SENSOR.tilt), -Math.cos(sel.yaw)).normalize()
      const side = new Vector3(Math.cos(sel.yaw), 0, -Math.sin(sel.yaw))
      const up = new Vector3().crossVectors(side, fwd)
      const R = SENSOR.range
      const rr = Math.tan(SENSOR.halfFov) * R * Math.cos(SENSOR.halfFov)
      const centre = p.clone().addScaledVector(fwd, R * Math.cos(SENSOR.halfFov))
      const rim = Array.from({ length: 16 }, (_, k) => {
        const t = (k / 16) * Math.PI * 2
        return centre.clone().addScaledVector(side, Math.cos(t) * rr).addScaledVector(up, Math.sin(t) * rr)
      })
      rim.forEach((r, k) => {
        if (k % 4 === 0) o.cone.push(p), o.cone.push(r)
        o.cone.push(r)
        o.cone.push(rim[(k + 1) % 16])
      })
      for (const u of sim.drones)
        if (u !== sel && sim.models.sees(sel, u.pos)) {
          o.seen.push(p)
          o.seen.push(at(u, b))
        }
    }
    o.cone.end()
    o.seen.end()

    // leader breadcrumb trail
    o.trail.begin()
    if (ui.trail && ui.screen === 'play') {
      for (const t of sim.trail) o.trail.push(t)
      o.trail.push(at(L, a))
    }
    o.trail.end()
  })

  return <primitive object={o.root} />
}
