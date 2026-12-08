import type { BoxConfig } from '../../src/types'
import type { Boxes } from './types'
import { GAP_MIN, measureGap } from './gapMin'
import type { GapMinRow } from './gapMin'
import type { EngineState, StepContext, StepFn, StepOutcome } from './types'
import rulesR83 from './data/gapPush-rules-r83.json'

/**
 * 틈 밀기 격리 표본(W07, 돌고래 R46 · 하니무스 진행 지시 2026-12-08). 차림표 단계가 아니다 — 어느 compose도 이 함수를 부르지 않는다(기본 꺼짐).
 * 시험과 셈 도구만 부른다. 최소값 밑 첫닿자를 큰 줄기 반대쪽(가장 가까운 자리에서 멀어지는 쪽)으로 옮긴다(C040 5).
 * 넘치면(em 상자 밖) 칸을 줄인다 — 바깥 끝은 그대로 두고 큰 줄기 쪽만(C041 틈 → 칸). 굵기는 건드리지 않고 남은 넘침은 자취에만 적는다.
 * 예외(C049 이름 목록의 끝 갈래)는 엔진이 자모 이름을 모르므로 부르는 쪽이 `exempt`로 준다. keep 첫닿자는 옮기지 않는다(C037).
 */

/** 한 번 옮긴 뒤 다시 재어 아직 밑이면 또 옮기는 최대 횟수. */
const PUSH_ROUNDS = 4
/** 옮길 양에 더하는 여유(칸). 다시 칠할 때 반 칸 흔들림을 덮는다. */
const PUSH_SLACK_CELLS = 0.5
/** 겹침 두 축 비교(끄개 overlapAxis 'scan'): 반 칸씩 훑는 걸음과 끝(칸). */
const SCAN_STEP_CELLS = 0.5
const SCAN_LIMIT_CELLS = 40

/**
 * 걸음 규칙 끄개(#83 W07 걸음 규칙 판단 대기, 비버 카드 0312). 기본 = PUSH_RULES_OFF(지금 그대로). 켠 길은 시험에서만 부른다.
 * minimum: 'last' = 걸음마다 다시 잰 최소값 · 'max' = 지금까지 잰 최소값 중 가장 큰 것(갈래가 걸음 사이에 뒤집혀도 덜 밀지 않음).
 * overlapAxis: 'centroid' = 겹치면 두 잉크 무게 가운데 쪽 한 축 · 'scan' = 겹치면 두 축을 반 칸씩 훑어 최소값에 먼저 닿는 축으로 그만큼만.
 */
export interface PushRules { minimum: 'last' | 'max'; overlapAxis: 'centroid' | 'scan' }
export const PUSH_RULES_OFF: PushRules = { minimum: 'last', overlapAxis: 'centroid' }
export const PUSH_RULES_R83: PushRules = { minimum: 'max', overlapAxis: 'scan' }

/** 조작 전 기준 칸(T8 ㉡, 비버 카드 0240): 같은 글자 · 같은 굵기 · 같은 차림표로 keep 없이 돌린 칸. 부르는 쪽이 채운다. */
export interface GapReference { char: string; weightClass: number; boxes: Boxes }

export interface GapPushResult {
  state: EngineState
  /** 처음 잰 줄. */
  before: GapMinRow | null
  /** 마지막에 잰 줄(안 옮겼으면 before와 같음). */
  after: GapMinRow | null
  /** 첫닿자를 옮긴 양(em, x · y). */
  moved: { x: number; y: number }
  /** 칸을 줄인 양(em, 폭 · 높이). */
  shrunk: { width: number; height: number }
  /** 왜 안 옮겼나 · 넘쳤나. */
  note: string
  /** reference를 줬을 때만: 기준에서는 최소값 이상이었는데 지금 밑(㉡ 새로 들어옴). */
  newlyBelow?: boolean
  /** minimum 'max'일 때만: 판정에 쓴 가장 큰 최소값(칸)과 그 값으로 본 아직 밑. */
  maxMinimumPx?: number
  stillBelowByMax?: boolean
}

/** 잉크 칸의 무게 가운데(판 칸 번호). */
function centerOf(width: number, mask: Uint8Array): { row: number; column: number } {
  let rows = 0, columns = 0, count = 0
  for (let at = 0; at < mask.length; at += 1) {
    if (!mask[at]) continue
    rows += Math.floor(at / width); columns += at % width; count += 1
  }
  return count ? { row: rows / count, column: columns / count } : { row: 0, column: 0 }
}

/** 첫닿자와 큰 줄기가 겹친 칸이 가로로 더 넓다 = 보와 겹침(기둥과 겹치면 세로로 더 길다). */
function beamHit(width: number, first: Uint8Array, stem: Uint8Array): boolean {
  let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity
  for (let at = 0; at < first.length; at += 1) {
    if (!first[at] || !stem[at]) continue
    const row = Math.floor(at / width), column = at % width
    top = Math.min(top, row); bottom = Math.max(bottom, row); left = Math.min(left, column); right = Math.max(right, column)
  }
  return Number.isFinite(top) && right - left > bottom - top
}

export function pushSample(state: EngineState, context: StepContext, exempt = false, reference?: GapReference, rules: PushRules = PUSH_RULES_OFF): GapPushResult {
  const first = measureGap(state, context)
  if (typeof first === 'string') return { state, before: null, after: null, moved: { x: 0, y: 0 }, shrunk: { width: 0, height: 0 }, note: first }
  const before = first.row
  // 기준 칸: 주지 않으면 이 줄들은 아무것도 안 한다(결과 키도 안 생김).
  let newly: boolean | undefined
  let referenceNote = ''
  if (reference) {
    if (reference.char !== state.syllable.char || reference.weightClass !== context.weightClass) { newly = false; referenceNote = 'reference mismatch (ignored)' }
    else {
      const base = measureGap({ ...state, boxes: reference.boxes }, context)
      newly = typeof base !== 'string' && !base.row.noStem && base.row.minimumPx !== null && !base.row.below && before.below
      if (newly) referenceNote = 'newly below (reference)'
    }
  }
  const tail = (note: string) => (referenceNote ? `${note}; ${referenceNote}` : note)
  const extra = reference ? { newlyBelow: newly } : {}
  const same = (note: string): GapPushResult => ({ state, before, after: before, moved: { x: 0, y: 0 }, shrunk: { width: 0, height: 0 }, note: tail(note), ...extra })
  if (!before.below || before.minimumPx === null) return same('not below minimum')
  if (exempt && !newly) return same('exempt (caller: C049 named end branch)')
  if (context.keep.has('CH')) return same('kept by user: below minimum left as is (C037)')
  const cell = 1 / GAP_MIN.cellsPerEm
  let maxSeen = before.minimumPx
  const minimumOf = (row: GapMinRow) => (rules.minimum === 'max' ? Math.max(maxSeen, row.minimumPx ?? 0) : row.minimumPx!)
  const belowOf = (row: GapMinRow) => (rules.minimum === 'max' ? row.gapPx < minimumOf(row) : row.below)
  const seen = (row: GapMinRow) => { if (row.minimumPx !== null) maxSeen = Math.max(maxSeen, row.minimumPx) }
  let box: BoxConfig = { ...state.boxes!.CH! }
  let current = first, rounds = 0
  const total = { x: 0, y: 0 }
  while (belowOf(current.row) && rounds < PUSH_ROUNDS) {
    rounds += 1
    const { point, stemPoint } = current
    if (!point || !stemPoint) break
    // 큰 줄기 자리에서 첫닿자 자리로 향하는 쪽, 더 큰 축 하나로만 민다(옆 = 왼쪽, 아래 = 위쪽이 보통).
    const overlap = point.row === stemPoint.row && point.column === stemPoint.column && current.stem
    let along: 'x' | 'y', sign: number
    if (overlap && current.layout === 'mixed' && beamHit(current.raster.width, current.first, current.stem!)) {
      // 섞임 홀자에서 보와 겹치면 보만 본다: 첫닿자는 늘 보 위에 있으니 위로(옆으로 밀면 보에서 못 벗어남, 휨 · 홽 900).
      along = 'y'; sign = -1
    } else {
      // 겹치면 가장 가까운 두 자리가 한 칸이라 쪽이 없다 → 두 잉크의 무게 가운데로 쪽을 잡는다.
      const from = overlap ? centerOf(current.raster.width, current.stem!) : stemPoint
      const to = overlap ? centerOf(current.raster.width, current.first) : point
      const dx = to.column - from.column, dy = to.row - from.row
      along = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
      sign = (along === 'x' ? dx : dy) >= 0 ? 1 : -1
      if (overlap && rules.overlapAxis === 'scan') {
        // 두 축을 반 칸씩 훑어 최소값에 먼저 닿는 축 · 양(같으면 x 먼저).
        let best: { along: 'x' | 'y'; sign: number; cells: number } | null = null
        for (const [axis, axisSign] of [['x', dx >= 0 ? 1 : -1], ['y', dy >= 0 ? 1 : -1]] as const) {
          for (let cells = SCAN_STEP_CELLS; cells <= SCAN_LIMIT_CELLS; cells += SCAN_STEP_CELLS) {
            const trial = measureGap({ ...state, boxes: { ...state.boxes, CH: { ...box, [axis]: box[axis] + axisSign * cells * cell } } }, context)
            if (typeof trial !== 'string' && trial.row.gapPx >= minimumOf(trial.row)) { if (!best || cells < best.cells) best = { along: axis, sign: axisSign, cells }; break }
          }
        }
        if (best) {
          along = best.along; sign = best.sign
          const need = best.cells * cell * sign
          box = { ...box, [along]: box[along] + need }
          total[along] += need
          const next = measureGap({ ...state, boxes: { ...state.boxes, CH: box } }, context)
          if (typeof next === 'string') break
          current = next; seen(current.row)
          continue
        }
      }
    }
    const need = (minimumOf(current.row) - current.row.gapPx + PUSH_SLACK_CELLS) * cell * sign
    box = { ...box, [along]: box[along] + need }
    total[along] += need
    const next = measureGap({ ...state, boxes: { ...state.boxes, CH: box } }, context)
    if (typeof next === 'string') break
    current = next; seen(current.row)
  }
  // 넘침: em 상자(0~1) 밖으로 나간 몫만큼 바깥 끝을 상자 끝에 두고 칸을 줄인다.
  const shrunk = { width: 0, height: 0 }
  if (box.x < 0) { shrunk.width = -box.x; box = { ...box, x: 0, width: box.width + box.x } }
  if (box.y < 0) { shrunk.height = -box.y; box = { ...box, y: 0, height: box.height + box.y } }
  if (box.x + box.width > 1) { shrunk.width += box.x + box.width - 1; box = { ...box, width: 1 - box.x } }
  if (box.y + box.height > 1) { shrunk.height += box.y + box.height - 1; box = { ...box, height: 1 - box.y } }
  const out: EngineState = { ...state, boxes: { ...state.boxes, CH: box } }
  const last = shrunk.width || shrunk.height ? measureGap(out, context) : current
  const after = typeof last === 'string' ? current.row : last.row
  seen(after)
  const stillBelow = belowOf(after)
  const notes = [`pushed ${rounds} round(s)`]
  if (shrunk.width || shrunk.height) notes.push('overflow: cell shrunk (C041 gap → cell)')
  if (stillBelow) notes.push('still below minimum (weight untouched)')
  const byMax = rules.minimum === 'max' ? { maxMinimumPx: maxSeen, stillBelowByMax: stillBelow } : {}
  return { state: out, before, after, moved: total, shrunk, note: tail(notes.join('; ')), ...extra, ...byMax }
}

/**
 * 틈 밀기 단계 계산(비버 카드 0400 #83 추천안 판: ⓑ 재료 파일 한 장 · ⓒ 입력 칸 · ⓓ 따로 검수 안 밂 · ⓔ ㉠만).
 * 차림표 STEPS에 등록하지 않는다 — 차림표의 gapPush는 미정 · 꺼짐 껍데기이고, 이 계산은 시험이 steps 인자로만 넘긴다.
 * 재료 판(spec.data.version)이 이 파일의 판과 다르면 자료 없음.
 */
export const GAP_PUSH_RULES_DATA = rulesR83 as { schema: string; version: string; source: string; rules: PushRules; review: 'skip'; reference: 'none' }
const STEP_SHAPE = ['inkDistance', 'stemRun', 'firstOpening']
export const gapPushStep: StepFn = (state, context): StepOutcome => {
  const none = (note: string): StepOutcome => ({ state: { ...state, boxes: null }, materials: { shape: [], nameTable: 0, constants: {} }, note })
  if (context.spec.data?.version !== GAP_PUSH_RULES_DATA.version) return none(`gap push rules: version ${context.spec.data?.version ?? 'none'} != ${GAP_PUSH_RULES_DATA.version}`)
  const tag = context.gapTag ?? null
  const rules = GAP_PUSH_RULES_DATA.rules
  if (tag === 'review') {
    // ⓓ 따로 검수 칸은 안 민다. 잰 줄과 꼬리표만 자취에.
    const measured = measureGap(state, context)
    const row = typeof measured === 'string' ? null : measured.row
    return { state, materials: { shape: STEP_SHAPE, nameTable: 0, constants: {} }, note: 'review (caller tag): not pushed', detail: [{ tag, before: row, after: row, moved: { x: 0, y: 0 }, shrunk: { width: 0, height: 0 } }] }
  }
  const out = pushSample(state, context, tag === 'exempt', undefined, rules)
  if (!out.state.boxes) return none(out.note)
  return {
    state: out.state,
    materials: { shape: STEP_SHAPE, nameTable: 0, constants: (out.maxMinimumPx === undefined ? {} : { 'minimumPx.max': out.maxMinimumPx }) as Record<string, number> },
    note: out.note,
    detail: [{ tag, before: out.before, after: out.after, moved: out.moved, shrunk: out.shrunk }],
  }
}
