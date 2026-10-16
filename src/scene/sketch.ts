import { BufferGeometry, Color, EdgesGeometry, Matrix4, ShaderMaterial, UniformsLib, UniformsUtils, Vector3 } from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { rng } from '../sim/world'

export const C = {
  paper: '#FBF9EF',
  ink: '#243DDA',
  sketch: '#7184DD',
  red: '#D8293A',
  dark: '#222C70',
  faint: '#DCE2F3',
  muted: '#A5AFDA',
}

// ---------------------------------------------------------------- pen lines

const pens: [LineMaterial, number][] = []
let penScale = 1

/** Screen-space fat line ("pen"). Width is in CSS pixels and follows the quality setting. */
export function pen(color: string, width: number, opts: { dashed?: boolean; dash?: number; fog?: boolean; opacity?: number } = {}) {
  const m = new LineMaterial({
    color: new Color(color).getHex(),
    linewidth: width * penScale,
    dashed: !!opts.dashed,
    dashSize: opts.dash ?? 1.5,
    gapSize: (opts.dash ?? 1.5) * 0.8,
    transparent: opts.opacity !== undefined,
    opacity: opts.opacity ?? 1,
  })
  m.fog = opts.fog ?? true
  pens.push([m, width])
  return m
}

export function setPenScale(s: number) {
  penScale = s
  for (const [m, w] of pens) m.linewidth = w * s
}

export function fatLines(positions: number[], mat: LineMaterial) {
  const l = new LineSegments2(new LineSegmentsGeometry().setPositions(positions), mat)
  if (mat.dashed) l.computeLineDistances()
  return l
}

// ---------------------------------------------------------------- paper fill with hatching

const vert = /* glsl */ `
  #include <fog_pars_vertex>
  varying vec3 vN;
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 mvPosition = viewMatrix * w;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`

const frag = /* glsl */ `
  #include <fog_pars_fragment>
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform vec3 uLight;
  uniform float uHatch;
  uniform float uDensity;
  varying vec3 vN;
  varying vec3 vW;
  // anti-aliased stripes at integer values of c, fading out where they get too dense to draw
  float stripes(float c) {
    float w = fwidth(c);
    float d = min(fract(c), 1.0 - fract(c));
    return (1.0 - smoothstep(0.1 - w, 0.1 + w, d)) * (1.0 - smoothstep(0.25, 0.5, w));
  }
  void main() {
    float l = dot(normalize(vN), uLight);
    vec3 p = vW * uDensity;
    float h1 = stripes(p.x * 0.7 + p.y + p.z * 0.7);
    float h2 = stripes(-p.x * 0.7 + p.y - p.z * 0.7 + 0.5);
    float shade = (1.0 - smoothstep(0.25, 0.45, l)) * h1 + (1.0 - smoothstep(-0.25, -0.05, l)) * h2;
    gl_FragColor = vec4(mix(uPaper, uInk, clamp(shade, 0.0, 1.0) * 0.6 * uHatch), 1.0);
    #include <fog_fragment>
  }`

/** Paper-coloured fill whose shadowed faces get world-space single / cross hatching. */
export function paperMaterial(hatch = 1, density = 1.1) {
  return new ShaderMaterial({
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      {
        uPaper: { value: new Color(C.paper) },
        uInk: { value: new Color(C.sketch) },
        uLight: { value: new Vector3(0.45, 0.8, 0.35).normalize() },
        uHatch: { value: hatch },
        uDensity: { value: density },
      },
    ]),
    vertexShader: vert,
    fragmentShader: frag,
    fog: true,
    // push fills back so the outlines on their edges always win the depth test
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  })
}

const groundFrag = /* glsl */ `
  #include <fog_pars_fragment>
  uniform vec3 uPaper;
  uniform vec3 uMinor;
  uniform vec3 uMajor;
  varying vec3 vW;
  float grid(vec2 p, float w) {
    vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
    return (1.0 - min(min(g.x, g.y) / w, 1.0)) * (1.0 - smoothstep(0.2, 0.6, max(fwidth(p).x, fwidth(p).y)));
  }
  void main() {
    vec3 c = mix(uPaper, uMinor, grid(vW.xz / 10.0, 1.0) * 0.8);
    c = mix(c, uMajor, grid(vW.xz / 50.0, 1.5) * 0.55);
    gl_FragColor = vec4(c, 1.0);
    #include <fog_fragment>
  }`

export function groundMaterial() {
  return new ShaderMaterial({
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      { uPaper: { value: new Color(C.paper) }, uMinor: { value: new Color(C.faint) }, uMajor: { value: new Color(C.muted) } },
    ]),
    vertexShader: vert,
    fragmentShader: groundFrag,
    fog: true,
  })
}

// ---------------------------------------------------------------- hand-drawn stroke builder

const ta = new Vector3()
const tb = new Vector3()
const td = new Vector3()

/**
 * Collects line segments that look hand drawn: each stroke overshoots its ends a little,
 * long strokes wobble, and edges get a second, lighter, offset pass like a pencil under-sketch.
 * Seeded, so the drawing is identical every load.
 */
export class Sketch {
  ink: number[] = []
  light: number[] = []
  red: number[] = []
  r: () => number

  constructor(seed: number, public over = 0.6, public wob = 0.12) {
    this.r = rng(seed)
  }

  stroke(a: Vector3, b: Vector3, out = this.ink, over = this.over, wob = this.wob) {
    const len = td.subVectors(b, a).length()
    if (len < 1e-6) return
    td.divideScalar(len)
    const r = this.r
    const j = () => (r() - 0.5) * wob
    const o1 = over * (0.3 + r()) * Math.min(1, len / 4)
    const o2 = over * (0.3 + r()) * Math.min(1, len / 4)
    // split long strokes so they bow slightly instead of being ruler-straight
    const n = Math.min(4, Math.ceil(len / 14))
    let px = a.x - td.x * o1 + j()
    let py = a.y - td.y * o1 + j()
    let pz = a.z - td.z * o1 + j()
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const end = i === n
      const qx = a.x + (b.x - a.x) * t + (end ? td.x * o2 : 0) + j() * (end ? 1 : 3)
      const qy = a.y + (b.y - a.y) * t + (end ? td.y * o2 : 0) + j() * (end ? 1 : 3)
      const qz = a.z + (b.z - a.z) * t + (end ? td.z * o2 : 0) + j() * (end ? 1 : 3)
      out.push(px, py, pz, qx, qy, qz)
      px = qx
      py = qy
      pz = qz
    }
  }

  /** Outline a geometry's hard edges (optionally transformed), with a lighter second pass. */
  edges(geo: BufferGeometry, m?: Matrix4, threshold = 25, second = 0.55, out = this.ink) {
    const e = new EdgesGeometry(geo, threshold)
    const p = e.attributes.position
    for (let i = 0; i < p.count; i += 2) {
      ta.fromBufferAttribute(p, i)
      tb.fromBufferAttribute(p, i + 1)
      if (m) ta.applyMatrix4(m), tb.applyMatrix4(m)
      this.stroke(ta, tb, out)
      if (this.r() < second) this.stroke(ta, tb, this.light, this.over * 1.8, this.wob * 2.5)
    }
    e.dispose()
  }

  /** Polyline through points; closed joins the last point to the first. */
  path(pts: Vector3[], out = this.ink, closed = false, over = this.over * 0.3) {
    for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) this.stroke(pts[i], pts[(i + 1) % pts.length], out, over)
  }
}

export function circle(cx: number, cy: number, cz: number, r: number, n = 32, plane: 'xz' | 'xy' = 'xz') {
  const pts: Vector3[] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    pts.push(plane === 'xz' ? new Vector3(cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r) : new Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz))
  }
  return pts
}

/** Closed polyline as plain segment pairs (no wobble), for crisp UI-ish markers. */
export function loopSegments(pts: Vector3[]) {
  const out: number[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    out.push(a.x, a.y, a.z, b.x, b.y, b.z)
  }
  return out
}

/** Text sprite texture in the handwritten UI font. */
export function labelCanvas(text: string, color: string, underline = false) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  g.font = '40px "Patrick Hand", "Comic Sans MS", cursive'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineWidth = 8
  g.strokeStyle = C.paper
  g.strokeText(text, 128, 32)
  g.fillStyle = color
  g.fillText(text, 128, 32)
  if (underline) {
    const w = g.measureText(text).width
    g.fillRect(128 - w / 2, 54, w, 4)
  }
  return c
}
