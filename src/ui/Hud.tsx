import { fmtTime, type DroneSnap } from '../sim/sim'
import { FORMATIONS } from '../sim/formation'
import { useUI } from '../state'
import { Help } from './Menus'
import { LabPanel } from './LabPanel'

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export const pct = (x: number) => `${Math.round(x * 100)}%`
export const roleName = (d: DroneSnap, leaderId: number) => (d.id === leaderId ? 'leader' : d.role === 'rtb' ? 'returning' : d.role === 'landed' ? 'battery swap' : 'escort')

export function Bar({ value, warn = 0.3 }: { value: number; warn?: number }) {
  return (
    <span className={`bar ${value < warn ? 'low' : ''}`}>
      <i style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  )
}

export function Hud() {
  const ui = useUI()
  const h = ui.hud
  const sel = h.drones.find((d) => d.id === ui.selected) ?? h.drones[0]
  const airborne = h.drones.filter((d) => d.role !== 'landed').length
  const mission = ui.scenario === 'free' ? 'checkpoint' : 'waypoint'
  const showMission = ui.scenario !== 'swarm' || h.leaderControl === 'mission'

  if (!ui.showHud)
    return (
      <div className="hud">
        <div className="hint">
          <kbd>U</kbd> show HUD
        </div>
      </div>
    )

  let hint = ''
  if (ui.editMode) hint = 'click ground: add waypoint · drag a marker: move · Del: delete · right-drag: rotate · WASD: pan · wheel: zoom'
  else if (ui.camMode === 'orbit') hint = 'drag to rotate · wheel to zoom · click a UAV to select · WASD flies the leader'
  else if (ui.locked) hint = 'mouse captured — Esc releases it'
  else hint = ui.camMode === 'free' ? 'free-look: WASD moves the camera, the UAV holds · click to capture mouse' : 'click the scene to capture the mouse (or drag to look)'

  return (
    <div className="hud">
      <div className="hud-tl">
        <div className="mission-name">{h.scenario}</div>
        <div className="time">T+ {fmtTime(h.time)}</div>
        <span className={`chip ${ui.paused ? 'red' : ''}`}>{ui.paused ? 'PAUSED' : 'RUNNING'}</span>
      </div>

      <div className="hud-tr">
        {h.count > 1 && (
          <div>
            formation <b>{FORMATIONS.find((f) => f.id === h.formation)?.label}</b>
          </div>
        )}
        <div>
          UAVs <b>{airborne}</b>/{h.count} airborne
        </div>
        {showMission && h.waypoints.length > 0 && (
          <div className="progress">
            {mission} <b>{Math.min(h.wpIndex + 1, h.waypoints.length)}</b>/{h.waypoints.length}
            <Bar value={h.progress} warn={-1} />
          </div>
        )}
        <div className="dim">
          cam <b>{ui.camMode}</b> <kbd>V</kbd> · keys <kbd>H</kbd>
        </div>
      </div>

      {sel && (
        <div className="hud-bl">
          <div className="uav-name">
            {sel.label} <small>· {roleName(sel, h.leaderId)}</small>
          </div>
          <div className="battery">
            BAT <Bar value={sel.battery} /> <b>{pct(sel.battery)}</b>
          </div>
          <div className="gauges">
            <span>
              ALT<b>{sel.alt.toFixed(1)}</b>m
            </span>
            <span>
              H-SPD<b>{sel.hs.toFixed(1)}</b>m/s
            </span>
            <span>
              V-SPD<b>{sel.vs.toFixed(1)}</b>m/s
            </span>
            <span>
              HDG<b>{String(Math.round(sel.heading) % 360).padStart(3, '0')}°</b>
              {COMPASS[Math.round(sel.heading / 45) % 8]}
            </span>
          </div>
        </div>
      )}

      <div className="hud-bc">
        <div className="events">
          {h.events.map((e, i) => (
            <div key={`${e}${i}`}>{e}</div>
          ))}
        </div>
        <div className="hint">{hint}</div>
      </div>

      {(ui.camMode === 'chase' || ui.camMode === 'free') && !ui.editMode && <div className="reticle" />}

      {ui.showPanel ? (
        <LabPanel />
      ) : (
        <button className="btn ghost panel-open" onClick={() => ui.toggle('showPanel')}>
          lab panel ▸
        </button>
      )}

      {(ui.links || ui.vision) && (
        <div className="legend card">
          {ui.links && (
            <>
              <div>
                <i className="ln ink" /> strong link <i className="ln red" /> weak link
              </div>
              <div>
                <i className="ln dash" /> line of sight blocked
              </div>
            </>
          )}
          {ui.vision && (
            <div>
              <i className="ln red" /> sensor cone (110°, 60 m) &amp; UAVs in view
            </div>
          )}
          <div className="dim">geometric estimates — not RF or sensor models</div>
        </div>
      )}

      {ui.showTelemetry && <Telemetry />}
      {ui.showKeys && (
        <div className="modal card">
          <h2>controls</h2>
          <Help />
          <button className="btn ghost" onClick={() => ui.toggle('showKeys')}>
            close (H)
          </button>
        </div>
      )}
    </div>
  )
}

function Telemetry() {
  const ui = useUI()
  const h = ui.hud
  const f = (x: number | null, d = 1) => (x === null ? '—' : x.toFixed(d))
  return (
    <div className="modal card telemetry">
      <h2>telemetry</h2>
      <p className="dim">
        leader at ({h.leaderPos.map((v) => v.toFixed(0)).join(', ')}) · formation error (RMS) <b>{f(h.formationError, 2)} m</b> · closest pair <b>{f(h.minSep)} m</b>
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>UAV</th>
              <th>role</th>
              <th>battery</th>
              <th>alt</th>
              <th>h-spd</th>
              <th>v-spd</th>
              <th>hdg</th>
              <th>station err</th>
              <th>desired → actual (m)</th>
              <th>link</th>
              <th>nearest</th>
            </tr>
          </thead>
          <tbody>
            {h.drones.map((d) => (
              <tr key={d.id} className={d.id === ui.selected ? 'on' : ''} onClick={() => ui.select(d.id)}>
                <td>{d.label}</td>
                <td>{roleName(d, h.leaderId)}</td>
                <td>{pct(d.battery)}</td>
                <td>{d.alt.toFixed(1)}</td>
                <td>{d.hs.toFixed(1)}</td>
                <td>{d.vs.toFixed(1)}</td>
                <td>{Math.round(d.heading)}°</td>
                <td>{f(d.err, 2)}</td>
                <td>{d.desired ? `(${d.desired.map((v) => v.toFixed(1)).join(', ')}) → (${d.actual.map((v) => v.toFixed(1)).join(', ')})` : '—'}</td>
                <td>{pct(d.link)}</td>
                <td>{f(d.sep)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dim">offsets in the leader frame: (right, behind). click a row to select · Tab closes</p>
    </div>
  )
}
