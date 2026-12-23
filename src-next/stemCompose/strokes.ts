import type { Pt, Stroke } from './types'

/** 곧은 가로줄기: 가운데 높이 yc */
export const hbar = (x0: number, x1: number, yc: number, t: number, name = '가로줄기'): Stroke =>
  ({ name, points: [[x0, yc], [x1, yc]], widths: [t, t], closed: false })
/** 곧은 세로줄기: 가운데 자리 xc */
export const vbar = (xc: number, y0: number, y1: number, v: number, name = '세로줄기'): Stroke =>
  ({ name, points: [[xc, y0], [xc, y1]], widths: [v, v], closed: false })

export const move = (s: Stroke[], dx: number, dy: number): Stroke[] =>
  s.map((q) => ({ ...q, points: q.points.map(([x, y]): Pt => [x + dx, y + dy]) }))
/** 칸(w × h) 가운데로 반 바퀴 */
export const halfTurn = (s: Stroke[], w: number, h: number): Stroke[] =>
  s.map((q) => ({ ...q, points: q.points.map(([x, y]): Pt => [w - x, h - y]) }))

/** 타원 가운데 · 반지름 */
export interface Arc { c: Pt; r: Pt }
/** 두 가장자리를 짝지은 길: 곧은 토막 끝 [a, b] 또는 굽은 토막(각도 from → to, 두 타원) */
export type Rail = { a: Pt; b: Pt } | { a: Arc; b: Arc; from: number; to: number }

const STEP = 3
const at = (q: Arc, th: number): Pt => [q.c[0] + q.r[0] * Math.cos(th), q.c[1] + q.r[1] * Math.sin(th)]

/** p에서 n 쪽 곧은 선이 꺾은선과 만나는 가장 가까운 거리(부호 있음). side = 볼 쪽 */
function hit(p: Pt, n: Pt, line: Pt[], side: number): number | null {
  let best: number | null = null
  for (let i = 0; i < line.length - 1; i++) {
    const ax = line[i][0] - p[0], ay = line[i][1] - p[1], bx = line[i + 1][0] - p[0], by = line[i + 1][1] - p[1]
    const da = ax * n[1] - ay * n[0], db = bx * n[1] - by * n[0]
    if ((da > 0 && db > 0) || (da < 0 && db < 0) || da === db) continue
    const f = da / (da - db), d = (ax + (bx - ax) * f) * n[0] + (ay + (by - ay) * f) * n[1]
    if (d * side >= 0 && (best === null || Math.abs(d) < Math.abs(best))) best = d
  }
  return best
}

/** 꺾은선을 고르게 다시 찍는다(값 w도 같이). 닫혔으면 끝 점을 되풀이하지 않는다 */
function even(points: Pt[], widths: number[], n: number, closed: boolean): { points: Pt[]; widths: number[] } {
  const P = closed ? [...points, points[0]] : points, W = closed ? [...widths, widths[0]] : widths, arc = [0]
  for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const out: Pt[] = [], ws: number[] = [], total = arc[arc.length - 1], m = closed ? n : n + 1
  for (let i = 0, k = 0; i < m; i++) {
    const d = total * i / n
    while (k < arc.length - 2 && arc[k + 1] < d) k++
    const f = arc[k + 1] > arc[k] ? (d - arc[k]) / (arc[k + 1] - arc[k]) : 0
    out.push([P[k][0] + (P[k + 1][0] - P[k][0]) * f, P[k][1] + (P[k + 1][1] - P[k][1]) * f]); ws.push(W[k] + (W[k + 1] - W[k]) * f)
  }
  return { points: out, widths: ws }
}

/** 양 끝에 끝 방향(u, v)으로 짧은 곧은 토막을 붙인다: 엔진이 끝을 비스듬히 자르지 않게 */
function squareEnds(s: { points: Pt[]; widths: number[] }, head: Pt, tail: Pt, grow: number) {
  const P = s.points, W = s.widths, a = P[0], b = P[P.length - 1], n = W.length - 1, steps = [0, 0.4, 0.8, 1.2]
  const line = (p: Pt, d: Pt) => steps.map((k): Pt => [p[0] + d[0] * (grow - k), p[1] + d[1] * (grow - k)])
  return { points: [...line(a, head), ...P.slice(1, -1), ...line(b, tail).reverse()], widths: [...steps.map(() => W[0]), ...W.slice(1, -1), ...steps.map(() => W[n])] }
}

/**
 * 가장자리 두 줄 → 중심선 + 점마다 굵기. 바깥 · 안쪽 굴림이 서로 다른 꺾임(아르코 78 / 8), 가로획과 세로획 굵기가 다른 굽이를
 * 줄기 하나로 적는 길. 엔진은 중심선에 직각으로 반 두께씩 똑같이 벌리므로 두 굴림이 닮은꼴일 때(아치 · 높은 ㅇ)만 딱 맞는다.
 * 안 닮은 꺾임은 아래 fillet(덧살)로 겹쳐 그린다.
 */
export function band(name: string, rails: Rail[], closed = false): Stroke {
  // 두 가장자리 전체
  const A: Pt[] = [], B: Pt[] = []
  for (const r of rails) {
    if ('from' in r) { for (let i = 0; i <= 32; i++) { const th = r.from + (r.to - r.from) * i / 32; A.push(at(r.a, th)); B.push(at(r.b, th)) } }
    else { A.push(r.a); B.push(r.b) }
  }
  const LA = closed ? [...A, A[0]] : A, LB = closed ? [...B, B[0]] : B
  // 첫 짝: 굽이는 안쪽(작은) 호의 가운데에서 부챗살로 본다
  const pairs: [Pt, Pt][] = []
  for (const r of rails) {
    if (!('from' in r)) { pairs.push([r.a, r.b]); continue }
    const inA = r.a.r[0] * r.a.r[1] < r.b.r[0] * r.b.r[1], small = inA ? r.a : r.b, far = inA ? LB : LA
    for (let i = 0; i <= 32; i++) {
      const th = r.from + (r.to - r.from) * i / 32, q = at(small, th), l = Math.hypot(q[0] - small.c[0], q[1] - small.c[1]) || 1
      const u: Pt = [(q[0] - small.c[0]) / l, (q[1] - small.c[1]) / l], d = hit(small.c, u, far, 1)
      if (d === null) continue
      const o: Pt = [small.c[0] + u[0] * d, small.c[1] + u[1] * d]
      pairs.push(inA ? [q, o] : [o, q])
    }
  }
  const mid: Pt[] = [], w0: number[] = []
  for (const [a, b] of pairs) {
    const p: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], last = mid[mid.length - 1]
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.05) continue
    mid.push(p); w0.push(Math.hypot(a[0] - b[0], a[1] - b[1]))
  }
  if (closed && Math.hypot(mid[0][0] - mid[mid.length - 1][0], mid[0][1] - mid[mid.length - 1][1]) < 0.05) { mid.pop(); w0.pop() }
  if (!closed) { const [a, b] = pairs[pairs.length - 1]; mid[mid.length - 1] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; w0[w0.length - 1] = Math.hypot(a[0] - b[0], a[1] - b[1]) }
  const total = mid.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - mid[i - 1][0], p[1] - mid[i - 1][1]) : 0), 0)
  const n = closed ? 64 : Math.max(2, Math.ceil(total / STEP))
  const cur = even(mid, w0, n, closed)
  return { name, points: cur.points, widths: cur.widths, closed }
}

/**
 * 납작한 아치(반 타원 둘 사이, 바닥 y = h). 두 타원의 가운데 타원에 직각으로 재서 줄기로 적는다.
 * 끝에서 직각선이 가로가 되므로 두 발 끝이 바닥에 반듯하게 닿는다.
 * 발이 굽이보다 두꺼우면 줄기가 접히므로 겹겹이 나눠 적는다(첫 겹 = 삐침, 나머지 = 덧살).
 */
export function flatArches(name: string, cx: number, h: number, outer: Pt, inner: Pt): Stroke[] {
  const round = (inner[1] * inner[1]) / inner[0], n = Math.min(6, Math.max(1, Math.ceil((outer[0] - inner[0]) / 2 / round)))
  const cut = (k: number): Pt => [outer[0] + ((inner[0] - outer[0]) * k) / n, outer[1] + ((inner[1] - outer[1]) * k) / n]
  return Array.from({ length: n }, (_, k) => {
    const a = cut(k), b = cut(k + 1)
    return flatArch(k ? '덧살' : name, cx, h, a, k < n - 1 ? [b[0] - 0.6, b[1] - 0.6] : b)
  })
}
function flatArch(name: string, cx: number, h: number, outer: Pt, inner: Pt): Stroke {
  const ring = (r: Pt): Pt[] => Array.from({ length: 145 }, (_, i) => { const th = (2 * Math.PI * i) / 144; return [cx + r[0] * Math.cos(th), h + r[1] * Math.sin(th)] })
  const A = ring(outer), B = ring(inner), a = (outer[0] + inner[0]) / 2, b = (outer[1] + inner[1]) / 2, P: Pt[] = [], W: number[] = []
  for (let i = 0; i <= 64; i++) {
    const th = -Math.PI + (Math.PI * i) / 64, p: Pt = [cx + a * Math.cos(th), h + b * Math.sin(th)], nx = Math.cos(th) / a, ny = Math.sin(th) / b, l = Math.hypot(nx, ny), u: Pt = [nx / l, ny / l]
    const out = hit(p, u, A, 1) ?? 0, inn = hit(p, [-u[0], -u[1]], B, 1) ?? 0, m = (out - inn) / 2
    P.push([p[0] + u[0] * m, p[1] + u[1] * m]); W.push(out + inn)
  }
  const total = P.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0)
  return { name, closed: false, ...squareEnds(even(P, W, Math.max(4, Math.ceil(total / STEP)), false), [0, 1], [0, 1], 0) }
}

/** 닫힌 고리: 두 타원(같은 가운데) 사이. 가운데 타원에 직각으로 잰다 */
export function ovals(name: string, c: Pt, outer: Pt, inner: Pt, n = 120): Stroke {
  const ring = (r: Pt): Pt[] => Array.from({ length: 361 }, (_, i) => at({ c, r }, (Math.PI * i) / 180)), A = ring(outer), B = ring(inner), a = (outer[0] + inner[0]) / 2, b = (outer[1] + inner[1]) / 2, P: Pt[] = [], W: number[] = []
  for (let i = 0; i < 360; i++) {
    const th = (Math.PI * (i + 0.5)) / 180, p = at({ c, r: [a, b] }, th), nx = Math.cos(th) / a, ny = Math.sin(th) / b, l = Math.hypot(nx, ny), u: Pt = [nx / l, ny / l]
    const out = hit(p, u, A, 1) ?? 0, inn = hit(p, [-u[0], -u[1]], B, 1) ?? 0, m = (out - inn) / 2
    P.push([p[0] + u[0] * m, p[1] + u[1] * m]); W.push(out + inn)
  }
  return { name, closed: true, ...even(P, W, n, true) }
}

/** 활: 가운데가 다를 수 있는 두 타원 사이의 열린 토막(from → to). 가운데 타원에 직각으로 잰다. start = 안쪽 가장자리가 시작할 x */
export function crescent(name: string, outer: Arc, inner: Arc, from: number, to: number, start?: number): Stroke {
  const full = (q: Arc): Pt[] => Array.from({ length: 361 }, (_, i) => at(q, (Math.PI * i) / 180)), A = full(outer), B = full(inner), P: Pt[] = [], W: number[] = []
  const mid: Arc = { c: [(outer.c[0] + inner.c[0]) / 2, (outer.c[1] + inner.c[1]) / 2], r: [(outer.r[0] + inner.r[0]) / 2, (outer.r[1] + inner.r[1]) / 2] }
  for (let i = 0; i <= 120; i++) {
    const th = from + ((to - from) * i) / 120, p = at(mid, th), nx = Math.cos(th) / mid.r[0], ny = Math.sin(th) / mid.r[1], l = Math.hypot(nx, ny), u: Pt = [nx / l, ny / l]
    const out = hit(p, u, A, 1), inn = hit(p, [-u[0], -u[1]], B, 1)
    if (out === null || inn === null || (start !== undefined && p[0] - u[0] * inn < start)) continue
    const m = (out - inn) / 2
    P.push([p[0] + u[0] * m, p[1] + u[1] * m]); W.push(out + inn)
  }
  const total = P.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0)
  const cur = even(P, W, Math.max(4, Math.ceil(total / STEP)), false), n = cur.points.length - 1
  if (to === 0) {   // 세로로 끝나는 활은 끝을 반듯하게(수평으로) 자른다
    const [x, y] = cur.points[n], q = cur.widths[n]
    cur.points.splice(n, 1, [x, y - 0.8], [x, y - 0.4], [x, y]); cur.widths.splice(n, 1, q, q, q)
  }
  return { name, closed: false, ...cur }
}

/** 굵기가 같은 길: 곧은 점과 [가운데, 반지름, from, to] 호 */
export function path(name: string, t: number, parts: (Pt | [Pt, number, number, number])[], closed = false): Stroke {
  const P: Pt[] = []
  const push = (p: Pt) => { const l = P[P.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.01) P.push(p) }
  for (const q of parts) {
    if (typeof q[0] === 'number') push(q as Pt)
    else { const [c, r, from, to] = q as [Pt, number, number, number]; for (let i = 0; i <= 32; i++) { const th = from + (to - from) * i / 32; push([c[0] + r * Math.cos(th), c[1] + r * Math.sin(th)]) } }
  }
  if (closed && Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) < 0.01) P.pop()
  const total = P.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0)
  return { name, closed, ...even(P, P.map(() => t), closed ? 64 : Math.max(2, Math.ceil(total / 2)), closed) }
}

/**
 * 덧살: 굵기 t로 안쪽 굴림을 따라간 줄기 바깥에, 세로획을 v까지 채우고 바깥 굴림(a × b)을 만든다.
 * corner = 바깥 모서리 자리, sx · sy = 글자 안쪽 방향(±1), inner = 안쪽 굴림
 */
export function fillet(corner: Pt, sx: 1 | -1, sy: 1 | -1, a: number, b: number, t: number, v: number, inner: number): Stroke[] {
  const X = (x: number) => corner[0] + sx * x, Y = (y: number) => corner[1] + sy * y
  const cut = 0.29, out: Stroke[] = []
  // 바깥 굴림을 따라 겹겹이 t 깊이까지(굽이보다 두꺼우면 줄기가 접히므로 나눠 적음)
  for (let deep = 0, n = 0; deep < t - 0.5 && n < 4; n++) {
    const p = a - deep, r = b - deep
    if (p < 3 || r < 3) break
    const q = Math.min((r * r) / p, (p * p) / r, t - deep), edge: Pt[] = []
    for (let i = 0; i <= 24; i++) {
      const th = Math.PI + (Math.PI / 2) * i / 24, nx = Math.cos(th) / p, ny = Math.sin(th) / r, l = Math.hypot(nx, ny)
      edge.push([X(a + p * Math.cos(th) - nx / l * q / 2), Y(b + r * Math.sin(th) - ny / l * q / 2)])
    }
    const len = edge.reduce((s, e, i) => (i ? s + Math.hypot(e[0] - edge[i - 1][0], e[1] - edge[i - 1][1]) : 0), 0)
    out.push({ name: '덧살', closed: false, ...squareEnds(even(edge, edge.map(() => q), Math.max(6, Math.ceil(len / 2)), false), [0, sy], [sx, 0], 1.5) })
    deep += q * 0.7
  }
  const box = (x0: number, x1: number, y0: number, y1: number) => { if (x1 - x0 > 0.1 && y1 - y0 > 0.1) out.push(hbar(Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1)), Y((y0 + y1) / 2), y1 - y0, '덧살')) }
  box(cut * a, v, cut * b, Math.max(b, t))
  box(a, v + inner, 0, t)
  return out
}
