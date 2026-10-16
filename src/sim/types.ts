import type { Vector3 } from 'three'

export type Role = 'leader' | 'escort' | 'rtb' | 'landed'
export type FormationId = 'vee' | 'line' | 'diamond' | 'ring' | 'column' | 'custom'
export type LeaderControl = 'manual' | 'mission'
export type ScenarioId = 'preview' | 'free' | 'swarm' | 'mission'

/** Full simulated state of one UAV. World frame: x east, y up, -z north. */
export interface UAVState {
  id: number
  pos: Vector3
  prevPos: Vector3 // position at the previous fixed step, for render interpolation
  vel: Vector3
  acc: Vector3
  yaw: number // rad, 0 = facing -z; forward = (-sin yaw, 0, -cos yaw)
  energy: number // Wh remaining
  capacity: number // Wh
  role: Role
  station: number // index into the current formation stations, -1 = none
  landedAt: number // sim time of the last landing
  distance: number // metres flown
}

/** Pilot command for the leader in manual mode. Axes are in [-1, 1]. */
export interface ControlInput {
  forward: number
  right: number
  up: number
  boost: boolean
  yaw: number // desired heading, rad
}

export interface Waypoint {
  id: number
  pos: Vector3 // y = altitude
}

export interface ScenarioConfig {
  id: ScenarioId
  name: string
  count: number
  formation: FormationId
  spacing: number
  leaderControl: LeaderControl
  missionRunning: boolean
  loop: boolean
  startAlt: number
  checkpoints: boolean // free flight: waypoints are fly-through checkpoints for a manual pilot
  waypoints: [x: number, z: number, alt: number][]
}

// ---- Replaceable models: assign a new function on `sim.models` to plug in a research version ----

/** Electrical power draw in watts for the UAV's current state. */
export type PowerModel = (u: UAVState) => number
/** Link quality in [0, 1] between two positions. */
export type LinkModel = (a: Vector3, b: Vector3) => number
/** Whether `observer`'s sensor can see `target`. */
export type VisibilityModel = (observer: UAVState, target: Vector3) => boolean
/** Station index for each UAV position (same order as `positions`). */
export type StationAssigner = (positions: Vector3[], stations: Vector3[]) => number[]

/** Produces the leader's next goal. Swap with a planner that implements the same contract. */
export interface MissionController {
  waypoints: Waypoint[]
  index: number
  loop: boolean
  reset(): void
  /** Advance past waypoints within `accept` metres of `pos`; return the active waypoint or null when done. */
  update(pos: Vector3, accept: number): Waypoint | null
  /** Mission completion in [0, 1]. */
  progress(pos: Vector3): number
}
