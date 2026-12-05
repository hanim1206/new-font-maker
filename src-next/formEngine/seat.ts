import type { BoxConfig, DecomposedSyllable, JamoData, Part, StrokeDataV2, StrokeLinecap } from '../../src/types'
import type { Boxes, StepFn } from './types'

/**
 * 획 앉히기 — 「잉크 끝 맞춤」(typetalog 이슈 #68, 되돌릴 수 있는 기본값).
 * 잉크 상자(검은 부분의 끝)를 받아, 가운데선 + 굵기로 된 획의 잉크 끝이 그 상자에 닿도록 획을 담을 칸을 돌려준다.
 * 잉크 상자가 어디서 왔는지는 모른다 — 400 평균 칸이든 뒤 단계가 바꾼 상자든 같은 계산이다.
 * 획은 고치지 않는다(칸만 바꾼다). 그래서 사용자가 그린 모양은 칸 안에서 그대로다.
 * 어림: 이음(꺾인 곳의 뾰족한 끝)은 세지 않는다. 끝 모양은 잘림 · 둥금 · 네모를 센다.
 * 앱 그리기가 따로 하는 첫닿자 ㄱ 무리 내림 굽음 줄이기(`giyeokBendEase`)는 옛 보정 쪽이라 가져오지 않는다.
 */

/** 굽은 획을 곧은 조각으로 나누는 수. */
const SAMPLES = 16
/** 반(굵기의 반이 가운데선 양쪽으로 나간다). */
const HALF = 0.5
/** 맞추기를 되풀이하는 횟수 위끝과 「맞았다」고 보는 차. 단위는 글자 칸(1 = em). */
const ROUNDS = 60
const CLOSE = 0.000001
/** 칸이 뒤집히지 않게 두는 가장 작은 폭. */
const MIN_SPAN = 0.0001

type Point = { x: number; y: number }
type Axis = 'x' | 'y'
const AXES: readonly Axis[] = ['x', 'y']
const SIZE = { x: 'width', y: 'height' } as const
interface Extent { min: Point; max: Point }

const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
/** 획 가운데선을 곧은 조각의 점으로(칸 안 0~1 좌표). */
function centerline(stroke: StrokeDataV2): Point[] {
  const points = stroke.points
  const out: Point[] = []
  const last = stroke.closed ? points.length : points.length - 1
  for (let at = 0; at < last; at += 1) {
    const from = points[at], to = points[(at + 1) % points.length]
    const pull = from.handleOut ?? from, push = to.handleIn ?? to
    for (let step = at === 0 ? 0 : 1; step <= SAMPLES; step += 1) {
      const t = step / SAMPLES
      const a = mix(from, pull, t), b = mix(pull, push, t), c = mix(push, to, t)
      out.push(mix(mix(a, b, t), mix(b, c, t), t))
    }
  }
  return out
}

function grow(extent: Extent | null, x: number, y: number): Extent {
  if (!extent) return { min: { x, y }, max: { x, y } }
  return { min: { x: Math.min(extent.min.x, x), y: Math.min(extent.min.y, y) }, max: { x: Math.max(extent.max.x, x), y: Math.max(extent.max.y, y) } }
}

/** 획들을 칸에 놓았을 때 잉크의 끝. 굵기는 획 굵기 × `weight`. 획이 없으면 null. */
export function inkExtent(strokes: readonly StrokeDataV2[], box: BoxConfig, weight: number, cap: StrokeLinecap): Extent | null {
  let extent: Extent | null = null
  for (const stroke of strokes) {
    const reach = stroke.thickness * weight * HALF
    const line = centerline(stroke).map((point) => ({ x: box.x + box.width * point.x, y: box.y + box.height * point.y }))
    const end = stroke.closed ? 'butt' : stroke.linecap ?? cap
    for (let at = 0; at + 1 < line.length; at += 1) {
      const from = line[at], to = line[at + 1]
      const length = Math.hypot(to.x - from.x, to.y - from.y)
      if (length === 0) continue
      const along = { x: (to.x - from.x) / length * reach, y: (to.y - from.y) / length * reach }
      for (const point of [from, to]) for (const side of [1, -1]) extent = grow(extent, point.x - along.y * side, point.y + along.x * side)
      for (const [point, out, isEnd] of [[from, -1, at === 0], [to, 1, at + 1 === line.length - 1]] as const) {
        if (!isEnd || end === 'butt') continue
        if (end === 'round') for (const side of [1, -1]) { extent = grow(extent, point.x + reach * side, point.y); extent = grow(extent, point.x, point.y + reach * side) }
        else for (const side of [1, -1]) extent = grow(extent, point.x + along.x * out - along.y * side, point.y + along.y * out + along.x * side)
      }
    }
  }
  return extent
}

export type SeatFit = 'fit' | 'flat' | 'tight'
export interface Seat {
  /** 획을 담을 칸(가운데선이 이 칸의 0~1에 놓인다). */
  box: BoxConfig
  /** 축마다: fit = 잉크 끝이 상자에 맞음 · flat = 한 줄 덩이라 그 방향 크기를 못 맞춰 가운데에 둠 · tight = 굵기가 상자보다 커서 가운데에 둠. */
  fit: Record<Axis, SeatFit>
  /** 앉힌 뒤 잉크 끝이 상자에서 벗어난 가장 큰 거리(글자 칸). */
  off: number
}

/**
 * 잉크 상자 `ink`에 잉크 끝이 닿도록 `strokes`를 담을 칸을 구한다.
 * `frame`이 있으면 그 획(앱의 기준 틀)으로 맞추고 `strokes`는 그 칸에 그대로 놓인다 — 획 하나를 틀 밖으로 옮겨도 나머지가 제자리에 있다.
 */
export function seatInk(strokes: readonly StrokeDataV2[], ink: BoxConfig, weight: number, cap: StrokeLinecap, frame: readonly StrokeDataV2[] = strokes): Seat | null {
  const first = inkExtent(frame, ink, weight, cap)
  if (!first) return null
  const lines = frame.flatMap(centerline)
  const span = (axis: Axis) => Math.max(...lines.map((point) => point[axis])) - Math.min(...lines.map((point) => point[axis]))
  const fit: Record<Axis, SeatFit> = { x: span('x') === 0 ? 'flat' : 'fit', y: span('y') === 0 ? 'flat' : 'fit' }
  let box: BoxConfig = { x: ink.x, y: ink.y, width: ink.width, height: ink.height }
  const gap = (now: Extent, axis: Axis) => ({ start: ink[axis] - now.min[axis], size: ink[SIZE[axis]] - (now.max[axis] - now.min[axis]), middle: ink[axis] + ink[SIZE[axis]] * HALF - (now.min[axis] + now.max[axis]) * HALF })
  for (let round = 0; round < ROUNDS; round += 1) {
    let now = inkExtent(frame, box, weight, cap)!
    for (const axis of AXES) {
      if (fit[axis] !== 'fit') continue
      const next = box[SIZE[axis]] + gap(now, axis).size
      if (next < MIN_SPAN) fit[axis] = 'tight'
      box = { ...box, [SIZE[axis]]: Math.max(MIN_SPAN, next) }
    }
    now = inkExtent(frame, box, weight, cap)!
    for (const axis of AXES) box = { ...box, [axis]: box[axis] + (fit[axis] === 'fit' ? gap(now, axis).start : gap(now, axis).middle) }
    now = inkExtent(frame, box, weight, cap)!
    if (AXES.every((axis) => fit[axis] !== 'fit' || (Math.abs(gap(now, axis).start) < CLOSE && Math.abs(gap(now, axis).size) < CLOSE))) break
  }
  const done = inkExtent(frame, box, weight, cap)!
  const off = Math.max(...AXES.flatMap((axis) => [Math.abs(done.min[axis] - ink[axis]), Math.abs(done.max[axis] - ink[axis] - ink[SIZE[axis]])]))
  return { box, fit, off }
}

type Channel = 'strokes' | 'horizontalStrokes' | 'verticalStrokes'
type Family = keyof NonNullable<JamoData['contextStrokes']>
type StrokeSet = Partial<Pick<JamoData, Channel | 'contextStrokes'>>
/** 짜임 → 홀자 계열(닿자 문맥 벌을 고르는 열쇠). 홀자 글자 대신 짜임에서 읽는다 — 앱의 `familyOfLayout`과 같은 뜻. */
const FAMILY: readonly [string, Family][] = [['choseong-jungseong-mixed', 'mixed'], ['choseong-jungseong-horizontal', 'bottom'], ['choseong-jungseong-vertical', 'right']]
const familyOf = (layout: string) => FAMILY.find(([head]) => layout.startsWith(head))?.[1] ?? null

/**
 * 칸 하나에 놓이는 획. 앱 그리기(`glyphInkResolver` `selectGeneralChannels` · `selectMixedChannel`)와 같은 차례로 고른다.
 * - 섞임홀자 덩이(`channel`)는 그 벌만.
 * - 통짜 칸은 문맥 벌(닿자만, `family`)이 있으면 그것, 없으면 기본 획, 그것도 비었으면 세로부 · 가로부.
 * 빈 문맥 벌(갈라서 다 지운 것)은 빈 채로 친다 — 그다음 세로부 · 가로부로 넘어가는 것도 앱과 같다.
 */
function pick(from: StrokeSet | undefined, channel: Channel | null, family: Family | null): StrokeDataV2[] {
  if (!from) return []
  if (channel) return from[channel] ?? []
  const general = (family ? from.contextStrokes?.[family] : undefined) ?? from.strokes ?? []
  return general.length ? general : [...(from.verticalStrokes ?? []), ...(from.horizontalStrokes ?? [])]
}
/** 획과 맞춤에 쓸 틀. 틀은 같은 규칙으로 고른다(틀에도 문맥 벌이 있다). 틀에서 고른 것이 비면 지금 획이 곧 틀이다. */
function strokesOf(jamo: JamoData | null, channel: Channel | null, family: Family | null) {
  const strokes = pick(jamo ?? undefined, channel, family)
  if (!strokes.length) return null
  const frame = pick(jamo?.frame, channel, family)
  return { strokes, frame: frame.length ? frame : strokes }
}
type Syllable = Pick<DecomposedSyllable, 'choseong' | 'jungseong' | 'jongseong' | 'layoutType'>
const SOURCE: Record<Part, (syllable: Syllable) => ReturnType<typeof strokesOf>> = {
  CH: (syllable) => strokesOf(syllable.choseong, null, familyOf(syllable.layoutType)),
  JU: (syllable) => strokesOf(syllable.jungseong, null, null),
  JU_H: (syllable) => strokesOf(syllable.jungseong, 'horizontalStrokes', null),
  JU_V: (syllable) => strokesOf(syllable.jungseong, 'verticalStrokes', null),
  JO: (syllable) => strokesOf(syllable.jongseong, null, familyOf(syllable.layoutType)),
}

/** 차림표 단계: 지금 잉크 상자마다 획을 앉혀 `seats`에 적는다. 잉크 상자는 그대로 둔다. */
export const seat: StepFn = (state, context) => {
  const seats: Boxes = {}
  const notes: string[] = []
  for (const part of Object.keys(state.boxes ?? {}) as Part[]) {
    const ink = state.boxes?.[part], source = SOURCE[part](state.syllable)
    const seated = ink && source ? seatInk(source.strokes, ink, context.weight, context.cap, source.frame) : null
    if (!seated) { notes.push(`${part}: no strokes`); continue }
    seats[part] = seated.box
    for (const axis of AXES) if (seated.fit[axis] !== 'fit') notes.push(`${part}.${axis}: ${seated.fit[axis]}`)
  }
  return { state: { ...state, seats }, materials: { shape: ['strokeInkExtent'], nameTable: 0, constants: {} }, note: notes.join('; ') }
}
