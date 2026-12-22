/**
 * 사전으로 맞춘 글자들의 남은 조각(결을 입힌 뒤)을 줄기 끝 틀에서 보고, 여러 글자에서 되풀이되면 장식 · 아니면 결로 가른다.
 * 가르는 법은 refLab/deco.ts와 한 벌.
 */
import type { CellResult } from './analyze'
import { blobsOf, grainMask } from './deco'
import { centerline } from './model'
import { sortPieces, DECO_DEFAULT, type Anchor, type RawPiece, type DecoOptions } from '../refLab/deco'

export function recurDecos(cells: CellResult[], nibW: number, band: number, minArea: number, opt: DecoOptions = DECO_DEFAULT) {
  const anchors: Anchor[] = [], raw: RawPiece[] = []
  cells.forEach((c, ci) => {
    const key = `${ci}${c.ch}`
    for (const s of c.fit.stems) {
      if (s.closed) continue
      const ln = centerline(s), n = ln.length
      if (n < 2) continue
      const h = Math.max(2, (nibW * s.k) / 2)
      for (const e of [0, 1] as const) {
        const i = e === 0 ? 0 : n - 1
        let j = i
        while (j !== (e === 0 ? n - 1 : 0) && Math.hypot(ln[j][0] - ln[i][0], ln[j][1] - ln[i][1]) < Math.max(3, h * 0.8)) j += e === 0 ? 1 : -1
        const dx = ln[i][0] - ln[j][0], dy = ln[i][1] - ln[j][1], l = Math.hypot(dx, dy) || 1
        const rel = e === 0 ? s.rel.head : s.rel.tail
        anchors.push({ glyph: key, spot: rel !== null ? '꺾임' : e === 0 ? '머리' : '끝', name: s.name, p: [ln[i][0], ln[i][1]], u: [dx / l, dy / l], h })
      }
    }
    const g = c.fit.grid
    const xy = (i: number): [number, number] => { const x = i % g.w, y = (i - x) / g.w; return [g.x0 + (x + 0.5) / g.scale, g.y0 + (y + 0.5) / g.scale] }
    for (const d of blobsOf(c.fit, grainMask(c.fit, band), minArea)) raw.push({ glyph: key, sign: d.sign, px: d.pix, xy })
  })
  return sortPieces(raw, anchors, opt)
}
