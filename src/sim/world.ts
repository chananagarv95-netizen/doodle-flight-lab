import { Box3, Vector3 } from 'three'

export const WORLD = { half: 175, ceiling: 90, ground: 0.4 }
export const PAD = new Vector3(0, 0, 0)
/** Collision radius of a UAV, used to inflate obstacles. */
export const UAV_RADIUS = 1.6

export type ObstacleKind = 'block' | 'tower' | 'platform' | 'pillar' | 'crate'
export interface Obstacle {
  box: Box3
  kind: ObstacleKind
}

/** Deterministic PRNG (mulberry32) so the city and every sketch stroke are identical on each load. */
export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const box = (x: number, z: number, w: number, d: number, h: number, y0 = 0) =>
  new Box3(new Vector3(x - w / 2, y0, z - d / 2), new Vector3(x + w / 2, y0 + h, z + d / 2))

function makeCity(seed: number): Obstacle[] {
  const r = rng(seed)
  const out: Obstacle[] = []
  const cell = 38
  for (let gx = -4; gx <= 4; gx++)
    for (let gz = -4; gz <= 4; gz++) {
      const x = gx * cell + (r() - 0.5) * 8
      const z = gz * cell + (r() - 0.5) * 8
      const p = r()
      // keep the central mission area open
      if (Math.hypot(gx * cell, gz * cell) < 60 || p < 0.3) continue
      if (p > 0.9) out.push({ box: box(x, z, 5, 5, 42 + r() * 22), kind: 'tower' })
      else out.push({ box: box(x, z, 10 + r() * 16, 10 + r() * 16, 6 + r() * r() * 40), kind: 'block' })
    }
  // an elevated deck you can fly under, and a block near the pad
  out.push({ box: box(36, -36, 14, 14, 1, 7), kind: 'platform' })
  for (const [dx, dz] of [[-5.5, -5.5], [5.5, -5.5], [-5.5, 5.5], [5.5, 5.5]])
    out.push({ box: box(36 + dx, -36 + dz, 1, 1, 7), kind: 'pillar' })
  out.push({ box: box(-36, 36, 14, 10, 18), kind: 'block' })
  for (const [x, z, s] of [[13, 9, 2], [15.5, 10.5, 1.6], [-14, -11, 2.4], [-11, 14, 1.8]])
    out.push({ box: box(x, z, s, s, s), kind: 'crate' })
  return out
}

export const OBSTACLES = makeCity(7)
export const INFLATED = OBSTACLES.map((o) => o.box.clone().expandByScalar(UAV_RADIUS))

/** Lowest safe altitude above (x, z): roof + 5 m if inside a footprint, else 0. */
export function roofClearance(x: number, z: number) {
  let h = 0
  for (const b of INFLATED) if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z) h = Math.max(h, b.max.y + 4)
  return h
}
