// 형태 조작 실험 틀 · 격리 스크립트(첫 돌림). 제품 코드 · 차림표는 안 고친다 — 엔진을 불러 재기만 한다.
// 설계: typetalog board/beaver/2026-12-06-1620_비버_형태조작-실험틀-설계.md (돌고래 묶음 9 판정 반영본).
// 쓰는 법(이 저장소 뿌리에서): npx vite-node scripts/form-engine/manip/run_manip.ts <나올 폴더> [210자 목록 json]
//   끔 = 기본 차림표(RECIPE, 식 D 꺼짐) / 켬 = 실험에서만 visCenter 켬(RECIPE는 그대로 둠)
//   조작(탐색 후보): none · move(첫닿자 x +3 em%) · gap(첫닿자와 홀자 사이 이음을 2 em% 넓힘, C059 — 첫닿자의 맞닿은 면을 옮김)
//   δ ⓐ 엔진 Δ = 칸(seats) 기준, ⓑ 화면 자리 = 제품 그리기 뒤 자소 잉크 기준. 틀 넘음 = 가로 밀기 전 · 뒤.
//   통과선 없음 — 수만 낸다. 900 칸은 400 재료(시작판 · 식 D 400 값)를 굵기 배율로 쓴 것.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname ?? '.', '../../..')
const OUT = process.argv[2] ?? '/tmp/form-manip'
const HELD_FILE = process.argv[3]
mkdirSync(OUT, { recursive: true })
const memory = new Map<string, string>()
;(globalThis as any).localStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) }

const [hangul, jamo, style, ink, fe, gsu, fin, fit, srg] = await Promise.all([
  import(`${ROOT}/src/utils/hangulUtils`), import(`${ROOT}/src/stores/jamoStore`), import(`${ROOT}/src/stores/globalStyleStore`),
  import(`${ROOT}/src/services/glyphInkResolver`), import(`${ROOT}/src-next/formEngine`), import(`${ROOT}/src/utils/globalStyleUtils`),
  import(`${ROOT}/src/services/finalGlyphInk`), import(`${ROOT}/src/services/notoFitReport`), import(`${ROOT}/src/services/strokeRenderGeometry`),
])

const HELD: string[] = HELD_FILE ? Object.values(JSON.parse(readFileSync(HELD_FILE, 'utf8')) as Record<string, [string, number][]>).flatMap((r) => r.map(([c]) => c)) : []
const SETS: Record<string, string[]> = {
  '식D 12자': [...'가각뺄쓰곡쫓흙과괜뭘줙흰'],
  '받침 짝': [...'가각고곡과곽무묵니닌의읜'],
  ...(HELD.length ? { '210 넘침(따로)': [...new Set(HELD)] } : {}),
}
const WEIGHTS = [400, 900]
type Box = { x: number; y: number; width: number; height: number }
const ON = { ...fe.RECIPE, steps: fe.RECIPE.steps.map((s: any) => (s.id === 'visCenter' ? { ...s, enabled: true } : s)) }
const RECIPES: Record<string, any> = { off: fe.RECIPE, on: ON }
const INK_OPTIONS = { unitsPerEm: 1000, maxCurveErrorFontUnits: 0.5 }
const PRE = { min: -1, max: 2 }, POST = { min: 0, max: 1 }
const jamos = jamo.useJamoStore.getState()
const r3 = (n: number) => +n.toFixed(3)

// 첫닿자와 맞닿은 홀자 자소와 이음 방향(오른쪽 · 아래)
const seamOf = (boxes: Record<string, Box>) => {
  const ch = boxes.CH
  const cands = ['JU', 'JU_V', 'JU_H'].filter((k) => boxes[k])
  const right = cands.filter((k) => boxes[k].x >= ch.x + ch.width * 0.6).sort((a, b) => boxes[a].x - boxes[b].x)[0]
  if (right) return { side: 'right' as const, part: right }
  const below = cands.filter((k) => boxes[k].y >= ch.y + ch.height * 0.6).sort((a, b) => boxes[a].y - boxes[b].y)[0]
  return below ? { side: 'bottom' as const, part: below } : null
}
const opFaces = (op: string, side: 'right' | 'bottom' | undefined): Record<string, number> => {
  if (op === 'move') return { left: 0.03, right: 0.03 }
  if (op === 'gap') return side === 'bottom' ? { bottom: -0.02 } : { right: -0.02 }
  return {}
}
const opBox = (b: Box, f: Record<string, number>): Box => { const l = b.x + (f.left ?? 0), r = b.x + b.width + (f.right ?? 0), t = b.y + (f.top ?? 0), bt = b.y + b.height + (f.bottom ?? 0); return { x: l, y: t, width: r - l, height: bt - t } }

// 자소별 제품 잉크 상자(다각형) — bounds = 가로 밀기 한계
const inkBoxes = (syl: any, seats: any, weight: number, bounds: { min: number; max: number }) => {
  const gs = { ...style.useGlobalStyleStore.getState().getEffectiveStyle(syl.layoutType), weight }
  const m = gsu.weightToMultiplier(weight)
  const res = ink.resolveGlyphInkPrimitives({ syllable: syl, placement: { kind: 'boxes', boxes: seats }, weightMultiplier: m, globalLinecap: gs.linecap, globalLinejoin: gs.linejoin, horizontalInkBounds: bounds,
    counterKeep: style.isCounterKeepOn(gs) ? { stemScale: srg.stemScaleOf(gs.strokeStyle) } : undefined })
  const byPart: Record<string, any[]> = {}
  for (const p of res.primitives) (byPart[p.source.part as string] ??= []).push(p)
  const out: Record<string, Box> = {}
  for (const [k, prims] of Object.entries(byPart)) {
    const made = fin.materializeFinalGlyphInk(prims, gs.strokeStyle, INK_OPTIONS)
    if (!made.ok) continue
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const pg of fit.unionOf(made.ink.regions)) for (const ring of pg) for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
    out[k] = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  }
  return out
}
const overOf = (boxes: Record<string, Box>) => {
  const o: Record<string, number[]> = {}
  for (const [k, b] of Object.entries(boxes)) { const v = [-b.x, b.x + b.width - 1, -b.y, b.y + b.height - 1].map((n) => r3(Math.max(0, n) * 100)); if (v.some((n) => n > 0.001)) o[k] = v }
  return o
}
const cx = (b: Box) => b.x + b.width / 2, cy = (b: Box) => b.y + b.height / 2
const t0 = Date.now()
const rows: any[] = []
for (const [set, chars] of Object.entries(SETS)) for (const char of chars) for (const weight of WEIGHTS) {
  const syl = hangul.decomposeSyllable(char, jamos.choseong, jamos.jungseong, jamos.jongseong)
  const m = gsu.weightToMultiplier(weight)
  const base = fe.compose({ syllable: syl, weight: m })
  const seam = seamOf(base.boxes as any)
  const ref: Record<string, any> = {}
  for (const op of ['none', 'move', 'gap']) {
    if (op === 'gap' && !seam) continue
    const row: any = { set, char, layout: syl.layoutType, weight, op, seam, cols: {} }
    for (const [rk, recipe] of Object.entries(RECIPES)) {
      // 조작은 사용자가 보던 그 칸(같은 차림표의 조작 없음 결과)에서 시작한다 — 켬이면 식 D가 옮긴 뒤 칸
      const from = op === 'none' ? null : ref[rk].boxes as Record<string, Box>
      const out = op === 'none' ? fe.compose({ syllable: syl, weight: m }, recipe)
        : fe.compose({ syllable: syl, weight: m, boxes: { ...from, CH: opBox(from!.CH, opFaces(op, seam?.side)) }, keep: new Set(['CH']), off: new Set(['startBoard']) }, recipe)
      const seats = out.seats as Record<string, Box>
      const pre = inkBoxes(syl, seats, weight, PRE), post = inkBoxes(syl, seats, weight, POST)
      const cell: any = { overPre: overOf(pre), overPost: overOf(post) }
      if (op === 'none') ref[rk] = { seats, post, boxes: out.boxes }
      else {
        const r0 = ref[rk], n = seam?.part
        if (op === 'move') {
          const dSeat = (seats.CH.x - r0.seats.CH.x) - (n ? seats[n].x - r0.seats[n].x : 0)
          const dInk = (cx(post.CH) - cx(r0.post.CH)) - (n ? cx(post[n]) - cx(r0.post[n]) : 0)
          cell.deltaEngine = r3(dSeat / 0.03 * 100); cell.deltaScreen = r3(dInk / 0.03 * 100)
        } else if (n && seam) {
          const gapS = (s: Record<string, Box>) => seam.side === 'right' ? s[n].x - (s.CH.x + s.CH.width) : s[n].y - (s.CH.y + s.CH.height)
          cell.deltaEngine = r3((gapS(seats) - gapS(r0.seats)) / 0.02 * 100); cell.deltaScreen = r3((gapS(post) - gapS(r0.post)) / 0.02 * 100)
        }
        // 다른 자소 따라옴: 첫닿자 아닌 자소 잉크 가운데 이동(em%)
        const follow: Record<string, number[]> = {}
        for (const k of Object.keys(post)) if (k !== 'CH' && r0.post[k]) { const d = [r3((cx(post[k]) - cx(r0.post[k])) * 100), r3((cy(post[k]) - cy(r0.post[k])) * 100)]; if (Math.abs(d[0]) > 0.05 || Math.abs(d[1]) > 0.05) follow[k] = d }
        cell.follow = follow
      }
      cell.trace = out.trace.filter((t: any) => t.moved?.length).map((t: any) => ({ id: t.id, moved: t.moved }))
      row.cols[rk] = cell
    }
    rows.push(row)
  }
}
const meta = { made: new Date().toISOString(), seconds: (Date.now() - t0) / 1000, weights: WEIGHTS, sets: Object.fromEntries(Object.entries(SETS).map(([k, v]) => [k, v.length])),
  note: '줄 = 글자 × 굵기 × 조작. 조작 시작 칸 = 같은 차림표의 조작 없음 결과 칸(켬이면 식 D 뒤), 첫닿자 keep · 시작판 끔. cols.off(끔) · on(켬, 실험에서만 식 D). deltaEngine = ⓐ 칸 기준 δ 남은 %, deltaScreen = ⓑ 제품 그리기 뒤 잉크 기준 δ 남은 %(move: 첫닿자 − 이웃 가운데 이동 ÷ 3, gap: 이음 틈 변화 ÷ 2). overPre/overPost = 자소별 [왼, 오, 위, 아래] em 밖 em%(밀기 전 · 뒤). follow = 첫닿자 아닌 자소 잉크 가운데 이동 [x, y] em%(0.05 넘는 것만). 900 = 400 재료. 통과선 없음.' }
writeFileSync(`${OUT}/manip-rows-v1.json`, JSON.stringify({ meta, rows }))
console.log(`rows ${rows.length} · ${meta.seconds}s`)
