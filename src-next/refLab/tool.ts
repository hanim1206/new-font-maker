import type { Pt } from './graph'
import type { RefEnd, RefStem } from './stems'

/**
 * 뼈대와 살을 가른다. 뼈대 = 중심선 · 이음(줄기가 어디서 어디까지 가나), 살 = 도구.
 * 도구는 폰트 하나에 하나: 납작붓(각도 θ · 긴 변 L · 납작함 ρ = 짧은 변 ÷ 긴 변) + 끝 꼴 본 몇 개 + 꺾임 굴림.
 * 줄기마다는 붓 크기 배수 k와 압력(시작 · 끝 배수)만 둔다. 점마다 두께 · 끝마다 윤곽은 쓰지 않는다.
 * 두께 = L · k · (|sin(획 방향 − θ)| + ρ · |cos(획 방향 − θ)|) · 압력(t)
 */
export interface EndShape {
  /** 끝 꼴 본: 옆 자리 f(−1~1, 반 두께의 배수) 열일곱 곳에서 내민 길이(반 두께의 배수, 평균 0) */
  shape: number[]
  /** 이 본을 쓰는 끝 수 */
  uses: number
}
/** 끝에 쓴 끝 꼴: 'nib' = 폰트 붓 각도로 잘린 끝, {cut} = 이 끝만의 붓 각도로 곧게 잘린 끝(기울기), 숫자 = 끝 꼴 본 번호, 'own' = 잰 윤곽 그대로, null = 붙은 끝 */
export type EndUse = 'nib' | 'own' | number | null | { cut: number }
export interface StemTool {
  /** 붓 크기 배수 */
  k: number
  /** 압력: 줄기 길이를 고르게 나눈 마디에서의 배수(1 = 그대로) */
  p: number[]
  /** 이 줄기만의 붓(폰트 붓으로 두께 변화가 설명 안 될 때): 각도 · 납작함 · 촉 모양 */
  nib?: NibV
  /** 끝이 곧게 잘린 줄기: 그 끝선의 각도(°, 0~180, 화면 가로가 0) = 그 끝에서의 납작 촉 각도. 곧게 잘리지 않은 끝은 null */
  cutAngles: [number | null, number | null]
  /** 끝마다 쓴 끝 꼴: 'nib' = 붓 각도로 잘린 끝, 숫자 = 끝 꼴 본 번호, 'own' = 도구로 설명 못 해 잰 값 그대로, null = 붙은 끝 */
  ends: [EndUse, EndUse]
  /** 도구 두께와 잰 두께의 차(잰 두께의 몫, 길이로 무게 준 평균) */
  err: number
}
export interface Tool {
  theta: number
  L: number
  rho: number
  shape: NibShape
  ends: EndShape[]
  /** 열린 끝 가운데 곧게 잘린 끝의 몫(0~1)과 그 끝선 각도들의 가운데값(°). 몫이 크면 이 폰트의 촉은 모서리가 선 납작 촉이다 */
  flat: { share: number; angle: number; n: number; of: number }
  /**
   * 도구 고르기(뼈대보다 먼저): 열린 끝의 윤곽이 곧은 선 한두 토막으로 되어 있으면 「각진 끝」.
   * 각진 끝이 절반을 넘으면 끌(곧은 날 · 각진 모서리), 아니면 둥근 촉. 두께는 고른 촉 안에서만 맞춘다.
   * ends = 끝마다: 촉 가운데가 멈춘 자리 p(= 뼈대 끝), 획 방향 u, 반 두께 h, 끝 꼴, 곧게 잘린 끝이면 날 각도
   */
  pick: { cls: 'chisel' | 'round'; angular: number; of: number; ends: { id: number; e: 0 | 1; p: Pt; u: Pt; h: number; kind: 'cut' | 'ang' | 'round'; angle: number | null }[] }
  /** 꺾임 굴림 반지름(반 두께의 배수) */
  corner: number
  per: Map<number, StemTool>
  /** 도구 두께가 잰 두께와 어긋난 몫(전체) */
  err: number
  /** 값 개수: 폰트 도구 · 줄기별 도구 · 도구 없이 점마다 잰 값이었다면 */
  counts: { font: number; stem: number; own: number; raw: number }
}

const F = Array.from({ length: 17 }, (_, i) => -1 + i / 8)
const rad = (d: number) => (d * Math.PI) / 180
const dirOf = (deg: number): Pt => [Math.cos(rad(deg)), -Math.sin(rad(deg))]
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }
/** 촉 모양: 두께 = (|sin|^p + (ρ|cos|)^p)^(1/p). p = 1 네모 촉, 2 둥근 촉(타원). 이 둘만 쓴다 */
export type NibShape = number
const nibW = (u: Pt, a: Pt, rho: number, p: NibShape = 1) => { const sn = Math.abs(u[0] * a[1] - u[1] * a[0]), cs = rho * Math.sqrt(Math.max(0, 1 - sn * sn)); return p === 1 ? sn + cs : Math.pow(Math.pow(sn, p) + Math.pow(cs, p), 1 / p) }
interface NibV { theta: number; rho: number; shape: NibShape }
const wOf = (u: Pt, nb: NibV) => nibW(u, dirOf(nb.theta), nb.rho, nb.shape)
/** 압력: 마디는 줄기 길이를 고르게 나눈 자리(줄기 두께 하나에 마디 하나쯤, 2~13개). 마디 사이는 곧게 잇는다 */
const press = (st: { p: number[] }, t: number) => { const n = st.p.length - 1; if (n < 1) return st.p[0] ?? 1; const x = Math.max(0, Math.min(0.99999, t)) * n, i = Math.floor(x); return st.p[i] + (st.p[i + 1] - st.p[i]) * (x - i) }

interface Seg { u: Pt; w: number; len: number; t: number }
/** 두께 표본: 가운데를 다시 잡아 촘촘히 잰 줄기(결)에서. 끝 가까이(끝 꼴이 섞이는 자리)는 뺀다 */
function segsOf(g: RefStem, ring: boolean): Seg[] {
  const P = g.pts, W = g.widths, n = P.length
  const acc = [0]
  for (let i = 1; i < n; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const tot = acc[n - 1] || 1
  const out: Seg[] = []
  for (let i = 0; i + 1 < n; i++) {
    const len = acc[i + 1] - acc[i]
    if (len < 0.3) continue
    const T = (acc[i] + acc[i + 1]) / 2, w = (W[i] + W[i + 1]) / 2
    const edge = Math.max(3, 0.4 * w) + 3
    if (!ring && tot > 4 * edge && (T < edge || tot - T < edge)) continue
    const a = P[Math.max(0, i - 4)], b = P[Math.min(n - 1, i + 5)]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    out.push({ u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], w, len, t: T / tot })
  }
  return out
}

function endFrame(s: RefStem, e: 0 | 1): { p: Pt; u: Pt; v: Pt } {
  const n = s.pts.length, i = e === 0 ? 0 : n - 1
  const h = s.widths[i] / 2
  let j = i
  while (j !== (e === 0 ? n - 1 : 0) && Math.hypot(s.pts[j][0] - s.pts[i][0], s.pts[j][1] - s.pts[i][1]) < Math.max(3, h * 0.8)) j += e === 0 ? 1 : -1
  const l = Math.hypot(s.pts[i][0] - s.pts[j][0], s.pts[i][1] - s.pts[j][1]) || 1
  const u: Pt = [(s.pts[i][0] - s.pts[j][0]) / l, (s.pts[i][1] - s.pts[j][1]) / l]
  return { p: s.pts[i], u, v: [-u[1], u[0]] }
}

/** 잰 끝 윤곽 → 열일곱 자리의 내민 길이(반 두께의 배수)와 그 평균 */
function normEnd(en: RefEnd, h: number): { shape: number[]; off: number } | null {
  if (!en.profile || en.profile.length < 2 || h < 1.5) return null
  const pr = [...en.profile].sort((a, b) => a[0] - b[0])
  const at = (s: number) => {
    if (s <= pr[0][0]) return pr[0][1]
    for (let i = 0; i + 1 < pr.length; i++) if (s <= pr[i + 1][0]) { const f = (s - pr[i][0]) / (pr[i + 1][0] - pr[i][0] || 1); return pr[i][1] + (pr[i + 1][1] - pr[i][1]) * f }
    return pr[pr.length - 1][1]
  }
  const d = F.map((f) => at(f * h) / h)
  const off = d.reduce((a, b) => a + b, 0) / d.length
  return { shape: d.map((x) => x - off), off: off * h }
}
const TOL = 0.035
// 끝 꼴을 볼 때 쓰는 안쪽 자리: 맨 가장자리 두 자리씩은 줄기 옆선에 걸려 값이 튄다
const IN0 = 2, IN1 = 14
const dist = (a: number[], b: number[]) => a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length

/** 끝 윤곽이 곧은 선 하나 또는 둘(꺾인 자리 하나)로 그려지나 = 각진 끝 */
function angular(sh: number[]): boolean {
  const fit = (i0: number, i1: number) => {
    const n = i1 - i0 + 1
    let sx = 0, sy = 0, sxx = 0, sxy = 0
    for (let i = i0; i <= i1; i++) { sx += F[i]; sy += sh[i]; sxx += F[i] * F[i]; sxy += F[i] * sh[i] }
    const d = n * sxx - sx * sx, b = d > 1e-9 ? (n * sxy - sx * sy) / d : 0, a = (sy - b * sx) / n
    let r = 0
    for (let i = i0; i <= i1; i++) r += Math.abs(sh[i] - a - b * F[i])
    return r
  }
  let best = fit(IN0, IN1)
  for (let j = IN0 + 2; j <= IN1 - 2; j++) best = Math.min(best, fit(IN0, j) + fit(j, IN1))
  return best / (IN1 - IN0 + 1) < TOL
}
/** 곧은 끝선 a + b·f를 안쪽 자리에서 맞춘 것. b를 주면 기울기는 그대로 두고 자리 a만 */
function cutFit(sh: number[], b0?: number): { a: number; b: number; r: number } {
  const n = IN1 - IN0 + 1
  let sx = 0, sy = 0, sxx = 0, sxy = 0
  for (let i = IN0; i <= IN1; i++) { sx += F[i]; sy += sh[i]; sxx += F[i] * F[i]; sxy += F[i] * sh[i] }
  const b = b0 ?? (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n
  let r = 0
  for (let i = IN0; i <= IN1; i++) r += Math.abs(sh[i] - a - b * F[i])
  return { a, b, r: r / n }
}

/** stems = 맞춘 줄기(끝 꼴 · 이음), grain = 같은 줄기를 가운데 다시 잡아 촘촘히 잰 것(두께 표본) */
export function fitTool(stems: RefStem[], grain: RefStem[]): Tool {
  const segs = new Map<number, Seg[]>()
  let total = 0
  // 붓 찾기(각도 · 납작함 · 촉 모양을 모두 돌려 봄)는 줄기마다 표본 서른 개쯤으로 줄여서 한다
  const thin = (g: Seg[]): Seg[] => { const n = Math.ceil(g.length / 30); if (n <= 1) return g; const o: Seg[] = []; for (let i = 0; i < g.length; i += n) { const c = g.slice(i, i + n); o.push({ ...c[Math.floor(c.length / 2)], len: c.reduce((x, q) => x + q.len, 0) }) } return o }
  for (const s of stems) { const gr = grain.find((x) => x.id === s.id); const g = gr ? segsOf(gr, s.closed) : []; if (g.length) { segs.set(s.id, g); for (const q of g) total += q.len } }
  // 0 도구 고르기: 끝 꼴부터 본다. 각진 끝이 절반을 넘으면 끌(네모 촉), 아니면 둥근 촉
  const pickEnds: Tool['pick']['ends'] = []
  const pickAt = new Map<string, number>()
  const pickA = new Map<number, number>()
  let angN = 0, freeAll = 0
  for (const s of stems) {
    if (s.closed) continue
    for (const e of [0, 1] as const) {
      const en = s.ends[e]
      if (en.kind !== 'free') continue
      const h = s.widths[e === 0 ? 0 : s.widths.length - 1] / 2
      const ne = normEnd(en, h)
      if (!ne) continue
      freeAll++
      const ang = angular(ne.shape)
      if ((globalThis as { __pickDbg?: boolean }).__pickDbg) console.log('END', s.id, e, 'h', h.toFixed(1), ang ? 'ANG' : 'round', 'n', en.profile?.length, ne.shape.map((x) => x.toFixed(2)).join(' '))
      if (ang) angN++
      const { p, u } = endFrame(s, e)
      pickAt.set(s.id + ':' + e, pickEnds.length)
      pickA.set(pickEnds.length, cutFit(ne.shape).a * h)
      pickEnds.push({ id: s.id, e, p: [p[0] + u[0] * ne.off, p[1] + u[1] * ne.off], u, h, kind: ang ? 'ang' : 'round', angle: null })
    }
  }
  const cls: 'chisel' | 'round' = freeAll > 0 && angN / freeAll >= 0.5 ? 'chisel' : 'round'
  const SHAPES = [1, 2]
  // 1 붓: 줄기 안에서 두께가 변하는 꼴(휜 줄기 · 고리)과 줄기끼리의 두께 차를 가장 잘 설명하는 각도 · 납작함
  const errOf = (g: Seg[], nb: NibV) => { const a = dirOf(nb.theta); const k = median(g.map((q) => q.w / nibW(q.u, a, nb.rho, nb.shape))); let e = 0, l = 0; for (const q of g) { e += q.len * Math.abs(k * nibW(q.u, a, nb.rho, nb.shape) - q.w) / Math.max(1, q.w); l += q.len } return { k, e, l } }
  const lite = [...segs.values()].map(thin)
  let best: NibV & { cost: number } = { theta: 0, rho: 1, shape: 1, cost: Infinity }
  for (const shape of SHAPES) for (let th = 0; th < 180; th += 2) for (let rho = 0.1; rho <= 1.0001; rho += 0.05) {
    if (rho > 0.999 && (th > 0 || shape !== 1)) continue
    let err = 0
    const ks: [number, number][] = []
    for (const g of lite) { const r = errOf(g, { theta: th, rho, shape }); err += r.e; ks.push([r.k, r.l]) }
    const km = median(ks.map((x) => x[0])) || 1
    let disp = 0
    for (const [k, l] of ks) disp += l * Math.min(1, Math.abs(Math.log(k / km)))
    const cost = (err + 0.25 * disp) / (total || 1)
    if (cost < best.cost - 1e-9) best = { theta: th, rho, shape, cost }
  }
  const kRaw = new Map<number, number>()
  for (const [id, g] of segs) kRaw.set(id, errOf(g, best).k)
  const L = median([...kRaw.values()]) || 1
  // 2 줄기별: 크기 배수 · 압력. 폰트 붓으로 두께 변화가 설명 안 되는 휜 줄기 · 고리는 제 붓을 따로 읽는다
  const per = new Map<number, StemTool>()
  let errAll = 0
  for (const s of stems) {
    const g = segs.get(s.id)
    if (!g) continue
    let nb: NibV = best, own: NibV | undefined
    const base = errOf(g, best)
    if ((s.closed || !s.straight) && base.e / (base.l || 1) > 0.04) {
      let bo = { e: base.e, nb: best as NibV }
      const gl = thin(g), sc = base.e / (errOf(gl, best).e || 1)
      for (const shape of SHAPES) for (let th = 0; th < 180; th += 3) for (let rho = 0.1; rho <= 1.0001; rho += 0.05) { const r = errOf(gl, { theta: th, rho, shape }); if (r.e * sc < bo.e) bo = { e: r.e * sc, nb: { theta: th, rho, shape } } }
      if (bo.e < 0.6 * base.e) { nb = bo.nb; own = bo.nb }
    }
    const kk = errOf(g, nb).k
    let len = 0
    for (const q of g) len += q.len
    const nk = Math.max(s.closed ? 24 : 2, Math.min(24, Math.round((2 * len) / Math.max(4, kk * wOf(g[Math.floor(g.length / 2)].u, nb)))))
    const rn = (c: number) => { const v = g.filter((q) => { const d = Math.abs(q.t - c); return (s.closed ? Math.min(d, 1 - d) : d) <= 0.5 / nk }).map((q) => q.w / (kk * wOf(q.u, nb))); return v.length >= 2 ? median(v) : NaN }
    const p = Array.from({ length: nk + 1 }, (_, i) => rn(s.closed && i === nk ? 0 : i / nk))
    // 표본이 없는 마디(끝 가까이)는 이웃 두 마디를 이은 선을 그대로 늘인 값(한쪽으로 벌어지는 줄기를 따라가게)
    for (let i = 0; i <= nk; i++) if (!Number.isFinite(p[i])) {
      const ok = p.map((x, j) => (Number.isFinite(x) ? j : -1)).filter((j) => j >= 0).sort((x, y) => Math.abs(x - i) - Math.abs(y - i))
      p[i] = ok.length >= 2 ? Math.max(0.5, Math.min(1.6, p[ok[0]] + ((p[ok[1]] - p[ok[0]]) / (ok[1] - ok[0])) * (i - ok[0]))) : ok.length ? p[ok[0]] : 1
    }
    for (let i = 0; i <= nk; i++) if (Math.abs(p[i] - 1) < 0.006) p[i] = 1

    const st: StemTool = { k: kk / L, p, ends: [null, null], cutAngles: [null, null], err: 0, ...(own ? { nib: own } : {}) }
    let e = 0, l = 0
    for (const q of g) { e += q.len * Math.abs(kk * wOf(q.u, nb) * press(st, q.t) - q.w) / Math.max(1, q.w); l += q.len }
    st.err = e / (l || 1); errAll += e
    per.set(s.id, st)
  }
  const a = dirOf(best.theta)
  // 3 끝 꼴: 붓 각도로 잘린 끝인지 먼저 보고, 아니면 닮은 끝끼리 묶어 본을 만든다
  const pool: { id: number; e: 0 | 1; shape: number[] }[] = []
  for (const s of stems) {
    if (s.closed) continue
    const st = per.get(s.id)
    if (!st) continue
    for (const e of [0, 1] as const) {
      const en = s.ends[e]
      if (en.kind !== 'free') continue
      const h = s.widths[e === 0 ? 0 : s.widths.length - 1] / 2
      const ne = normEnd(en, h)
      if (!ne) { st.ends[e] = 'own'; continue }
      const { u, v } = endFrame(s, e)
      const dv = a[0] * v[0] + a[1] * v[1], du = a[0] * u[0] + a[1] * u[1]
      if (Math.abs(dv) > 0.35) { const b = du / dv; if (cutFit(ne.shape, b).r < TOL && Math.abs(b) > 0.08) { st.ends[e] = 'nib'; st.cutAngles[e] = best.theta; continue } }
      {
        // 곧게 잘린 끝: 기울기 하나(이 끝의 붓 각도)
        const { b, r } = cutFit(ne.shape)
        if (r < TOL) { st.ends[e] = { cut: b }; const d: Pt = [v[0] + b * u[0], v[1] + b * u[1]]; st.cutAngles[e] = (((Math.atan2(-d[1], d[0]) * 180) / Math.PI) % 180 + 180) % 180; continue }
      }
      pool.push({ id: s.id, e, shape: ne.shape })
    }
  }
  const groups: { sum: number[]; n: number; members: typeof pool }[] = []
  for (const q of pool) {
    let bi = -1, bd = 0.07
    groups.forEach((g, i) => { const d = dist(q.shape, g.sum.map((x) => x / g.n)); if (d < bd) { bd = d; bi = i } })
    if (bi < 0) groups.push({ sum: [...q.shape], n: 1, members: [q] })
    else { const g = groups[bi]; g.sum = g.sum.map((x, i) => x + q.shape[i]); g.n++; g.members.push(q) }
  }
  groups.sort((x, y) => y.n - x.n)
  const ends: EndShape[] = []
  for (const g of groups) {
    // 혼자뿐인 끝은 본이 아니라 그 끝만의 꼴
    if (g.n < 2 || ends.length >= 6) { for (const m of g.members) per.get(m.id)!.ends[m.e] = 'own'; continue }
    ends.push({ shape: g.sum.map((x) => x / g.n), uses: g.n })
    const mean = ends[ends.length - 1].shape
    for (const m of g.members) per.get(m.id)!.ends[m.e] = dist(m.shape, mean) < 2 * TOL ? ends.length - 1 : 'own'
  }
  // 4 꺾임 굴림
  const rr: number[] = []
  for (const s of stems) for (const e of [0, 1] as const) { const en = s.ends[e]; if (en.kind === 'corner' && en.round > 0) rr.push(en.round / Math.max(1, s.widths[e === 0 ? 0 : s.widths.length - 1] / 2)) }
  const corner = rr.length ? median(rr) : 0
  const cuts: number[] = []
  let freeN = 0
  for (const s of stems) { if (s.closed) continue; const st = per.get(s.id); for (const e of [0, 1] as const) if (s.ends[e].kind === 'free') { freeN++; const c = st?.cutAngles[e]; if (c !== null && c !== undefined) cuts.push(c) } }
  // 각도의 가운데값: 0°와 180°가 같은 각도이므로 두 배 각으로 평균 방향을 낸다
  let sx = 0, sy = 0
  for (const c of cuts) { sx += Math.cos(rad(2 * c)); sy += Math.sin(rad(2 * c)) }
  const flat = { share: freeN ? cuts.length / freeN : 0, angle: cuts.length ? ((((Math.atan2(sy, sx) * 180) / Math.PI / 2) % 180) + 180) % 180 : 0, n: cuts.length, of: freeN }
  for (const s of stems) { const st = per.get(s.id); if (!st) continue; for (const e of [0, 1] as const) { const i = pickAt.get(s.id + ':' + e); const c = st.cutAngles[e]; if (i !== undefined && c !== null) { pickEnds[i].kind = 'cut'; pickEnds[i].angle = c; const q = pickEnds[i], da = pickA.get(i) ?? 0; q.p = [q.p[0] + q.u[0] * da, q.p[1] + q.u[1] * da] } } }
  let stemN = 0, own = 0, raw = 0
  for (const s of stems) {
    const st = per.get(s.id)
    raw += s.widths.length
    for (const en of s.ends) if (en.kind === 'free' && en.profile) raw += 2 * en.profile.length
    if (!st) continue
    stemN += 1 + st.p.filter((x) => x !== 1).length + (st.nib ? 3 : 0)
    for (const e of [0, 1] as const) { if (st.ends[e] === 'own') own += 2 * (s.ends[e].profile?.length ?? 1); else if (st.ends[e] !== null) stemN++ }
  }
  return { theta: best.theta, L, rho: best.rho, shape: best.shape, ends, flat, pick: { cls, angular: angN, of: freeAll, ends: pickEnds }, corner, per, err: errAll / (total || 1), counts: { font: 4 + ends.length * F.length + (corner > 0 ? 1 : 0), stem: stemN, own, raw } }
}


/**
 * 뼈대(중심선 · 이음)는 그대로 두고 살을 도구 값으로 바꾼 줄기.
 * bones = 가운데를 다시 잡은 중심선(결 줄기), src = 도구를 읽은 원래 줄기(고리인지 · 끝 꼴 잰 값).
 */
export function toolStems(bones: RefStem[], src: RefStem[], tool: Tool, dbg: { w?: boolean; e?: boolean; grainCap?: number } = {}): RefStem[] {
  const font: NibV = { theta: tool.theta, rho: tool.rho, shape: tool.shape }
  return bones.map((s): RefStem => {
    const st = tool.per.get(s.id), o = src.find((x) => x.id === s.id)
    if (!st || !o) return s
    const nb = st.nib ?? font
    const a = dirOf(nb.theta)
    const ring = o.closed
    const n = s.pts.length
    const acc = [0]
    for (let i = 1; i < n; i++) acc.push(acc[i - 1] + Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]))
    const tot = acc[n - 1] || 1
    // 두께는 매끈한 원래 중심선의 방향으로 계산하고(가운데를 다시 잡은 점들의 잔떨림을 타지 않게), 길이의 몫으로 옮긴다
    const P0 = ring ? [...o.pts, o.pts[0]] : o.pts, m = P0.length
    const a0 = [0]
    for (let i = 1; i < m; i++) a0.push(a0[i - 1] + Math.hypot(P0[i][0] - P0[i - 1][0], P0[i][1] - P0[i - 1][1]))
    const t0 = a0[m - 1] || 1
    const dirAt = (t: number): Pt => {
      const d = Math.min(0.5 * t0, Math.max(4, 0.25 * tool.L))
      const pos = (x: number): Pt => {
        if (ring) x = ((x % t0) + t0) % t0; else x = Math.max(0, Math.min(t0, x))
        let k = 0
        while (k < m - 2 && a0[k + 1] < x) k++
        const f = (x - a0[k]) / (a0[k + 1] - a0[k] || 1)
        return [P0[k][0] + (P0[k + 1][0] - P0[k][0]) * f, P0[k][1] + (P0[k + 1][1] - P0[k][1]) * f]
      }
      const p = pos(t - d), q = pos(t + d), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1
      return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]
    }
    void a
    const widths = dbg.w ? [...s.widths] : s.pts.map((_, i) => { const f = acc[i] / tot; return tool.L * st.k * wOf(dirAt(f * t0), nb) * press(st, f) })
    // 표면 결: 도구 두께에, 촘촘히 잰 두께와의 차를 cap칸 안에서만 얹는다(그림 가장자리의 한두 칸 거칠기)
    if (dbg.grainCap) for (let i = 0; i < n; i++) widths[i] += Math.max(-dbg.grainCap, Math.min(dbg.grainCap, s.widths[i] - widths[i]))
    const ends = s.ends.map((en, ei): RefEnd => {
      const e = ei as 0 | 1
      const h = widths[e === 0 ? 0 : n - 1] / 2
      if (en.kind === 'corner') return dbg.e ? { ...en } : { ...en, round: en.round > 0 ? tool.corner * h : 0 }
      const kind = st.ends[e]
      if (dbg.e || kind === null || kind === 'own' || en.kind !== 'free' || ring) return { ...en }
      // 끝 자리(중심선이 어디서 끝나나)는 뼈대의 값: 잰 윤곽의 평균 내민 길이
      const h0 = o.widths[e === 0 ? 0 : o.widths.length - 1] / 2
      const ne = normEnd(o.ends[e], h0)
      const off = ne ? ne.off : (en.dL + en.dR) / 2
      let shape: number[]
      // 곧게 잘린 끝: 날 가운데가 멈춘 자리(뼈대 끝)는 안쪽 자리에서 맞춘 끝선의 가운데
      const cut = (b: number) => { const a0 = ne ? cutFit(ne.shape, b).a : 0; return F.map((f) => a0 + b * f) }
      if (typeof kind === 'object') shape = cut(kind.cut)
      else if (kind === 'nib') { const fa = dirOf(tool.theta); const { u, v } = endFrame(s, e); shape = cut((fa[0] * u[0] + fa[1] * u[1]) / (fa[0] * v[0] + fa[1] * v[1])) } else shape = tool.ends[kind as number].shape
      const profile = F.map((f, i) => [f * h, off + shape[i] * h] as [number, number])
      return { ...en, profile, dL: profile[F.length - 1][1], dR: profile[0][1], line: undefined }
    }) as [RefEnd, RefEnd]
    return { ...s, pts: s.pts.map((q) => [q[0], q[1]] as Pt), widths, ends }
  })
}

/** 줄기 길이의 몫 t에서의 압력 배수 */
export const pressAt = (st: StemTool, t: number) => press(st, t)

/**
 * 붓 촉의 테두리(px, 가운데가 원점). 이 꼴을 중심선 따라 밀면 획 방향마다의 폭이 도구 두께 식과 같아진다.
 * size = 긴 변(= tool.L × 줄기 크기 배수 × 압력)
 */
export function nibOutline(nb: { theta: number; rho: number; shape: NibShape }, size: number, n = 48): Pt[] {
  const q = nb.shape <= 1 ? 40 : nb.shape / (nb.shape - 1)
  const a = dirOf(nb.theta), b: Pt = [-a[1], a[0]]
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const an = (i / n) * Math.PI * 2, c = Math.cos(an), sn = Math.sin(an)
    const r = 1 / Math.pow(Math.pow(Math.abs(c), q) + Math.pow(Math.abs(sn), q), 1 / q)
    // 붓 각도 쪽이 긴 변: 그 방향으로 그으면 가늘고(짧은 변만큼), 수직으로 그으면 굵다
    const x = r * c * (size / 2), y = r * sn * (size / 2) * nb.rho
    out.push([a[0] * x + b[0] * y, a[1] * x + b[1] * y])
  }
  return out
}

/**
 * 줄기 길이의 몫 t, 획 방향 u에서 이 줄기를 쓰는 촉. 폭이 width가 되게 크기를 정한다.
 * 끌로 고른 폰트에서 끝이 곧게 잘린 줄기는 날(얇은 네모)을 그 끝선의 각도로 잡는다(두 끝의 각도가 다르면 획을 따라 돌린다).
 * 그 밖의 줄기(휜 줄기 · 고리)는 두께로 읽은 촉(폰트 촉 또는 제 붓)을 쓴다.
 */
export function nibAt(tool: Tool, st: StemTool, t: number, u: Pt, width: number, ue?: [Pt, Pt]): { outline: Pt[]; theta: number; flat: boolean } {
  const [c0, c1] = st.cutAngles
  if (tool.pick.cls === 'chisel' && (c0 !== null || c1 !== null)) {
    // 날 각도는 획 방향에 견준 각도로 잇는다(휜 줄기에서 날이 획을 따라 돌게). ue = 줄기 두 끝에서의 획 방향
    const ang = (q: Pt) => (Math.atan2(-q[1], q[0]) * 180) / Math.PI
    const rel = (c: number, q: Pt) => { let d = (c - ang(q)) % 180; if (d > 90) d -= 180; if (d <= -90) d += 180; return d }
    const r0 = c0 !== null ? rel(c0, ue ? ue[0] : u) : null, r1 = c1 !== null ? rel(c1, ue ? ue[1] : u) : null
    let r: number
    if (r0 !== null && r1 !== null) { let d = r1 - r0; if (d > 90) d -= 180; if (d < -90) d += 180; r = r0 + d * t } else r = (r0 ?? r1) as number
    const th = (((ang(u) + r) % 180) + 180) % 180
    const a = dirOf(th)
    const sin = Math.max(0.3, Math.abs(u[0] * a[1] - u[1] * a[0]))
    const L = width / sin, S = Math.max(1.2, 0.04 * L)
    const b: Pt = [-a[1], a[0]]
    const c = (x: number, y: number): Pt => [a[0] * x + b[0] * y, a[1] * x + b[1] * y]
    return { outline: [c(L / 2, S / 2), c(L / 2, -S / 2), c(-L / 2, -S / 2), c(-L / 2, S / 2)], theta: th, flat: true }
  }
  const nb = st.nib ?? { theta: tool.theta, rho: tool.rho, shape: tool.shape }
  // 끌로 고른 폰트는 휜 줄기 · 고리도 각진 촉(네모)으로 쓴다
  const sh = tool.pick.cls === 'chisel' ? { ...nb, shape: 1 } : { ...nb, shape: 2 }
  return { outline: nibOutline(sh, width / Math.max(0.05, wOf(u, sh))), theta: nb.theta, flat: false }
}
