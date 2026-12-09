import type { BoxConfig, Part } from '../../src/types'
import data from './data/gapMin-c040.json'
import { maskBox, rasterize, union } from './inkRaster'
import type { Mask, Raster } from './inkRaster'
import { seatInk, strokesFor } from './seat'
import type { Materials, StepFn } from './types'

/**
 * 틈 최소값 — 첫닿자 ↔ 홀자 큰 줄기(기둥 · 보) 사이 가장 좁은 잉크 틈을 잰다(정본 C040 5 · C049, W07 첫 조각).
 * 지금은 재기만 한다: 칸을 옮기지 않고, 틈이 정본 최소값보다 좁은 글자를 자취(detail · note)에 적는다.
 * 재는 법은 연구 도구(stem_gap.py · eval_c040.py closed)를 엔진 획 잉크에 옮긴 것이다 — 획을 앉혀 1 em = 260칸으로 칠한 뒤 같은 문턱값으로 잰다.
 * 꼭지 · 곁줄기는 큰 줄기가 아니라서 재지 않는다(C049). 접촉(흰 칸 0: 겹침 · 변 · 모서리)도 최소값 검사에서 빼지 않고 갈래만 적는다(돌고래 R46).
 * 가장 가까운 자리가 첫닿자 아래 끝 쪽인지(endZoneFrom)도 적는다. 끝 갈래 예외(C049 이름 목록)는 엔진 밖 검수 도구가 이 자취로 가른다.
 * 최소값은 정본에 있는 굵기(400 · 900)만 있다. 그 밖 굵기는 재기만 하고 문턱이 없다.
 */

type MinimumTable = Record<string, Record<Kind, number>>
/** 최소값 판 하나: 굵기별 덮어쓰기 + 맞닿음(흰 칸 0)도 최소값 밑으로 셀지(이슈 #90). */
interface MinimumSet { minimumPx: Partial<MinimumTable>; contactCounts: boolean }
interface GapMinData {
  cellsPerEm: number
  minimumPx: MinimumTable
  /** 맞닿음도 최소값 밑으로 세나(기본 true = 돌고래 R46 지금 판). */
  contactCounts: boolean
  /** 켤 최소값 판 이름(null = minimumPx · contactCounts 그대로). */
  minimumSet: string | null
  minimumSets: Record<string, MinimumSet>
  ruler: { stemColumnFill: number; beamRowFill: number; closedDepth: number; closedShare: number; halfShare: number; bigStrokeShare: number; endZoneFrom: number }
}
const RAW = data as unknown as GapMinData
const setOf = (set: string): MinimumSet => {
  const found = RAW.minimumSets?.[set]
  if (!found) throw new Error(`gapMin: unknown minimum set ${set}`)
  return found
}
/** 판 이름으로 최소값 표를 낸다: 자료 minimumPx 위에 그 판 굵기만 덮어쓴다. null이면 minimumPx 그대로. 없는 판이면 던진다. */
export function minimumTable(set: string | null): MinimumTable {
  const base: MinimumTable = Object.fromEntries(Object.entries(RAW.minimumPx).map(([w, row]) => [w, { ...row }]))
  if (set === null) return base
  for (const [w, row] of Object.entries(setOf(set).minimumPx)) base[w] = { ...base[w], ...row } as Record<Kind, number>
  return base
}
/** 판 이름으로 맞닿음을 셀지 낸다. null이면 자료 contactCounts. */
export function contactCountsOf(set: string | null): boolean {
  return set === null ? RAW.contactCounts : setOf(set).contactCounts
}
export const GAP_MIN: GapMinData = { ...RAW, minimumPx: minimumTable(RAW.minimumSet ?? null), contactCounts: contactCountsOf(RAW.minimumSet ?? null) }
/** 시험 · 견적 스크립트용: 최소값 판을 바꿔 끼운다(엔진 자료 파일은 안 바꿈). null = 자료에 적힌 판으로 되돌림. */
export function useMinimumSet(set: string | null): void {
  const name = set ?? RAW.minimumSet ?? null
  GAP_MIN.minimumPx = minimumTable(name)
  GAP_MIN.contactCounts = contactCountsOf(name)
}
const RULER = GAP_MIN.ruler

/** 첫닿자가 큰 줄기 쪽으로 얼마나 막혔나(연구 closed()와 같은 셈). */
export type Kind = 'closed' | 'half' | 'open'
export type Layout = 'vertical' | 'horizontal' | 'mixed'
/** 홀자 획 하나의 큰 줄기 후보 셈: 방향 · 이어진 길이(칸) · 같은 방향 가장 긴 획에 대한 몫 · 후보인지(몫 ≥ bigStrokeShare). */
export interface StrokeShare { vertical: boolean; length: number; share: number; big: boolean }
/** 흰 칸 없는 접촉 갈래(칸 가운데끼리 거리의 제곱 0 · 1 · 2). */
export type Contact = 'overlap' | 'edge' | 'corner'
const CORNER_SQUARED = 2

export interface GapMinRow {
  /** 가장 좁은 틈(연구 캔버스 칸 = 1/260 em). 맞닿으면 0. */
  gapPx: number
  /** em 단위 틈. */
  gapEm: number
  kind: Kind
  /** 이 굵기 · 갈래의 정본 최소값(칸). 정본에 없으면 null. */
  minimumPx: number | null
  /** 최소값보다 좁다(접촉 포함, 돌고래 R46). */
  below: boolean
  /** 첫닿자와 큰 줄기가 겹침(틈 0). */
  touching: boolean
  /** 흰 칸 없는 접촉 갈래: 겹침(0) · 변(1) · 모서리(√2). 떨어져 있으면 null. */
  contact: Contact | null
  /** 가장 가까운 첫닿자 칸이 첫닿자 잉크 상자 위에서 잰 높이 몫(0 = 맨 위, 1 = 맨 아래). 재지 못하면 null. */
  nearDepth: number | null
  /** nearDepth ≥ endZoneFrom: 가장 가까운 자리가 첫닿자 아래 끝 쪽(거북이 자 「아래 30%」). */
  nearLowEnd: boolean
  /** 큰 줄기를 못 찾음(재지 못함). */
  noStem: boolean
}

const LAYOUT_HEAD = 'choseong-jungseong-'
const FINAL_TAIL = '-jongseong'
function layoutOf(layoutType: string): Layout | null {
  if (!layoutType.startsWith(LAYOUT_HEAD)) return null
  const rest = layoutType.slice(LAYOUT_HEAD.length)
  const layout = rest.endsWith(FINAL_TAIL) ? rest.slice(0, rest.length - FINAL_TAIL.length) : rest
  return layout === 'vertical' || layout === 'horizontal' || layout === 'mixed' ? layout : null
}

const VOWEL_PARTS: readonly Part[] = ['JU', 'JU_V', 'JU_H']
const NONE: Materials = { shape: [], nameTable: 0, constants: {} }

/** 큰 줄기: 옆 · 섞임은 세로로 첫닿자 키의 반 넘게 이어진 홀자 열, 아래 · 섞임은 가로로 첫닿자 폭의 몫 넘게 이어진 줄. */
function stemsOf(raster: Raster, big: { down: Mask; across: Mask }, first: Mask, layout: Layout): Mask | null {
  const box = maskBox(raster, first)
  if (!box) return null
  const height = box.bottom - box.top, width = box.right - box.left
  const stem = new Uint8Array(big.down.length)
  if (layout !== 'horizontal') {
    const vowel = big.down
    for (let column = 0; column < raster.width; column += 1) {
      let fill = 0
      for (let row = 0; row < raster.height; row += 1) fill += vowel[row * raster.width + column]
      if (fill >= RULER.stemColumnFill * height) for (let row = 0; row < raster.height; row += 1) if (vowel[row * raster.width + column]) stem[row * raster.width + column] = 1
    }
  }
  if (layout !== 'vertical') {
    const vowel = big.across
    for (let row = 0; row < raster.height; row += 1) {
      let fill = 0
      for (let column = 0; column < raster.width; column += 1) fill += vowel[row * raster.width + column]
      if (fill >= RULER.beamRowFill * width) for (let column = 0; column < raster.width; column += 1) if (vowel[row * raster.width + column]) stem[row * raster.width + column] = 1
    }
  }
  return stem.some((value) => value === 1) ? stem : null
}

/** 획 한 칸 꼴의 가장 긴 세로 줄(열 채움) · 가로 줄(줄 채움). */
function runsOf(raster: Raster, mask: Mask): { down: number; across: number } {
  let down = 0, across = 0
  for (let column = 0; column < raster.width; column += 1) {
    let fill = 0
    for (let row = 0; row < raster.height; row += 1) fill += mask[row * raster.width + column]
    down = Math.max(down, fill)
  }
  for (let row = 0; row < raster.height; row += 1) {
    let fill = 0
    for (let column = 0; column < raster.width; column += 1) fill += mask[row * raster.width + column]
    across = Math.max(across, fill)
  }
  return { down, across }
}

/**
 * 큰 줄기 후보 획만 남긴 홀자 칸: 획마다 방향(세로 · 가로)을 가르고, 같은 방향에서 가장 긴 획의 bigStrokeShare 몫 이상인 획만 남긴다.
 * 짧은 같은 방향 획(꼭지 · 곁줄기)은 빠진다 — C049 「닿아도 됨」. 다른 방향 획이 열 · 줄 채움에 끼지 않게 방향별로 따로 준다.
 */
function bigStrokes(raster: Raster, strokeMasks: readonly Mask[]): { down: Mask; across: Mask; shares: StrokeShare[] } {
  const runs = strokeMasks.map((mask) => runsOf(raster, mask))
  const longest = { down: 0, across: 0 }
  for (const run of runs) {
    if (run.down >= run.across) longest.down = Math.max(longest.down, run.down)
    else longest.across = Math.max(longest.across, run.across)
  }
  const down: Mask = new Uint8Array(raster.width * raster.height), across: Mask = new Uint8Array(raster.width * raster.height)
  const shares: StrokeShare[] = runs.map((run, at) => {
    const vertical = run.down >= run.across
    const length = vertical ? run.down : run.across
    const share = length / (vertical ? longest.down : longest.across)
    const big = share >= RULER.bigStrokeShare
    if (big) {
      const target = vertical ? down : across
      strokeMasks[at].forEach((value, cell) => { if (value) target[cell] = 1 })
    }
    return { vertical, length, share, big }
  })
  return { down, across, shares }
}

/** 첫닿자 끝(옆이면 오른쪽, 아니면 아래)이 큰 줄기 쪽으로 막힌 몫. */
function kindOf(raster: Raster, first: Mask, layout: Layout): Kind {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let row = 0; row < raster.height; row += 1) for (let column = 0; column < raster.width; column += 1) {
    if (!first[row * raster.width + column]) continue
    x0 = Math.min(x0, column); x1 = Math.max(x1, column); y0 = Math.min(y0, row); y1 = Math.max(y1, row)
  }
  const depths: number[] = []
  if (layout === 'vertical') {
    for (let row = y0; row <= y1; row += 1) {
      let edge = -1
      for (let column = x0; column <= x1; column += 1) if (first[row * raster.width + column]) edge = column
      depths.push(edge < 0 ? 1 : (x1 - edge) / (x1 - x0 + 1))
    }
  } else {
    for (let column = x0; column <= x1; column += 1) {
      let edge = -1
      for (let row = y0; row <= y1; row += 1) if (first[row * raster.width + column]) edge = row
      depths.push(edge < 0 ? 1 : (y1 - edge) / (y1 - y0 + 1))
    }
  }
  const share = depths.filter((depth) => depth < RULER.closedDepth).length / depths.length
  return share >= RULER.closedShare ? 'closed' : share >= RULER.halfShare ? 'half' : 'open'
}

/** 한 줄의 제곱 거리 변환(Felzenszwalb · Huttenlocher). */
function squaredLine(input: Float64Array, length: number): Float64Array {
  const out = new Float64Array(length), hull = new Int32Array(length), cuts = new Float64Array(length + 1)
  let k = 0
  hull[0] = 0; cuts[0] = -Infinity; cuts[1] = Infinity
  for (let q = 1; q < length; q += 1) {
    let s = 0
    for (;;) {
      const p = hull[k]
      s = ((input[q] + q * q) - (input[p] + p * p)) / (q + q - p - p)
      if (s <= cuts[k] && k > 0) { k -= 1; continue }
      break
    }
    if (s <= cuts[k]) { hull[k] = q; cuts[k + 1] = Infinity; continue }
    k += 1; hull[k] = q; cuts[k] = s; cuts[k + 1] = Infinity
  }
  k = 0
  for (let q = 0; q < length; q += 1) {
    while (cuts[k + 1] < q) k += 1
    const p = hull[k]
    out[q] = (q - p) * (q - p) + input[p]
  }
  return out
}

/** 첫닿자 잉크 칸에서 큰 줄기 잉크 칸까지 가장 가까운 거리(칸 가운데끼리). */
export function nearest(raster: Raster, from: Mask, to: Mask): number {
  return nearestPoint(raster, from, to).distance
}

/** 가장 가까운 거리와 그 첫닿자 칸(줄 · 열 번호, 같은 거리면 위 · 왼쪽 먼저). 거리 제곱도 돌려준다(접촉 갈래용). */
export function nearestPoint(raster: Raster, from: Mask, to: Mask): { distance: number; squared: number; row: number; column: number } {
  const { width, height } = raster
  const big = (width + height) * (width + height)
  const grid = new Float64Array(width * height)
  for (let at = 0; at < grid.length; at += 1) grid[at] = to[at] ? 0 : big
  const column = new Float64Array(height)
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) column[y] = grid[y * width + x]
    const done = squaredLine(column, height)
    for (let y = 0; y < height; y += 1) grid[y * width + x] = done[y]
  }
  const line = new Float64Array(width)
  let best = Infinity, bestRow = -1, bestColumn = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) line[x] = grid[y * width + x]
    const done = squaredLine(line, width)
    for (let x = 0; x < width; x += 1) if (from[y * width + x] && done[x] < best) { best = done[x]; bestRow = y; bestColumn = x }
  }
  return { distance: Math.sqrt(best), squared: best, row: bestRow, column: bestColumn }
}

function contactOf(squared: number): Contact | null {
  if (squared === 0) return 'overlap'
  if (squared === 1) return 'edge'
  if (squared === CORNER_SQUARED) return 'corner'
  return null
}

/** 틈 재기 한 번(그림 · 검수 도구도 같은 셈을 보게 칠한 칸과 큰 줄기를 같이 돌려준다). 못 재면 이유 글. */
export function measureGap(state: Parameters<StepFn>[0], context: Parameters<StepFn>[1]): { row: GapMinRow; raster: Raster; first: Mask; stem: Mask | null; vowel: Mask; strokes: { mask: Mask; share: StrokeShare }[]; point: { row: number; column: number } | null; stemPoint: { row: number; column: number } | null; layout: Layout } | string {
  if (!state.boxes) return 'no boxes'
  const layout = layoutOf(state.syllable.layoutType)
  if (!layout) return 'not a composed syllable'
  const seated: { part: Part; strokes: Parameters<typeof seatInk>[0]; box: BoxConfig }[] = []
  for (const part of ['CH', ...VOWEL_PARTS] as Part[]) {
    const ink = state.boxes[part], source = strokesFor(part, state.syllable)
    if (!ink || !source) continue
    const fit = seatInk(source.strokes, ink, context.weight, context.cap, source.frame)
    if (!fit) return `${part}: no strokes`
    seated.push({ part, strokes: source.strokes, box: fit.box })
  }
  if (!seated.some(({ part }) => part === 'CH') || !seated.some(({ part }) => part !== 'CH')) return 'missing part'
  // 첫닿자는 한 꼴, 홀자는 획마다 따로 칠한다(같은 앉힌 상자라 칸은 한꺼번에 칠한 것과 같음).
  type Item = { part: Part; strokes: (typeof seated)[number]['strokes']; box: BoxConfig }
  const items: Item[] = seated.flatMap(({ part, strokes, box }): Item[] => (part === 'CH' ? [{ part, strokes, box }] : strokes.map((stroke) => ({ part, strokes: [stroke], box }))))
  const painted = rasterize(items.map(({ strokes, box }) => ({ strokes, box })), context.weight, context.cap, GAP_MIN.cellsPerEm)
  if (!painted) return 'no ink'
  const first = union(...painted.masks.filter((_, at) => items[at].part === 'CH'))
  const vowelMasks = painted.masks.filter((_, at) => items[at].part !== 'CH')
  const big = bigStrokes(painted.raster, vowelMasks)
  const stem = stemsOf(painted.raster, big, first, layout)
  const kind = kindOf(painted.raster, first, layout)
  const minimumPx = context.weightClass !== undefined ? GAP_MIN.minimumPx[String(context.weightClass)]?.[kind] ?? null : null
  const point = stem ? nearestPoint(painted.raster, first, stem) : null
  const gapPx = point ? point.distance : 0
  const firstBox = maskBox(painted.raster, first)
  const nearDepth = point && firstBox ? (point.row - firstBox.top) / (firstBox.bottom - firstBox.top) : null
  const contact = point ? contactOf(point.squared) : null
  const row: GapMinRow = {
    gapPx, gapEm: gapPx / GAP_MIN.cellsPerEm, kind, minimumPx,
    below: !!stem && minimumPx !== null && gapPx < minimumPx && (GAP_MIN.contactCounts || !contact),
    touching: contact === 'overlap', contact, nearDepth, nearLowEnd: nearDepth !== null && nearDepth >= RULER.endZoneFrom, noStem: !stem,
  }
  const stemPoint = stem ? nearestPoint(painted.raster, stem, first) : null
  return {
    row, raster: painted.raster, first, stem, vowel: union(...vowelMasks), strokes: vowelMasks.map((mask, at) => ({ mask, share: big.shares[at] })),
    point: point ? { row: point.row, column: point.column } : null, stemPoint: stemPoint ? { row: stemPoint.row, column: stemPoint.column } : null, layout,
  }
}

export const gapMin: StepFn = (state, context) => {
  const measured = measureGap(state, context)
  if (typeof measured === 'string') return { state: { ...state, boxes: null }, materials: NONE, note: measured }
  const { row } = measured
  const { gapPx, kind, minimumPx, contact } = row
  const notes = ['measure only (boxes unchanged)']
  if (row.noStem) notes.push('no stem found')
  if (contact) notes.push(`contact: ${contact}${row.nearLowEnd ? ' (low end)' : ''}`)
  if (minimumPx === null) notes.push('no canon minimum for this weight')
  if (row.below) notes.push(`below minimum: ${gapPx.toFixed(2)} < ${minimumPx} px`)
  return {
    state,
    materials: { shape: ['inkDistance', 'stemRun', 'firstOpening'], nameTable: 0, constants: minimumPx === null ? {} : { [`minimumPx.${kind}`]: minimumPx } },
    note: notes.join('; '),
    detail: [row],
  }
}
