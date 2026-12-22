/**
 * 사전 먼저 분석기 · 글자 칸 나누기.
 * 덩어리를 줄로 묶고(세로로 겹치는 것끼리), 줄 안에서 「같은 너비 칸」에 가장 잘 맞게 나눈다.
 */
import type { Mask } from './image'
import { blobs } from './image'

export interface Cell { x0: number; y0: number; x1: number; y1: number; row: number; blobIds: number[] }

interface Span { a: number; b: number; ids: number[] }

function mergeSpans(items: { a: number; b: number; id: number }[], slack: number): Span[] {
  const sorted = items.slice().sort((p, q) => p.a - q.a)
  const out: Span[] = []
  for (const it of sorted) {
    const last = out[out.length - 1]
    if (last && it.a <= last.b + slack) { last.b = Math.max(last.b, it.b); last.ids.push(it.id) }
    else out.push({ a: it.a, b: it.b, ids: [it.id] })
  }
  return out
}

export function cellsOf(m: Mask, want?: number): { cells: Cell[]; labels: Int32Array } {
  const { labels, list } = blobs(m)
  const total = list.reduce((a, b) => a + b.area, 0)
  const big = list.filter((b) => b.area > total * 0.0005)
  const byId = new Map(list.map((b) => [b.id, b]))
  // 줄 묶기: 세로로 겹치는 덩어리끼리가 처음 줄. 한 글자 안에서 위아래로 떨어진 낱자(받침 · 가로 홀자)는 줄이 갈리므로,
  // 줄 사이 틈이 작은 것부터 차례로 붙여 보며 글자 수(want)에 가장 잘 맞는 묶음을 고른다
  const raw = mergeSpans(big.map((b) => ({ a: b.y0, b: b.y1, id: b.id })), -1)
  const gaps = raw.slice(1).map((r, i) => r.a - raw[i].b).sort((x, y) => x - y)
  let found: { cells: Cell[]; cost: number; ok: boolean } | null = null
  for (const slack of [-1, ...gaps]) {
    const got = build(mergeSpans(big.map((b) => ({ a: b.y0, b: b.y1, id: b.id })), slack))
    if (!found || (got.ok && !found.ok) || (got.ok === found.ok && got.cost < found.cost - 1e-9)) found = got
    if (!want) break
  }
  return { cells: found!.cells, labels }

  function build(rows: Span[]): { cells: Cell[]; cost: number; ok: boolean } {
  const perRow = rows.map((row) => {
    const segs = mergeSpans(row.ids.map((id) => ({ a: byId.get(id)!.x0, b: byId.get(id)!.x1, id })), -1)
    return { row, segs, X0: segs[0].a, X1: segs[segs.length - 1].b, H: row.b - row.a + 1 }
  })
  const split = (r: typeof perRow[number], n: number) => {
    const W = r.X1 - r.X0 + 1, cw = W / n
    let cost = 0
    for (let k = 1; k < n; k++) {
      const x = r.X0 + k * cw
      let best = Infinity
      for (let i = 0; i < r.segs.length - 1; i++) { const g0 = r.segs[i].b, g1 = r.segs[i + 1].a; best = Math.min(best, x < g0 ? g0 - x : x > g1 ? x - g1 : 0) }
      cost += best / cw
    }
    return cost / Math.max(1, n - 1) + 0.3 * Math.abs(Math.log(cw / r.H))
  }
  // 줄마다 칸 수 고르기. 글자 수를 알면(want) 줄 칸 수의 합이 맞는 가장 좋은 짝
  const options = perRow.map((r) => { const base = (r.X1 - r.X0 + 1) / r.H; const ns: number[] = []; for (let n = Math.max(1, Math.round(base * 0.5)); n <= Math.max(1, Math.round(base * 2)); n++) ns.push(n); return ns.map((n) => ({ n, c: split(r, n) })) })
  let pick = options.map((o) => o.reduce((a, b) => (b.c < a.c ? b : a)).n)
  let best = options.reduce((a, o) => a + o.reduce((x, y) => (y.c < x.c ? y : x)).c, 0)
  if (want && pick.reduce((a, b) => a + b, 0) !== want) {
    best = Infinity
    const rec = (i: number, left: number, acc: number[], cost: number) => {
      if (i === options.length) { if (left === 0 && cost < best) { best = cost; pick = acc.slice() } return }
      for (const o of options[i]) if (o.n <= left) rec(i + 1, left - o.n, [...acc, o.n], cost + o.c)
    }
    rec(0, want, [], 0)
  }
  const cells: Cell[] = []
  perRow.forEach((r, ri) => {
    const n = pick[ri], cw = (r.X1 - r.X0 + 1) / n
    const groups: number[][] = Array.from({ length: n }, () => [])
    for (const s of r.segs) groups[Math.max(0, Math.min(n - 1, Math.floor(((s.a + s.b) / 2 - r.X0) / cw)))].push(...s.ids)
    for (const ids of groups) {
      if (!ids.length) continue
      const c: Cell = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, row: ri, blobIds: ids }
      for (const id of ids) { const b = byId.get(id)!; c.x0 = Math.min(c.x0, b.x0); c.y0 = Math.min(c.y0, b.y0); c.x1 = Math.max(c.x1, b.x1); c.y1 = Math.max(c.y1, b.y1) }
      cells.push(c)
    }
  })
  return { cells, cost: best / Math.max(1, rows.length), ok: !want || cells.length === want }
  }
}
