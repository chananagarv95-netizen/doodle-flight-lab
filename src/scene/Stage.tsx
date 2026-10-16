import { useEffect } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Fog } from 'three'
import { sim, useUI } from '../state'
import { CameraRig } from './CameraRig'
import { Drones } from './Drones'
import { Environment } from './Environment'
import { Overlays } from './Overlays'
import { C, setPenScale } from './sketch'

/** Advances the fixed-step simulation before anything reads it this frame. */
function SimDriver() {
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    scene.fog = new Fog(C.paper, 130, 470)
  }, [scene])
  useFrame((_, dt) => sim.update(dt), -1)
  return null
}

export function Stage() {
  const quality = useUI((s) => s.settings.quality)
  useEffect(() => setPenScale(quality === 'high' ? 1 : 0.8), [quality])
  return (
    <Canvas
      className="stage"
      legacy
      linear
      flat
      dpr={quality === 'high' ? [1, 2] : 1}
      gl={{ antialias: true }}
      camera={{ fov: 70, near: 0.1, far: 1500, position: [60, 30, 60] }}
      onCreated={({ gl }) => gl.setClearColor(C.paper, 1)}
    >
      <SimDriver />
      <Environment />
      <Drones />
      <Overlays />
      <CameraRig />
    </Canvas>
  )
}
