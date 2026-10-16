import { Ray, Vector3 } from 'three'
import type { LinkModel, MissionController, PowerModel, UAVState, VisibilityModel, Waypoint } from './types'
import { OBSTACLES } from './world'

// ---------------- Energy (demonstration only, not validated endurance prediction) ----------------

/**
 * P = hover + k·v_h² + c·max(0, v_z). Capacity is deliberately tiny (12 Wh ≈ 4.5 min hover)
 * so battery effects are visible within a demo.
 */
export const ENERGY = { capacityWh: 12, hoverW: 160, dragK: 0.9, climbW: 30, idleW: 3, reserve: 0.2, cruise: 10, descent: 2.5, swapSeconds: 5 }

export const power: PowerModel = (u) => {
  if (u.role === 'landed') return ENERGY.idleW
  return ENERGY.hoverW + ENERGY.dragK * (u.vel.x ** 2 + u.vel.z ** 2) + ENERGY.climbW * Math.max(0, u.vel.y)
}

/** Wh needed to fly to `home` at cruise speed and descend to land from the current state. */
export function returnEnergy(u: UAVState, home: Vector3) {
  const d = Math.hypot(u.pos.x - home.x, u.pos.z - home.z)
  const cruiseW = ENERGY.hoverW + ENERGY.dragK * ENERGY.cruise ** 2
  return ((d / ENERGY.cruise) * cruiseW + (u.pos.y / ENERGY.descent) * ENERGY.hoverW) / 3600
}

// ---------------- Link & visibility (geometric estimates, not RF or sensor models) ----------------

const ray = new Ray()
const dir = new Vector3()
const hit = new Vector3()
const fwd = new Vector3()

export function lineOfSight(a: Vector3, b: Vector3) {
  dir.subVectors(b, a)
  const len = dir.length()
  if (len < 1e-6) return true
  ray.set(a, dir.divideScalar(len))
  for (const o of OBSTACLES) if (ray.intersectBox(o.box, hit) && hit.distanceTo(a) < len) return false
  return true
}

export const LINK = { range: 120, blockedFactor: 0.35 }

/** Quadratic fall-off to zero at `range`; an obstructed line of sight multiplies by `blockedFactor`. */
export const linkQuality: LinkModel = (a, b) => {
  const q = Math.max(0, 1 - (a.distanceTo(b) / LINK.range) ** 2)
  return lineOfSight(a, b) ? q : q * LINK.blockedFactor
}

export const SENSOR = { range: 60, halfFov: (55 * Math.PI) / 180, tilt: (15 * Math.PI) / 180 }

/** Forward camera, tilted down: inside range, inside the cone and with a clear line of sight. */
export const sees: VisibilityModel = (u, target) => {
  dir.subVectors(target, u.pos)
  const d = dir.length()
  if (d > SENSOR.range || d < 1e-6) return false
  const c = Math.cos(SENSOR.tilt)
  fwd.set(-Math.sin(u.yaw) * c, -Math.sin(SENSOR.tilt), -Math.cos(u.yaw) * c)
  if (fwd.dot(dir) / d < Math.cos(SENSOR.halfFov)) return false
  return lineOfSight(u.pos, target)
}

// ---------------- Waypoint mission ----------------

export class WaypointMission implements MissionController {
  waypoints: Waypoint[] = []
  index = 0
  loop = false

  reset() {
    this.index = 0
  }

  update(pos: Vector3, accept: number) {
    const n = this.waypoints.length
    if (!n) return null
    if (this.index >= n) {
      if (!this.loop) return null
      this.index = 0
    }
    if (this.waypoints[this.index].pos.distanceTo(pos) < accept) {
      this.index++
      if (this.loop && this.index >= n) this.index = 0
    }
    return this.waypoints[this.index] ?? null
  }

  progress(pos: Vector3) {
    const n = this.waypoints.length
    if (!n) return 0
    if (this.index >= n) return 1
    if (this.index === 0) return 0
    const a = this.waypoints[this.index - 1].pos
    const b = this.waypoints[this.index].pos
    const part = 1 - Math.min(1, b.distanceTo(pos) / Math.max(1, a.distanceTo(b)))
    return (this.index + part) / n
  }
}
