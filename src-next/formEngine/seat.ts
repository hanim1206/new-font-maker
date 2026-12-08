import type { BoxConfig, DecomposedSyllable, JamoData, Part, StrokeDataV2, StrokeLinecap } from '../../src/types'
import type { Boxes, StepFn } from './types'

/**
 * 획 앉히기 — 「잉크 끝 맞춤」(typetalog 이슈 #68, 되돌릴 수 있는 기본값).
 * 잉크 상자(검은 부분의 끝)를 받아, 가운데선 + 굵기로 된 획의 잉크 끝이 그 상자에 닿도록 획을 담을 칸을 돌려준다.
 * 잉크 상자가 어디서 왔는지는 모른다 — 400 평균 칸이든 뒤 단계가 바꾼 상자든 같은 계산이다.
 * 획은 고치지 않는다(칸만 바꾼다). 그래서 사용자가 그린 모양은 칸 안에서 그대로다.
 * 어림: 이음은 깎인 꼴로만 센다(뾰족 · 둥근 이음이 더 나가는 몫은 안 셈). 끝 모양은 잘림 · 둥금 · 네모를 센다. 곡선은 방향이 약 2도 넘게 꺾이는 곳마다 쪼개 잰다.
 * 앱 그리기가 따로 하는 첫닿자 ㄱ 무리 내림 굽음 줄이기(`giyeokBendEase`)는 옛 보정 쪽이라 가져오지 않는다.
 */

/*
 * 수치 계산용 기술 상수 — 연구 값이 아니다(재료표의 상수 칸은 0). 글자 모양을 정하지 않고, 계산을 얼마나 촘촘히 · 오래 하나만 정한다.
 * 바꿔도 결과는 「맞는 칸」 쪽으로 더 가깝거나 덜 가까워질 뿐이고, 안 맞으면 `unconverged`로 드러난다.
 */
/** 굽은 획 한 구간을 처음 나누는 수. */
const SAMPLES = 16
/** 이웃한 두 점의 방향이 이보다 덜 닮으면(cos, 약 2도) 반으로 더 쪼갠다. */
const TURN = 0.9994
/** 반으로 쪼개는 깊이 위끝. */
const DEPTH = 8
/** 반(굵기의 반이 가운데선 양쪽으로 나간다). 기하의 뜻이지 고른 값이 아니다. */
const HALF = 0.5
/** 맞추기를 되풀이하는 횟수 위끝. */
const ROUNDS = 60
/** 「맞았다」고 보는 차(글자 칸 1 = em). */
const CLOSE = 0.000001
/** 칸이 뒤집히지 않게 두는 가장 작은 폭. */
const MIN_SPAN = 0.0001
/** 기술 상수 목록(자취 · 검사에서 연구 상수와 갈라 보이려고). */
export const SEAT_TECHNICAL = { SAMPLES, TURN, DEPTH, ROUNDS, CLOSE, MIN_SPAN } as const

export type Point = { x: number; y: number }
type Axis = 'x' | 'y'
const AXES: readonly Axis[] = ['x', 'y']
const SIZE = { x: 'width', y: 'height' } as const
interface Extent { min: Point; max: Point }

const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
const zero = (p: Point) => p.x === 0 && p.y === 0
/** 한 점과 그 점에서 획이 나아가는 방향(길이 1). */
export interface Sample { at: Point; along: Point }
type Cubic = readonly [Point, Point, Point, Point]
const pointOf = ([p0, p1, p2, p3]: Cubic, t: number) => { const a = mix(p0, p1, t), b = mix(p1, p2, t), c = mix(p2, p3, t); return mix(mix(a, b, t), mix(b, c, t), t) }
/** 곡선의 방향. 손잡이가 끝점과 겹쳐 미분이 0인 끝은 그 쪽으로 다가가는 극한 방향(다음 손잡이 · 반대 끝)을 쓴다. */
function alongOf([p0, p1, p2, p3]: Cubic, t: number): Point {
  const u = 1 - t
  // 3차 베지어 미분의 1/3: u²(p1−p0) + 2ut(p2−p1) + t²(p3−p2). 길이는 버리고 방향만 쓴다.
  const middle = u * t + u * t
  let d = { x: u * u * (p1.x - p0.x) + middle * (p2.x - p1.x) + t * t * (p3.x - p2.x), y: u * u * (p1.y - p0.y) + middle * (p2.y - p1.y) + t * t * (p3.y - p2.y) }
  if (zero(d)) d = t < HALF ? (zero(minus(p2, p0)) ? minus(p3, p0) : minus(p2, p0)) : (zero(minus(p3, p1)) ? minus(p3, p0) : minus(p3, p1))
  const length = Math.hypot(d.x, d.y)
  return length ? { x: d.x / length, y: d.y / length } : { x: 0, y: 0 }
}
/** 방향이 TURN보다 크게 꺾이는 구간을 반씩 쪼개 점을 고른다(끝 쪽에서 방향이 빨리 도는 곡선도 놓치지 않게). */
function sampleCubic(cubic: Cubic, from: number, to: number, depth: number, out: number[]) {
  const a = alongOf(cubic, from), b = alongOf(cubic, to)
  if (depth < DEPTH && a.x * b.x + a.y * b.y < TURN) {
    const middle = (from + to) * HALF
    sampleCubic(cubic, from, middle, depth + 1, out)
    sampleCubic(cubic, middle, to, depth + 1, out)
    return
  }
  out.push(to)
}
/** 획 가운데선을 칸에 놓은 좌표로 점 · 방향을 고른다. 마디(앵커)마다 앞뒤 구간이 따로 점을 낸다 — 꺾인 곳은 두 방향이 다 든다. */
export function centerline(stroke: StrokeDataV2, box: BoxConfig): Sample[][] {
  const place = (p: Point): Point => ({ x: box.x + box.width * p.x, y: box.y + box.height * p.y })
  const points = stroke.points
  const out: Sample[][] = []
  const last = stroke.closed ? points.length : points.length - 1
  for (let at = 0; at < last; at += 1) {
    const from = points[at], to = points[(at + 1) % points.length]
    const cubic: Cubic = [place(from), place(from.handleOut ?? from), place(to.handleIn ?? to), place(to)]
    const ts = [0]
    for (let step = 0; step < SAMPLES; step += 1) sampleCubic(cubic, step / SAMPLES, (step + 1) / SAMPLES, 0, ts)
    out.push(ts.map((t) => ({ at: pointOf(cubic, t), along: alongOf(cubic, t) })))
  }
  return out
}

function grow(extent: Extent | null, x: number, y: number): Extent {
  if (!extent) return { min: { x, y }, max: { x, y } }
  return { min: { x: Math.min(extent.min.x, x), y: Math.min(extent.min.y, y) }, max: { x: Math.max(extent.max.x, x), y: Math.max(extent.max.y, y) } }
}

/** 획들을 칸에 놓았을 때 잉크의 끝. 굵기는 획 굵기 × `weight`. 이음은 깎인 꼴(뾰족 · 둥금 이음이 더 나가는 몫은 안 셈). 획이 없으면 null. */
export function inkExtent(strokes: readonly StrokeDataV2[], box: BoxConfig, weight: number, cap: StrokeLinecap): Extent | null {
  let extent: Extent | null = null
  for (const stroke of strokes) {
    const reach = stroke.thickness * weight * HALF
    const end = stroke.closed ? 'butt' : stroke.linecap ?? cap
    const pieces = centerline(stroke, box)
    for (const piece of pieces) for (const { at, along } of piece) for (const side of [1, -1]) extent = grow(extent, at.x - along.y * reach * side, at.y + along.x * reach * side)
    if (stroke.closed || end === 'butt' || !pieces.length) continue
    const first = pieces[0][0], tail = pieces[pieces.length - 1], last = tail[tail.length - 1]
    for (const [{ at, along }, out] of [[first, -1], [last, 1]] as const) {
      if (end === 'round') for (const side of [1, -1]) { extent = grow(extent, at.x + reach * side, at.y); extent = grow(extent, at.x, at.y + reach * side) }
      else for (const side of [1, -1]) extent = grow(extent, at.x + along.x * reach * out - along.y * reach * side, at.y + along.y * reach * out + along.x * reach * side)
    }
  }
  return extent
}

export type SeatFit = 'fit' | 'flat' | 'tight' | 'unconverged'
export interface Seat {
  /** 획을 담을 칸(가운데선이 이 칸의 0~1에 놓인다). */
  box: BoxConfig
  /**
   * 축마다: fit = 잉크 끝이 상자에 맞음(양 끝 차가 CLOSE 안) · flat = 한 줄 덩이라 그 방향 크기를 못 맞춰 가운데에 둠 ·
   * tight = 굵기가 상자보다 커서 가운데에 둠 · unconverged = 되풀이 위끝까지 돌았는데 CLOSE 안에 못 들어옴(마지막 칸을 돌려주되 맞았다고 치지 않는다).
   */
  fit: Record<Axis, SeatFit>
  /** 축마다 앉힌 뒤 잉크 끝이 상자에서 벗어난 거리(양 끝 중 큰 쪽, 글자 칸). */
  residual: Record<Axis, number>
  /** 두 축 중 큰 벗어남(글자 칸). */
  off: number
  /** 되풀이한 횟수. */
  rounds: number
}
export interface SeatLimits { rounds: number; close: number }

/**
 * 잉크 상자 `ink`에 잉크 끝이 닿도록 `strokes`를 담을 칸을 구한다.
 * `frame`이 있으면 그 획(앱의 기준 틀)으로 맞추고 `strokes`는 그 칸에 그대로 놓인다 — 획 하나를 틀 밖으로 옮겨도 나머지가 제자리에 있다.
 */
export function seatInk(strokes: readonly StrokeDataV2[], ink: BoxConfig, weight: number, cap: StrokeLinecap, frame: readonly StrokeDataV2[] = strokes, limits: SeatLimits = { rounds: ROUNDS, close: CLOSE }): Seat | null {
  const first = inkExtent(frame, ink, weight, cap)
  if (!first) return null
  const lines = frame.flatMap((stroke) => centerline(stroke, { x: 0, y: 0, width: 1, height: 1 }).flat().map((sample) => sample.at))
  const span = (axis: Axis) => Math.max(...lines.map((point) => point[axis])) - Math.min(...lines.map((point) => point[axis]))
  const fit: Record<Axis, SeatFit> = { x: span('x') === 0 ? 'flat' : 'fit', y: span('y') === 0 ? 'flat' : 'fit' }
  let box: BoxConfig = { x: ink.x, y: ink.y, width: ink.width, height: ink.height }
  const gap = (now: Extent, axis: Axis) => ({ start: ink[axis] - now.min[axis], size: ink[SIZE[axis]] - (now.max[axis] - now.min[axis]), middle: ink[axis] + ink[SIZE[axis]] * HALF - (now.min[axis] + now.max[axis]) * HALF })
  let rounds = 0
  const settled = (now: Extent, axis: Axis) => Math.abs(gap(now, axis).start) < limits.close && Math.abs(gap(now, axis).size) < limits.close
  while (rounds < limits.rounds) {
    rounds += 1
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
    if (AXES.every((axis) => fit[axis] !== 'fit' || settled(now, axis))) break
  }
  const done = inkExtent(frame, box, weight, cap)!
  for (const axis of AXES) if (fit[axis] === 'fit' && !settled(done, axis)) fit[axis] = 'unconverged'
  const residual = { x: 0, y: 0 }
  for (const axis of AXES) residual[axis] = Math.max(Math.abs(done.min[axis] - ink[axis]), Math.abs(done.max[axis] - ink[axis] - ink[SIZE[axis]]))
  return { box, fit, residual, off: Math.max(residual.x, residual.y), rounds }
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

/** 칸 하나에 놓이는 획과 맞춤 틀(앱과 같은 차례로 고른 것). 획이 없으면 null. */
export const strokesFor = (part: Part, syllable: Syllable) => SOURCE[part](syllable)

/** 차림표 단계: 지금 잉크 상자마다 획을 앉혀 `seats`에 적는다. 잉크 상자는 그대로 둔다. */
export const seat: StepFn = (state, context) => {
  const seats: Boxes = {}
  const notes: string[] = []
  for (const part of Object.keys(state.boxes ?? {}) as Part[]) {
    const ink = state.boxes?.[part], source = SOURCE[part](state.syllable)
    const seated = ink && source ? seatInk(source.strokes, ink, context.weight, context.cap, source.frame) : null
    if (!seated) { notes.push(`${part}: no strokes`); continue }
    seats[part] = seated.box
    for (const axis of AXES) if (seated.fit[axis] !== 'fit') notes.push(`${part}.${axis}: ${seated.fit[axis]} residual ${seated.residual[axis].toExponential(2)}`)
  }
  return { state: { ...state, seats }, materials: { shape: ['strokeInkExtent'], nameTable: 0, constants: {} }, note: notes.join('; ') }
}
