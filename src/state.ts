import { create } from 'zustand'
import { Simulation, type Snapshot } from './sim/sim'
import type { ScenarioId } from './sim/types'
import { SCENARIOS } from './scenarios'

/** The one simulation instance. Lives outside React so menus and re-renders can never restart it. */
export const sim = new Simulation(SCENARIOS.preview)
if (import.meta.env.DEV) Object.assign(window, { sim }) // console access while developing

export type CamMode = 'chase' | 'free' | 'orbit'
export type Overlay = 'help' | 'options' | 'scenario' | null

export interface Settings {
  sensitivity: number
  invertY: boolean
  fov: number
  quality: 'high' | 'low'
  audio: boolean
}

interface UI {
  screen: 'menu' | 'play'
  scenario: ScenarioId
  paused: boolean
  overlay: Overlay // sub-panel of the main menu or pause menu
  camMode: CamMode
  editMode: boolean
  selected: number
  selectedWp: number | null
  locked: boolean
  showHud: boolean
  showKeys: boolean
  showTelemetry: boolean
  showPanel: boolean
  guides: boolean
  labels: boolean
  links: boolean
  vision: boolean
  trail: boolean
  settings: Settings
  hud: Snapshot

  start(id: ScenarioId): void
  toMenu(): void
  setPaused(p: boolean): void
  restart(): void
  set(p: Partial<UI>): void
  toggle(k: 'showHud' | 'showKeys' | 'showTelemetry' | 'showPanel' | 'guides' | 'labels' | 'links' | 'vision' | 'trail'): void
  cycleCam(): void
  setCam(m: CamMode): void
  setEdit(on: boolean): void
  select(id: number): void
  setting<K extends keyof Settings>(k: K, v: Settings[K]): void
}

export const releaseMouse = () => {
  if (document.pointerLockElement) document.exitPointerLock()
}

const CAMS: CamMode[] = ['chase', 'free', 'orbit']

export const useUI = create<UI>()((set, get) => ({
  screen: 'menu',
  scenario: 'preview',
  paused: false,
  overlay: null,
  camMode: 'orbit',
  editMode: false,
  selected: 0,
  selectedWp: null,
  locked: false,
  showHud: true,
  showKeys: false,
  showTelemetry: false,
  showPanel: true,
  guides: true,
  labels: true,
  links: false,
  vision: false,
  trail: true,
  settings: { sensitivity: 1, invertY: false, fov: 70, quality: 'high', audio: false },
  hud: sim.snapshot(),

  start(id) {
    releaseMouse()
    sim.load(SCENARIOS[id])
    set({
      screen: 'play',
      scenario: id,
      paused: false,
      overlay: null,
      camMode: id === 'mission' ? 'orbit' : 'chase',
      editMode: id === 'mission',
      selected: sim.leaderId,
      selectedWp: null,
      showPanel: true,
      showTelemetry: false,
      hud: sim.snapshot(),
    })
  },
  toMenu() {
    releaseMouse()
    sim.load(SCENARIOS.preview)
    set({ screen: 'menu', scenario: 'preview', paused: false, overlay: null, camMode: 'orbit', editMode: false, selected: 0, showKeys: false, showTelemetry: false })
  },
  setPaused(p) {
    sim.paused = p
    if (p) releaseMouse()
    set({ paused: p, overlay: null })
  },
  restart() {
    sim.reset()
    sim.paused = false
    set({ paused: false, overlay: null, selected: sim.leaderId, hud: sim.snapshot() })
  },
  set: (p) => set(p),
  toggle: (k) => set({ [k]: !get()[k] } as Partial<UI>),
  cycleCam() {
    get().setCam(CAMS[(CAMS.indexOf(get().camMode) + 1) % CAMS.length])
  },
  setCam(m) {
    if (m === 'orbit') releaseMouse()
    set({ camMode: m, editMode: m === 'orbit' && get().editMode })
  },
  setEdit(on) {
    if (on) releaseMouse()
    set({ editMode: on, camMode: on ? 'orbit' : get().camMode, selectedWp: on ? get().selectedWp : null })
  },
  select: (id) => set({ selected: id }),
  setting: (k, v) => set({ settings: { ...get().settings, [k]: v } }),
}))
