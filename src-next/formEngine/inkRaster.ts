import type { BoxConfig, StrokeDataV2, StrokeLinecap } from '../../src/types'
import { centerline, inkExtent } from './seat'
import type { Point } from './seat'

/**
 * 획 잉크를 칸(격자)으로 칠한다 — 연구가 글꼴 그림을 래스터로 재는 것과 같은 꼴로 엔진 획을 재려고.
 * 칸 (i, j)는 em 상자에서 [i / cells, (i + 1) / cells) × [j / cells, (j + 1) / cells)이고, 칸 가운데가 잉크 안이면 칠한다.
 * 잉크 = 가운데선 양쪽으로 굵기의 반. 구간마다 직사각형, 꺾인 곳은 깎인 이음(`inkExtent`와 같은 어림), 끝은 잘림 · 둥금 · 네모.
 * 곡선은 `centerline`이 고른 점을 이은 꺾은선으로 친다.
 */

/** 반(굵기의 반이 가운데선 양쪽으로 나간다). 기하의 뜻이지 고른 값이 아니다. */
const HALF = 0.5
/** 칸 둘레에 남기는 여유 칸 수(바깥 끝 칸이 잘리지 않게). 기술 상수. */
const MARGIN = 2

export interface Raster {
  /** 1 em에 놓는 칸 수. */
  cells: number
  /** 이 판의 왼 · 위 칸 번호(em 상자 원점에서 센 것). */
  left: number
  top: number
  width: number
  height: number
}
/** 한 판 위의 잉크(칸마다 0 · 1). */
export type Mask = Uint8Array

export interface Placed { strokes: readonly StrokeDataV2[]; box: BoxConfig }

/** 여러 자소를 같은 판에 칠한다. 판은 모두의 잉크 끝을 덮는다. 잉크가 하나도 없으면 null. */
export function rasterize(parts: readonly Placed[], weight: number, cap: StrokeLinecap, cells: number): { raster: Raster; masks: Mask[] } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const part of parts) {
    const extent = inkExtent(part.strokes, part.box, weight, cap)
    if (!extent) continue
    minX = Math.min(minX, extent.min.x); minY = Math.min(minY, extent.min.y)
    maxX = Math.max(maxX, extent.max.x); maxY = Math.max(maxY, extent.max.y)
  }
  if (!Number.isFinite(minX)) return null
  const left = Math.floor(minX * cells) - MARGIN, top = Math.floor(minY * cells) - MARGIN
  const raster: Raster = { cells, left, top, width: Math.ceil(maxX * cells) + MARGIN - left, height: Math.ceil(maxY * cells) + MARGIN - top }
  const masks = parts.map((part) => paint(raster, part.strokes, part.box, weight, cap))
  return { raster, masks }
}

/** 칸 가운데 좌표(em). */
const centerOf = (raster: Raster, column: number, row: number): Point => ({ x: (raster.left + column + HALF) / raster.cells, y: (raster.top + row + HALF) / raster.cells })

/** 꼴 하나(볼록)의 둘레 상자 안 칸들 중 `inside`인 칸을 칠한다. */
function fill(raster: Raster, mask: Mask, corners: readonly Point[], inside: (point: Point) => boolean) {
  const xs = corners.map((point) => point.x), ys = corners.map((point) => point.y)
  const c0 = Math.max(0, Math.floor(Math.min(...xs) * raster.cells) - raster.left - 1), c1 = Math.min(raster.width - 1, Math.ceil(Math.max(...xs) * raster.cells) - raster.left + 1)
  const r0 = Math.max(0, Math.floor(Math.min(...ys) * raster.cells) - raster.top - 1), r1 = Math.min(raster.height - 1, Math.ceil(Math.max(...ys) * raster.cells) - raster.top + 1)
  for (let row = r0; row <= r1; row += 1) for (let column = c0; column <= c1; column += 1) {
    const at = row * raster.width + column
    if (!mask[at] && inside(centerOf(raster, column, row))) mask[at] = 1
  }
}
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
function triangle(raster: Raster, mask: Mask, a: Point, b: Point, c: Point) {
  fill(raster, mask, [a, b, c], (p) => {
    const one = cross(a, b, p), two = cross(b, c, p), three = cross(c, a, p)
    return (one >= 0 && two >= 0 && three >= 0) || (one <= 0 && two <= 0 && three <= 0)
  })
}

function paint(raster: Raster, strokes: readonly StrokeDataV2[], box: BoxConfig, weight: number, cap: StrokeLinecap): Mask {
  const mask: Mask = new Uint8Array(raster.width * raster.height)
  for (const stroke of strokes) {
    const reach = stroke.thickness * weight * HALF
    if (!(reach > 0)) continue
    const end = stroke.closed ? 'butt' : stroke.linecap ?? cap
    const line: Point[] = []
    for (const piece of centerline(stroke, box)) for (const { at } of piece) {
      const last = line[line.length - 1]
      if (!last || last.x !== at.x || last.y !== at.y) line.push(at)
    }
    if (stroke.closed && line.length > 1) line.push(line[0])
    if (line.length === 1) line.push(line[0])
    const segments = line.slice(1).map((to, index) => ({ from: line[index], to }))
    const direction = ({ from, to }: { from: Point; to: Point }) => { const length = Math.hypot(to.x - from.x, to.y - from.y); return length ? { x: (to.x - from.x) / length, y: (to.y - from.y) / length, length } : null }
    segments.forEach((segment, index) => {
      const along = direction(segment)
      if (!along) return
      const normal = { x: -along.y, y: along.x }
      const back = end === 'square' && index === 0 ? reach : 0
      const ahead = end === 'square' && index === segments.length - 1 ? reach : 0
      const start = { x: segment.from.x - along.x * back, y: segment.from.y - along.y * back }
      const span = along.length + back + ahead
      const corners = [-1, 1].flatMap((side) => [start, { x: start.x + along.x * span, y: start.y + along.y * span }].map((p) => ({ x: p.x + normal.x * reach * side, y: p.y + normal.y * reach * side })))
      fill(raster, mask, corners, (p) => {
        const t = (p.x - start.x) * along.x + (p.y - start.y) * along.y
        const off = (p.x - start.x) * normal.x + (p.y - start.y) * normal.y
        return t >= 0 && t <= span && Math.abs(off) <= reach
      })
    })
    // 꺾인 곳: 앞 구간과 뒤 구간의 바깥 모서리를 잇는 세모(깎인 이음).
    const joints = stroke.closed ? segments.length : segments.length - 1
    for (let index = 0; index < joints; index += 1) {
      const before = direction(segments[index]), after = direction(segments[(index + 1) % segments.length])
      if (!before || !after) continue
      const at = segments[index].to
      for (const side of [-1, 1]) triangle(raster, mask, at, { x: at.x - before.y * reach * side, y: at.y + before.x * reach * side }, { x: at.x - after.y * reach * side, y: at.y + after.x * reach * side })
    }
    if (end === 'round') for (const at of [line[0], line[line.length - 1]]) {
      fill(raster, mask, [{ x: at.x - reach, y: at.y - reach }, { x: at.x + reach, y: at.y + reach }], (p) => Math.hypot(p.x - at.x, p.y - at.y) <= reach)
    }
  }
  return mask
}

/** 잉크가 든 칸의 끝(칸 번호, 오른 · 아래는 끝 칸 + 1). 잉크가 없으면 null. */
export function maskBox(raster: Raster, mask: Mask): { left: number; right: number; top: number; bottom: number } | null {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (let row = 0; row < raster.height; row += 1) for (let column = 0; column < raster.width; column += 1) {
    if (!mask[row * raster.width + column]) continue
    left = Math.min(left, column); right = Math.max(right, column + 1); top = Math.min(top, row); bottom = Math.max(bottom, row + 1)
  }
  return Number.isFinite(left) ? { left, right, top, bottom } : null
}

/** 잉크 무게중심(칸 번호 단위, 칸 가운데를 잰다). */
export function maskCentroid(raster: Raster, mask: Mask): { x: number; y: number } | null {
  let count = 0, x = 0, y = 0
  for (let row = 0; row < raster.height; row += 1) for (let column = 0; column < raster.width; column += 1) {
    if (!mask[row * raster.width + column]) continue
    count += 1; x += column + HALF; y += row + HALF
  }
  return count ? { x: x / count, y: y / count } : null
}

/** 두 판을 합친다(같은 판 위). */
export const union = (...masks: Mask[]): Mask => masks.reduce((out, mask) => out.map((value, at) => value | mask[at]) as Mask, new Uint8Array(masks[0].length))
/** `mask`에서 `cut`을 뺀다. */
export const minus = (mask: Mask, cut: Mask): Mask => mask.map((value, at) => value & (1 - cut[at])) as Mask

/** 칸 번호 → em(판의 원점을 더한다). */
export const columnToEm = (raster: Raster, column: number) => (raster.left + column) / raster.cells
export const rowToEm = (raster: Raster, row: number) => (raster.top + row) / raster.cells
