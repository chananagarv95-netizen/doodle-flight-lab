import { Box3, Vector3 } from 'three'
import type { UAVState } from './types'
import { INFLATED, WORLD } from './world'

/**
 * Simplified kinematic multirotor: a first-order velocity loop (time constant `tau`)
 * with bounded horizontal/vertical acceleration and speed. No aerodynamics, no attitude dynamics.
 */
export const LIMITS = { vMax: 12, vBoost: 20, vzMax: 5, aMax: 7, azMax: 6, tau: 0.35, kp: 1.1, yawRate: 2.2 }
/** Soft separation starts at `soft` m; hard constraint never lets centres get closer than `hard` m. */
export const SEP = { soft: 6, hard: 3, gain: 6 }
export const UP = new Vector3(0, 1, 0)

const t1 = new Vector3()
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const headingOf = (v: Vector3) => Math.atan2(-v.x, -v.z)

export function turnToward(u: UAVState, yaw: number, dt: number) {
  const m = LIMITS.yawRate * dt
  u.yaw = wrapAngle(u.yaw + clamp(wrapAngle(yaw - u.yaw), -m, m))
}

export function capVelocity(v: Vector3, vMax: number) {
  const h = Math.hypot(v.x, v.z)
  if (h > vMax) {
    v.x *= vMax / h
    v.z *= vMax / h
  }
  v.y = clamp(v.y, -LIMITS.vzMax, LIMITS.vzMax)
  return v
}

/**
 * Desired velocity toward `target`: proportional gain, capped by the speed from which the UAV
 * can still stop within the remaining distance (so the acceleration limit never causes overshoot),
 * plus a feed-forward velocity (the leader's, for formation keeping).
 */
export function seek(pos: Vector3, target: Vector3, ff: Vector3, vMax: number, out: Vector3) {
  out.subVectors(target, pos)
  const e = out.length()
  if (e > 1e-6) out.multiplyScalar(Math.min(vMax, LIMITS.kp * e, Math.sqrt(1.4 * LIMITS.aMax * e)) / e)
  else out.set(0, 0, 0)
  return capVelocity(out.add(ff), vMax)
}

/** Track the desired velocity with bounded acceleration and integrate position (semi-implicit Euler). */
export function integrate(u: UAVState, vDes: Vector3, dt: number) {
  const a = u.acc.subVectors(vDes, u.vel).divideScalar(LIMITS.tau)
  const h = Math.hypot(a.x, a.z)
  if (h > LIMITS.aMax) {
    a.x *= LIMITS.aMax / h
    a.z *= LIMITS.aMax / h
  }
  a.y = clamp(a.y, -LIMITS.azMax, LIMITS.azMax)
  u.vel.addScaledVector(a, dt)
  u.pos.addScaledVector(u.vel, dt)
}

/** Soft repulsion from neighbours, added to the desired velocity. */
export function separationVelocity(u: UAVState, all: UAVState[], out: Vector3) {
  for (const o of all) {
    if (o === u || o.role === 'landed') continue
    t1.subVectors(u.pos, o.pos)
    const d = t1.length()
    if (d > 1e-6 && d < SEP.soft) out.addScaledVector(t1, (((SEP.soft - d) / SEP.soft) * SEP.gain) / d)
  }
  return out
}

/** Soft repulsion from obstacle surfaces within `range` metres. */
export function obstacleRepulsion(pos: Vector3, out: Vector3, range = 5, gain = 8) {
  for (const b of INFLATED) {
    b.clampPoint(pos, t1)
    const d = t1.distanceTo(pos)
    if (d > 1e-6 && d < range) out.addScaledVector(t1.sub(pos).negate(), (((range - d) / range) * gain) / d)
  }
  return out
}

/**
 * Climb-over rule: if the straight xz path from `from` to `to` crosses an obstacle footprint,
 * return the altitude that clears its roof by `margin`; 0 if the path is clear.
 */
export function clearance(from: Vector3, to: Vector3, margin = 4) {
  let top = 0
  for (const b of INFLATED) if (b.max.y + margin > top && segmentHitsRect(from.x, from.z, to.x, to.z, b)) top = b.max.y + margin
  return top
}

function segmentHitsRect(ax: number, az: number, bx: number, bz: number, b: Box3) {
  // Liang–Barsky clip of the segment against the box's xz rectangle
  let t0 = 0
  let t1 = 1
  const dx = bx - ax
  const dz = bz - az
  const p = [-dx, dx, -dz, dz]
  const q = [ax - b.min.x, b.max.x - ax, az - b.min.z, b.max.z - az]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false
    } else {
      const r = q[i] / p[i]
      if (p[i] < 0) t0 = Math.max(t0, r)
      else t1 = Math.min(t1, r)
      if (t0 > t1) return false
    }
  }
  return true
}

/** Hard constraints: push out of (inflated) obstacles along the shallowest face, stay inside the world. */
export function resolveCollisions(u: UAVState) {
  const p = u.pos
  const v = u.vel
  for (const b of INFLATED) {
    if (!b.containsPoint(p)) continue
    const pen = [p.x - b.min.x, b.max.x - p.x, p.z - b.min.z, b.max.z - p.z, b.max.y - p.y, b.min.y > 0.5 ? p.y - b.min.y : Infinity]
    let k = 0
    for (let i = 1; i < pen.length; i++) if (pen[i] < pen[k]) k = i
    if (k === 0) (p.x = b.min.x), (v.x = Math.min(v.x, 0))
    else if (k === 1) (p.x = b.max.x), (v.x = Math.max(v.x, 0))
    else if (k === 2) (p.z = b.min.z), (v.z = Math.min(v.z, 0))
    else if (k === 3) (p.z = b.max.z), (v.z = Math.max(v.z, 0))
    else if (k === 4) (p.y = b.max.y), (v.y = Math.max(v.y, 0))
    else (p.y = b.min.y), (v.y = Math.min(v.y, 0))
  }
  const H = WORLD.half
  if (Math.abs(p.x) > H) (p.x = clamp(p.x, -H, H)), (v.x = 0)
  if (Math.abs(p.z) > H) (p.z = clamp(p.z, -H, H)), (v.z = 0)
  if (p.y < WORLD.ground) (p.y = WORLD.ground), (v.y = Math.max(v.y, 0))
  if (p.y > WORLD.ceiling) (p.y = WORLD.ceiling), (v.y = Math.min(v.y, 0))
}

/** Hard separation: push any pair closer than SEP.hard apart symmetrically. */
export function separatePairs(all: UAVState[]) {
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i].pos
      const b = all[j].pos
      t1.subVectors(a, b)
      const d = t1.length()
      if (d >= SEP.hard) continue
      if (d < 1e-6) t1.set(Math.cos(i + j), 0, Math.sin(i + j)) // deterministic split for coincident UAVs
      else t1.divideScalar(d)
      const push = (SEP.hard - d) / 2
      a.addScaledVector(t1, push)
      b.addScaledVector(t1, -push)
    }
}
