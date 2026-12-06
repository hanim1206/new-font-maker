import type { BoxConfig, Part } from '../../src/types'
import data from './data/visCenter-sik8v4-400.json'
import { columnToEm, maskBox, maskCentroid, rasterize, rowToEm, union } from './inkRaster'
import type { Mask, Raster } from './inkRaster'
import { inkExtent, seatInk, strokesFor } from './seat'
import { glyphNumbers } from './startBoard'
import type { Boxes, Materials, StepFn } from './types'

/**
 * 식 D 자리 — 「보이는 가운데」를 시작 s ~ 홀자 벽(끝) 사이 몫 r 자리에 둔다(연구 식8, 엔4 다 단계).
 *   v = mix × 잉크 무게중심 + (1 − mix) × 잉크 상자 가운데,  v = s + r × (끝 − s).
 * 자소를 옮기기만 한다(크기는 안 바꾼다). 값은 자료 파일(`data/visCenter-sik8v4-400.json`)에 있고, 여기에는 재는 법만 있다.
 * 재는 법은 연구 도구(ends.py · ends2.py · ink_walls.py · vissize3_6g.py)를 엔진 획 잉크에 그대로 옮긴 것이다 — 획을 앉혀 칸으로 칠한 뒤 같은 문턱값으로 잰다.
 * 옮기면 끝(홀자 벽)이 따라 바뀌므로(첫닿자 ↔ 받침) 칸 하나 반 아래로 멈출 때까지 되풀이한다.
 * 차림표에서 꺼 둔다(돌고래 묶음 2: 연구 · 비교 검증용). 받침 좌우는 값이 없어 안 한다.
 */

/** 되풀이 횟수 위끝. 기술 상수. */
const ROUNDS = 12
/** 반. 상자 가운데 · 칸 반(멈춤 문턱)에 쓴다. */
const HALF = 0.5
/** 백분위의 100. */
const PERCENT = 100

type Layout = 'vertical' | 'horizontal' | 'mixed'
type EndKind = 'sideArm' | 'mixedStem' | 'beam' | 'finalTop' | 'upperBottom' | 'upperDepth'
type Axis = 'x' | 'y'
interface Group {
  id: string; research: string; final: number; layout: Layout; part: Part; axis: Axis; end: EndKind
  s: number; r: number; n: number; rmsPercent: number; status: 'result' | 'limitedPass'; note: string
}
interface VisCenterData {
  source: { file: string; table: string; version: string; sha256: string; roots: string }
  mix: number
  armShare: number
  ruler: { cellsPerEm: number; stemColumnFill: number; beamRowFill: number; mixedStemColumn: number; upperInkPercentile: number; upperInkMinColumns: number; mixedArmVowelOrders: number[] }
  groups: Group[]
  newlyMeasured: Record<string, number[]>
}
export const VIS_CENTER = data as unknown as VisCenterData
const RULER = VIS_CENTER.ruler
const NEWLY_MEASURED = Object.fromEntries(Object.entries(VIS_CENTER.newlyMeasured).map(([id, orders]) => [id, new Set(orders)]))

/** 한 묶음을 잰 줄(자취 `detail`에 남는다). em 상자 단위. */
export interface VisCenterRow {
  group: string
  research: string
  part: Part
  axis: Axis
  s: number
  r: number
  /** 홀자 벽(끝). */
  end: number
  /** 마지막에 잰 보이는 가운데. */
  v: number
  /** 식이 놓으려는 자리 s + r × (끝 − s). */
  target: number
  /** 이 단계가 그 자소를 그 축으로 옮긴 거리(합). */
  shift: number
  /** result = 실험 결과 값 · limitedPass = 새로 잰 글자가 든 r(④ 받침 · 아래 · 섞임, 다람쥐 검수 제한 통과: 섞는 몫 0.2에 매임). */
  status: Group['status']
  /** 이 글자가 새로 잰 글자(옛 판 빈칸 → 새 가르기로 처음 잼)인가. */
  newlyMeasuredGlyph: boolean
  /** 손으로 옮긴 칸이라 안 옮겼나. */
  kept: boolean
}

const LAYOUT_HEAD = 'choseong-jungseong-'
const FINAL_TAIL = '-jongseong'
function layoutOf(layoutType: string): { layout: Layout; final: boolean } | null {
  if (!layoutType.startsWith(LAYOUT_HEAD)) return null
  const rest = layoutType.slice(LAYOUT_HEAD.length)
  const final = rest.endsWith(FINAL_TAIL)
  const layout = (final ? rest.slice(0, rest.length - FINAL_TAIL.length) : rest) as Layout
  return ['vertical', 'horizontal', 'mixed'].includes(layout) ? { layout, final } : null
}

/** 판 위 잉크 셈. */
const count = (raster: Raster, mask: Mask, columns: [number, number], rows: [number, number]) => {
  let total = 0
  for (let row = rows[0]; row < rows[1]; row += 1) for (let column = columns[0]; column < columns[1]; column += 1) total += mask[row * raster.width + column]
  return total
}
const firstOf = (length: number, test: (index: number) => boolean) => { for (let index = 0; index < length; index += 1) if (test(index)) return index; return null }
/** 곁줄기 몫만큼 기둥 · 가로줄기 면(a)에서 곁줄기 끝(b) 쪽으로. */
const toward = (a: number, b: number) => a - VIS_CENTER.armShare * (a - b)
/** numpy percentile(선형 보간)과 같은 셈. */
function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * p / PERCENT, low = Math.floor(at), high = Math.ceil(at)
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low)
}

/** 잉크 끝(em, 칸에 안 묶인 값). */
interface Edge { left: number; right: number; top: number; bottom: number }
interface Inks { raster: Raster; first: Mask; vowel: Mask; final: Mask | null; edges: Partial<Record<Part, Edge>> }
/** 홀자 벽(끝). 연구 도구와 같은 문턱값. 못 재면 null. */
function endOf(kind: EndKind, ink: Inks, vowelOrder: number): number | null {
  const { raster, first, vowel, final } = ink
  const allRows: [number, number] = [0, raster.height]
  const box = maskBox(raster, first)
  if (!box) return null
  const column = (index: number, rows: [number, number]) => count(raster, vowel, [index, index + 1], rows)
  const row = (index: number, columns: [number, number]) => count(raster, vowel, columns, [index, index + 1])
  if (kind === 'sideArm' || (kind === 'mixedStem' && RULER.mixedArmVowelOrders.includes(vowelOrder))) {
    // ends.py(옆): 기둥 = 홀자 잉크가 첫닿자 높이의 반 넘게 찬 첫 열. ends2.py(섞임 일부): 홀자 높이 기준.
    const own = kind === 'sideArm' ? box : maskBox(raster, vowel)
    if (!own) return null
    const stem = firstOf(raster.width, (index) => column(index, allRows) >= RULER.stemColumnFill * (own.bottom - own.top))
    const tip = firstOf(raster.width, (index) => column(index, [box.top, box.bottom]) >= 1)
    return stem === null || tip === null ? null : columnToEm(raster, toward(stem, tip))
  }
  if (kind === 'mixedStem') {
    // ink_walls.py: 섞임 세로 덩이 = 열 잉크가 가장 많은 열의 몫 이상인 첫 열부터. 그 왼 면이 끝(곁줄기 몫 없음).
    const sums = Array.from({ length: raster.width }, (_, index) => column(index, allRows))
    const most = Math.max(...sums)
    const stem = most > 0 ? firstOf(raster.width, (index) => sums[index] >= RULER.mixedStemColumn * most) : null
    return stem === null ? null : columnToEm(raster, stem)
  }
  if (kind === 'beam') {
    // ends.py(아래 · 섞임): 보 = 첫닿자 너비 안에서 홀자 잉크가 너비의 몫 넘게 찬 첫 줄, 끝 = 처음 나오는 줄.
    const columns: [number, number] = [box.left, box.right]
    const beam = firstOf(raster.height, (index) => row(index, columns) >= RULER.beamRowFill * (box.right - box.left))
    const tip = firstOf(raster.height, (index) => row(index, columns) >= 1)
    return beam === null || tip === null ? null : rowToEm(raster, toward(beam, tip))
  }
  if (!final) return null
  const bottom = maskBox(raster, final)
  if (!bottom) return null
  // 벽 하나로 끝나는 것은 칸에 안 묶인 잉크 끝으로 잰다(칸 하나씩 튀며 첫닿자 ↔ 받침이 서로 밀고 당기지 않게).
  if (kind === 'finalTop') return ink.edges.JO?.top ?? null
  if (kind === 'upperBottom') {
    const walls = (Object.entries(ink.edges) as [Part, Edge][]).filter(([part]) => part !== 'JO').map(([, edge]) => edge.bottom)
    return walls.length ? Math.max(...walls) : null
  }
  const upper = union(first, vowel)
  // ends2.py: 받침 너비의 열마다 위 잉크(받침 아닌 잉크)의 가장 아래 줄 다음 줄. 위 잉크 없는 열은 가장 얕은 값.
  // 글꼴 그림은 가른 조각이 안 겹쳐 「전체 − 받침」이 곧 위 자소 잉크다. 엔진은 자소마다 따로 칠하므로 위 자소 잉크를 그대로 쓴다
  // (받침을 빼면 받침이 위 자소에 겹칠 때 받침 자리에 따라 끝이 바뀌어, 받침이 제 끝을 미는 셈이 된다).
  const above = upper
  const depths: (number | null)[] = []
  for (let index = bottom.left; index < bottom.right; index += 1) {
    let deepest: number | null = null
    for (let line = raster.height - 1; line >= 0; line -= 1) if (above[line * raster.width + index]) { deepest = line + 1; break }
    depths.push(deepest)
  }
  const found = depths.filter((depth): depth is number => depth !== null)
  if (found.length < RULER.upperInkMinColumns) return null
  const shallow = Math.min(...found)
  const filled = depths.map((depth) => depth ?? shallow)
  const share = percentile(filled, RULER.upperInkPercentile)
  return rowToEm(raster, share + VIS_CENTER.armShare * (Math.max(...filled) - share))
}
/** 보이는 가운데(축 하나). 무게중심은 칸으로, 상자는 칸에 안 묶인 잉크 끝으로 잰다. */
function visibleCenter(raster: Raster, mask: Mask, edge: Edge, axis: Axis): number | null {
  const middle = maskCentroid(raster, mask)
  if (!middle) return null
  const toEm = axis === 'x' ? columnToEm : rowToEm
  const [low, high] = axis === 'x' ? [edge.left, edge.right] : [edge.top, edge.bottom]
  return VIS_CENTER.mix * toEm(raster, middle[axis]) + (1 - VIS_CENTER.mix) * (low + high) * HALF
}

const NONE: Materials = { shape: [], nameTable: 0, constants: {} }
const VOWEL_PARTS: readonly Part[] = ['JU', 'JU_V', 'JU_H']

export const visCenter: StepFn = (state, context) => {
  const none = (note: string) => ({ state: { ...state, boxes: null }, materials: NONE, note })
  if (!state.boxes) return none('no boxes')
  const shape = layoutOf(state.syllable.layoutType)
  const numbers = glyphNumbers(state.syllable.char)
  if (!shape || numbers.order < 0 || state.syllable.char.length !== 1) return none('not a composed syllable')
  const groups = VIS_CENTER.groups.filter((group) => group.layout === shape.layout && group.final === (shape.final ? 1 : 0))
  // 획을 지금 칸에 앉힌 자리(옮기면 같은 만큼 따라 옮긴다 — 앉히기는 옮김에 따라 같이 옮겨진다).
  const parts = Object.keys(state.boxes) as Part[]
  const seated: Partial<Record<Part, { strokes: Parameters<typeof seatInk>[0]; seat: BoxConfig }>> = {}
  for (const part of parts) {
    const ink = state.boxes[part], source = strokesFor(part, state.syllable)
    const fit = ink && source ? seatInk(source.strokes, ink, context.weight, context.cap, source.frame) : null
    if (!fit || !source) return none(`${part}: no strokes`)
    seated[part] = { strokes: source.strokes, seat: fit.box }
  }
  if (!seated.CH || (shape.final && !seated.JO) || !VOWEL_PARTS.some((part) => seated[part])) return none('missing part')
  const boxes: Boxes = { ...state.boxes }
  const shift = new Map<string, number>()
  const cell = 1 / RULER.cellsPerEm
  let measured: { group: Group; v: number; end: number; target: number }[] = []
  let rounds = 0
  for (;;) {
    const order = parts.filter((part) => seated[part])
    const painted = rasterize(order.map((part) => ({ strokes: seated[part]!.strokes, box: seated[part]!.seat })), context.weight, context.cap, RULER.cellsPerEm)
    if (!painted) return none('no ink')
    const maskOf = (part: Part) => { const at = order.indexOf(part); return at < 0 ? null : painted.masks[at] }
    const vowelMasks = VOWEL_PARTS.map(maskOf).filter((mask): mask is Mask => !!mask)
    const edges: Partial<Record<Part, Edge>> = {}
    for (const part of order) {
      const extent = inkExtent(seated[part]!.strokes, seated[part]!.seat, context.weight, context.cap)
      if (extent) edges[part] = { left: extent.min.x, right: extent.max.x, top: extent.min.y, bottom: extent.max.y }
    }
    const ink = { raster: painted.raster, first: maskOf('CH')!, vowel: union(...vowelMasks), final: maskOf('JO'), edges }
    measured = []
    for (const group of groups) {
      const end = endOf(group.end, ink, numbers.vowel)
      const edge = edges[group.part]
      const v = edge ? visibleCenter(painted.raster, maskOf(group.part)!, edge, group.axis) : null
      if (end === null || v === null) continue
      measured.push({ group, v, end, target: group.s + group.r * (end - group.s) })
    }
    const moves = measured.filter(({ group }) => !context.keep.has(group.part)).map(({ group, v, target }) => ({ group, delta: target - v }))
    if (rounds >= ROUNDS || moves.every(({ delta }) => Math.abs(delta) < cell * HALF)) break
    rounds += 1
    for (const { group, delta } of moves) {
      const box = boxes[group.part]!, seat = seated[group.part]!
      boxes[group.part] = { ...box, [group.axis]: box[group.axis] + delta }
      seated[group.part] = { ...seat, seat: { ...seat.seat, [group.axis]: seat.seat[group.axis] + delta } }
      shift.set(group.id, (shift.get(group.id) ?? 0) + delta)
    }
  }
  const detail: VisCenterRow[] = measured.map(({ group, v, end, target }) => ({
    group: group.id, research: group.research, part: group.part, axis: group.axis, s: group.s, r: group.r, end, v, target,
    shift: shift.get(group.id) ?? 0, status: group.status, newlyMeasuredGlyph: !!NEWLY_MEASURED[group.id]?.has(numbers.order), kept: context.keep.has(group.part),
  }))
  const notes = [`rounds ${rounds}`]
  const missed = groups.filter((group) => !measured.some((row) => row.group === group))
  if (missed.length) notes.push(`not measured: ${missed.map((group) => group.id).join(', ')}`)
  for (const row of detail) {
    if (row.status === 'limitedPass') notes.push(`${row.group}: r passed review with a limit (tied to the 0.2 arm share)`)
    if (row.newlyMeasuredGlyph) notes.push(`${row.group}: newly measured glyph`)
  }
  if (rounds >= ROUNDS) notes.push('stopped at round limit')
  const constants: Record<string, number> = { mix: VIS_CENTER.mix, armShare: VIS_CENTER.armShare }
  for (const { group } of measured) { constants[`${group.id}.s`] = group.s; constants[`${group.id}.r`] = group.r }
  const usesNames = measured.some(({ group }) => group.end === 'mixedStem')
  return {
    state: { ...state, boxes },
    materials: { shape: ['inkCentroid', 'inkBox', 'vowelWall'], nameTable: usesNames ? RULER.mixedArmVowelOrders.length : 0, constants },
    note: notes.join('; '),
    detail,
  }
}
