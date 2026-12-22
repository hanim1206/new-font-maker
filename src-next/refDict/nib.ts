/**
 * 사전 먼저 분석기 · 붓(납작붓) 긋기.
 * 붓 = 모서리가 둥근 네모(가로 w · 세로 h · 모서리 굴림 r · 기울기 ang).
 * 줄기 = 중심선을 따라 붓을 끈 자국: 중심선 토막마다 「두 붓 자리의 볼록 껍질」을 칠한다.
 * 그래서 가로줄기 두께 = h, 세로줄기 두께 = w, 비낀 줄기는 방향에 따라 저절로 정해진다.
 */
export type Pt = [number, number]

export interface Nib {
  /** 붓 가로 길이(세로줄기 두께) */
  w: number
  /** 붓 세로 길이(가로줄기 두께) */
  h: number
  /** 모서리 굴림 반지름(붓 짧은 변의 절반까지) */
  r: number
  /** 붓 기울기(라디안, 0 = 반듯) */
  ang: number
  /** 타원 붓(고리용). 없으면 둥근 네모 */
  ell?: boolean
}

/** 붓 자리 하나: 가운데 · 크기 배수 */
/** blade = 끌 날: [날 각도(라디안, 그림 좌표), 날 길이, 날 두께(없으면 아주 얇게)]. 있으면 붓 대신 얇고 곧은 날(모서리 각짐)을 놓는다 */
export interface Stamp { x: number; y: number; m: number; blade?: [number, number, number?] }

const ARC = 4

/** 붓 테두리 점(둥근 모서리는 ARC 토막) */
function nibOutline(nib: Nib, s: Stamp, k: number, out: number[]): void {
  if (s.blade) {
    const hl = (s.blade[1] * s.m * k) / 2, ca = Math.cos(s.blade[0]), sa = Math.sin(s.blade[0]), t = s.blade[2] ? Math.max(0.6, (s.blade[2] * s.m * k) / 2) : 0.6
    out.push(s.x + ca * hl - sa * t, s.y + sa * hl + ca * t, s.x + ca * hl + sa * t, s.y + sa * hl - ca * t, s.x - ca * hl + sa * t, s.y - sa * hl - ca * t, s.x - ca * hl - sa * t, s.y - sa * hl + ca * t)
    return
  }
  const hx = (nib.w * s.m * k) / 2, hy = (nib.h * s.m * k) / 2
  const r = Math.max(0, Math.min(nib.r * s.m * k, hx, hy))
  const cx = hx - r, cy = hy - r
  const co = Math.cos(nib.ang), si = Math.sin(nib.ang)
  if (nib.ell) {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * 2 * Math.PI, px = hx * Math.cos(a), py = hy * Math.sin(a)
      out.push(s.x + px * co - py * si, s.y + px * si + py * co)
    }
    return
  }
  for (let q = 0; q < 4; q++) {
    const sx = q === 0 || q === 3 ? 1 : -1, sy = q < 2 ? 1 : -1
    const a0 = (q * Math.PI) / 2
    for (let i = 0; i <= ARC; i++) {
      const a = a0 + (i / ARC) * (Math.PI / 2)
      const px = sx * cx + r * Math.cos(a), py = sy * cy + r * Math.sin(a)
      out.push(s.x + px * co - py * si, s.y + px * si + py * co)
    }
  }
}

/** 볼록 껍질(점 x y 납작 배열 → 껍질 x y 납작 배열) */
function hull(p: number[]): number[] {
  const n = p.length / 2
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => p[a * 2] - p[b * 2] || p[a * 2 + 1] - p[b * 2 + 1])
  const cross = (o: number, a: number, b: number) => (p[a * 2] - p[o * 2]) * (p[b * 2 + 1] - p[o * 2 + 1]) - (p[a * 2 + 1] - p[o * 2 + 1]) * (p[b * 2] - p[o * 2])
  const h: number[] = []
  for (const i of idx) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], i) <= 0) h.pop(); h.push(i) }
  const lower = h.length + 1
  for (let k = n - 2; k >= 0; k--) { const i = idx[k]; while (h.length >= lower && cross(h[h.length - 2], h[h.length - 1], i) <= 0) h.pop(); h.push(i) }
  h.pop()
  const out: number[] = []
  for (const i of h) out.push(p[i * 2], p[i * 2 + 1])
  return out
}

export interface Grid { w: number; h: number; scale: number; x0: number; y0: number }

/** 볼록 다각형(모형 좌표)을 격자에 칠한다: 칸 번호를 list에 넣는다(mark로 겹침 걸러냄) */
function fillConvex(poly: number[], g: Grid, mark: Int32Array, gen: number, list: number[], rowMin: Float32Array, rowMax: Float32Array): void {
  const n = poly.length / 2
  let ya = Infinity, yb = -Infinity
  for (let i = 0; i < n; i++) { const y = (poly[i * 2 + 1] - g.y0) * g.scale; if (y < ya) ya = y; if (y > yb) yb = y }
  const r0 = Math.max(0, Math.ceil(ya - 0.5)), r1 = Math.min(g.h - 1, Math.ceil(yb - 0.5) - 1)
  if (r1 < r0) return
  for (let r = r0; r <= r1; r++) { rowMin[r] = Infinity; rowMax[r] = -Infinity }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    let x0 = (poly[i * 2] - g.x0) * g.scale, y0 = (poly[i * 2 + 1] - g.y0) * g.scale
    let x1 = (poly[j * 2] - g.x0) * g.scale, y1 = (poly[j * 2 + 1] - g.y0) * g.scale
    if (y0 === y1) continue
    if (y0 > y1) { let t = x0; x0 = x1; x1 = t; t = y0; y0 = y1; y1 = t }
    const a = Math.max(r0, Math.ceil(y0 - 0.5)), b = Math.min(r1, Math.ceil(y1 - 0.5) - 1)
    const dx = (x1 - x0) / (y1 - y0)
    for (let r = a; r <= b; r++) {
      const x = x0 + dx * (r + 0.5 - y0)
      if (x < rowMin[r]) rowMin[r] = x
      if (x > rowMax[r]) rowMax[r] = x
    }
  }
  for (let r = r0; r <= r1; r++) {
    const xa = Math.max(0, Math.ceil(rowMin[r] - 0.5)), xb = Math.min(g.w - 1, Math.ceil(rowMax[r] - 0.5) - 1)
    let i = r * g.w + xa
    for (let x = xa; x <= xb; x++, i++) if (mark[i] !== gen) { mark[i] = gen; list.push(i) }
  }
}

export interface Scratch { mark: Int32Array; gen: number; rowMin: Float32Array; rowMax: Float32Array }
export const scratchOf = (g: Grid): Scratch => ({ mark: new Int32Array(g.w * g.h), gen: 0, rowMin: new Float32Array(g.h), rowMax: new Float32Array(g.h) })

/** 붓 자리 줄(중심선 표본)을 따라 그은 자국이 덮는 칸 번호 */
export function strokePixels(nib: Nib, stamps: Stamp[], k: number, closed: boolean, g: Grid, sc: Scratch): Int32Array {
  const list: number[] = []
  const gen = ++sc.gen
  const outlines: number[][] = stamps.map((s) => { const o: number[] = []; nibOutline(nib, s, k, o); return o })
  const n = stamps.length
  if (n === 1) fillConvex(hull(outlines[0]), g, sc.mark, gen, list, sc.rowMin, sc.rowMax)
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n
    fillConvex(hull(outlines[i].concat(outlines[j])), g, sc.mark, gen, list, sc.rowMin, sc.rowMax)
  }
  return Int32Array.from(list)
}

/** 같은 자국의 테두리 다각형들(그림 그리기용, 토막마다 볼록 다각형) */
export function strokeHulls(nib: Nib, stamps: Stamp[], k: number, closed: boolean): Pt[][] {
  const outlines: number[][] = stamps.map((s) => { const o: number[] = []; nibOutline(nib, s, k, o); return o })
  const out: Pt[][] = []
  const n = stamps.length
  const toPts = (f: number[]) => { const r: Pt[] = []; for (let i = 0; i < f.length; i += 2) r.push([f[i], f[i + 1]]); return r }
  if (n === 1) out.push(toPts(hull(outlines[0])))
  for (let i = 0; i < (closed ? n : n - 1); i++) out.push(toPts(hull(outlines[i].concat(outlines[(i + 1) % n]))))
  return out
}
