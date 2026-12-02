import type { AnchorPoint, BoxConfig, BrushStyle, StrokeDataV2 } from '../types'
import type { Contour } from './strokeToOutline'
import { normalizeClosedStrokePoints } from '../utils/strokePathUtils'

export interface BrushPoint {
  x: number
  y: number
}

export type BrushContour = BrushPoint[]
export type BrushInkGroup = BrushContour[]

const ELLIPSE_VERTEX_COUNT = 32
const MIN_DISTANCE = 1e-10
const DEFAULT_FLATNESS_TOLERANCE = 0.0005

function point(x: number, y: number): BrushPoint {
  return { x, y }
}

function midpoint(first: BrushPoint, second: BrushPoint): BrushPoint {
  return point((first.x + second.x) / 2, (first.y + second.y) / 2)
}

function distanceToLine(target: BrushPoint, start: BrushPoint, end: BrushPoint): number {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared < MIN_DISTANCE) return Math.hypot(target.x - start.x, target.y - start.y)
  const areaTwice = Math.abs(dx * (start.y - target.y) - (start.x - target.x) * dy)
  return areaTwice / Math.sqrt(lengthSquared)
}

function flattenCubic(
  p0: BrushPoint,
  p1: BrushPoint,
  p2: BrushPoint,
  p3: BrushPoint,
  tolerance: number,
  output: BrushPoint[],
  depth = 0,
): void {
  const flatEnough = Math.max(distanceToLine(p1, p0, p3), distanceToLine(p2, p0, p3)) <= tolerance
  if (flatEnough || depth >= 12) {
    output.push(p3)
    return
  }

  const p01 = midpoint(p0, p1)
  const p12 = midpoint(p1, p2)
  const p23 = midpoint(p2, p3)
  const p012 = midpoint(p01, p12)
  const p123 = midpoint(p12, p23)
  const p0123 = midpoint(p012, p123)
  flattenCubic(p0, p01, p012, p0123, tolerance, output, depth + 1)
  flattenCubic(p0123, p123, p23, p3, tolerance, output, depth + 1)
}

function quadraticToCubic(p0: BrushPoint, control: BrushPoint, p2: BrushPoint): [BrushPoint, BrushPoint, BrushPoint, BrushPoint] {
  return [
    p0,
    point(p0.x / 3 + control.x * 2 / 3, p0.y / 3 + control.y * 2 / 3),
    point(p2.x / 3 + control.x * 2 / 3, p2.y / 3 + control.y * 2 / 3),
    p2,
  ]
}

function adjustHandlesForAspectRatio(points: AnchorPoint[], ratio: number): AnchorPoint[] {
  const deviation = Math.abs(ratio - 1)
  const strength = Math.min(deviation * 0.4, 0.3)
  return points.map((source) => {
    const adjusted = { ...source }
    const adjust = (handle: { x: number; y: number } | undefined) => {
      if (!handle) return undefined
      const dx = handle.x - source.x
      const dy = handle.y - source.y
      return ratio > 1
        ? { x: handle.x, y: source.y + dy * (Math.abs(dy) > 0.001 ? 1 + strength : 1) }
        : { x: source.x + dx * (Math.abs(dx) > 0.001 ? 1 + strength : 1), y: handle.y }
    }
    adjusted.handleIn = adjust(source.handleIn)
    adjusted.handleOut = adjust(source.handleOut)
    return adjusted
  })
}

function toGlyphPoint(source: { x: number; y: number }, box: BoxConfig): BrushPoint {
  return point(box.x + source.x * box.width, box.y + source.y * box.height)
}

export function flattenStrokeCenterline(
  stroke: StrokeDataV2,
  box: BoxConfig,
  tolerance = DEFAULT_FLATNESS_TOLERANCE,
): BrushPoint[] {
  return flattenStrokeCenterlineWithAnchors(stroke, box, tolerance).points
}

/**
 * `flattenStrokeCenterline`과 같은 점 열에, 그중 어느 점이 앵커(사용자가 찍은 꼭짓점)인지를 같이 돌려준다.
 * 곡선을 잘게 편 점은 앵커가 아니다. 꺾임을 굴리는 쪽이 앵커 자리에서만 굴리려고 쓴다.
 */
export function flattenStrokeCenterlineWithAnchors(
  stroke: StrokeDataV2,
  box: BoxConfig,
  tolerance = DEFAULT_FLATNESS_TOLERANCE,
): { points: BrushPoint[]; anchorIndices: Set<number>; curvedSegments: Set<number> } {
  let anchors = normalizeClosedStrokePoints(stroke.points, stroke.closed)
  if (stroke.closed && box.width > 0 && box.height > 0) {
    const ratio = box.width / box.height
    if (Math.abs(ratio - 1) > 0.05) anchors = adjustHandlesForAspectRatio(anchors, ratio)
  }
  if (anchors.length < 2) return { points: [], anchorIndices: new Set(), curvedSegments: new Set() }

  const output: BrushPoint[] = [toGlyphPoint(anchors[0], box)]
  const rawAnchorIndices = new Set<number>([0])
  // 곡선(손잡이가 있는 앵커 사이)을 편 토막의 시작 점 번호. 가로·세로 대비가 곡선을 부드럽게 다루려고 쓴다.
  const rawCurvedStarts = new Set<number>()
  const segmentCount = stroke.closed ? anchors.length : anchors.length - 1
  for (let index = 0; index < segmentCount; index += 1) {
    const from = anchors[index]
    const to = anchors[(index + 1) % anchors.length]
    const p0 = toGlyphPoint(from, box)
    const p3 = toGlyphPoint(to, box)
    const out = from.handleOut ? toGlyphPoint(from.handleOut, box) : undefined
    const incoming = to.handleIn ? toGlyphPoint(to.handleIn, box) : undefined
    const before = output.length
    if (out && incoming) flattenCubic(p0, out, incoming, p3, tolerance, output)
    else if (out || incoming) {
      const cubic = quadraticToCubic(p0, out ?? incoming!, p3)
      flattenCubic(cubic[0], cubic[1], cubic[2], cubic[3], tolerance, output)
    } else output.push(p3)
    if (out || incoming) for (let i = before - 1; i < output.length - 1; i += 1) rawCurvedStarts.add(i)
    rawAnchorIndices.add(output.length - 1)
  }

  if (stroke.closed && output.length > 1) output.pop()
  // 너무 가까운 점을 지우면 자리가 밀린다. 지워진 점이 앵커였으면 바로 앞 점을 앵커로 친다.
  const points: BrushPoint[] = []
  const anchorIndices = new Set<number>()
  const curvedSegments = new Set<number>()
  output.forEach((current, index) => {
    const keep = index === 0 || Math.hypot(current.x - output[index - 1].x, current.y - output[index - 1].y) > MIN_DISTANCE
    if (keep) points.push(current)
    if (rawAnchorIndices.has(index) && points.length > 0) anchorIndices.add(points.length - 1)
    if (rawCurvedStarts.has(index) && points.length > 0) curvedSegments.add(points.length - 1)
  })
  return { points, anchorIndices, curvedSegments }
}

function rotate(source: BrushPoint, radians: number): BrushPoint {
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return point(source.x * cosine - source.y * sine, source.x * sine + source.y * cosine)
}

export function createBrushTipPolygon(
  brush: BrushStyle,
  diameter: number,
  ellipseVertexCount = ELLIPSE_VERTEX_COUNT,
): BrushContour {
  const aspectRatio = Math.max(0.2, Math.min(1, brush.aspectRatio))
  const radians = Math.max(-90, Math.min(90, brush.angle)) * Math.PI / 180
  if (brush.tip === 'ellipse') {
    const longRadius = diameter / 2
    const shortRadius = longRadius * aspectRatio
    const vertices = Math.max(8, Math.round(ellipseVertexCount))
    return Array.from({ length: vertices }, (_, index) => {
      const theta = index / vertices * Math.PI * 2
      return rotate(point(Math.cos(theta) * longRadius, Math.sin(theta) * shortRadius), radians)
    })
  }

  const longSide = diameter / Math.sqrt(1 + aspectRatio * aspectRatio)
  const shortSide = longSide * aspectRatio
  const halfLong = longSide / 2
  const halfShort = shortSide / 2
  return [
    point(-halfLong, -halfShort),
    point(halfLong, -halfShort),
    point(halfLong, halfShort),
    point(-halfLong, halfShort),
  ].map((corner) => rotate(corner, radians))
}

function cross(origin: BrushPoint, first: BrushPoint, second: BrushPoint): number {
  return (first.x - origin.x) * (second.y - origin.y) - (first.y - origin.y) * (second.x - origin.x)
}

export function convexHull(points: BrushPoint[]): BrushContour {
  const sorted = [...points].sort((first, second) => first.x - second.x || first.y - second.y)
  if (sorted.length <= 2) return sorted
  const lower: BrushPoint[] = []
  for (const candidate of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], candidate) <= 0) lower.pop()
    lower.push(candidate)
  }
  const upper: BrushPoint[] = []
  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const candidate = sorted[index]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], candidate) <= 0) upper.pop()
    upper.push(candidate)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

function translated(polygon: BrushContour, center: BrushPoint): BrushContour {
  return polygon.map((vertex) => point(vertex.x + center.x, vertex.y + center.y))
}

export function strokeToBrushInkGroups(
  stroke: StrokeDataV2,
  box: BoxConfig,
  weightMultiplier: number,
  brush: BrushStyle,
  ellipseVertexCount = ELLIPSE_VERTEX_COUNT,
): BrushInkGroup[] {
  if (brush.tip === 'round') return []
  const centerline = flattenStrokeCenterline(stroke, box)
  if (centerline.length < 2) return []
  const tip = createBrushTipPolygon(brush, Math.max(stroke.thickness * weightMultiplier, 0.001), ellipseVertexCount)
  const segmentCount = stroke.closed ? centerline.length : centerline.length - 1
  const groups: BrushInkGroup[] = []
  for (let index = 0; index < segmentCount; index += 1) {
    const from = centerline[index]
    const to = centerline[(index + 1) % centerline.length]
    const hull = convexHull([...translated(tip, from), ...translated(tip, to)])
    if (hull.length >= 3) groups.push([hull])
  }
  return groups
}

export function brushInkGroupsToSvgPaths(groups: BrushInkGroup[], viewBoxSize: number): string[] {
  return groups.map((group) => group.map((contour) => {
    if (contour.length < 3) return ''
    const [first, ...rest] = contour
    return `M ${first.x * viewBoxSize} ${first.y * viewBoxSize} ${rest.map((item) => `L ${item.x * viewBoxSize} ${item.y * viewBoxSize}`).join(' ')} Z`
  }).filter(Boolean).join(' ')).filter(Boolean)
}

/** 화면에 그릴 윤곽 하나. 채우기 규칙은 윤곽마다 다르다(`brushInkGroupsToMergedSvgPaths`). */
export interface InkSvgPath { d: string; fillRule: 'evenodd' | 'nonzero' }

/** 묶음이 이보다 많을 때만 합친다. 보통 획은 묶음 한두 개라 전과 똑같이 그리고(화면 계약 그대로), 구불구불한 획(조각 수백 개)만 합친다. */
const MERGE_FROM = 8

/** 합친 윤곽의 좌표 자리수. 글자 칸 1em = 100이라 0.001은 화면 · 확대 어디서도 안 보인다. */
const MERGED_PATH_DIGITS = 1000

/**
 * `brushInkGroupsToSvgPaths`와 같은 잉크를 더 적은 `<path>`로 낸다(구불구불한 획이 조각 수백 개로 나와 글줄 그리기가 느렸다, 하니무스 2026-12-02).
 * 묶음이 `MERGE_FROM`개 이하면 전과 똑같다. 그보다 많으면 윤곽이 하나뿐인 묶음(조각 · 이음 · 끝)을 같은 방향으로 돌려 한 path에 모으고 nonzero로 칠한다 —
 * 같은 방향 윤곽끼리 겹친 곳은 nonzero에서 구멍이 안 나니, 따로 칠한 합집합과 같은 잉크다. 구멍이 있는 묶음(윤곽 둘 이상)은 전처럼 evenodd로 따로.
 */
export function brushInkGroupsToMergedSvgPaths(groups: BrushInkGroup[], viewBoxSize: number): InkSvgPath[] {
  if (groups.length <= MERGE_FROM) return brushInkGroupsToSvgPaths(groups, viewBoxSize).map((d) => ({ d, fillRule: 'evenodd' }))
  const round = (value: number) => Math.round(value * viewBoxSize * MERGED_PATH_DIGITS) / MERGED_PATH_DIGITS
  const singles: string[] = []
  const rest: BrushInkGroup[] = []
  for (const group of groups) {
    const rings = group.filter((contour) => contour.length >= 3)
    if (rings.length !== 1) { if (rings.length) rest.push(rings); continue }
    const ring = rings[0]
    let area = 0
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i], b = ring[(i + 1) % ring.length]
      area += a.x * b.y - b.x * a.y
    }
    const oriented = area < 0 ? [...ring].reverse() : ring
    singles.push(`M${oriented.map((point) => `${round(point.x)} ${round(point.y)}`).join('L')}Z`)
  }
  const out: InkSvgPath[] = []
  if (singles.length) out.push({ d: singles.join(''), fillRule: 'nonzero' })
  for (const d of brushInkGroupsToSvgPaths(rest, viewBoxSize)) out.push({ d, fillRule: 'evenodd' })
  return out
}

export function brushInkGroupsToFontContours(
  groups: BrushInkGroup[],
  upm: number,
  ascender: number,
  slant: number,
): Contour[][] {
  const tangent = Math.tan(slant * Math.PI / 180)
  const verticalCenter = ascender - upm / 2
  return groups.map((group) => group.map((contour) => contour.map((source) => {
    const fontY = ascender - source.y * upm
    const fontX = source.x * upm + (fontY - verticalCenter) * tangent
    return { x: Math.round(fontX), y: Math.round(fontY), onCurve: true }
  })))
}
