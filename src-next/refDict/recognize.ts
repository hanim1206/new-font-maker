/**
 * 사전 먼저 분석기 · 글자 유추.
 * 칸마다 사전의 모든 글자를 그 칸에 놓고 붓으로 그어 견준다(거친 격자).
 * 위쪽 후보 몇 자는 자소 묶음 자리까지 맞춰 본 뒤 가장 잘 맞는 글자를 고른다.
 * 즉 「어떤 글자의 줄기 짜임으로 이 그림이 가장 잘 설명되나」로 글자를 정한다.
 */
import type { Cell } from './cells'
import type { Dict } from './dict'
import type { Grid } from './nib'
import type { Tools } from './fit'
import { CellFit, descend, scanGroups } from './fit'
import { placeStems, shrink } from './analyze'

export interface Guess { ch: string; score: number; iou: number }

export function recognize(dict: Dict, cell: Cell, fine: { grid: Grid; d: Uint8Array }, tools: Tools, top = 6): Guess[] {
  const f1 = Math.max(1, Math.round(Math.max(fine.grid.w, fine.grid.h) / 56))
  const tiny = shrink(fine.grid, fine.d, f1)
  const first: Guess[] = []
  for (const ch of dict.chars()) {
    const stems = placeStems(dict, ch, cell)
    if (!stems) continue
    const fit = new CellFit(tiny.grid, tiny.d, stems, tools)
    first.push({ ch, score: fit.score(), iou: fit.iou() })
  }
  first.sort((a, b) => a.score - b.score)
  const f2 = Math.max(1, Math.round(Math.max(fine.grid.w, fine.grid.h) / 120))
  const small = shrink(fine.grid, fine.d, f2)
  const hh = tools.nib.h / 2
  const out: Guess[] = []
  for (const g of first.slice(0, top * 4)) {
    const fit = new CellFit(small.grid, small.d, placeStems(dict, g.ch, cell)!, tools)
    scanGroups(fit, { x0: cell.x0 + hh, y0: cell.y0 + hh, x1: cell.x1 - hh, y1: cell.y1 - hh }, 10)
    descend(fit, { groups: true, steps: [16, 8] })
    descend(fit, { stems: true, bend: true, steps: [8, 4] })
    out.push({ ch: g.ch, score: fit.score(), iou: fit.iou() })
  }
  return out.sort((a, b) => a.score - b.score).slice(0, top)
}
