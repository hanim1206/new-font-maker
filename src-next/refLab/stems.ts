import type { Gray } from './image'
import { sample } from './image'
import type { Chain, Node, Pt } from './graph'

/**
 * 사슬(뼈대 길) → 줄기. 줄기 = 꺾임에서 꺾임까지, 중심선 + 점마다 두께 + 끝 꼴.
 * 두께와 가운데는 뼈대가 아니라 「중심선에서 양옆으로 쏜 자」가 잉크 가장자리를 만나는 자리로 잰다.
 */
export type EndKind = 'free' | 'join' | 'corner'
export interface RefEnd {
  kind: EndKind
  /** 닿는 줄기 번호(join · corner) */
  to: number | null
  /** 열린 끝: 중심선 끝에서 왼쪽 · 오른쪽 가장자리가 더 나간 길이(px), 모서리 굴림 반지름(px) */
  dL: number
  dR: number
  round: number
  /** 끝 꼴이 본(곧은 끝선 + 굴림)에 안 맞아 네모로 둔 끝 */
  rough?: boolean
  /** 붙은 끝을 상대 줄기 안으로 내미는 길이의 배수(0~1). 그려 보고 원본 밖으로 삐져나오지 않는 가장 긴 값 */
  capK?: number
  /** 붓 끝 꼴: 끝 단면에서 앞으로 쏜 자들이 잉크를 벗어난 자리 [옆 자리 s(px, +가 왼쪽), 내민 길이 d(px)]를 몇 점으로 줄인 것 */
  profile?: [number, number][]
  /** 붓 끝선: 끝 윤곽이 곧은 한 줄(d = a + b·s)에 맞으면 그 값. b = 끝선의 기울기(붓 각도) */
  line?: { a: number; b: number }
}
export interface RefStem {
  id: number
  closed: boolean
  pts: Pt[]
  widths: number[]
  straight: boolean
  ends: [RefEnd, RefEnd]
  /** 붙은 마디(끝마다). 닫힌 줄기는 -1 */
  nodes: [number, number]
  /** 이 줄기의 붓 각도(°, 0~180, 화면 가로가 0): 열린 끝이 곧게 비스듬히 잘려 있을 때 그 끝선의 방향 */
  nib?: number
}

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
const hyp = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (v: Pt): Pt => { const n = Math.hypot(v[0], v[1]) || 1e-9; return [v[0] / n, v[1] / n] }
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }

export function resamplePath(pts: Pt[], step: number, closed: boolean): Pt[] {
  const src = closed ? [...pts, pts[0]] : pts
  const acc = [0]
  for (let i = 1; i < src.length; i++) acc.push(acc[i - 1] + hyp(src[i], src[i - 1]))
  const total = acc[acc.length - 1]
  const n = Math.max(closed ? 8 : 1, Math.round(total / step))
  const out: Pt[] = []
  let k = 0
  const m = closed ? n : n + 1
  for (let i = 0; i < m; i++) {
    const t = (total * i) / n
    while (k < acc.length - 2 && acc[k + 1] < t) k++
    const f = acc[k + 1] > acc[k] ? (t - acc[k]) / (acc[k + 1] - acc[k]) : 0
    out.push([src[k][0] + (src[k + 1][0] - src[k][0]) * f, src[k][1] + (src[k + 1][1] - src[k][1]) * f])
  }
  return out
}

function smooth(pts: Pt[], r: number, closed: boolean): Pt[] {
  if (r < 1) return pts
  const n = pts.length
  return pts.map((_, i) => {
    if (!closed && (i === 0 || i === n - 1)) return pts[i]
    const k = closed ? r : Math.min(r, i, n - 1 - i)
    let x = 0, y = 0
    for (let j = -k; j <= k; j++) { const q = pts[(i + j + n) % n]; x += q[0]; y += q[1] }
    return [x / (2 * k + 1), y / (2 * k + 1)] as Pt
  })
}

/** 꺾은선 줄이기(더글러스–포이커). 남는 점 번호 */
function simplify(pts: Pt[], tol: number): number[] {
  const keep = new Uint8Array(pts.length)
  keep[0] = 1; keep[pts.length - 1] = 1
  const st: [number, number][] = [[0, pts.length - 1]]
  while (st.length) {
    const [a, b] = st.pop()!
    const A = pts[a], B = pts[b]
    const u = unit(sub(B, A))
    let far = -1, fd = tol
    for (let i = a + 1; i < b; i++) {
      const d = hyp(A, B) < 1e-6 ? hyp(pts[i], A) : Math.abs((pts[i][0] - A[0]) * u[1] - (pts[i][1] - A[1]) * u[0])
      if (d > fd) { fd = d; far = i }
    }
    if (far >= 0) { keep[far] = 1; st.push([a, far], [far, b]) }
  }
  const out: number[] = []
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(i)
  return out
}

/** p에서 u 방향으로 나아가 잉크가 끝나는 거리. 못 만나면 -1 */
function exit(g: Gray, cut: number, inkDark: boolean, p: Pt, u: Pt, max: number): number {
  const ink = (v: number) => (v < cut) === inkDark
  let prev = sample(g, p[0], p[1])
  if (!ink(prev)) return 0
  const step = 0.5
  for (let t = step; t <= max; t += step) {
    const v = sample(g, p[0] + u[0] * t, p[1] + u[1] * t)
    if (!ink(v)) return t - step + (step * (prev - cut)) / (prev - v || 1e-9)
    prev = v
  }
  return -1
}

function fillGaps(v: number[], ok: boolean[], fallback: number[]): number[] {
  const n = v.length
  const idx: number[] = []
  for (let i = 0; i < n; i++) if (ok[i]) idx.push(i)
  if (!idx.length) return fallback.slice()
  const out = v.slice()
  for (let i = 0; i < n; i++) {
    if (ok[i]) continue
    let a = -1, b = -1
    for (const k of idx) { if (k < i) a = k; else if (k > i) { b = k; break } }
    if (a < 0) out[i] = v[b]
    else if (b < 0) out[i] = v[a]
    else out[i] = v[a] + ((v[b] - v[a]) * (i - a)) / (b - a)
  }
  return out
}

function lineFit(pts: Pt[]): { c: Pt; u: Pt; dev: number } {
  let cx = 0, cy = 0
  for (const p of pts) { cx += p[0]; cy += p[1] }
  cx /= pts.length; cy /= pts.length
  let sxx = 0, sxy = 0, syy = 0
  for (const p of pts) { const dx = p[0] - cx, dy = p[1] - cy; sxx += dx * dx; sxy += dx * dy; syy += dy * dy }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const u: Pt = [Math.cos(th), Math.sin(th)]
  let dev = 0
  for (const p of pts) dev = Math.max(dev, Math.abs((p[0] - cx) * u[1] - (p[1] - cy) * u[0]))
  return { c: [cx, cy], u, dev }
}

export interface FitContext { gray: Gray; cut: number; inkDark: boolean; dist: Float32Array; nodes: Node[]; liveDeg: (n: number) => number }

interface Piece { pts: Pt[]; closed: boolean; nodes: [number, number]; corner: [boolean, boolean]; chain: number; order: number }

/** 꺾임 문턱: 이만큼 넘게 돌면 꺾임 후보 */
const CORNER_TURN = (38 * Math.PI) / 180

/** 사슬을 꺾임에서 가른다. 꺾임 = 중심선이 한자리에서 크게 돌고, 바깥 모서리 꼭짓점 자리에 잉크가 있다(굴린 모서리는 한 줄기로 둔다) */
function splitAtCorners(ch: Chain, ctx: FitContext, ci: number): Piece[] {
  const { dist, gray, nodes } = ctx
  const dAt = (p: Pt) => dist[Math.min(gray.h - 1, Math.max(0, Math.floor(p[1]))) * gray.w + Math.min(gray.w - 1, Math.max(0, Math.floor(p[0])))]
  const inkAt = (p: Pt) => p[0] >= 0 && p[1] >= 0 && p[0] < gray.w && p[1] < gray.h && dAt(p) > 0
  let raw = ch.pts
  // 지나가는 갈림 자리: 뼈대가 곁가지 쪽으로 끌려 휜 곳을 곧게 잇는다
  for (const v of ch.via) {
    const nd = nodes[v]
    const rad = 1.5 * nd.r + 2
    let c = -1, cd = Infinity
    raw.forEach((p, i) => { const d = hyp(p, nd.p); if (d < cd) { cd = d; c = i } })
    if (c < 0 || cd > 3) continue
    let a = c, b = c
    while (a > 0 && hyp(raw[a], nd.p) < rad) a--
    while (b < raw.length - 1 && hyp(raw[b], nd.p) < rad) b++
    if (hyp(raw[a], nd.p) < rad || hyp(raw[b], nd.p) < rad) continue
    raw = [...raw.slice(0, a + 1), ...raw.slice(b)]
  }
  // 갈림에 붙은 끝: 상대 줄기 안으로 들어간 토막(휘어 있다)을 떼어 둔다. 나중에 곧게 내밀어 상대 중심선에 닿게 한다
  if (!ch.closed) for (const e of [0, 1] as const) {
    const nd = ch.nodes[e]
    if (nd < 0 || ctx.liveDeg(nd) <= 1) continue
    const rad = 1.25 * nodes[nd].r + 1
    const arr = e === 0 ? raw : [...raw].reverse()
    let k = 0
    while (k < arr.length - 2 && hyp(arr[k], nodes[nd].p) < rad) k++
    if (k > 0 && k < arr.length - 2) { const cutArr = arr.slice(k); raw = e === 0 ? cutArr : cutArr.reverse() }
  }
  const h = Math.max(1.5, median(raw.map(dAt)))
  const base = resamplePath(raw, 1.5, ch.closed)
  const sm = smooth(base, Math.max(1, Math.round(h * 0.15)), ch.closed)
  const n = sm.length
  const k = Math.max(3, Math.round(Math.max(4, 0.7 * h) / 1.5))
  const at = (i: number): Pt => (ch.closed ? sm[((i % n) + n) % n] : sm[Math.max(0, Math.min(n - 1, i))])
  const turn = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    if (!ch.closed && (i < k || i > n - 1 - k)) continue
    const u = unit(sub(at(i), at(i - k))), v = unit(sub(at(i + k), at(i)))
    turn[i] = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])))
    // 굵은 획의 각진 꺾임은 뼈대가 둥글게 돌아 좁은 창에선 작게 잡힌다: 두 배 창으로도 재서(55° = 38°로 침) 큰 쪽을 쓴다
    if (ch.closed || (i >= 2 * k && i <= n - 1 - 2 * k)) {
      const u2 = unit(sub(at(i), at(i - 2 * k))), v2 = unit(sub(at(i + 2 * k), at(i)))
      turn[i] = Math.max(turn[i], 0.8 * Math.acos(Math.max(-1, Math.min(1, u2[0] * v2[0] + u2[1] * v2[1]))))
    }
    if (ch.closed || (i >= 3 * k && i <= n - 1 - 3 * k)) {
      const u3 = unit(sub(at(i), at(i - 3 * k))), v3 = unit(sub(at(i + 3 * k), at(i)))
      turn[i] = Math.max(turn[i], 0.66 * Math.acos(Math.max(-1, Math.min(1, u3[0] * v3[0] + u3[1] * v3[1]))))
    }
  }
  interface Corner { i: number; x: Pt }
  const corners: Corner[] = []
  for (let i = 0; i < n; i++) {
    if (turn[i] < CORNER_TURN) continue
    let peak = true
    for (let j = -k; j <= k; j++) { const q = ch.closed ? ((i + j) % n + n) % n : i + j; if (q >= 0 && q < n && (turn[q] > turn[i] || (turn[q] === turn[i] && q < i))) { peak = false; break } }
    if (!peak) continue
    const a0 = at(i - 3 * k), a1 = at(i - k), b0 = at(i + k), b1 = at(i + 3 * k)
    const A = unit(sub(a1, a0)), B = unit(sub(b1, b0))
    const tau = Math.acos(Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1])))
    if (tau < CORNER_TURN) continue
    const x = intersect(a1, A, b0, B) ?? sm[i]
    if (hyp(x, sm[i]) > 2.5 * h + 4) continue
    const o = unit([A[0] - B[0], A[1] - B[1]])
    const hh = (dAt(a1) + dAt(b0)) / 2
    const miter = hh / Math.max(0.25, Math.cos(tau / 2))
    // 바깥 꼭짓점 쪽에 잉크가 있으면 꺾임(모서리가 굴려져 있어도 꺾임으로 보고, 굴림 반지름은 따로 잰다)
    {
      const dInk = exit(ctx.gray, ctx.cut, ctx.inkDark, x, o, miter * 1.4 + 3)
      const gap = dInk > 0 ? miter - dInk : miter
      const rOut = gap <= 0 ? 0 : gap / Math.max(0.05, 1 / Math.max(0.25, Math.cos(tau / 2)) - 1)
      // 바깥 굴림 반지름이 반 두께 남짓(1.1배)까지면 「굴린 꺾임」, 더 크면 둥글게 도는 줄기(꺾임 아님)
      if (inkAt(x) && rOut <= 1.1 * hh) corners.push({ i, x })
    }
  }
  const span = (a: number, b: number): Pt[] => { const out: Pt[] = []; for (let i = a; i <= b; i++) out.push(at(i)); return out }
  if (ch.closed) {
    if (!corners.length) return [{ pts: sm, closed: true, nodes: [-1, -1], corner: [false, false], chain: ci, order: 0 }]
    return corners.map((c, q) => {
      const d = corners[(q + 1) % corners.length]
      const end = d.i > c.i ? d.i : d.i + n
      const mid = end - k >= c.i + k ? span(c.i + k, end - k) : []
      return { pts: [c.x, ...mid, d.x], closed: false, nodes: [-1, -1] as [number, number], corner: [true, true] as [boolean, boolean], chain: ci, order: q }
    })
  }
  const out: Piece[] = []
  let start = 0
  let head: Pt | null = null
  const marks = [...corners, null]
  marks.forEach((c, q) => {
    const last = c ? c.i - k : n - 1
    const mid = last >= start ? span(start, last) : []
    const pts = [...(head ? [head] : []), ...mid, ...(c ? [c.x] : [])]
    out.push({ pts, closed: false, nodes: [q === 0 ? ch.nodes[0] : -1, c ? -1 : ch.nodes[1]], corner: [q > 0, !!c], chain: ci, order: q })
    if (c) { head = c.x; start = c.i + k }
  })
  return out.filter((p) => p.pts.length >= 2)
}

/** 양옆으로 자를 쏴 가운데와 두께를 다시 잰다 */
function measure(piece: Piece, ctx: FitContext): { pts: Pt[]; widths: number[]; straight: boolean } {
  const { gray, cut, inkDark, dist } = ctx
  const dAt = (p: Pt) => dist[Math.min(gray.h - 1, Math.max(0, Math.floor(p[1]))) * gray.w + Math.min(gray.w - 1, Math.max(0, Math.floor(p[0])))]
  const h0 = Math.max(1.5, median(piece.pts.map(dAt)))
  const step = Math.max(2, Math.min(8, h0 / 2))
  let pts = resamplePath(piece.pts, step, piece.closed)
  const n = pts.length
  const span = Math.max(1, Math.round(h0 / step))
  let L: number[] = [], R: number[] = []
  let nv: Pt[] = []
  for (let pass = 0; pass < 2; pass++) {
    nv = pts.map((_, i) => {
      const a = piece.closed ? pts[(i - span + n * 4) % n] : pts[Math.max(0, i - span)]
      const b = piece.closed ? pts[(i + span) % n] : pts[Math.min(n - 1, i + span)]
      const t = unit(sub(b, a))
      return [-t[1], t[0]] as Pt
    })
    const okL: boolean[] = [], okR: boolean[] = []
    L = []; R = []
    const fb: number[] = []
    for (let i = 0; i < n; i++) {
      const r = Math.max(1, dAt(pts[i]))
      const lim = 1.7 * Math.max(r, h0 * 0.6) + 3
      const l = exit(gray, cut, inkDark, pts[i], nv[i], lim * 1.5)
      const rr = exit(gray, cut, inkDark, pts[i], [-nv[i][0], -nv[i][1]], lim * 1.5)
      okL.push(l > 0 && l <= lim); okR.push(rr > 0 && rr <= lim)
      L.push(l); R.push(rr); fb.push(r)
    }
    // 곁가지가 붙은 자리: 그 옆 자만 길게 나온다 → 둘레(줄기 길이 약 여섯 반 두께) 가운데값보다 훨씬 길면 버린다
    const win = Math.max(3, Math.round((3 * h0) / step))
    for (const [arr, ok] of [[L, okL], [R, okR]] as const) {
      const med = arr.map((_, i) => {
        const v: number[] = []
        for (let j = i - win; j <= i + win; j++) { const q = piece.closed ? ((j % n) + n) % n : j; if (q >= 0 && q < n && arr[q] > 0) v.push(arr[q]) }
        return v.length ? median(v) : 0
      })
      for (let i = 0; i < n; i++) if (ok[i] && med[i] > 0 && arr[i] > 1.3 * med[i] + 1.5) ok[i] = false
    }
    // 갈림 옆(자가 다른 줄기 안으로 들어간 곳)은 이웃 값으로 메운다
    L = fillGaps(L, okL, fb); R = fillGaps(R, okR, fb)
    pts = pts.map((p, i) => [p[0] + (nv[i][0] * (L[i] - R[i])) / 2, p[1] + (nv[i][1] * (L[i] - R[i])) / 2] as Pt)
    if (!piece.closed) pts = smooth(pts, 1, false)
  }
  let widths = pts.map((_, i) => L[i] + R[i])
  // 튀는 값 누르기(가운데값 3칸)
  widths = widths.map((_, i) => median([widths[Math.max(0, i - 1)], widths[i], widths[Math.min(n - 1, i + 1)]]))
  if (piece.closed) return { pts, widths, straight: false }
  const st = straighten(pts, widths)
  return st ?? { pts, widths, straight: false }
}

// 곧게 펴도 되는 한도(px): 이보다 크게 어긋나면 잰 값을 그대로 둔다(가장자리 반 칸이 일치율 0.5%쯤)
const SNAP_PX = 0.35, LINE_PX = 0.45, WIDTH_PX = 0.6
const smoothVals = (v: number[]) => v.map((_, i) => (v[Math.max(0, i - 1)] + 2 * v[i] + v[Math.min(v.length - 1, i + 1)]) / 4)

/** 곧은 줄기면 곧게 편다: 중심선을 한 직선에, 두께는 고르면 하나 · 아니면 곧은 변화 */
function straighten(pts0: Pt[], widths0: number[]): { pts: Pt[]; widths: number[]; straight: boolean } | null {
  let pts = pts0, widths = widths0
  const n = pts.length
  if (n < 2) return null
  {
    const wm = median(widths)
    const f = lineFit(pts)
    if (f.dev < Math.max(1.3, 0.07 * wm)) {
      // 거의 가로 · 세로면 딱 맞춘다(1° 안)
      const ang = Math.atan2(f.u[1], f.u[0])
      const half = hyp(pts[0], pts[n - 1]) / 2
      for (const snap of [0, Math.PI / 2, -Math.PI / 2, Math.PI, -Math.PI]) if (Math.abs(ang - snap) < 0.018 && Math.abs(ang - snap) * half < SNAP_PX) { f.u = [Math.round(Math.cos(snap)), Math.round(Math.sin(snap))]; break }
      // 곧다고 보되 직선에서 반 칸 넘게 벗어나면(살짝 흰 붓질) 잰 중심선을 그대로 둔다
      if (f.dev > LINE_PX) return { pts: smooth(pts, 2, false), widths: smoothVals(widths), straight: true }
      // 방향은 처음 점 → 끝 점 쪽으로
      if ((pts[n - 1][0] - pts[0][0]) * f.u[0] + (pts[n - 1][1] - pts[0][1]) * f.u[1] < 0) f.u = [-f.u[0], -f.u[1]]
      const ts = pts.map((p) => (p[0] - f.c[0]) * f.u[0] + (p[1] - f.c[1]) * f.u[1])
      pts = ts.map((t) => [f.c[0] + f.u[0] * t, f.c[1] + f.u[1] * t] as Pt)
      let st = 0, sw = 0, stt = 0, stw = 0
      for (let i = 0; i < n; i++) { st += ts[i]; sw += widths[i]; stt += ts[i] * ts[i]; stw += ts[i] * widths[i] }
      const den = n * stt - st * st
      const slope = Math.abs(den) > 1e-9 ? (n * stw - st * sw) / den : 0
      const icpt = (sw - slope * st) / n
      const lenT = Math.abs(ts[n - 1] - ts[0])
      const lin = ts.map((t) => icpt + slope * t)
      let res = 0
      for (let i = 0; i < n; i++) res = Math.max(res, Math.abs(lin[i] - widths[i]))
      if (Math.abs(slope) * lenT < WIDTH_PX) {
        let dv = 0
        for (const v of widths) dv = Math.max(dv, Math.abs(v - wm))
        if (dv < WIDTH_PX) widths = widths.map(() => wm)
        else widths = smoothVals(widths)
      } else if (res < WIDTH_PX) widths = lin
      else widths = smoothVals(widths)
      return { pts, widths, straight: true }
    }
    // 다른 줄기(고리 등)와 붙어 부푼 자리 때문에 휘어 보이는 곧은 줄기: 부풀지 않은 점만으로 직선을 맞춰 본다
    if (n >= 6) {
      const okI: number[] = []
      for (let i = 0; i < n; i++) if (widths[i] <= 1.12 * wm + 0.8) okI.push(i)
      if (okI.length >= 0.55 * n && okI.length < n && okI[0] <= 1 && okI[okI.length - 1] >= n - 2) {
        const g = lineFit(okI.map((i) => pts[i]))
        const lat = (p: Pt) => Math.abs((p[0] - g.c[0]) * g.u[1] - (p[1] - g.c[1]) * g.u[0])
        let mx = 0
        for (let i = 0; i < n; i++) mx = Math.max(mx, lat(pts[i]))
        if (g.dev < Math.max(1.0, 0.05 * wm) && mx < 0.6 * wm) {
          if ((pts[n - 1][0] - pts[0][0]) * g.u[0] + (pts[n - 1][1] - pts[0][1]) * g.u[1] < 0) g.u = [-g.u[0], -g.u[1]]
          const ts = pts.map((p) => (p[0] - g.c[0]) * g.u[0] + (p[1] - g.c[1]) * g.u[1])
          const wOk = median(okI.map((i) => widths[i]))
          return { pts: ts.map((t) => [g.c[0] + g.u[0] * t, g.c[1] + g.u[1] * t] as Pt), widths: widths.map(() => wOk), straight: true }
        }
      }
    }
  }
  return null
}

/**
 * 뾰족한 끝 가지 치기: 끝이 뾰족한 모서리(비스듬히 잘린 끝)면 뼈대가 그 모서리로 휘어 들어가며 두께가 0으로 준다.
 * 몸통 두께의 80%가 되는 자리까지 잘라 내고, 끝 꼴은 「기운 끝선」으로 다시 잰다. 길게 가늘어지는 끝(삐침 맺음)은 두지 않는다.
 */
function trimTips(s: RefStem): void {
  if (s.closed || s.pts.length < 4) return
  // 몸통 두께 = 아래쪽 30% 자리 값(다른 줄기와 붙어 부푼 자리가 길어도 몸통을 「뾰족한 끝」으로 잘못 치지 않게)
  const p30 = [...s.widths].sort((x, y) => x - y)[Math.floor(s.widths.length * 0.3)]
  const med = median(s.widths)
  const wBody = p30 >= 0.85 * med ? Math.min(med, p30 * 1.06) : med
  for (const e of [0, 1] as const) {
    if (s.ends[e].kind !== 'free') continue
    const n = s.pts.length
    const idx = (k: number) => (e === 0 ? k : n - 1 - k)
    if (s.widths[idx(0)] >= 0.92 * wBody) continue
    let k = 0, run = 0
    while (k < n - 2 && s.widths[idx(k)] < 0.92 * wBody) { run += hyp(s.pts[idx(k)], s.pts[idx(k + 1)]); k++ }
    let rest = 0
    for (let q = k; q < n - 1; q++) rest += hyp(s.pts[idx(q)], s.pts[idx(q + 1)])
    if (k === 0 || run > 2.2 * wBody || rest < 0.4 * wBody) continue
    if (e === 0) { s.pts = s.pts.slice(k); s.widths = s.widths.slice(k) }
    else { s.pts = s.pts.slice(0, n - k); s.widths = s.widths.slice(0, n - k) }
  }
  const st = straighten(s.pts, s.widths)
  if (st) { s.pts = st.pts; s.widths = st.widths; s.straight = true }
}


/** 열린 끝 꼴: 끝 너머로 자 여러 개를 쏴 끝선(기울기)과 모서리 굴림을 잰다 */
export function measureEnd(pts: Pt[], widths: number[], head: boolean, ctx: FitContext): RefEnd {
  const e = measureEndModel(pts, widths, head, ctx)
  const pr = endProfile(pts, widths, head, ctx)
  if (pr) e.profile = pr
  return e
}

/** 붓 끝 꼴: 끝 단면 폭 전체에 자를 촘촘히 쏴 끝 윤곽을 그대로 읽고, 꺾이는 점만 남긴다 */
function endProfile(pts: Pt[], widths: number[], head: boolean, ctx: FitContext): [number, number][] | null {
  const { gray, cut, inkDark } = ctx
  const n = pts.length
  const i = head ? 0 : n - 1
  const h = widths[i] / 2
  if (h < 1.5) return null
  let j = i
  while (j !== (head ? n - 1 : 0) && hyp(pts[j], pts[i]) < Math.max(3, h * 0.8)) j += head ? 1 : -1
  if (j === i) return null
  const u = unit(sub(pts[i], pts[j]))
  const v: Pt = [-u[1], u[0]]
  let len = 0
  for (let k = 0; k < n - 1; k++) len += hyp(pts[k], pts[k + 1])
  const back = Math.min(h + 2, len * 0.45)
  const M = Math.max(9, Math.min(61, Math.ceil((2 * h) / 1.5) | 1))
  const raw: Pt[] = []
  let bad = 0
  for (let k = 0; k < M; k++) {
    const f = -1 + (2 * k) / (M - 1)
    const s = f * h
    const sIn = Math.max(-h + 0.6, Math.min(h - 0.6, s))
    const o: Pt = [pts[i][0] + v[0] * sIn - u[0] * back, pts[i][1] + v[1] * sIn - u[1] * back]
    const d = exit(gray, cut, inkDark, o, u, 8 * h + 14 + back)
    if (d < 0) { raw.push([s, -back]); continue }
    if (d - back > 5 * h + 8) { bad++; raw.push([s, NaN]); continue }
    raw.push([s, d - back])
  }
  if (bad > M * 0.2) return null
  const ok = raw.filter((q) => Number.isFinite(q[1]))
  if (ok.length < 5) return null
  for (const q of raw) if (!Number.isFinite(q[1])) q[1] = ok.reduce((b, c) => (Math.abs(c[0] - q[0]) < Math.abs(b[0] - q[0]) ? c : b))[1]
  const keep = simplify(raw, 0.7)
  return keep.map((k) => [raw[k][0], raw[k][1]] as [number, number])
}

function measureEndModel(pts: Pt[], widths: number[], head: boolean, ctx: FitContext): RefEnd {
  const { gray, cut, inkDark } = ctx
  const n = pts.length
  const i = head ? 0 : n - 1
  const h = widths[i] / 2
  let j = i
  while (j !== (head ? n - 1 : 0) && hyp(pts[j], pts[i]) < Math.max(3, h * 0.8)) j += head ? 1 : -1
  const u = unit(sub(pts[i], pts[j]))
  const v: Pt = [-u[1], u[0]]
  const ss: number[] = [], ds: number[] = []
  const K = 13
  for (let k = 0; k < K; k++) {
    const s = (-0.92 + (1.84 * k) / (K - 1)) * h
    // 조금 안쪽에서 출발(끝점이 가장자리에 걸쳐 있어도 재게)
    const back = Math.min(h, 3)
    const o: Pt = [pts[i][0] + v[0] * s - u[0] * back, pts[i][1] + v[1] * s - u[1] * back]
    const d = exit(gray, cut, inkDark, o, u, 7 * h + 12)
    ss.push(s); ds.push(d < 0 || d - back > 4 * h + 6 ? NaN : d - back)
  }
  const mid = ss.map((s, k) => ({ s, d: ds[k] })).filter((q) => Math.abs(q.s) <= 0.55 * h && Number.isFinite(q.d))
  if (mid.length < 2) return { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }
  let sa = 0, sd = 0, saa = 0, sad = 0
  for (const q of mid) { sa += q.s; sd += q.d; saa += q.s * q.s; sad += q.s * q.d }
  const den = mid.length * saa - sa * sa
  let b = Math.abs(den) > 1e-9 ? (mid.length * sad - sa * sd) / den : 0
  let a = (sd - b * sa) / mid.length
  // 모서리 굴림: 가장자리 쪽 자가 끝선보다 얼마나 먼저 끝나나
  const dropAt = (r: number, s: number) => { const x = Math.abs(s) - (h - r); return x <= 0 ? 0 : r - Math.sqrt(Math.max(0, r * r - x * x)) }
  let round = 0
  const edge = ss.map((s, k) => ({ s, d: ds[k] })).filter((q) => Math.abs(q.s) > 0.6 * h && Number.isFinite(q.d))
  if (edge.length >= 2) {
    let best = Infinity
    for (let r = 0; r <= h * 1.0001; r += h / 20) {
      let e = 0
      for (const q of edge) e += (a + b * q.s - dropAt(r, q.s) - q.d) ** 2
      if (e < best - 1e-9) { best = e; round = r }
    }
    if (round < 0.12 * h) round = 0
  }
  // 둥근 끝은 기울기를 재지 않는다(가운데 자들도 둥근 선 위라 기울기가 뜻이 없다)
  if (round > 0.6 * h) {
    const c = ds[(K - 1) / 2]
    if (Number.isFinite(c)) a = c
    b = 0
  }
  if (Math.abs(b) < 0.035) b = 0
  // 끝 꼴이 이 본(곧은 끝선 + 모서리 굴림)에 안 맞으면(끝에 홈이 있는 등) 가장 짧은 자까지만 네모로
  {
    let err = 0, cnt = 0, lo = Infinity
    ss.forEach((s, k) => { if (!Number.isFinite(ds[k])) return; err += (a + b * s - dropAt(round, s) - ds[k]) ** 2; cnt++; if (Math.abs(s) < 0.8 * h) lo = Math.min(lo, ds[k]) })
    if (cnt && Math.sqrt(err / cnt) > Math.max(1.5, 0.18 * h) && Number.isFinite(lo)) return { kind: 'free', to: null, dL: lo, dR: lo, round: 0, rough: true }
  }
  // v 쪽(s = +h)이 머리 기준 「왼쪽」
  return { kind: 'free', to: null, dL: a + b * h, dR: a - b * h, round }
}

function intersect(p: Pt, u: Pt, q: Pt, v: Pt): Pt | null {
  const det = u[0] * v[1] - u[1] * v[0]
  if (Math.abs(det) < 0.2) return null
  const k = ((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / det
  return [p[0] + u[0] * k, p[1] + u[1] * k]
}

export function fitStems(chs: Chain[], ctx: FitContext): RefStem[] {
  const pieces: Piece[] = []
  chs.forEach((ch, ci) => pieces.push(...splitAtCorners(ch, ctx, ci)))
  const stems: RefStem[] = pieces.map((pc, id) => {
    const m = measure(pc, ctx)
    const blank: RefEnd = { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }
    return { id, closed: pc.closed, pts: m.pts, widths: m.widths, straight: m.straight, ends: [{ ...blank }, { ...blank }], nodes: pc.nodes }
  })
  // 꺾임 짝: 같은 사슬에서 이웃한 조각
  for (let i = 0; i < pieces.length; i++) {
    const a = pieces[i]
    if (a.closed) continue
    const sameChain = pieces.map((p, k) => ({ p, k })).filter((q) => q.p.chain === a.chain)
    const cnt = sameChain.length
    if (a.corner[1]) {
      const nxt = sameChain.find((q) => q.p.order === (a.order + 1) % cnt)
      if (nxt && (nxt.k !== i || cnt === 1)) {
        const A = stems[i], B = stems[nxt.k]
        A.ends[1] = { kind: 'corner', to: B.id, dL: 0, dR: 0, round: 0 }
        B.ends[0] = { kind: 'corner', to: A.id, dL: 0, dR: 0, round: 0 }
        // 꺾임 점 = 두 줄기 끝 방향 직선이 만나는 자리
        const pa = A.pts[A.pts.length - 1], pb = B.pts[0]
        const ka = Math.max(0, A.pts.length - 1 - Math.max(2, Math.round(A.pts.length * 0.3)))
        const kb = Math.min(B.pts.length - 1, Math.max(2, Math.round(B.pts.length * 0.3)))
        const ua = unit(sub(pa, A.pts[ka])), ub = unit(sub(B.pts[kb], pb))
        const x = intersect(A.pts[ka], ua, B.pts[kb], ub)
        const wm = (A.widths[A.widths.length - 1] + B.widths[0]) / 2
        if (x && hyp(x, pa) < wm * 1.5 && hyp(x, pb) < wm * 1.5 && A !== B) {
          if (A.straight) A.pts[A.pts.length - 1] = x
          else A.pts[A.pts.length - 1] = x
          B.pts[0] = [x[0], x[1]]
          // 바깥 모서리 굴림: 꺾임 점에서 바깥 꼭짓점 쪽으로 자를 쏴, 뾰족한 꼭짓점보다 얼마나 일찍 잉크가 끝나나
          const cosT = Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))
          const tau = Math.acos(cosT)
          if (tau > 0.5 && tau < 2.4) {
            const o = unit([ua[0] - ub[0], ua[1] - ub[1]])
            // 바깥 꼭짓점 = 두 줄기 바깥 가장자리 선이 만나는 자리(두께가 다른 꺾임도 맞게)
            const hA = median(A.widths) / 2, hB = median(B.widths) / 2
            let nA: Pt = [-ua[1], ua[0]]; if (nA[0] * o[0] + nA[1] * o[1] < 0) nA = [-nA[0], -nA[1]]
            let nB: Pt = [-ub[1], ub[0]]; if (nB[0] * o[0] + nB[1] * o[1] < 0) nB = [-nB[0], -nB[1]]
            const V = intersect([x[0] + nA[0] * hA, x[1] + nA[1] * hA], ua, [x[0] + nB[0] * hB, x[1] + nB[1] * hB], ub)
            if (!V) continue
            const toV = unit(sub(V, x)), miter = hyp(V, x)
            const d = exit(ctx.gray, ctx.cut, ctx.inkDark, x, toV, miter * 1.4 + 3)
            const gap = d > 0 ? miter - d : 0
            if (gap > Math.max(1.2, 0.06 * wm)) A.ends[1].round = Math.min(gap / (1 / Math.cos(tau / 2) - 1), 1.5 * wm)
          }
        } else if (A !== B) {
          const mpt: Pt = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]
          A.pts[A.pts.length - 1] = mpt; B.pts[0] = [mpt[0], mpt[1]]
        }
      }
    }
  }
  // 마디에 붙은 끝: 그 마디를 지나가는 줄기(기둥)나 같은 마디의 다른 줄기에 닿음
  const byNode = new Map<number, { s: RefStem; end: 0 | 1 }[]>()
  for (const s of stems) {
    if (s.closed) continue
    for (const e of [0, 1] as const) {
      if (s.ends[e].kind === 'corner') continue
      const nd = s.nodes[e]
      if (nd < 0) continue
      if (ctx.liveDeg(nd) <= 1) continue
      if (!byNode.has(nd)) byNode.set(nd, [])
      byNode.get(nd)!.push({ s, end: e })
    }
  }
  const nearest = (s: RefStem, p: Pt) => {
    let best = Infinity, bp: Pt = s.pts[0]
    const P = s.closed ? [...s.pts, s.pts[0]] : s.pts
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i], b = P[i + 1]
      const ab = sub(b, a)
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (ab[0] * ab[0] + ab[1] * ab[1] || 1e-9)))
      const q: Pt = [a[0] + ab[0] * t, a[1] + ab[1] * t]
      const d = hyp(p, q)
      if (d < best) { best = d; bp = q }
    }
    return { d: best, p: bp }
  }
  for (const [nd, list] of byNode) {
    const np = ctx.nodes[nd].p
    const r = Math.max(2, ctx.nodes[nd].r)
    // 이 마디를 지나가는 줄기: 끝이 아닌 몸이 마디 가까이 지나감
    const through = stems.filter((t) => !list.some((q) => q.s === t) && nearest(t, np).d < r * 1.2 + 3)
    for (const { s, end } of list) {
      let target: RefStem | undefined = through[0]
      if (!target) target = list.find((q) => q.s !== s)?.s
      if (!target) { s.ends[end].kind = 'free'; continue }
      s.ends[end] = { kind: 'join', to: target.id, dL: 0, dR: 0, round: 0 }
      // 끝 방향으로 곧게 내밀어 상대 중심선에 닿게(못 만나면 마디 자리)
      const i = end === 0 ? 0 : s.pts.length - 1
      const j = end === 0 ? Math.min(s.pts.length - 1, 2) : Math.max(0, s.pts.length - 3)
      const u = unit(sub(s.pts[i], s.pts[j]))
      let hit: Pt | null = null
      if (through[0]) {
        const T = target.closed ? [...target.pts, target.pts[0]] : target.pts
        let bd = Infinity
        for (let q = 0; q < T.length - 1; q++) {
          const x = intersect(s.pts[i], u, T[q], unit(sub(T[q + 1], T[q])))
          if (!x) continue
          const tt = ((x[0] - T[q][0]) * (T[q + 1][0] - T[q][0]) + (x[1] - T[q][1]) * (T[q + 1][1] - T[q][1])) / (hyp(T[q], T[q + 1]) ** 2 || 1e-9)
          const fwd = (x[0] - s.pts[i][0]) * u[0] + (x[1] - s.pts[i][1]) * u[1]
          if (tt < -0.05 || tt > 1.05 || fwd < -1 || fwd > bd) continue
          bd = fwd; hit = x
        }
        if (hit && bd > r * 3 + 6) hit = null
        if (!hit) hit = nearest(target, s.pts[i]).p
      } else hit = np
      if (hyp(hit, s.pts[i]) < r * 3.5 + 6) {
        if (s.straight || hyp(hit, s.pts[i]) < 0.5) s.pts[i] = [hit[0], hit[1]]
        else if (end === 0) { s.pts.unshift([hit[0], hit[1]]); s.widths.unshift(s.widths[0]) }
        else { s.pts.push([hit[0], hit[1]]); s.widths.push(s.widths[s.widths.length - 1]) }
      }
    }
  }
  // 꺾임 · 붙은 끝 너머로 같은 두께의 잉크가 곧게 이어지면(곁줄기가 지나간 기둥 머리처럼 뼈대가 가지로 못 읽은 곳)
  // 줄기를 거기까지 늘이고 열린 끝으로 되돌린다. 상대 줄기는 이 줄기 몸에 붙은 끝이 된다
  for (const st of stems) {
    if (st.closed || !st.straight) continue
    for (const e of [0, 1] as const) {
      if (st.ends[e].kind === 'free') continue
      const n = st.pts.length
      const pEnd = st.pts[e === 0 ? 0 : n - 1], q0 = st.pts[e === 0 ? n - 1 : 0]
      const len = hyp(pEnd, q0)
      const w = median(st.widths)
      if (len < (st.ends[e].kind === 'join' ? 1.2 : 2) * w) continue
      // 끝점은 꺾임 자리로 당겨져 있을 수 있어 방향은 몸통 점으로 잡는다
      const inner = n >= 5 ? st.pts[e === 0 ? 2 : n - 3] : pEnd
      const u = unit(sub(inner, q0)), v: Pt = [-u[1], u[0]]
      const p: Pt = [q0[0] + u[0] * len, q0[1] + u[1] * len]
      const t0 = stems.find((x) => x.id === st.ends[e].to)
      const wp = t0 ? median(t0.widths) : w
      // 앞으로 쏜 자 다섯: 가장 멀리 간 자가 상대 줄기 반 두께 + 제 반 두께를 넘어야 「이어진다」
      const fs = [-0.42, -0.2, 0, 0.2, 0.42].map((k) => exit(ctx.gray, ctx.cut, ctx.inkDark, [p[0] + v[0] * k * w, p[1] + v[1] * k * w], u, 6 * w))
      if (fs.some((f) => f < 0)) continue
      const far = Math.max(...fs), near = [...fs].sort((x, y) => x - y)[1]
      if (far < 0.5 * wp + 0.5 * w + 4 || near < 0.5 * wp + 4) continue
      // 늘인 끝 바로 안쪽 단면이 제 두께여야 한다(비스듬한 상대 줄기를 타고 간 것이 아님)
      let lastOk = 0
      for (let d = near; d >= 0.5 * wp; d -= 2) {
        const q: Pt = [p[0] + u[0] * d, p[1] + u[1] * d]
        const L = exit(ctx.gray, ctx.cut, ctx.inkDark, q, v, 2 * w), R = exit(ctx.gray, ctx.cut, ctx.inkDark, q, [-v[0], -v[1]], 2 * w)
        if (L > 0 && R > 0 && Math.abs(L + R - w) < 0.15 * w + 2 && Math.abs(L - R) < 0.2 * w + 2) { lastOk = d; break }
      }
      if (lastOk <= 0) continue
      const tip: Pt = [p[0] + u[0] * lastOk, p[1] + u[1] * lastOk]
      if (e === 0) st.pts[0] = tip; else st.pts[n - 1] = tip
      const t = stems.find((x) => x.id === st.ends[e].to)
      if (t && st.ends[e].kind === 'corner') for (const te of [0, 1] as const) if (t.ends[te].kind === 'corner' && t.ends[te].to === st.id) t.ends[te] = { kind: 'join', to: st.id, dL: 0, dR: 0, round: 0 }
      st.ends[e] = { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }
    }
  }
  // 한쪽으로만 불룩한 줄기 = 기둥 + 짧은 곁줄기(썸의 ㅓ처럼 곁줄기가 짧아 뼈대에 가지가 안 생긴 것).
  // 반대쪽 가장자리가 곧고, 두께가 같은 방향 다른 곧은 줄기(ㅏ의 기둥 등)보다 한쪽으로만 넘치면
  // 기둥을 곧은 가장자리 기준으로 다시 세우고, 불룩한 자리를 기둥에 붙은 곁줄기로 가른다
  {
    const added: RefStem[] = []
    let nextId = stems.reduce((m, x) => Math.max(m, x.id), -1) + 1
    const ray = (q: Pt, d: Pt, max: number) => exit(ctx.gray, ctx.cut, ctx.inkDark, q, d, max)
    for (const st of stems) {
      if (st.closed || st.pts.length < 2) continue
      const n = st.pts.length
      const A = st.pts[0], B = st.pts[n - 1]
      const len = hyp(A, B)
      if (len < 6) continue
      const u = unit(sub(B, A)), v: Pt = [-u[1], u[0]]
      // 같은 방향(15° 안) 다른 곧은 줄기의 두께(길이로 무게 준 가운데값 대신 가장 긴 것들의 가운데값)
      const peers = stems.filter((x) => x !== st && !x.closed && x.straight && x.pts.length >= 2).map((x) => {
        const d = unit(sub(x.pts[x.pts.length - 1], x.pts[0]))
        return { cos: Math.abs(d[0] * u[0] + d[1] * u[1]), len: hyp(x.pts[0], x.pts[x.pts.length - 1]), w: median(x.widths) }
      }).filter((q) => q.cos > 0.966 && q.len > 1.2 * q.w)
      if (peers.length < 1) continue
      const w0 = median(peers.map((q) => q.w))
      if (median(st.widths) < 1.1 * w0 || len < w0) continue
      let lat = 0
      for (const q of st.pts) lat = Math.max(lat, Math.abs((q[0] - A[0]) * v[0] + (q[1] - A[1]) * v[1]))
      if (lat > 0.35 * w0) continue
      // 줄기 방향으로 2px마다 양옆 자
      const ts: number[] = [], Ls: number[] = [], Rs: number[] = []
      for (let t = -0.7 * w0; t <= len + 0.7 * w0; t += 2) {
        const q: Pt = [A[0] + u[0] * t, A[1] + u[1] * t]
        const L = ray(q, v, 3 * w0), R = ray(q, [-v[0], -v[1]], 3 * w0)
        if (L <= 0 || R <= 0) continue
        ts.push(t); Ls.push(L); Rs.push(R)
      }
      if (ts.length < 8) continue
      const pc = (arr: number[], f: number) => [...arr].sort((x, y) => x - y)[Math.min(arr.length - 1, Math.floor(arr.length * f))]
      for (const side of [1, -1] as const) {
        const flat = side === 1 ? Rs : Ls, bul = side === 1 ? Ls : Rs
        // 곧은 쪽: 몸통 구간(끝 굴림 빼고)에서 고르다
        const core = ts.map((t, i) => ({ t, i })).filter((q) => q.t >= 0 && q.t <= len)
        if (core.length < 4) continue
        const fv = core.map((q) => flat[q.i])
        if (pc(fv, 0.9) - pc(fv, 0.1) > 0.06 * w0 + 1.5) continue
        const fEdge = median(fv)
        // 불룩한 쪽: 곧은 가장자리에서 잰 전체 두께가 w0을 넘는 구간
        const over = ts.map((_, i) => flat[i] + bul[i] - w0)
        const th = Math.max(0.12 * w0, 3)
        let best: [number, number] | null = null
        for (let i = 0; i < ts.length; i++) {
          if (over[i] <= th) continue
          let j = i
          while (j + 1 < ts.length && over[j + 1] > th && ts[j + 1] - ts[j] < 5) j++
          if (!best || ts[j] - ts[i] > ts[best[1]] - ts[best[0]]) best = [i, j]
          i = j
        }
        if (!best) continue
        const run = ts[best[1]] - ts[best[0]]
        const total = ts[ts.length - 1] - ts[0]
        if (run < 0.4 * w0 || run > 0.75 * total || run > 2.2 * w0) continue
        // 불룩한 구간 밖(위 · 아래)에 제 두께 몸통이 남아 있어야 한다
        if (best[0] < 2 || best[1] > ts.length - 3) continue
        const mid = over.slice(best[0], best[1] + 1)
        const height = pc(mid, 0.5)
        // 기둥 다시 세우기: 곧은 가장자리에서 w0/2 안쪽
        const shift = side * (w0 / 2 - fEdge)
        const cA: Pt = [A[0] + v[0] * shift, A[1] + v[1] * shift], cB: Pt = [B[0] + v[0] * shift, B[1] + v[1] * shift]
        st.pts = [cA, cB]; st.widths = [w0, w0]; st.straight = true
        const tm = (ts[best[0]] + ts[best[1]]) / 2
        const c: Pt = [cA[0] + u[0] * tm, cA[1] + u[1] * tm]
        const dir: Pt = [v[0] * side, v[1] * side]
        const reach = w0 / 2 + Math.max(2, height - Math.min(height, run / 2) * 0.5)
        const blank: RefEnd = { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }
        added.push({ id: nextId++, closed: false, pts: [c, [c[0] + dir[0] * reach, c[1] + dir[1] * reach]], widths: [run, run], straight: true, ends: [{ kind: 'join', to: st.id, dL: 0, dR: 0, round: 0 }, { ...blank }], nodes: [-1, -1] })
        break
      }
    }
    stems.push(...added)
  }
  // 붓 끝이 줄기로 읽힌 것 되돌리기: 꺾임 너머의 짧은 토막(길이 < 상대 두께의 1.8배)이 열린 끝으로 끝나면
  // 그것은 줄기가 아니라 상대 줄기의 끝 꼴(비스듬히 잘린 붓 끝)이다. 토막을 지우고 상대 끝을 열린 끝으로 되돌린다
  {
    const lenOf = (st: RefStem) => { let l = 0; for (let k = 0; k < st.pts.length - 1; k++) l += hyp(st.pts[k], st.pts[k + 1]); return l }
    const dead = new Set<number>()
    for (const st of stems) {
      if (st.closed || dead.has(st.id)) continue
      for (const e of [0, 1] as const) {
        const o = (1 - e) as 0 | 1
        if (st.ends[e].kind !== 'corner' || st.ends[o].kind !== 'free') continue
        const t = stems.find((x) => x.id === st.ends[e].to)
        if (!t || t.closed || dead.has(t.id) || t === st) continue
        const te = t.ends[0].kind === 'corner' && t.ends[0].to === st.id ? 0 : t.ends[1].kind === 'corner' && t.ends[1].to === st.id ? 1 : -1
        if (te < 0) continue
        const wT = median(t.widths)
        if (lenOf(st) >= 1.8 * wT || lenOf(t) < 2 * lenOf(st)) continue
        dead.add(st.id)
        t.ends[te as 0 | 1] = { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }
        // 꺾임 점으로 당겨 둔 끝점은 그대로 두면 끝 단면이 기울므로 줄기 방향 위로 되돌린다
        const n = t.pts.length
        if (n >= 3) {
          const i = te === 0 ? 0 : n - 1, j = te === 0 ? 1 : n - 2, k = te === 0 ? Math.min(n - 1, 3) : Math.max(0, n - 4)
          const u = unit(sub(t.pts[j], t.pts[k]))
          const d = (t.pts[i][0] - t.pts[j][0]) * u[0] + (t.pts[i][1] - t.pts[j][1]) * u[1]
          if (k !== j) t.pts[i] = [t.pts[j][0] + u[0] * Math.max(0, d), t.pts[j][1] + u[1] * Math.max(0, d)]
        }
        break
      }
    }
    if (dead.size) for (let k = stems.length - 1; k >= 0; k--) if (dead.has(stems[k].id)) stems.splice(k, 1)
  }
  // 열린 끝 재기. 뾰족한 끝을 쳐 내고 기운 끝선으로 재 보되, 끝 꼴이 본에 안 맞으면 쳐 내기 전으로 되돌린다
  for (const s of stems) {
    if (s.closed) continue
    const keep = { pts: s.pts, widths: s.widths, straight: s.straight }
    trimTips(s)
    for (const e of [0, 1] as const) if (s.ends[e].kind === 'free') s.ends[e] = measureEnd(s.pts, s.widths, e === 0, ctx)
    if (s.pts !== keep.pts && s.pts.length !== keep.pts.length && s.ends.some((e) => e.rough && !e.profile)) {
      s.pts = keep.pts; s.widths = keep.widths; s.straight = keep.straight
      for (const e of [0, 1] as const) if (s.ends[e].kind === 'free') s.ends[e] = measureEnd(s.pts, s.widths, e === 0, ctx)
    }
  }
  // 붓 각도: 열린 끝 윤곽이 곧은 한 줄이면 그 기울기를 그 줄기의 붓 각도로 둔다.
  // 한쪽 끝이 비스듬하고 반대쪽이 다른 줄기에 붙어 있으면, 붙은 끝도 같은 각도로 잘린 것으로 보고(납작붓 한 획 = 평행사변형)
  // 상대 줄기 너머로 나온 뾰족한 귀까지 그 끝선으로 그린다. 끝선 자리는 원본 잉크에 가장 잘 맞는 곳으로 고른다
  {
    const inkAt = (q: Pt) => q[0] >= 0 && q[1] >= 0 && q[0] < ctx.gray.w && q[1] < ctx.gray.h && ((sample(ctx.gray, q[0], q[1]) < ctx.cut) === ctx.inkDark)
    for (const st of stems) {
      if (st.closed || st.pts.length < 2) continue
      const n = st.pts.length
      for (const e of [0, 1] as const) {
        const en = st.ends[e]
        if (en.kind !== 'free' || !en.profile || en.profile.length < 2) continue
        const h = st.widths[e === 0 ? 0 : n - 1] / 2
        const pr = [...en.profile].sort((p, q) => p[0] - q[0])
        const at = (sv: number) => { let k = 0; while (k < pr.length - 2 && pr[k + 1][0] < sv) k++; const f = (sv - pr[k][0]) / (pr[k + 1][0] - pr[k][0] || 1e-9); return pr[k][1] + (pr[k + 1][1] - pr[k][1]) * Math.max(0, Math.min(1, f)) }
        let sa = 0, sd = 0, saa = 0, sad = 0
        const M = 21, xs: number[] = [], ds: number[] = []
        for (let k = 0; k < M; k++) { const sv = (-0.85 + (1.7 * k) / (M - 1)) * h; const d = at(sv); xs.push(sv); ds.push(d); sa += sv; sd += d; saa += sv * sv; sad += sv * d }
        const den = M * saa - sa * sa
        if (Math.abs(den) < 1e-9) continue
        const bb = (M * sad - sa * sd) / den, aa = (sd - bb * sa) / M
        let err = 0
        for (let k = 0; k < M; k++) err += (aa + bb * xs[k] - ds[k]) ** 2
        if (Math.sqrt(err / M) <= Math.max(1.2, 0.05 * h * 2)) en.line = { a: aa, b: bb }
      }
      for (const e of [0, 1] as const) {
        const en = st.ends[e], other = st.ends[1 - e]
        if (!en.line || Math.abs(en.line.b) < 0.12) continue
        const i = e === 0 ? 0 : n - 1, j = e === 0 ? Math.min(n - 1, 2) : Math.max(0, n - 3)
        const u = unit(sub(st.pts[i], st.pts[j])), v: Pt = [-u[1], u[0]]
        const dir: Pt = [v[0] + en.line.b * u[0], v[1] + en.line.b * u[1]]
        let ang = (Math.atan2(-dir[1], dir[0]) * 180) / Math.PI
        ang = ((ang % 180) + 180) % 180
        st.nib = ang
        if (other.kind !== 'join' || other.profile) break
        // 붙은 끝: 같은 기울기의 끝선을 앞으로 밀어 보며 원본 잉크에 가장 잘 맞는 자리를 고른다
        const oi = e === 0 ? n - 1 : 0, oj = e === 0 ? Math.max(0, n - 3) : Math.min(n - 1, 2)
        const uo = unit(sub(st.pts[oi], st.pts[oj])), vo: Pt = [-uo[1], uo[0]]
        const ho = st.widths[oi] / 2, b = en.line.b
        const p = st.pts[oi]
        let best = -Infinity, bc = -1
        const reachMax = 2.2 * ho + Math.abs(b) * ho + 8
        // 옆 자리마다 앞으로 잉크가 이어지는 길이를 한 번만 재 두고, 끝선 자리 c마다 안 · 밖 칸 수를 센다
        const cols: { sv: number; run: number }[] = []
        for (let sv = -ho + 1; sv <= ho - 1; sv += 2) {
          let run = 0
          while (run < reachMax + Math.abs(b) * ho && inkAt([p[0] + vo[0] * sv + uo[0] * run, p[1] + vo[1] * sv + uo[1] * run])) run += 1
          cols.push({ sv, run })
        }
        for (let c = 0; c <= reachMax; c += 1) {
          let inn = 0, out = 0
          for (const q of cols) { const len = Math.max(0, c + b * q.sv); inn += Math.min(len, q.run); out += Math.max(0, len - q.run) }
          const score = inn - 3 * out
          if (score > best) { best = score; bc = c }
        }
        if (bc > 2) other.profile = [[ho, bc + b * ho], [-ho, bc - b * ho]]
        break
      }
    }
  }
  return stems.filter((s) => s.pts.length >= 2)
}

/**
 * 가장자리 결 입히기: 맞춘 줄기의 중심선 위를 촘촘히(1.5px) 걸으며 양옆 가장자리를 다시 재,
 * 인쇄 · JPG 그림의 한 칸짜리 거칠기까지 점마다의 자리 · 두께로 옮긴다. 줄기 수 · 이음 · 끝 꼴은 그대로다.
 * 갈림 옆처럼 자가 다른 줄기 안으로 들어간 곳(맞춘 두께에서 크게 벗어난 값)은 맞춘 값을 둔다.
 * 고리는 처음 점으로 되돌아오는 열린 줄기로 바꾼다(엔진의 고리는 매끈한 64점 곡선이라 결을 담지 못한다).
 */
export function grainStems(stems: RefStem[], ctx: FitContext): RefStem[] {
  const STEP = 1.5
  return stems.map((st): RefStem => {
    const src = st.closed ? [...st.pts, st.pts[0]] : st.pts
    const srcW = st.closed ? [...st.widths, st.widths[0]] : st.widths
    const acc = [0]
    for (let i = 1; i < src.length; i++) acc.push(acc[i - 1] + hyp(src[i], src[i - 1]))
    const total = acc[acc.length - 1]
    if (total < 2 * STEP || src.length < 2) return { ...st, pts: st.pts.map((q) => [q[0], q[1]] as Pt), widths: [...st.widths], ends: [{ ...st.ends[0] }, { ...st.ends[1] }] }
    const n = Math.max(2, Math.round(total / STEP))
    const P: Pt[] = [], W: number[] = [], T: number[] = []
    let k = 0
    for (let i = 0; i <= n; i++) {
      const t = (total * i) / n
      while (k < acc.length - 2 && acc[k + 1] < t) k++
      const f = acc[k + 1] > acc[k] ? (t - acc[k]) / (acc[k + 1] - acc[k]) : 0
      P.push([src[k][0] + (src[k + 1][0] - src[k][0]) * f, src[k][1] + (src[k + 1][1] - src[k][1]) * f])
      W.push(srcW[k] + (srcW[k + 1] - srcW[k]) * f); T.push(t)
    }
    const m = P.length
    const at = (i: number) => (st.closed ? P[((i % (m - 1)) + (m - 1)) % (m - 1)] : P[Math.max(0, Math.min(m - 1, i))])
    const outP: Pt[] = [], outW: number[] = []
    for (let i = 0; i < m; i++) {
      const w = W[i], h = w / 2
      // 끝 가까이(끝 꼴 · 이음이 쓰는 자리)는 맞춘 값 그대로
      const keep = !st.closed && (T[i] < Math.max(3, 0.8 * h) + 2 || total - T[i] < Math.max(3, 0.8 * h) + 2)
      if (keep) { outP.push(P[i]); outW.push(w); continue }
      const tg = unit(sub(at(i + 3), at(i - 3)))
      const nv: Pt = [-tg[1], tg[0]]
      const tol = Math.max(3, 0.15 * w)
      const lim = h + tol + 1
      let L = exit(ctx.gray, ctx.cut, ctx.inkDark, P[i], nv, lim + 1), R = exit(ctx.gray, ctx.cut, ctx.inkDark, P[i], [-nv[0], -nv[1]], lim + 1)
      if (!(L > 0 && Math.abs(L - h) <= tol)) L = h
      if (!(R > 0 && Math.abs(R - h) <= tol)) R = h
      outP.push([P[i][0] + (nv[0] * (L - R)) / 2, P[i][1] + (nv[1] * (L - R)) / 2]); outW.push(L + R)
    }
    if (st.closed) {
      // 닫는 자리가 벌어지지 않게 처음 두 점을 한 번 더
      outP.push([outP[1][0], outP[1][1]]); outW.push(outW[1])
      const self: RefEnd = { kind: 'free', to: null, dL: 0, dR: 0, round: 0 }
      return { id: st.id, closed: false, pts: outP, widths: outW, straight: false, ends: [{ ...self }, { ...self }], nodes: [-1, -1] }
    }
    return { ...st, pts: outP, widths: outW, ends: [{ ...st.ends[0] }, { ...st.ends[1] }] }
  })
}
