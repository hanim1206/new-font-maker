import type { AnchorPoint, BoxConfig, HorizontalInkEnds, JamoData, StrokeDataV2, StrokeLinecap } from '../types'

const EPSILON = 0.000001

export interface JamoGeometryMetrics {
  centerlineBounds: {
    minX: number
    maxX: number
    minY: number
    maxY: number
  }
  inkBounds: {
    minX: number
    maxX: number
    minY: number
    maxY: number
  }
  width: number
  height: number
  aspectRatio: number
}

interface MutableBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function include(bounds: MutableBounds, x: number, y: number) {
  bounds.minX = Math.min(bounds.minX, x)
  bounds.maxX = Math.max(bounds.maxX, x)
  bounds.minY = Math.min(bounds.minY, y)
  bounds.maxY = Math.max(bounds.maxY, y)
}

function cubicAt(a: number, b: number, c: number, d: number, t: number): number {
  const mt = 1 - t
  return mt * mt * mt * a + 3 * mt * mt * t * b + 3 * mt * t * t * c + t * t * t * d
}

function cubicExtrema(a: number, b: number, c: number, d: number): number[] {
  const qa = -a + 3 * b - 3 * c + d
  const qb = 2 * (a - 2 * b + c)
  const qc = b - a

  if (Math.abs(qa) < EPSILON) {
    if (Math.abs(qb) < EPSILON) return []
    const t = -qc / qb
    return t > 0 && t < 1 ? [t] : []
  }

  const discriminant = qb * qb - 4 * qa * qc
  if (discriminant < 0) return []
  const root = Math.sqrt(discriminant)
  return [(-qb + root) / (2 * qa), (-qb - root) / (2 * qa)]
    .filter((t) => t > 0 && t < 1)
}

function includeSegment(bounds: MutableBounds, start: AnchorPoint, end: AnchorPoint) {
  const control1 = start.handleOut ?? start
  const control2 = end.handleIn ?? end
  include(bounds, start.x, start.y)
  include(bounds, end.x, end.y)

  const extrema = new Set([
    ...cubicExtrema(start.x, control1.x, control2.x, end.x),
    ...cubicExtrema(start.y, control1.y, control2.y, end.y),
  ])
  extrema.forEach((t) => {
    include(
      bounds,
      cubicAt(start.x, control1.x, control2.x, end.x, t),
      cubicAt(start.y, control1.y, control2.y, end.y, t),
    )
  })
}

export function getStrokeCenterlineBounds(strokes: StrokeDataV2[]): JamoGeometryMetrics['centerlineBounds'] | null {
  const bounds: MutableBounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  }

  for (const stroke of strokes) {
    if (stroke.points.length === 1) {
      include(bounds, stroke.points[0].x, stroke.points[0].y)
      continue
    }
    for (let index = 1; index < stroke.points.length; index += 1) {
      includeSegment(bounds, stroke.points[index - 1], stroke.points[index])
    }
    if (stroke.closed && stroke.points.length > 2) {
      includeSegment(bounds, stroke.points[stroke.points.length - 1], stroke.points[0])
    }
  }

  return Number.isFinite(bounds.minX) ? bounds : null
}

/** 실제 곡선 경계와 획 두께를 포함한 자모 고유 비율을 계산한다. */
export function measureJamoGeometry(strokes: StrokeDataV2[]): JamoGeometryMetrics | null {
  const centerlineBounds = getStrokeCenterlineBounds(strokes)
  if (!centerlineBounds) return null
  const halfThickness = Math.max(...strokes.map((stroke) => stroke.thickness), 0) / 2
  const inkBounds = {
    minX: centerlineBounds.minX - halfThickness,
    maxX: centerlineBounds.maxX + halfThickness,
    minY: centerlineBounds.minY - halfThickness,
    maxY: centerlineBounds.maxY + halfThickness,
  }
  const width = inkBounds.maxX - inkBounds.minX
  const height = inkBounds.maxY - inkBounds.minY
  return {
    centerlineBounds,
    inkBounds,
    width,
    height,
    aspectRatio: height > EPSILON ? width / height : 1,
  }
}

/** 자모의 모든 획을 한 잉크 마스터로 측정한다. */
export function measureJamoMaster(jamo: JamoData): JamoGeometryMetrics | null {
  return measureJamoGeometry([
    ...(jamo.strokes ?? []),
    ...(jamo.horizontalStrokes ?? []),
    ...(jamo.verticalStrokes ?? []),
  ])
}

export function getJamoGeometryMode(jamo: JamoData): NonNullable<JamoData['geometryMode']> {
  return jamo.geometryMode ?? 'slot-normalized'
}

/**
 * 원본 x/y 비율을 유지한 채 실제 잉크 경계를 슬롯 안에 맞춘다.
 * 반환 박스는 pointsToSvgD가 사용할 source→target 균일 변환이다.
 */
export function fitStrokesToBox(strokes: StrokeDataV2[], target: BoxConfig): BoxConfig {
  const metrics = measureJamoGeometry(strokes)
  if (!metrics) return target

  const { centerlineBounds } = metrics
  const sourceWidth = centerlineBounds.maxX - centerlineBounds.minX
  const sourceHeight = centerlineBounds.maxY - centerlineBounds.minY
  const maxThickness = Math.max(...strokes.map((stroke) => stroke.thickness), 0)
  const availableWidth = Math.max(EPSILON, target.width - maxThickness)
  const availableHeight = Math.max(EPSILON, target.height - maxThickness)
  const scaleX = sourceWidth > EPSILON ? availableWidth / sourceWidth : Number.POSITIVE_INFINITY
  const scaleY = sourceHeight > EPSILON ? availableHeight / sourceHeight : Number.POSITIVE_INFINITY
  const scale = Number.isFinite(Math.min(scaleX, scaleY))
    ? Math.min(scaleX, scaleY)
    : Math.max(availableWidth, availableHeight)
  const sourceCenterX = (centerlineBounds.minX + centerlineBounds.maxX) / 2
  const sourceCenterY = (centerlineBounds.minY + centerlineBounds.maxY) / 2

  return {
    x: target.x + target.width / 2 - sourceCenterX * scale,
    y: target.y + target.height / 2 - sourceCenterY * scale,
    width: scale,
    height: scale,
  }
}

/**
 * 가로 잉크 한계의 기본 끝 비우기(#91 안 나 = 잉크 끝 기준). 옛 동작(가장 굵은 획 두께의 반)은 'stroke-max'.
 * 모든 부르는 쪽(그리기 · 편집 겨냥 · 펜 상자 · 노토 맞춤)이 같은 기본을 써서 칸이 서로 어긋나지 않게 한 곳에 둔다.
 */
export const DEFAULT_HORIZONTAL_INK_ENDS: HorizontalInkEnds = 'ink'

export interface InkEndOptions {
  /** 끝 비우는 양 잡는 법. 없으면 `DEFAULT_HORIZONTAL_INK_ENDS`. */
  mode?: HorizontalInkEnds
  /** 획에 linecap이 없을 때 쓰는 끝 모양. */
  globalLinecap?: StrokeLinecap
}

const INK_END_SAMPLES = 24
/** 가로 끝으로 보는 기울기(접선의 세로 몫 |t_y|). 이보다 작으면 가로 끝. */
const FLAT_END_SLOPE = 0.05
/** 끝 점으로 보는 가로 거리(박스 기준 em). 이 안의 점들이 그 끝을 이룬다. */
const END_TIE = 0.002

interface InkEndSample { x: number; reach: number; flatButtEnd: boolean }

function segmentPoint(start: AnchorPoint, end: AnchorPoint, t: number) {
  const c1 = start.handleOut ?? start
  const c2 = end.handleIn ?? end
  const x = cubicAt(start.x, c1.x, c2.x, end.x, t)
  const y = cubicAt(start.y, c1.y, c2.y, end.y, t)
  const mt = 1 - t
  const dx = 3 * mt * mt * (c1.x - start.x) + 6 * mt * t * (c2.x - c1.x) + 3 * t * t * (end.x - c2.x)
  const dy = 3 * mt * mt * (c1.y - start.y) + 6 * mt * t * (c2.y - c1.y) + 3 * t * t * (end.y - c2.y)
  return { x, y, dx, dy }
}

/**
 * 가운데선을 칸에 놓았을 때 점마다 잉크가 가로로 얼마나 나가나(em). 접선 방향의 수직 몫 |t_y| × 두께 반,
 * 열린 획의 끝 점은 끝 모양대로(butt = 수직 몫만, square = 수직 몫 + 바깥쪽 가로 몫, round = 두께 반).
 * 꺾임의 miter 뾰족은 넣지 않는다(두께 반 넘게 나가는 경우는 셈 밖).
 */
function inkEndSamples(strokes: StrokeDataV2[], box: BoxConfig, weightMultiplier: number, globalLinecap: StrokeLinecap): InkEndSample[] {
  const out: InkEndSample[] = []
  for (const stroke of strokes) {
    const half = stroke.thickness * weightMultiplier / 2
    const cap = stroke.linecap ?? globalLinecap
    const points = stroke.points
    const segments: [AnchorPoint, AnchorPoint][] = []
    for (let index = 1; index < points.length; index += 1) segments.push([points[index - 1], points[index]])
    if (stroke.closed && points.length > 2) segments.push([points[points.length - 1], points[0]])
    if (!segments.length) {
      if (points.length === 1) out.push({ x: box.x + points[0].x * box.width, reach: half, flatButtEnd: false })
      continue
    }
    segments.forEach(([start, end], segmentIndex) => {
      for (let step = 0; step <= INK_END_SAMPLES; step += 1) {
        const t = step / INK_END_SAMPLES
        const p = segmentPoint(start, end, t)
        const mx = p.dx * box.width, my = p.dy * box.height
        const length = Math.hypot(mx, my)
        const tx = length > EPSILON ? mx / length : 1, ty = length > EPSILON ? my / length : 0
        const x = box.x + p.x * box.width
        const isStart = !stroke.closed && segmentIndex === 0 && step === 0
        const isEnd = !stroke.closed && segmentIndex === segments.length - 1 && step === INK_END_SAMPLES
        if (!isStart && !isEnd) { out.push({ x, reach: half * Math.abs(ty), flatButtEnd: false }); continue }
        // 끝 점: 바깥 방향 가로 몫(시작이면 −접선, 끝이면 +접선).
        const outward = isStart ? -tx : tx
        const reach = cap === 'round' ? half
          : cap === 'square' ? half * Math.abs(ty) + half * Math.abs(outward)
            : half * Math.abs(ty)
        out.push({ x, reach, flatButtEnd: cap === 'butt' && Math.abs(ty) < FLAT_END_SLOPE })
        // square 끝은 바깥쪽으로 두께 반 나간 자리에서 가로 끝이 생긴다 — x는 그대로 두고 reach에 넣었다.
      }
    })
  }
  return out
}

/**
 * 끝마다 비울 양(em). 'ink' = 그 끝을 이루는 점들의 잉크가 가운데선 끝 밖으로 나간 양,
 * 'butt-flat' = 그 끝이 모두 butt 가로 끝이면 0, 아니면 가장 굵은 획 두께의 반, 'stroke-max' = 늘 가장 굵은 획 두께의 반.
 */
export function jamoInkEndReserve(
  strokes: StrokeDataV2[],
  box: BoxConfig,
  weightMultiplier: number,
  options: InkEndOptions = {},
): { left: number; right: number } {
  const maxHalf = Math.max(...strokes.map((stroke) => stroke.thickness), 0) * weightMultiplier / 2
  const mode = options.mode ?? DEFAULT_HORIZONTAL_INK_ENDS
  if (mode === 'stroke-max') return { left: maxHalf, right: maxHalf }
  const samples = inkEndSamples(strokes, box, weightMultiplier, options.globalLinecap ?? 'round')
  if (!samples.length) return { left: maxHalf, right: maxHalf }
  const clMin = Math.min(...samples.map((s) => s.x)), clMax = Math.max(...samples.map((s) => s.x))
  if (mode === 'ink') {
    const inkMin = Math.min(...samples.map((s) => s.x - s.reach)), inkMax = Math.max(...samples.map((s) => s.x + s.reach))
    return { left: Math.max(0, clMin - inkMin), right: Math.max(0, inkMax - clMax) }
  }
  const flat = (atEnd: InkEndSample[]) => atEnd.length > 0 && atEnd.every((s) => s.flatButtEnd || s.reach < EPSILON)
  const leftEnd = samples.filter((s) => s.x - clMin < END_TIE), rightEnd = samples.filter((s) => clMax - s.x < END_TIE)
  return { left: flat(leftEnd) ? 0 : maxHalf, right: flat(rightEnd) ? 0 : maxHalf }
}

/**
 * 기존 자모의 0–1 좌표는 슬롯 비율을 전제로 만들어졌으므로 x/y를 각각 매핑한다.
 * 실제 잉크 비율을 보존해 정규화한 신규 마스터에만 균일 스케일을 적용한다.
 */
export function getJamoRenderBox(
  jamo: JamoData,
  strokes: StrokeDataV2[],
  target: BoxConfig,
  weightMultiplier = 1,
  horizontalBounds = { min: 0, max: 1 },
  inkEnds: InkEndOptions = {},
): BoxConfig {
  const rendered = getJamoGeometryMode(jamo) === 'ink-normalized'
    ? fitStrokesToBox(strokes, target)
    : target

  const centerlineBounds = getStrokeCenterlineBounds(strokes)
  if (!centerlineBounds) return rendered

  // 고정폭 글리프에서는 슬롯 밖 편집을 허용하되 실제 잉크가 EM 폭을
  // 넘지 않도록 source→target 가로 스케일만 필요한 만큼 줄인다.
  // 끝마다 비우는 양은 inkEnds.mode로 고른다(기본 = 가장 굵은 획 두께의 반, 지금 동작).
  const reserve = jamoInkEndReserve(strokes, rendered, weightMultiplier, inkEnds)
  const leftLimit = horizontalBounds.min + reserve.left
  const rightLimit = horizontalBounds.max - reserve.right
  const sourceMin = centerlineBounds.minX
  const sourceMax = centerlineBounds.maxX
  const sourceSpan = sourceMax - sourceMin
  let x = rendered.x
  let width = rendered.width

  // source 좌표가 음수로 뻗는 획도 먼저 전체 span을 맞춘 뒤 위치를 옮긴다.
  // x가 이미 왼쪽 한계보다 작다는 이유로 width를 0에 가깝게 축소하면
  // ㅜ처럼 슬롯 밖으로 조금 돌출된 가로획이 점으로 붕괴한다.
  if (sourceSpan > EPSILON) {
    width = Math.min(width, Math.max(EPSILON, (rightLimit - leftLimit) / sourceSpan))
  }
  const minimumX = leftLimit - sourceMin * width
  const maximumX = rightLimit - sourceMax * width
  x = minimumX <= maximumX
    ? Math.min(maximumX, Math.max(minimumX, x))
    : minimumX

  return { ...rendered, x, width }
}
