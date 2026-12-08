import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { RECIPE, STEPS, compose, loadPresetBoard, recipeProblems, unloadPresetBoard } from './index'
import type { PresetBoard, Recipe } from './index'

/**
 * 틈 밀기 단계 껍데기(비버 카드 2026-12-09-0400 a1): 차림표에 자리만 있고 아무것도 안 민다 = 지금과 같다.
 * 걸음 규칙 · 예외 이름 목록 · 따로 검수 · 조작 전 기준 칸(ⓑ~ⓔ)은 아직 안 골랐다.
 */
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
const MULT: Record<number, number> = { 400: 1, 900: 1.9502 }
const on = (recipe: Recipe, ids: string[]): Recipe => ({ ...recipe, steps: recipe.steps.map((step) => (ids.includes(step.id) ? { ...step, enabled: true } : step)) })
/** 껍데기를 뺀 차림표 = 이 커밋 전 차림표. */
const WITHOUT: Recipe = { ...RECIPE, steps: RECIPE.steps.filter((step) => step.id !== 'gapPush') }
const PRESET = RECIPE.steps.find((step) => step.id === 'presetBoard')!
const BOARD = `/mnt/project-files/${PRESET.data?.file ?? ''}`

describe('틈 밀기 단계 껍데기(a1 pending)', () => {
  it('① 자리: 틈 최소값 바로 뒤 · 굵어짐 앞, 미정 · 꺼짐 · 근거 · 재료 없음, 계산 등록 없음', () => {
    const ids = RECIPE.steps.map((step) => step.id)
    expect(ids.indexOf('gapPush')).toBe(ids.indexOf('gapMin') + 1)
    expect(ids.indexOf('heavy')).toBe(ids.indexOf('gapPush') + 1)
    expect(RECIPE.steps.find((step) => step.id === 'gapPush')).toMatchObject({ status: 'pending', enabled: false, basis: null, data: null })
    expect(Object.keys(STEPS)).not.toContain('gapPush')
    expect(recipeProblems(RECIPE)).toEqual([])
  })

  it('② 켤 수 없다: 사본에서 enabled를 켜면 차림표 약속 위반으로 compose가 던진다', () => {
    const forced = on(RECIPE, ['gapPush'])
    expect(recipeProblems(forced)).toContain('gapPush: 미정 단계는 켤 수 없다')
    expect(() => compose({ syllable: syllable('가'), weight: 1, weightClass: 400 }, forced)).toThrow('미정 단계는 켤 수 없다')
  })

  describe.skipIf(!existsSync(BOARD))('③ · ④ 진짜 lrsolo 판 1,000자 × 400 · 900', () => {
    let board: PresetBoard
    beforeAll(() => {
      const bytes = readFileSync(BOARD)
      board = JSON.parse(bytes.toString('utf8')) as PresetBoard
      loadPresetBoard(board, PRESET.data!, createHash('sha256').update(bytes).digest('hex'))
    })
    afterAll(() => unloadPresetBoard())

    // 켤 수 있는 단계를 여러 묶음으로 켜 봐도(껍데기는 못 켬) 칸 · 앉힘이 껍데기 전과 바이트 같고, 자취는 껍데기 한 줄만 늘어난다.
    const SETS = [[], ['presetBoard'], ['presetBoard', 'gapMin'], ['presetBoard', 'visCenter', 'gapMin']]
    it('③ 칸 · 앉힘 바이트 같음, 사용자가 옮긴 첫닿자(↓3 em%, keep)도 같음', () => {
      let total = 0, kept = 0
      for (const ids of SETS) {
        const withShell = on(RECIPE, ids), without = on(WITHOUT, ids)
        for (const char of Object.keys(board.glyphs)) {
          const syl = syllable(char)
          for (const weightClass of [400, 900]) {
            const input = { syllable: syl, weight: MULT[weightClass], weightClass }
            const a = compose(input, withShell), b = compose(input, without)
            expect(JSON.stringify([a.boxes, a.seats, a.materials]), `${char} ${weightClass} ${ids}`).toBe(JSON.stringify([b.boxes, b.seats, b.materials]))
            expect(a.trace.filter((step) => step.id !== 'gapPush'), char).toEqual(b.trace)
            total += 1
            if (weightClass !== 400 || !a.boxes?.CH) continue
            const user = { ...a.boxes, CH: { ...a.boxes.CH, y: a.boxes.CH.y + 0.03 } }
            const keepInput = { ...input, boxes: user, keep: new Set<Part>(['CH']), off: new Set(['startBoard', 'presetBoard']) }
            const ka = compose(keepInput, withShell), kb = compose(keepInput, without)
            expect(JSON.stringify([ka.boxes, ka.seats]), `${char} keep`).toBe(JSON.stringify([kb.boxes, kb.seats]))
            expect(ka.boxes!.CH).toEqual(user.CH)
            kept += 1
          }
        }
      }
      expect(total).toBe(SETS.length * Object.keys(board.glyphs).length * 2)
      expect(kept).toBeGreaterThan(0)
    })

    it('④ 껍데기 자취: 미정 한 줄, 앞뒤 칸 같음 · 옮긴 자소 없음 · detail 없음 · 재료 0 · 판정 칸 없음', () => {
      for (const char of Object.keys(board.glyphs).slice(0, 200)) {
        for (const weightClass of [400, 900]) {
          const out = compose({ syllable: syllable(char), weight: MULT[weightClass], weightClass }, on(RECIPE, ['presetBoard', 'gapMin']))
          const shell = out.trace.filter((step) => step.id === 'gapPush')
          expect(shell.length).toBe(1)
          expect(shell[0]).toMatchObject({ status: 'pending', moved: [], kept: [], detail: [], materials: { shape: [], nameTable: 0, constants: {} } })
          expect(shell[0].after).toBe(shell[0].before)
          expect(Object.keys(shell[0]).filter((key) => /판정|verdict|judge|pass/i.test(key))).toEqual([])
        }
      }
    })
  })
})
