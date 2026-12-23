import { lay, stand } from './nib'
import { band, crescent, move, ovals, type Arc } from './strokes'
import type { Pt, Stroke } from './types'

/**
 * 모닝스페셜 꼴(폰트마다 다른 것만). 단위 = 원본에서 잰 칸(받침 없는 글자 높이 303, 받침이 있으면 397).
 * 원본에서 읽은 것은 「모닝스페셜」 다섯 자의 ㅁ ㄴ ㅅ ㅍ · ㅗ ㅣ ㅡ ㅔ ㅕ · 받침 ㅇ ㄹ뿐이고 나머지는 어림이다. 원본 윤곽은 여기 없다.
 */
export interface HangPen { t: number; v: number }
export interface HangForm {
  rows: number
  gaps: number
  share: number
  shareFinal: number
  /** 가장 좁은 너비 = posts × 세로획 + room */
  posts: number
  room: number
  /** 받침 없는 가로홀자 글자의 너비 종류(0 = 모, 1 = 스) */
  wide?: boolean
  /** 받침 없이 세로홀자 옆에 설 때 높이 ÷ 너비의 끝(동그라미가 너무 길쭉하지 않게) */
  tall?: number
  /** ㅗ 짧은기둥이 속으로 들어가 설 자리 [가운데 x ÷ 너비, 윗끝 y] */
  inside?: (w: number, h: number, pen: HangPen) => [number, number]
  /** 곁줄기가 들어갈 옆 빈 곳 */
  nook?: number
  /** 그 빈 곳으로 곁줄기를 더 길게 */
  reach?: number
  /** 오른쪽 기둥 끝이 굽은 ㅗ로 이어짐(원본 모) */
  flows?: boolean
  draw: (w: number, h: number, pen: HangPen, side: boolean) => Stroke[]
}

export const MORNING_VALUES = {
  /** 받침이 있으면 글자가 아래로 자란다 */
  height: 303, heightFinal: 397, stem: 51,
  /** 가로획은 늘 이 굵기: 남는 높이는 속공간으로 */
  bar: 23,
  gap: 22, gapMin: 12, gapFlat: 32, sideGap: 23, pairGap: 25,
  widths: [251, 285, 327, 369] as readonly number[],
  branch: 40,
  /** 떨어져 선 기둥과 닿자 · 받침 사이(원본 페: 기둥과 윗 가로획 사이 17) */
  near: 15, nearFinal: 11,
  between: 35,
}

type Draw = HangForm['draw']
const ALL = { tl: true, tr: true, bl: true, br: true }
export const bar = (x0: number, x1: number, y: number, t: number, name = '가로줄기'): Stroke[] => lay(name, x0, x1, y, t, ALL, {}, 5)
export const post = (x: number, v: number, y0: number, y1: number, name = '세로줄기'): Stroke[] => stand(name, x, v, y0, y1, ALL, {}, 6)

/** 두 타원 사이 굽은 획: 세로로 갈 때 굵고 가로로 갈 때 얇다 */
const sweep = (name: string, a: Arc, b: Arc, from: number, to: number, start?: number): Stroke => crescent(name, a, b, from, to, start)
const DEG = Math.PI / 180

/** 비스듬한 네모 획(원본 ㅅ 삐침): 끝은 획에 직각 */
function rod(name: string, a: Pt, b: Pt, w: number, r = 6, end = r): Stroke {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], points: Pt[] = [], widths: number[] = []
  const put = (d: number, cut: number) => { points.push([a[0] + u[0] * d, a[1] + u[1] * d]); widths.push(w - 2 * cut) }
  for (let i = 0; i <= 6; i++) { const d = r * (1 - Math.cos((Math.PI / 2) * i / 6)); put(d, r - Math.sqrt(r * r - (r - d) ** 2)) }
  for (let i = 6; i >= 0; i--) { const d = end * (1 - Math.cos((Math.PI / 2) * i / 6)); put(len - d, end - Math.sqrt(end * end - (end - d) ** 2)) }
  return { name, points, widths, closed: false }
}

/** 원본 ㄹ 윗부분처럼 곧게 내려온다(어림) */
const giyeok: Draw = (w, h, { t, v }) => [...bar(0, w, 0, t), ...post(w - v, v, 0, h)]
const kieuk: Draw = (w, h, p) => [...giyeok(w, h, p, false), ...bar(0, w - p.v * 0.5, (h - p.t) * 0.44, p.t)]
const nieun: Draw = (w, h, { t, v }) => [...post(0, v, 0, h), ...bar(0, w, h - t, t)]
/** 그릇 깊이는 너비의 이 몫까지. 세로홀자 앞에서 좁고 길어도 둥글게 남는다(어림) */
const ROUND = 0.62
/** 원본 셜의 ㄹ 아래: 왼쪽에서 내려와 그릇처럼 굽고 오른쪽 끝이 올라간다. y = 굽기 시작하는 높이 */
const bowl = (w: number, h: number, y: number, t: number, V: number): Stroke => {
  const R = h - y
  return sweep('둥근줄기', { c: [w * 0.516, y], r: [w * 0.516, R] }, { c: [w * 0.545, y], r: [w * 0.545 - Math.min(V, w * 0.27), Math.max(4, R - t * 0.87)] }, Math.PI, Math.max(18 * DEG, Math.asin(Math.min(0.9, (t / 2 + 15) / Math.max(1, R - t * 0.87)))))
}
const rieul: Draw = (w, h, { t, v }) => {
  const m = Math.max(t + 11, 0.3 * h, h - w * ROUND - t / 2), V = Math.min(v, w * 0.4)
  return [...bar(0, w, 0, t), ...post(w - V, V, 0, m + t), ...bar(0, w, m, t), bowl(w, h, m + t / 2, t, V)]
}
/** ㅌ: 아래가 ㄹ처럼 굽어 끝이 올라간다(하니무스 12-23 23:32) */
const tieut: Draw = (w, h, { t, v }) => {
  const m = Math.max(t + 11, 0.3 * h), V = Math.min(v, w * 0.27), y = Math.max(m + t / 2, h - w * ROUND), k = y > m + t / 2 ? (h - t) * 0.44 : m
  return [...bar(0, w, 0, t), ...post(0, V, 0, y + 2), ...bar(V * 0.5, w, k, t), bowl(w, h, y, t, V)]
}
/** ㄷ도 ㅌ처럼 끝이 올라간다(하니무스 12-23 23:43) */
const digeut: Draw = (w, h, { t, v }) => {
  const y = Math.max(t, 0.3 * h, h - w * ROUND), V = Math.min(v, w * 0.27)
  return [...bar(0, w, 0, t), ...post(0, V, 0, y + 2), bowl(w, h, y, t, V)]
}
const mieum: Draw = (w, h, { t, v }) => [...post(0, v, 0, h), ...bar(0, w, 0, t), ...post(w - v, v, 0, h), ...bar(0, w, h - t, t)]
const bieup = (n: number): Draw => (w, h, { t, v }) => [...Array.from({ length: n }, (_, i) => post((i * (w - v)) / (n - 1), v, 0, h)).flat(), ...bar(v * 0.5, w - v * 0.5, (h - t) * 0.46, t), ...bar(0, w, h - t, t)]
/** ㅍ: 두 기둥이 윗 가로획에서 떨어져 있다(원본 페) */
const pieup: Draw = (w, h, { t, v }) => {
  const x = Math.min(w * 0.146, (w - 2 * v - 18) / 2), g = Math.min(17, h * 0.1)
  return [...bar(0, w, 0, t), ...post(x, v, t + g, h - t / 2), ...post(w - x - v, v, t + g, h - t / 2), ...bar(0, w, h - t, t)]
}
/** ㅅ: 삐침은 42도로 기운 네모 획, 내림은 삐침 아래 끝에서 넘어 내려가는 활(원본 스 · 셜). lift = 삐침 머리가 윗선 밖으로 나가는 높이 */
const arch = (w: number, h: number, v: number, lift: number) => {
  const k = Math.min(1, (h + lift) / 188, w / 199), V = Math.min(v, MORNING_VALUES.stem * (0.35 + 0.65 * k), w * 0.3)
  return { V, top: (h + lift) * (0.53 - 0.07 * Math.min(1, Math.max(0, (h - 172) / 68))) - lift }
}
const legs = (w: number, h: number, { v }: HangPen, lift = 8): Stroke[] => {
  const { V, top } = arch(w, h, v, lift), S = V * 0.95, thin = Math.max(8, 18 * Math.min(1, V / 48))
  const foot = Math.min(w * 0.31, V * (1.1 + 0.26 * Math.min(1, Math.max(0, (h - 172) / 68)))), cx = w * 0.43, ix = Math.min(cx - 6, w * 0.31), inner: Pt = [w - foot - ix, h - top - thin]
  // 원본은 39도, 좁은 칸에서는 윗선에 닿도록 더 세운다
  const tilt = Math.min(0.81, (w * 0.62) / Math.max(1, top + thin * 0.6 + lift)), l = Math.hypot(1, tilt), u: Pt = [-tilt / l, 1 / l], n: Pt = [1 / l, tilt / l]
  const along = (p: Pt, a: number, b: number): Pt => [p[0] + u[0] * a + n[0] * b, p[1] + u[1] * a + n[1] * b]
  // 삐침 아래 끝의 오른쪽 모서리가 내림 안쪽 활의 시작점과 만난다
  const x = n[0] * S, c = Math.min(0.92, (ix - x) / inner[0]), low: Pt = [0, h - inner[1] * Math.sqrt(1 - c * c) - n[1] * S * 0.86], long = Math.max(S * 0.9, (low[1] + lift) / u[1])
  return [rod('삐침', along(low, -long, S / 2), along(low, 0, S / 2), S, 6, 5), sweep('내림', { c: [cx, h], r: [w - cx, h - top] }, { c: [ix, h], r: inner }, -Math.PI, 0, x - 3)]
}
/** 보보다 좁게 서고, 낮아지면 같이 좁아져 납작해지지 않는다(원본 스의 비율) */
const legWidth = (w: number, h: number, side: boolean, ratio: number) => Math.min(side || w < 200 ? w : w * 0.86, h * ratio)
const siot: Draw = (w, h, p, side) => { const q = legWidth(w, h + 8, side, 1.35); return move(legs(q, h, p), (w - q) * (side ? 0 : 0.5), 0) }
/** ㅈ: 윗 가로획과 ㅅ은 ㅍ처럼 떨어져 있다(어림) */
const jieut: Draw = (w, h, p, side) => { const y = p.t + Math.min(12, h * 0.07), q = legWidth(w, h - y, side, 1.45); return [...bar(0, w, 0, p.t), ...move(legs(q, h - y, p, 0), (w - q) * 0.5, y)] }
/** 동그라미: 바깥 · 속 타원 사이. 굽이보다 두꺼우면 줄기가 접히므로 겹겹이 나눠 적는다 */
const ring = (w: number, h: number, { t, v }: HangPen): Stroke[] => {
  const V = Math.min(v, w * 0.3), T = Math.min(t * 0.8, h * 0.22), n = Math.min(5, Math.max(1, Math.ceil(V / Math.max(8, (h / 2 - T) ** 2 / (w / 2 - V)) / 0.9)))
  return Array.from({ length: n }, (_, k) => ovals(k ? '덧살' : '동그라미', [w / 2, h / 2], [w / 2 - (V * k) / n, h / 2 - (T * k) / n], [w / 2 - (V * (k + 1)) / n - (k < n - 1 ? 0.8 : 0), h / 2 - (T * (k + 1)) / n - (k < n - 1 ? 0.5 : 0)]))
}
const ieung: Draw = (w, h, p) => ring(w, h, p)
const topGap = (h: number) => Math.min(13, h * 0.075)
const tick = (w: number, t: number): Stroke[] => { const q = Math.min(w * 0.42, 104); return bar((w - q) / 2, (w + q) / 2, 0, t, '꼭지') }
const hieut: Draw = (w, h, p) => {
  const g = topGap(h), y = 2 * (p.t + g), q = Math.min(w, Math.max((h - y) * 1.35, w * 0.8))
  return [...tick(w, p.t), ...bar(0, w, p.t + g, p.t, '보'), ...move(ring(q, h - y, p), (w - q) / 2, y)]
}
const chieut: Draw = (w, h, p, side) => { const y = p.t + topGap(h); return [...tick(w, p.t), ...move(jieut(w, h - y, p, side), 0, y)] }

const twin = (a: HangForm, b: HangForm, gap: number): Draw => (w, h, p, side) => {
  const n = a.posts + b.posts, v = Math.min(p.v, Math.max((w - gap - (a.room + b.room) * 0.8) / n, ((w - gap) * 0.54) / (n + 0.2 * (n - 2)) / 1)), wa = ((w - gap) * (a.posts * v + a.room)) / ((a.posts + b.posts) * v + a.room + b.room), q = { t: p.t, v }
  return [...a.draw(wa, h, q, side), ...move(b.draw(w - gap - wa, h, q, side), wa + gap, 0)]
}
const form = (rows: number, gaps: number, share: number, shareFinal: number, posts: number, room: number, draw: Draw, more: Partial<HangForm> = {}): HangForm => ({ rows, gaps, share, shareFinal, posts, room, draw, ...more })

const one: Record<string, HangForm> = {
  ㄱ: form(1, 1.4, 1.5, 0.9, 1, 120, giyeok, { inside: (w, h, p) => [(w - p.v) / 2 / w, p.t + Math.max(MORNING_VALUES.near, h * 0.22)] }),
  ㄴ: form(1, 1, 1, 0.9, 1, 141, nieun),
  ㄷ: form(2, 1, 1.4, 1, 1, 130, digeut),
  ㄹ: form(3, 2, 1.5, 1.2, 1, 140, rieul),
  ㅁ: form(2, 1, 1.5, 1.3, 2, 80, mieum, { flows: true }),
  ㅂ: form(2, 2, 1.5, 1.2, 2, 80, bieup(2)),
  ㅅ: form(1, 2, 1.5, 1.4, 1, 145, siot, { wide: true, nook: 24, reach: 14 }),
  ㅇ: form(2, 1, 1.7, 2.1, 2, 88, ieung, { wide: true, tall: 1.25 }),
  ㅈ: form(2, 2.4, 1.5, 1.3, 1, 145, jieut, { wide: true, nook: 24, reach: 14 }),
  ㅊ: form(3, 2.9, 1.5, 1.2, 1, 145, chieut, { wide: true, nook: 24, reach: 14 }),
  ㅋ: form(2, 2, 1.5, 1, 1, 120, kieuk, { inside: (w, h, p) => [(w - p.v) / 2 / w, (h - p.t) * 0.44 + p.t + MORNING_VALUES.near] }),
  ㅌ: form(3, 2, 1.5, 1, 1, 130, tieut),
  ㅍ: form(2, 1.6, 1.5, 1.3, 2, 76, pieup, { nook: 38 }),
  ㅎ: form(4, 2.2, 1.6, 1.5, 2, 88, hieut, { wide: true, tall: 1.5 }),
}
const both = (a: string, b: string, gap = 18): HangForm => {
  const A = one[a], B = one[b]
  return form(Math.max(A.rows, B.rows), Math.max(A.gaps, B.gaps), Math.max(A.share, B.share), Math.max(A.shareFinal, B.shareFinal), (A.posts + B.posts) * 0.92, (A.room + B.room) * 0.62 + gap, twin(A, B, gap), { wide: true })
}
export const MORNING_CHO: Record<string, HangForm> = {
  ...one, ㄲ: both('ㄱ', 'ㄱ'), ㄸ: both('ㄷ', 'ㄷ'), ㅆ: { ...both('ㅅ', 'ㅅ', 0), nook: 9 }, ㅉ: { ...both('ㅈ', 'ㅈ', 8), nook: 9 }, ㅃ: form(2, 2, 1.5, 1.2, 3, 84, bieup(3), { wide: true }),
}
export const MORNING_JONG: Record<string, HangForm> = {
  ...one, ㄲ: MORNING_CHO.ㄲ, ㅆ: MORNING_CHO.ㅆ,
  ㄳ: both('ㄱ', 'ㅅ'), ㄵ: both('ㄴ', 'ㅈ'), ㄶ: both('ㄴ', 'ㅎ'), ㄺ: both('ㄹ', 'ㄱ'), ㄻ: both('ㄹ', 'ㅁ'), ㄼ: both('ㄹ', 'ㅂ'),
  ㄽ: both('ㄹ', 'ㅅ'), ㄾ: both('ㄹ', 'ㅌ'), ㄿ: both('ㄹ', 'ㅍ'), ㅀ: both('ㄹ', 'ㅎ'), ㅄ: both('ㅂ', 'ㅅ'),
}
/** 곧게 내려오다 왼쪽으로 굽어 보가 되는 짧은기둥 */
export const curling = (w: number, x: number, q: number, y0: number, yb: number, t: number): Stroke[] => { const c = Math.max(3, x - q * 0.5 - (yb - y0) * 1.1); return [sweep('짧은기둥', { c: [c, y0], r: [x + q / 2 - c, yb + t - y0] }, { c: [c, y0], r: [x - q / 2 - c, yb - y0] }, 0, 90 * DEG), ...bar(0, w, yb, t, '보')] }
/** 원본 모의 ㅗ: ㅁ 오른쪽 기둥 끝에서 왼쪽 아래로 넘어가 보가 된다. y0 = 시작 윗선, yb = 보 윗선 */
export const flowing = (w: number, y0: number, yb: number, { t, v }: HangPen): Stroke[] => {
  const H = yb + t - y0, cx = w - 11, V = Math.min(v * 1.27, w * 0.3, H * 0.62)
  return [band('짧은기둥', [{ a: { c: [cx, yb + t], r: [cx, H] }, b: { c: [cx, yb + t * 0.45], r: [cx - V, Math.max(6, H - t * 0.55 - 18 * Math.min(1, t / 23))] }, from: -Math.PI / 2, to: -Math.PI }]), ...post(w - v, v, y0 - 12, y0 + 18, '덧살'), ...bar(1.5, w, yb, t, '보')]
}
