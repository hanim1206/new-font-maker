import { describe, expect, it } from 'vitest'
import type { DecomposedSyllable, JamoData, Part } from '../../src/types'
import { RECIPE, compose, recipeProblems } from './index'
import type { Boxes, MaterialRef, Recipe, StepFn, StepSpec } from './types'

/**
 * 가상 재료 검사: 진짜 글꼴 · 연구 값 없이, 지어낸 획과 칸으로 엔진의 약속만 본다.
 * 여기 숫자는 모두 지어낸 것이다(연구 값 아님).
 */
const jamo = (char: string, type: JamoData['type'], points: [number, number][]): JamoData =>
  ({ char, type, strokes: [{ id: `${char}-0`, points: points.map(([x, y]) => ({ x, y })), closed: false, thickness: 0.1 }] }) as unknown as JamoData
const syllable = (first: JamoData, vowel: JamoData): DecomposedSyllable =>
  ({ char: first.char + vowel.char, choseong: first, jungseong: vowel, jongseong: null, layoutType: 'choseong-jungseong-vertical' }) as unknown as DecomposedSyllable

const WIDE = jamo('A', 'choseong', [[0, 0], [1, 0]])
const NARROW = jamo('B', 'choseong', [[0.4, 0], [0.6, 0]])
const POLE = jamo('V', 'jungseong', [[0.5, 0], [0.5, 1]])
const BOXES: Boxes = { CH: { x: 0.1, y: 0.1, width: 0.5, height: 0.8 }, JU: { x: 0.6, y: 0.05, width: 0.3, height: 0.9 } }
const input = (first = WIDE) => ({ syllable: syllable(first, POLE), boxes: BOXES, weight: 1 })
/** 시작판을 끈 차림표: 남은 단계는 모두 미정이다. */
const OFF = new Set(['startBoard', 'seat'])

const DATA: MaterialRef = { file: 'synthetic/none.json', version: 'synthetic-1', sha256: 'a'.repeat(64), source: 'synthetic', label: 'hypothesis', unit: 'glyph box 0..1' }
const step = (id: string, more: Partial<StepSpec> = {}): StepSpec => ({ id, name: id, status: 'ready', enabled: true, basis: 'synthetic', data: null, note: '', ...more })
const recipe = (...steps: StepSpec[]): Recipe => ({ schema: 'form-engine-recipe-v1', steps })

/** 가상 단계 1: 첫닿자 칸을 획이 차지한 너비만큼 줄인다(이름이 아니라 모양을 읽는다). */
const fitToInk: StepFn = (state) => {
  const xs = (state.syllable.choseong!.strokes ?? []).flatMap((stroke) => (stroke as unknown as { points: { x: number }[] }).points.map((point) => point.x))
  const span = Math.max(...xs) - Math.min(...xs)
  const box = state.boxes!.CH!
  return { state: { ...state, boxes: { ...state.boxes, CH: { ...box, width: box.width * span } } }, materials: { shape: ['inkWidth'], nameTable: 0, constants: {} } }
}
/** 가상 단계 2: 홀자 칸을 옆으로 민다(상수 하나). */
const nudgeVowel: StepFn = (state) => {
  const box = state.boxes!.JU!
  return { state: { ...state, boxes: { ...state.boxes, JU: { ...box, x: box.x + 0.05 } } }, materials: { shape: [], nameTable: 0, constants: { nudge: 0.05 } }, note: 'moved' }
}
const noData: StepFn = (state) => ({ state: { ...state, boxes: null }, materials: { shape: [], nameTable: 0, constants: {} }, note: 'nothing for this glyph' })

describe('지금 차림표(시작판과 획 앉히기를 끄면 나머지는 꺼 둔 식 D 자리와 미정 단계뿐)', () => {
  it('들어온 칸을 그대로 돌려주고, 단계마다 「미정」 자취를 남긴다', () => {
    const before = JSON.stringify(input())
    const out = compose({ ...input(), off: OFF })
    expect(out.boxes).toEqual(BOXES)
    expect(out.trace.map((row) => row.status)).toEqual(RECIPE.steps.map((step) => (OFF.has(step.id) || step.status === 'ready' ? 'off' : 'pending')))
    expect(out.trace.every((row) => row.moved.length === 0 && row.before === row.after && row.note.length > 0)).toBe(true)
    expect(out.materials).toEqual({ shape: [], nameTable: 0, constants: {} })
    expect(JSON.stringify(input())).toBe(before)
  })
  it('칸이 안 들어오면 「자료 없음」(null)으로 남는다. 다른 값으로 대신 채우지 않는다', () => {
    const out = compose({ syllable: syllable(WIDE, POLE), weight: 1, off: OFF })
    expect(out.boxes).toBeNull()
    expect(out.trace.every((row) => row.after === null)).toBe(true)
  })
  it('굵기를 바꿔도 미정 단계는 아무것도 하지 않는다', () => {
    expect(compose({ ...input(), weight: 2, off: OFF }).boxes).toEqual(BOXES)
  })
})

describe('가상 단계', () => {
  const steps = { fit: fitToInk, nudge: nudgeVowel }
  const both = recipe(step('fit'), step('nudge', { data: DATA }))

  it('켠 단계는 앞뒤 칸 · 옮긴 자소 · 근거 · 재료 판을 자취에 남긴다', () => {
    const out = compose(input(NARROW), both, steps)
    expect(out.trace.map((row) => [row.id, row.status, row.moved])).toEqual([['fit', 'applied', ['CH']], ['nudge', 'applied', ['JU']]])
    expect(out.trace[0].before).toEqual(BOXES)
    expect(out.trace[0].after!.CH!.width).toBeCloseTo(0.1)
    expect(out.trace[1].before).toBe(out.trace[0].after)
    expect(out.trace[1].data).toEqual(DATA)
    expect(out.trace[1].basis).toBe('synthetic')
    expect(out.trace[1].note).toBe('moved')
    expect(out.materials).toEqual({ shape: ['inkWidth'], nameTable: 0, constants: { nudge: 0.05 } })
  })
  it('들어온 값을 고치지 않는다', () => {
    const given = input(NARROW)
    const copy = JSON.parse(JSON.stringify(given.boxes))
    compose(given, both, steps)
    expect(given.boxes).toEqual(copy)
  })
  it('자모 이름을 맞바꿔도 결과가 같다(이름이 아니라 모양으로 계산한다)', () => {
    const renamed = { ...NARROW, char: WIDE.char }
    expect(compose(input(renamed), both, steps).boxes).toEqual(compose(input(NARROW), both, steps).boxes)
  })
  it('모양이 바뀌면 결과가 따라 바뀐다', () => {
    expect(compose(input(WIDE), both, steps).boxes!.CH!.width).toBeCloseTo(0.5)
    expect(compose(input(NARROW), both, steps).boxes!.CH!.width).toBeCloseTo(0.1)
  })
  it('입력으로 끈 단계는 그대로 넘기고 「끔」으로 남는다. 다른 단계가 대신 돌지 않는다', () => {
    const out = compose({ ...input(NARROW), off: new Set(['fit']) }, both, steps)
    expect(out.trace.map((row) => row.status)).toEqual(['off', 'applied'])
    expect(out.boxes!.CH).toEqual(BOXES.CH)
  })
  it('차림표에서 꺼 둔 단계도 그대로 넘긴다', () => {
    const out = compose(input(NARROW), recipe(step('fit', { enabled: false }), step('nudge')), steps)
    expect(out.trace.map((row) => row.status)).toEqual(['off', 'applied'])
  })
  it('미정 단계는 계산이 등록돼 있어도 돌지 않는다', () => {
    const out = compose(input(NARROW), recipe(step('fit', { status: 'pending', enabled: false, basis: null })), steps)
    expect(out.trace[0].status).toBe('pending')
    expect(out.boxes).toEqual(BOXES)
  })
  it('손으로 옮긴 칸은 단계가 옮겨도 되돌리고, 되돌렸다고 적는다', () => {
    const out = compose({ ...input(NARROW), keep: new Set<Part>(['CH']) }, both, steps)
    expect(out.boxes!.CH).toEqual(BOXES.CH)
    expect(out.trace[0].kept).toEqual(['CH'])
    expect(out.trace[0].moved).toEqual([])
    expect(out.trace[1].moved).toEqual(['JU'])
  })
  it('단계가 이 글자에 쓸 자료가 없다고 하면 들어온 칸을 그대로 넘긴다', () => {
    const out = compose(input(), recipe(step('none'), step('nudge')), { none: noData, nudge: nudgeVowel })
    expect(out.trace.map((row) => row.status)).toEqual(['no-data', 'applied'])
    expect(out.trace[0].after).toEqual(BOXES)
    expect(out.trace[0].note).toBe('nothing for this glyph')
  })
})

describe('차림표 약속', () => {
  const steps = { fit: fitToInk }
  it('미정 단계를 켜면 막는다', () => {
    expect(recipeProblems(recipe(step('fit', { status: 'pending' })), steps)).toHaveLength(1)
    expect(() => compose(input(), recipe(step('fit', { status: 'pending' })), steps)).toThrow()
  })
  it('승인 근거 없는 단계 · 계산이 없는 단계를 막는다', () => {
    expect(recipeProblems(recipe(step('fit', { basis: null })), steps)).toHaveLength(1)
    expect(recipeProblems(recipe(step('ghost')), steps)).toHaveLength(1)
  })
  it('재료 판이 비었거나 지문이 틀리면 막는다', () => {
    expect(recipeProblems(recipe(step('fit', { data: { ...DATA, sha256: 'abc' } })), steps)).toHaveLength(1)
    expect(recipeProblems(recipe(step('fit', { data: { ...DATA, version: '' } })), steps)).toHaveLength(1)
  })
  it('같은 이름 두 번을 막는다', () => {
    expect(recipeProblems(recipe(step('fit'), step('fit')), steps)).toHaveLength(1)
  })
})
