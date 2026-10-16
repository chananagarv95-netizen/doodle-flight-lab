import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  LineBasicMaterial,
  LineDashedMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  Object3D,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three'
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import type { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MAX_DRONES, label } from '../sim/sim'
import type { UAVState } from '../sim/types'
import { sim, useUI } from '../state'
import { C, Sketch, circle, fatLines, labelCanvas, loopSegments, paperMaterial, pen } from './sketch'

/** Visual scale: the model is drawn ~1.4x real size so it stays readable in the wide world. */
const SCALE = 1.4
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const MOTORS = [v(-0.75, 0.05, -0.75), v(0.75, 0.05, -0.75), v(0.75, 0.05, 0.75), v(-0.75, 0.05, 0.75)]

/** Build the shared quadcopter parts once: paper fills + hand-drawn outlines. */
function buildModel() {
  const sk = new Sketch(5, 0.05, 0.015)
  const fills: BufferGeometry[] = []
  const part = (geo: BufferGeometry, threshold = 25) => {
    fills.push(geo.index ? geo.toNonIndexed() : geo) // merge needs all-indexed or none
    sk.edges(geo, undefined, threshold, 0.35)
  }
  part(new BoxGeometry(0.9, 0.3, 1.2)) // body
  part(new BoxGeometry(0.55, 0.16, 0.65).translate(0, 0.23, 0.08)) // battery / canopy
  for (const m of MOTORS) {
    const len = Math.hypot(m.x, m.z)
    part(new BoxGeometry(len, 0.08, 0.1).rotateY(-Math.atan2(m.z, m.x)).translate(m.x / 2, 0.05, m.z / 2)) // arm
    part(new CylinderGeometry(0.12, 0.14, 0.2, 8).translate(m.x, 0.15, m.z), 40) // motor
    sk.path(circle(m.x, 0.28, m.z, 0.5, 20), sk.light, true, 0.02) // prop disc
  }
  for (const sx of [-1, 1]) {
    // landing gear: two struts and a skid per side
    part(new BoxGeometry(0.05, 0.36, 0.05).translate(sx * 0.33, -0.3, -0.3))
    part(new BoxGeometry(0.05, 0.36, 0.05).translate(sx * 0.33, -0.3, 0.3))
    part(new BoxGeometry(0.06, 0.06, 1.2).translate(sx * 0.4, -0.48, 0))
  }
  part(new IcosahedronGeometry(0.14, 0).translate(0, -0.22, -0.5), 1) // camera gimbal
  // heading arrow on the canopy so orientation is readable from above
  sk.path([v(-0.18, 0.33, -0.05), v(0, 0.33, -0.4), v(0.18, 0.33, -0.05)], sk.red, false, 0.02)

  const flag = new Sketch(9, 0.03, 0.01)
  flag.stroke(v(0, 0.3, 0.45), v(0, 1.3, 0.45))
  flag.path([v(0, 1.3, 0.45), v(0, 1.0, 0.95), v(0, 0.95, 0.45)], flag.red, true, 0.02)

  const blade = new BoxGeometry(0.95, 0.025, 0.09)
  const bladeSk = new Sketch(3, 0.02, 0.005)
  bladeSk.edges(blade, undefined, 25, 0)

  return { body: mergeGeometries(fills), sk, flag, blade, bladeSk }
}

interface Visual {
  root: Group
  pose: Group
  ink: LineSegments2
  props: Object3D[]
  flag: Object3D
  label: Sprite
  labelKey: string
  ring: LineSegments2
  shadow: LineLoop
  spin: number
}

export function Drones() {
  const shared = useMemo(() => {
    const m = buildModel()
    const fill = paperMaterial(0.8, 6)
    const ink = { leader: pen(C.red, 2), escort: pen(C.ink, 2), idle: pen(C.muted, 1.8) }
    const light = pen(C.sketch, 1)
    const red = pen(C.red, 2)
    const ringMat = pen(C.red, 2.4)
    const bladeInk = pen(C.dark, 1.4)
    const shadowMat = new LineBasicMaterial({ color: C.muted })
    const dropMat = new LineDashedMaterial({ color: C.muted, dashSize: 0.6, gapSize: 0.5 })
    return { ...m, fill, ink, light, red, ringMat, bladeInk, shadowMat, dropMat }
  }, [])

  const { root, visuals, drops } = useMemo(() => {
    const root = new Group()
    const drops = new LineSegments(new BufferGeometry(), shared.dropMat)
    drops.geometry.setAttribute('position', new BufferAttribute(new Float32Array(MAX_DRONES * 6), 3))
    drops.frustumCulled = false
    root.add(drops)
    return { root, visuals: new Map<number, Visual>(), drops }
  }, [shared])

  const make = (): Visual => {
    const s = shared
    const g = new Group()
    const pose = new Group()
    pose.scale.setScalar(SCALE)
    pose.rotation.order = 'YXZ'
    pose.add(new Mesh(s.body, s.fill))
    const ink = fatLines(s.sk.ink, s.ink.escort)
    pose.add(ink, fatLines(s.sk.light, s.light), fatLines(s.sk.red, s.red))
    const flag = new Group()
    flag.add(fatLines(s.flag.ink, s.ink.leader), fatLines(s.flag.red, s.red))
    pose.add(flag)
    const props = MOTORS.map((m) => {
      const p = new Group()
      p.position.set(m.x, 0.27, m.z)
      p.add(new Mesh(s.blade, s.fill), fatLines(s.bladeSk.ink, s.bladeInk))
      pose.add(p)
      return p
    })
    const sprite = new Sprite(new SpriteMaterial({ depthTest: false, transparent: true, sizeAttenuation: false }))
    sprite.scale.set(0.2, 0.05, 1)
    sprite.renderOrder = 10
    const ring = fatLines(loopSegments(circle(0, 0, 0, 2.6, 28)), s.ringMat)
    const shadow = new LineLoop(new BufferGeometry().setFromPoints(circle(0, 0, 0, 1, 20)), s.shadowMat)
    g.add(pose, sprite, ring, shadow)
    root.add(g)
    return { root: g, pose, ink, props, flag, label: sprite, labelKey: '', ring, shadow, spin: Math.random() * 6 }
  }

  useFrame((_, dt) => {
    const ui = useUI.getState()
    const a = sim.alpha
    const seen = new Set<number>()
    const drop = drops.geometry.attributes.position as BufferAttribute
    let nd = 0
    for (const u of sim.drones) {
      seen.add(u.id)
      const vis = visuals.get(u.id) ?? visuals.set(u.id, make()).get(u.id)!
      const p = vis.root.position.lerpVectors(u.prevPos, u.pos, a)
      pose(vis, u)
      const grounded = u.role === 'landed' || (u.pos.y < 0.5 && u.vel.lengthSq() < 0.01)
      if (!sim.paused) vis.spin += dt * (grounded ? 0 : 45 + u.vel.length() * 2)
      vis.props.forEach((pr, i) => (pr.rotation.y = vis.spin * (i % 2 ? 1 : -1) + i))
      const isLeader = u.id === sim.leaderId
      vis.ink.material = (isLeader ? shared.ink.leader : u.role === 'escort' ? shared.ink.escort : shared.ink.idle) as LineMaterial
      vis.flag.visible = isLeader
      // label
      const selected = u.id === ui.selected
      vis.label.visible = ui.labels || selected
      vis.label.position.set(0, 2.4, 0)
      const tag = isLeader ? `${label(u)} · lead` : u.role === 'escort' ? label(u) : `${label(u)} · ${u.role === 'rtb' ? 'rtb' : 'swap'}`
      const key = `${tag}|${selected}|${fontEpoch}`
      if (key !== vis.labelKey) {
        vis.labelKey = key
        vis.label.material.map?.dispose()
        vis.label.material.map = new CanvasTexture(labelCanvas(tag, isLeader || selected ? C.red : C.ink, selected))
        vis.label.material.needsUpdate = true
      }
      // selection ring and ground shadow
      vis.ring.visible = selected
      vis.ring.rotation.y += dt * 0.8
      const h = p.y
      vis.shadow.position.set(0, -h + 0.05, 0)
      vis.shadow.scale.setScalar(1 + Math.min(h, 40) * 0.03)
      vis.shadow.visible = h > 0.6
      if (h > 0.6 && nd < MAX_DRONES) {
        drop.setXYZ(nd * 2, p.x, p.y - 0.6, p.z)
        drop.setXYZ(nd * 2 + 1, p.x, 0.05, p.z)
        nd++
      }
    }
    for (const [id, vis] of visuals)
      if (!seen.has(id)) {
        root.remove(vis.root)
        visuals.delete(id)
      }
    drops.geometry.setDrawRange(0, nd * 2)
    drop.needsUpdate = true
    drops.computeLineDistances()
  })

  return <primitive object={root} />
}

const fwd = new Vector3()
const right = new Vector3()
/** Heading plus a visual tilt from acceleration (a multirotor leans into its acceleration). */
function pose(vis: Visual, u: UAVState) {
  fwd.set(-Math.sin(u.yaw), 0, -Math.cos(u.yaw))
  right.set(Math.cos(u.yaw), 0, -Math.sin(u.yaw))
  const k = 0.045
  vis.pose.rotation.set(-Math.max(-0.45, Math.min(0.45, u.acc.dot(fwd) * k)), u.yaw, -Math.max(-0.45, Math.min(0.45, u.acc.dot(right) * k)))
}

// redraw label textures once the handwritten font has loaded
let fontEpoch = 0
document.fonts?.ready.then(() => fontEpoch++)
