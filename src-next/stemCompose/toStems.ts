import type { Stem } from '../stemEngine/types'
import type { Composed } from './types'

/** 폰트 꼴 칸 → em: 글자 높이 · 잉크 윗선(em). 왼쪽 여백은 폰트로 뽑을 때 넣는다 */
export interface Frame { height: number; top: number }
export const FRAME: Frame = { height: 0.84, top: 0.06 }

/** 세운 글자 → 줄기 엔진 입력. 끝 점이 곧 잉크 끝이라 내밈은 0 */
export function toStems(g: Composed, unitHeight: number, frame: Frame = FRAME): Stem[] {
  const k = frame.height / unitHeight
  return g.strokes.map(({ tag, stroke: s }, n): Stem => {
    const points = s.points.map(([x, y]): [number, number] => [x * k, frame.top + y * k])
    if (s.closed) return { closed: true, n, tag, name: s.name, points, thickness: s.widths.map((w) => w * k) }
    const flat = s.widths.every((w) => Math.abs(w - s.widths[0]) < 1e-9)
    return { closed: false, n, tag, name: s.name, points, thickness: s.widths[s.widths.length >> 1] * k, ...(flat ? {} : { widths: s.widths.map((w) => w * k) }), cap: [0, 0], rel: { head: null, tail: null } }
  })
}
