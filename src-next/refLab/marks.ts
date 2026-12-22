import type { Mask } from './image'
import type { Pt } from './graph'
import { gainOf } from './patch'
import type { Patch } from './patch'
import type { RefStem } from './stems'

/**
 * 도구 자국: 뼈대 + 도구로 그리고 남은 조각을 「어디에 생겼나」(끝 · 꺾임 · 이음 · 몸통)로 가르고,
 * 그 자리의 틀(끝점 · 줄기 방향 · 반 두께)로 옮겨 놓았을 때 닮은 것끼리 묶는다.
 * 여러 번 되풀이되는 자국 = 도구의 버릇(본 하나로 그린다), 한 번뿐인 자국 = 그 자리만의 것.
 */
export type MarkPlace = 'end' | 'corner' | 'join' | 'body'
export interface Mark extends Patch {
  place: MarkPlace
  /** 자국 본 번호(되풀이되는 자국), 없으면 -1 */
  kind: number
}
export interface MarkKind { place: MarkPlace; sign: 1 | -1; uses: number; /** 틀 안의 테두리(반 두께의 배수) */ ring: Pt[] }

interface Frame { p: Pt; u: Pt; h: number; place: MarkPlace }

function framesOf(stems: RefStem[]): Frame[] {
  const out: Frame[] = []
  for (const s of stems) {
    if (s.closed || s.pts.length < 2) continue
    for (const e of [0, 1] as const) {
      const n = s.pts.length, i = e === 0 ? 0 : n - 1, j = e === 0 ? Math.min(n - 1, 3) : Math.max(0, n - 4)
      const l = Math.hypot(s.pts[i][0] - s.pts[j][0], s.pts[i][1] - s.pts[j][1]) || 1
      const k = s.ends[e].kind
      out.push({ p: s.pts[i], u: [(s.pts[i][0] - s.pts[j][0]) / l, (s.pts[i][1] - s.pts[j][1]) / l], h: Math.max(2, s.widths[i] / 2), place: k === 'free' ? 'end' : k === 'corner' ? 'corner' : 'join' })
    }
  }
  return out
}

const toLocal = (q: Pt, f: Frame): Pt => { const dx = q[0] - f.p[0], dy = q[1] - f.p[1]; return [(dx * f.u[0] + dy * f.u[1]) / f.h, (-dx * f.u[1] + dy * f.u[0]) / f.h] }
const toWorld = (q: Pt, f: Frame): Pt => [f.p[0] + (q[0] * f.u[0] - q[1] * f.u[1]) * f.h, f.p[1] + (q[0] * f.u[1] + q[1] * f.u[0]) * f.h]

const G = 16, R = 3
function grid(ring: Pt[]): Uint8Array {
  const g = new Uint8Array(G * G)
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const px = -R + ((x + 0.5) / G) * 2 * R, py = -R + ((y + 0.5) / G) * 2 * R
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j]
      if ((a[1] > py) !== (b[1] > py) && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
    }
    g[y * G + x] = inside ? 1 : 0
  }
  return g
}
const iou = (a: Uint8Array, b: Uint8Array) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) i++; if (a[k] || b[k]) u++ } return u ? i / u : 0 }

/** ours = 조각을 입히기 전의 그림(본으로 바꿔 그렸을 때도 이득인지 볼 때 쓴다) */
export function sortMarks(patches: Patch[], stems: RefStem[], ref: Mask, ours: Mask): { marks: Mark[]; kinds: MarkKind[] } {
  const frames = framesOf(stems)
  const items = patches.map((pt) => {
    let cx = 0, cy = 0
    for (const q of pt.pts) { cx += q[0]; cy += q[1] }
    cx /= pt.pts.length; cy /= pt.pts.length
    let best: Frame | null = null, bd = Infinity
    for (const f of frames) { const d = Math.hypot(cx - f.p[0], cy - f.p[1]) / f.h; if (d < 2.6 && d < bd) { bd = d; best = f } }
    const local = best ? pt.ring.map((q) => toLocal(q, best!)) : null
    return { pt, frame: best, local, g: local ? grid(local) : null }
  })
  const marks: Mark[] = items.map((it) => ({ ...it.pt, place: it.frame ? it.frame.place : 'body', kind: -1 }))
  const kinds: MarkKind[] = []
  const used = new Array<boolean>(items.length).fill(false)
  for (let i = 0; i < items.length; i++) {
    const a = items[i]
    if (used[i] || !a.frame || !a.g || !a.local) continue
    const members = [i]
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]
      if (used[j] || !b.frame || !b.g || b.pt.sign !== a.pt.sign || b.frame.place !== a.frame.place) continue
      if (iou(a.g, b.g) < 0.45) continue
      // 본(첫 자국의 꼴)을 그 자리에 옮겨 그려도 제 조각의 6할 넘게 고쳐지면 같은 자국
      const ring = a.local.map((q) => toWorld(q, b.frame!))
      if (gainOf(ring, b.pt.sign, ref, ours) >= 0.6 * b.pt.gain) members.push(j)
    }
    if (members.length < 2) continue
    const kind = kinds.length
    kinds.push({ place: a.frame.place, sign: a.pt.sign, uses: members.length, ring: a.local })
    for (const m of members) {
      used[m] = true
      marks[m].kind = kind
      if (m !== i) marks[m].ring = a.local.map((q) => toWorld(q, items[m].frame!))
    }
  }
  return { marks, kinds }
}
