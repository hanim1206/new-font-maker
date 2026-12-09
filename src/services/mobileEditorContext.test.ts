import { describe, expect, it } from 'vitest'
import { CHOSEONG_MAP, JONGSEONG_MAP, JUNGSEONG_MAP } from '../data/Hangul'
import type { BoxConfig, Part } from '../types'
import { decomposeSyllable } from '../utils/hangulUtils'
import { getMinimumInterComponentInkGap } from '../utils/inkGapGuard'
import { calculateBoxes, getDefaultSchema } from '../utils/layoutCalculator'
import { resolveGlyphInkPrimitives } from './glyphInkResolver'
import {
  getAcceleratedQuickPickOffset,
  getCarouselSyllables,
  getDrawnStrokeTargets,
  getJamoCandidates,
  getJamoContextPreviews,
  getLayoutContextSyllables,
  getRenderedStrokeTargets,
  getSyllableJamoChars,
  replaceSyllablePart,
} from './mobileEditorContext'

describe('mobileEditorContext', () => {
  it('현재 글자를 포함해 같은 레이아웃의 보기 전용 표본을 만든다', () => {
    expect(getLayoutContextSyllables('르', 'choseong-jungseong-horizontal')).toEqual(['르', '고', '누', '묘', '슈'])
    expect(getLayoutContextSyllables('밤', 'choseong-jungseong-vertical-jongseong')).toHaveLength(5)
  })

  it('빠른 선택은 중심에서 멀어질수록 더 많은 후보를 넘긴다', () => {
    expect(getAcceleratedQuickPickOffset(8)).toBe(0)
    expect(getAcceleratedQuickPickOffset(34)).toBe(1)
    expect(getAcceleratedQuickPickOffset(80)).toBeGreaterThan(3)
    expect(getAcceleratedQuickPickOffset(-80)).toBe(-getAcceleratedQuickPickOffset(80))
  })

  it('빠른 선택은 캐러셀과 같은 역할별 자소 순서를 사용한다', () => {
    expect(getJamoCandidates('CH').slice(0, 4)).toEqual(['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ'])
    expect(getJamoCandidates('JU').slice(0, 4)).toEqual(['ㅗ', 'ㅛ', 'ㅜ', 'ㅠ'])
    expect(getJamoCandidates('JO').slice(0, 4)).toEqual(['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ'])
  })

  it('초성이 활성이면 중성과 종성을 고정한 채 다음 초성을 보여준다', () => {
    expect(getCarouselSyllables('곰', 'CH')).toEqual({
      previous: '쫌',
      current: '곰',
      next: '놈',
    })
    expect(getCarouselSyllables('놈', 'CH').next).toBe('돔')
    expect(getSyllableJamoChars(getCarouselSyllables('곰', 'CH').next)).toEqual({
      choseong: 'ㄴ',
      jungseong: 'ㅗ',
      jongseong: 'ㅁ',
    })
  })

  it('중성이 활성이면 초성과 종성을 고정한 채 다음 중성을 보여준다', () => {
    expect(getCarouselSyllables('곰', 'JU').next).toBe('굠')
    expect(getCarouselSyllables('굠', 'JU').next).toBe('굼')
    expect(getSyllableJamoChars(getCarouselSyllables('곰', 'JU').next)).toEqual({
      choseong: 'ㄱ',
      jungseong: 'ㅛ',
      jongseong: 'ㅁ',
    })
  })

  it('각 자소 캐러셀의 마지막 다음은 첫 자소로 순환한다', () => {
    expect(getCarouselSyllables('쫌', 'CH').next).toBe('곰')
    expect(getCarouselSyllables('ㅉ', 'CH').next).toBe('ㄱ')

    const lastVowel = replaceSyllablePart('곰', 'JU', 'ㅢ')
    expect(getCarouselSyllables(lastVowel, 'JU').next).toBe(replaceSyllablePart('곰', 'JU', 'ㅗ'))

    const lastFinal = replaceSyllablePart('곰', 'JO', 'ㅆ')
    expect(getCarouselSyllables(lastFinal, 'JO').next).toBe(replaceSyllablePart('곰', 'JO', 'ㄱ'))
  })

  it('자음 문맥을 초성·받침 역할별 고정 순서로 만든다', () => {
    expect(getJamoContextPreviews('곰', 'CH')).toEqual([
      { id: 'standalone', label: '단독 사용', syllable: 'ㄱ', active: false },
      { id: 'vertical-no-final', label: '세로모음', syllable: '가', active: false },
      { id: 'vertical-with-final', label: '세로모음+받침', syllable: '갈', active: false },
      { id: 'horizontal-no-final', label: '가로모음', syllable: '고', active: false },
      { id: 'horizontal-with-final', label: '가로모음+받침', syllable: '곰', active: true },
    ])
  })

  it('초성 문맥 네 장은 모두 선택한 초성을 유지한다', () => {
    expect(getJamoContextPreviews('돔', 'CH').map((item) => item.syllable)).toEqual([
      'ㄷ', '다', '달', '도', '돔',
    ])
  })

  it('단독 초성은 첫 문맥과 자소 캐러셀에서 그대로 유지한다', () => {
    expect(getJamoContextPreviews('ㅁ', 'CH')[0]).toEqual({
      id: 'standalone', label: '단독 사용', syllable: 'ㅁ', active: true,
    })
    expect(getCarouselSyllables('ㅁ', 'CH')).toEqual({ previous: 'ㄹ', current: 'ㅁ', next: 'ㅂ' })
  })

  it('종성 ㄴ은 홑받침과 겹받침 앞 문맥 세 장만 만든다', () => {
    expect(getJamoContextPreviews('근', 'JO')).toEqual([
      { id: 'single-final', label: '홑받침', syllable: '근', active: true },
      { id: 'compound-front', label: '겹받침 · 앞', syllable: '않', active: false },
      { id: 'compound-back', label: '겹받침 · 뒤', syllable: null, active: false },
    ])
  })

  it('종성 ㅎ은 홑받침과 겹받침 뒤 문맥 세 장만 만든다', () => {
    expect(getJamoContextPreviews('좋', 'JO')).toEqual([
      { id: 'single-final', label: '홑받침', syllable: '좋', active: true },
      { id: 'compound-front', label: '겹받침 · 앞', syllable: null, active: false },
      { id: 'compound-back', label: '겹받침 · 뒤', syllable: '않', active: false },
    ])
  })

  it('중성 문맥도 초성과 받침 유무의 고정 순서를 유지한다', () => {
    expect(getJamoContextPreviews('곰', 'JU').map((item) => item.syllable)).toEqual([
      '고', '곤', '모', '몬',
    ])
    expect(getJamoContextPreviews('곰', 'JU').map((item) => item.active)).toEqual([
      false, true, false, false,
    ])
  })
})

// #91 안 나: 가로 한계의 끝 비우기가 굵기 · 끝 모양을 본다. 칸이 em 끝에 닿아도 겨냥 칸 = 그린 칸이어야 한다.
describe('겨냥 칸은 그리기와 같은 굵기 · 끝 모양으로 가로 한계를 센다', () => {
  const stretched = (mixed: boolean): Partial<Record<Part, BoxConfig>> => ({
    CH: { x: 0, y: 0.05, width: 1, height: 0.4 },
    JO: { x: 0, y: 0.6, width: 1, height: 0.35 },
    ...(mixed
      ? { JU_H: { x: 0, y: 0.45, width: 1, height: 0.1 }, JU_V: { x: 0.7, y: 0.05, width: 0.3, height: 0.5 } }
      : { JU: { x: 0, y: 0.4, width: 1, height: 0.2 } }),
  })
  const gaps = (char: string, weightMultiplier: number, globalLinecap: 'butt' | 'round', passInk: boolean) => {
    // 그리기와 같은 꺾임(miter)도 넘긴다 — 안 나 마무리가 그린 잉크로 잰다.
    const syllable = decomposeSyllable(char, CHOSEONG_MAP, JUNGSEONG_MAP, JONGSEONG_MAP)
    const boxes = stretched(syllable.layoutType.includes('mixed'))
    const drawn = new Map<string, BoxConfig>()
    for (const primitive of resolveGlyphInkPrimitives({ syllable, placement: { kind: 'boxes', boxes }, weightMultiplier, globalLinecap, globalLinejoin: 'miter' }).primitives) {
      if (primitive.kind === 'centerline') drawn.set(`${primitive.source.part}:${primitive.source.strokeId}`, primitive.box)
    }
    return getRenderedStrokeTargets(syllable, boxes, passInk ? { weightMultiplier, globalLinecap, globalLinejoin: 'miter' } : {})
      .map((target) => {
        const box = drawn.get(`${target.renderPart}:${target.stroke.id}`)!
        return Math.max(Math.abs(box.x - target.box.x), Math.abs(box.width - target.box.width))
      })
  }

  it.each([['감', 1, 'butt'], ['감', 2.2, 'butt'], ['각', 2.2, 'round'], ['고', 2.2, 'butt'], ['괘', 1, 'butt'], ['갃', 2.2, 'butt'], ['쒝', 2.2, 'butt']] as const)('%s ×%s %s: 넘기면 겨냥 칸 = 그린 칸(굽힘 줄인 첫닿자 · 안 나 마무리 포함)', (char, weight, cap) => {
    expect(Math.max(...gaps(char, weight, cap, true))).toBeLessThan(1e-9)
  })

  it('안 넘기면(옛 부름) 굵기 ×2.2 butt에서 em 끝 칸이 어긋난다', () => {
    expect(Math.max(...gaps('감', 2.2, 'butt', false))).toBeGreaterThan(0.03)
  })
})

// ㄱ ㅋ 틈 셈: 틈 · 안전 셈은 그리기가 실제로 긋는 획(굽힘 줄인 첫닿자)으로, 겨냥은 저장 획 그대로.
describe('틈 셈 획 = 그리는 획, 겨냥 획 = 저장 획', () => {
  const at = (char: string) => {
    const syllable = decomposeSyllable(char, CHOSEONG_MAP, JUNGSEONG_MAP, JONGSEONG_MAP)
    const boxes = calculateBoxes(getDefaultSchema(syllable.layoutType))
    return { syllable, boxes }
  }
  const chOf = (targets: ReturnType<typeof getRenderedStrokeTargets>) => targets.filter((target) => target.editorPart === 'CH')

  it.each(['고', '곽', '과', '쾨', '꾜'])('%s: 틈 셈 첫닿자 획 · 칸 = 그리기 첫닿자 획 · 칸', (char) => {
    const { syllable, boxes } = at(char)
    const drawn = resolveGlyphInkPrimitives({ syllable, placement: { kind: 'boxes', boxes }, weightMultiplier: 1 }).primitives
      .filter((primitive) => primitive.source.part === 'CH')
    const gap = chOf(getDrawnStrokeTargets(syllable, boxes))
    expect(gap.map((target) => [target.stroke.id, target.stroke.points, target.box])).toEqual(drawn.map((primitive) => [primitive.stroke.id, primitive.stroke.points, primitive.box]))
  })

  it('고: 겨냥 획은 저장 획 그대로(굽힘 줄인 획과 다름), 획 id는 같다', () => {
    const { syllable, boxes } = at('고')
    const aim = chOf(getRenderedStrokeTargets(syllable, boxes))
    const gap = chOf(getDrawnStrokeTargets(syllable, boxes))
    expect(aim.map((target) => target.stroke.points)).toEqual(syllable.choseong!.strokes.map((stroke) => stroke.points))
    expect(gap.map((target) => target.stroke.id)).toEqual(aim.map((target) => target.stroke.id))
    expect(gap.map((target) => target.stroke.points)).not.toEqual(aim.map((target) => target.stroke.points))
  })

  it('고 CH 틈은 그린 틈(19.60 em%)으로 잰다 — 저장 획으로 재면 3.00 em%', () => {
    const { syllable, boxes } = at('고')
    expect(getMinimumInterComponentInkGap(syllable, boxes, 'CH')).toBeCloseTo(0.196, 3)
  })

  it.each(['가', '나', '노', '거'])('%s: 굽힘을 안 줄이는 글자는 틈 셈 획 = 겨냥 획', (char) => {
    const { syllable, boxes } = at(char)
    expect(getDrawnStrokeTargets(syllable, boxes)).toEqual(getRenderedStrokeTargets(syllable, boxes))
  })
})
