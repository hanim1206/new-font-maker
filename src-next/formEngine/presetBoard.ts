import type { BoxConfig, Part } from '../../src/types'
import type { Boxes, MaterialRef, StepFn } from './types'

/**
 * 잠정 프리셋: 거북이 프리셋 집계(굵기 100~900, 1,000자)의 자소 면을 칸으로 놓는다.
 * 「잠정」(검수 전)이다. 판정 재료로 쓰지 않는다 — 차림표에서 꺼 두고, 실험에서만 켠다(부엉이 배정 typetalog PR#63 7460385621).
 * 자료는 크기가 커서(약 1.3MB) 엔진에 싣지 않는다. 쓰는 쪽이 `loadPresetBoard`로 넣는다.
 * 기준판(run9 · run10 …)을 바꾸려면 `scripts/form-engine/build_preset_board.py`로 새 판을 만들고 차림표 `data.version`만 바꾼다.
 */
type Row = [number, number, number, number]
type PresetPart = 'CH' | 'JU' | 'JU_V' | 'JU_H' | 'JO'
export interface PresetBoard {
  schema: 'form-engine-preset-board-v1'
  label: 'provisional'
  labelKo: string
  source: { run: string; dir: string; by: string; files: Record<string, string> }
  unit: string
  weights: number[]
  /** 글자 → 굵기 → 거북이 집계의 상태(확인 · 따로 검수 · 거름 후보). */
  status: Record<string, Record<string, string>>
  /** 글자 → 굵기 → 자소 면 [x, y, 너비, 높이]. */
  glyphs: Record<string, Record<string, Partial<Record<PresetPart, Row>>>>
}

const PARTS: readonly PresetPart[] = ['CH', 'JU', 'JU_V', 'JU_H', 'JO']
let loaded: PresetBoard | null = null
let loadedSha256: string | null = null

/** 자료가 약속을 지키는지(어긴 것을 글로). `expect`를 주면 판 이름도 맞춰 본다. */
export function presetBoardProblems(board: PresetBoard, expect?: MaterialRef | null, sha256?: string | null): string[] {
  const out: string[] = []
  if (board.schema !== 'form-engine-preset-board-v1') out.push('schema가 다르다')
  if (board.label !== 'provisional') out.push('잠정 표시가 없다')
  if (!board.source?.run) out.push('판 이름이 없다')
  if (expect && expect.version !== board.source?.run) out.push(`판이 다르다: 차림표 ${expect.version} · 자료 ${board.source?.run}`)
  if (expect?.sha256 && expect.sha256 !== sha256) out.push(`지문이 다르다: 차림표 ${expect.sha256.slice(0, 12)} · 자료 ${sha256 ? sha256.slice(0, 12) : '없음'}`)
  return out
}

/**
 * 잠정 프리셋 자료를 넣는다(실험 · 시험용). 약속을 어기면 넣지 않고 던진다.
 * `sha256` = 읽은 파일 바이트의 지문(16진수). 엔진은 파일을 읽지 않으므로 부르는 쪽이 잰다. 차림표 `data.sha256`과 다르면 이름이 같아도 받지 않는다.
 */
export function loadPresetBoard(board: PresetBoard, expect?: MaterialRef | null, sha256?: string | null) {
  const problems = presetBoardProblems(board, expect, sha256)
  if (problems.length) throw new Error(`잠정 프리셋 자료가 약속을 어겼다: ${problems.join(' / ')}`)
  loaded = board
  loadedSha256 = sha256 ?? null
}
export function unloadPresetBoard() {
  loaded = null
  loadedSha256 = null
}

const boxOf = ([x, y, width, height]: Row): BoxConfig => ({ x, y, width, height })

export const presetBoard: StepFn = (state, context) => {
  const none = (note: string) => ({ state: { ...state, boxes: null }, materials: { shape: [], nameTable: 0, constants: {} }, note })
  if (!loaded) return none('provisional preset not loaded')
  if (context.spec.data && context.spec.data.version !== loaded.source.run) return none(`provisional preset version mismatch: recipe ${context.spec.data.version}, loaded ${loaded.source.run}`)
  if (context.spec.data?.sha256 && context.spec.data.sha256 !== loadedSha256) return none(`provisional preset fingerprint mismatch: recipe ${context.spec.data.sha256.slice(0, 12)}, loaded ${loadedSha256 ? loadedSha256.slice(0, 12) : 'none'}`)
  const weightClass = context.weightClass
  if (weightClass === undefined) return none('no weight class given')
  const row = loaded.glyphs[state.syllable.char]?.[String(weightClass)]
  if (!row) return none(`no provisional preset cell (${loaded.source.run}, ${weightClass})`)
  const boxes: Boxes = {}
  for (const part of PARTS) {
    const cell = row[part]
    if (cell) boxes[part as Part] = boxOf(cell)
  }
  const status = loaded.status[state.syllable.char]?.[String(weightClass)] ?? null
  return {
    state: { ...state, boxes },
    materials: { shape: [], nameTable: Object.keys(boxes).length, constants: {} },
    note: `PROVISIONAL (${loaded.source.run}, not review-passed; not verdict material) — ${context.spec.note}`,
    detail: [{ provisional: true, run: loaded.source.run, weightClass, status }],
  }
}
