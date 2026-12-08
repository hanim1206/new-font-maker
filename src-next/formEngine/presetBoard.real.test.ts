import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part } from '../../src/types'
import { RECIPE, compose, loadPresetBoard, unloadPresetBoard } from './index'
import type { Boxes, PresetBoard, Recipe } from './index'

/**
 * 잠정 프리셋을 켠 시험(12/9~10 「프리셋 싣기」 준비, 로컬 가지에서만).
 * 진짜 판(차림표가 가리키는 lr36)이 프로젝트 파일에 있을 때만 돈다. 제품 차림표는 꺼 둔 그대로이고, 켜기는 이 시험 안에서만 한다.
 */
const ROW = RECIPE.steps.find((step) => step.id === 'presetBoard')!
const FILE = `/mnt/project-files/${ROW.data!.file}`
const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'presetBoard' ? { ...step, enabled: true } : step)) }

const J = baseJamos as unknown as Record<'choseong' | 'jungseong' | 'jongseong', Record<string, JamoData>>
const CHO = Object.keys(J.choseong), JUNG = Object.keys(J.jungseong), JONG = Object.keys(J.jongseong)
/** 기본 자모 획으로 글자를 짓는다(사용자 획 대신). */
function syllable(char: string): DecomposedSyllable {
  const order = char.codePointAt(0)! - 0xac00, f = Math.floor(order / 588), v = Math.floor(order / 28) % 21, t = order % 28
  const jung = J.jungseong[JUNG[v]]
  const kind = jung.horizontalStrokes && jung.verticalStrokes ? 'mixed' : [8, 12, 13, 17, 18].includes(v) ? 'horizontal' : 'vertical'
  return { char, choseong: J.choseong[CHO[f]], jungseong: jung, jongseong: t ? J.jongseong[JONG[t - 1]] : null, layoutType: `choseong-jungseong-${kind}${t ? '-jongseong' : ''}` as LayoutType }
}
const asBoxes = (row: PresetBoard['glyphs'][string][string]): Boxes =>
  Object.fromEntries(Object.entries(row).map(([part, [x, y, width, height]]) => [part, { x, y, width, height }]))
const stepOf = (result: ReturnType<typeof compose>, id: string) => result.trace.find((row) => row.id === id)!

describe.skipIf(!existsSync(FILE))('잠정 프리셋 켬 · 진짜 판', () => {
  let board: PresetBoard
  beforeAll(() => {
    const bytes = readFileSync(FILE)
    board = JSON.parse(bytes.toString('utf8')) as PresetBoard
    const sha = createHash('sha256').update(bytes).digest('hex')
    expect(sha).toBe(ROW.data!.sha256)
    loadPresetBoard(board, ROW.data, sha)
  })
  afterAll(() => unloadPresetBoard())

  it('제품 차림표는 꺼 둔 그대로', () => {
    expect(ROW.enabled).toBe(false)
    expect(ROW.data!.label).toBe('provisional')
  })

  it('켜면 1,000자 × 굵기 아홉 모두 판의 칸이 놓이고, 끄면 시작판 칸 그대로', () => {
    expect(Object.keys(board.glyphs)).toHaveLength(1000)
    let applied = 0
    for (const [char, rows] of Object.entries(board.glyphs)) {
      const s = syllable(char)
      const off = compose({ syllable: s, weight: 1, weightClass: 400, off: new Set(['seat']) })
      expect(stepOf(off, 'presetBoard').status).toBe('off')
      const start = compose({ syllable: s, weight: 1, off: new Set(['seat']) }).boxes
      expect(off.boxes).toEqual(start)
      for (const weightClass of board.weights) {
        const on = compose({ syllable: s, weight: 1, weightClass, off: new Set(['seat']) }, ON)
        expect(stepOf(on, 'presetBoard').status).toBe('applied')
        expect(on.boxes).toEqual(asBoxes(rows[String(weightClass)]))
        applied++
      }
    }
    expect(applied).toBe(9000)
  })

  it('판의 칸 이름이 시작판 칸 이름과 같다(짜임마다 같은 자소)', () => {
    const differ: string[] = []
    for (const [char, rows] of Object.entries(board.glyphs)) {
      const start = Object.keys(compose({ syllable: syllable(char), weight: 1, off: new Set(['seat']) }).boxes ?? {}).sort().join()
      for (const weightClass of board.weights) if (Object.keys(rows[String(weightClass)]).sort().join() !== start) differ.push(`${char} ${weightClass}`)
    }
    expect(differ).toEqual([])
  })

  it('판에 없는 글자 · 굵기는 시작판 칸 그대로(자취 no-data)', () => {
    const s = syllable('똠')
    expect(board.glyphs['똠']).toBeUndefined()
    const on = compose({ syllable: s, weight: 1, weightClass: 900, off: new Set(['seat']) }, ON)
    expect(stepOf(on, 'presetBoard').status).toBe('no-data')
    expect(on.boxes).toEqual(compose({ syllable: s, weight: 1, off: new Set(['seat']) }).boxes)
    const between = compose({ syllable: syllable('가'), weight: 1, weightClass: 450, off: new Set(['seat']) }, ON)
    expect(stepOf(between, 'presetBoard').status).toBe('no-data')
  })

  it('켠 칸에 기본 자모 획을 앉히면 칸마다 자리가 나온다(1,000자 × 100 · 400 · 900)', () => {
    const notes: string[] = []
    for (const char of Object.keys(board.glyphs)) for (const weightClass of [100, 400, 900]) {
      const on = compose({ syllable: syllable(char), weight: 1, weightClass }, ON)
      const seat = stepOf(on, 'seat')
      expect(seat.status).toBe('applied')
      expect(Object.keys(on.seats ?? {}).sort()).toEqual(Object.keys(on.boxes ?? {}).sort())
      for (const part of Object.keys(on.seats ?? {}) as Part[]) {
        const box = on.seats![part]!
        expect(Number.isFinite(box.x + box.y + box.width + box.height)).toBe(true)
        expect(box.width).toBeGreaterThan(0)
        expect(box.height).toBeGreaterThan(0)
      }
      if (seat.note) notes.push(`${char} ${weightClass}: ${seat.note}`)
    }
    // 맞추기가 덜 된 칸은 막지 않고 적어만 둔다(기록만 할 문제).
    if (notes.length) console.info(`획 앉히기 덜 맞은 칸 ${notes.length}: ${notes.slice(0, 5).join(' | ')}`)
  })
})
