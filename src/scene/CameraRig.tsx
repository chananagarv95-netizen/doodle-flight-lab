import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { axis, isDown } from '../input'
import { WORLD } from '../sim/world'
import { sim, useUI } from '../state'
import { updateAudio } from '../audio'

const ground = new Plane(new Vector3(0, 1, 0), 0)
const raycaster = new Raycaster()
const ndc = new Vector2()
const tmp = new Vector3()
const target = new Vector3()

export function CameraRig() {
  const { camera, gl } = useThree()
  const cam = camera as PerspectiveCamera
  const s = useRef({
    chaseYaw: 0,
    chasePitch: 0.28,
    chaseDist: 14,
    freeYaw: 0,
    freePitch: 0.2,
    freePos: new Vector3(0, 20, 40),
    orbitYaw: 0.7,
    orbitPitch: 0.75,
    orbitDist: 70,
    focus: new Vector3(),
    resetSeen: -1,
    mode: '',
  }).current

  // ------------------------------------------------------------ pointer input
  useEffect(() => {
    const el = gl.domElement
    let down: { x: number; y: number; button: number; moved: number; wp: number | null } | null = null

    const screenOf = (p: Vector3) => {
      tmp.copy(p).project(cam)
      const r = el.getBoundingClientRect()
      return { x: r.left + ((tmp.x + 1) / 2) * r.width, y: r.top + ((1 - tmp.y) / 2) * r.height, behind: tmp.z > 1 }
    }
    const groundAt = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      raycaster.setFromCamera(ndc, cam)
      const hit = raycaster.ray.intersectPlane(ground, new Vector3())
      if (!hit || hit.distanceTo(cam.position) > 900) return null
      return hit.clampScalar(-WORLD.half + 5, WORLD.half - 5)
    }
    const nearest = (e: PointerEvent, pts: { id: number; p: Vector3 }[], radius: number) => {
      let best: number | null = null
      let bd = radius
      for (const { id, p } of pts) {
        const q = screenOf(p)
        const d = Math.hypot(q.x - e.clientX, q.y - e.clientY)
        if (!q.behind && d < bd) (bd = d), (best = id)
      }
      return best
    }
    const look = (dx: number, dy: number) => {
      const st = useUI.getState().settings
      const k = 0.0025 * st.sensitivity
      const iy = st.invertY ? -1 : 1
      const m = useUI.getState().camMode
      if (m === 'chase') (s.chaseYaw -= dx * k), (s.chasePitch = clamp(s.chasePitch + dy * k * iy, -0.25, 1.35))
      else if (m === 'free') (s.freeYaw -= dx * k), (s.freePitch = clamp(s.freePitch + dy * k * iy, -1.5, 1.5))
      else (s.orbitYaw -= dx * k * 1.5), (s.orbitPitch = clamp(s.orbitPitch + dy * k * 1.5 * iy, 0.05, 1.5))
    }

    const onDown = (e: PointerEvent) => {
      const ui = useUI.getState()
      if (ui.screen !== 'play' || ui.paused) return
      down = { x: e.clientX, y: e.clientY, button: e.button, moved: 0, wp: null }
      if (ui.editMode && e.button === 0) {
        const id = nearest(e, sim.mission.waypoints.flatMap((w) => [{ id: w.id, p: w.pos }, { id: w.id, p: w.pos.clone().setY(0) }]), 22)
        if (id !== null) {
          down.wp = id
          ui.set({ selectedWp: id })
        }
      }
    }
    const onMove = (e: PointerEvent) => {
      if (document.pointerLockElement === el) return look(e.movementX, e.movementY)
      if (!down) return
      down.moved += Math.abs(e.movementX) + Math.abs(e.movementY)
      if (down.wp !== null) {
        const p = groundAt(e)
        if (p) sim.moveWaypoint(down.wp, p.x, p.z)
        return
      }
      if (useUI.getState().editMode && down.button === 0) return // left button is for editing; rotate with right-drag
      look(e.movementX, e.movementY)
    }
    const onUp = (e: PointerEvent) => {
      if (!down) return
      const ui = useUI.getState()
      const click = down.moved < 5 && down.button === 0
      const wasWp = down.wp
      down = null
      if (!click || ui.screen !== 'play' || ui.paused) return
      if (ui.editMode) {
        if (wasWp !== null) return
        const p = groundAt(e)
        if (!p) return
        const last = sim.mission.waypoints.at(-1)
        ui.set({ selectedWp: sim.addWaypoint(p.x, p.z, last ? last.pos.y : 14) })
      } else if (ui.camMode === 'orbit') {
        const id = nearest(e, sim.drones.map((u) => ({ id: u.id, p: u.pos })), 40)
        if (id !== null) ui.select(id)
      } else if (document.pointerLockElement !== el) {
        // explicit click on the scene → capture the mouse
        try {
          ;(el.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {})
        } catch {
          /* not supported: drag-to-look still works */
        }
      }
    }
    const onWheel = (e: WheelEvent) => {
      const ui = useUI.getState()
      if (ui.screen !== 'play') return
      e.preventDefault()
      const f = Math.exp(e.deltaY * 0.001)
      if (ui.camMode === 'chase') s.chaseDist = clamp(s.chaseDist * f, 5, 45)
      else if (ui.camMode === 'orbit') s.orbitDist = clamp(s.orbitDist * f, 6, 320)
    }
    const onLock = () => useUI.getState().set({ locked: document.pointerLockElement === el })
    const noMenu = (e: Event) => e.preventDefault()

    el.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('contextmenu', noMenu)
    document.addEventListener('pointerlockchange', onLock)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('contextmenu', noMenu)
      document.removeEventListener('pointerlockchange', onLock)
      if (document.pointerLockElement === el) document.exitPointerLock()
    }
  }, [gl, cam, s])

  // ------------------------------------------------------------ per frame
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const ui = useUI.getState()
    const L = sim.leader
    const sel = sim.drones.find((u) => u.id === ui.selected) ?? L
    target.lerpVectors(sel.prevPos, sel.pos, sim.alpha)
    const input = sim.input
    input.forward = input.right = input.up = 0
    input.boost = isDown('ShiftLeft') || isDown('ShiftRight')

    if (cam.fov !== ui.settings.fov) {
      cam.fov = ui.settings.fov
      cam.updateProjectionMatrix()
    }

    if (ui.screen === 'menu') {
      // slow cinematic orbit around the preview formation, framed in the space beside the menu card
      const t = state.clock.elapsedTime * 0.06
      s.focus.lerp(target, 1 - Math.exp(-3 * dt))
      cam.position.set(Math.sin(t) * 62, 26, Math.cos(t) * 62).add(s.focus)
      cam.lookAt(s.focus.x, s.focus.y - 4, s.focus.z)
      const w = state.size.width
      const h = state.size.height
      if (w > 1000) cam.setViewOffset(w, h, -w * 0.22, 0, w, h)
      else cam.clearViewOffset()
      s.mode = ''
      updateAudio(0, false)
      return
    }
    if (cam.view?.enabled) cam.clearViewOffset()

    const snap = s.resetSeen !== sim.resetCount || s.mode !== ui.camMode
    if (s.resetSeen !== sim.resetCount) {
      s.resetSeen = sim.resetCount
      s.chaseYaw = L.yaw
      s.chaseDist = sim.drones.length > 1 ? 30 : 13 // frame the whole formation
      s.chasePitch = sim.drones.length > 1 ? 0.38 : 0.28
      if (ui.scenario === 'mission') s.orbitDist = 110
    }
    if (s.mode !== ui.camMode) {
      // carry the current view into the new mode instead of snapping
      cam.getWorldDirection(tmp)
      s.freePos.copy(cam.position)
      s.freeYaw = Math.atan2(-tmp.x, -tmp.z)
      s.freePitch = -Math.asin(clamp(tmp.y, -1, 1))
      s.mode = ui.camMode
    }

    const playing = !ui.paused
    const fwd = axis(['KeyW'], ['KeyS'])
    const right = axis(['KeyD'], ['KeyA'])
    const up = axis(['Space'], ['ControlLeft', 'ControlRight', 'KeyC'])
    const yawKeys = axis(['KeyQ', 'ArrowLeft'], ['KeyE', 'ArrowRight']) * 1.8 * dt
    const pitchKeys = axis(['ArrowDown'], ['ArrowUp']) * 1.2 * dt

    if (ui.camMode === 'chase') {
      if (playing) {
        s.chaseYaw += yawKeys
        s.chasePitch = clamp(s.chasePitch + pitchKeys, -0.25, 1.35)
        input.forward = fwd
        input.right = right
        input.up = up
      }
      input.yaw = s.chaseYaw
      s.focus.lerp(target, snap ? 1 : 1 - Math.exp(-12 * dt))
      const cp = Math.cos(s.chasePitch)
      cam.position.set(Math.sin(s.chaseYaw) * cp, Math.sin(s.chasePitch), Math.cos(s.chaseYaw) * cp).multiplyScalar(s.chaseDist).add(s.focus)
      cam.position.y = Math.max(0.8, cam.position.y + 1.5)
      cam.lookAt(s.focus.x, s.focus.y + 1.5, s.focus.z)
    } else if (ui.camMode === 'free') {
      // spectator camera; the UAV holds its position
      input.yaw = L.yaw
      if (playing) {
        s.freeYaw += yawKeys
        s.freePitch = clamp(s.freePitch + pitchKeys, -1.5, 1.5)
        const sp = (input.boost ? 60 : 22) * dt
        cam.getWorldDirection(tmp)
        s.freePos.addScaledVector(tmp, fwd * sp)
        s.freePos.addScaledVector(new Vector3(Math.cos(s.freeYaw), 0, -Math.sin(s.freeYaw)), right * sp)
        s.freePos.y = clamp(s.freePos.y + up * sp, 0.8, 250)
      }
      cam.position.copy(s.freePos)
      cam.rotation.set(-s.freePitch, s.freeYaw, 0, 'YXZ')
    } else {
      if (playing) {
        s.orbitYaw += yawKeys
        s.orbitPitch = clamp(s.orbitPitch + pitchKeys, 0.05, 1.5)
      }
      if (ui.editMode) {
        // editing: WASD pans the map instead of flying
        if (playing) {
          const sp = s.orbitDist * 0.9 * dt
          tmp.set(right, 0, -fwd).applyAxisAngle(new Vector3(0, 1, 0), s.orbitYaw).multiplyScalar(sp)
          s.focus.add(tmp).clampScalar(-WORLD.half, WORLD.half)
          s.focus.y = 0
        }
        if (snap) s.focus.set(target.x, 0, target.z)
        input.yaw = L.yaw
      } else {
        if (playing && (fwd || right || up)) {
          input.forward = fwd
          input.right = right
          input.up = up
          input.yaw = s.orbitYaw
        } else input.yaw = L.yaw
        s.focus.lerp(target, snap ? 1 : 1 - Math.exp(-10 * dt))
      }
      const cp = Math.cos(s.orbitPitch)
      cam.position.set(Math.sin(s.orbitYaw) * cp, Math.sin(s.orbitPitch), Math.cos(s.orbitYaw) * cp).multiplyScalar(s.orbitDist).add(s.focus)
      cam.position.y = Math.max(0.8, cam.position.y)
      cam.lookAt(s.focus)
    }
    updateAudio(Math.hypot(L.vel.x, L.vel.z) + Math.abs(L.vel.y), !ui.paused && L.role !== 'landed')
  })

  return null
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
