import { useState, type ReactNode } from 'react'
import { FORMATIONS } from '../sim/formation'
import { MAX_DRONES } from '../sim/sim'
import { SCENARIOS } from '../scenarios'
import { sim, useUI } from '../state'
import { Bar, pct, roleName } from './Hud'

/** Mutate the sim, then refresh the HUD snapshot immediately so controls don't lag a tick. */
const act = (fn: () => void) => {
  fn()
  useUI.getState().set({ hud: sim.snapshot() })
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export function LabPanel() {
  const ui = useUI()
  const h = ui.hud
  const multi = ui.scenario !== 'free'
  return (
    <aside className="panel card">
      <header>
        <b>lab panel</b>
        <button className="x" title="hide panel" onClick={() => ui.toggle('showPanel')}>
          ◂ hide
        </button>
      </header>

      {multi && (
        <Section title="formation">
          <div className="seg wrap">
            {FORMATIONS.map((f) => (
              <button key={f.id} className={h.formation === f.id ? 'on' : ''} onClick={() => act(() => sim.setFormation(f.id))}>
                {f.label}
              </button>
            ))}
          </div>
          {h.formation === 'custom' && <CustomStations />}
          <label>
            UAVs <b>{h.count}</b>
            <input type="range" min={1} max={MAX_DRONES} value={h.count} onChange={(e) => act(() => sim.setCount(+e.target.value))} />
          </label>
          <label>
            spacing <b>{sim.spacing} m</b>
            <input type="range" min={4} max={16} value={sim.spacing} onChange={(e) => act(() => sim.setSpacing(+e.target.value))} />
          </label>
          <div className="seg">
            leader
            <button className={h.leaderControl === 'manual' ? 'on' : ''} onClick={() => act(() => (sim.leaderControl = 'manual'))}>
              manual
            </button>
            <button className={h.leaderControl === 'mission' ? 'on' : ''} onClick={() => act(() => (sim.leaderControl = 'mission'))}>
              autopilot
            </button>
          </div>
        </Section>
      )}

      {multi && (ui.scenario === 'mission' || h.leaderControl === 'mission') && <MissionSection />}

      <Section title="overlays">
        <div className="seg wrap">
          {(
            [
              ['guides', 'guides G'],
              ['labels', 'labels L'],
              ['links', 'links N'],
              ['vision', 'sensor O'],
              ['trail', 'trail T'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={ui[k] ? 'on' : ''} onClick={() => ui.toggle(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="seg">
          camera
          {(['chase', 'free', 'orbit'] as const).map((m) => (
            <button key={m} className={ui.camMode === m ? 'on' : ''} onClick={() => ui.setCam(m)}>
              {m}
            </button>
          ))}
        </div>
      </Section>

      <DroneCard />
    </aside>
  )
}

function CustomStations() {
  const [text, setText] = useState(sim.customText)
  const [bad, setBad] = useState(false)
  const apply = () => setBad(!sim.setCustom(text))
  return (
    <label>
      custom stations <span className="dim">x,z; … (m, right / behind)</span>
      <input
        type="text"
        className={bad ? 'bad' : ''}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => e.key === 'Enter' && apply()}
      />
      {bad && <span className="err">couldn't read that — use "x,z; x,z", |value| ≤ 60, not on the leader</span>}
    </label>
  )
}

function MissionSection() {
  const ui = useUI()
  const h = ui.hud
  const done = h.waypoints.length > 0 && h.wpIndex >= h.waypoints.length
  const sel = h.waypoints.find((w) => w.id === ui.selectedWp)
  return (
    <Section title="mission">
      <div className="row">
        <button
          className={`btn sm ${h.missionRunning && !done ? '' : 'red'}`}
          disabled={!h.waypoints.length}
          onClick={() =>
            act(() => {
              sim.leaderControl = 'mission'
              if (done) sim.mission.reset()
              sim.missionRunning = done || !sim.missionRunning
              if (sim.missionRunning) ui.setEdit(false) // let the camera follow the formation
            })
          }
        >
          {h.missionRunning && !done ? '❚❚ hold' : done ? '▶ fly again' : '▶ start'}
        </button>
        <button className="btn sm ghost" onClick={() => ui.restart()}>
          ↺ reset
        </button>
        <label className="check">
          <input type="checkbox" checked={h.loop} onChange={(e) => act(() => ((sim.mission.loop = e.target.checked), sim.wpVersion++))} /> loop
        </label>
      </div>
      <div className="progress">
        progress <Bar value={h.progress} warn={-1} /> {pct(h.progress)}
      </div>
      <button className={`btn sm ${ui.editMode ? 'red' : 'outline'}`} onClick={() => ui.setEdit(!ui.editMode)}>
        ✎ {ui.editMode ? 'editing waypoints' : 'edit waypoints'} (M)
      </button>
      {ui.editMode && <p className="dim">click the ground to add · drag a marker to move · Del deletes the selected one</p>}
      <ol className="wps">
        {h.waypoints.map((w, i) => (
          <li key={w.id} className={`${w.id === ui.selectedWp ? 'on' : ''} ${i === h.wpIndex ? 'active' : i < h.wpIndex ? 'done' : ''}`} onClick={() => ui.set({ selectedWp: w.id })}>
            <span>
              {i + 1}. ({w.x.toFixed(0)}, {w.z.toFixed(0)})
            </span>
            <span>{w.alt.toFixed(0)} m</span>
          </li>
        ))}
        {!h.waypoints.length && <li className="dim">no waypoints yet — turn on editing and click the ground</li>}
      </ol>
      {sel && (
        <div className="wp-edit">
          <label>
            waypoint altitude <b>{sel.alt.toFixed(0)} m</b>
            <input type="range" min={3} max={70} value={Math.round(sel.alt)} onChange={(e) => act(() => sim.setWaypointAlt(sel.id, +e.target.value))} />
          </label>
          <button className="btn sm ghost" onClick={() => act(() => (sim.deleteWaypoint(sel.id), ui.set({ selectedWp: null })))}>
            delete waypoint
          </button>
        </div>
      )}
      <div className="row">
        <button className="btn sm ghost" onClick={() => act(() => (sim.clearWaypoints(), ui.set({ selectedWp: null })))}>
          clear all
        </button>
        <button
          className="btn sm ghost"
          onClick={() =>
            act(() => {
              sim.clearWaypoints()
              for (const [x, z, alt] of SCENARIOS[ui.scenario].waypoints) sim.addWaypoint(x, z, alt)
              ui.set({ selectedWp: null })
            })
          }
        >
          default route
        </button>
      </div>
    </Section>
  )
}

function DroneCard() {
  const ui = useUI()
  const h = ui.hud
  const d = h.drones.find((x) => x.id === ui.selected)
  if (!d) return null
  const f = (x: number | null, n = 1) => (x === null ? '—' : x.toFixed(n))
  return (
    <Section title={`selected · ${d.label}`}>
      <div className="seg wrap">
        {h.drones.map((x, i) => (
          <button key={x.id} className={x.id === d.id ? 'on' : ''} onClick={() => ui.select(x.id)} title={`key ${i + 1}`}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="kv">
        <span>role</span>
        <b>{roleName(d, h.leaderId)}</b>
        <span>battery</span>
        <b>
          <Bar value={d.battery} /> {pct(d.battery)}
        </b>
        <span>power</span>
        <b>{d.power.toFixed(0)} W</b>
        <span>flown</span>
        <b>{d.distance.toFixed(0)} m</b>
        {d.desired && (
          <>
            <span>station</span>
            <b>
              ({d.desired[0].toFixed(0)}, {d.desired[1].toFixed(0)}) → ({d.actual[0].toFixed(1)}, {d.actual[1].toFixed(1)})
            </b>
            <span>station error</span>
            <b>{f(d.err, 2)} m</b>
          </>
        )}
        {d.id !== h.leaderId && (
          <>
            <span>link to leader</span>
            <b>{pct(d.link)}</b>
          </>
        )}
        <span>nearest UAV</span>
        <b>{f(d.sep)} m</b>
      </div>
      <button className="btn sm ghost" onClick={() => act(() => sim.drain(d.id))}>
        drain 20% battery (demo)
      </button>
      <p className="dim">simplified energy model — not a validated endurance prediction</p>
    </Section>
  )
}
