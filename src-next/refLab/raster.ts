import type { MultiPolygon } from '../../src/services/polygonBoolean'
import type { Mask } from './image'

/** 다각형(em) → 잉크 판. 점 가운데가 안에 들면 잉크(짝홀 규칙) */
export function rasterize(ink: MultiPolygon, scale: number, w: number, h: number): Mask {
  const d = new Uint8Array(w * h)
  const edges: [number, number, number, number][] = []
  for (const poly of ink) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
    const x0 = ring[i][0] * scale, y0 = ring[i][1] * scale, x1 = ring[i + 1][0] * scale, y1 = ring[i + 1][1] * scale
    if (y0 === y1) continue
    edges.push(y0 < y1 ? [x0, y0, x1, y1] : [x1, y1, x0, y0])
  }
  const buckets: number[][] = Array.from({ length: h }, () => [])
  for (const [x0, y0, x1, y1] of edges) {
    const ya = Math.max(0, Math.ceil(y0 - 0.5)), yb = Math.min(h - 1, Math.ceil(y1 - 0.5) - 1)
    for (let y = ya; y <= yb; y++) buckets[y].push(x0 + ((x1 - x0) * (y + 0.5 - y0)) / (y1 - y0))
  }
  for (let y = 0; y < h; y++) {
    const xs = buckets[y].sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(w - 1, Math.ceil(xs[k + 1] - 0.5) - 1)
      for (let x = xa; x <= xb; x++) d[y * w + x] = 1
    }
  }
  return { w, h, d }
}

export interface Match {
  both: number; onlyRef: number; onlyOurs: number; iou: number; f1: number
  /** 틀린 칸 가운데 원본 가장자리에 바로 붙은 칸(가장자리가 한 칸 어긋난 것) */
  edge: number
  /** 가장자리 한 칸 어긋남을 맞은 것으로 쳤을 때의 일치율 */
  iouEdge: number
}

export function match(ref: Mask, ours: Mask): Match {
  const { w, h } = ref
  let both = 0, a = 0, b = 0, edge = 0
  for (let i = 0; i < ref.d.length; i++) {
    const r = ref.d[i], o = ours.d[i]
    if (r && o) { both++; continue }
    if (!r && !o) continue
    if (r) a++; else b++
    const x = i % w, y = (i - x) / w
    if ((x > 0 && !ref.d[i - 1] !== !r) || (x < w - 1 && !ref.d[i + 1] !== !r) || (y > 0 && !ref.d[i - w] !== !r) || (y < h - 1 && !ref.d[i + w] !== !r)) edge++
  }
  const uni = both + a + b
  return { both, onlyRef: a, onlyOurs: b, iou: uni ? both / uni : 0, f1: 2 * both + a + b ? (2 * both) / (2 * both + a + b) : 0, edge, iouEdge: uni ? (both + edge) / uni : 0 }
}

/** 다각형이 덮는 점 수와 그중 원본 잉크 밖인 점 수(판을 만들지 않고 줄 단위로 센다) */
export function coverage(ink: MultiPolygon, scale: number, ref: Mask): { all: number; out: number } {
  const { w, h } = ref
  const rows = new Map<number, number[]>()
  for (const poly of ink) for (const ring of poly) for (let i = 0; i < ring.length - 1; i++) {
    let x0 = ring[i][0] * scale, y0 = ring[i][1] * scale, x1 = ring[i + 1][0] * scale, y1 = ring[i + 1][1] * scale
    if (y0 === y1) continue
    if (y0 > y1) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0] }
    const ya = Math.max(0, Math.ceil(y0 - 0.5)), yb = Math.min(h - 1, Math.ceil(y1 - 0.5) - 1)
    for (let y = ya; y <= yb; y++) { let r = rows.get(y); if (!r) { r = []; rows.set(y, r) } r.push(x0 + ((x1 - x0) * (y + 0.5 - y0)) / (y1 - y0)) }
  }
  let all = 0, out = 0
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5)), xb = Math.min(w - 1, Math.ceil(xs[k + 1] - 0.5) - 1)
      for (let x = xa; x <= xb; x++) { all++; if (!ref.d[y * w + x]) out++ }
    }
  }
  return { all, out }
}
