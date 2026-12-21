import type { Mask } from './image'

/**
 * 뼈대(한 줄 굵기 그림) → 마디와 가지 → 줄기 사슬.
 * 마디 = 끝(이웃 1) · 갈림(이웃 3 이상). 가지 = 마디에서 마디까지.
 * 다듬기: 모서리로 뻗은 잔가지를 떼고, 갈림에서 곧게 이어지는 두 가지는 한 사슬로 묶는다(기둥이 곁줄기를 지나감).
 */
export type Pt = [number, number]
export interface Node { id: number; p: Pt; r: number; edges: number[] }
export interface Edge { id: number; a: number; b: number; pts: Pt[]; dead?: boolean }
export interface Chain {
  pts: Pt[]
  closed: boolean
  /** 사슬 양 끝이 붙은 마디(열린 끝이면 그 끝 마디도 번호는 있다). 닫힌 사슬은 -1 */
  nodes: [number, number]
  /** 지나온 갈림 마디(중간) */
  via: number[]
}

const len = (pts: Pt[]) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s }

export function buildGraph(sk: Mask, dist: Float32Array): { nodes: Node[]; edges: Edge[] } {
  const { w, h, d } = sk
  const deg = new Uint8Array(w * h)
  const nb = (i: number): number[] => {
    const out: number[] = []
    const x = i % w, y = (i - x) / w
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const xx = x + dx, yy = y + dy
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
      if (d[yy * w + xx]) out.push(yy * w + xx)
    }
    return out
  }
  for (let i = 0; i < w * h; i++) if (d[i]) deg[i] = nb(i).length
  // 마디 점 묶기
  const nodeOf = new Int32Array(w * h).fill(-1)
  const nodes: Node[] = []
  for (let i = 0; i < w * h; i++) {
    if (!d[i] || nodeOf[i] >= 0) continue
    if (deg[i] === 2) continue
    const id = nodes.length
    const members: number[] = []
    const st = [i]
    nodeOf[i] = id
    while (st.length) {
      const p = st.pop()!
      members.push(p)
      if (deg[p] < 3) continue
      for (const q of nb(p)) if (nodeOf[q] < 0 && deg[q] >= 3) { nodeOf[q] = id; st.push(q) }
    }
    // 마디 자리 = 가장 깊은 점(거리 지도가 큰 점)
    let best = members[0]
    for (const p of members) if (dist[p] > dist[best]) best = p
    nodes.push({ id, p: [best % w + 0.5, Math.floor(best / w) + 0.5], r: dist[best], edges: [] })
  }
  const edges: Edge[] = []
  const seen = new Uint8Array(w * h)
  const P = (i: number): Pt => [i % w + 0.5, Math.floor(i / w) + 0.5]
  const pairSeen = new Set<string>()
  for (let i = 0; i < w * h; i++) {
    if (nodeOf[i] < 0) continue
    const a = nodeOf[i]
    for (const s of nb(i)) {
      if (nodeOf[s] === a) continue
      if (nodeOf[s] >= 0) {
        // 마디끼리 바로 붙음
        const b = nodeOf[s]
        const key = a < b ? `${a}:${b}` : `${b}:${a}`
        if (pairSeen.has(key)) continue
        pairSeen.add(key)
        const e: Edge = { id: edges.length, a, b, pts: [nodes[a].p, nodes[b].p] }
        edges.push(e); nodes[a].edges.push(e.id); nodes[b].edges.push(e.id)
        continue
      }
      if (seen[s]) continue
      const pts: Pt[] = [nodes[a].p, P(s)]
      seen[s] = 1
      let prev = i, cur = s, b = -1
      for (;;) {
        const ns = nb(cur)
        // 마디가 이웃이면 거기서 끝(온 마디로 바로 되돌아가는 것은 두 걸음 뒤부터)
        let hit = -1
        for (const q of ns) if (nodeOf[q] >= 0 && q !== prev && !(pts.length <= 2 && nodeOf[q] === a)) { hit = q; break }
        if (hit >= 0) { b = nodeOf[hit]; break }
        let next = -1
        for (const q of ns) if (q !== prev && !seen[q] && nodeOf[q] < 0) { next = q; break }
        if (next < 0) {
          for (const q of ns) if (nodeOf[q] >= 0 && q !== prev) { hit = q; break }
          if (hit >= 0) b = nodeOf[hit]
          break
        }
        seen[next] = 1
        pts.push(P(next))
        prev = cur; cur = next
      }
      if (b < 0) continue
      pts.push(nodes[b].p)
      const e: Edge = { id: edges.length, a, b, pts }
      edges.push(e); nodes[a].edges.push(e.id); nodes[b].edges.push(e.id)
    }
  }
  // 마디 없는 고리
  for (let i = 0; i < w * h; i++) {
    if (!d[i] || nodeOf[i] >= 0 || seen[i]) continue
    const pts: Pt[] = [P(i)]
    seen[i] = 1
    let cur = i
    for (;;) {
      let next = -1
      for (const q of nb(cur)) if (!seen[q] && nodeOf[q] < 0) { next = q; break }
      if (next < 0) break
      seen[next] = 1; pts.push(P(next)); cur = next
    }
    if (pts.length < 8) continue
    edges.push({ id: edges.length, a: -1, b: -1, pts })
  }
  return { nodes, edges }
}

/** 잔가지 떼기 + 두 가지만 남은 마디 녹이기 */
export function prune(nodes: Node[], edges: Edge[], dist: Float32Array, w: number, minLen: number): void {
  const dAt = (p: Pt) => dist[Math.floor(p[1]) * w + Math.floor(p[0])]
  const live = (n: Node) => n.edges.filter((e) => !edges[e].dead)
  const other = (e: Edge, n: number) => (e.a === n ? e.b : e.a)
  const dissolve = (n: Node) => {
    const es = live(n)
    if (es.length !== 2 || es[0] === es[1]) return
    const e1 = edges[es[0]], e2 = edges[es[1]]
    if (e1.a === e1.b || e2.a === e2.b) return
    const p1 = e1.b === n.id ? e1.pts : [...e1.pts].reverse()
    const p2 = e2.a === n.id ? e2.pts : [...e2.pts].reverse()
    const a = other(e1, n.id), b = other(e2, n.id)
    e1.dead = true; e2.dead = true
    const e: Edge = { id: edges.length, a, b, pts: [...p1, ...p2.slice(1)] }
    edges.push(e)
    nodes[a].edges.push(e.id); nodes[b].edges.push(e.id)
  }
  for (let round = 0; round < 6; round++) {
    let cut = 0
    for (const n of nodes) {
      const es = live(n)
      if (es.length !== 1) continue
      const e = edges[es[0]]
      if (e.a === e.b) continue
      const j = nodes[other(e, n.id)]
      const jd = live(j).length
      const L = len(e.pts)
      if (jd >= 3) {
        // 모서리 잔가지: 끝이 뾰족하게(두께 0으로) 끝나거나, 갈림 자리 원 안에서 끝난다.
        // 굵은 줄기에 붙은 가는 줄기(끝 두께가 남아 있음)는 남긴다
        // 끝이 뾰족하고(두께 0) 두께가 갈림에서 끝까지 고르게 줄면 모서리 잔가지. 가운데까지 두께가 남아 있으면 뾰족하게 잘린 진짜 줄기
        const mid = e.pts[Math.floor(e.pts.length / 2)]
        if (L < 4 * j.r + 2 && dAt(n.p) < Math.max(2.2, 0.25 * j.r) && dAt(mid) < 0.72 * j.r) { e.dead = true; cut++ }
        else if (L < 1.1 * j.r + 1 && dAt(n.p) < 0.5 * j.r) { e.dead = true; cut++ }
      } else if (jd === 1 && L < minLen) { e.dead = true; cut++ }
    }
    for (const n of nodes) dissolve(n)
    if (!cut) break
  }
}

/** 갈림에서 곧게 이어지는 가지끼리 묶어 사슬로 */
export function chains(nodes: Node[], edges: Edge[]): Chain[] {
  const liveEdges = edges.filter((e) => !e.dead)
  // 가지 끝 열쇠 = 가지번호*2 + (0 머리 | 1 꼬리)
  const link = new Map<number, number>()
  const dirOut = (e: Edge, n: number, head: boolean, reach: number): Pt => {
    const pts = head ? e.pts : [...e.pts].reverse()
    let acc = 0, k = 1
    for (; k < pts.length - 1; k++) { acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); if (acc >= reach) break }
    const a = pts[0], b = pts[Math.min(k, pts.length - 1)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    void n
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
  }
  for (const n of nodes) {
    const ends: { key: number; dir: Pt }[] = []
    for (const id of n.edges) {
      const e = edges[id]
      if (e.dead) continue
      const reach = Math.max(6, 2.2 * n.r)
      if (e.a === n.id) ends.push({ key: id * 2, dir: dirOut(e, n.id, true, reach) })
      if (e.b === n.id) ends.push({ key: id * 2 + 1, dir: dirOut(e, n.id, false, reach) })
    }
    if (ends.length < 3) {
      if (ends.length === 2) { link.set(ends[0].key, ends[1].key); link.set(ends[1].key, ends[0].key) }
      continue
    }
    const used = new Set<number>()
    for (;;) {
      let best = -0.86, bi = -1, bj = -1 // cos 150° 안쪽만(30° 넘게 꺾이면 안 묶음)
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
        if (used.has(i) || used.has(j)) continue
        const c = ends[i].dir[0] * ends[j].dir[0] + ends[i].dir[1] * ends[j].dir[1]
        if (c < best) { best = c; bi = i; bj = j }
      }
      if (bi < 0) break
      used.add(bi); used.add(bj)
      link.set(ends[bi].key, ends[bj].key); link.set(ends[bj].key, ends[bi].key)
    }
  }
  const out: Chain[] = []
  const done = new Set<number>()
  const walk = (startKey: number): Chain => {
    // startKey 끝에서 시작해 반대쪽으로 나아감
    const pts: Pt[] = []
    const via: number[] = []
    let key = startKey
    const first = edges[key >> 1]
    const n0 = key & 1 ? first.b : first.a
    let closed = false
    let nEnd = -1
    for (;;) {
      const e = edges[key >> 1]
      done.add(e.id)
      const seg = key & 1 ? [...e.pts].reverse() : e.pts
      pts.push(...(pts.length ? seg.slice(1) : seg))
      const far = key ^ 1
      const farNode = far & 1 ? e.b : e.a
      const nxt = link.get(far)
      if (nxt === undefined) { nEnd = farNode; break }
      if ((nxt >> 1) === (startKey >> 1) && nxt === startKey) { closed = true; break }
      if (done.has(nxt >> 1)) { nEnd = farNode; break }
      via.push(farNode)
      key = nxt
    }
    if (closed) { pts.pop(); return { pts, closed: true, nodes: [-1, -1], via } }
    return { pts, closed: false, nodes: [n0, nEnd], via }
  }
  for (const e of liveEdges) {
    if (e.a === -1) { done.add(e.id); out.push({ pts: e.pts, closed: true, nodes: [-1, -1], via: [] }); continue }
  }
  for (const e of liveEdges) {
    if (done.has(e.id)) continue
    for (const k of [e.id * 2, e.id * 2 + 1]) if (!link.has(k) && !done.has(e.id)) out.push(walk(k))
  }
  // 끝이 없는(모두 묶인) 고리
  for (const e of liveEdges) if (!done.has(e.id)) out.push(walk(e.id * 2))
  return out
}

export const pathLength = len
