import type { Stem } from '../stemEngine/types'

/** 줄기 하나 고친 값: 옮김(em) · 두께 몫 */
export interface StemEdit { dx: number; dy: number; k: number }
export type StemEdits = Readonly<Record<number, StemEdit>>

type Vec = [number, number]

function nearestOn(points: readonly Vec[], closed: boolean, p: Vec): { at: number; tan: Vec } {
  let best = Infinity, at = 0, tan: Vec = [1, 0]
  const n = points.length
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = points[i], b = points[(i + 1) % n]
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l)))
    const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
    if (d < best) { best = d; at = i + t; tan = [dx / l, dy / l] }
  }
  return { at, tan }
}

const arcFrac = (P: readonly Vec[]) => {
  const arc = [0]
  for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const L = arc[arc.length - 1] || 1
  return arc.map((a) => a / L)
}

/** 점마다 옮김 값. 머리 · 맺음 옮김을 길이 비로 잇는다 */
function shiftOpen(P: readonly Vec[], head: Vec, tail: Vec): Vec[] {
  const f = arcFrac(P)
  return P.map((p, i) => [p[0] + head[0] * (1 - f[i]) + tail[0] * f[i], p[1] + head[1] * (1 - f[i]) + tail[1] * f[i]])
}

/**
 * 판에서 줄기를 끌어 고친 값을 뼈대에 입힌다(휨 · 규칙 전에).
 * - 고친 줄기: 열린 끝은 그대로 옮기고, 다른 줄기에 닿은 끝은 그 줄기를 따라 미끄러진다(떨어지지 않게).
 * - 고친 줄기에 끝이 닿아 있던 줄기: 그 끝만 같이 옮기고 다른 끝 쪽으로 차츰 0.
 * - 두께는 몫 k를 곱한다.
 */
export function applyEdits(stems: readonly Stem[], edits: StemEdits): Stem[] {
  const keys = Object.keys(edits).map(Number).filter((n) => {
    const e = edits[n]
    return e && (e.dx || e.dy || e.k !== 1)
  })
  if (!keys.length) return stems as Stem[]
  const byN = new Map(stems.map((s) => [s.n, s]))
  // 1) 고친 줄기 자체
  const moved = new Map<number, Stem>()
  for (const n of keys) {
    const s = byN.get(n)
    if (!s) continue
    const { dx, dy, k } = edits[n]
    const d: Vec = [dx, dy]
    if (s.closed) {
      moved.set(n, { ...s, points: s.points.map(([x, y]) => [x + dx, y + dy]), thickness: s.thickness.map((t) => t * k), ring: s.ring && { tx: s.ring.tx * k, ty: s.ring.ty * k } })
      continue
    }
    const slide = (partner: number | null, end: Vec): Vec => {
      const p = partner == null ? undefined : byN.get(partner)
      if (!p) return d
      const { tan } = nearestOn(p.points as Vec[], p.closed, end)
      const along = d[0] * tan[0] + d[1] * tan[1]
      return [tan[0] * along, tan[1] * along]
    }
    const P = s.points as Vec[]
    const head = slide(s.rel.head, P[0]), tail = slide(s.rel.tail, P[P.length - 1])
    moved.set(n, { ...s, points: shiftOpen(P, head, tail), thickness: s.thickness * k, widths: s.widths?.map((w) => w * k) })
  }
  // 2) 고친 줄기에 닿아 있던 끝
  return stems.map((s) => {
    const own = moved.get(s.n)
    if (own) return own
    if (s.closed) return s
    const P = s.points as Vec[]
    const follow = (partner: number | null, end: Vec): Vec => {
      if (partner == null || !moved.has(partner)) return [0, 0]
      const before = byN.get(partner)!, after = moved.get(partner)!
      const { at } = nearestOn(before.points as Vec[], before.closed, end)
      const i = Math.floor(at), t = at - i, m = before.points.length
      const j = before.closed ? (i + 1) % m : Math.min(i + 1, m - 1)
      const dv = (q: number): Vec => [after.points[q][0] - before.points[q][0], after.points[q][1] - before.points[q][1]]
      const a = dv(i), b = dv(j)
      return [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t]
    }
    const head = follow(s.rel.head, P[0]), tail = follow(s.rel.tail, P[P.length - 1])
    if (!head[0] && !head[1] && !tail[0] && !tail[1]) return s
    return { ...s, points: shiftOpen(P, head, tail) }
  })
}
