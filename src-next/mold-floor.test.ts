import { describe, expect, it } from 'vitest'
import type { NotoPresetModelBundle } from './notoPreset'
import { FORMULA_RIGHT, avgFloorOf, floorBundleOf, floorKindOf, floorLevelOf, formulaBundleOf, withFloorKind, withFloorLevel, withFormula, spreadCellsOf } from './moldFloor'

const bundle = {
  model: { targets: { 't.a': { layers: { right: { representative: 100, effects: { initial: { ㄱ: 5 }, medial: { ㅘ: -40 }, final: {} }, defaultThreshold: 10, confidence: 'normal', interaction: { applied: true } } } } } },
  thickness: { ㅏ: { outerPillar: 0.08 } },
} as unknown as NotoPresetModelBundle

describe('평균 칸 바닥', () => {
  it('평균 값이 있으면 바꾸고, 없으면 노토를 빌려 센다. 덧값은 뺀다', () => {
    const { bundle: made, count } = avgFloorOf(bundle, { schema: 'safe-zone-floor-v1', source: '시험', targets: { 't.a': { right: { value: 90, why: '무게중심 거리' } } }, thickness: {}, medialEffects: { 't.a': { right: { ㅘ: { value: -30 } } } } })
    const layer = made.model.targets['t.a'].layers.right
    expect(layer.representative).toBe(90)
    expect(layer.effects.initial).toEqual({ ㄱ: 5 })
    expect(layer.effects.medial).toEqual({ ㅘ: -30 })
    expect(layer.interaction?.applied).toBe(true)
    expect(made.thickness.ㅏ.outerPillar).toBe(0.08)
    expect(count).toEqual({ filled: 2, borrowed: 2, why: 1, few: 0, spread: 0 })
  })
  it('바닥 스위치는 셋 중 하나만 켜진다', () => {
    const avg = withFloorKind(['evenGap', 'notoJamo'], 'avg')
    expect(floorKindOf(avg)).toBe('avg')
    expect(floorKindOf(withFloorKind(avg, 'flat'))).toBe('flat')
    expect(withFloorKind(avg, 'noto')).toEqual(['evenGap'])
  })
  it('층을 쌓을수록 덧값이 하나씩 들어간다', () => {
    const at = (level: 0 | 1 | 2 | 3) => floorBundleOf(bundle, level, false).bundle.model.targets['t.a'].layers.right
    expect(at(0).effects).toEqual({ initial: {}, medial: {}, final: {} })
    expect(at(1).effects.medial).toEqual({ ㅘ: -40 })
    expect(at(1).effects.initial).toEqual({})
    expect(at(2).effects.initial).toEqual({ ㄱ: 5 })
    expect(at(2).interaction?.applied).toBe(false)
    expect(at(3).interaction?.applied).toBe(true)
    expect(floorLevelOf(withFloorLevel(['evenGap'], 0, true))).toBe(0)
    expect(floorKindOf(withFloorLevel([], 2, false))).toBeNull()
  })
  it('2′ 공식 층은 ㅏ 첫닿자 오른쪽 면만 공식 자리로 바꾼다', () => {
    const b = { model: { targets: { 'initial.roleFaces.right': { layers: { right: { representative: 560, effects: { initial: { ㄱ: -48, ㄴ: 9 }, medial: {}, final: {} } } } } } }, thickness: {} } as unknown as NotoPresetModelBundle
    const layer = formulaBundleOf(b, false).model.targets['initial.roleFaces.right'].layers.right
    expect(layer.representative + layer.effects.initial.ㄱ).toBeCloseTo(FORMULA_RIGHT.faces.ㄱ.value)
    expect(floorLevelOf(withFormula(['evenGap'], false))).toBe(2)
    expect(withFloorLevel(withFormula([], false), 3, false)).toEqual([])
  })

  it('갈린 칸(spread)은 그 글자의 짜임 · 자소가 쓰는 칸만 고른다', () => {
    const zone = { schema: 'safe-zone-floor-v1' as const, source: 's', thickness: {}, targets: { 't.a': { right: { value: 1, trust: 'spread' as const }, bottom: { value: 2, trust: 'spread' as const } } }, medialEffects: { 't.b': { 'right-final': { ㅓ: { value: 3, trust: 'spread' as const }, ㅏ: { value: 4, trust: 'spread' as const } } } }, cellTerms: { 't.c': { 'right-final': { pair: 'initial×medial', cells: { 'ㄱ×ㅓ': { value: 5, trust: 'spread' as const }, 'ㄴ×ㅓ': { value: 6, trust: 'spread' as const } } } } } }
    expect(spreadCellsOf('가', zone).map((c) => c.value)).toEqual([1])
    expect(spreadCellsOf('걱', zone).map((c) => c.value)).toEqual([3, 5])
    expect(spreadCellsOf('고', zone).map((c) => c.value)).toEqual([2])
    expect(spreadCellsOf('A', zone)).toEqual([])
  })
})
