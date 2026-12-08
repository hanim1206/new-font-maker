import { describe, expect, it } from 'vitest'
import type { DecomposedSyllable, LayoutType } from '../../src/types'
import { RECIPE, START_BOARD, compose } from './index'

/** 시작판 단계: 평균 칸 자료(세 뿌리 400판)를 글자마다 그대로 읽어 놓는지 본다. */
const FIRST = 19, VOWELS = 21, FINALS = 27, BASE = 0xac00
const BELOW = [8, 12, 13, 17, 18] // ㅗ ㅛ ㅜ ㅠ ㅡ
const layoutOf = (vowel: number, hasFinal: boolean): LayoutType => {
  const kind = START_BOARD.vowel[vowel][0].JU ? (BELOW.includes(vowel) ? 'horizontal' : 'vertical') : 'mixed'
  return `choseong-jungseong-${kind}${hasFinal ? '-jongseong' : ''}` as LayoutType
}
const syllable = (char: string): DecomposedSyllable => {
  const order = char.codePointAt(0)! - BASE
  const vowel = Math.floor(order / 28) % VOWELS
  return { char, choseong: null, jungseong: null, jongseong: null, layoutType: layoutOf(vowel, order % 28 > 0) } as unknown as DecomposedSyllable
}
const run = (char: string) => compose({ syllable: syllable(char), weight: 1 })
const spec = RECIPE.steps[0]

describe('시작판 자료', () => {
  it('차림표가 가리키는 판과 자료 파일에 적힌 원본이 같다(자리 · 판 · 지문)', () => {
    expect(spec.id).toBe('startBoard')
    expect(spec.data).toMatchObject({ file: START_BOARD.source.file, version: START_BOARD.source.version, sha256: START_BOARD.source.sha256, label: 'start' })
    expect(spec.status === 'ready' && spec.enabled && !!spec.basis).toBe(true)
  })
  it('935칸이 빠짐없이 있고(첫닿자 19 × 홀자 21 × 받침 유무 2, 홀자 56, 받침 27 × 자리 3) 값이 모두 수다', () => {
    const rows = [
      ...START_BOARD.first.flat(2),
      ...START_BOARD.vowel.flat().flatMap((cell) => Object.values(cell)),
      ...START_BOARD.final.flatMap((cell) => Object.values(cell)),
    ]
    expect([START_BOARD.first.length, START_BOARD.vowel.length, START_BOARD.final.length]).toEqual([FIRST, VOWELS, FINALS])
    expect(rows).toHaveLength(START_BOARD.source.cells)
    expect(rows.every((row) => row.length === 4 && row.every(Number.isFinite) && row[2] > 0 && row[3] > 0)).toBe(true)
    expect(START_BOARD.source.singleGlyphCells).toBe(FIRST * VOWELS)
  })
})

describe('시작판 단계', () => {
  it('받침 있는 글자: 첫닿자 · 홀자 · 받침 칸을 자료 값 그대로 놓는다', () => {
    const out = run('각')
    // 원본 cell_full 「첫닿자 ㄱ+ㅏ 받침」 = 왼 4.316 · 오른 51.154 · 위 10.756 · 아래 55.564 em %
    expect(out.boxes!.CH).toEqual({ x: 0.0432, y: 0.1076, width: 0.4684, height: 0.4481 })
    expect(Object.keys(out.boxes!).sort()).toEqual(['CH', 'JO', 'JU'])
    expect(out.trace[0]).toMatchObject({ status: 'applied', moved: ['CH', 'JU', 'JO'], materials: { shape: [], nameTable: 3, constants: {} }, data: spec.data, basis: spec.basis })
  })
  it('받침 없는 글자: 첫닿자 칸이 「글자 하나 × 세 폰트」 값이라고 자취에 적는다', () => {
    const out = run('가')
    // 원본 cell_full 「첫닿자 ㄱ+ㅏ」 = 왼 4.829 · 오른 50.000 · 위 14.538 · 아래 79.923 em %
    expect(out.boxes!.CH).toEqual({ x: 0.0483, y: 0.1454, width: 0.4517, height: 0.6538 })
    expect(out.boxes!.JO).toBeUndefined()
    expect(out.trace[0].note).toContain('one glyph')
  })
  it('섞임홀자는 세로 덩이 · 가로 덩이 칸을 따로 놓는다', () => {
    const out = run('괜')
    expect(Object.keys(out.boxes!).sort()).toEqual(['CH', 'JO', 'JU_H', 'JU_V'])
    expect(out.materials.nameTable).toBe(4)
  })
  it('11,172자 모두 칸이 나오고, 자료에서 읽은 값 말고는 아무것도 안 한다', () => {
    let count = 0
    for (let order = 0; order < FIRST * VOWELS * 28; order += 1) {
      const out = run(String.fromCodePoint(BASE + order))
      const first = Math.floor(order / (VOWELS * 28)), vowel = Math.floor(order / 28) % VOWELS, final = order % 28
      const [x, y, width, height] = START_BOARD.first[first][vowel][final ? 1 : 0]
      if (out.trace[0].status !== 'applied' || !out.boxes) throw new Error(`no cell: ${order}`)
      expect(out.boxes.CH).toEqual({ x, y, width, height })
      expect(!!out.boxes.JO).toBe(final > 0)
      expect(!!out.boxes.JU !== !!(out.boxes.JU_V && out.boxes.JU_H)).toBe(true)
      expect(out.trace.slice(1, -1).every((row) => (row.status === 'pending' || row.status === 'off') && row.after === out.boxes)).toBe(true)
      count += 1
    }
    expect(count).toBe(11172)
  })
  it('한글 글자 마디가 아니면 「자료 없음」으로 그대로 넘긴다', () => {
    for (const char of ['A', '1', 'ㄱ', '가나']) {
      const out = compose({ syllable: { char, layoutType: 'choseong-jungseong-vertical' } as unknown as DecomposedSyllable, weight: 1 })
      expect(out.trace[0].status).toBe('no-data')
      expect(out.boxes).toBeNull()
    }
  })
  it('굵기가 달라도 같은 400 판을 놓는다(굵어짐 단계는 미정)', () => {
    expect(compose({ syllable: syllable('한'), weight: 2 }).boxes).toEqual(run('한').boxes)
  })
  it('끄면 들어온 칸 그대로, 손으로 옮긴 칸은 시작판이 덮지 않는다', () => {
    const mine = { CH: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 } }
    expect(compose({ syllable: syllable('한'), boxes: mine, weight: 1, off: new Set(['startBoard']) }).boxes).toEqual(mine)
    const kept = compose({ syllable: syllable('한'), boxes: mine, weight: 1, keep: new Set(['CH'] as const) })
    expect(kept.boxes!.CH).toEqual(mine.CH)
    expect(kept.trace[0].kept).toEqual(['CH'])
    expect(kept.boxes!.JU).toEqual(run('한').boxes!.JU)
  })
})
