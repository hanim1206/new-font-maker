import { lay, pill, slant, stand } from './nib'
import { move } from './strokes'
import type { Stroke } from './types'

/**
 * 서울력 꼴(폰트마다 다른 것만). 단위 = 원본에서 잰 칸(글자 높이 420).
 * 원본에서 읽은 것은 「서울력봄산책」 여섯 자의 ㅅ ㅇ ㄹ ㅂ ㅊ · ㅓ ㅜ ㅕ ㅗ ㅏ ㅐ · 받침 ㄹ ㄱ ㅁ ㄴ뿐이고 나머지는 어림이다. 원본 윤곽은 여기 없다.
 */
export interface NibPen { t: number; v: number }
export interface NibForm {
  /** 가로획 줄 수 · 속 틈 수 */
  rows: number
  gaps: number
  /** 남는 높이를 나눠 받는 몫(첫닿자 · 받침) */
  share: number
  shareFinal: number
  /** 가장 좁은 너비 = posts × 세로획 + room */
  posts: number
  room: number
  /** 아래가 트임(ㅗ 짧은기둥이 떨어져 섬) · 위가 막힘(ㅜ 기둥이 붙음) · 곁줄기가 파고들 옆 빈 곳 */
  open?: boolean
  roof?: boolean
  nook?: boolean
  /** 꼭지: 원본 책처럼 글자 윗선 밖으로 나감 */
  tip?: boolean
  draw: (w: number, h: number, pen: NibPen, side: boolean) => Stroke[]
}

export const SEOUL_VALUES = {
  height: 420, stem: 118, stemPair: 113,
  /** 가로획은 넉넉해도 이보다 굵어지지 않는다: 남는 높이는 속공간으로 */
  bar: 38.5,
  gap: 25, gapMin: 15, sideGap: 20, pairGap: 17,
  widths: [487, 537, 587] as readonly number[],
  /** 곁줄기 길이 · 꼭지가 나가는 높이 · 낱말에서 글자 사이 */
  branch: 37,
  /** 받침 위 짧은기둥이 보이는 높이: 닿자 · 받침에 붙음(원본 울 봄) · 떨어져 섬 · 첫닿자 밑에 떨어져 섬(틈까지) */
  pillar: { joined: 25, loose: 58, below: 48 },
  /** ㄴ ㄷ의 트인 옆으로 곁줄기가 더 들어가는 길이 */
  reach: 32,
  tip: 27, between: 52,
}

type Draw = NibForm['draw']
/** 가로획 허리: 길수록 가운데가 가늘다(원본 200칸 5% · 380칸 27%) */
const sag = (len: number, t: number) => Math.min(0.32, 0.27 * (len / 380) ** 2) * t
/** 세로획 허리(원본 115칸 7% · 380칸 17%) */
const waist = (len: number, v: number) => (0.07 + 0.1 * Math.min(1, len / 420) ** 3) * v
/** 가로획: 위 모서리는 날카롭고 아래는 둥글다 */
export const bar = (x0: number, x1: number, y: number, t: number, name = '가로줄기', only: { l?: boolean; r?: boolean } = { l: true, r: true }) =>
  lay(name, x0, x1, y, t, { bl: only.l, br: only.r }, { a: sag(x1 - x0, t) / 2, b: sag(x1 - x0, t) / 2 })
/** 기둥: 왼쪽 모서리는 날카롭고 오른쪽은 둥글다 */
export const post = (x: number, v: number, y0: number, y1: number, name = '기둥') => { const d = waist(y1 - y0, v); return stand(name, x, v, y0, y1, { tr: true, br: true }, { a: d / 2, b: d / 2 }) }
/** 상자 모서리를 이루는 세로획 */
const wall = (x: number, v: number, y0: number, y1: number, round: Parameters<typeof stand>[5]) => { const d = waist(y1 - y0, v) * 0.7; return stand('세로줄기', x, v, y0, y1, round, { a: d / 2, b: d / 2 }) }

/** 비스듬한 ㄱ 다리가 아래에서 왼쪽으로 간 거리 */
export const slantRun = (w: number, h: number, v: number) => { const V = Math.min(v, w * 0.62); return h > 200 ? Math.min(w - V - 6, h * 0.36, w * 0.42) : 0 }
const giyeok = (w: number, h: number, { t, v }: NibPen, side: boolean): Stroke[] => {
  const V = Math.min(v, w * 0.62)
  if (side && h > 200) {   // 세로홀자 앞: 서 · 산의 삐침처럼 왼쪽 아래로 흐름(어림)
    const run = slantRun(w, h, v), x = (s: number) => w - V - run * s ** 1.9
    return [...bar(0, w - V + 10, 0, t, '가로줄기', { l: true }), ...slant('삐침', x, V, 0, h, 11)]
  }
  return [...bar(0, w - V + 10, 0, t, '가로줄기', { l: true }), ...wall(w - V, V, 0, h, { tr: true, br: true })]
}
const nieun = (w: number, h: number, { t, v }: NibPen): Stroke[] => [...wall(0, v, 0, h, { tr: true, bl: true }), ...bar(v - 10, w, h - t, t, '가로줄기', { r: true })]
const digeut = (w: number, h: number, { t, v }: NibPen): Stroke[] => [...bar(v - 10, w, 0, t, '가로줄기', { r: true }), ...wall(0, v, 0, h, { bl: true }), ...bar(v - 10, w, h - t, t, '가로줄기', { r: true })]
const tieut = (w: number, h: number, p: NibPen): Stroke[] => [...digeut(w, h, p), ...bar(p.v - 10, w, (h - p.t) / 2, p.t, '가로줄기', { r: true })]
const rieul = (w: number, h: number, { t, v }: NibPen): Stroke[] => {
  const m = (h - t) / 2, V = Math.min(v, w * 0.56)
  return [...bar(0, w - V + 10, 0, t, '가로줄기', { l: true }), ...wall(w - V, V, 0, m + t, { tr: true, br: true }), ...lay('가로줄기', V - 10, w - V + 10, m, t), ...wall(0, V, m, h, { tl: true, bl: true }), ...bar(V - 10, w, h - t, t, '가로줄기', { r: true })]
}
const mieum = (w: number, h: number, { t, v }: NibPen): Stroke[] => [...wall(0, v, 0, h, { bl: true }), ...bar(v - 10, w - v + 10, 0, t, '가로줄기', {}), ...wall(w - v, v, 0, h, { tr: true, br: true }), ...bar(v - 10, w - v + 10, h - t, t, '가로줄기', {})]
const bieup = (n: number) => (w: number, h: number, { t, v }: NibPen): Stroke[] => {
  const s = (h - 2 * t) / 2
  return [...Array.from({ length: n }, (_, i) => { const x = (i * (w - v)) / (n - 1); return wall(x, v, 0, h, i ? (i === n - 1 ? { tl: true, tr: true, br: true } : { tl: true, tr: true }) : { tr: true, bl: true }) }).flat(), ...bar(v - 10, w - v + 10, s, t, '걸침', {}), ...bar(v - 10, w - v + 10, h - t, t, '가로줄기', {})]
}
const pieup = (w: number, h: number, { t, v }: NibPen): Stroke[] => {
  const x = Math.max(0, Math.min(w * 0.11, (w - 2 * v - 46) / 2))
  return [...bar(0, w, 0, t), ...wall(x, v, t / 2, h - t / 2, {}), ...wall(w - x - v, v, t / 2, h - t / 2, {}), ...bar(0, w, h - t, t)]
}
/** ㅅ: 삐침 + 내림(중간에서 가로로 나와 내려감). 서 · 산 · 책에서 잰 자리 */
const legs = (w: number, h: number, { t, v }: NibPen, y: number): Stroke[] => {
  // 고정 날을 비스듬히 끌면 가로 너비 = 날 너비 + 날 높이 × 기울기(서 · 산에서 잰 것과 맞음)
  const V0 = Math.min(v - 8, w * 0.4), H = h - y, top = w / 2 - 0.5 * V0, V1 = Math.min(V0 + (t * top) / H, w * 0.56), b = Math.max(0, Math.min(0.08, 0.24 * (h / w - 0.68))) * w
  const L = (s: number) => top * (1 - s) + 4 * b * s * (1 - s), k = y ? 0.52 : h / w > 0.9 ? 0.44 : h / w > 0.6 ? 0.49 : 0.4, y2 = y + H * k
  const joint = L(k) + V1, r = Math.min(0.83 * w, joint + V0 * 0.8, w - 14), V2 = Math.min(V0 + (t * (w - r)) / (h - y2), w * 0.56), c = 0.18 * Math.min(w * 0.25, h - y2)
  return [...slant('삐침', L, V1, y, h, y ? 0 : 13), ...lay('내림', joint - 30, r - V2 * 0.3, y2, Math.min(t, (h - y2) * 0.5)), ...slant('내림', (s) => r + (w - r) * s - c * 4 * s * (1 - s) - V2, V2, y2, h, 0)]
}
const siot: Draw = (w, h, p) => legs(w, h, p, 0)
const jieut: Draw = (w, h, p) => [...bar(0, w, 0, p.t), ...legs(w, h, p, p.t * 0.5)]
/** 꼭지: 날을 세워 찍은 토막, 가운데보다 조금 왼쪽(책) */
const tick = (w: number, up: number): Stroke[] => stand('꼭지', w * 0.48 - 20, 41, -up, 12, { tr: true })
const ieung = (w: number, h: number, { t, v }: NibPen): Stroke[] => pill(w, h, t, Math.min(v, w / 2 - 22), Math.min(9, t * 0.24))
const hieut = (w: number, h: number, p: NibPen): Stroke[] => {
  const g = Math.max(12, Math.min(22, (h - 3 * p.t) * 0.3))
  return [...bar(0, w, 0, p.t, '보'), ...move(ieung(w, h - p.t - g, p), 0, p.t + g)]
}
const kieuk = (w: number, h: number, p: NibPen, side: boolean): Stroke[] => [...giyeok(w, h, p, side), ...bar(0, w - Math.min(p.v, w * 0.62) * (side && h > 200 ? 0.9 : 0.5), (h - p.t) * 0.46, p.t, '가로줄기', { l: true })]
/** 두 닿자를 나란히. 세로획은 두 닿자가 들어갈 만큼만 */
const twin = (a: NibForm, b: NibForm, gap: number): Draw => (w, h, p, side) => {
  const v = Math.min(p.v, (w - gap - a.room - b.room) / (a.posts + b.posts)), wa = ((w - gap) * (a.posts * v + a.room)) / ((a.posts + b.posts) * v + a.room + b.room), q = { t: p.t, v }
  return [...a.draw(wa, h, q, side), ...move(b.draw(w - gap - wa, h, q, side), wa + gap, 0)]
}
const form = (rows: number, gaps: number, share: number, shareFinal: number, posts: number, room: number, draw: Draw, more: Partial<NibForm> = {}): NibForm => ({ rows, gaps, share, shareFinal, posts, room, draw, ...more })

const one: Record<string, NibForm> = {
  ㄱ: form(1, 1.6, 2, 0.95, 1, 70, giyeok, { open: true, roof: true }),
  ㄴ: form(1, 1.6, 2, 0.85, 1, 70, nieun),
  ㄷ: form(2, 1, 2, 0.7, 1, 70, digeut, { roof: true }),
  ㄹ: form(3, 2, 2.1, 0.4, 1, 95, rieul, { roof: true }),
  ㅁ: form(2, 1, 1.9, 0.9, 2, 50, mieum, { roof: true }),
  ㅂ: form(2, 2, 1.7, 0.9, 2, 50, bieup(2)),
  ㅅ: form(1, 3, 2.1, 0.8, 1.2, 80, siot, { open: true, nook: true }),
  ㅇ: form(2, 1, 1.9, 0.9, 2, 50, ieung, { roof: true }),
  ㅈ: form(2, 2.4, 2.1, 0.8, 1.2, 80, jieut, { open: true, nook: true, roof: true }),
  ㅋ: form(2, 2, 2, 0.8, 1, 75, kieuk, { open: true, roof: true }),
  ㅌ: form(3, 2, 2.1, 0.5, 1, 70, tieut, { roof: true }),
  ㅍ: form(2, 1, 1.9, 0.9, 2, 80, pieup, { roof: true, nook: true }),
}
one.ㅊ = { ...one.ㅈ, tip: true }
one.ㅎ = form(3, 1.7, 1.9, 0.8, 2, 46, hieut, { roof: true, tip: true })
const withTick = (f: NibForm): NibForm => ({ ...f, draw: (w, h, p, side) => [...f.draw(w, h, p, side), ...tick(w, SEOUL_VALUES.tip)] })
const both = (a: string, b: string, gap = 16): NibForm => {
  const A = one[a], B = one[b]
  return form(Math.max(A.rows, B.rows), Math.max(A.gaps, B.gaps), Math.max(A.share, B.share), Math.max(A.shareFinal, B.shareFinal), A.posts + B.posts, A.room + B.room + gap, twin(A, B, gap), { roof: A.roof && B.roof, tip: B.tip })
}
export const SEOUL_CHO: Record<string, NibForm> = {
  ...one, ㅊ: withTick(one.ㅊ), ㅎ: withTick(one.ㅎ), ㄲ: { ...both('ㄱ', 'ㄱ'), open: false }, ㄸ: both('ㄷ', 'ㄷ'), ㅆ: { ...both('ㅅ', 'ㅅ', 6), nook: true }, ㅉ: { ...both('ㅈ', 'ㅈ', 6), nook: true },
  ㅃ: form(2, 2, 1.7, 0.9, 3, 90, bieup(3)),
}
/** 받침의 꼭지는 위 자소와 겹치지 않게 안쪽에 둔다 */
const inner = (f: NibForm, at: (w: number) => [number, number] = (w) => [0, w]): NibForm => ({
  ...f, rows: f.rows + 0.45, roof: false,
  draw: (w, h, p, side) => { const up = Math.min(0.45 * p.t, 17), [x, ww] = at(w); return [...move(f.draw(w, h - up, p, side), 0, up), ...move(tick(ww, up), x, up)] },
})
export const SEOUL_JONG: Record<string, NibForm> = {
  ...one, ㅊ: inner(one.ㅊ), ㅎ: inner(one.ㅎ), ㄲ: SEOUL_CHO.ㄲ, ㅆ: SEOUL_CHO.ㅆ,
  ㄳ: both('ㄱ', 'ㅅ'), ㄵ: both('ㄴ', 'ㅈ'), ㄶ: inner(both('ㄴ', 'ㅎ'), (w) => [w * 0.4, w * 0.6]), ㄺ: both('ㄹ', 'ㄱ'), ㄻ: both('ㄹ', 'ㅁ'), ㄼ: both('ㄹ', 'ㅂ'),
  ㄽ: both('ㄹ', 'ㅅ'), ㄾ: both('ㄹ', 'ㅌ'), ㄿ: both('ㄹ', 'ㅍ'), ㅀ: inner(both('ㄹ', 'ㅎ'), (w) => [w * 0.4, w * 0.6]), ㅄ: both('ㅂ', 'ㅅ'),
}
