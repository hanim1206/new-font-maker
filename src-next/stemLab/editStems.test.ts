import { describe, expect, it } from 'vitest'
import type { Stem } from '../stemEngine/types'
import { applyEdits } from './editStems'

const line = (x0: number, y0: number, x1: number, y1: number): [number, number][] => Array.from({ length: 5 }, (_, i) => [x0 + ((x1 - x0) * i) / 4, y0 + ((y1 - y0) * i) / 4])
// ㅗ: 보(0) 위에 짧은기둥(1)이 맺음으로 닿음
const O: Stem[] = [
  { closed: false, n: 0, tag: 'JU_H0', name: '보', points: line(0.2, 0.6, 0.8, 0.6), thickness: 0.05, cap: [0, 0], rel: { head: null, tail: null } },
  { closed: false, n: 1, tag: 'JU_H0', name: '짧은기둥', points: line(0.5, 0.4, 0.5, 0.6), thickness: 0.05, cap: [0, 0], rel: { head: null, tail: 0 } },
]

describe('판에서 줄기 고치기', () => {
  it('닿은 끝은 상대 줄기를 따라 미끄러지고 열린 끝은 그대로 옮는다', () => {
    const [, s] = applyEdits(O, { 1: { dx: 0.1, dy: -0.05, k: 1 } })
    expect(s.points[0][0]).toBeCloseTo(0.6); expect(s.points[0][1]).toBeCloseTo(0.35)
    expect(s.points[4][0]).toBeCloseTo(0.6); expect(s.points[4][1]).toBeCloseTo(0.6)
  })
  it('고친 줄기에 닿아 있던 끝은 같이 따라간다', () => {
    const [b, s] = applyEdits(O, { 0: { dx: 0, dy: 0.1, k: 1.5 } })
    expect(b.points[2][1]).toBeCloseTo(0.7)
    expect((b as { thickness: number }).thickness).toBeCloseTo(0.075)
    expect(s.points[4][1]).toBeCloseTo(0.7)
    expect(s.points[0][1]).toBeCloseTo(0.4)
  })
})
