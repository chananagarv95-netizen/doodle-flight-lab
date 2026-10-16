import { fmtTime } from '../sim/sim'
import { setAudio } from '../audio'
import { useUI } from '../state'

export function Help() {
  return (
    <div className="help">
      <div>
        <h3>flying</h3>
        <p><kbd>W A S D</kbd> move · <kbd>Shift</kbd> boost</p>
        <p><kbd>Space</kbd> climb · <kbd>C</kbd> / <kbd>Ctrl</kbd> descend</p>
        <p><kbd>Q E</kbd> / <kbd>← →</kbd> turn · <kbd>↑ ↓</kbd> tilt camera</p>
        <p><kbd>Mouse</kbd> look (click the scene to capture, or drag)</p>
        <p><kbd>Wheel</kbd> zoom the chase / orbit camera</p>
        <p className="dim">tip: some browsers close the tab on Ctrl+W — use C to descend</p>
      </div>
      <div>
        <h3>lab</h3>
        <p><kbd>V</kbd> camera: chase → free-look → orbit</p>
        <p><kbd>1–8</kbd> select a UAV · <kbd>Tab</kbd> telemetry</p>
        <p><kbd>G</kbd> guides · <kbd>L</kbd> labels · <kbd>N</kbd> links · <kbd>O</kbd> sensor · <kbd>T</kbd> trail</p>
        <p><kbd>M</kbd> edit waypoints · <kbd>Del</kbd> delete waypoint</p>
        <p><kbd>R</kbd> restart · <kbd>Esc</kbd>/<kbd>P</kbd> pause · <kbd>H</kbd> keys · <kbd>U</kbd> hide HUD</p>
        <p className="dim">Esc first releases a captured mouse, then pauses</p>
      </div>
      <div className="wide">
        <h3>modes</h3>
        <p><b>Start Flight</b> — fly one quad through five red checkpoint rings.</p>
        <p><b>Swarm Lab</b> — you fly the leader (red); escorts hold formation stations. Switch formations and watch them re-form.</p>
        <p><b>Mission Editor</b> — click the ground to drop waypoints, drag to move, then press start; the formation follows the leader.</p>
      </div>
    </div>
  )
}

export function Options() {
  const st = useUI((s) => s.settings)
  const setting = useUI((s) => s.setting)
  return (
    <div className="options">
      <label>
        mouse sensitivity <b>{st.sensitivity.toFixed(1)}×</b>
        <input type="range" min={0.3} max={3} step={0.1} value={st.sensitivity} onChange={(e) => setting('sensitivity', +e.target.value)} />
      </label>
      <label>
        field of view <b>{st.fov}°</b>
        <input type="range" min={50} max={100} step={1} value={st.fov} onChange={(e) => setting('fov', +e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={st.invertY} onChange={(e) => setting('invertY', e.target.checked)} /> invert mouse Y
      </label>
      <div className="seg">
        quality
        {(['high', 'low'] as const).map((q) => (
          <button key={q} className={st.quality === q ? 'on' : ''} onClick={() => setting('quality', q)}>
            {q === 'high' ? 'crisp (retina)' : 'fast (1×)'}
          </button>
        ))}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={st.audio}
          onChange={(e) => {
            setting('audio', e.target.checked)
            setAudio(e.target.checked)
          }}
        />{' '}
        rotor hum (sound)
      </label>
    </div>
  )
}

export function MainMenu() {
  const overlay = useUI((s) => s.overlay)
  const { start, set } = useUI.getState()
  const back = (
    <button className="btn ghost" onClick={() => set({ overlay: null })}>
      ← back
    </button>
  )
  return (
    <div className="menu-wrap">
      <div className="card menu">
        {overlay === 'help' ? (
          <>
            <h2>how to play</h2>
            <Help />
            {back}
          </>
        ) : overlay === 'options' ? (
          <>
            <h2>options</h2>
            <Options />
            {back}
          </>
        ) : (
          <>
            <h1 className="title">DOODLE FLIGHT LAB</h1>
            <p className="subtitle">a sketchbook for autonomous flight</p>
            <button className="btn big" onClick={() => start('free')}>
              START FLIGHT<small>solo · fly a quad through the checkpoints</small>
            </button>
            <div className="row">
              <button className="btn red" onClick={() => start('swarm')}>
                SWARM LAB<small>leader + 4 escorts · live formations</small>
              </button>
              <button className="btn outline" onClick={() => start('mission')}>
                MISSION EDITOR<small>draw waypoints · run the mission</small>
              </button>
            </div>
            <div className="row">
              <button className="btn ghost" onClick={() => set({ overlay: 'help' })}>
                HOW TO PLAY
              </button>
              <button className="btn ghost" onClick={() => set({ overlay: 'options' })}>
                OPTIONS
              </button>
            </div>
            <p className="fine">a simulation &amp; visualisation playground · not connected to any real aircraft</p>
          </>
        )}
      </div>
    </div>
  )
}

export function PauseMenu() {
  const ui = useUI()
  const back = (
    <button className="btn ghost" onClick={() => ui.set({ overlay: null })}>
      ← back
    </button>
  )
  return (
    <div className="pause-wrap">
      <div className="pause">
        <h1 className="paused">PAUSED</h1>
        <p className="subtitle">
          {ui.hud.scenario} · T+ {fmtTime(ui.hud.time)}
        </p>
        {ui.overlay === 'help' ? (
          <div className="card">
            <Help />
            {back}
          </div>
        ) : ui.overlay === 'options' ? (
          <div className="card">
            <Options />
            {back}
          </div>
        ) : ui.overlay === 'scenario' ? (
          <div className="stack">
            <button className="btn" onClick={() => ui.start('free')}>Start Flight</button>
            <button className="btn" onClick={() => ui.start('swarm')}>Swarm Lab</button>
            <button className="btn" onClick={() => ui.start('mission')}>Mission Editor</button>
            {back}
          </div>
        ) : (
          <div className="stack">
            <button className="btn big" onClick={() => ui.setPaused(false)}>RESUME</button>
            <button className="btn red" onClick={() => ui.restart()}>restart scenario</button>
            <button className="btn outline" onClick={() => ui.set({ overlay: 'scenario' })}>change scenario</button>
            <div className="row">
              <button className="btn ghost" onClick={() => ui.set({ overlay: 'help' })}>controls</button>
              <button className="btn ghost" onClick={() => ui.set({ overlay: 'options' })}>options</button>
            </div>
            <button className="btn ghost" onClick={() => ui.toMenu()}>main menu</button>
          </div>
        )}
      </div>
    </div>
  )
}
