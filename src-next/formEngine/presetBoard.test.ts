import { existsSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import type { DecomposedSyllable } from '../../src/types'
import { RECIPE, compose, loadPresetBoard, unloadPresetBoard } from './index'
import type { PresetBoard } from './index'
import type { Recipe } from './types'

/** 지어낸 자료(연구 값 아님)로 약속만 본다. 진짜 판은 프로젝트 파일에 있을 때만 읽는다. 판 이름은 차림표를 따른다(기준판을 바꿔도 이 시험은 그대로). */
const VERSION = RECIPE.steps.find((step) => step.id === 'presetBoard')!.data!.version
const FAKE: PresetBoard = {
  schema: 'form-engine-preset-board-v1',
  label: 'provisional',
  labelKo: '잠정',
  source: { run: VERSION, dir: 'synthetic', by: 'synthetic', files: {} },
  unit: 'em box 0..1',
  weights: [400, 900],
  status: { 가: { 400: '확인', 900: '거름 후보' } },
  glyphs: { 가: { 400: { CH: [0.1, 0.1, 0.4, 0.5], JU: [0.6, 0.05, 0.2, 0.6] }, 900: { CH: [0.05, 0.1, 0.5, 0.55], JU: [0.6, 0.05, 0.25, 0.6] } } },
}
const syllable = (char: string) => ({ char, choseong: null, jungseong: null, jongseong: null, layoutType: 'choseong-jungseong-vertical' }) as unknown as DecomposedSyllable
/** 실험에서만 켠 차림표. 획 앉히기는 획이 없어 끈다. */
const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'presetBoard' ? { ...step, enabled: true } : step)) }
const run = (char: string, weightClass?: number, recipe = ON) => compose({ syllable: syllable(char), weight: 1, weightClass, off: new Set(['seat']) }, recipe)
const traceOf = (result: ReturnType<typeof run>) => result.trace.find((row) => row.id === 'presetBoard')!

afterEach(() => unloadPresetBoard())

describe('잠정 프리셋', () => {
  it('차림표에서 꺼 두고 「잠정」 재료로 적는다', () => {
    const row = RECIPE.steps.find((step) => step.id === 'presetBoard')!
    expect(row.enabled).toBe(false)
    expect(row.data?.label).toBe('provisional')
    for (const step of RECIPE.steps) if (step.data?.label === 'provisional') expect(step.enabled).toBe(false)
  })
  it('꺼 둔 차림표에선 시작판 그대로', () => {
    loadPresetBoard(FAKE)
    expect(traceOf(run('가', 400, RECIPE)).status).toBe('off')
  })
  it('켜면 그 굵기 면을 놓고 자취에 잠정 · 상태를 남긴다', () => {
    loadPresetBoard(FAKE)
    const result = run('가', 900)
    expect(result.boxes?.CH).toEqual({ x: 0.05, y: 0.1, width: 0.5, height: 0.55 })
    const row = traceOf(result)
    expect(row.status).toBe('applied')
    expect(row.note).toMatch(/PROVISIONAL/)
    expect(row.detail).toEqual([{ provisional: true, run: VERSION, weightClass: 900, status: '거름 후보' }])
  })
  it('자료 · 굵기 · 글자가 없으면 시작판 칸을 그대로 둔다', () => {
    const start = run('가', 400).boxes
    expect(traceOf(run('가', 400)).status).toBe('no-data')
    loadPresetBoard(FAKE)
    expect(traceOf(run('가')).status).toBe('no-data')
    expect(traceOf(run('각', 400)).status).toBe('no-data')
    expect(run('각', 400).boxes).toEqual(compose({ syllable: syllable('각'), weight: 1, off: new Set(['seat']) }).boxes)
    expect(start).not.toBeNull()
  })
  it('판이 차림표와 다르면 넣지 않는다(run10으로 바꿀 때 둘 다 바꿔야 함)', () => {
    const row = RECIPE.steps.find((step) => step.id === 'presetBoard')!
    expect(() => loadPresetBoard({ ...FAKE, source: { ...FAKE.source, run: `${VERSION}-other` } }, row.data)).toThrow(/판이 다르다/)
    expect(() => loadPresetBoard({ ...FAKE, label: 'canon' as 'provisional' })).toThrow(/잠정/)
  })
  const REAL = '/mnt/project-files/study/form-engine-preset/presetBoard-run9-ink.json'
  it.skipIf(!existsSync(REAL))('진짜 run9-ink 판: 1,000자 × 굵기 아홉이 들어간다', () => {
    const board = JSON.parse(readFileSync(REAL, 'utf8')) as PresetBoard
    const data = { ...RECIPE.steps.find((step) => step.id === 'presetBoard')!.data!, version: board.source.run }
    loadPresetBoard(board, data)
    expect(Object.keys(board.glyphs)).toHaveLength(1000)
    expect(board.weights).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900])
    expect(traceOf(run('각', 900, { ...ON, steps: ON.steps.map((step) => (step.id === 'presetBoard' ? { ...step, data } : step)) })).status).toBe('applied')
  })
  // run10(장부2) · lr36(장부2, 12-08 기준판): 지금 차림표가 가리키는 판과 되돌릴 판 둘 다
  for (const file of ['presetBoard-run10-tick-ledger2-ink.json', 'presetBoard-run10-lr36-ledger2-ink.json']) {
  const RUN10 = `/mnt/project-files/study/form-engine-preset/${file}`
  it.skipIf(!existsSync(RUN10))(`바꿔 끼우기: ${file}은 차림표 data만 바꾸면 돌고, 안 바꾸면 거부된다`, () => {
    const board = JSON.parse(readFileSync(RUN10, 'utf8')) as PresetBoard
    const row = RECIPE.steps.find((step) => step.id === 'presetBoard')!
    if (row.data!.version !== board.source.run) expect(() => loadPresetBoard(board, row.data)).toThrow(/판이 다르다/)
    const data = { ...row.data!, version: board.source.run }
    const swapped: Recipe = { ...ON, steps: ON.steps.map((step) => (step.id === 'presetBoard' ? { ...step, data } : step)) }
    loadPresetBoard(board, data)
    const result = run('각', 900, swapped)
    expect(traceOf(result).status).toBe('applied')
    expect(traceOf(result).detail).toEqual([{ provisional: true, run: board.source.run, weightClass: 900, status: board.status['각']['900'] }])
  })
  }
})
