import type { StrokeRenderStyle } from '../types'
import { centerlineInkGroups, type CenterlineInkInput } from './finalGlyphInk'

/** 잉크를 잴 붓(스타일이 없을 때). 화면 기본 붓과 같다. */
export const INK_MEASURE_STYLE: StrokeRenderStyle = { mode: 'brush', brush: { tip: 'round', aspectRatio: 1, angle: 0 } }
const INK_BOUND_EPSILON = 0.000001

/**
 * 자소 하나(중심선 묶음)의 그린 잉크가 가로 한계 밖이면 안으로 들일 가로 이동량. 넘치지 않으면 0.
 * 둘 다 넘치면(폭이 한계보다 넓음) 양쪽 넘침을 같게. 그리기(`resolveGlyphInkPrimitives`의 안 나 마무리)와
 * 편집 겨냥 칸(`getRenderedStrokeTargets`)이 같이 써서 겨냥 칸 = 그린 칸이 된다.
 */
export function inkInsideShiftOf(
  primitives: readonly CenterlineInkInput[],
  bounds: { min: number; max: number },
  style: StrokeRenderStyle = INK_MEASURE_STYLE,
): number {
  let min = Infinity
  let max = -Infinity
  for (const primitive of primitives) {
    const made = centerlineInkGroups(primitive, style)
    if (!made.ok) continue
    for (const group of made.groups) for (const contour of group) for (const point of contour) {
      if (point.x < min) min = point.x
      if (point.x > max) max = point.x
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 0
  const left = bounds.min - min
  const right = max - bounds.max
  return left > INK_BOUND_EPSILON && right > INK_BOUND_EPSILON
    ? (left - right) / 2
    : left > INK_BOUND_EPSILON ? left : right > INK_BOUND_EPSILON ? -right : 0
}
