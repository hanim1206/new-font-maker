import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { union } from '../../src/services/polygonBoolean'
import type { Stem } from '../stemEngine/types'
import { applyEdits, type StemEdits } from './editStems'

/**
 * 줄기 시험판 「꼴 바꾸기」 넷(하니무스 12-15 「추천한 것 넣어 줘」).
 * ① 획 끝 · ② 기울기 · 너비 · ③ 획 대비는 줄기에, ④ 질감(거칠기 · 번짐)은 다 그린 잉크에 건다.
 * 모두 [임시] 값 — 시험판에서 눈으로 보려고 넣은 것, 사전 · 엔진 규칙 아님.
 */
export type EndShape = 'flat' | 'round' | 'sharp'
export type SerifKind = 'none' | 'v' | 'h' | 'both'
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
  /** 개성 규칙(하니무스 노트 12-15 18:29) — 곁줄기 · 걸침 높이 옮김(u, 아래 +) */
  beam: number
  /** 두 기둥 홀자(ㅐ ㅔ …)에서 왼 기둥을 위에서 줄이는 몫 0~0.35 */
  pillar: number
  /** 쌍닿자 크기 비: 앞 닿자 몫 −0.3~0.3(+ = 앞이 크고 뒤가 작음) */
  double: number
  /** 자소 비율(하니무스 12-15 「닿자랑 홀자의 비율, 자소 밸런스」) — 닿자 몫 1 = 그대로. 커지면 홀자 쪽이 그만큼 좁아짐 */
  cho: number
  /** 받침 몫 1 = 그대로. 커지면 받침이 위로 자라고 위(닿자 + 홀자)가 그만큼 낮아짐 */
  jong: number
  /** 부리: 세로줄기 머리 · 가로줄기 왼끝 */
  serif: SerifKind
  /** 납작 붓 촉 0~0.8(0 = 둥근 촉, 방향 상관없이 같은 두께) */
  nib: number
  /** 뾰족한 펜의 뾰족함 0~1(끝 가늘어지는 길이 · 끝 두께) */
  sharp: number
  /** 붓 촉 각도(도, 가로에서 시계 반대로 +). 줄기가 이 방향으로 가면 가늘고, 직각으로 가면 굵다 */
  nibAngle: number
}
export const PLAIN_STYLE: GlyphStyle = { end: 'flat', slant: 0, width: 1, contrast: 0, rough: 0, bleed: 0, beam: 0, pillar: 0, double: 0, serif: 'none', nib: 0, nibAngle: 30, sharp: 0.5, cho: 1, jong: 1 }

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

const isJU = (s: Stem) => s.tag.startsWith('JU')
const meanX = (s: Stem) => s.points.reduce((a, p) => a + p[0], 0) / s.points.length

type Box = { x0: number; x1: number; y0: number; y1: number }
const boxOf = (stems: readonly Stem[]): Box | null => {
  const pts = stems.flatMap((s) => s.points)
  if (!pts.length) return null
  return { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) }
}
const mapPts = (s: Stem, f: (p: Vec) => Vec): Stem => ({ ...s, points: s.points.map((p) => f(p as Vec)) }) as Stem

/**
 * 자소 비율 [임시]: 닿자 몫 · 받침 몫. 묶음마다 같은 꼴 옮김(아핀)이라 한 자소 안 닿음은 그대로.
 * - 닿자 몫 k: 세로홀자(ㅏ)면 닿자가 왼 끝을 잡고 옆으로 k배(높이는 반만큼, 가운데 기준), 홀자는 오른 끝을 잡고 남은 폭으로 줄어듦.
 *   가로홀자(ㅗ)면 닿자가 위 끝을 잡고 아래로 k배, 홀자는 아래 끝을 잡고 남은 높이로. 섞임홀자(ㅘ)는 둘 다.
 * - 받침 몫 m: 받침이 바닥을 잡고 위로 m배, 위(닿자 + 홀자)는 꼭대기를 잡고 남은 높이로.
 */
function balance(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = input as Stem[]
  const isCH = (s: Stem) => s.tag.startsWith('CH'), isJO = (s: Stem) => s.tag.startsWith('JO')
  if (st.jong !== 1) {
    const jo = boxOf(stems.filter(isJO)), up = boxOf(stems.filter((s) => !isJO(s)))
    if (jo && up && jo.y0 > up.y0) {
      const t2 = jo.y1 - (jo.y1 - jo.y0) * st.jong
      const ku = (t2 - up.y0) / (jo.y0 - up.y0)
      stems = stems.map((s) => isJO(s)
        ? mapPts(s, ([x, y]) => [x, jo.y1 - (jo.y1 - y) * st.jong])
        : mapPts(s, ([x, y]) => [x, up.y0 + (y - up.y0) * ku]))
    }
  }
  if (st.cho !== 1) {
    const ch = boxOf(stems.filter(isCH)), ju = boxOf(stems.filter((s) => s.tag.startsWith('JU')))
    if (ch && ju) {
      const k = st.cho
      // 홀자 꼴: 가운데가 닿자 오른쪽이면 세로홀자, 닿자 아래면 가로홀자, ㅘ ㅝ ㅢ처럼 두 토막이면 섞임
      const mixed = stems.some((s) => s.tag === 'JU_H0') && stems.some((s) => s.tag === 'JU_V0')
      const side = mixed || (ju.x0 + ju.x1) / 2 > ch.x1, below = mixed || (ju.y0 + ju.y1) / 2 > ch.y1
      if (!side && !below) return stems
      const cx = (ch.x0 + ch.x1) / 2, cy = (ch.y0 + ch.y1) / 2
      const half = 1 + (k - 1) / 2
      // 한 축 조각 옮김: 닿자 자리 [a0, b]는 닿자와 같이 k배, 홀자 자리 [b, R]은 남은 길이로. 이어져 있어 한 줄기가 경계를 넘어도 끊기지 않음
      const pw = (a0: number, b: number, R: number) => {
        const b2 = Math.min(a0 + (b - a0) * k, R - 0.3 * (R - b))
        const kk = (R - b2) / ((R - b) || 1)
        return (v: number) => v <= a0 ? v : v <= b ? a0 + (v - a0) * (b2 - a0) / ((b - a0) || 1) : v <= R ? R - (R - v) * kk : v
      }
      const gx = side ? pw(ch.x0, ch.x1, ju.x1) : (x: number) => x
      const gy = below ? pw(ch.y0, ch.y1, ju.y1) : (y: number) => y
      const fc: (p: Vec) => Vec = mixed ? ([x, y]) => [gx(x), gy(y)]
        : side ? ([x, y]) => [gx(x), cy + (y - cy) * half]
        : ([x, y]) => [cx + (x - cx) * half, gy(y)]
      const fj: (p: Vec) => Vec = ([x, y]) => [gx(x), gy(y)]
      stems = stems.map((s) => isCH(s) ? mapPts(s, fc) : s.tag.startsWith('JU') ? mapPts(s, fj) : s)
    }
  }
  return stems
}

/** 개성 규칙 셋(보 높이 · 두 기둥 높이 · 쌍닿자 크기)을 뼈대에 건다 */
function personality(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = balance(input, st)
  // 보 높이: 곁줄기 · 걸침을 위아래로(기둥에 닿은 끝은 기둥을 따라 미끄러짐 — editStems)
  if (st.beam) {
    const e: Record<number, { dx: number; dy: number; k: number }> = {}
    for (const s of stems) if (isJU(s) && (s.name === '곁줄기' || s.name === '걸침')) e[s.n] = { dx: 0, dy: st.beam / U, k: 1 }
    stems = applyEdits(stems, e as StemEdits)
  }
  // 두 기둥 높이 대비: 왼 기둥 위 끝을 길이 × 몫만큼 내림(아래 끝은 그대로)
  if (st.pillar) {
    const ps = stems.filter((s) => isJU(s) && !s.closed && s.name === '기둥')
    if (ps.length >= 2) {
      const left = ps.reduce((a, b) => (meanX(b) < meanX(a) ? b : a))
      stems = stems.map((s) => {
        if (s !== left || s.closed) return s
        const P = s.points as Vec[]
        const topFirst = P[0][1] < P[P.length - 1][1]
        const y0 = Math.min(P[0][1], P[P.length - 1][1]), y1 = Math.max(P[0][1], P[P.length - 1][1])
        const cut = (y1 - y0) * st.pillar
        return { ...s, points: P.map(([x, y]): Vec => [x, y + cut * (1 - (y - y0) / ((y1 - y0) || 1))]), rel: topFirst ? { ...s.rel } : { ...s.rel } }
      })
    }
  }
  // 쌍닿자 크기 비: ㄲ 묶음 전체 자리(왼 끝 · 오른 끝 · 바닥)는 그대로, 앞뒤 너비 몫만 바꿈(하니무스 12-15 「홀자가 작아지고 보통 글자와 비율 차이」).
  // 앞이 커지면 앞 너비 ×(1+d), 뒤는 남은 너비로. 높이는 작아지는 쪽만 같은 몫으로 줄이고 커지는 쪽은 원래 높이 그대로(바닥 붙듦)
  if (st.double && stems.some((s) => s.tag === 'CH1')) {
    const box = (tag: string) => {
      const pts = stems.filter((s) => s.tag === tag).flatMap((s) => s.points)
      return { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) }
    }
    const a = box('CH0'), b = box('CH1')
    const wa = a.x1 - a.x0, wb = b.x1 - b.x0, room = wa + wb
    const wa2 = Math.max(0.2 * room, Math.min(0.8 * room, wa * (1 + st.double)))
    const sx = { CH0: wa2 / (wa || 1), CH1: (room - wa2) / (wb || 1) }
    const sy = { CH0: Math.min(1, 1 + st.double), CH1: Math.min(1, 1 - st.double) }
    stems = stems.map((s) => {
      if (s.tag !== 'CH0' && s.tag !== 'CH1') return s
      const ox = s.tag === 'CH0' ? a.x0 : b.x1, oy = s.tag === 'CH0' ? a.y1 : b.y1
      const t = s.tag as 'CH0' | 'CH1'
      const kx = sx[t], ky = sy[t]
      return { ...s, points: s.points.map(([x, y]): Vec => [ox + (x - ox) * kx, oy + (y - oy) * ky]) } as Stem
    })
  }
  return stems
}

/** 부리: 세로 쪽 줄기 위 끝(열린 끝)엔 왼쪽 쐐기, 가로 쪽 줄기 왼 끝엔 아래 쐐기. 다 그린 잉크에 더한다 */
export function serifs(stems: readonly Stem[], kind: SerifKind): MultiPolygon {
  if (kind === 'none') return []
  const out: MultiPolygon = []
  for (const s of stems) {
    if (s.closed || s.points.length < 2) continue
    const P = s.points as Vec[]
    const a = P[0], b = P[P.length - 1]
    const h = horizontalness(P)
    const t = s.thickness, w = 0.9 * t
    const vName = s.name === '세로줄기' || s.name === '기둥' || s.name === '짧은기둥'
    const hName = s.name === '가로줄기' || s.name === '보'
    if (vName && h < 0.3 && (kind === 'v' || kind === 'both')) {
      const headTop = a[1] < b[1]
      if (s.rel[headTop ? 'head' : 'tail'] !== null) continue
      const e = headTop ? a : b
      const x = e[0] - t / 2, y = e[1] - (headTop ? s.cap[0] : s.cap[1])
      out.push([[[x, y], [x - w, y], [x, y + 1.4 * w], [x, y]]])
    } else if (hName && h > 0.7 && (kind === 'h' || kind === 'both')) {
      const headLeft = a[0] < b[0]
      if (s.rel[headLeft ? 'head' : 'tail'] !== null) continue
      const e = headLeft ? a : b
      const x = e[0] - (headLeft ? s.cap[0] : s.cap[1]), y = e[1] + t / 2
      out.push([[[x, y], [x, y + w], [x + 1.4 * w, y], [x, y]]])
    }
  }
  return out
}

/** ① ② ③ · 개성 규칙을 뼈대에 건다(휨 · 규칙 전) */
export function styleBase(input: readonly Stem[], st: GlyphStyle): Stem[] {
  const stems = personality(input, st)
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
export function sharpenEnds(stems: readonly Stem[], sharp = 0.5): Stem[] {
  const frac = 0.15 + 0.35 * sharp, tip = 0.45 - 0.4 * sharp
  return stems.map((s): Stem => {
    if (s.closed || (s.rel.head !== null && s.rel.tail !== null)) return s
    const P = s.points as Vec[]
    const arc = [0]
    for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    const L = arc[arc.length - 1] || 1
    const ease = (x: number) => { const t = Math.max(0, Math.min(1, x / frac)); return tip + (1 - tip) * Math.sin((t * Math.PI) / 2) }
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

/**
 * 납작 붓 촉(하니무스 12-15 「각도는 시작하는 지점부터 달라져야」): 휜 뒤 마지막 중심선의 점마다 가는 방향 θ를 보고
 * 두께 ×(1 − n + n·|sin(θ − φ)|) / 평균(같은 굵기 느낌 유지). 고리는 옆 벽(세로로 감) · 위아래(가로로 감) 두 값만. [임시]
 */
export function nibStems(stems: readonly Stem[], nib: number, angleDeg: number): Stem[] {
  if (!nib) return stems as Stem[]
  const phi = (angleDeg * Math.PI) / 180
  const norm = 1 - nib + nib * (2 / Math.PI)
  const f = (theta: number) => (1 - nib + nib * Math.abs(Math.sin(theta - phi))) / norm
  return stems.map((s): Stem => {
    if (s.closed) {
      if (!s.ring) {
        const Q = s.points as Vec[], n = Q.length
        return { ...s, thickness: s.thickness.map((t, i) => { const a = Q[(i - 1 + n) % n], b = Q[(i + 1) % n]; return t * f(Math.atan2(-(b[1] - a[1]), b[0] - a[0])) }) }
      }
      return { ...s, ring: { ...s.ring, tx: s.ring.tx * f(Math.PI / 2), ty: s.ring.ty * f(0) } }
    }
    const P = s.points as Vec[]
    if (P.length < 2) return s
    const widths = P.map((_, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]
      const theta = Math.atan2(-(b[1] - a[1]), b[0] - a[0])
      return (s.widths?.[i] ?? s.thickness) * f(theta)
    })
    return { ...s, widths }
  })
}
