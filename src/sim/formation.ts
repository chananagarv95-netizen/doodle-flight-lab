import { Vector3 } from 'three'
import type { FormationId, StationAssigner } from './types'

export const FORMATIONS: { id: FormationId; label: string }[] = [
  { id: 'vee', label: 'V' },
  { id: 'line', label: 'Line' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'ring', label: 'Ring' },
  { id: 'column', label: 'Column' },
  { id: 'custom', label: 'Custom' },
]

export const DEFAULT_CUSTOM = '-6,6; 6,6; 0,12; -12,0; 12,0; 0,-10; -6,18; 6,18'

// diamond lattice around the leader: left, right, behind, ahead, then the four corners
const DIAMOND = [[-1, 0], [1, 0], [0, 1], [0, -1], [-1, 1], [1, 1], [-1, -1], [1, -1]]

/** Station offsets in the leader frame (x = right, z = behind, y = up) for `n` escorts at spacing `s`. */
export function formationOffsets(id: FormationId, n: number, s: number, custom: Vector3[] = []): Vector3[] {
  const out: Vector3[] = []
  for (let k = 0; k < n; k++) {
    const side = k % 2 ? 1 : -1
    const rank = (k >> 1) + 1
    switch (id) {
      case 'line':
        out.push(new Vector3(side * rank * s, 0, 0))
        break
      case 'vee':
        out.push(new Vector3(side * rank * s, 0, rank * s))
        break
      case 'column':
        out.push(new Vector3(0, 0, (k + 1) * s))
        break
      case 'ring': {
        const r = Math.max(s, s / (2 * Math.sin(Math.PI / Math.max(n, 2))))
        const a = Math.PI / 4 + (2 * Math.PI * k) / n
        out.push(new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r))
        break
      }
      case 'diamond': {
        const [x, z] = DIAMOND[k % DIAMOND.length]
        const layer = Math.floor(k / DIAMOND.length) + 1
        out.push(new Vector3(x * s * layer, 0, z * s * layer))
        break
      }
      case 'custom': {
        // extra escorts beyond the user's list trail behind the deepest station
        const last = custom.reduce((m, c) => Math.max(m, c.z), 0)
        out.push(custom[k]?.clone() ?? new Vector3(0, 0, last + (k - custom.length + 1) * s))
        break
      }
    }
  }
  return out
}

/** Parse "x,z; x,z[,dy]; ..." (metres, leader frame). Returns null on invalid input. */
export function parseStations(text: string): Vector3[] | null {
  const parts = text.split(';').map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return null
  const out: Vector3[] = []
  for (const p of parts) {
    const n = p.split(',').map((v) => Number(v.trim()))
    if (n.length < 2 || n.length > 3 || n.some((v) => !Number.isFinite(v) || Math.abs(v) > 60)) return null
    if (Math.hypot(n[0], n[1]) < 3) return null // would sit on the leader
    out.push(new Vector3(n[0], n[2] ?? 0, n[1]))
  }
  return out
}

/** Greedy nearest-pair assignment of UAVs to stations, deterministic tie-breaking. */
// ponytail: greedy can leave crossing paths; swap in a Hungarian assigner if optimal total distance matters
export const assignStations: StationAssigner = (pos, st) => {
  const pairs: [number, number, number][] = []
  for (let i = 0; i < pos.length; i++) for (let j = 0; j < st.length; j++) pairs.push([pos[i].distanceToSquared(st[j]), i, j])
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
  const out = new Array<number>(pos.length).fill(-1)
  const used = new Set<number>()
  for (const [, i, j] of pairs)
    if (out[i] < 0 && !used.has(j)) {
      out[i] = j
      used.add(j)
    }
  return out
}
