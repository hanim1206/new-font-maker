import type { BoxConfig } from '../../src/types'
import board from './data/startBoard-3g-400.json'
import type { Boxes, StepFn } from './types'

/**
 * 시작판: 연구에서 잰 평균 칸(이름 표)을 처음 자리로 놓는다. 「연구 기준 · 임시 출발점」이지 정답이 아니다.
 * 칸의 뜻은 em 상자 0~1 안의 잉크 상자다(자료 파일의 `unit`). 자료는 `scripts/form-engine/build_start_board.py`가 만든다.
 * 여기에는 값이 없다 — 글자를 첫닿자 · 홀자 · 받침 번호로 풀어 자료 파일의 칸을 읽기만 한다.
 */
type Row = number[]
interface StartBoard {
  source: { file: string; version: string; sha256: string; cells: number; singleGlyphCells: number }
  unit: string
  layout: Record<string, string>
  /** [첫닿자 번호][홀자 번호][받침 없음 · 있음] */
  first: Row[][][]
  /** [홀자 번호][받침 없음 · 있음] → 통짜(JU) 또는 섞임 두 덩이(JU_V · JU_H) */
  vowel: Partial<Record<'JU' | 'JU_V' | 'JU_H', Row>>[][]
  /** [받침 번호(첫 받침이 0)] → 홀자 자리(옆 · 아래 · 섞임)별 칸 */
  final: Record<string, Row>[]
}
export const START_BOARD = board as unknown as StartBoard

/** 유니코드 한글 글자 마디의 첫 글자 번호와 짜임 수(유니코드 표준의 값, 연구 값 아님). */
const SYLLABLE_BASE = 44032
const VOWEL_COUNT = 21
const FINAL_SLOTS = 28

const boxOf = ([x, y, width, height]: Row): BoxConfig => ({ x, y, width, height })

/** 글자 마디를 번호로 푼다(유니코드 차례: 0 = 가). 글자 마디가 아니면 order가 0보다 작거나 글자가 둘 이상이다. */
export function glyphNumbers(char: string) {
  const order = (char.codePointAt(0) ?? 0) - SYLLABLE_BASE
  return { order, first: Math.floor(order / (VOWEL_COUNT * FINAL_SLOTS)), vowel: Math.floor(order / FINAL_SLOTS) % VOWEL_COUNT, final: order % FINAL_SLOTS }
}

export const startBoard: StepFn = (state) => {
  const none = (note: string) => ({ state: { ...state, boxes: null }, materials: { shape: [], nameTable: 0, constants: {} }, note })
  const place = START_BOARD.layout[state.syllable.layoutType]
  const { order, first, vowel, final } = glyphNumbers(state.syllable.char)
  const hasFinal = final > 0 ? 1 : 0
  const firstRow = START_BOARD.first[first]?.[vowel]?.[hasFinal]
  if (order < 0 || state.syllable.char.length !== 1 || !place || !firstRow) return none('not a composed syllable: no start-board cell')
  const boxes: Boxes = { CH: boxOf(firstRow) }
  const vowelRows = START_BOARD.vowel[vowel][hasFinal]
  let cells = 1
  for (const part of ['JU', 'JU_V', 'JU_H'] as const) {
    const row = vowelRows[part]
    if (row) { boxes[part] = boxOf(row); cells += 1 }
  }
  if (hasFinal) {
    const row = START_BOARD.final[final - 1]?.[place]
    if (!row) return none('no start-board cell for this final')
    boxes.JO = boxOf(row)
    cells += 1
  }
  return {
    state: { ...state, boxes },
    materials: { shape: [], nameTable: cells, constants: {} },
    note: hasFinal ? 'average cells (three roots)' : 'average cells (three roots); first-consonant cell is one glyph x three fonts',
  }
}
