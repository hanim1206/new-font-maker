import { describe, expect, it } from 'vitest'
import type { NotoPresetModelBundle } from './notoPreset'
import { avgFloorOf, floorKindOf, withFloorKind } from './moldFloor'

const bundle = {
  model: { targets: { 't.a': { layers: { right: { representative: 100, effects: { initial: { ㄱ: 5 }, medial: { ㅘ: -40 }, final: {} }, defaultThreshold: 10, confidence: 'normal', interaction: { applied: true } } } } } },
  thickness: { ㅏ: { outerPillar: 0.08 } },
} as unknown as NotoPresetModelBundle

describe('평균 칸 바닥', () => {
  it('평균 값이 있으면 바꾸고, 없으면 노토를 빌려 센다. 덧값은 뺀다', () => {
    const { bundle: made, count } = avgFloorOf(bundle, { schema: 'safe-zone-floor-v1', source: '시험', targets: { 't.a': { right: { value: 90, why: '무게중심 거리' } } }, thickness: {}, medialEffects: { 't.a': { right: { ㅘ: { value: -30 } } } } })
    const layer = made.model.targets['t.a'].layers.right
    expect(layer.representative).toBe(90)
    expect(layer.effects.initial).toEqual({})
    expect(layer.effects.medial).toEqual({ ㅘ: -30 })
    expect(layer.interaction?.applied).toBe(false)
    expect(made.thickness.ㅏ.outerPillar).toBe(0.08)
    expect(count).toEqual({ filled: 2, borrowed: 1, why: 1 })
  })
  it('바닥 스위치는 셋 중 하나만 켜진다', () => {
    const avg = withFloorKind(['evenGap', 'notoJamo'], 'avg')
    expect(floorKindOf(avg)).toBe('avg')
    expect(floorKindOf(withFloorKind(avg, 'flat'))).toBe('flat')
    expect(withFloorKind(avg, 'noto')).toEqual(['evenGap'])
  })
})
