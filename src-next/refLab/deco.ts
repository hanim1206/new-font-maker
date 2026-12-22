/**
 * 장식 가르기: 뼈대(줄기)와 붓으로 그린 그림을 원본에서 빼고 남은 조각을
 * 자리(획 머리 · 끝 · 꺾임 · 몸통)별로 모아, 여러 글자에서 같은 꼴로 되풀이되면 「장식」, 들쭉날쭉하면 「결」로 가른다.
 * 조각의 꼴은 그 자리의 틀(획이 나가는 방향 u, 옆 방향 v, 반 두께 h) 안에서 본다 → 줄기 방향 · 굵기가 달라도 같은 장식이면 겹친다.
 */
import type { Stem } from '../stemEngine/types'
import type { Mask } from './image'

export type Spot = '머리' | '끝' | '꺾임' | '몸통'
export interface DecoGlyph { key: string; stems: Stem[]; ref: Mask; plain: Mask; scale: number }
export interface Anchor { glyph: string; spot: Spot; name: string; p: [number, number]; u: [number, number]; h: number }
export interface Piece {
  glyph: string
  /** +1 더한 조각(원본에만 있음) · −1 깎인 조각(붓 그림에만 있음) */
  sign: 1 | -1
  px: number[]
  spot: Spot
  /** 줄기 사전 이름(몸통 조각은 빈 글) */
  name: string
  /** 틀 안의 꼴(G × G 칸). 몸통 조각은 없음 */
  cell: Uint8Array | null
  kind: number
  verdict: '장식' | '결'
}
export interface DecoKind { spot: Spot; name: string; sign: 1 | -1; uses: number; glyphs: number; /** 같은 자리 · 같은 줄기 이름의 끝이 모두 몇 곳인가 */ chances: number; cell: Float32Array; verdict: '장식' | '결' }
export interface DecoOptions { minArea: number; reach: number; sameIoU: number; minUses: number; minGlyphs: number; minCover: number }
export const DECO_DEFAULT: DecoOptions = { minArea: 12, reach: 3, sameIoU: 0.4, minUses: 3, minGlyphs: 2, minCover: 0.3 }

export const G = 16
const SPAN = 2.5

/** 줄기 끝마다 틀 하나. 열린 머리 = 머리, 열린 맺음 = 끝, 다른 줄기에 닿은 끝 = 꺾임(이음 포함) */
export function anchorsOf(key: string, stems: Stem[], scale: number): Anchor[] {
  const out: Anchor[] = []
  for (const s of stems) {
    if (s.closed || s.points.length < 2) continue
    const n = s.points.length
    for (const e of [0, 1] as const) {
      const i = e === 0 ? 0 : n - 1
      const w = (s.widths ? s.widths[i] : s.thickness) * scale
      let j = i
      while (j !== (e === 0 ? n - 1 : 0) && Math.hypot(s.points[j][0] - s.points[i][0], s.points[j][1] - s.points[i][1]) * scale < Math.max(3, w * 0.4)) j += e === 0 ? 1 : -1
      const dx = s.points[i][0] - s.points[j][0], dy = s.points[i][1] - s.points[j][1], l = Math.hypot(dx, dy) || 1
      const u: [number, number] = [dx / l, dy / l]
      const rel = e === 0 ? s.rel.head : s.rel.tail
      const cap = rel === null ? s.cap[e] * scale : 0
      out.push({ glyph: key, spot: rel !== null ? '꺾임' : e === 0 ? '머리' : '끝', name: s.name, p: [s.points[i][0] * scale + u[0] * cap, s.points[i][1] * scale + u[1] * cap], u, h: w / 2 })
    }
  }
  return out
}

function blobs(a: Mask, b: Mask, minArea: number): number[][] {
  const { w, h } = a, seen = new Uint8Array(w * h), out: number[][] = []
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !a.d[s] || b.d[s]) continue
    const px: number[] = [], st = [s]
    seen[s] = 1
    while (st.length) {
      const i = st.pop()!
      px.push(i)
      const x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && a.d[j] && !b.d[j]) { seen[j] = 1; st.push(j) }
    }
    if (px.length >= minArea) out.push(px)
  }
  return out
}

const iou = (a: Uint8Array, m: Float32Array, n: number) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { const b = m[k] / n >= 0.5 ? 1 : 0; if (a[k] && b) i++; if (a[k] || b) u++ } return u ? i / u : 0 }

/** 조각 하나(좌표는 그 글자의 틀과 같은 좌표계의 칸 가운데들) */
export interface RawPiece { glyph: string; sign: 1 | -1; px: number[]; xy: (i: number) => [number, number] }

export function sortDeco(glyphs: DecoGlyph[], opt: DecoOptions = DECO_DEFAULT): { pieces: Piece[]; kinds: DecoKind[]; anchors: Anchor[] } {
  const raw: RawPiece[] = [], anchors: Anchor[] = []
  for (const g of glyphs) {
    anchors.push(...anchorsOf(g.key, g.stems, g.scale))
    const W = g.ref.w
    const xy = (i: number): [number, number] => [(i % W) + 0.5, Math.floor(i / W) + 0.5]
    for (const sign of [1, -1] as const) for (const px of blobs(sign === 1 ? g.ref : g.plain, sign === 1 ? g.plain : g.ref, opt.minArea)) raw.push({ glyph: g.key, sign, px, xy })
  }
  return sortPieces(raw, anchors, opt)
}

/** 뼈대를 어떻게 얻었든(줄기 자료 · 사전 맞춤) 조각과 끝 틀만 있으면 가른다 */
export function sortPieces(raw: RawPiece[], anchors: Anchor[], opt: DecoOptions = DECO_DEFAULT): { pieces: Piece[]; kinds: DecoKind[]; anchors: Anchor[] } {
  const pieces: Piece[] = []
  for (const r of raw) {
    const an = anchors.filter((a) => a.glyph === r.glyph)
    let cx = 0, cy = 0
    for (const i of r.px) { const q = r.xy(i); cx += q[0]; cy += q[1] }
    cx /= r.px.length; cy /= r.px.length
    let best: Anchor | null = null, bd = Infinity
    for (const a of an) { const d = Math.hypot(cx - a.p[0], cy - a.p[1]) / a.h; if (d < opt.reach && d < bd) { bd = d; best = a } }
    let cell: Uint8Array | null = null
    if (best) {
      cell = new Uint8Array(G * G)
      const { p, u, h } = best
      for (const i of r.px) {
        const q = r.xy(i), x = q[0] - p[0], y = q[1] - p[1]
        const a = (x * u[0] + y * u[1]) / h, b = (-x * u[1] + y * u[0]) / h
        const ca = Math.floor(((a + SPAN) / (2 * SPAN)) * G), cb = Math.floor(((b + SPAN) / (2 * SPAN)) * G)
        if (ca >= 0 && ca < G && cb >= 0 && cb < G) cell[cb * G + ca] = 1
      }
    }
    pieces.push({ glyph: r.glyph, sign: r.sign, px: r.px, spot: best ? best.spot : '몸통', name: best ? best.name : '', cell, kind: -1, verdict: '결' })
  }
  // 같은 자리 · 같은 부호에서 꼴이 겹치는 조각끼리 한 본으로
  const groups: { spot: Spot; sign: 1 | -1; sum: Float32Array; members: Piece[] }[] = []
  for (const q of pieces) {
    if (!q.cell) continue
    let bi = -1, bv = opt.sameIoU
    groups.forEach((g, i) => { if (g.spot !== q.spot || g.sign !== q.sign) return; const v = iou(q.cell!, g.sum, g.members.length); if (v >= bv) { bv = v; bi = i } })
    if (bi < 0) { groups.push({ spot: q.spot, sign: q.sign, sum: Float32Array.from(q.cell), members: [q] }); q.kind = groups.length - 1 } else { const g = groups[bi]; for (let k = 0; k < g.sum.length; k++) g.sum[k] += q.cell[k]; g.members.push(q); q.kind = bi }
  }
  const kinds: DecoKind[] = groups.map((g) => {
    const names = new Map<string, number>()
    for (const m of g.members) names.set(m.name, (names.get(m.name) ?? 0) + 1)
    const name = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0]
    const chances = anchors.filter((a) => a.spot === g.spot && names.has(a.name)).length
    const gl = new Set(g.members.map((m) => m.glyph)).size
    const verdict = g.members.length >= opt.minUses && gl >= opt.minGlyphs && g.members.length / Math.max(1, chances) >= opt.minCover ? '장식' : '결'
    for (const m of g.members) m.verdict = verdict
    return { spot: g.spot, name, sign: g.sign, uses: g.members.length, glyphs: gl, chances, cell: g.sum.map((v) => v / g.members.length), verdict }
  })
  return { pieces, kinds, anchors }
}
