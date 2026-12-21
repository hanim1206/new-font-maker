import { union } from '../../src/services/polygonBoolean'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import type { Pt } from './graph'
import type { RefStem } from './stems'

/**
 * 납작붓으로 읽기 · 그리기.
 * 붓 = 긴 변 L · 짧은 변 S인 네모를 각도 θ(화면 가로가 0°, 시계 반대)로 눕힌 것. 이 붓을 중심선 따라 쓸면
 * 획 방향 φ에서의 두께는 L·|sin(φ−θ)| + S·|cos(φ−θ)|가 되고, 끝과 꺾임은 붓 꼴 그대로 나온다.
 * 그림 전체에 붓 하나(θ · L · S)를 맞추고, 줄기마다는 크기 배수 k만 둔다.
 * 열린 끝이 곧게 비스듬히 잘린 줄기(stems.ts의 nib)는 그 줄기만의 붓 각도로 쓴다(짧은 변 거의 0 = 평행사변형 획).
 */
export interface Nib {
  /** 붓 각도(°, 0~180) */
  theta: number
  /** 긴 변 · 짧은 변(px) */
  L: number
  S: number
  /** 붓 하나로 설명 안 되는 두께의 몫(잰 두께와의 차 ÷ 잰 두께, 길이로 무게 준 평균) */
  err: number
  /** 붓으로 그리는 편이 더 잘 맞아 붓으로 그린 줄기 번호 */
  used: number[]
  /** 줄기마다: 크기 배수 k, 제 붓 각도를 쓰는지 */
  per: Map<number, { k: number; own: boolean; theta: number; L: number; S: number }>
}

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const rad = (d: number) => (d * Math.PI) / 180
/** 화면 좌표(y 아래)에서 각도 θ의 방향 벡터 */
const dirOf = (deg: number): Pt => [Math.cos(rad(deg)), -Math.sin(rad(deg))]
const widthAt = (u: Pt, theta: number, L: number, S: number) => {
  const a = dirOf(theta)
  const sin = u[0] * a[1] - u[1] * a[0], cos = u[0] * a[0] + u[1] * a[1]
  return L * Math.abs(sin) + S * Math.abs(cos)
}

interface Sample { u: Pt; w: number; len: number; id: number }

function samplesOf(stems: RefStem[]): Sample[] {
  const out: Sample[] = []
  for (const s of stems) {
    const P = s.closed ? [...s.pts, s.pts[0]] : s.pts
    const W = s.closed ? [...s.widths, s.widths[0]] : s.widths
    for (let i = 0; i + 1 < P.length; i++) {
      const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1]
      const len = Math.hypot(dx, dy)
      if (len < 0.5) continue
      out.push({ u: [dx / len, dy / len], w: (W[i] + W[i + 1]) / 2, len, id: s.id })
    }
  }
  return out
}

export function fitNib(stems: RefStem[]): Nib {
  const sm = samplesOf(stems)
  const per = new Map<number, { k: number; own: boolean; theta: number; L: number; S: number }>()
  let best = { theta: 0, L: 1, S: 1, e: Infinity }
  if (sm.length) {
    for (let th = 0; th < 180; th += 2) {
      const a = dirOf(th)
      // w = L·|sin| + S·|cos|, 길이로 무게 준 최소제곱
      let s11 = 0, s12 = 0, s22 = 0, r1 = 0, r2 = 0
      for (const q of sm) {
        const sn = Math.abs(q.u[0] * a[1] - q.u[1] * a[0]), cs = Math.sqrt(Math.max(0, 1 - sn * sn))
        s11 += q.len * sn * sn; s12 += q.len * sn * cs; s22 += q.len * cs * cs
        r1 += q.len * sn * q.w; r2 += q.len * cs * q.w
      }
      const det = s11 * s22 - s12 * s12
      let L: number, S: number
      if (Math.abs(det) < 1e-6) { L = S = (r1 + r2) / (s11 + 2 * s12 + s22 || 1) } else { L = (r1 * s22 - r2 * s12) / det; S = (s11 * r2 - s12 * r1) / det }
      L = Math.max(1, L); S = Math.max(1, S)
      if (S > L) continue
      let e = 0, tl = 0
      for (const q of sm) { e += q.len * Math.abs(widthAt(q.u, th, L, S) - q.w) / Math.max(1, q.w); tl += q.len }
      e /= tl || 1
      if (e < best.e - 1e-9) best = { theta: th, L, S, e }
    }
  }
  if (!Number.isFinite(best.e)) best = { theta: 0, L: 1, S: 1, e: 1 }
  for (const s of stems) {
    const mine = sm.filter((q) => q.id === s.id)
    if (!mine.length) continue
    // 제 붓 각도가 읽힌 곧은 줄기: 짧은 변 없는 붓(평행사변형 획). 긴 변은 두께에서 거꾸로
    const endAng = (e: 0 | 1): number | null => {
      const en = s.ends[e]
      if (!en.line) return null
      const n = s.pts.length, i = e === 0 ? 0 : n - 1, j = e === 0 ? Math.min(n - 1, 2) : Math.max(0, n - 3)
      const l = Math.hypot(s.pts[i][0] - s.pts[j][0], s.pts[i][1] - s.pts[j][1]) || 1
      const u: Pt = [(s.pts[i][0] - s.pts[j][0]) / l, (s.pts[i][1] - s.pts[j][1]) / l], v: Pt = [-u[1], u[0]]
      const d: Pt = [v[0] + en.line.b * u[0], v[1] + en.line.b * u[1]]
      return (((Math.atan2(-d[1], d[0]) * 180) / Math.PI) % 180 + 180) % 180
    }
    const agree = (() => {
      if (s.closed) return false
      const a0 = endAng(0), a1 = endAng(1)
      const ok = (e: 0 | 1, a: number | null) => s.ends[e].kind !== 'free' ? s.ends[e].kind === 'join' : a !== null
      if (!ok(0, a0) || !ok(1, a1)) return false
      if (a0 !== null && a1 !== null) { const d = Math.abs(a0 - a1); return Math.min(d, 180 - d) < 12 }
      return a0 !== null || a1 !== null
    })()
    if (!s.closed && s.straight && s.nib !== undefined && agree) {
      const u = mine[0].u, a = dirOf(s.nib)
      const sin = Math.abs(u[0] * a[1] - u[1] * a[0])
      if (sin > 0.35) { per.set(s.id, { k: 1, own: true, theta: s.nib, L: median(mine.map((q) => q.w)) / sin, S: 1 }); continue }
    }
    const k = median(mine.map((q) => q.w / Math.max(1, widthAt(q.u, best.theta, best.L, best.S))))
    per.set(s.id, { k, own: false, theta: best.theta, L: best.L * k, S: best.S * k })
  }
  return { theta: best.theta, L: best.L, S: best.S, err: best.e, per, used: [] }
}

function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo: Pt[] = []
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  const up: Pt[] = []
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q) }
  return [...lo.slice(0, -1), ...up.slice(0, -1)]
}

/** 붓을 중심선 따라 쓸어 그린 잉크(em = px ÷ scale) */
export function drawNibParts(stems: RefStem[], nib: Nib, scale: number): Map<number, MultiPolygon> {
  const parts = new Map<number, MultiPolygon>()
  for (const s of stems) {
    const pr = nib.per.get(s.id)
    if (!pr || s.pts.length < 2) continue
    const a = dirOf(pr.theta), b: Pt = [-a[1], a[0]]
    const hl = pr.L / 2, hs = pr.S / 2
    const corners: Pt[] = [[a[0] * hl + b[0] * hs, a[1] * hl + b[1] * hs], [a[0] * hl - b[0] * hs, a[1] * hl - b[1] * hs], [-a[0] * hl - b[0] * hs, -a[1] * hl - b[1] * hs], [-a[0] * hl + b[0] * hs, -a[1] * hl + b[1] * hs]]
    let P = s.pts.map((q) => [q[0], q[1]] as Pt)
    if (s.closed) P = [...P, P[0]]
    else {
      // 열린 끝: 붓 가운데가 멈추는 자리 = 잰 끝선이 중심선과 만나는 자리(붓의 앞쪽 반 넓이만큼 뒤로)
      for (const e of [0, 1] as const) {
        const en = s.ends[e]
        if (en.kind !== 'free' && !(en.kind === 'join' && en.profile)) continue
        const n = P.length, i = e === 0 ? 0 : n - 1, j = e === 0 ? Math.min(n - 1, 2) : Math.max(0, n - 3)
        const l = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) || 1
        const u: Pt = [(P[i][0] - P[j][0]) / l, (P[i][1] - P[j][1]) / l]
        let reach = (en.dL + en.dR) / 2
        if (en.line) reach = en.line.a
        else if (en.profile && en.profile.length >= 2) {
          let area = 0, span = 0
          for (let q = 0; q + 1 < en.profile.length; q++) { const ds = Math.abs(en.profile[q + 1][0] - en.profile[q][0]); area += (ds * (en.profile[q][1] + en.profile[q + 1][1])) / 2; span += ds }
          if (span > 0) reach = area / span
        }
        const w = Math.max(1, widthAt(u, pr.theta, pr.L, pr.S))
        const front = (pr.L * pr.S) / (2 * w)
        const d = Math.max(-l * 0.4, reach - front)
        P[i] = [P[i][0] + u[0] * d, P[i][1] + u[1] * d]
      }
    }
    const own: MultiPolygon[] = []
    for (let i = 0; i + 1 < P.length; i++) {
      const pts: Pt[] = []
      for (const c of corners) { pts.push([P[i][0] + c[0], P[i][1] + c[1]], [P[i + 1][0] + c[0], P[i + 1][1] + c[1]]) }
      const h = hull(pts)
      if (h.length < 3) continue
      const ring = h.map(([x, y]) => [x / scale, y / scale] as [number, number])
      ring.push([ring[0][0], ring[0][1]])
      own.push([[ring]])
    }
    if (own.length) parts.set(s.id, own.length === 1 ? own[0] : union(own[0], ...own.slice(1)))
  }
  return parts
}
