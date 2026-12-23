import { move } from './strokes'
import type { Pt, Stroke } from './types'

/**
 * 좋은안녕 꼴(폰트마다 다른 것만). 단위 = 원본에서 잰 칸(받침 없는 글자 높이 428, 받침이 있으면 449).
 * 원본에서 읽은 것은 ㅈ ㅇ ㄴ ㄱ ㅂ · ㅗ ㅡ ㅏ ㅕ ㅜ ㅣ · 받침 ㅎ ㄴ ㅇ ㅅ뿐이고 나머지는 어림이다. 원본 윤곽은 여기 없다.
 * 굵기가 하나라서 자소를 모두 중심선(굴린 길)으로 적는다.
 */
export interface LoopForm {
  rows: number
  gaps: number
  share: number
  shareFinal: number
  /** 세로홀자 옆에 설 때 가장 좁은 너비 */
  need: number
  /** 가로홀자 위에서 양옆으로 들어가는 칸 */
  inset?: number
  /** 받침일 때 양옆으로 들어가는 칸 */
  tuckFinal?: number
  /** 아래가 ㅡ ㅜ의 보에 닿는 꼴: 'lie' = 고리 밑줄이 보와 겹침(은), 'stand' = 오른쪽 기둥이 보까지 내려옴(굿) */
  lands?: 'lie' | 'stand'
  /** 아래가 그릇(끝이 올라간 굽이)이라 받침 ㅇ이 거기서 이어짐(녕) */
  bowl?: boolean
  /** ㅗ 짧은기둥이 속으로 들어가 설 자리 [가운데 x ÷ 너비, 윗끝 y] */
  inside?: (h: number, t: number) => [number, number]
  draw: (w: number, h: number, t: number, side: boolean) => Stroke[]
}

export const ANNYEONG_VALUES = {
  height: 428, heightFinal: 449,
  /** 획 굵기는 가로 · 세로가 같다 */
  stem: 31,
  gap: 22, gapMin: 12, sideGap: 33, pairGap: 30,
  /** 받침이 없으면 첫닿자는 기둥보다 위아래로 이만큼 짧다(바 · 이) */
  drop: 36,
  /** 받침이 있을 때는 조금만(안 · 녕) */
  dropFinal: 9,
  widths: [325, 360, 400, 445] as readonly number[],
  outer: 40, inner: 52,
  between: 34,
}

type Draw = LoopForm['draw']
const DEG = Math.PI / 180
/** 굽은 줄기가 접히지 않는 가장 작은 굽이 반지름(굵기의 절반 + 조금) */
const tight = (t: number) => t / 2 + 2.5

export const bar = (x0: number, x1: number, y: number, t: number, name = '가로줄기'): Stroke => ({ name, points: [[x0, y], [x1, y]], widths: [t, t], closed: false })
export const post = (x: number, y0: number, y1: number, t: number, name = '세로줄기'): Stroke => ({ name, points: [[x, y0], [x, y1]], widths: [t, t], closed: false })

/** 타원 활 위의 점. 납작해서 굽이가 접힐 자리면 위아래에 곧은 토막을 넣어 알약 꼴로 */
export function oval(cx: number, cy: number, rx: number, ry: number, from: number, to: number, t: number, maxX = rx, maxY = ry): Pt[] {
  const m = tight(t), qx = Math.min(maxX, Math.max(4, (ry * ry) / m)), qy = Math.min(maxY, Math.max(4, (rx * rx) / m)), n = Math.max(6, Math.ceil(Math.abs(to - from) / (5 * DEG)))
  const lo = Math.min(from, to), hi = Math.max(from, to), axis = [-2, -1, 0, 1, 2, 3, 4].map((k) => k * 90 * DEG).filter((a) => a > lo + 0.01 && a < hi - 0.01)
  const at = [...Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n).filter((a) => axis.every((b) => Math.abs(a - b) > 0.02)), ...axis].sort((a, b) => (to > from ? a - b : b - a))
  const out: Pt[] = []
  for (const a of at) {
    const c = Math.cos(a), s = Math.sin(a)
    // 곧은 토막의 두 끝은 축 위의 점에서 갈라진다: 지나가는 쪽 차례로 두 점
    const flatX = Math.abs(c) < 1e-6, flatY = Math.abs(s) < 1e-6, dir = Math.sign(to - from), sx = flatX ? [dir * Math.sign(s), -dir * Math.sign(s)] : [Math.sign(c)], sy = flatY ? [-dir * Math.sign(c), dir * Math.sign(c)] : [Math.sign(s)]
    const ends = sx.flatMap((u) => sy.map((v): Pt => [cx + u * (rx - qx) + qx * c, cy + v * (ry - qy) + qy * s]))
    // 엔진이 점 사이를 곡선으로 잇기 때문에 곧은 토막에도 점을 촘촘히 둔다(안 그러면 살짝 부푼다)
    const parts = ends.length > 1 ? Math.ceil(Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) / 8) : 0
    out.push(ends[0], ...Array.from({ length: parts }, (_, i): Pt => [ends[0][0] + ((ends[1][0] - ends[0][0]) * (i + 1)) / parts, ends[0][1] + ((ends[1][1] - ends[0][1]) * (i + 1)) / parts]))
  }
  return out
}
/** 고리의 굽이 배수. 긴 쪽 ÷ 짧은 쪽이 이 값까지면 타원 그대로, 그보다 길면 1(양끝 반원)로 빠르게 간다. 옆으로는 원본 은 · 녕의 ㅇ이 타원이라 더 늦게 [어림] */
const ROUND_TALL = 1.25, ROUND_WIDE = 1.35
const bend = (rx: number, ry: number) => { const long = Math.max(rx, ry) / Math.min(rx, ry), until = ry > rx ? ROUND_TALL : ROUND_WIDE; return Math.max(1, Math.min(long, until - (long - until) * 8)) }
/** 고리. 길어지면 타원 대신 캡슐: 양끝은 반원, 가운데는 곧게(녕의 ㄴ처럼) */
export function loop(cx: number, cy: number, rx: number, ry: number, from: number, to: number, t: number): Pt[] {
  const k = bend(rx, ry)
  return oval(cx, cy, rx, ry, from, to, t, Math.min(rx, ry * k), Math.min(ry, rx * k))
}
/** 끝 토막이 거의 가로 · 세로면 딱 맞춰 끝이 반듯하게 잘리게 */
const square = (e: Pt, n: Pt): Pt => { const dx = Math.abs(e[0] - n[0]), dy = Math.abs(e[1] - n[1]); return dx < dy * 0.12 ? [n[0], e[1]] : dy < dx * 0.12 ? [e[0], n[1]] : e }
/** 점을 이은 한 획 */
export function route(name: string, t: number, points: Pt[], closed = false): Stroke {
  const P = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.5)
  if (!closed) for (const [e, n] of [[0, 1], [P.length - 1, P.length - 2]]) P[e] = square(P[e], P[n])
  return { name, points: P, widths: P.map(() => t), closed }
}
export function ring(w: number, h: number, t: number): Stroke[] {
  return [route('동그라미', t, loop(w / 2, h / 2, (w - t) / 2, (h - t) / 2, -90 * DEG, 265 * DEG, t), true)]
}

/** 원본 굿의 ㄱ: 시작과 꺾임을 모두 둥글린다. 왼쪽 끝은 짧게 내려온다 */
const giyeok: Draw = (w, h, t, side) => {
  const c = t / 2, r = Math.min(88, (w - t) / 2, side ? 88 : h * 0.5), ry = Math.min(r, h * 0.52)
  return [route('가로줄기', t, [...oval(c + r, c + ry, r, ry, -180 * DEG, -90 * DEG, t), ...oval(w - c - r, c + ry, r, ry, -90 * DEG, 0, t), [w - c, h]])]
}
const kieuk: Draw = (w, h, t, side) => [...giyeok(w, h, t, side), bar(w * 0.16, w - t * 0.5, side ? h * 0.46 : t + (h - t) * 0.5, t)]
/** 그릇: 왼쪽에서 곧게 내려와 굽고 오른쪽 끝이 올라간다(원본 은 · 안 · 녕의 ㄴ). least = 끝에서 덜 올라간 각도, ceil = 끝이 올라갈 수 있는 가장 높은 곳 */
const bowlPath = (w: number, h: number, t: number, top: number, least: number, ceil = -Infinity): Pt[] => {
  const c = t / 2, ry = Math.max(tight(t), Math.min(94, h - top - c, (w - t) * 0.42)), y = h - c - ry, lift = Math.max(least, Math.asin(Math.min(0.6, Math.max(0, (ceil - y) / ry))))
  return [[c, Math.min(top, y - 1)], ...oval(w / 2, y, w / 2 - c, ry, 180 * DEG, lift, t), ...(lift ? [] : [[w - c, y - 6], [w - c, y - 12]] as Pt[])]
}
const nieun: Draw = (w, h, t, side) => [route('둥근줄기', t, bowlPath(w, h, t, 0, side ? 12 * DEG : 0))]
const digeut: Draw = (w, h, t, side) => [bar(0, w, t / 2, t), route('둥근줄기', t, bowlPath(w, h, t, t / 2, side ? 12 * DEG : 4 * DEG))]
const tieut: Draw = (w, h, t, side) => {
  const m = t / 2 + (h - t) * (h > 220 ? 0.4 : 0.45)
  return [bar(0, w, t / 2, t), bar(t / 2, w - t * 0.4, m, t), route('둥근줄기', t, bowlPath(w, h, t, t / 2, side ? 12 * DEG : 4 * DEG, m + t / 2 + 14))]
}
/** ㄹ: 위는 ㄱ처럼 둥글게 꺾이고 아래는 그릇 */
const rieul: Draw = (w, h, t, side) => {
  const c = t / 2, m = c + (h - t) * 0.46, ry = (m - c) / 2, rx = Math.min(ry * 1.15, w * 0.4)
  return [route('가로줄기', t, [[0, c], ...oval(w - c - rx, c + ry, rx, ry, -90 * DEG, 90 * DEG, t), [c, m]]), route('둥근줄기', t, bowlPath(w, h, t, m - c, side ? 12 * DEG : 4 * DEG, m + c + 14))]
}
/** ㅁ: 윗변은 곧고 아래 모서리만 둥글다(ㅇ과 갈리게) */
const mieum: Draw = (w, h, t) => {
  const c = t / 2, r = Math.min(78, (w - t) / 2.4, (h - t) * 0.62)
  return [bar(0, w, c, t), route('둥근줄기', t, [[c, c], ...oval(c + r, h - c - r, r, r, 180 * DEG, 90 * DEG, t), ...oval(w - c - r, h - c - r, r, r, 90 * DEG, 0, t), [w - c, c]])]
}
/** 원본 바의 ㅂ: 왼쪽 짧은 세로획은 떨어져 있고, 오른쪽 획이 내려와 한 바퀴 돌아 자기에게 닿는다 */
const bieup: Draw = (w, h, t) => {
  const c = t / 2, y = Math.min(h * 0.385, h - 2.5 * t - 6), top = Math.max(t * 0.9 + c, y), ry = (h - c - top) / 2, cy = top + ry, rx = (w - t) / 2
  return [post(c, 0, Math.max(t * 0.55, top - c + Math.min(8, h * 0.02) - Math.max(0, 14 - ry * 0.12)), t), route('걸침', t, [[w - c, 0], ...loop(w / 2, cy, rx, ry, 0, 270 * DEG, t), [w, top]])]
}
/** 원본 굿의 ㅅ: 기둥 하나가 내려와 양쪽으로 굽어 발이 바닥에 눕는다. stem = 기둥 윗끝 */
export const legs = (w: number, h: number, t: number, stem = 0): Stroke[] => {
  const c = t / 2, x = w / 2, rx = Math.min(100, x - 8), ry = Math.max(tight(t), Math.min(rx * 0.86, (h - stem - c) * 0.72)), y = h - c
  const leg = (s: 1 | -1, name: string) => route(name, t, [[x, Math.min(stem, y - ry - 1)], ...oval(x + s * rx, y - ry, rx, ry, s > 0 ? 180 * DEG : 0, 90 * DEG, t), [s > 0 ? w : 0, y]])
  return [leg(-1, '삐침'), leg(1, '내림')]
}
const siot: Draw = (w, h, t) => legs(w, h, t)
/** 원본 좋의 ㅈ: 윗 가로획이 가운데 오른쪽에서 끊긴다 */
const jieut: Draw = (w, h, t) => {
  const e = Math.min(20, w * 0.06), x = w / 2, g = Math.min(28, w * 0.09)
  return [bar(e, x + t / 2, t / 2, t), bar(x + t / 2 + g, w - e, t / 2, t), ...legs(w, h, t, t / 2)]
}
const tick = (w: number, t: number): Stroke => { const q = Math.min(w * 0.4, 110); return bar((w - q) / 2, (w + q) / 2, t / 2, t, '꼭지') }
const inner = (h: number) => Math.max(12, Math.min(22, h * 0.09))
const chieut: Draw = (w, h, t, side) => { const y = t + inner(h); return [tick(w, t), ...move(jieut(w, h - y, t, side), 0, y)] }
/** 원본 좋의 ㅎ: 고리 윗부분이 가로획에 잘려 붙는다. 꼭지 없는 꼴 */
export const cutRing: Draw = (w, h, t) => {
  const c = t / 2, a = 40 * DEG, ry0 = (h - t) / (1 + Math.sin(a)), rx = Math.min(w / 2 - c, w * 0.378, ry0 * 1.55), ry = Math.max((h - t) / 2, (h - t + Math.min(ry0, rx * bend(rx, ry0)) * (1 - Math.sin(a))) / 2)
  return [bar(0, w, c, t, '보'), route('둥근줄기', t, loop(w / 2, h - c - ry, rx, ry, -a, 180 * DEG + a, t))]
}
const hieut: Draw = (w, h, t, side) => { const y = t + inner(h); return [tick(w, t), ...move(cutRing(w, h - y, t, side), 0, y)] }
const pieup: Draw = (w, h, t) => { const x = w * 0.27; return [bar(0, w, t / 2, t), post(x, t / 2, h - t / 2, t), post(w - x, t / 2, h - t / 2, t), bar(0, w, h - t / 2, t)] }
/** 원본 녕의 받침 ㅇ: ㄴ 그릇 밑에서 이어져 나와 홀자 기둥 왼쪽에서 열린 채 끝난다. 그리는 칸의 윗선 = 그릇 밑줄의 가운데. x = 끝나는 자리 */
export const openRing = (w: number, h: number, t: number, x: number): { stroke: Stroke; topAt: (x: number) => number } => {
  const c = t / 2, ry = (h - c) / 1.77, rx = w / 2 - c, cy = h - c - ry, up = (at: number) => Math.acos(Math.max(-1, Math.min(1, (at - w / 2) / rx)))
  return { stroke: route('둥근줄기', t, loop(w / 2, cy, rx, ry, 230 * DEG, -up(x), t)), topAt: (at) => cy - ry * Math.sin(up(at)) }
}

const twin = (a: Draw, b: Draw, gap: number): Draw => (w, h, t, side) => { const q = (w - gap) / 2; return [...a(q, h, t, side), ...move(b(q, h, t, side), q + gap, 0)] }
const form = (rows: number, gaps: number, share: number, shareFinal: number, need: number, draw: Draw, more: Partial<LoopForm> = {}): LoopForm => ({ rows, gaps, share, shareFinal, need, draw, ...more })
const one: Record<string, LoopForm> = {
  ㄱ: form(1, 1, 1.5, 1.2, 235, giyeok, { inset: 34, lands: 'stand', inside: (h, t) => [0.5, t + Math.max(18, h * 0.36)] }),
  ㄴ: form(1, 1, 1.15, 1.2, 240, nieun, { inset: 24, bowl: true, tuckFinal: 18 }),
  ㄷ: form(2, 1, 1.35, 1.2, 240, digeut, { inset: 24, bowl: true }),
  ㄹ: form(3, 2, 1.5, 1.45, 240, rieul, { inset: 24 }),
  ㅁ: form(2, 1, 1.3, 1.2, 240, mieum, { inset: 30 }),
  ㅂ: form(2, 2, 1.6, 1.5, 240, bieup, { inset: 40 }),
  ㅅ: form(1, 1, 1.35, 1.35, 245, siot),
  ㅇ: form(2, 1, 1.7, 1.35, 245, ring, { inset: 39, lands: 'lie' }),
  ㅈ: form(2, 1, 0.64, 1.2, 245, jieut),
  ㅊ: form(3, 2, 0.95, 1.2, 245, chieut),
  ㅋ: form(2, 1.6, 1.5, 1.2, 235, kieuk, { inset: 30, lands: 'stand', inside: (h, t) => [0.5, t * 1.5 + (h - t) * 0.5 + 16] }),
  ㅌ: form(3, 2, 1.4, 1.3, 240, tieut, { inset: 24 }),
  ㅍ: form(2, 1, 1.1, 1.05, 245, pieup),
  ㅎ: form(3, 1.7, 1.6, 1.5, 245, hieut, { lands: 'lie' }),
}
const both = (a: string, b: string, gap = 16): LoopForm => {
  const A = one[a], B = one[b], m = (k: 'rows' | 'gaps' | 'share' | 'shareFinal') => Math.max(A[k], B[k])
  return form(m('rows'), m('gaps'), m('share'), m('shareFinal'), 312, twin(A.draw, B.draw, gap), a === b && A.lands === 'stand' ? { lands: 'stand' } : {})
}
export const ANNYEONG_CHO: Record<string, LoopForm> = { ...one, ㄲ: both('ㄱ', 'ㄱ'), ㄸ: both('ㄷ', 'ㄷ'), ㅃ: both('ㅂ', 'ㅂ'), ㅆ: both('ㅅ', 'ㅅ', 6), ㅉ: both('ㅈ', 'ㅈ', 6) }
export const ANNYEONG_JONG: Record<string, LoopForm> = {
  ...one, ㄲ: ANNYEONG_CHO.ㄲ, ㅆ: ANNYEONG_CHO.ㅆ,
  ㄳ: both('ㄱ', 'ㅅ'), ㄵ: both('ㄴ', 'ㅈ'), ㄶ: both('ㄴ', 'ㅎ'), ㄺ: both('ㄹ', 'ㄱ'), ㄻ: both('ㄹ', 'ㅁ'), ㄼ: both('ㄹ', 'ㅂ'),
  ㄽ: both('ㄹ', 'ㅅ'), ㄾ: both('ㄹ', 'ㅌ'), ㄿ: both('ㄹ', 'ㅍ'), ㅀ: both('ㄹ', 'ㅎ'), ㅄ: both('ㅂ', 'ㅅ'),
}
/** 원본 좋: 보가 바로 위에 있으면 ㅎ 꼭지를 뺀다 */
export const HIEUT_BARE: LoopForm = form(2, 1, 1.55, 1.55, 245, cutRing)
