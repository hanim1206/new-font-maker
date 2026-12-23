import { path } from './strokes'
import type { Pt, Stroke } from './types'

/**
 * 날 각도를 고정한 납작붓 자국을 줄기로 적는 조각들(서울력처럼 가로로 넓은 붓, 정한 것 51 · 68 · 71).
 * 엔진은 중심선에 직각으로만 벌리고 자르므로, 붓 특징 셋을 이렇게 옮긴다.
 *  - 한쪽만 둥근 모서리: 양쪽을 둥글린 줄기 + 안 둥근 모서리를 채우는 작은 덧살
 *  - 허리(누름): 점마다 굵기
 *  - 비스듬한 획의 수평 끝: 직각으로 끝나는 몸통 + 뾰족한 모서리를 채우는 쐐기 덧살
 */
export interface Corners { tl?: boolean; tr?: boolean; bl?: boolean; br?: boolean }
/** 변이 안으로 휜 깊이 */
export interface Dent { a?: number; b?: number }
const bow = (s: number) => 4 * s * (1 - s)

/** 끝에서 d만큼 떨어진 곳의 둥근 모서리 깊이 */
const roundOff = (d: number, r: number) => (d >= r ? 0 : r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))))

/** 0 → len 자리들: 끝 쪽 r 안은 촘촘히 */
function steps(len: number, r: number): number[] {
  const out: number[] = []
  if (r > 0) for (let i = 0; i <= 8; i++) out.push(r * (1 - Math.cos((Math.PI / 2) * i / 8)))
  else out.push(0)
  const n = Math.max(2, Math.ceil((len - 2 * r) / 12))
  for (let i = 1; i < n; i++) out.push(r + ((len - 2 * r) * i) / n)
  if (r > 0) for (let i = 8; i >= 0; i--) out.push(len - r * (1 - Math.cos((Math.PI / 2) * i / 8)))
  else out.push(len)
  return out
}

/** 네모 획(가로 lying · 세로). round = 둥근 모서리, dent = 위(왼) · 아래(오른) 변의 허리 */
function slab(name: string, x0: number, y0: number, x1: number, y1: number, lying: boolean, round: Corners, r0: number, dent: Dent): Stroke[] {
  const [p0, p1, q0, q1] = lying ? [x0, x1, y0, y1] : [y0, y1, x0, x1], len = p1 - p0, thick = q1 - q0
  if (len <= 0.5 || thick <= 0.5) return []
  const any = round.tl || round.tr || round.bl || round.br, r = any ? Math.min(r0, len / 2 - 0.1, thick / 2 - 0.1) : 0
  // [머리 q0쪽, 머리 q1쪽, 맺음 q0쪽, 맺음 q1쪽]
  const c = lying ? [round.tl, round.bl, round.tr, round.br] : [round.tl, round.tr, round.bl, round.br]
  const headR = r > 0 && (c[0] || c[1]), tailR = r > 0 && (c[2] || c[3]), points: Pt[] = [], widths: number[] = []
  const put = (p: number, q: number): Pt => (lying ? [p, q] : [q, p])
  for (const d of steps(len, r)) {
    const s = d / len, a = q0 + (dent.a ?? 0) * bow(s), b = q1 - (dent.b ?? 0) * bow(s)
    const cut = (headR ? roundOff(d, r) : 0) + (tailR ? roundOff(len - d, r) : 0)
    points.push(put(p0 + d, (a + b) / 2)); widths.push(Math.max(0.2, b - a - 2 * cut))
  }
  const out: Stroke[] = [{ name, points, widths, closed: false }]
  const fill = (p: number, dir: 1 | -1, q: number, side: 1 | -1) => {
    const a = put(Math.min(p, p + dir * r), q + (side * r) / 2), b = put(Math.max(p, p + dir * r), q + (side * r) / 2)
    out.push({ name: '덧살', points: [a, b], widths: [r, r], closed: false })
  }
  if (headR && !c[0]) fill(p0, 1, q0, 1)
  if (headR && !c[1]) fill(p0, 1, q1, -1)
  if (tailR && !c[2]) fill(p1, -1, q0, 1)
  if (tailR && !c[3]) fill(p1, -1, q1, -1)
  return out
}
export const lay = (name: string, x0: number, x1: number, y: number, t: number, round: Corners = {}, dent: Dent = {}, r = 10): Stroke[] => slab(name, x0, y, x1, y + t, true, round, r, dent)
export const stand = (name: string, x: number, v: number, y0: number, y1: number, round: Corners = {}, dent: Dent = {}, r = 11): Stroke[] => slab(name, x, y0, x + v, y1, false, round, r, dent)

/** 두 획 사이를 잇는 짧은 토막: 옆 빈 곳의 끝이 알약처럼 둥글다(봄 ㅗ · 울 ㅜ · 책 ㅐ) */
export function neck(name: string, a: Pt, b: Pt, width: number): Stroke {
  const lying = a[1] === b[1], len = lying ? b[0] - a[0] : b[1] - a[1], half = len / 2, k = Math.min(half, 19), points: Pt[] = [], widths: number[] = []
  for (let i = 0; i <= 24; i++) {
    const d = half * (1 - Math.cos((Math.PI * i) / 24)), near = Math.min(d, len - d)
    points.push(lying ? [a[0] + d, a[1]] : [a[0], a[1] + d]); widths.push(width + 2 * roundOff(near, k))
  }
  return { name, points, widths, closed: false }
}

/** 곧은 가로 덧살 */
const fillBar = (x0: number, x1: number, y0: number, y1: number): Stroke => ({ name: '덧살', points: [[x0, (y0 + y1) / 2], [x1, (y0 + y1) / 2]], widths: [y1 - y0, y1 - y0], closed: false })
/** 두 변 사이 속을 가로 토막으로 채운다. 토막 끝의 계단은 변을 따라간 줄기(두께 q) 밑에 숨는다 */
function fillBetween(left: (y: number) => number, right: (y: number) => number, y0: number, y1: number, q: number): Stroke[] {
  const out: Stroke[] = [], steep = Math.abs(left(y1) - left(y0)) / (y1 - y0), n = Math.max(1, Math.ceil(((y1 - y0) / (q * 0.8)) * Math.max(1, steep * 1.4)))
  for (let i = 0; i < n; i++) {
    const a = y0 + ((y1 - y0) * i) / n, b = y0 + ((y1 - y0) * (i + 1)) / n, ys = [0, 0.25, 0.5, 0.75, 1].map((k) => a + (b - a) * k)
    const x0 = Math.max(...ys.map(left)), x1 = Math.min(...ys.map(right))
    if (x1 - x0 > 0.5) out.push(fillBar(x0, x1, Math.max(y0, a - 0.3), Math.min(y1, b + 0.3)))
  }
  return out
}

/**
 * 비스듬한 획: 왼쪽 변 left(s) · 가로 너비 v, 위아래 끝은 수평. roundTop = 뾰족한 위 모서리를 둥글림.
 * 엔진 끝은 획에 직각뿐이라 두 변을 따라간 줄기 + 속 덧살 + 뾰족한 모서리 쐐기로 적는다.
 */
export function slant(name: string, left: (s: number) => number, v: number, y0: number, y1: number, roundTop: number): Stroke[] {
  const H = y1 - y0
  if (H < 2) return []
  const X = (y: number, off: number) => left(Math.max(0, Math.min(1, (y - y0) / H))) + off, slope = (y: number) => (X(Math.min(y1, y + 0.5), 0) - X(Math.max(y0, y - 0.5), 0)) / (Math.min(y1, y + 0.5) - Math.max(y0, y - 0.5))
  const q = Math.min(18, v * 0.3, H * 0.3), out: Stroke[] = [], tips: Stroke[] = []
  const cutTop = slope(y0 + 0.5) < 0 ? roundTop * 1.2 : 0
  for (const right of [true, false]) {   // 변을 따라간 줄기: 바깥 가장자리 = 변
    const points: Pt[] = [], sign = right ? -1 : 1, from = y0 + (right ? cutTop : 0), n = Math.max(8, Math.ceil((H + Math.abs(X(y1, 0) - X(y0, 0))) / 5))
    for (let i = 0; i <= n; i++) {
      const y = from + ((y1 - from) * i) / n, m = slope(y), l = Math.hypot(1, m), py = y - (sign * m * q) / 2 / l
      if (py - Math.abs((m * q) / 2 / l) < y0 - 0.05 || py + Math.abs((m * q) / 2 / l) > y1 + 0.05) continue
      points.push([X(y, right ? v : 0) + (sign * q) / 2 / l, py])
    }
    if (points.length > 2) out.push({ name: right ? '덧살' : name, points, widths: points.map(() => q), closed: false })
  }
  for (const top of [true, false]) {   // 위: 획이 왼쪽 아래로 가면 오른쪽 위가 뾰족
    const y = top ? y0 : y1, m = slope(top ? y0 + 0.5 : y1 - 0.5), rightTip = top ? m < 0 : m > 0, r = top && rightTip ? roundTop : 0
    if (Math.abs(m) < 0.02 && !r) continue
    const tip: Pt = [X(y, rightTip ? v : 0), y], yy = top ? 1 : -1, l = Math.hypot(1, m), dir = rightTip ? -1 : 1
    const u0: Pt = [dir + (m * yy) / l, yy / l], ul = Math.hypot(u0[0], u0[1]), u: Pt = [u0[0] / ul, u0[1] / ul], cos = Math.abs(u[0]), sin = Math.sqrt(1 - cos * cos), tan = sin / cos
    const arm = Math.min(v * 0.9, H * l * 0.9, Math.max(q * 1.6, r * 3, (q * l) / Math.max(0.3, 1))), far = arm * cos, start = r ? r / sin - r : 0.05, c = start + r, touch = c - r * sin, P: Pt[] = [], W: number[] = []
    for (let i = 0; i <= 28; i++) {
      const d = start + (far - start) * (i / 28) ** 1.5
      P.push([tip[0] + u[0] * d, tip[1] + u[1] * d]); W.push(Math.max(0.1, r && d < touch ? 2 * Math.sqrt(Math.max(0, r * r - (c - d) ** 2)) : 2 * d * tan))
    }
    tips.push({ name: '덧살', points: P, widths: W, closed: false })
  }
  const lim = (y: number) => (y - y0 < cutTop ? cutTop * 1.1 : 0)   // 둥근 모서리 자리는 비워 둠
  return [...out, ...tips, ...fillBetween((y) => X(y, 0), (y) => X(y, v) - lim(y), y0, y1, q)]
}

/** 알약 고리: 바깥 · 속 모두 양끝(높으면 위아래)이 반원. 납작하면 위아래 바깥 변에 허리 둘(두 획이 만난 가운데는 도로 나옴, 울 ㅇ) */
export function pill(w: number, h: number, t: number, v: number, dent: number): Stroke[] {
  const R = Math.min(w, h) / 2, r = Math.max(1, Math.min(w - 2 * v, h - 2 * t) / 2), q = Math.min(t, 16), out: Stroke[] = [], x0 = Math.min(w / 2, Math.max(R, v + r))
  const arcs: [number, number, number, number][] = [[0, 0, -Math.PI, -Math.PI / 2], [1, 0, -Math.PI / 2, 0], [1, 1, 0, Math.PI / 2], [0, 1, Math.PI / 2, Math.PI]]
  for (const [i, j, a, b] of arcs) {
    out.push(path(out.length ? '덧살' : '동그라미', q, [[[i ? w - R : R, j ? h - R : R], R - q / 2, a - 0.02, b + 0.02]]))
    const k = 3 / (r + q / 2); out.push({ ...path('덧살', q, [[[i ? w - v - r : v + r, j ? h - t - r : t + r], r + q / 2, a - k, b + k]]) })
  }
  const outer = (y: number) => { const d = Math.min(y, h - y); return d < R ? R - Math.sqrt(Math.max(0, R * R - (R - d) ** 2)) : 0 }
  const inner = (y: number) => { const d = Math.min(y, h - y) - t; return d < 0 ? x0 : Math.min(x0, d < r ? v + r - Math.sqrt(Math.max(0, r * r - (r - d) ** 2)) : v) }
  const cuts = [0, t, Math.max(t, Math.min(h / 2, t + r)), Math.min(h - t, Math.max(h / 2, h - t - r)), h - t, h]
  for (let i = 0; i < 5; i++) if (cuts[i + 1] - cuts[i] > 0.5) {
    const bars = fillBetween(outer, inner, cuts[i], cuts[i + 1], q)
    out.push(...bars, ...bars.map((s): Stroke => ({ ...s, points: [[w - s.points[1][0], s.points[1][1]], [w - s.points[0][0], s.points[0][1]]] })))
  }
  if (w - 2 * x0 > 0.5) for (const top of [true, false]) {
    const points: Pt[] = [], widths: number[] = [], D = dent * Math.min(1, (w - 2 * x0) / 120)
    for (let i = 0; i <= 40; i++) { const s = i / 40, k = D * Math.sin(2 * Math.PI * s) ** 2; points.push([x0 - 0.5 + (w - 2 * x0 + 1) * s, top ? (t + k) / 2 : h - (t + k) / 2]); widths.push(t - k) }
    out.push({ name: '덧살', points, widths, closed: false })
  }
  return out
}
