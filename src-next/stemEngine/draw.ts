import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import { union, xor } from '../../src/services/polygonBoolean'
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

const polyline = (pts: Vec[]): number => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0)

/** 중심선 양쪽 반 두께 몸통. 윤곽이 제 몸을 가로지르면(심하게 휜 줄기) 토막 네모 + 마디 원으로 메운다 */
function openBody(points: Vec[], h: number): MultiPolygon {
  const nv = normals(points, false)
  const left = points.map((p, i): Vec => [p[0] + nv[i][0] * h, p[1] + nv[i][1] * h])
  const right = points.map((p, i): Vec => [p[0] - nv[i][0] * h, p[1] - nv[i][1] * h])
  const outline = [...left, ...right.reverse()]
  right.reverse()
  if (Math.abs(shoelace(outline)) >= 0.85 * polyline(points) * 2 * h) return union([closeRing(outline)])
  const pieces: Polygon[] = []
  for (let i = 0; i < points.length - 1; i += 1) pieces.push([closeRing([left[i], left[i + 1], right[i + 1], right[i]])])
  for (let i = 1; i < points.length - 1; i += 1) pieces.push(circle(points[i], h))
  return union(pieces[0], ...pieces.slice(1))
}

function openStem(s: OpenStem, all: Stem[], half: Map<number, number>): MultiPolygon {
  const P = s.points as Vec[]
  const h = s.thickness / 2
  const parts: Polygon[] = []
  const body = openBody(P, h)
  const ends: [keyof OpenStem['rel'], number, number, number][] = [
    ['head', 0, 1, s.cap[0]],
    ['tail', P.length - 1, P.length - 2, s.cap[1]],
  ]
  for (const [end, idx, ref, ce] of ends) {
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
    }
    if (ext < 1e-3 * h) continue
    const a: Vec = [p[0] + v[0] * h, p[1] + v[1] * h]
    const b: Vec = [p[0] - v[0] * h, p[1] - v[1] * h]
    parts.push([closeRing([a, [a[0] + u0[0] * ext, a[1] + u0[1] * ext], [b[0] + u0[0] * ext, b[1] + u0[1] * ext], b])])
  }
  return parts.length ? union(body, ...parts) : body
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

/** 고리 마디 간격: 점 사이 거리(끈 길이). 납작한 고리는 각도로 고르게 찍힌 점이 양 끝에서 성겨, 고른 간격으로 이으면 끝이 무뎌진다 */
function chordKnots(points: [number, number][]): number[] {
  const n = points.length
  const d = points.map((p, i) => Math.max(1e-9, Math.hypot(points[(i + 1) % n][0] - p[0], points[(i + 1) % n][1] - p[1])))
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

/** 줄기 목록을 그린다. 입력은 고치지 않는다 */
export function drawStems(stems: Stem[]): StemInk {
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
    perStem.set(s.n, s.closed ? ringStem(s) : openStem(s, stems, half))
  }
  const all = [...perStem.values()].filter((g) => g.length)
  return { ink: all.length ? union(all[0], ...all.slice(1)) : [], perStem }
}
