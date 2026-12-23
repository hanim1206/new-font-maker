import { describe, expect, it } from 'vitest'
import { ANNYEONG_VALUES as A } from './annyeong'
import { composeAnnyeong } from './loopRules'

const all = Array.from({ length: 11172 }, (_, i) => composeAnnyeong(String.fromCharCode(0xac00 + i)))
const ys = (c: string, tag: string, name?: string) => composeAnnyeong(c).strokes.filter((x) => x.tag === tag && (!name || x.stroke.name === name)).flatMap(({ stroke: s }) => s.points.map((p) => p[1]))

describe('좋은안녕 세우기', () => {
  it('11,172자 모두 줄기가 나오고 점 · 굵기가 멀쩡하다', () => {
    const bad = all.filter((g) => !g.strokes.length || g.strokes.some(({ stroke: s }) => s.points.length < 2 || s.points.flat().some((v) => !Number.isFinite(v)) || s.widths.some((w) => !(w > 0))))
    expect(bad.map((g) => g.char)).toEqual([])
  })
  it('굵기는 하나, 어느 글자에서도 가늘어지지 않는다', () => {
    expect(all.filter((g) => g.strokes.some(({ stroke: s }) => s.widths.some((w) => Math.abs(w - A.stem) > 0.01))).map((g) => g.char)).toEqual([])
  })
  it('너비는 네 종류', () => { expect([...new Set(all.map((g) => g.width))].sort()).toEqual([325, 360, 400, 445]) })
  it('은: ㅇ 밑줄이 보에 겹쳐 눕는다', () => { expect(Math.max(...ys('은', 'CH0'))).toBeCloseTo(ys('은', 'JU0', '보')[0], 0) })
  it('굿: ㅜ 기둥이 받침 ㅅ의 기둥이 된다', () => {
    expect(ys('굿', 'JU0', '기둥')).toEqual([])
    expect(Math.min(...ys('굿', 'JO0'))).toBeLessThanOrEqual(ys('굿', 'JU0', '보')[0] + 1)
  })
  it('녕: 받침 ㅇ이 ㄴ · ㄷ 그릇에서 이어지고, 다른 닿자에서는 떨어진다', () => {
    for (const c of '녕당') expect(Math.min(...ys(c, 'JO0')), c).toBeLessThan(Math.max(...ys(c, 'CH0')) + 2)
    for (const c of '강랑') expect(Math.min(...ys(c, 'JO0')), c).toBeGreaterThan(Math.max(...ys(c, 'CH0')) + A.stem * 0.6)
  })
})
