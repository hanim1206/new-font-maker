import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Stem } from '../stemEngine/types'
import { choOf, familyOf, reaches, rolesOf, spreadEdits } from './family'
import { applyWaist } from './waist'

// 실제 뼈대(굵기 400)로 본다. data.ts의 풀기와 같은 꼴
const file = JSON.parse(readFileSync(new URL('./data/avg-400.json', import.meta.url), 'utf8')) as { nm: string[]; tg: string[]; g: Record<string, unknown[][]> }
const glyph = (char: string): Stem[] => file.g[char].map((s) => {
  const flat = s[2] as number[], points: [number, number][] = []
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i] / 1000, flat[i + 1] / 1000])
  if (Array.isArray(s[3])) return { closed: true, n: s[0] as number, tag: file.tg[s[5] as number], name: file.nm[s[1] as number], points, thickness: (s[3] as number[]).map((v) => v / 1000) }
  return { closed: false, n: s[0] as number, tag: file.tg[s[8] as number], name: file.nm[s[1] as number], points, thickness: (s[3] as number) / 1000, cap: [0, 0], rel: { head: s[6] as number | null, tail: s[7] as number | null } }
})
const names = (stems: Stem[], edits: Record<number, unknown>) => Object.keys(edits).map((n) => { const s = stems.find((x) => x.n === Number(n))!; return `${s.tag}:${s.name}` }).sort()

describe('닿자 가족 범위', () => {
  it('첫닿자와 가족을 안다', () => {
    expect(choOf('가')).toBe('ㄱ')
    expect(choOf('A')).toBeNull()
    expect(familyOf('ㅋ')).toEqual(['ㄱ', 'ㄲ', 'ㅋ'])
  })
  it('범위마다 먹는 글자가 다르다', () => {
    expect(reaches('가', '고', 'glyph')).toBe(false)
    expect(reaches('가', '고', 'same')).toBe(true)
    expect(reaches('가', '카', 'same')).toBe(false)
    expect(reaches('가', '카', 'family')).toBe(true)
    expect(reaches('가', '나', 'family')).toBe(false)
  })
  it('가의 ㄱ 가로줄기 고침이 고 · 카 · 까의 같은 몫 줄기로 간다(덧줄기 · 홀자 · 받침은 그대로)', () => {
    const ga = glyph('가'), top = ga.find((s) => s.tag === 'CH0' && s.name === '가로줄기')!
    const edits = { [top.n]: { dx: 0, dy: 0.02, k: 1 } }
    expect(names(glyph('고'), spreadEdits('가', ga, edits, '고', glyph('고'), 'same'))).toEqual(['CH0:가로줄기'])
    expect(names(glyph('카'), spreadEdits('가', ga, edits, '카', glyph('카'), 'family'))).toEqual(['CH0:가로줄기'])
    expect(names(glyph('까'), spreadEdits('가', ga, edits, '까', glyph('까'), 'family'))).toEqual(['CH0:가로줄기', 'CH1:가로줄기'])
    expect(names(glyph('각'), spreadEdits('가', ga, edits, '각', glyph('각'), 'same'))).toEqual(['CH0:가로줄기'])
    expect(spreadEdits('가', ga, edits, '카', glyph('카'), 'same')).toEqual({})
  })
  it('가의 삐침 고침은 고에서 꺾여 내려오는 세로줄기로 간다', () => {
    const ga = glyph('가'), fall = ga.find((s) => s.name === '삐침')!
    const go = glyph('고')
    expect(names(go, spreadEdits('가', ga, { [fall.n]: { dx: 0.01, dy: 0, k: 1.2 } }, '고', go, 'same'))).toEqual(['CH0:세로줄기'])
  })
  it('옮김 거리는 닿자 크기 비로 줄인다', () => {
    const ga = glyph('가'), top = ga.find((s) => s.tag === 'CH0' && s.name === '가로줄기')!
    const kka = glyph('까'), got = spreadEdits('가', ga, { [top.n]: { dx: 0.04, dy: 0, k: 1 } }, '까', kka, 'family')
    for (const e of Object.values(got)) expect(Math.abs(e.dx)).toBeLessThan(0.04)
  })
  it('가족마다 같이 바뀌는 줄기 몫이 잡힌다', () => {
    expect([...rolesOf(glyph('다'), 'CH0', 'ㄴ').values()].sort()).toEqual(['floor', 'post'])
    expect([...rolesOf(glyph('바'), 'CH0', 'ㅁ').values()].sort()).toEqual(['floor', 'left', 'right'])
    expect([...rolesOf(glyph('자'), 'CH0', 'ㅅ').values()].sort()).toEqual(['left', 'right'])
    expect([...rolesOf(glyph('하'), 'CH0', 'ㅇ').values()]).toEqual(['ring'])
  })
})

describe('무게 중심', () => {
  const ys = (stems: Stem[], pick: (s: Stem) => boolean) => stems.filter(pick).flatMap((s) => s.points.map((p) => p[1]))
  it('0이면 그대로', () => { const ga = glyph('가'); expect(applyWaist(ga, 0)).toBe(ga) })
  it('가: 곁줄기와 첫닿자 밑이 내려가고 기둥 · 첫닿자 위 끝은 그대로', () => {
    const ga = glyph('가'), out = applyWaist(ga, 0.03)
    const side = (s: Stem) => s.name === '곁줄기', post = (s: Stem) => s.name === '기둥', ch = (s: Stem) => s.tag === 'CH0'
    expect(Math.min(...ys(out, side)) - Math.min(...ys(ga, side))).toBeCloseTo(0.03, 3)
    expect(ys(out, post)).toEqual(ys(ga, post))
    expect(Math.min(...ys(out, ch))).toBeCloseTo(Math.min(...ys(ga, ch)), 6)
    expect(Math.max(...ys(out, ch)) - Math.max(...ys(ga, ch))).toBeCloseTo(0.03, 6)
  })
  it('녹: 보가 올라가고 받침 아래 끝 · 첫닿자 위 끝은 그대로', () => {
    const gok = glyph('녹'), out = applyWaist(gok, -0.03)
    const beam = (s: Stem) => s.name === '보', jo = (s: Stem) => s.tag.startsWith('JO'), ch = (s: Stem) => s.tag === 'CH0'
    expect(Math.min(...ys(out, beam)) - Math.min(...ys(gok, beam))).toBeCloseTo(-0.03, 6)
    expect(Math.max(...ys(out, jo))).toBeCloseTo(Math.max(...ys(gok, jo)), 6)
    expect(Math.min(...ys(out, jo)) - Math.min(...ys(gok, jo))).toBeCloseTo(-0.03, 6)
    expect(Math.min(...ys(out, ch))).toBeCloseTo(Math.min(...ys(gok, ch)), 6)
  })
  it('구: 아래로 내려가는 짧은기둥은 아래 끝이 그대로', () => {
    const gu = glyph('구'), out = applyWaist(gu, 0.03)
    const stub = (s: Stem) => s.name === '짧은기둥'
    expect(Math.max(...ys(out, stub))).toBeCloseTo(Math.max(...ys(gu, stub)), 6)
  })
})
