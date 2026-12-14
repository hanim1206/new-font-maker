/**
 * 획 앉히기 독립 대조(typetalog #68 · PR 71 보완 ②).
 * 엔진의 `inkExtent`로 다시 재지 않고, 크로미움 캔버스가 실제로 그린 픽셀의 잉크 끝을 받은 잉크 상자와 견준다.
 * 쓰는 법: npx vite-node scripts/form-engine/verify_seat_render.ts <나올 json>
 * 크로미움: /opt/pw-browsers/chromium (없으면 PW_CHROMIUM).
 */
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import baseJamos from '../../src/data/baseJamos.json'
import type { BoxConfig, DecomposedSyllable, JamoData, LayoutType, StrokeDataV2, StrokeLinecap, StrokeLinejoin } from '../../src/types'
import { compose, seatInk } from '../../src-next/formEngine'

const SCALE = 2000 // 1 em = 2000 px
const PAD = 200
const CHO = Object.keys(baseJamos.choseong), JUNG = Object.keys(baseJamos.jungseong), JONG = Object.keys(baseJamos.jongseong)
const J = baseJamos as unknown as Record<'choseong' | 'jungseong' | 'jongseong', Record<string, JamoData>>
function syllable(char: string): DecomposedSyllable {
  const order = char.codePointAt(0)! - 0xac00, f = Math.floor(order / 588), v = Math.floor(order / 28) % 21, t = order % 28
  const jung = J.jungseong[JUNG[v]]
  const kind = jung.horizontalStrokes && jung.verticalStrokes ? 'mixed' : [8, 12, 13, 17, 18].includes(v) ? 'horizontal' : 'vertical'
  return { char, choseong: J.choseong[CHO[f]], jungseong: jung, jongseong: t ? J.jongseong[JONG[t - 1]] : null, layoutType: `choseong-jungseong-${kind}${t ? '-jongseong' : ''}` as LayoutType }
}
const strokesOfPart = (s: DecomposedSyllable, part: string): StrokeDataV2[] => {
  const j = part === 'CH' ? s.choseong! : part === 'JO' ? s.jongseong! : s.jungseong!
  return (part === 'JU_H' ? j.horizontalStrokes : part === 'JU_V' ? j.verticalStrokes : j.strokes ?? [...(j.verticalStrokes ?? []), ...(j.horizontalStrokes ?? [])])!
}
const st = (points: [number, number][], thickness: number, more: Partial<StrokeDataV2> = {}) => ({ id: 's', points: points.map(([x, y]) => ({ x, y })), closed: false, thickness, ...more }) as StrokeDataV2

interface Case { name: string; kind: string; strokes: StrokeDataV2[]; frame?: StrokeDataV2[]; ink: BoxConfig; weight: number; cap: StrokeLinecap; seat: BoxConfig; fit: string }
const cases: Case[] = []
for (const char of [...'가각괜흰뺄쫓곡의으이']) for (const weight of [1, 1.6]) {
  const s = syllable(char)
  const out = compose({ syllable: s, weight })
  for (const [part, ink] of Object.entries(out.boxes!)) {
    const strokes = strokesOfPart(s, part), seat = seatInk(strokes, ink, weight, 'butt')!
    cases.push({ name: `${char} ${part} ×${weight}`, kind: '기본 자모', strokes, ink, weight, cap: 'butt', seat: out.seats![part as 'CH']!, fit: `${seat.fit.x}/${seat.fit.y}` })
  }
}
const INK = { x: 0.2, y: 0.15, width: 0.45, height: 0.55 }
const curve = { ...st([[0, 0], [1, 1]], 0.12), points: [{ x: 0, y: 0, handleOut: { x: 1, y: 0 } }, { x: 1, y: 1, handleIn: { x: 0, y: 1 } }] } as StrokeDataV2
const custom = [st([[0.2, 0.3], [0.7, 0.3]], 0.1), st([[0.45, 0.3], [0.45, 0.9]], 0.06), st([[0.25, 0.9], [0.6, 0.8]], 0.08)]
const synth: [string, string, StrokeDataV2[], StrokeLinecap, StrokeDataV2[]?][] = [
  ['곡선(베지어)', '곡선', [curve], 'butt'],
  ['기운 획 둘', '기운 획', [st([[0, 1], [1, 0]], 0.15), st([[0, 0], [1, 1]], 0.1)], 'butt'],
  ['둥근 끝', '끝 모양', custom, 'round'],
  ['네모 끝', '끝 모양', custom, 'square'],
  ['꺾인 획(뾰족 이음)', '이음', [st([[0, 0], [1, 0], [0.1, 1]], 0.1)], 'butt'],
  ['꺾인 획(직각 이음)', '이음', [st([[0, 0], [1, 0], [1, 1]], 0.1)], 'butt'],
  ['한 줄 가로', '한 줄', [st([[0, 0.5], [1, 0.5]], 0.1)], 'butt'],
  ['사용자 획(칸 덜 채움)', '사용자', custom, 'butt'],
  ['사용자 틀(획 하나 밖으로)', '사용자 틀', [custom[0], custom[1], st([[0.25, 1.3], [0.6, 1.2]], 0.08)], 'butt', custom],
]
for (const [name, kind, strokes, cap, frame] of synth) {
  const seat = seatInk(strokes, INK, 1, cap, frame ?? strokes)!
  cases.push({ name, kind, strokes, frame, ink: INK, weight: 1, cap, seat: seat.box, fit: `${seat.fit.x}/${seat.fit.y}` })
}

/** 캔버스에서 그린다: 틀이 있으면 틀(맞춘 대상)을, 없으면 획을. 이음은 뾰족 · 둥금 두 가지로. */
const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium' })
const page = await browser.newPage()
const results = []
for (const one of cases) for (const join of ['miter', 'round'] as StrokeLinejoin[]) {
  const drawn = one.frame ?? one.strokes
  const bbox = await page.evaluate(({ strokes, seat, weight, cap, join, SCALE, PAD }) => {
    const size = SCALE + PAD * 2
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size
    const ctx = canvas.getContext('2d')!
    const P = (q: { x: number; y: number }) => [PAD + (seat.x + seat.width * q.x) * SCALE, PAD + (seat.y + seat.height * q.y) * SCALE] as const
    for (const s of strokes) {
      ctx.beginPath(); ctx.lineWidth = s.thickness * weight * SCALE; ctx.lineCap = (s.linecap ?? cap) as CanvasLineCap; ctx.lineJoin = join as CanvasLineJoin; ctx.miterLimit = 4
      ctx.moveTo(...P(s.points[0]))
      for (let i = 1; i < s.points.length; i++) { const a = s.points[i - 1], b = s.points[i]; ctx.bezierCurveTo(...P(a.handleOut ?? a), ...P(b.handleIn ?? b), ...P(b)) }
      ctx.stroke()
    }
    const data = ctx.getImageData(0, 0, size, size).data
    let L = size, R = -1, U = size, D = -1
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[(y * size + x) * 4 + 3] > 127) { if (x < L) L = x; if (x > R) R = x; if (y < U) U = y; if (y > D) D = y }
    return { x: (L - PAD) / SCALE, y: (U - PAD) / SCALE, width: (R + 1 - L) / SCALE, height: (D + 1 - U) / SCALE }
  }, { strokes: drawn, seat: one.seat, weight: one.weight, cap: one.cap, join, SCALE, PAD })
  const edge = (b: BoxConfig) => [b.x, b.y, b.x + b.width, b.y + b.height]
  const want = edge(one.ink), got = edge(bbox)
  const diff = want.map((v, i) => +((got[i] - v) * 100).toFixed(3)) // em %
  results.push({ name: one.name, kind: one.kind, join, fit: one.fit, diffEmPct: diff, worstEmPct: Math.max(...diff.map(Math.abs)) })
}
await browser.close()
/** 맞춘 축(fit)만 견준다. 한 줄 덩이(flat)는 굵기 방향을 일부러 안 맞추니 뺀다. 1 px = 0.05 em %. */
const TOLERANCE_EM_PCT = 0.1
const fitWorst = (r: typeof results[number]) => {
  const [fx, fy] = r.fit.split('/'), d = r.diffEmPct, out: number[] = []
  if (fx === 'fit') out.push(Math.abs(d[0]), Math.abs(d[2]))
  if (fy === 'fit') out.push(Math.abs(d[1]), Math.abs(d[3]))
  return out.length ? Math.max(...out) : 0
}
const rows = [...new Set(results.map((r) => r.kind))].flatMap((kind) => (['miter', 'round'] as const).map((join) => {
  const rs = results.filter((r) => r.kind === kind && r.join === join), worst = rs.reduce((m, r) => (fitWorst(r) > fitWorst(m) ? r : m))
  return { kind, join, count: rs.length, worstEmPct: +fitWorst(worst).toFixed(3), at: worst.name, pass: fitWorst(worst) <= TOLERANCE_EM_PCT }
}))
writeFileSync(process.argv[2], JSON.stringify({ scale: SCALE, toleranceEmPct: TOLERANCE_EM_PCT, rows, results }, null, 1))
for (const r of rows) console.log(`${r.pass ? 'ok  ' : 'OVER'} ${r.kind} · ${r.join} · ${r.count}건 · 맞춘 축 최대 ${r.worstEmPct} em% (${r.at})`)
