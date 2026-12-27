import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import { difference, union, xor } from '../../src/services/polygonBoolean'
import type { MultiPolygon, Pair, Polygon, Ring } from '../../src/services/polygonBoolean'
import type { OpenStem, RingStem, Stem } from './types'

/**
 * 줄기 엔진 그리기: 줄기 목록 → 잉크 윤곽(em 0–1).
 * P1 다시 그리기(typetalog julgi/track.py draw, 설정 PEXT=1 · CFILL=1 · RING=2)를 그대로 옮겼다.
 * 그래서 P1 값을 넣으면 P1이 잰 그 잉크가 나온다.
 *
 * - 열린 줄기: 중심선 양쪽으로 반 두께, 끝은 반듯하게. 끝마다 네모 하나를 덧댄다.
 *   붙은 끝(이음 · 닿음)은 min(제 반 두께, 상대 반 두께)만큼, 열린 끝은 잰 끝 내밈만큼.
 *   열린 끝 바로 옆에 다른 줄기의 닿는 끝이 와 있으면(ㄹ ㅂ ㅁ 모서리) 그 줄기 바깥 가장자리까지 채운다.
 * - 고리(ㅇ ㅎ 동그라미): 16점을 주기 3차 곡선으로 64점까지 늘린 중심선을 「가로 tx · 세로 ty 타원 붓」으로 긋는다.
 *   (P1 꾸러미 그리기 julgi/p16_fig.py toS와 같음)
 */

/** 모서리 채움에서 「바로 옆」으로 보는 틈(track.py 4px = 5u) */
const CORNER_SLACK = 0.005
/** 원 · 둥근 이음 다각형 세밀도(em). 0.2u */
const ARC_TOLERANCE = 0.0002
/** 중심선 방향은 앞뒤 세 점으로 잰다(track.py normals span=3) */
const NORMAL_SPAN = 3

export interface StemInk {
  /** 글자 잉크 전체 */
  ink: MultiPolygon
  /** 줄기 번호 → 그 줄기 잉크 */
  perStem: Map<number, MultiPolygon>
}

type Vec = [number, number]

const unit = (v: Vec): Vec => {
  const n = Math.hypot(v[0], v[1]) || 1e-9
  return [v[0] / n, v[1] / n]
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]]

function normals(points: Vec[], closed: boolean): Vec[] {
  const n = points.length
  return points.map((_, i) => {
    const a = closed ? points[(i - NORMAL_SPAN + n * 4) % n] : points[Math.max(0, i - NORMAL_SPAN)]
    const b = closed ? points[(i + NORMAL_SPAN) % n] : points[Math.min(n - 1, i + NORMAL_SPAN)]
    const t = unit(sub(b, a))
    return [-t[1], t[0]]
  })
}

const closeRing = (pts: Vec[]): Ring => [...pts.map((p): Pair => [p[0], p[1]]), [pts[0][0], pts[0][1]]]

function shoelace(pts: Vec[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p[0] * q[1] - q[0] * p[1]
  }
  return a / 2
}

function circle(c: Vec, r: number): Polygon {
  const k = Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - ARC_TOLERANCE / Math.max(r, 1e-9)))))
  const pts: Vec[] = []
  for (let i = 0; i < k; i += 1) pts.push([c[0] + r * Math.cos((2 * Math.PI * i) / k), c[1] + r * Math.sin((2 * Math.PI * i) / k)])
  return [closeRing(pts)]
}


/** 중심선 양쪽 반 두께 몸통. 윤곽이 제 몸을 가로지르면(심하게 휜 줄기) 토막 네모 + 마디 원으로 메운다 */
function openBody(points: Vec[], hs: number[]): MultiPolygon {
  const nv = normals(points, false)
  const left = points.map((p, i): Vec => [p[0] + nv[i][0] * hs[i], p[1] + nv[i][1] * hs[i]])
  const right = points.map((p, i): Vec => [p[0] - nv[i][0] * hs[i], p[1] - nv[i][1] * hs[i]])
  const outline = [...left, ...right.reverse()]
  right.reverse()
  const want = points.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - points[i][0], q[1] - points[i][1]) * (hs[i] + hs[i + 1]), 0)
  if (Math.abs(shoelace(outline)) >= 0.85 * want) return union([closeRing(outline)])
  const pieces: Polygon[] = []
  for (let i = 0; i < points.length - 1; i += 1) pieces.push([closeRing([left[i], left[i + 1], right[i + 1], right[i]])])
  for (let i = 1; i < points.length - 1; i += 1) pieces.push(circle(points[i], hs[i]))
  return union(pieces[0], ...pieces.slice(1))
}

function openStem(s: OpenStem, all: Stem[], half: Map<number, number>, skip: ReadonlySet<string>, joins = false, round = false): MultiPolygon {
  const P = s.points as Vec[]
  const hs = P.map((_, i) => (s.widths?.[i] ?? s.thickness) / 2)
  const parts: Polygon[] = []
  const cutters: MultiPolygon[] = []
  const body = openBody(P, hs)
  const ends: [keyof OpenStem['rel'], number, number, number][] = [
    ['head', 0, 1, s.cap[0]],
    ['tail', P.length - 1, P.length - 2, s.cap[1]],
  ]
  for (const [end, idx, ref, ce] of ends) {
    if (skip.has(`${s.n}:${end}`)) continue
    const h = hs[idx]
    const p = P[idx]
    const u0 = unit(sub(p, P[ref]))
    const v: Vec = [-u0[1], u0[0]]
    const target = s.rel[end]
    let ext: number
    if (target === null) {
      // 열린 끝: 잰 끝 내밈, 옆에 닿는 끝이 와 있으면 그 줄기 바깥 가장자리까지
      ext = ce
      for (const y of all) {
        if (y === s || y.closed || y.points.length < 2) continue
        for (const [e2, i2] of [['head', 0], ['tail', y.points.length - 1]] as const) {
          if (y.rel[e2] !== s.n) continue
          const q = y.points[i2] as Vec
          const yh = y.thickness / 2
          if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= h + yh + CORNER_SLACK) {
            const d = (p[0] - q[0]) * u0[0] + (p[1] - q[1]) * u0[1]
            ext = Math.max(ext, yh - d)
          }
        }
      }
    } else {
      // 붙은 끝: 상대 줄기 반 두께만큼(제 반 두께를 넘지 않게) 내밀어 모서리를 채움
      const th = half.get(target)
      ext = th === undefined ? h : Math.min(h, th)
      const y = joins ? all.find((x) => x.n === target) : undefined
      if (y && !y.closed) {
        // 닿는 줄기 중심선까지만 내민다: 휜 줄기에 닿아도 건너편으로 삐져나오지 않게
        const reach = rayToLine(p, u0, y.points as Vec[], h + (th ?? h))
        if (reach !== null) ext = Math.max(0, Math.min(ext + h, reach))
      }
    }
    if (round && target === null) {
      // 둥근 끝: 반 두께 원으로 맺는다. 원 가운데 = 내민 끝에서 반 두께 안쪽 → 끝 길이는 뭉툭할 때와 같다
      // (하니무스 12-15 「둥글게 해도 네모일 때와 같은 길이로」). 내밈이 반 두께보다 짧으면 몸통 귀를 원 밖만큼 깎는다
      // 원은 몸통 위에 앉혀야 한다: 끝 두 점 방향은 끝이 살짝 휘면 옆으로 틀어져 원이 몸통에서 비껴 턱 · 끊김이 생겼다
      // (하니무스 12-15 「둥근 펜에서 닿는 데가 끊겨」) → 끝에서 반 두께 넘게 떨어진 점까지 본 방향을 쓴다
      let back = ref
      while (back > 0 && back < P.length - 1 && Math.hypot(P[back][0] - p[0], P[back][1] - p[1]) < h) back += idx === 0 ? 1 : -1
      const u1 = unit(sub(p, P[back])), w: Vec = [-u1[1], u1[0]]
      const c = ext - h
      const o: Vec = [p[0] + u1[0] * c, p[1] + u1[1] * c]
      if (c < -1e-6) {
        const m = h * 1.02, f = -c + h * 0.02
        cutters.push(difference([[closeRing([[o[0] + w[0] * m, o[1] + w[1] * m], [o[0] + w[0] * m + u1[0] * f, o[1] + w[1] * m + u1[1] * f], [o[0] - w[0] * m + u1[0] * f, o[1] - w[1] * m + u1[1] * f], [o[0] - w[0] * m, o[1] - w[1] * m]])]], circle(o, h)))
      }
      if (c > 1e-6) parts.push([closeRing([[p[0] + w[0] * h, p[1] + w[1] * h], [o[0] + w[0] * h, o[1] + w[1] * h], [o[0] - w[0] * h, o[1] - w[1] * h], [p[0] - w[0] * h, p[1] - w[1] * h]])])
      parts.push(circle(o, h))
      continue
    }
    if (ext < 1e-3 * h) continue
    const a: Vec = [p[0] + v[0] * h, p[1] + v[1] * h]
    const b: Vec = [p[0] - v[0] * h, p[1] - v[1] * h]
    parts.push([closeRing([a, [a[0] + u0[0] * ext, a[1] + u0[1] * ext], [b[0] + u0[0] * ext, b[1] + u0[1] * ext], b])])
  }
  const trimmed = cutters.length ? difference(body, union(cutters[0], ...cutters.slice(1))) : body
  return parts.length ? union(trimmed, ...parts) : trimmed
}

/** p에서 u 방향 반직선이 꺾은선과 처음 만나는 거리(뒤로 back까지 봄). 못 만나면 null */
function rayToLine(p: Vec, u: Vec, line: Vec[], back: number): number | null {
  let best: number | null = null
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1]
    const e: Vec = [b[0] - a[0], b[1] - a[1]]
    const det = u[0] * -e[1] + e[0] * u[1]
    if (Math.abs(det) < 1e-12) continue
    const d: Vec = [a[0] - p[0], a[1] - p[1]]
    const s = (d[0] * -e[1] + e[0] * d[1]) / det
    const r = (u[0] * d[1] - u[1] * d[0]) / det
    if (r < -1e-9 || r > 1 + 1e-9 || s < -back) continue
    if (best === null || Math.abs(s) < Math.abs(best)) best = s
  }
  return best
}

/** 고리를 그릴 때 늘리는 점 수(P1 그리기 p16_fig.py toS와 같음) */
const RING_SAMPLES = 64
/** 마디 간격: 'chord' 점 사이 거리 · 'uniform' 고른 간격(P1 그리기와 같음). 시험용으로 환경 값 STEM_RING_KNOTS를 읽는다 */
const RING_KNOTS: 'chord' | 'uniform' = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.STEM_RING_KNOTS === 'uniform' ? 'uniform' : 'chord'

/**
 * 닫힌 3차 곡선(주기 경계) 2계 미분. 마디 간격 h[i] = 점 i → i+1 매개 길이.
 * h[i-1]M[i-1] + 2(h[i-1]+h[i])M[i] + h[i]M[i+1] = 6((y[i+1]−y[i])/h[i] − (y[i]−y[i-1])/h[i-1])
 */
function periodicSecond(y: number[], h: number[]): number[] {
  const n = y.length
  const A = Array.from({ length: n }, (_, i) => {
    const row = new Array<number>(n + 1).fill(0)
    const hp = h[(i + n - 1) % n]
    const hi = h[i]
    row[i] += 2 * (hp + hi)
    row[(i + n - 1) % n] += hp
    row[(i + 1) % n] += hi
    row[n] = 6 * ((y[(i + 1) % n] - y[i]) / hi - (y[i] - y[(i + n - 1) % n]) / hp)
    return row
  })
  for (let c = 0; c < n; c += 1) {
    let piv = c
    for (let r = c + 1; r < n; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r
    ;[A[c], A[piv]] = [A[piv], A[c]]
    for (let r = 0; r < n; r += 1) {
      if (r === c || A[r][c] === 0) continue
      const f = A[r][c] / A[c][c]
      for (let k = c; k <= n; k += 1) A[r][k] -= f * A[c][k]
    }
  }
  return A.map((row, i) => row[n] / row[i])
}

/** 닫힌 점 값들을 주기 3차 곡선 위 m개로 늘린다. 마디 간격 h(합 1), 고른 간격이면 scipy CubicSpline periodic과 같다 */
function periodicResample(y: number[], h: number[], m: number): number[] {
  const n = y.length
  if (n < 3) return y
  const M = periodicSecond(y, h)
  const knots = [0]
  for (let i = 0; i < n; i += 1) knots.push(knots[i] + h[i])
  const out: number[] = []
  let i = 0
  for (let j = 0; j < m; j += 1) {
    const x = (j / m) * knots[n]
    while (i < n - 1 && x > knots[i + 1]) i += 1
    const hi = h[i]
    const a = knots[i + 1] - x
    const b = x - knots[i]
    const i1 = (i + 1) % n
    out.push((M[i] * a ** 3 + M[i1] * b ** 3) / (6 * hi) + (y[i] / hi - (M[i] * hi) / 6) * a + (y[i1] / hi - (M[i1] * hi) / 6) * b)
  }
  return out
}

/**
 * 고리 마디 간격: 너비 · 높이를 1로 맞춘 자리에서 잰 점 사이 거리.
 * 16점은 각도로 고르게 찍혀, 납작한 고리는 양 끝 점 사이가 성기다. 그대로 잰 거리로 이으면 끝이 럭비공처럼 뾰족해진다
 * (하니무스 2026-12-27). 너비 · 높이를 맞춰 재면 동그란 고리와 같은 셈이 되어 납작해져도 끝이 둥글다
 */
function chordKnots(points: [number, number][]): number[] {
  const n = points.length
  const span = (k: 0 | 1) => Math.max(1e-9, Math.max(...points.map((p) => p[k])) - Math.min(...points.map((p) => p[k])))
  const w = span(0), h = span(1)
  const d = points.map((p, i) => Math.max(1e-9, Math.hypot((points[(i + 1) % n][0] - p[0]) / w, (points[(i + 1) % n][1] - p[1]) / h)))
  const total = d.reduce((s, v) => s + v, 0)
  return d.map((v) => v / total)
}

function ringStem(s: RingStem): MultiPolygon {
  // 고리 16점은 곡선 위 표본: 곧은 선으로 이으면 16각형이 돼 바깥이 깎인다 → 매끈한 곡선 64점으로 늘려 그린다
  const h = RING_KNOTS === 'chord' ? chordKnots(s.points) : s.points.map(() => 1 / s.points.length)
  const xs = periodicResample(s.points.map((p) => p[0]), h, RING_SAMPLES)
  const ys = periodicResample(s.points.map((p) => p[1]), h, RING_SAMPLES)
  const P = xs.map((x, i): Vec => [x, ys[i]])
  const thickness = periodicResample(s.thickness, h, RING_SAMPLES)
  if (s.ring) {
    const tx = Math.max(0.001, s.ring.tx)
    const ty = Math.max(0.001, s.ring.ty)
    const k = tx / ty
    const paths = inflatePathsD([P.map(([x, y]) => ({ x, y: y * k }))], tx / 2, JoinType.Round, EndType.Joined, 2, 8, ARC_TOLERANCE)
    const rings = paths
      .map((path) => path.map((q): Vec => [q.x, q.y / k]))
      .filter((r) => r.length >= 3)
      .sort((a, b) => Math.abs(shoelace(b)) - Math.abs(shoelace(a)))
    if (!rings.length) return []
    return union(rings.map(closeRing))
  }
  const nv = normals(P, true)
  const A = P.map((p, i): Vec => [p[0] + nv[i][0] * thickness[i] / 2, p[1] + nv[i][1] * thickness[i] / 2])
  const B = P.map((p, i): Vec => [p[0] - nv[i][0] * thickness[i] / 2, p[1] - nv[i][1] * thickness[i] / 2])
  return xor(union([closeRing(A)]), union([closeRing(B)]))
}

function hull(pts: Vec[]): Vec[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: Vec, a: Vec, b: Vec) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Vec[] = [], upper: Vec[] = []
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q) }
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q) }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

/** 줄기 끝 하나: 끝점 · 바깥 방향 · 반 두께 */
function endOf(s: OpenStem, end: 'head' | 'tail'): { p: Vec; u: Vec; h: number } {
  const P = s.points as Vec[]
  const [i, j] = end === 'head' ? [0, 1] : [P.length - 1, P.length - 2]
  return { p: P[i], u: unit(sub(P[i], P[j])), h: (s.widths?.[i] ?? s.thickness) / 2 }
}

/**
 * 모서리 이음(ㅁ ㄷ ㄹ 꺾임): 한 줄기 끝이 닿는 줄기의 「끝」 바로 옆이면 두 끝 네모를 따로 내밀지 않고
 * 두 줄기 띠가 겹치는 평행사변형 + 두 끝 단면을 하나로 감싼다 → 휜 줄기라도 꼭지점이 뾰족하게 튀지 않는다.
 */
function cornerJoins(stems: Stem[]): { skip: Set<string>; patches: Polygon[] } {
  const skip = new Set<string>()
  const patches: Polygon[] = []
  const byN = new Map(stems.map((s) => [s.n, s]))
  for (const s of stems) {
    if (s.closed || s.points.length < 2) continue
    for (const end of ['head', 'tail'] as const) {
      const t = s.rel[end] == null ? undefined : byN.get(s.rel[end]!)
      if (!t || t.closed || t.points.length < 2) continue
      const a = endOf(s, end)
      const near = (['head', 'tail'] as const).map((e) => ({ e, ...endOf(t, e) }))
        .filter((b) => Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) <= a.h + b.h + CORNER_SLACK)
        .sort((x, y) => Math.hypot(x.p[0] - a.p[0], x.p[1] - a.p[1]) - Math.hypot(y.p[0] - a.p[0], y.p[1] - a.p[1]))[0]
      if (!near) continue
      skip.add(`${s.n}:${end}`)
      skip.add(`${t.n}:${near.e}`)
      const va: Vec = [-a.u[1], a.u[0]], vb: Vec = [-near.u[1], near.u[0]]
      const pts: Vec[] = [
        [a.p[0] + va[0] * a.h, a.p[1] + va[1] * a.h], [a.p[0] - va[0] * a.h, a.p[1] - va[1] * a.h],
        [near.p[0] + vb[0] * near.h, near.p[1] + vb[1] * near.h], [near.p[0] - vb[0] * near.h, near.p[1] - vb[1] * near.h],
      ]
      const det = a.u[0] * near.u[1] - a.u[1] * near.u[0]
      // ㅅ ㅈ ㅊ 갈래(내림이 삐침 몸에서 갈라짐)는 꼭지점이 없는 이음: 두 띠의 겹침까지 감싸면 꼭대기가 비스듬히 솟고 다리 사이에 가시가 생긴다(900 「수」) → 두 끝 단면만 감싼다
      const fork = s.name === '내림' && t.name === '삐침'
      if (!fork && Math.abs(det) > 0.3) {
        // 두 띠(끝 방향 직선 ± 반 두께)의 겹침 = 꼭지점 네 점
        for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
          const o1: Vec = [a.p[0] + va[0] * a.h * sa, a.p[1] + va[1] * a.h * sa]
          const o2: Vec = [near.p[0] + vb[0] * near.h * sb, near.p[1] + vb[1] * near.h * sb]
          const k = ((o2[0] - o1[0]) * near.u[1] - (o2[1] - o1[1]) * near.u[0]) / det
          const q: Vec = [o1[0] + a.u[0] * k, o1[1] + a.u[1] * k]
          // 끝에서 멀리 떨어진 겹침은 버린다(두 줄기가 끝에서 비껴 만나는 꼴)
          if (Math.hypot(q[0] - a.p[0], q[1] - a.p[1]) <= 2 * (a.h + near.h) + CORNER_SLACK) pts.push(q)
        }
      }
      patches.push([closeRing(hull(pts))])
    }
  }
  return { skip, patches }
}

export interface DrawOptions {
  /** 모서리를 띠 겹침으로 잇는다(줄기 시험판). 끄면 P1 다시 그리기와 똑같다 */
  joins?: boolean
  /** [앞선 줄기, 깎이는 줄기]: 앞선 줄기 잉크를 gap만큼 부풀려 깎는다(만나는 자리 흰 선, touch.ts) */
  cuts?: ([number, number] | [number, number, number])[]
  gap?: number
  /** 열린 끝을 둥글게(줄기 시험판 「획 끝」) */
  round?: boolean
}

/** 잉크를 d만큼 부풀린다(바깥 테두리만 — 고리 속공간은 안 봄) */
function grow(ink: MultiPolygon, d: number): MultiPolygon {
  const paths = ink.map((poly) => poly[0].slice(0, -1).map(([x, y]) => ({ x, y })))
  const out = inflatePathsD(paths, d, JoinType.Round, EndType.Polygon, 2, 8, ARC_TOLERANCE)
  const rings = out.map((path) => closeRing(path.map((q): Vec => [q.x, q.y]))).filter((r) => r.length >= 4)
  return rings.length ? union(rings.map((r) => [r])) : []
}

/** 줄기 목록을 그린다. 입력은 고치지 않는다 */
export function drawStems(stems: Stem[], options: DrawOptions = {}): StemInk {
  const { skip, patches } = options.joins ? cornerJoins(stems) : { skip: new Set<string>(), patches: [] }
  const half = new Map<number, number>()
  for (const s of stems) {
    if (s.closed) {
      const t = [...s.thickness].sort((a, b) => a - b)
      half.set(s.n, (t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2) / 2)
    } else half.set(s.n, s.thickness / 2)
  }
  const perStem = new Map<number, MultiPolygon>()
  for (const s of stems) {
    if (s.points.length < 2) continue
    perStem.set(s.n, s.closed ? ringStem(s) : openStem(s, stems, half, skip, options.joins === true, options.round === true))
  }
  for (const [a, b, g] of options.cuts ?? []) {
    const lead = perStem.get(a), back = perStem.get(b)
    if (!lead?.length || !back?.length) continue
    perStem.set(b, difference(back, grow(lead, g ?? options.gap ?? 0)))
  }
  const all = [...perStem.values(), ...patches.map((p) => [p] as MultiPolygon)].filter((g) => g.length)
  return { ink: all.length ? union(all[0], ...all.slice(1)) : [], perStem }
}
