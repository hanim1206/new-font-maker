import type { BoxConfig } from '../../src/types'
import { GAP_MIN, measureGap } from './gapMin'
import type { GapMinRow } from './gapMin'
import type { EngineState, StepContext } from './types'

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

export function pushSample(state: EngineState, context: StepContext, exempt = false): GapPushResult {
  const first = measureGap(state, context)
  if (typeof first === 'string') return { state, before: null, after: null, moved: { x: 0, y: 0 }, shrunk: { width: 0, height: 0 }, note: first }
  const before = first.row
  const same = (note: string): GapPushResult => ({ state, before, after: before, moved: { x: 0, y: 0 }, shrunk: { width: 0, height: 0 }, note })
  if (!before.below || before.minimumPx === null) return same('not below minimum')
  if (exempt) return same('exempt (caller: C049 named end branch)')
  if (context.keep.has('CH')) return same('kept by user: below minimum left as is (C037)')
  const cell = 1 / GAP_MIN.cellsPerEm
  let box: BoxConfig = { ...state.boxes!.CH! }
  let current = first, rounds = 0
  const total = { x: 0, y: 0 }
  while (current.row.below && rounds < PUSH_ROUNDS) {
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
    }
    const need = (current.row.minimumPx! - current.row.gapPx + PUSH_SLACK_CELLS) * cell * sign
    box = { ...box, [along]: box[along] + need }
    total[along] += need
    const next = measureGap({ ...state, boxes: { ...state.boxes, CH: box } }, context)
    if (typeof next === 'string') break
    current = next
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
  const notes = [`pushed ${rounds} round(s)`]
  if (shrunk.width || shrunk.height) notes.push('overflow: cell shrunk (C041 gap → cell)')
  if (after.below) notes.push('still below minimum (weight untouched)')
  return { state: out, before, after, moved: total, shrunk, note: notes.join('; ') }
}
