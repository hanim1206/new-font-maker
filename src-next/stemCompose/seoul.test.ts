import { describe, expect, it } from 'vitest'
import { drawStems } from '../stemEngine/draw'
import { composeSeoul } from './roomRules'
import { SEOUL_VALUES } from './seoul'
import { toStems } from './toStems'

const H = SEOUL_VALUES.height
const all = Array.from({ length: 11172 }, (_, i) => composeSeoul(String.fromCharCode(0xac00 + i)))

describe('서울력 세우기', () => {
  it('11,172자 모두 줄기가 나오고 점 · 굵기가 멀쩡하다', () => {
    const bad = all.filter((g) => !g.strokes.length || g.strokes.some(({ stroke: s }) => s.points.length < 2 || s.points.flat().some((v) => !Number.isFinite(v)) || s.widths.some((w) => !(w > 0))))
    expect(bad.map((g) => g.char)).toEqual([])
  })
  it('원본 여섯 자는 너비 · 가로획 · 세로획이 잰 값 그대로다', () => {
    for (const c of '서울력봄산책') expect([composeSeoul(c).width, composeSeoul(c).t, composeSeoul(c).v]).toEqual([487, 38.5, 118])
  })
  it('가로획은 38.5보다 굵어지지 않고, 자리가 모자란 글자에서만 조금 가늘어진다', () => {
    expect(composeSeoul('스').t).toBe(38.5)
    expect(all.every((g) => g.t <= 38.5 && g.t > 34)).toBe(true)
    expect(all.filter((g) => g.t < 38.4).length).toBeLessThan(80)
  })
  it('짧은기둥은 빽빽한 글자에서도 잰 높이를 지키고, 곁줄기는 비스듬한 ㄱ ㅋ 옆에서 더 길다', () => {
    const pillar = (c: string) => composeSeoul(c).strokes.filter(({ stroke: s }) => s.name === '기둥').map(({ stroke: s }) => s.points[s.points.length - 1][1] - s.points[0][1])[0]
    expect(pillar('뚫')).toBeGreaterThan(58)
    const branch = (c: string) => composeSeoul(c).strokes.filter(({ stroke: s }) => s.name === '곁줄기').map(({ stroke: s }) => s.points[s.points.length - 1][0] - s.points[0][0])[0]
    expect(branch('커')).toBeGreaterThan(branch('서') + 20)
  })
  it('떨어진 짧은기둥은 닿자 · 받침을 낮추지 않고 홀자와의 틈을 좁혀 길게 한다(정한 것 94)', () => {
    const box = (c: string, t: string) => { const ys = composeSeoul(c).strokes.filter((x) => x.tag === t).flatMap(({ stroke: s }) => s.points.map((p) => p[1])); return [Math.min(...ys), Math.max(...ys)] }
    for (const c of '뚫눕붓') {
      const [, bottom] = box(c, 'JU0'), [top] = box(c, 'JO0')
      expect(top - bottom, c).toBeLessThan(25 + 8)
    }
    expect(all.filter((g) => g.t < 38.4).length).toBe(30)
  })
  it('너비는 세 종류, 세로획은 가장 넓은 글자에서 모자랄 때만 가늘어진다', () => {
    expect([...new Set(all.map((g) => g.width))].sort()).toEqual([487, 537, 587])
    for (const g of all) if (g.v < 118) expect(g.width, g.char).toBe(587)
  })
  it('엔진 잉크가 글자 칸에 꼭 찬다(꼭지는 위로, ㅏ ㅑ 곁줄기는 오른쪽으로만 나감)', () => {
    for (const c of '서울력봄산책아르코좋은안녕훨뷁않') {
      const g = composeSeoul(c), pts = drawStems(toStems(g, H, { height: 1, top: 0 })).ink.flat(2).map(([x, y]) => [x * H, y * H])
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      expect(Math.min(...ys), c).toBeGreaterThan('책훨'.includes(c) ? -28 : -1.5)
      expect(Math.abs(Math.max(...ys) - H), c).toBeLessThan(2)
      expect(Math.abs(Math.min(...xs)), c).toBeLessThan(2)
      expect(Math.max(...xs), c).toBeLessThan(g.width + ('산아안않'.includes(c) ? 36 : 2))
    }
  })
})
