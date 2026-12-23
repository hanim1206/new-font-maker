import { band, fillet, flatArches, halfTurn, hbar, move, path, vbar, type Rail } from './strokes'
import type { FontForms, JamoForm, Pen, Stroke } from './types'

/**
 * 아르코 꼴(폰트마다 다른 것만). 근거 = typetalog board/lab/ref-dict-analyzer/정한것.md 72~90, 파이썬 식 heldout/more39.py draw9.
 * 원본에서 읽은 꼴은 일곱 자(아르코썸페스타)뿐이고 나머지 꼴은 어림이다. 원본 윤곽은 여기 없다.
 */
const PI = Math.PI
const STEM = 80
/** ㄱ ㅋ ㄴ 바깥 · 안쪽 굴림(정한 것 81) */
const OUT = 78, IN = 8

/** ㄱ: 가로 → 오른쪽 위 굴림 → 세로. 첫 줄기 = 글씨 길, 둘째 = 기둥, 나머지 = 바깥 굴림 덧살 */
function giyeok(w: number, h: number, { t, v }: Pen, out = OUT): Stroke[] {
  const b = Math.min(out * t / v, h), i = Math.max(0, Math.min(IN, h - t)), x = w - v - i, y = t + i
  return [
    path('가로줄기', t, [[0, t / 2], [[x, y], i + t / 2, -PI / 2, 0], [w - v + t / 2, h]]),
    vbar(w - v / 2, Math.min(b, h - 0.5), h, v), ...fillet([w, 0], -1, 1, out, b, t, v, i),
  ]
}
const nieun = (w: number, h: number, p: Pen, out = OUT) => halfTurn(giyeok(w, h, p, out), w, h)
/** ㅋ: ㄱ + 가운데 가로줄기(y = 윗선), 기둥은 leg만큼 더 내려옴 */
const kieuk = (w: number, h: number, p: Pen, leg = 0, y = h - p.t) => [...giyeok(w, h + leg, p), hbar(0, w - p.v / 2, y + p.t / 2, p.t)]

/** 왼쪽이 둥근 고리 하나(ㄷ, ㅌ의 한 칸): 바깥 a × b, 안쪽 i */
const cee = (w: number, h: number, t: number, v: number, a: number, b: number, i: number): Stroke[] => [
  path('가로줄기', t, [[w, t / 2], [[v + i, t + i], i + t / 2, -PI / 2, -PI], [[v + i, h - t - i], i + t / 2, PI, PI / 2], [w, h - t / 2]]),
  ...(h - 2 * b > 0.1 ? [vbar(v / 2, b, h - b, v)] : []), ...fillet([0, 0], 1, 1, a, b, t, v, i), ...fillet([0, h], 1, -1, a, b, t, v, i),
]
const digeut = (w: number, h: number, { t, v }: Pen, out = OUT, inner = IN) =>
  cee(w, h, t, v, out, Math.min(h / 2, OUT * Math.max(t / STEM, 0.75)), Math.max(0, Math.min(inner, (h - 2 * t) / 2)))

/** 가늘어진 ㄹ ㅌ 바깥 굴림의 가로 길이(정한 것 82) */
const lobe = (w: number, t: number) => Math.min(w / 2, 87 - 70 * (1 - t / STEM))
function rieul(w: number, h: number, { t, v }: Pen): Stroke[] {
  if (t >= STEM - 0.01) {   // 굵기가 그대로면 원본 르 꼴: 굴림 47, 높으면 곧은 세로 토막으로 이음
    const y = [t / 2, h / 2, h - t / 2], r = Math.min((h - t) / 4, 47 * t / STEM, (w - t) / 2), xr = w - t / 2, xl = t / 2
    return [path('가로줄기', t, [[0, y[0]], [[xr - r, y[0] + r], r, -PI / 2, 0], [[xr - r, y[1] - r], r, 0, PI / 2], [[xl + r, y[1] + r], r, -PI / 2, -PI], [[xl + r, y[2] - r], r, PI, PI / 2], [w, y[2]]])]
  }
  const a = lobe(w, t), m1 = h / 2 - t / 2, m2 = h / 2 + t / 2, i = (m1 - t) / 2, x = w - v - i, y = (t + m1) / 2
  const right = [...fillet([w, 0], -1, 1, a, m2 / 2, t, v, i), ...fillet([w, m2], -1, -1, a, m2 / 2, t, v, i)]
  // 너비가 좁아 두 굽이가 엇갈리면 가운데 가로줄기를 따로 적는다(한 줄기로 이으면 되돌아가며 접힘)
  const body = x < w - x
    ? [path('가로줄기', t, [[0, t / 2], [[x, y], i + t / 2, -PI / 2, PI / 2]]), hbar(x, w - x, h / 2, t), path('가로줄기', t, [[[w - x, h - y], i + t / 2, -PI / 2, -3 * PI / 2], [w, h - t / 2]])]
    : [path('가로줄기', t, [[0, t / 2], [[x, y], i + t / 2, -PI / 2, PI / 2], [[w - x, h - y], i + t / 2, -PI / 2, -3 * PI / 2], [w, h - t / 2]])]
  return [
    ...body, ...right, ...halfTurn(right, w, h),
  ]
}
function tieut(w: number, h: number, { t, v }: Pen): Stroke[] {
  const p = (h - t) / 2, i = (p - t) / 2
  return [0, 1].flatMap((k) => move(t >= STEM - 0.01
    ? [path('가로줄기', t, [[w, t / 2], [[t / 2 + p / 2, t / 2 + p / 2], p / 2, -PI / 2, -3 * PI / 2], [w, p + t / 2]])]
    : cee(w, p + t, t, v, lobe(w, t), (p + t) / 2, i), 0, k * p))
}

const mieum = (w: number, h: number, { t, v }: Pen) => [vbar(v / 2, 0, h, v), hbar(0, w, t / 2, t), vbar(w - v / 2, 0, h, v), hbar(0, w, h - t / 2, t)]
/** ㅂ ㅃ의 아래 막힌 속 높이 */
const slit = (h: number, { t, counter }: Pen) => counter === null ? (h < 3.2 * t ? 9 : (h - 2 * t) * 0.42) : Math.max(counter, h >= 3.2 * t + counter ? (h - 2 * t) * 0.42 : 0)
const bieup = (w: number, h: number, p: Pen, posts = 2) => {
  const m = h - 2 * p.t - slit(h, p)
  return [...Array.from({ length: posts }, (_, i) => vbar(p.v / 2 + i * (w - p.v) / (posts - 1), 0, h, p.v)), hbar(0, w, m + p.t / 2, p.t), hbar(0, w, h - p.t / 2, p.t)]
}
const pieup = (w: number, h: number, { t, v }: Pen) => {
  const ins = Math.max(0, Math.min(40, (w - 2 * v - 14) / 2))
  return [hbar(0, w, t / 2, t), vbar(ins + v / 2, 0, h, v), vbar(w - ins - v / 2, 0, h, v), hbar(0, w, h - t / 2, t)]
}

/** ㅅ ㅆ: 둥근 아치 legs − 1개. 가로로 넓고 낮으면 납작한 아치 */
function arches(w: number, h: number, { t, v }: Pen, legs = 2, flat = true): Stroke[] {
  const p = (w - v) / (legs - 1), W = p + v, k = t / v, over = flat && legs === 2 && (W / 2) * k > h
  const ry = (W / 2) * k, cy = ry, ri = (W / 2 - v) * k
  if (over) return flatArches('삐침', w / 2, h, [w / 2, h], [w / 2 - v, h - t])
  // 눌린 아치: 겹겹의 납작한 아치 + 곧은 다리
  if (k < 0.95 && h > cy + 0.5) return [
    ...Array.from({ length: legs - 1 }, (_, i) => move(flatArches('삐침', W / 2, cy, [W / 2, ry], [W / 2 - v, ri]), i * p, 0)).flat(),
    ...Array.from({ length: legs }, (_, i) => vbar(i * p + v / 2, cy - 0.5, h, v, '덧살')),
  ]
  return Array.from({ length: legs - 1 }, (_, i) => {
    const cx = i * p + W / 2
    return band('삐침', [
      ...(h > cy + 0.5 ? [{ a: [i * p, h], b: [i * p + v, h] } as Rail] : []),
      { a: { c: [cx, cy], r: [W / 2, ry] }, b: { c: [cx, cy], r: [W / 2 - v, ri] }, from: -PI, to: 0 },
      ...(h > cy + 0.5 ? [{ a: [i * p + W, h], b: [i * p + W - v, h] } as Rail] : []),
    ])
  })
}
const jieut = (w: number, h: number, p: Pen, legs = 2) => [hbar(0, w, p.t / 2, p.t), ...move(arches(w, h - 0.6 * p.t, p, legs, legs === 2), 0, 0.6 * p.t)]

/** ㅇ: 높으면 위아래가 둥근 알약, 납작하면 양끝이 반원인 알약(정한 것 85) */
function ieung(w: number, h: number, { t, v: full }: Pen): Stroke[] {
  const v = h >= w ? full : Math.min(full, w / 2 - Math.max(0.5, h / 2 - t))   // 납작하고 좁으면 속이 둥글게 남도록 양옆을 똑같이 줄임
  if (h >= w) {
    const k = t / v, R = Math.min(w, h / k) / 2, ry = R * k, tall = h / k >= w, o = tall ? 0 : w / 2 - R
    return [band('동그라미', [
      { a: { c: [w / 2 + o, ry], r: [R, ry] }, b: { c: [w / 2 + o, ry], r: [R - v, (R - v) * k] }, from: -PI / 2, to: 0 },
      { a: { c: [w / 2 + o, h - ry], r: [R, ry] }, b: { c: [w / 2 + o, h - ry], r: [R - v, (R - v) * k] }, from: 0, to: PI / 2 },
      { a: { c: [w / 2 - o, h - ry], r: [R, ry] }, b: { c: [w / 2 - o, h - ry], r: [R - v, (R - v) * k] }, from: PI / 2, to: PI },
      { a: { c: [w / 2 - o, ry], r: [R, ry] }, b: { c: [w / 2 - o, ry], r: [R - v, (R - v) * k] }, from: PI, to: 1.5 * PI },
    ], true)]
  }
  // 속을 따라 굵기 t로 한 바퀴 + 양옆을 세로획까지 채우는 덧살
  const R = h / 2, r = Math.max(0.5, R - t), x0 = v + r, x1 = w - v - r
  const side = (x: number, s: 1 | -1) => [...fillet([x, 0], s, 1, R, R, t, v, r), ...fillet([x, h], s, -1, R, R, t, v, r), ...(R < v ? [hbar(Math.min(x + s * R, x + s * v), Math.max(x + s * R, x + s * v), R, h, '덧살')] : [])]
  return [path('동그라미', t, [[[x1, R], r + t / 2, -PI / 2, PI / 2], [[x0, R], r + t / 2, PI / 2, 1.5 * PI]], true), ...side(0, 1), ...side(w, -1)]
}
/** 꼭지(가로획 절반 높이) + 아래 꼴 */
const cap = (w: number, p: Pen, below: Stroke[]) => [vbar(w / 2, 0, 0.5 * p.t + 1, p.v, '꼭지'), ...move(below, 0, 0.5 * p.t)]
const chieut = (w: number, h: number, p: Pen) => cap(w, p, jieut(w, h - 0.5 * p.t, p))
const hieut = (w: number, h: number, p: Pen) => {
  const g = p.t > 79 ? 14 : 9
  return cap(w, p, [hbar(0, w, p.t / 2, p.t, '보'), ...move(ieung(w, h - 1.5 * p.t - g, p), 0, p.t + g)])
}
/** 같은 닿자 둘을 나란히(ㄲ ㄸ) */
const pair = (one: (w: number, h: number, p: Pen) => Stroke[]) => (w: number, h: number, p: Pen) => {
  const e = (w - 14) / 2, g = one(e, h, p)
  return [...g, ...move(g, e + 14, 0)]
}
const ssangGiyeok = pair((w, h, p) => giyeok(w, h, p, Math.min(OUT, w * 0.6)))

const f = (rows: number, gaps: number, draw: JamoForm['draw'], more: Partial<JamoForm> = {}): JamoForm => ({ rows, gaps, draw, ...more })
const cho: Record<string, JamoForm> = {
  ㄱ: f(2, 1, (w, h, p) => giyeok(w, h, p), { open: true }),
  ㄲ: f(2, 0, ssangGiyeok, { open: true }),
  ㄴ: f(2, 1, (w, h, p) => nieun(w, h, p)),
  ㄷ: f(2, 1, (w, h, p) => digeut(w, h, p)),
  ㄸ: f(2, 1, pair((w, h, p) => digeut(w, h, p, Math.min(78, w * 0.6), 0))),
  ㄹ: f(3, 2, (w, h, p) => rieul(w, h, p)),
  ㅁ: f(2, 1, mieum, { closed: 0 }),
  ㅂ: f(2.5, 2, (w, h, p) => bieup(w, h, p), { closed: 1 }),
  ㅃ: f(2.5, 2, (w, h, p) => bieup(w, h, p, 3), { closed: 1 }),
  ㅅ: f(2, 1, (w, h, p) => arches(w, h, p), { open: true }),
  ㅆ: f(2, 1, (w, h, p) => arches(w, h, p, 3)),
  ㅇ: f(2, 1, (w, h, p) => ieung(w, h, p), { closed: 0 }),
  ㅈ: f(2.5, 0, (w, h, p) => jieut(w, h, p), { open: true }),
  ㅉ: f(2.5, 0, (w, h, p) => jieut(w, h, p, 3), { open: true }),
  ㅊ: f(3, 0, chieut, { open: true }),
  ㅋ: f(2, 1, (w, h, p) => kieuk(w, h, p, 0, h >= 3 * p.t + 28 ? (h - p.t) / 2 : h - p.t), { open: true }),
  ㅌ: f(3, 2, tieut),
  ㅍ: f(2, 1, pieup, { closed: 0, sideNook: true }),
  ㅎ: f(3.5, 3, hieut, { closed: 1 }),
}

/** 겹받침: 두 닿자를 나란히. 두 닿자의 가장 좁은 너비 몫으로 나눔 */
const NARROW: Record<string, [number, (w: number, h: number, p: Pen) => Stroke[]]> = {
  ㄱ: [130, (w, h, p) => giyeok(w, h, p, 60)], ㄴ: [130, (w, h, p) => nieun(w, h, p, 60)], ㄹ: [140, (w, h, p) => rieul(w, h, p)], ㅌ: [134, tieut],
  ㅁ: [174, mieum], ㅂ: [174, (w, h, p) => bieup(w, h, p)], ㅅ: [174, (w, h, p) => arches(w, h, p)], ㅍ: [234, pieup], ㅈ: [174, (w, h, p) => jieut(w, h, p)], ㅎ: [174, hieut],
}
const CLOSED_NARROW = 200
const PAIRS: [string, string, string, number, number, number?][] = [
  ['ㄳ', 'ㄱ', 'ㅅ', 2, 1], ['ㄵ', 'ㄴ', 'ㅈ', 2.5, 0], ['ㄶ', 'ㄴ', 'ㅎ', 3.5, 2, 1], ['ㄺ', 'ㄹ', 'ㄱ', 3, 2],
  ['ㄻ', 'ㄹ', 'ㅁ', 3, 2], ['ㄼ', 'ㄹ', 'ㅂ', 3, 2], ['ㄽ', 'ㄹ', 'ㅅ', 3, 2], ['ㄾ', 'ㄹ', 'ㅌ', 3, 2],
  ['ㄿ', 'ㄹ', 'ㅍ', 3, 2], ['ㅀ', 'ㄹ', 'ㅎ', 3.5, 2, 1], ['ㅄ', 'ㅂ', 'ㅅ', 2.5, 1, 0],
]
const jong: Record<string, JamoForm> = {
  ㄱ: f(1.5, 0, (w, h, p) => giyeok(w, h, p)), ㄴ: f(1.5, 0, (w, h, p) => nieun(w, h, p)), ㄷ: f(2, 1, cho.ㄷ.draw), ㄹ: f(3, 2, cho.ㄹ.draw),
  ㅁ: f(2, 1, mieum, { closed: 0 }), ㅂ: f(2.5, 1, cho.ㅂ.draw, { closed: 0 }), ㅅ: f(2, 1, cho.ㅅ.draw), ㅇ: f(2, 1, cho.ㅇ.draw, { closed: 0 }),
  ㅈ: f(2.5, 0, cho.ㅈ.draw), ㅊ: f(3, 0, chieut), ㅋ: f(2.5, 1, (w, h, p) => kieuk(w, h - 0.5 * p.t, p, 0.5 * p.t)), ㅌ: f(3, 2, tieut), ㅍ: f(2.5, 1, pieup),
  ㅎ: f(3.5, 2, hieut, { closed: 1 }), ㄲ: f(1.5, 0, ssangGiyeok), ㅆ: f(2, 1, (w, h, p) => arches(w, h, p, 3)),
}
const jongNeeds: Record<string, number> = {}, jongNeedsClosed: Record<string, number> = {}
for (const [k, a, b, rows, gaps, closed] of PAIRS) {
  const widthOf = (c: string, on: boolean) => on && 'ㅁㅂㅎ'.includes(c) ? CLOSED_NARROW : NARROW[c][0]
  jong[k] = f(rows, gaps, (w, h, p) => {
    const on = p.counter !== null, r = w - 10, ma = widthOf(a, on), mb = widthOf(b, on), wa = r * ma / (ma + mb)
    return [...NARROW[a][1](wa, h, p), ...move(NARROW[b][1](r - wa, h, p), wa + 10, 0)]
  }, { closed, counterRule: k === 'ㄻ' || k === 'ㄼ' })
  jongNeeds[k] = widthOf(a, false) + widthOf(b, false) + 10
  jongNeedsClosed[k] = k === 'ㄶ' ? 350 : widthOf(a, true) + widthOf(b, true) + 10   // ㄶ은 식 값 340이지만 ㅎ 아래가 둥글어 한 종류 넓게(않 많 390)
}

export const ARKO: FontForms = {
  name: '아르코 꼴',
  values: {
    height: 362, stem: STEM, stemNarrow: 68, gap: 14, gapTight: 10, gapInner: 9, gapOpen: 8, pillarShow: 14, counter: 33,
    widths: [285, 315, 355, 390, 421], narrowOver: 446, wideWidth: 284, choWidth: 193, choWidthFinalExtra: 30, branch: 28,
  },
  cho, jong,
  choWidths: { ㅆ: 267, ㅍ: 234, ㄲ: 267, ㄸ: 267, ㅃ: 267, ㅉ: 267 },
  jongNeeds, jongNeedsClosed,
  joinedPosts: (x, h, v, gap) => move(arches(2 * v + gap, h, { t: v, v, counter: null }, 2, false), x, 0).map((s) => ({ ...s, name: '기둥' })),
}
