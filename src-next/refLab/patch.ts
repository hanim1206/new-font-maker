import { difference, union } from '../../src/services/polygonBoolean'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { blobs } from './image'
import type { Mask } from './image'
import type { Pt } from './graph'
import { rasterize } from './raster'

/**
 * 다듬기: 줄기로 그리고도 남은 틀린 덩어리를 작은 줄기 꼴로 고친다.
 * 모자란 곳은 덧줄기(더함), 넘친 곳은 깎는 줄기(뺌 = 엔진의 흰 선과 같은 일).
 * 한 조각 = 가운데 선 + 마디마다 두께(마디 열둘까지). 점을 그대로 베끼지 않는다.
 */
export interface Patch {
  /** +1 덧줄기 · −1 깎는 줄기 */
  sign: 1 | -1
  /** 가운데 선과 마디 두께(px) */
  pts: Pt[]
  widths: number[]
  /** 조각 테두리(px) */
  ring: Pt[]
  /** 고친 칸 수(맞게 된 칸 − 틀리게 된 칸) */
  gain: number
}

const MAX_SEC = 12

function patchOf(px: Pt[], sign: 1 | -1): Omit<Patch, 'gain'> | null {
  let cx = 0, cy = 0
  for (const p of px) { cx += p[0]; cy += p[1] }
  cx /= px.length; cy /= px.length
  let sxx = 0, sxy = 0, syy = 0
  for (const p of px) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const ax: Pt = [Math.cos(ang), Math.sin(ang)], cr: Pt = [-ax[1], ax[0]]
  const A = px.map((p) => (p[0] - cx) * ax[0] + (p[1] - cy) * ax[1])
  const B = px.map((p) => (p[0] - cx) * cr[0] + (p[1] - cy) * cr[1])
  let a0 = Infinity, a1 = -Infinity
  for (const a of A) { if (a < a0) a0 = a; if (a > a1) a1 = a }
  a0 -= 0.5; a1 += 0.5
  const len = a1 - a0
  const n = Math.max(1, Math.min(MAX_SEC, Math.round(len / 3)))
  const lo = new Array<number>(n).fill(Infinity), hi = new Array<number>(n).fill(-Infinity)
  for (let i = 0; i < px.length; i++) {
    const k = Math.max(0, Math.min(n - 1, Math.floor(((A[i] - a0) / len) * n)))
    if (B[i] - 0.5 < lo[k]) lo[k] = B[i] - 0.5
    if (B[i] + 0.5 > hi[k]) hi[k] = B[i] + 0.5
  }
  for (let k = 0; k < n; k++) if (lo[k] > hi[k]) { lo[k] = 0; hi[k] = 0 }
  // 마디 자리: 양 끝 + 구간 가운데. 끝 마디는 첫 · 끝 구간 값 그대로
  const as: number[] = [a0], los: number[] = [lo[0]], his: number[] = [hi[0]]
  if (n > 1) for (let k = 0; k < n; k++) { as.push(a0 + ((k + 0.5) / n) * len); los.push(lo[k]); his.push(hi[k]) }
  as.push(a1); los.push(lo[n - 1]); his.push(hi[n - 1])
  const at = (a: number, b: number): Pt => [cx + ax[0] * a + cr[0] * b, cy + ax[1] * a + cr[1] * b]
  const ring: Pt[] = []
  for (let i = 0; i < as.length; i++) ring.push(at(as[i], los[i]))
  for (let i = as.length - 1; i >= 0; i--) ring.push(at(as[i], his[i]))
  ring.push([ring[0][0], ring[0][1]])
  return { sign, pts: as.map((a, i) => at(a, (los[i] + his[i]) / 2)), widths: as.map((_, i) => his[i] - los[i]), ring }
}

const toEm = (ring: Pt[], scale: number): MultiPolygon => [[ring.map(([x, y]) => [x / scale, y / scale] as [number, number])]]

/** 조각이 덮는 칸에서 맞게 되는 칸 − 틀리게 되는 칸 */
export function gainOf(ring: Pt[], sign: 1 | -1, ref: Mask, ours: Mask): number {
  const { w, h } = ref
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1)
  const bw = Math.min(w, Math.ceil(x1) + 2) - x0, bh = Math.min(h, Math.ceil(y1) + 2) - y0
  if (bw <= 0 || bh <= 0) return 0
  const loc = rasterize(toEm(ring.map(([x, y]) => [x - x0, y - y0] as Pt), 1), 1, bw, bh)
  let gain = 0
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!loc.d[y * bw + x]) continue
    const i = (y + y0) * w + x + x0
    if (sign === 1) { if (!ours.d[i]) gain += ref.d[i] ? 1 : -1 } else if (ours.d[i]) gain += ref.d[i] ? -1 : 1
  }
  return gain
}

/** 한 바퀴: 지금 그림과 원본의 틀린 덩어리(넓이 minArea 이상)마다 조각 하나 */
export function fitPatches(ref: Mask, ours: Mask, scale: number, minArea: number): Patch[] {
  const { w, h } = ref
  const out: Patch[] = []
  for (const sign of [1, -1] as const) {
    const m: Mask = { w, h, d: new Uint8Array(w * h) }
    for (let i = 0; i < w * h; i++) m.d[i] = (sign === 1 ? ref.d[i] && !ours.d[i] : !ref.d[i] && ours.d[i]) ? 1 : 0
    const { labels, list } = blobs(m, false)
    for (const b of list) {
      if (b.area < minArea) continue
      const px: Pt[] = []
      for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (labels[y * w + x] === b.id) px.push([x + 0.5, y + 0.5])
      // 한 조각으로 안 고쳐지는 덩어리(모서리를 끼고 도는 꼴)는 긴 쪽으로 반씩 갈라 다시 본다(두 번까지)
      const tryFit = (pts: Pt[], depth: number): void => {
        if (pts.length < Math.max(8, minArea / 2)) return
        const p = patchOf(pts, sign)
        if (!p) return
        const gain = gainOf(p.ring, sign, ref, ours)
        if (gain >= 0.5 * pts.length) { out.push({ ...p, gain }); return }
        if (depth >= 2) return
        const a = p.pts[0], c = p.pts[p.pts.length - 1]
        const ax: Pt = [c[0] - a[0], c[1] - a[1]]
        const proj = pts.map((q) => q[0] * ax[0] + q[1] * ax[1])
        const mid = [...proj].sort((x, y) => x - y)[Math.floor(proj.length / 2)]
        tryFit(pts.filter((_, i) => proj[i] < mid), depth + 1)
        tryFit(pts.filter((_, i) => proj[i] >= mid), depth + 1)
      }
      tryFit(px, 0)
    }
  }
  return out
}

export function applyPatches(ink: MultiPolygon, patches: Patch[], scale: number): MultiPolygon {
  const add = patches.filter((p) => p.sign === 1).map((p) => toEm(p.ring, scale))
  const sub = patches.filter((p) => p.sign === -1).map((p) => toEm(p.ring, scale))
  let g = add.length ? union(ink, ...add) : ink
  if (sub.length) g = difference(g, sub.length === 1 ? sub[0] : union(sub[0], ...sub.slice(1)))
  return g
}
