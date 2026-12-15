import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { union } from '../../src/services/polygonBoolean'
import type { Stem } from '../stemEngine/types'

/**
 * 줄기 시험판 「꼴 바꾸기」 넷(하니무스 12-15 「추천한 것 넣어 줘」).
 * ① 획 끝 · ② 기울기 · 너비 · ③ 획 대비는 줄기에, ④ 질감(거칠기 · 번짐)은 다 그린 잉크에 건다.
 * 모두 [임시] 값 — 시험판에서 눈으로 보려고 넣은 것, 사전 · 엔진 규칙 아님.
 */
export type EndShape = 'flat' | 'round' | 'sharp'
export interface GlyphStyle {
  end: EndShape
  /** 기울기(도, 오른쪽으로 눕힘 +) */
  slant: number
  /** 너비(장평) 몫, 1 = 그대로 */
  width: number
  /** 획 대비 0~1: 가로 쪽 가늘게 · 세로 쪽 굵게 */
  contrast: number
  /** 거칠기(u) */
  rough: number
  /** 잉크 번짐(u) */
  bleed: number
}
export const PLAIN_STYLE: GlyphStyle = { end: 'flat', slant: 0, width: 1, contrast: 0, rough: 0, bleed: 0 }

type Vec = [number, number]
const U = 1000

/** ② 기울기 · 너비: 글자 가운데(0.5, 0.5) 기준. 두께는 그대로 */
function shape(p: Vec, slant: number, width: number): Vec {
  const k = Math.tan((slant * Math.PI) / 180)
  return [0.5 + (p[0] - 0.5) * width + (0.5 - p[1]) * k, p[1]]
}

/** 줄기 방향이 가로에 가까운 몫(1 = 가로, 0 = 세로) */
function horizontalness(points: readonly Vec[]): number {
  const a = points[0], b = points[points.length - 1]
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
  return (dx / l) ** 2
}

/** ① ② ③을 뼈대에 건다(휨 · 규칙 전) */
export function styleBase(stems: readonly Stem[], st: GlyphStyle): Stem[] {
  const thin = 1 - 0.6 * st.contrast, fat = 1 + 0.3 * st.contrast
  return stems.map((s): Stem => {
    const points = (st.slant || st.width !== 1) ? s.points.map((p) => shape(p as Vec, st.slant, st.width)) : s.points
    if (s.closed) {
      // 고리: 가로 두께(tx, 옆 벽) = 세로 쪽, 세로 두께(ty, 위아래) = 가로 쪽
      const ring = s.ring && { tx: s.ring.tx * fat, ty: s.ring.ty * thin }
      const thickness = st.contrast ? s.thickness.map((t) => t * (thin + fat) / 2) : s.thickness
      return { ...s, points, ring, thickness }
    }
    const h = horizontalness(s.points as Vec[])
    const k = st.contrast ? thin * h + fat * (1 - h) : 1
    return { ...s, points, thickness: s.thickness * k, widths: s.widths?.map((w) => w * k) }
  })
}

/** ① 날카로운 끝: 열린 끝 쪽 30%를 15%까지 가늘게(이어진 끝은 그대로) */
export function sharpenEnds(stems: readonly Stem[]): Stem[] {
  return stems.map((s): Stem => {
    if (s.closed || (s.rel.head !== null && s.rel.tail !== null)) return s
    const P = s.points as Vec[]
    const arc = [0]
    for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    const L = arc[arc.length - 1] || 1
    const ease = (x: number) => { const t = Math.max(0, Math.min(1, x / 0.3)); return 0.15 + 0.85 * Math.sin((t * Math.PI) / 2) }
    const widths = P.map((_, i) => {
      const f = arc[i] / L
      let k = 1
      if (s.rel.head === null) k = Math.min(k, ease(f))
      if (s.rel.tail === null) k = Math.min(k, ease(1 - f))
      return (s.widths?.[i] ?? s.thickness) * k
    })
    return { ...s, widths, cap: [s.rel.head === null ? 0 : s.cap[0], s.rel.tail === null ? 0 : s.cap[1]] }
  })
}

function rnd(seed: number) { return (k: number) => { const x = Math.sin(seed * 91.17 + k * 12.9898) * 43758.5453; return x - Math.floor(x) } }

/** ④ 질감: 번짐(부풀렸다가 덜 줄여 모서리가 뭉근하게) → 거칠기(테두리를 고르게 다시 찍고 잔물결) */
export function textureInk(ink: MultiPolygon, roughU: number, bleedU: number, seed = 1): MultiPolygon {
  let out = ink
  if (bleedU > 0) {
    const b = bleedU / U
    const paths = out.flatMap((poly) => poly.map((ring) => ring.slice(0, -1).map(([x, y]) => ({ x, y }))))
    const grown = inflatePathsD(paths, b, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
    const back = inflatePathsD(grown, -b * 0.55, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
    out = ringsToMp(back.map((path) => path.map((q): Vec => [q.x, q.y])))
  }
  if (roughU > 0) {
    const a = roughU / U, step = 0.004, r = rnd(seed)
    let k = 0
    out = out.map((poly) => poly.map((ring) => {
      const pts = ring.slice(0, -1) as Vec[]
      const res: Vec[] = []
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length]
        const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step))
        for (let j = 0; j < n; j++) res.push([p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n])
      }
      const m = res.length
      // 마디 3개마다 값 하나, 사이는 부드럽게 — 잔물결
      const knot = Array.from({ length: Math.ceil(m / 3) + 1 }, () => r(k++) * 2 - 1)
      const moved = res.map((p, i) => {
        const prev = res[(i - 1 + m) % m], next = res[(i + 1) % m]
        const tx = next[0] - prev[0], ty = next[1] - prev[1], l = Math.hypot(tx, ty) || 1
        const f = i / 3, i0 = Math.floor(f), t = f - i0, s = t * t * (3 - 2 * t)
        const o = a * (knot[i0 % knot.length] * (1 - s) + knot[(i0 + 1) % knot.length] * s)
        return [p[0] - (ty / l) * o, p[1] + (tx / l) * o] as Vec
      })
      return [...moved, moved[0]]
    }))
  }
  return out
}

/** 방향 섞인 고리 묶음 → 바깥 · 구멍 짝 MultiPolygon(겹침은 합침) */
function ringsToMp(rings: Vec[][]): MultiPolygon {
  const closed = rings.filter((r) => r.length >= 3).map((r) => [...r, r[0]])
  const area = (r: Vec[]) => r.slice(0, -1).reduce((s, p, i) => s + p[0] * r[i + 1][1] - r[i + 1][0] * p[1], 0) / 2
  if (!closed.length) return []
  const sign = Math.sign(area(closed.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a))))
  const outer = closed.filter((r) => Math.sign(area(r)) === sign)
  const holes = closed.filter((r) => Math.sign(area(r)) !== sign)
  const inside = (p: Vec, r: Vec[]) => {
    let c = false
    for (let i = 0, j = r.length - 2; i < r.length - 1; j = i++) {
      if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
    }
    return c
  }
  const polys = outer.map((o) => [o, ...holes.filter((h) => inside(h[0], o))])
  return polys.length > 1 ? union(polys[0], ...polys.slice(1)) : polys
}
