import { drawStems } from '../stemEngine/draw'
import { coverage } from './raster'
import type { Mask } from './image'
import type { Stem } from '../stemEngine/types'
import { difference, union } from '../../src/services/polygonBoolean'
import type { MultiPolygon, Polygon } from '../../src/services/polygonBoolean'
import type { Pt } from './graph'
import type { RefStem } from './stems'

/**
 * 잰 줄기 → 줄기 엔진 입력(Stem) → 잉크.
 * 엔진 꼴에 없는 것(끝마다 기운 끝선 · 끝마다 굴림)은 'full'에서만 덧그린다. 'engine'은 엔진이 지금 받는 값만 쓴다.
 */
export type DrawMode = 'engine' | 'full'

const RING_POINTS = 48

function ringResample(pts: Pt[], vals: number[], n: number): { pts: Pt[]; vals: number[] } {
  const m = pts.length
  const acc = [0]
  for (let i = 1; i <= m; i++) acc.push(acc[i - 1] + Math.hypot(pts[i % m][0] - pts[i - 1][0], pts[i % m][1] - pts[i - 1][1]))
  const total = acc[m]
  const op: Pt[] = [], ov: number[] = []
  let k = 0
  for (let i = 0; i < n; i++) {
    const t = (total * i) / n
    while (k < m - 1 && acc[k + 1] < t) k++
    const f = (t - acc[k]) / (acc[k + 1] - acc[k] || 1)
    const a = pts[k], b = pts[(k + 1) % m]
    op.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
    ov.push(vals[k] + (vals[(k + 1) % m] - vals[k]) * f)
  }
  return { pts: op, vals: ov }
}

/** px → em(1/scale) 엔진 줄기 */
export function toEngine(stems: RefStem[], scale: number, mode: DrawMode): Stem[] {
  return stems.map((s): Stem => {
    if (s.closed) {
      const r = s.pts.length > RING_POINTS ? ringResample(s.pts, s.widths, RING_POINTS) : { pts: s.pts, vals: s.widths }
      return { closed: true, n: s.id, tag: '', name: '둥근줄기', points: r.pts.map(([x, y]) => [x / scale, y / scale]), thickness: r.vals.map((v) => v / scale) }
    }
    const ws = [...s.widths].sort((a, b) => a - b)
    // 꺾임 이음은 엔진의 모서리 채움에 맡긴다. 너무 뾰족한 꺾임(60° 안쪽)은 채움이 길게 삐져나오므로 붙은 끝으로 그린다
    const sharp = (k: 0 | 1): boolean => {
      const e = s.ends[k]
      const t = stems.find((x) => x.id === e.to)
      if (!t || t.closed) return true
      const tk = t.ends[0].to === s.id && t.ends[0].kind === 'corner' ? 0 : 1
      const dir = (st: RefStem, kk: number): Pt => { const P = st.pts, a = kk === 0 ? P[0] : P[P.length - 1], b = kk === 0 ? P[Math.min(P.length - 1, 2)] : P[Math.max(0, P.length - 3)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
      const a = dir(s, k), b = dir(t, tk)
      return a[0] * b[0] + a[1] * b[1] > 0.5
    }
    const half = (id: number | null) => { const t = stems.find((x) => x.id === id); if (!t) return Infinity; const w = [...t.widths].sort((a, b) => a - b); return w[Math.floor(w.length / 2)] / 2 }
    const cap = s.ends.map((e, k) => {
      const hEnd = s.widths[k === 0 ? 0 : s.widths.length - 1] / 2
      // 다른 줄기 몸에 붙은 끝: 상대 반 두께만큼(제 반 두께를 넘지 않게) 내민다(엔진의 붙은 끝과 같은 규칙)
      if (e.kind === 'join' || (e.kind === 'corner' && sharp(k as 0 | 1))) return (Math.min(hEnd, half(e.to)) * (e.capK ?? 1)) / scale
      if (e.kind === 'free' && mode === 'engine') {
        // 엔진은 반듯한 끝만 그리므로, 잰 끝 윤곽과 넓이가 같은 자리에서 반듯하게 자른다
        if (e.profile && e.profile.length >= 2) {
          let area = 0, span = 0
          for (let q = 0; q + 1 < e.profile.length; q++) { const ds = Math.abs(e.profile[q + 1][0] - e.profile[q][0]); area += ds * (e.profile[q][1] + e.profile[q + 1][1]) / 2; span += ds }
          if (span > 0) return Math.max(0, area / span) / scale
        }
        return Math.max(0, (e.dL + e.dR) / 2) / scale
      }
      return 0
    }) as [number, number]
    const rel = (e: typeof s.ends[0], k: 0 | 1) => (e.kind === 'corner' && !sharp(k) ? e.to : null)
    return {
      closed: false, n: s.id, tag: '', name: '',
      points: s.pts.map(([x, y]) => [x / scale, y / scale]),
      thickness: ws[Math.floor(ws.length / 2)] / scale,
      widths: s.widths.map((v) => v / scale),
      cap,
      rel: { head: rel(s.ends[0], 0), tail: rel(s.ends[1], 1) },
    }
  })
}

/** 모서리를 반지름 r로 굴린 다각형(볼록한 꼭짓점만) */
function fillet(poly: Pt[], rs: number[]): Pt[] {
  const n = poly.length
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p = poly[i], a = poly[(i + n - 1) % n], b = poly[(i + 1) % n]
    const r = rs[i]
    if (r <= 0) { out.push(p); continue }
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1])
    const ua: Pt = [(a[0] - p[0]) / la, (a[1] - p[1]) / la], ub: Pt = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb]
    const cos = ua[0] * ub[0] + ua[1] * ub[1]
    const half = Math.acos(Math.max(-1, Math.min(1, cos))) / 2
    const t = Math.min(r / Math.tan(half), la * 0.999, lb * 0.5)
    const rr = t * Math.tan(half)
    const bis: Pt = [ua[0] + ub[0], ua[1] + ub[1]]
    const bl = Math.hypot(bis[0], bis[1]) || 1
    const c: Pt = [p[0] + (bis[0] / bl) * (rr / Math.sin(half)), p[1] + (bis[1] / bl) * (rr / Math.sin(half))]
    const s: Pt = [p[0] + ua[0] * t, p[1] + ua[1] * t], e: Pt = [p[0] + ub[0] * t, p[1] + ub[1] * t]
    const a0 = Math.atan2(s[1] - c[1], s[0] - c[0])
    let a1 = Math.atan2(e[1] - c[1], e[0] - c[0])
    let da = a1 - a0
    while (da > Math.PI) da -= 2 * Math.PI
    while (da < -Math.PI) da += 2 * Math.PI
    a1 = a0 + da
    const steps = Math.max(3, Math.ceil(Math.abs(da) / 0.12))
    for (let k = 0; k <= steps; k++) { const an = a0 + (da * k) / steps; out.push([c[0] + rr * Math.cos(an), c[1] + rr * Math.sin(an)]) }
  }
  return out
}

/** 열린 끝 덧그림: 끝 단면에서 잰 끝선(왼쪽 · 오른쪽 내밈)까지, 모서리 굴림 */
function capPolygon(s: RefStem, end: 0 | 1, scale: number): Polygon | null {
  const e = s.ends[end]
  if (e.kind !== 'free' && !(e.kind === 'join' && e.profile)) return null
  const n = s.pts.length
  const i = end === 0 ? 0 : n - 1
  const h = s.widths[i] / 2
  let j = i
  while (j !== (end === 0 ? n - 1 : 0) && Math.hypot(s.pts[j][0] - s.pts[i][0], s.pts[j][1] - s.pts[i][1]) < Math.max(3, h * 0.8)) j += end === 0 ? 1 : -1
  const ul = Math.hypot(s.pts[i][0] - s.pts[j][0], s.pts[i][1] - s.pts[j][1]) || 1
  const u: Pt = [(s.pts[i][0] - s.pts[j][0]) / ul, (s.pts[i][1] - s.pts[j][1]) / ul]
  const v: Pt = [-u[1], u[0]]
  const p = s.pts[i]
  // 몸통과 겹치게 조금 안쪽에서 시작
  const back = Math.min(h, ul) * 0.5 + 0.5
  const dL = Math.max(-back * 0.9, e.dL), dR = Math.max(-back * 0.9, e.dR)
  const A: Pt = [p[0] + v[0] * h - u[0] * back, p[1] + v[1] * h - u[1] * back]
  const B: Pt = [p[0] + v[0] * h + u[0] * dL, p[1] + v[1] * h + u[1] * dL]
  const C: Pt = [p[0] - v[0] * h + u[0] * dR, p[1] - v[1] * h + u[1] * dR]
  const D: Pt = [p[0] - v[0] * h - u[0] * back, p[1] - v[1] * h - u[1] * back]
  let poly: Pt[]
  if (e.profile && e.profile.length >= 2) {
    const pr = [...e.profile].sort((a, b) => b[0] - a[0])
    poly = [A, ...pr.map(([s, d]): Pt => { const dd = Math.max(-back * 0.9, d); return [p[0] + v[0] * s + u[0] * dd, p[1] + v[1] * s + u[1] * dd] }), D]
  } else poly = fillet([A, B, C, D], [0, e.round, e.round, 0])
  const ring = poly.map(([x, y]) => [x / scale, y / scale] as [number, number])
  ring.push([ring[0][0], ring[0][1]])
  return [ring]
}

export function drawRef(stems: RefStem[], scale: number, mode: DrawMode): MultiPolygon {
  return drawRefParts(stems, scale, mode).ink
}

/** 잉크 전체와 줄기마다의 잉크(끝 덧그림 포함) */
export function drawRefParts(stems: RefStem[], scale: number, mode: DrawMode): { ink: MultiPolygon; perStem: Map<number, MultiPolygon> } {
  const eng = toEngine(stems, scale, mode)
  const { ink, perStem } = drawStems(eng, { joins: true })
  if (mode === 'engine') return { ink, perStem }
  // 굴린 꺾임: 엔진은 꺾임을 뾰족하게 채우므로, 잰 굴림 반지름 바깥의 귀를 깎는다
  let inkR = ink
  {
    const cuts: MultiPolygon[] = []
    for (const s of stems) {
      if (s.closed) continue
      const e = s.ends[1]
      if (e.kind !== 'corner' || !(e.round > 0.5) ) continue
      const t = stems.find((x) => x.id === e.to)
      if (!t || t.closed || t.pts.length < 2 || s.pts.length < 2) continue
      const tk = t.ends[0].kind === 'corner' && t.ends[0].to === s.id ? 0 : t.ends[1].kind === 'corner' && t.ends[1].to === s.id ? 1 : -1
      if (tk < 0) continue
      const n = s.pts.length, m = t.pts.length
      const x = s.pts[n - 1]
      const dirOf = (a: Pt, b: Pt): Pt => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
      const ua = dirOf(s.pts[Math.max(0, n - 3)], x)
      const ub = tk === 0 ? dirOf(t.pts[0], t.pts[Math.min(m - 1, 2)]) : dirOf(t.pts[m - 1], t.pts[Math.max(0, m - 3)])
      const cosT = Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))
      const tau = Math.acos(cosT)
      if (tau < 0.5 || tau > 2.4) continue
      const ol = Math.hypot(ua[0] - ub[0], ua[1] - ub[1]) || 1
      const o: Pt = [(ua[0] - ub[0]) / ol, (ua[1] - ub[1]) / ol]
      const med = (w: number[]) => [...w].sort((p, q) => p - q)[Math.floor(w.length / 2)]
      const hA = med(s.widths) / 2, hB = med(t.widths) / 2
      let nA: Pt = [-ua[1], ua[0]]; if (nA[0] * o[0] + nA[1] * o[1] < 0) nA = [-nA[0], -nA[1]]
      let nB: Pt = [-ub[1], ub[0]]; if (nB[0] * o[0] + nB[1] * o[1] < 0) nB = [-nB[0], -nB[1]]
      const pA: Pt = [x[0] + nA[0] * hA, x[1] + nA[1] * hA], pB: Pt = [x[0] + nB[0] * hB, x[1] + nB[1] * hB]
      const det = ua[0] * ub[1] - ua[1] * ub[0]
      if (Math.abs(det) < 0.2) continue
      const kk = ((pB[0] - pA[0]) * ub[1] - (pB[1] - pA[1]) * ub[0]) / det
      const V: Pt = [pA[0] + ua[0] * kk, pA[1] + ua[1] * kk]
      const r = e.round
      const tl = r * Math.tan(tau / 2)
      const T1: Pt = [V[0] - ua[0] * tl, V[1] - ua[1] * tl], T2: Pt = [V[0] + ub[0] * tl, V[1] + ub[1] * tl]
      const bis: Pt = (() => { const bx = -ua[0] + ub[0], by = -ua[1] + ub[1]; const bl = Math.hypot(bx, by) || 1; return [bx / bl, by / bl] as Pt })()
      const C: Pt = [V[0] + bis[0] * (r / Math.cos(tau / 2)), V[1] + bis[1] * (r / Math.cos(tau / 2))]
      const a0 = Math.atan2(T1[1] - C[1], T1[0] - C[0])
      let da = Math.atan2(T2[1] - C[1], T2[0] - C[0]) - a0
      while (da > Math.PI) da -= 2 * Math.PI
      while (da < -Math.PI) da += 2 * Math.PI
      // 귀 = 꼭짓점 밖으로 조금 넉넉히(엔진 채움이 꼭짓점을 살짝 넘어도 깎이게)
      const out = 2
      const ring: [number, number][] = [[(T1[0] + o[0] * out) / scale, (T1[1] + o[1] * out) / scale], [(V[0] + o[0] * out * 2) / scale, (V[1] + o[1] * out * 2) / scale], [(T2[0] + o[0] * out) / scale, (T2[1] + o[1] * out) / scale]]
      const steps = Math.max(4, Math.ceil(Math.abs(da) / 0.1))
      for (let q = steps; q >= 0; q--) { const an = a0 + (da * q) / steps; ring.push([(C[0] + r * Math.cos(an)) / scale, (C[1] + r * Math.sin(an)) / scale]) }
      ring.push([ring[0][0], ring[0][1]])
      cuts.push([[ring]])
    }
    if (cuts.length && ink.length) inkR = difference(ink, union(cuts[0], ...cuts.slice(1)))
  }
  const caps: MultiPolygon = []
  for (const s of stems) {
    if (s.closed) continue
    const own: MultiPolygon = []
    for (const e of [0, 1] as const) { const c = capPolygon(s, e, scale); if (c) own.push(c) }
    if (!own.length) continue
    caps.push(...own)
    const base = perStem.get(s.id)
    perStem.set(s.id, base?.length ? union(base, ...own.map((c) => [c] as MultiPolygon)) : union(own))
  }
  if (!caps.length) return { ink: inkR, perStem }
  return { ink: inkR.length ? union(inkR, ...caps.map((c) => [c] as MultiPolygon)) : union(caps), perStem }
}

/**
 * 붙은 끝 내밈 고르기: 붙은 끝은 상대 줄기 반 두께만큼 내밀어 그리는데, 비스듬히 만나는 곳(ㅅ · ㅈ 가랑이)에선
 * 그 네모 귀가 원본 밖으로 삐져나온다. 내민 네모를 원본 위에 놓아 보고, 밖으로 나가는 칸이 6% 안쪽인 가장 긴 내밈을 고른다.
 */
export function tuneJoinCaps(stems: RefStem[], scale: number, ref: Mask): void {
  for (const s of stems) {
    if (s.closed || s.pts.length < 2) continue
    for (const k of [0, 1] as const) {
      const e = s.ends[k]
      if (e.kind === 'free') continue
      const t = stems.find((x) => x.id === e.to)
      if (!t) continue
      const n = s.pts.length
      const i = k === 0 ? 0 : n - 1, j = k === 0 ? Math.min(n - 1, 2) : Math.max(0, n - 3)
      const l = Math.hypot(s.pts[i][0] - s.pts[j][0], s.pts[i][1] - s.pts[j][1]) || 1
      const u: Pt = [(s.pts[i][0] - s.pts[j][0]) / l, (s.pts[i][1] - s.pts[j][1]) / l], v: Pt = [-u[1], u[0]]
      const h = s.widths[i] / 2
      const tw = [...t.widths].sort((a, b) => a - b)
      const full = Math.min(h, tw[Math.floor(tw.length / 2)] / 2)
      if (full < 2) continue
      const p = s.pts[i]
      e.capK = 0
      for (const f of [1, 0.75, 0.5, 0.25]) {
        const c = full * f
        const quad: Pt[] = [[p[0] + v[0] * h, p[1] + v[1] * h], [p[0] + v[0] * h + u[0] * c, p[1] + v[1] * h + u[1] * c], [p[0] - v[0] * h + u[0] * c, p[1] - v[1] * h + u[1] * c], [p[0] - v[0] * h, p[1] - v[1] * h]]
        const ring = quad.map(([x, y]) => [x / scale, y / scale] as [number, number])
        ring.push([ring[0][0], ring[0][1]])
        const cov = coverage([[ring]], scale, ref)
        if (!cov.all || cov.out / cov.all <= 0.06) { e.capK = f; break }
      }
    }
  }
}
