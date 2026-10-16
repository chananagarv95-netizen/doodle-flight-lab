import { useEffect } from 'react'
import { isTyping } from './input'
import { FORMATIONS } from './sim/formation'
import { Stage } from './scene/Stage'
import { sim, useUI } from './state'
import { Hud } from './ui/Hud'
import { MainMenu, PauseMenu } from './ui/Menus'

const MENU_CYCLE = FORMATIONS.filter((f) => f.id !== 'custom').map((f) => f.id)

export function App() {
  const screen = useUI((s) => s.screen)
  const paused = useUI((s) => s.paused)

  useEffect(() => {
    // HUD reads a 10 Hz snapshot instead of re-rendering React every frame
    let lastLeader = sim.leaderId
    const tick = setInterval(() => {
      const ui = useUI.getState()
      if (ui.screen === 'menu') {
        const f = MENU_CYCLE[Math.floor(sim.time / 7) % MENU_CYCLE.length]
        if (f !== sim.formation) sim.setFormation(f)
      }
      const hud = sim.snapshot()
      let selected = ui.selected
      if (hud.leaderId !== lastLeader) {
        if (selected === lastLeader) selected = hud.leaderId // keep following the leader through a handover
        lastLeader = hud.leaderId
      }
      if (!hud.drones.some((d) => d.id === selected)) selected = hud.leaderId
      ui.set({ hud, selected })
    }, 100)

    let lockLostAt = 0
    const onLock = () => {
      if (!document.pointerLockElement) lockLostAt = performance.now()
    }
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.repeat) return
      const ui = useUI.getState()
      if (ui.screen === 'menu') {
        if (e.code === 'Escape') ui.set({ overlay: null })
        return
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        // Esc while the mouse is captured only releases it (the browser does that); the next Esc pauses
        if (e.code === 'Escape' && (document.pointerLockElement || performance.now() - lockLostAt < 300)) return
        if (ui.paused && ui.overlay) return ui.set({ overlay: null })
        if (!ui.paused && e.code === 'Escape' && (ui.showKeys || ui.showTelemetry)) return ui.set({ showKeys: false, showTelemetry: false })
        return ui.setPaused(!ui.paused)
      }
      if (ui.paused || e.metaKey || e.ctrlKey || e.altKey) return
      const n = /^Digit([1-8])$/.exec(e.code)
      if (n) {
        const d = sim.drones[+n[1] - 1]
        if (d) ui.select(d.id)
        return
      }
      switch (e.code) {
        case 'KeyV':
          return ui.cycleCam()
        case 'Tab':
          return ui.toggle('showTelemetry')
        case 'KeyR':
          return ui.restart()
        case 'KeyH':
          return ui.toggle('showKeys')
        case 'KeyU':
          return ui.toggle('showHud')
        case 'KeyG':
          return ui.toggle('guides')
        case 'KeyL':
          return ui.toggle('labels')
        case 'KeyN':
          return ui.toggle('links')
        case 'KeyO':
          return ui.toggle('vision')
        case 'KeyT':
          return ui.toggle('trail')
        case 'KeyM':
          if (ui.scenario !== 'free') ui.setEdit(!ui.editMode)
          return
        case 'Delete':
        case 'Backspace':
          if (ui.editMode && ui.selectedWp !== null) {
            sim.deleteWaypoint(ui.selectedWp)
            ui.set({ selectedWp: null, hud: sim.snapshot() })
          }
      }
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerlockchange', onLock)
    return () => {
      clearInterval(tick)
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerlockchange', onLock)
    }
  }, [])

  return (
    <div className="app">
      <Stage />
      <div className="paper-lines" />
      {screen === 'menu' ? <MainMenu /> : <Hud />}
      {screen === 'play' && paused && <PauseMenu />}
    </div>
  )
}
