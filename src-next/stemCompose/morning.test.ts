import { describe, expect, it } from 'vitest'
import { composeMorning } from './hangRules'
import { MORNING_VALUES as M } from './morning'

const all = Array.from({ length: 11172 }, (_, i) => composeMorning(String.fromCharCode(0xac00 + i)))
const box = (c: string, t?: string) => { const ys = composeMorning(c).strokes.filter((x) => !t || x.tag === t).flatMap(({ stroke: s }) => s.points.map((p) => p[1])); return [Math.min(...ys), Math.max(...ys)] }

describe('모닝스페셜 세우기', () => {
  it('11,172자 모두 줄기가 나오고 점 · 굵기가 멀쩡하다', () => {
    const bad = all.filter((g) => !g.strokes.length || g.strokes.some(({ stroke: s }) => s.points.length < 2 || s.points.flat().some((v) => !Number.isFinite(v)) || s.widths.some((w) => !(w > 0))))
    expect(bad.map((g) => g.char)).toEqual([])
  })
  it('받침이 있으면 글자 키가 아래로 자란다(303 → 397)', () => {
    for (const c of '모페고아') expect(Math.abs(box(c)[1] - M.height), c).toBeLessThan(16)
    for (const c of '닝셜강를') expect(box(c)[1], c).toBeGreaterThan(M.height + 60)
  })
  it('가로획은 어느 글자에서도 가늘어지지 않는다', () => {
    expect(all.filter((g) => Math.abs(g.t - M.bar) > 0.01).map((g) => g.char)).toEqual([])
  })
  it('너비는 네 종류, 세로획은 가장 넓은 글자에서 모자랄 때만 가늘어진다', () => {
    expect([...new Set(all.map((g) => g.width))].sort()).toEqual([251, 285, 327, 369])
    for (const g of all) if (g.v < M.stem) expect(g.width, g.char).toBe(369)
  })
  it('떨어진 짧은기둥과 받침 사이는 자소 사이 틈보다 좁다(정한 것 94)', () => {
    for (const c of '뚫눕붓') expect(box(c, 'JO0')[0] - box(c, 'JU0')[1], c).toBeLessThan(M.gap + 25)
  })
  it('받침 ㅅ은 눌려도 원본처럼 선다(가운데 길 너비가 높이의 1.6배를 넘지 않는다)', () => {
    for (const c of '붓옷꽃숫') {
      const xs = composeMorning(c).strokes.filter((x) => x.tag === 'JO0' && x.stroke.name !== '가로줄기').flatMap(({ stroke: s }) => s.points.map((q) => q[0])), [a, b] = box(c, 'JO0')
      expect((Math.max(...xs) - Math.min(...xs)) / (b - a), c).toBeLessThan(1.6)
    }
  })
})
