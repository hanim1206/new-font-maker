import { describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { BoxConfig, DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { RECIPE, compose } from './index'
import type { Boxes, GapMinRow, Recipe } from './index'

/**
 * 400 자리 조작(C059 「자리」) 시험 — 켠 보정(식 D 자리 · 틈 최소값 재기)이 사용자가 옮긴 칸을 덮지 않는지.
 * 조작 = 들어오는 칸에서 한 자소를 옮기고 그 자소를 손으로 옮긴 칸(keep)으로 넘긴다. 시작판 단계는 끄고(조작한 칸을 덮으므로) 조작 전 칸을 그대로 넣는다.
 * 「사용자 값 보존 · δ」를 어떻게 지킬지는 [가설]이다 — 여기서는 지금 약속(keep 칸은 어느 단계도 못 옮긴다)만 본다.
 * 옮김 크기는 지어낸 시험 값이다(연구 값 아님).
 */
const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'visCenter' || step.id === 'gapMin' ? { ...step, enabled: true } : step)) }
const STEP = 0.03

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
const MOVES: [string, 'x' | 'y', number][] = [['right', 'x', STEP], ['left', 'x', -STEP], ['down', 'y', STEP], ['up', 'y', -STEP]]
const shift = (box: BoxConfig, axis: 'x' | 'y', by: number): BoxConfig => ({ ...box, [axis]: box[axis] + by })

/** 조작 전 칸(시작판 · 켠 보정 그대로)에서 한 자소를 옮겨 다시 지나게 한다. */
function manipulate(char: string, part: Part, axis: 'x' | 'y', by: number, keep = true) {
  const syl = syllable(char)
  const before = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
  const user: Boxes = { ...before.boxes!, [part]: shift(before.boxes![part]!, axis, by) }
  const after = compose({ syllable: syl, boxes: user, weight: 1, weightClass: 400, off: new Set(['startBoard']), keep: keep ? new Set([part]) : undefined }, ON)
  return { before, user, after }
}

describe('400 자리 조작 · 켠 보정이 사용자 칸을 덮지 않는다', () => {
  const CASES: [string, Part][] = [['가', 'CH'], ['구', 'CH'], ['괘', 'CH'], ['각', 'CH'], ['각', 'JO'], ['한', 'JO']]
  for (const [char, part] of CASES) for (const [name, axis, by] of MOVES) {
    it(`${char} ${part} ${name}: 옮긴 칸은 사용자 값 그대로, 보정이 옮기려 했으면 kept에 남는다`, () => {
      const { user, after } = manipulate(char, part, axis, by)
      expect(after.boxes![part]).toEqual(user[part])
      for (const step of after.trace) expect(step.moved).not.toContain(part)
      const gap = after.trace.find((step) => step.id === 'gapMin')!
      expect(gap.status).toBe('applied')
      expect(gap.moved).toEqual([])
      const row = gap.detail[0] as GapMinRow
      expect(typeof row.gapPx).toBe('number')
      expect(row.below).toBe(!row.touching && !row.noStem && row.minimumPx !== null && row.gapPx < row.minimumPx)
    })
  }

  it('keep 없이 같은 조작을 넣으면 식 D가 옮긴 자소를 다시 옮길 수 있다(그래서 keep이 필요하다 — 견줌용)', () => {
    const kept = manipulate('가', 'CH', 'x', STEP)
    const loose = manipulate('가', 'CH', 'x', STEP, false)
    expect(kept.after.boxes!.CH).toEqual(kept.user.CH)
    const vis = loose.after.trace.find((step) => step.id === 'visCenter')!
    expect(vis.status).toBe('applied')
    expect(vis.moved.includes('CH')).toBe(loose.after.boxes!.CH!.x !== loose.user.CH!.x)
  })

  it('옮긴 칸 말고 이웃이 따라 옮겨지면 그 자소는 식 D 자취의 moved에만 있고, 틈 재기는 아무것도 옮기지 않는다', () => {
    const { after, user } = manipulate('각', 'CH', 'y', STEP)
    const followers = (Object.keys(user) as Part[]).filter((part) => part !== 'CH' && JSON.stringify(after.boxes![part]) !== JSON.stringify(user[part]))
    const vis = after.trace.find((step) => step.id === 'visCenter')!
    for (const part of followers) expect(vis.moved).toContain(part)
    expect(after.trace.find((step) => step.id === 'gapMin')!.moved).toEqual([])
  })
})

describe('400 크기 조작 · 켠 보정이 사용자 칸을 덮지 않는다', () => {
  /** 가운데를 그대로 두고 너비 · 높이를 같이 늘리거나 줄인다(지어낸 시험 값). */
  const resize = (box: BoxConfig, by: number): BoxConfig => ({ ...box, x: box.x - by / 2, y: box.y - by / 2, width: box.width + by, height: box.height + by })
  const CASES: [string, Part][] = [['가', 'CH'], ['각', 'CH'], ['각', 'JO'], ['한', 'JO']]
  for (const [char, part] of CASES) for (const by of [STEP, -STEP]) {
    it(`${char} ${part} ${by > 0 ? '키움' : '줄임'}: 바꾼 칸은 사용자 값 그대로, 틈 재기는 아무것도 옮기지 않는다`, () => {
      const syl = syllable(char)
      const before = compose({ syllable: syl, weight: 1, weightClass: 400 }, ON)
      const user: Boxes = { ...before.boxes!, [part]: resize(before.boxes![part]!, by) }
      const after = compose({ syllable: syl, boxes: user, weight: 1, weightClass: 400, off: new Set(['startBoard']), keep: new Set([part]) }, ON)
      expect(after.boxes![part]).toEqual(user[part])
      for (const step of after.trace) expect(step.moved).not.toContain(part)
      expect(after.trace.find((step) => step.id === 'gapMin')!.moved).toEqual([])
    })
  }
})
