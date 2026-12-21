import { blobs, distance } from './image'
import type { Mask } from './image'
import type { Pt } from './graph'
import { measureEnd } from './stems'
import type { FitContext, RefStem } from './stems'

/**
 * 그려 보고 남은 곳 보태기. 뼈대는 「길이보다 폭이 넓은 짧은 곁가지」(야의 곁줄기 등)를 못 잡는다.
 * 원본에는 있는데 우리 그림에 없는 덩어리를 찾아, 가장 가까운 줄기에서 뻗어 나온 곧은 줄기로 보탠다.
 */
export function addResidualStems(stems: RefStem[], ref: Mask, ours: Mask, ctx: FitContext): number {
  const { w, h } = ref
  const miss: Mask = { w, h, d: new Uint8Array(w * h) }
  for (let i = 0; i < w * h; i++) miss.d[i] = ref.d[i] && !ours.d[i] ? 1 : 0
  const dm = distance(miss)
  const { labels, list } = blobs(miss, false)
  const peak = new Float32Array(list.length + 1)
  for (let i = 0; i < w * h; i++) if (labels[i] && dm[i] > peak[labels[i]]) peak[labels[i]] = dm[i]
  const hs: number[] = []
  for (const s of stems) for (const v of s.widths) hs.push(v / 2)
  hs.sort((a, b) => a - b)
  const hMed = hs.length ? hs[Math.floor(hs.length / 2)] : 4
  let nextId = stems.reduce((m, s) => Math.max(m, s.id), -1) + 1
  let added = 0
  for (const b of list) {
    if (peak[b.id] < Math.max(2.5, 0.12 * hMed) || b.area < Math.max(40, 0.12 * hMed * hMed)) continue
    const px: Pt[] = []
    let cx = 0, cy = 0
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (labels[y * w + x] === b.id) { px.push([x + 0.5, y + 0.5]); cx += x + 0.5; cy += y + 0.5 }
    cx /= px.length; cy /= px.length
    // 가장 가까운 줄기 점과 그 방향
    let best = Infinity, q: Pt = [cx, cy], t: Pt = [1, 0], host: RefStem | null = null
    for (const s of stems) {
      const P = s.closed ? [...s.pts, s.pts[0]] : s.pts
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], c = P[i + 1]
        const ab: Pt = [c[0] - a[0], c[1] - a[1]]
        const l2 = ab[0] * ab[0] + ab[1] * ab[1] || 1e-9
        const f = Math.max(0, Math.min(1, ((cx - a[0]) * ab[0] + (cy - a[1]) * ab[1]) / l2))
        const p: Pt = [a[0] + ab[0] * f, a[1] + ab[1] * f]
        const d = Math.hypot(cx - p[0], cy - p[1])
        if (d < best) { best = d; q = p; const l = Math.sqrt(l2); t = [ab[0] / l, ab[1] / l]; host = s }
      }
    }
    // 기존 잉크에서 떨어진 덩어리(점 등)는 혼자 선 줄기로
    if (host) {
      let near = false
      for (const p of px) { const x = Math.floor(p[0]), y = Math.floor(p[1]); if (ours.d[y * w + x - 1] || ours.d[y * w + x + 1] || ours.d[(y - 1) * w + x] || ours.d[(y + 1) * w + x]) { near = true; break } }
      if (!near) host = null
    }
    let axis: Pt
    if (host) {
      const v: Pt = [cx - q[0], cy - q[1]]
      const along = v[0] * t[0] + v[1] * t[1], across = -v[0] * t[1] + v[1] * t[0]
      axis = Math.abs(across) >= Math.abs(along) ? [-t[1] * Math.sign(across || 1), t[0] * Math.sign(across || 1)] : [t[0] * Math.sign(along || 1), t[1] * Math.sign(along || 1)]
    } else axis = b.x1 - b.x0 >= b.y1 - b.y0 ? [1, 0] : [0, 1]
    const cross: Pt = [-axis[1], axis[0]]
    const as = px.map((p) => (p[0] - cx) * axis[0] + (p[1] - cy) * axis[1]).sort((x, y) => x - y)
    const bs = px.map((p) => (p[0] - cx) * cross[0] + (p[1] - cy) * cross[1]).sort((x, y) => x - y)
    const pick = (arr: number[], f: number) => arr[Math.max(0, Math.min(arr.length - 1, Math.round(f * (arr.length - 1))))]
    const a0 = pick(as, 0.02), a1 = pick(as, 0.98), b0 = pick(bs, 0.03), b1 = pick(bs, 0.97)
    const len = a1 - a0 + 1, wid = b1 - b0 + 1
    if (len < 3 || wid < 3 || px.length < 0.35 * len * wid) continue
    const bc = (b0 + b1) / 2
    const at = (a: number): Pt => [cx + axis[0] * a + cross[0] * bc, cy + axis[1] * a + cross[1] * bc]
    const inside = host ? Math.min(len, Math.max(2, wid * 0.5)) : 0
    const S = at(a0 - inside), E = at(a1 - Math.min(len * 0.5, wid * 0.5))
    const st: RefStem = {
      id: nextId++, closed: false, pts: [S, E], widths: [wid, wid], straight: true, nodes: [-1, -1],
      ends: [host ? { kind: 'join', to: host.id, dL: 0, dR: 0, round: 0 } : { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }, { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }],
    }
    st.ends[1] = measureEnd(st.pts, st.widths, false, ctx)
    if (!host) st.ends[0] = measureEnd(st.pts, st.widths, true, ctx)
    stems.push(st)
    added++
  }
  return added
}
