import { describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType } from '../../src/types'
import { GAP_MIN, RECIPE, compose, measureGap, nearest, nearestPoint } from './index'
import type { GapMinRow, Recipe } from './index'
import type { Raster } from './inkRaster'
import { contactCountsOf, minimumTable, useMinimumSet } from './gapMin'
import gapData from './data/gapMin-c040.json'

/** 틈 최소값(꺼 둔 단계, 재기만). 최소값은 자료 파일(정본 C040) 값을 읽어 쓴다. */
const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'gapMin' ? { ...step, enabled: true } : step)) }
const CELL = 1 / GAP_MIN.cellsPerEm

const CHO = Object.keys(baseJamos.choseong), JUNG = Object.keys(baseJamos.jungseong), JONG = Object.keys(baseJamos.jongseong)
const BELOW = [8, 12, 13, 17, 18]
function syllable(char: string): DecomposedSyllable {
  const order = char.codePointAt(0)! - 0xac00
  const first = Math.floor(order / 588), vowel = Math.floor(order / 28) % 21, final = order % 28
  const jung = (baseJamos.jungseong as unknown as Record<string, JamoData>)[JUNG[vowel]]
  const kind = jung.horizontalStrokes && jung.verticalStrokes ? 'mixed' : BELOW.includes(vowel) ? 'horizontal' : 'vertical'
  return {
    char,
    choseong: (baseJamos.choseong as unknown as Record<string, JamoData>)[CHO[first]],
    jungseong: jung,
    jongseong: final ? (baseJamos.jongseong as unknown as Record<string, JamoData>)[JONG[final - 1]] : null,
    layoutType: `choseong-jungseong-${kind}${final ? '-jongseong' : ''}` as LayoutType,
  }
}
const rowOf = (out: ReturnType<typeof compose>) => out.trace.find((row) => row.id === 'gapMin')!.detail[0] as GapMinRow

describe('가장 가까운 잉크 거리', () => {
  it('칸 가운데끼리 잰 거리(3 · 4 · 5)', () => {
    const raster: Raster = { cells: GAP_MIN.cellsPerEm, left: 0, top: 0, width: 10, height: 10 }
    const from = new Uint8Array(100), to = new Uint8Array(100)
    from[1 * 10 + 1] = 1; to[5 * 10 + 4] = 1
    expect(nearest(raster, from, to)).toBeCloseTo(5, 9)
    to[1 * 10 + 2] = 1
    expect(nearest(raster, from, to)).toBeCloseTo(1, 9)
    to[1 * 10 + 1] = 1
    expect(nearest(raster, from, to)).toBe(0)
  })
})

describe('틈 최소값(꺼 둠, 재기만)', () => {
  it('차림표에서 꺼져 있고, 꺼 두면 칸이 켜기 전과 같다', () => {
    const step = RECIPE.steps.find((row) => row.id === 'gapMin')!
    expect([step.status, step.enabled, step.data?.label]).toEqual(['ready', false, 'canon'])
    for (const char of ['가', '괘', '구', '빼']) {
      const off = compose({ syllable: syllable(char), weight: 1, weightClass: 400 })
      const on = compose({ syllable: syllable(char), weight: 1, weightClass: 400 }, ON)
      expect(off.trace.find((row) => row.id === 'gapMin')!.status).toBe('off')
      expect(on.trace.find((row) => row.id === 'gapMin')!.status).toBe('applied')
      expect(on.boxes).toEqual(off.boxes)
      expect(on.seats).toEqual(off.seats)
      expect(on.trace.find((row) => row.id === 'gapMin')!.moved).toEqual([])
    }
  })

  it('정본 최소값은 400 · 900뿐이고, 그 밖 굵기는 재기만 한다', () => {
    expect(GAP_MIN.minimumPx['400']).toEqual({ closed: 11, half: 11, open: 11 })
    expect(GAP_MIN.minimumPx['900']).toEqual({ closed: 6, half: 4, open: 3.4 })
    const row = rowOf(compose({ syllable: syllable('가'), weight: 1, weightClass: 500 }, ON))
    expect([row.minimumPx, row.below]).toEqual([null, false])
  })

  it('최소값 판: 자료 기본은 null(옛 값 그대로), c040-a는 900 트임만 2로 덮고 맞닿음은 안 세며, 바꿔 끼우면 재는 값이 그 판을 따른다', () => {
    expect(gapData.minimumSet).toBeNull()
    expect(minimumTable(null)).toEqual(gapData.minimumPx)
    expect(minimumTable('c040-a')['900']).toEqual({ closed: 6, half: 4, open: 2 })
    expect(minimumTable('c040-a')['400']).toEqual(gapData.minimumPx['400'])
    expect(() => minimumTable('없는 판')).toThrow()
    // 이슈 #90 갈래: c040-a = 맞닿음 안 셈, c040-a-contact · c040-b = 셈, 기본 = 셈(R46).
    expect([contactCountsOf(null), contactCountsOf('c040-a'), contactCountsOf('c040-a-contact'), contactCountsOf('c040-b')]).toEqual([true, false, true, true])
    expect(minimumTable('c040-a-contact')['900']).toEqual({ closed: 6, half: 4, open: 2 })
    expect(minimumTable('c040-b')['900']).toEqual({ closed: 6, half: 3.61, open: 2 })
    const input = { syllable: syllable('가'), weight: 2, weightClass: 900 }
    const old = rowOf(compose(input, ON))
    try {
      useMinimumSet('c040-a')
      const a = rowOf(compose(input, ON))
      expect([a.gapPx, a.kind]).toEqual([old.gapPx, old.kind])
      expect(a.minimumPx).toBe(minimumTable('c040-a')['900'][a.kind])
      expect(a.below).toBe(a.gapPx < a.minimumPx! && !a.contact)
    } finally {
      useMinimumSet(null)
    }
    expect(GAP_MIN.minimumPx['900']).toEqual({ closed: 6, half: 4, open: 3.4 })
    expect(rowOf(compose(input, ON))).toEqual(old)
  })

  it('첫닿자를 기둥 쪽으로 옮기면 틈이 그만큼 줄고, 최소값 밑이면 자취에 적는다(칸은 그대로)', () => {
    const syl = syllable('가')
    const start = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
    const base = rowOf(start)
    const minimum = GAP_MIN.minimumPx['400'][base.kind]
    expect(base.gapPx).toBeGreaterThan(minimum)
    expect(base.below).toBe(false)
    const push = (base.gapPx - minimum / 2) * CELL
    const boxes = { ...start.boxes!, CH: { ...start.boxes!.CH!, x: start.boxes!.CH!.x + push } }
    const moved = compose({ syllable: syl, boxes, weight: 1, weightClass: 400, off: new Set(['startBoard']) }, ON)
    const row = rowOf(moved)
    expect(Math.abs(row.gapPx - (base.gapPx - push / CELL))).toBeLessThanOrEqual(2)
    expect(row.below).toBe(true)
    expect(moved.trace.find((step) => step.id === 'gapMin')!.note).toContain('below minimum')
    expect(moved.boxes).toEqual(boxes)
  })

  it('겹친 글자(틈 0)도 최소값 검사에서 빼지 않고 접촉 갈래를 적는다(돌고래 R46)', () => {
    const syl = syllable('가')
    const start = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
    const reach = start.boxes!.JU!.x - start.boxes!.CH!.x - start.boxes!.CH!.width
    const boxes = { ...start.boxes!, CH: { ...start.boxes!.CH!, x: start.boxes!.CH!.x + reach + CELL * GAP_MIN.minimumPx['400'].closed } }
    const row = rowOf(compose({ syllable: syl, boxes, weight: 1, weightClass: 400, off: new Set(['startBoard']) }, ON))
    expect([row.touching, row.contact, row.below, row.gapPx]).toEqual([true, 'overlap', true, 0])
  })

  it('손으로 옮긴 칸이 있어도 재기만 하므로 칸을 바꾸지 않는다', () => {
    const out = compose({ syllable: syllable('구'), weight: 1, weightClass: 400, keep: new Set(['CH']) }, ON)
    const step = out.trace.find((row) => row.id === 'gapMin')!
    expect([step.moved, step.kept]).toEqual([[], []])
  })
})

describe('접촉 갈래 · 끝 쪽 자리(돌고래 R46)', () => {
  const raster: Raster = { cells: GAP_MIN.cellsPerEm, left: 0, top: 0, width: 6, height: 6 }
  const mask = (...at: [number, number][]) => { const m = new Uint8Array(36); for (const [r, c] of at) m[r * 6 + c] = 1; return m }
  it('겹침 0 · 변 1 · 모서리 √2 를 거리 제곱으로 가르고, 가장 가까운 첫닿자 칸을 돌려준다', () => {
    expect(nearestPoint(raster, mask([2, 2]), mask([2, 2])).squared).toBe(0)
    expect(nearestPoint(raster, mask([2, 2]), mask([2, 3])).squared).toBe(1)
    expect(nearestPoint(raster, mask([2, 2]), mask([3, 3])).squared).toBe(2)
    const far = nearestPoint(raster, mask([0, 0], [4, 1]), mask([5, 5]))
    expect([far.row, far.column, far.squared]).toEqual([4, 1, 17])
  })
  it('measureGap은 단계 자취와 같은 줄을 돌려준다(그림 · 검수 도구가 같은 셈을 봄)', () => {
    const syl = syllable('구')
    const out = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
    const measured = measureGap({ syllable: syl, boxes: out.boxes, seats: out.seats } as never, { weight: 1, weightClass: 400, keep: new Set(), cap: 'butt' } as never)
    if (typeof measured === 'string') throw new Error(measured)
    expect(measured.row).toEqual(rowOf(out))
    expect(['overlap', 'edge', 'corner', null]).toContain(measured.row.contact)
    expect(measured.row.nearDepth).not.toBeNull()
  })
})
