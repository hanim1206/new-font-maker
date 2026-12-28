import { describe, expect, it } from 'vitest'
import { bendStems, kindOf } from './bend'
import type { OpenStem, RingStem } from './types'

const pillar: OpenStem = { closed: false, n: 0, tag: '', name: '기둥', points: Array.from({ length: 9 }, (_, i) => [0.6, 0.1 + i * 0.1] as [number, number]), thickness: 0.05, cap: [0, 0], rel: { head: null, tail: null } }
const bow: OpenStem = { ...pillar, n: 1, name: '가로줄기' }

describe('그은 휨 입히기', () => {
  it('곧게 그으면 그대로, 휘게 그으면 끝은 두고 가운데만 휜다', () => {
    const straight = bendStems([pillar], { vertical: { shape: [{ t: 0, r: 0 }, { t: 1, r: 0.2 }] } })[0] as OpenStem
    straight.points.forEach((p, i) => { expect(p[0]).toBeCloseTo(pillar.points[i][0], 6); expect(p[1]).toBeCloseTo(pillar.points[i][1], 6) })
    const bent = bendStems([pillar], { vertical: { shape: [{ t: 0, r: 0 }, { t: 0.5, r: 0.1 }, { t: 1, r: 0 }] } })[0] as OpenStem
    expect(bent.points[0][0]).toBeCloseTo(0.6, 6)
    expect(bent.points[8][0]).toBeCloseTo(0.6, 6)
    // 길이 0.8 × 0.1 = 0.08, 긋기 판과 같은 쪽(r > 0 = 화면 오른쪽으로 그음)
    expect(bent.points[4][0]).toBeCloseTo(0.6 + 0.08, 6)
  })

  it('사전 이름이 아닌 줄기도 방향 · 길이로 골라 입힌다(세로로 선 긴 가로줄기 이름 → 기둥 휨)', () => {
    const out = bendStems([bow], { vertical: { shape: [{ t: 0, r: 0 }, { t: 0.5, r: 0.1 }, { t: 1, r: 0 }] } })[0] as OpenStem
    expect(out.points[4][0]).toBeCloseTo(0.68, 6)
    expect(kindOf({ ...bow, points: [[0.2, 0.5], [0.4, 0.5]] }).kind).toBe('horizontal')
    expect(kindOf({ ...bow, points: [[0.1, 0.5], [0.9, 0.5]] }).kind).toBe('longHorizontal')
    expect(kindOf({ ...bow, points: [[0.5, 0.4], [0.5, 0.6]] }).kind).toBe('shortVertical')
    expect(kindOf({ ...bow, name: '내림', points: [[0.5, 0.4], [0.7, 0.6]] })).toEqual({ kind: 'diagonal', mirror: true })
  })

  it('동그라미는 반지름 몫만 0.85~1.15 안에서 곱한다', () => {
    const ring: RingStem = { closed: true, n: 2, tag: '', name: '둥근줄기', points: Array.from({ length: 16 }, (_, i) => [0.5 + 0.2 * Math.cos(i * Math.PI / 8), 0.5 + 0.1 * Math.sin(i * Math.PI / 8)] as [number, number]), thickness: Array(16).fill(0.04) }
    const loop = Array.from({ length: 8 }, (_, i) => ({ x: 0.5 + 0.5 * Math.cos(i * Math.PI / 4), y: 0.5 + 0.5 * Math.sin(i * Math.PI / 4) }))
    const out = bendStems([ring], { circle: { loop } })[0] as RingStem
    out.points.forEach((p) => {
      const k = Math.hypot((p[0] - 0.5) / 0.2, (p[1] - 0.5) / 0.1)
      expect(k).toBeGreaterThan(0.84); expect(k).toBeLessThan(1.16)
    })
  })
})

describe('닿은 줄기 따라가기', () => {
  it('휜 기둥에 머리가 닿은 곁줄기는 닿은 자리가 옮겨진 만큼 통째로 옮겨진다', () => {
    const arm: OpenStem = { ...pillar, n: 5, name: '가로줄기', points: [[0.6, 0.5], [0.7, 0.5], [0.8, 0.5]], rel: { head: 0, tail: null } }
    const [p, a] = bendStems([pillar, arm], { vertical: { shape: [{ t: 0, r: 0 }, { t: 0.5, r: 0.1 }, { t: 1, r: 0 }] } }) as OpenStem[]
    expect(a.points[0][0]).toBeCloseTo(p.points[4][0], 6)
    expect(a.points[2][0] - a.points[0][0]).toBeCloseTo(0.2, 6)
  })
})
