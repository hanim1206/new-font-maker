import { createHash } from 'node:crypto'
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
/** 지어낸 판의 지문(직렬화한 글의 sha256). 차림표 data.sha256 자리에 이 값을 넣은 실험 차림표로 돈다. */
const FAKE_SHA = createHash('sha256').update(JSON.stringify(FAKE)).digest('hex')
const shaOf = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
const syllable = (char: string) => ({ char, choseong: null, jungseong: null, jongseong: null, layoutType: 'choseong-jungseong-vertical' }) as unknown as DecomposedSyllable
/** 실험에서만 켠 차림표. 획 앉히기는 획이 없어 끈다. */
const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'presetBoard' ? { ...step, enabled: true, data: { ...step.data!, sha256: FAKE_SHA } } : step)) }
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
    loadPresetBoard(FAKE, null, FAKE_SHA)
    expect(traceOf(run('가', 400, RECIPE)).status).toBe('off')
  })
  it('켜면 그 굵기 면을 놓고 자취에 잠정 · 상태를 남긴다', () => {
    loadPresetBoard(FAKE, null, FAKE_SHA)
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
    loadPresetBoard(FAKE, null, FAKE_SHA)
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
  it('이름이 같아도 지문이 다른 판은 넣지 않고, 지문 없이 넣은 판은 단계가 쓰지 않는다(다람쥐 board/lad/2026-12-08-0919)', () => {
    const row = ON.steps.find((step) => step.id === 'presetBoard')!
    const other: PresetBoard = { ...FAKE, glyphs: { 가: { ...FAKE.glyphs['가'], 900: { CH: [0.3, 0.3, 0.1, 0.1] } } } }
    const otherSha = createHash('sha256').update(JSON.stringify(other)).digest('hex')
    expect(() => loadPresetBoard(other, row.data, otherSha)).toThrow(/지문이 다르다/)
    expect(() => loadPresetBoard(other, row.data)).toThrow(/지문이 다르다/)
    loadPresetBoard(FAKE, row.data, FAKE_SHA)
    expect(traceOf(run('가', 900)).status).toBe('applied')
    loadPresetBoard(other)
    expect(traceOf(run('가', 900)).status).toBe('no-data')
    expect(traceOf(run('가', 900)).note).toMatch(/fingerprint mismatch/)
    loadPresetBoard(other, null, otherSha)
    expect(traceOf(run('가', 900)).status).toBe('no-data')
  })
  const REAL = '/mnt/project-files/study/form-engine-preset/presetBoard-run9-ink.json'
  it.skipIf(!existsSync(REAL))('진짜 run9-ink 판: 1,000자 × 굵기 아홉이 들어간다', () => {
    const board = JSON.parse(readFileSync(REAL, 'utf8')) as PresetBoard
    const data = { ...RECIPE.steps.find((step) => step.id === 'presetBoard')!.data!, version: board.source.run, sha256: shaOf(REAL) }
    loadPresetBoard(board, data, data.sha256)
    expect(Object.keys(board.glyphs)).toHaveLength(1000)
    expect(board.weights).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900])
    expect(traceOf(run('각', 900, { ...ON, steps: ON.steps.map((step) => (step.id === 'presetBoard' ? { ...step, data } : step)) })).status).toBe('applied')
  })
  // run10(장부2) · lr36(장부2) · lrsolo(장부2, 12-08 R36 기준판): 지금 차림표가 가리키는 판과 되돌릴 판
  for (const file of ['presetBoard-run10-tick-ledger2-ink.json', 'presetBoard-run10-lr36-ledger2-ink.json', 'presetBoard-run10-lrsolo-ledger2-ink.json']) {
  const RUN10 = `/mnt/project-files/study/form-engine-preset/${file}`
  it.skipIf(!existsSync(RUN10))(`바꿔 끼우기: ${file}은 차림표 data만 바꾸면 돌고, 안 바꾸면 거부된다`, () => {
    const board = JSON.parse(readFileSync(RUN10, 'utf8')) as PresetBoard
    const row = RECIPE.steps.find((step) => step.id === 'presetBoard')!
    if (row.data!.version !== board.source.run) expect(() => loadPresetBoard(board, row.data, shaOf(RUN10))).toThrow(/판이 다르다/)
    else expect(shaOf(RUN10)).toBe(row.data!.sha256)
    const data = { ...row.data!, version: board.source.run, sha256: shaOf(RUN10) }
    const swapped: Recipe = { ...ON, steps: ON.steps.map((step) => (step.id === 'presetBoard' ? { ...step, data } : step)) }
    loadPresetBoard(board, data, data.sha256)
    const result = run('각', 900, swapped)
    expect(traceOf(result).status).toBe('applied')
    expect(traceOf(result).detail).toEqual([{ provisional: true, run: board.source.run, weightClass: 900, status: board.status['각']['900'] }])
  })
  }
})
