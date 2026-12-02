import { describe, expect, it } from 'vitest'
import { brushInkGroupsToMergedSvgPaths, brushInkGroupsToSvgPaths } from './brushGeometry'
import type { BrushInkGroup } from './brushGeometry'

const square = (x: number, clockwise: boolean): BrushInkGroup => {
  const ring = [{ x, y: 0 }, { x: x + 0.1, y: 0 }, { x: x + 0.1, y: 0.1 }, { x, y: 0.1 }]
  return [clockwise ? ring : [...ring].reverse()]
}
const signedArea = (d: string) => {
  const nums = d.replace(/[MLZ]/g, ' ').trim().split(/\s+/).map(Number)
  let area = 0
  for (let i = 0; i < nums.length; i += 2) {
    const j = (i + 2) % nums.length
    area += nums[i] * nums[j + 1] - nums[j] * nums[i + 1]
  }
  return area
}

describe('구불구불한 획 조각 합치기', () => {
  it('묶음이 적으면 예전 path 그대로(evenodd)', () => {
    const groups = [square(0, true), square(0.2, false)]
    expect(brushInkGroupsToMergedSvgPaths(groups, 100)).toEqual(brushInkGroupsToSvgPaths(groups, 100).map((d) => ({ d, fillRule: 'evenodd' })))
  })

  it('조각이 많으면 한 path로 모으고 모두 같은 방향으로 돌려 nonzero로 칠한다', () => {
    const groups = Array.from({ length: 20 }, (_, index) => square(index * 0.05, index % 2 === 0))
    const paths = brushInkGroupsToMergedSvgPaths(groups, 100)
    expect(paths).toHaveLength(1)
    expect(paths[0].fillRule).toBe('nonzero')
    const rings = paths[0].d.split('Z').filter(Boolean)
    expect(rings).toHaveLength(20)
    const signs = new Set(rings.map((ring) => Math.sign(signedArea(ring))))
    expect(signs.size).toBe(1)
  })

  it('구멍 있는 묶음은 따로 evenodd로 남긴다', () => {
    const holed: BrushInkGroup = [square(0, true)[0], square(0.02, true)[0]]
    const groups = [...Array.from({ length: 10 }, (_, index) => square(index * 0.2, true)), holed]
    const paths = brushInkGroupsToMergedSvgPaths(groups, 100)
    expect(paths.map((path) => path.fillRule)).toEqual(['nonzero', 'evenodd'])
    expect(paths[1].d).toBe(brushInkGroupsToSvgPaths([holed], 100)[0])
  })
})
