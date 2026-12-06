<div align="center">

<img src="docs/hero.svg" alt="Doodle Flight Lab - a pen sketches a flight path and a doodle quadcopter flies it" width="100%">

[![Play it live](https://img.shields.io/badge/▶_Play_it_live-doodle--flight--lab.vercel.app-2339d6?style=for-the-badge)](https://doodle-flight-lab.vercel.app)
![Three.js](https://img.shields.io/badge/Three.js-react--three--fiber-000?style=flat-square&logo=threedotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)

<img src="docs/flight-lab.gif" alt="The live 3D scene: a sketch-style city with a five-UAV formation (real capture, sped up)" width="640">

<sub>Real capture of the live 3D scene, sped up.</sub>

</div>

A browser-based 3D playground for UAV experiments, drawn as if someone sketched a city onto notebook paper with a blue pen. You can fly a quadcopter, run a leader–follower swarm through live formation changes, draw waypoint missions on the ground and inspect telemetry, all inside a real Three.js scene.

> Simulation and visualisation only. It is not connected to, and must not be connected to, any real aircraft, flight controller or hardware.

![Main menu with the live formation preview](docs/menu.jpg)
![Swarm Lab: diamond formation with link overlay](docs/swarm-lab.jpg)
![Mission Editor: the formation climbing over a building toward waypoint 2](docs/mission.jpg)


## Features

- **Notebook-sketch renderer.** Paper fills with world-space hatching on shadowed faces, hand-drawn outlines that overshoot their corners and get a lighter second pencil pass, ruled-paper overlay, horizon hills, clouds and sun doodles. Everything is procedural and seeded, with no downloaded models or textures.
- **Procedural quadcopters.** Body, canopy, four arms, motors, spinning two-blade props, prop discs, skids and a camera gimbal. The leader is drawn in red ink with a flag. Drones lean into their acceleration, and each has a drop line and ground shadow for depth.
- **Start Flight.** Fly one quad through five checkpoint rings with chase, free-look and orbit cameras.
- **Swarm Lab.** You fly the leader and 1–7 escorts hold stations. The presets are V, line, diamond, ring, column, and custom stations (typed as `x,z; x,z`). Escorts transition smoothly when you change formation, drone count or spacing.
- **Mission Editor.** Click the ground to add waypoints, drag markers to move them, delete with Del, and set each waypoint's altitude. Start, hold and loop the mission, with live progress. The formation follows the leader along the route.
- **Battery-aware demo.** Each UAV starts with a different charge. When a UAV can no longer get home with a 20 % reserve, it returns to the pad, swaps its battery (5 s) and rejoins. A low leader hands leadership to the escort with the most energy.
- **Link and visibility overlays.** Pairwise link-quality lines, dashed red where buildings block line of sight, and a sensor cone for the selected UAV with lines to the UAVs it can see.
- **HUD and telemetry.** Mission, sim time, status, active UAV, battery, altitude, horizontal and vertical speed, heading, UAV count, formation and progress. **Tab** opens a per-UAV table with role, station error, desired vs. actual offset in the leader frame, link quality and nearest neighbour. All values come from the simulation state.
- **Pause menu.** Pausing really stops the simulation clock. From it you can resume, restart, change scenario, view controls and options, or return to the main menu.

## Controls

| Key | Action |
| --- | --- |
| W A S D | move (relative to the camera) |
| Space / C or Ctrl | climb / descend |
| Shift | boost |
| Q E or ← → | turn; ↑ ↓ tilt camera |
| Mouse | look: click the scene to capture the mouse, or drag |
| Wheel | zoom the chase / orbit camera |
| V | camera: chase → free-look → orbit |
| 1–8 | select a UAV |
| Tab | telemetry table |
| G L N O T | guides, labels, links, sensor cone, trail |
| M | toggle waypoint editing (click ground = add, drag = move, Del = delete, right-drag = rotate, WASD = pan) |
| R | restart scenario |
| Esc / P | pause (Esc first releases a captured mouse) |
| H / U | key guide / hide HUD |

Some browsers close the tab on Ctrl+W, so use **C** to descend while moving forward.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # simulation unit tests (vitest)
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build
```

Requires Node 20+. Tested with Node 24 and Chrome on Apple Silicon (60 fps at 1.8× pixel ratio).

## Architecture

```
src/
  sim/                  pure TypeScript, no React or rendering
    types.ts            UAVState, ControlInput, Waypoint, ScenarioConfig, replaceable model types
    world.ts            seeded city layout (obstacle boxes), pad, world bounds
    movement.ts         kinematic controller, separation, obstacle avoidance and collisions
    formation.ts        formation presets, custom-station parser, station assignment
    models.ts           energy model, link-quality and visibility estimates, waypoint mission
    sim.ts              Simulation: fixed-step loop, roles, battery rule, user actions, snapshots
    sim.test.ts         unit tests
  scenarios.ts          scenario configs (menu preview, free flight, swarm, mission)
  state.ts              the single Simulation instance + Zustand UI store
  input.ts              held-key tracking (no page scroll, no stuck keys)
  scene/                React Three Fiber rendering; reads sim state each frame
    sketch.ts           pen materials, hatching shader, hand-drawn stroke builder
    Environment.tsx     city, towers, platform, pad, streets, sky doodles
    Drones.tsx          procedural quadcopter model, labels, selection, shadows
    Overlays.tsx        formation guides, waypoints/path, links, sensor cone, trail
    CameraRig.tsx       chase / free-look / orbit cameras, pointer lock, waypoint editing
    Stage.tsx           Canvas setup; drives the sim before anything renders
  ui/                   menus, HUD, telemetry, lab panel (notebook-styled DOM)
```

- **The simulation is decoupled from rendering.** `Simulation.update(dt)` runs fixed 1/60 s steps, and the renderer interpolates between the last two steps. React only re-renders the HUD from a 10 Hz snapshot.
- **The sim lives outside React**, so menu changes and re-renders never restart it. Scenarios change only through `start()`, `restart()` or `toMenu()`.
- **Determinism.** The city and strokes are seeded, there is no `Math.random` in the sim, assignment ties break by id, and the step size is fixed. The same inputs produce identical runs (covered by a test).

### Extension points

| To replace… | Swap… | Contract |
| --- | --- | --- |
| energy model | `sim.models.power` | `(u: UAVState) => watts` |
| link model | `sim.models.linkQuality` | `(a, b) => [0, 1]` |
| sensor visibility | `sim.models.sees` | `(observer, targetPos) => boolean` |
| station assignment | `sim.models.assign` | `(positions, stations) => stationIndex[]` |
| mission / planner | `sim.mission` | `MissionController` (`update`, `progress`, `reset`) |
| formation | add a case in `formationOffsets` | offsets in the leader frame (x right, z behind) |
| scenario | add an entry to `SCENARIOS` | `ScenarioConfig` |

These are seams for plugging in research code. The modularity doesn't make the demo models research-validated.

## Simulation assumptions and limitations

- **Kinematic point-mass model, not flight dynamics.** Velocity tracks a commanded velocity through a first-order lag (τ = 0.35 s) with bounded acceleration (7 m/s² horizontal, 6 m/s² vertical) and speed (12 m/s, 20 m/s boost, 5 m/s vertical). Attitude is visual only; there is no thrust, drag, wind or motor model.
- **Formation control.** Each escort runs a P controller toward its station, capped by a stopping-distance profile so it doesn't overshoot, plus the leader's velocity as feed-forward. The formation heading follows the leader's heading through a 1 s low-pass. Stations are assigned greedily by nearest pair, which is not optimal and can cross paths.
- **Separation and collisions.** Soft velocity repulsion starts below 6 m and a hard constraint keeps centres at least 3 m apart. Obstacles are axis-aligned boxes inflated by a 1.6 m UAV radius: soft repulsion within 5 m, and hard push-out along the shallowest face.
- **Obstacle avoidance is a basic climb-over rule.** If the straight path to a goal crosses a building footprint, the UAV climbs to roof + 4 m (plus the inflation margin) and creeps horizontally until it is high enough. There is no path planning around obstacles, and UAVs can get pinned against walls in contrived setups. In manual flight you rely on the soft repulsion and hard collisions.
- **Energy is demonstration-only.** P = 160 W + 0.9·v_h² + 30·max(0, v_z), with a 12 Wh battery (about 4.5 min of hover), deliberately small so effects show up within a demo. The return-energy estimate assumes straight-line cruise at 10 m/s plus descent. This is not a validated endurance prediction.
- **Link and visibility are geometric estimates.** Link quality is quadratic fall-off to zero at 120 m, ×0.35 when a building blocks line of sight. The sensor is a 110° cone with 60 m range, tilted 15° down, and needs a clear line of sight. Neither is an RF propagation or detection model.
- **Mouse capture** uses the Pointer Lock API after a click; Esc releases it, and drag-to-look works without it.

## Future extension points

1. Replace the climb-over rule with a grid/A* or sampling-based planner behind `MissionController`.
2. Add a second-order multirotor model (thrust, attitude, drag, wind) behind the same `integrate()` call.
3. Replace greedy assignment with the Hungarian algorithm or a consensus-based method, and add a communication-delay model to the follower update.
