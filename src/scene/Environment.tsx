import { useMemo } from 'react'
import { Box3, BoxGeometry, BufferGeometry, CylinderGeometry, Group, Mesh, PlaneGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { OBSTACLES, PAD, WORLD } from '../sim/world'
import { padSpot } from '../sim/sim'
import { C, Sketch, circle, fatLines, groundMaterial, paperMaterial, pen } from './sketch'

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

function buildWorld() {
  const g = new Group()
  const sk = new Sketch(11)
  const sky = new Sketch(23, 2, 0.6) // looser strokes for the far-away doodles
  const fills: BufferGeometry[] = []

  const solid = (geo: BufferGeometry) => {
    fills.push(geo)
    sk.edges(geo)
  }
  const boxGeo = (b: Box3) => {
    const s = b.getSize(new Vector3())
    const c = b.getCenter(new Vector3())
    return new BoxGeometry(s.x, s.y, s.z).translate(c.x, c.y, c.z)
  }

  /** Rectangle drawn on a vertical face of `b`, in face coordinates (u across, y up). */
  const faceRect = (b: Box3, axis: 'x' | 'z', sign: number, u0: number, u1: number, y0: number, y1: number, out: number[]) => {
    const c = b.getCenter(new Vector3())
    const f = (u: number, y: number) =>
      axis === 'x' ? v(sign > 0 ? b.max.x + 0.04 : b.min.x - 0.04, y, c.z + u) : v(c.x + u, y, sign > 0 ? b.max.z + 0.04 : b.min.z - 0.04)
    sk.path([f(u0, y0), f(u1, y0), f(u1, y1), f(u0, y1)], out, true, 0.15)
  }

  for (const o of OBSTACLES) {
    const b = o.box
    const s = b.getSize(new Vector3())
    const c = b.getCenter(new Vector3())
    if (o.kind === 'block') {
      solid(boxGeo(b))
      // windows: a grid or long ribbon bands, on most buildings
      const style = sk.r()
      if (style > 0.3)
        for (const [axis, sign] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
          const width = axis === 'x' ? s.z : s.x
          for (let y = 3; y < s.y - 1.8; y += 4.5) {
            if (style > 0.7) faceRect(b, axis, sign, -width / 2 + 1.2, width / 2 - 1.2, y, y + 1.4, sk.light)
            else {
              const cols = Math.floor((width - 2) / 4)
              for (let k = 0; k < cols; k++) {
                if (sk.r() < 0.25) continue
                const u = -width / 2 + 2 + k * 4 + (width - 2 - cols * 4) / 2
                faceRect(b, axis, sign, u, u + 1.5, y, y + 1.9, sk.light)
              }
            }
          }
        }
      // roof furniture
      const roof = sk.r()
      if (roof < 0.35) solid(new CylinderGeometry(1.3, 1.3, 1.4, 10).translate(c.x + s.x * 0.2, b.max.y + 0.7, c.z - s.z * 0.2))
      else if (roof < 0.6) {
        const top = b.max.y + 5 + sk.r() * 5
        sk.stroke(v(c.x, b.max.y, c.z), v(c.x, top, c.z))
        sk.stroke(v(c.x - 1, top - 1.5, c.z), v(c.x + 1, top - 1.5, c.z))
        sk.stroke(v(c.x, top, c.z), v(c.x, top + 0.6, c.z), sk.red, 0.1)
      } else if (roof < 0.8) {
        const i = 0.6
        sk.path([v(b.min.x + i, b.max.y + 0.6, b.min.z + i), v(b.max.x - i, b.max.y + 0.6, b.min.z + i), v(b.max.x - i, b.max.y + 0.6, b.max.z - i), v(b.min.x + i, b.max.y + 0.6, b.max.z - i)], sk.light, true)
      }
    } else if (o.kind === 'tower') {
      // open lattice mast: tapered posts, rings and cross bracing, no fill
      const w0 = s.x / 2
      const corner = (y: number, i: number) => {
        const w = w0 * (1 - (0.6 * (y - b.min.y)) / s.y)
        return v(c.x + (i === 0 || i === 3 ? -w : w), y, c.z + (i < 2 ? -w : w))
      }
      for (let i = 0; i < 4; i++) sk.stroke(corner(b.min.y, i), corner(b.max.y, i))
      for (let y = b.min.y; y < b.max.y - 1; y += 5) {
        const y1 = Math.min(y + 5, b.max.y)
        for (let i = 0; i < 4; i++) {
          sk.stroke(corner(y1, i), corner(y1, (i + 1) % 4), sk.ink, 0.15)
          sk.stroke(corner(y, i), corner(y1, (i + 1) % 4), sk.light, 0.1)
          sk.stroke(corner(y1, i), corner(y, (i + 1) % 4), sk.light, 0.1)
        }
      }
      sk.path(circle(c.x, b.max.y + 1, c.z, 0.7, 10, 'xy'), sk.red, true)
      sk.stroke(v(c.x, b.max.y, c.z), v(c.x, b.max.y + 4, c.z))
    } else if (o.kind === 'platform') {
      solid(boxGeo(b))
      // railing and a ladder on the deck
      const y = b.max.y
      const posts = [v(b.min.x, y, b.min.z), v(b.max.x, y, b.min.z), v(b.max.x, y, b.max.z), v(b.min.x, y, b.max.z)]
      sk.path(posts.map((p) => p.clone().setY(y + 1.1)), sk.ink, true)
      for (let i = 0; i < 4; i++)
        for (let t = 0; t <= 1; t += 0.25) {
          const p = posts[i].clone().lerp(posts[(i + 1) % 4], t)
          sk.stroke(p, p.clone().setY(y + 1.1), sk.light, 0.05)
        }
      for (let ly = 0.8; ly < b.min.y; ly += 0.9) sk.stroke(v(b.max.x + 0.1, ly, c.z - 0.6), v(b.max.x + 0.1, ly, c.z + 0.6), sk.light, 0.05)
      sk.stroke(v(b.max.x + 0.1, 0, c.z - 0.6), v(b.max.x + 0.1, b.min.y, c.z - 0.6))
      sk.stroke(v(b.max.x + 0.1, 0, c.z + 0.6), v(b.max.x + 0.1, b.min.y, c.z + 0.6))
    } else if (o.kind === 'pillar') solid(boxGeo(b))
    else {
      solid(boxGeo(b))
      for (const axis of ['x', 'z'] as const) {
        const f = (u: number, y: number) => (axis === 'x' ? v(b.max.x + 0.03, y, c.z + u) : v(c.x + u, y, b.min.z - 0.03))
        sk.stroke(f(-s.x / 2, b.min.y), f(s.x / 2, b.max.y), sk.light, 0.05)
        sk.stroke(f(s.x / 2, b.min.y), f(-s.x / 2, b.max.y), sk.light, 0.05)
      }
    }
  }

  // landing pad with battery-swap bays
  sk.path(circle(PAD.x, 0.05, PAD.z, 6, 40), sk.ink, true)
  sk.path(circle(PAD.x, 0.05, PAD.z, 4.6, 40), sk.light, true)
  for (let a = 0; a < 24; a += 2) {
    const p = circle(PAD.x, 0.06, PAD.z, 7.2, 24)
    sk.stroke(p[a], p[a + 1], sk.red, 0.05)
  }
  const H = [[-1.4, -2, -1.4, 2], [1.4, -2, 1.4, 2], [-1.4, 0, 1.4, 0]]
  for (const [x0, z0, x1, z1] of H) sk.stroke(v(x0, 0.06, z0), v(x1, 0.06, z1), sk.red, 0.15)
  for (let id = 1; id < 8; id++) {
    const p = padSpot(id)
    sk.path(circle(p.x, 0.05, p.z, 1.6, 16), sk.light, true)
  }

  // streets: dashed centre lines between the city blocks
  for (let k = -4; k < 4; k++) {
    const q = k * 38 + 19
    for (let t = -WORLD.half; t < WORLD.half; t += 8) {
      sk.stroke(v(q, 0.03, t), v(q, 0.03, t + 4), sk.light, 0.1, 0.05)
      sk.stroke(v(t, 0.03, q), v(t + 4, 0.03, q), sk.light, 0.1, 0.05)
    }
  }

  // grass tufts scattered on open ground
  for (let i = 0; i < 260; i++) {
    const x = (sk.r() - 0.5) * 2 * WORLD.half
    const z = (sk.r() - 0.5) * 2 * WORLD.half
    if (Math.hypot(x, z) < 10 || OBSTACLES.some((o) => o.box.containsPoint(v(x, 0.5, z)))) continue
    for (const dx of [-0.35, 0, 0.35]) sk.stroke(v(x, 0, z), v(x + dx, 0.5 + sk.r() * 0.4, z + dx * 0.3), sk.light, 0, 0.05)
  }

  // ----- sky: horizon hills, clouds, sun (not fogged) -----
  const hill = (R: number, base: number, amp: number, ph: number) => {
    const pts: Vector3[] = []
    for (let i = 0; i <= 200; i++) {
      const a = (i / 200) * Math.PI * 2
      const h = base + amp * (Math.sin(3 * a + ph) * 0.5 + Math.sin(7 * a + ph * 2) * 0.3 + Math.sin(13 * a + ph * 3) * 0.2)
      pts.push(v(Math.sin(a) * R, Math.max(2, h), Math.cos(a) * R))
    }
    return pts
  }
  const near = hill(380, 16, 18, 1.3)
  sky.path(near, sky.ink)
  for (let i = 0; i < near.length; i += 3) sky.stroke(near[i], near[i].clone().setY(near[i].y * 0.35), sky.light, 0, 0.3)
  sky.path(hill(440, 34, 30, 4.1), sky.light)

  const cloudRand = sky.r
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + cloudRand() * 0.4
    const R = 230 + cloudRand() * 90
    const y = 70 + cloudRand() * 50
    const w = 22 + cloudRand() * 22
    const right = v(Math.cos(a), 0, -Math.sin(a))
    const centre = v(Math.sin(a) * R, y, Math.cos(a) * R)
    const at = (u: number, h: number) => centre.clone().addScaledVector(right, u).setY(y + h)
    const pts: Vector3[] = [at(-w / 2, 0)]
    const bumps = 3 + Math.floor(cloudRand() * 3)
    for (let k = 0; k < bumps; k++) {
      const u0 = -w / 2 + (k * w) / bumps
      const rr = w / bumps / 2
      const lift = k > 0 && k < bumps - 1 ? rr * 0.9 : rr * 0.3
      for (let s = 0; s <= 8; s++) {
        const t = Math.PI - (s / 8) * Math.PI
        pts.push(at(u0 + rr + Math.cos(t) * rr, lift + Math.sin(t) * rr * 1.2))
      }
    }
    pts.push(at(w / 2, 0))
    sky.path(pts, sky.ink, true)
    for (let k = 1; k < 5; k++) sky.stroke(at(-w / 2 + k * (w / 5), 0.5), at(-w / 2 + k * (w / 5) + 4, 3.5), sky.light, 0, 0.2)
  }
  // sun with rays
  const sunC = v(0.45, 0.33, 0.35).normalize().multiplyScalar(400)
  const sunR = v(Math.cos(Math.atan2(sunC.x, sunC.z)), 0, -Math.sin(Math.atan2(sunC.x, sunC.z)))
  const sunAt = (ang: number, r: number) => sunC.clone().addScaledVector(sunR, Math.cos(ang) * r).add(v(0, Math.sin(ang) * r, 0))
  sky.path(Array.from({ length: 24 }, (_, i) => sunAt((i / 24) * Math.PI * 2, 14)), sky.light, true)
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2
    sky.stroke(sunAt(ang, 18), sunAt(ang, 24 + (i % 2) * 5), sky.light, 0, 0.3)
  }

  // ----- assemble -----
  g.add(new Mesh(mergeGeometries(fills), paperMaterial()))
  const ground = new Mesh(new PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), groundMaterial())
  ground.position.y = -0.02
  g.add(ground)
  g.add(fatLines(sk.light, pen(C.sketch, 1.1)))
  g.add(fatLines(sk.ink, pen(C.ink, 2)))
  g.add(fatLines(sk.red, pen(C.red, 2.2)))
  g.add(fatLines(sky.light, pen(C.muted, 1.4, { fog: false })))
  g.add(fatLines(sky.ink, pen(C.sketch, 1.8, { fog: false })))
  return g
}

export function Environment() {
  const world = useMemo(buildWorld, [])
  return <primitive object={world} />
}
