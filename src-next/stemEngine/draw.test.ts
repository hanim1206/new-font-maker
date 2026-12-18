import { describe, expect, it } from 'vitest'
import { drawStems } from './draw'
import { stemsFromP1 } from './fromP1'
import type { MultiPolygon } from '../../src/services/polygonBoolean'

const area = (mp: MultiPolygon) =>
  mp.reduce((s, poly) => s + poly.reduce((t, ring, i) => {
    let a = 0
    for (let k = 0; k < ring.length - 1; k += 1) a += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
    return t + (i === 0 ? 1 : -1) * Math.abs(a / 2)
  }, 0), 0)

const line = (x0: number, y0: number, x1: number, y1: number): [number, number][] =>
  Array.from({ length: 9 }, (_, i) => [x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8])

describe('줄기 엔진 그리기', () => {
  it('열린 끝 가로줄기는 길이 × 두께 + 끝 내밈만큼 칠한다', () => {
    const { ink } = drawStems(stemsFromP1([{ n: 0, tag: 'CH0', nm: '가로줄기', closed: false, P: line(100, 200, 500, 200), t: 40, cap: [10, 0], rel: { 머리: null, 맺음: null } }]))
    expect(area(ink)).toBeCloseTo(((400 + 10) * 40) / 1e6, 6)
  })

  it('ㄱ 꺾임: 이어진 끝은 상대 반 두께만큼 내밀어 모서리를 채운다', () => {
    const { ink, perStem } = drawStems(stemsFromP1([
      { n: 0, tag: 'CH0', nm: '가로줄기', closed: false, P: line(100, 200, 500, 200), t: 40, cap: [0, 0], rel: { 머리: null, 맺음: 1 } },
      { n: 1, tag: 'CH0', nm: '세로줄기', closed: false, P: line(500, 200, 500, 600), t: 40, cap: [0, 0], rel: { 머리: 0, 맺음: null } },
    ]))
    expect(perStem.size).toBe(2)
    // 가로 x 100–520 · 세로 y 180–600 두 네모(각 420 × 40)가 모서리 40 × 40에서 겹친다 → 바깥 모서리가 빈틈 없이 찬 ㄱ
    expect(area(ink)).toBeCloseTo((420 * 40 * 2 - 40 * 40) / 1e6, 6)
  })

  it('고리는 타원 붓 두께 둘(가로 · 세로)로 속공간이 남는다', () => {
    const P = Array.from({ length: 16 }, (_, i): [number, number] => [500 + 200 * Math.cos((2 * Math.PI * i) / 16), 500 + 150 * Math.sin((2 * Math.PI * i) / 16)])
    const { ink } = drawStems(stemsFromP1([{ n: 0, tag: 'JO0', nm: '둥근줄기', closed: true, P, t: P.map(() => 50), tt: [60, 40] }]))
    expect(ink).toHaveLength(1)
    expect(ink[0]).toHaveLength(2)
  })
  it('삐침 머리 두께(ht · kn): 꺾임 점까지는 ht, 그 뒤는 t로 칠한다', () => {
    const base = { n: 0, tag: 'CH0', nm: '삐침', closed: false as const, P: line(100, 200, 500, 200), t: 40, cap: [0, 0] as [number, number], rel: { 머리: null, 맺음: null } }
    const a = area(drawStems(stemsFromP1([base])).ink)
    const b = area(drawStems(stemsFromP1([{ ...base, kn: 4, ht: 60 }])).ink)
    // 앞 절반(200u)이 20u 더 두꺼움 → 약 200 × 20 = 4,000u² 늘어남
    expect((b - a) * 1e6).toBeGreaterThan(3000)
    expect((b - a) * 1e6).toBeLessThan(5000)
  })
})
