import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { difference, union } from '../../src/services/polygonBoolean'
import type { Stem } from '../stemEngine/types'
import { applyEdits, type StemEdits } from './editStems'
import { applyWaist } from './waist'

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
  /** 무게 중심(u, 아래 +): 바깥 틀은 두고 허리선(곁줄기 · 보 · 첫닿자 밑)만 [임시] */
  waist: number
  /** 개성 규칙(하니무스 노트 12-15 18:29) — 곁줄기 · 걸침 높이 옮김(u, 아래 +) */
  beam: number
  /** 보 둘(ㅑ ㅕ ㅒ ㅖ) 홀자: 두 보 가운데 높이(u, 아래 +) — 보 하나 홀자와 따로(하니무스 12-15 「ㅒ인 경우도 나눠서」) */
  beam2: number
  /** 보 둘 홀자: 두 보 사이 넓힘(u, + 벌어짐) */
  beamGap: number
  /** 두 기둥 홀자(ㅐ ㅔ …)의 높이 대비 0~0.35: 왼 기둥을 이만큼 짧게 */
  pillar: number
  /** 짧아진 왼 기둥 맞춤 −1 위 · 0 가운데 · 1 아래 */
  pillarAlign: number
  /** 쌍닿자 크기 비: 앞 닿자 몫 −0.3~0.3(+ = 앞이 크고 뒤가 작음) */
  double: number
  /** 자소 크기(하니무스 12-15 「크기만 하는 건 가운데 맞춤, 상하좌우는 다른 필드로」) — 닿자 크기 1 = 그대로, 제 가운데 기준 */
  cho: number
  /** 받침 크기 1 = 그대로, 제 가운데 기준 */
  jong: number
  /** 자소 나눔 패드(하니무스 12-15 「엮인 네모 패드」): 닿자↔홀자 나눔 −1~1(+ = 닿자 몫 큼) · 위↔받침 나눔 −1~1(+ = 받침 몫 큼) */
  splitX: number
  splitY: number
  /** 홀자 크기 1 = 그대로, 제 가운데 기준(자소 나눔 자물쇠를 풀었을 때) */
  ju: number
  /** 닿자 자리 옮김(u): 가로 + 오른쪽 · 세로 + 아래 */
  choX: number
  choY: number
  /** 모서리 굴림 0~1(둥근 펜이면 1로 시작) */
  corner: number
  /** 부리: 세로줄기 머리 · 가로줄기 왼끝 */
  serif: SerifKind
  /** 납작 붓 촉 0~0.8(0 = 둥근 촉, 방향 상관없이 같은 두께) */
  nib: number
  /** 뾰족한 펜의 뾰족함 0~1(끝 가늘어지는 길이 · 끝 두께) */
  sharp: number
  /** 붓 촉 각도(도, 가로에서 시계 반대로 +). 줄기가 이 방향으로 가면 가늘고, 직각으로 가면 굵다 */
  nibAngle: number
}
export const PLAIN_STYLE: GlyphStyle = { end: 'flat', slant: 0, width: 1, contrast: 0, rough: 0, bleed: 0, beam: 0, beam2: 0, beamGap: 0, pillar: 0, double: 0, serif: 'none', nib: 0, nibAngle: 30, sharp: 0.5, cho: 1, jong: 1, splitX: 0, splitY: 0, ju: 1, choX: 0, choY: 0, corner: 0, pillarAlign: 0, waist: 0 }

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
 * 자소 크기 · 자리 [임시]: 닿자(ㄲ은 묶음째) · 받침을 제 가운데 기준으로 키우고 줄임(크기만 — 자리는 그대로),
 * 닿자 자리는 따로 옮김. 묶음마다 같은 옮김이라 한 자소 안 닿음은 그대로, 자소 사이 틈은 뒤의 규칙(keepApart)이 지킴.
 */
/** 경계 b를 b2로 옮기며 [lo, b] · [b, hi]를 늘이고 줄이는 한 축 조각 선형 옮김 */
// 어느 자소인지 말고 자리로만 나눈다(한 줄 위 고른 늘임): 경계 너머로 삐친 줄기(ㅟ 기둥 위 끝 등)도 밖으로 튀지 않게
const slide = (v: number, lo: number, b: number, hi: number, b2: number) =>
  v <= b ? lo + (v - lo) * (b2 - lo) / (b - lo) : b2 + (v - b) * (hi - b2) / (hi - b)
/** 경계 양쪽이 모두 넉넉할 때만 옮긴다(한쪽이 거의 없으면 나눌 것이 없음 — 값이 튀지 않게) */
const roomy = (lo: number, b: number, hi: number) => b - lo > 0.12 && hi - b > 0.12
/** 나눔 몫: 경계가 움직이는 최대 거리 = 글자 폭(높이)의 15% [임시] */
const SPLIT = 0.15
/**
 * 자소 나눔 [임시]: 바깥 테두리는 그대로 두고 닿자↔홀자 경계(가로 모임은 가로, 세로 모임은 세로)와 윗부분↔받침 경계를 옮긴다.
 * 한쪽이 커지면 다른 쪽이 그만큼 작아진다(엮인 값). 짜임은 닿자 · 홀자 가운데 차이로 가름(섞임은 더 긴 쪽 축).
 */
function split(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = input as Stem[]
  const isCH = (s: Stem) => s.tag.startsWith('CH'), isJO = (s: Stem) => s.tag.startsWith('JO')
  const all = boxOf(stems)
  if (!all) return stems
  if (st.splitY) {
    const top = boxOf(stems.filter((s) => !isJO(s))), jo = boxOf(stems.filter(isJO))
    if (top && jo && roomy(all.y0, (top.y1 + jo.y0) / 2, all.y1)) {
      const b = (top.y1 + jo.y0) / 2, b2 = b - st.splitY * SPLIT * (all.y1 - all.y0)
      stems = stems.map((s) => mapPts(s, ([x, y]) => [x, slide(y, all.y0, b, all.y1, b2)]))
    }
  }
  if (st.splitX) {
    const ch = boxOf(stems.filter(isCH)), ju = boxOf(stems.filter(isJU)), top = boxOf(stems.filter((s) => !isJO(s)))
    if (ch && ju && top) {
      const dx = (ju.x0 + ju.x1) / 2 - (ch.x0 + ch.x1) / 2, dy = (ju.y0 + ju.y1) / 2 - (ch.y0 + ch.y1) / 2
      if (dx >= dy) {
        const b = (ch.x1 + Math.max(ch.x1, ju.x0)) / 2, b2 = b + st.splitX * SPLIT * (all.x1 - all.x0)
        if (roomy(top.x0, b, top.x1)) stems = stems.map((s) => isJO(s) ? s : mapPts(s, ([x, y]) => [slide(x, top.x0, b, top.x1, b2), y]))
      } else {
        const b = (ch.y1 + Math.max(ch.y1, ju.y0)) / 2, b2 = b + st.splitX * SPLIT * (top.y1 - top.y0)
        if (roomy(top.y0, b, top.y1)) stems = stems.map((s) => isJO(s) ? s : mapPts(s, ([x, y]) => [x, slide(y, top.y0, b, top.y1, b2)]))
      }
    }
  }
  return stems
}

function balance(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = (st.splitX || st.splitY) ? split(input, st) : input as Stem[]
  const isCH = (s: Stem) => s.tag.startsWith('CH'), isJO = (s: Stem) => s.tag.startsWith('JO')
  const around = (pick: (s: Stem) => boolean, k: number, dx = 0, dy = 0) => {
    const b = boxOf(stems.filter(pick))
    if (!b) return
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2
    stems = stems.map((s) => pick(s) ? mapPts(s, ([x, y]) => [cx + (x - cx) * k + dx, cy + (y - cy) * k + dy]) : s)
  }
  if (st.cho !== 1 || st.choX || st.choY) around(isCH, st.cho, st.choX / U, st.choY / U)
  if (st.jong !== 1) around(isJO, st.jong)
  if (st.ju !== 1) around(isJU, st.ju)
  return stems
}

/** 개성 규칙 셋(보 높이 · 두 기둥 높이 · 쌍닿자 크기)을 뼈대에 건다 */
function personality(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = balance(input, st)
  if (st.waist) stems = applyWaist(stems, st.waist / U)
  // 보 높이: 곁줄기 · 걸침을 위아래로(기둥에 닿은 끝은 기둥을 따라 미끄러짐 — editStems)
  // 보 하나 홀자(ㅏ ㅐ ㅓ …)는 beam, 곁줄기가 둘인 홀자(ㅑ ㅕ ㅒ ㅖ)는 beam2 ± beamGap/2(위 보는 위로, 아래 보는 아래로)
  if (st.beam || st.beam2 || st.beamGap) {
    const e: Record<number, { dx: number; dy: number; k: number }> = {}
    const side = stems.filter((s) => isJU(s) && s.name === '곁줄기')
    if (side.length >= 2) {
      const ys = side.map((s) => ({ s, y: s.points.reduce((a, p) => a + p[1], 0) / s.points.length })).sort((a, b) => a.y - b.y)
      const mid = (ys[0].y + ys[ys.length - 1].y) / 2
      for (const { s, y } of ys) e[s.n] = { dx: 0, dy: (st.beam2 + (y < mid ? -1 : 1) * st.beamGap / 2) / U, k: 1 }
      for (const s of stems) if (isJU(s) && s.name === '걸침') e[s.n] = { dx: 0, dy: st.beam2 / U, k: 1 }
    } else if (st.beam) {
      for (const s of stems) if (isJU(s) && (s.name === '곁줄기' || s.name === '걸침')) e[s.n] = { dx: 0, dy: st.beam / U, k: 1 }
    }
    if (Object.keys(e).length) stems = applyEdits(stems, e as StemEdits)
  }
  // 두 기둥 높이 대비(하니무스 12-15): 왼 기둥을 짧게, 맞춤은 따로
  if (st.pillar) {
    const ps = stems.filter((s) => isJU(s) && !s.closed && s.name === '기둥')
    if (ps.length >= 2) {
      const left = ps.reduce((a, b) => (meanX(b) < meanX(a) ? b : a))
      stems = stems.map((s) => {
        if (s !== left || s.closed) return s
        const P = s.points as Vec[]
        const y0 = Math.min(P[0][1], P[P.length - 1][1]), y1 = Math.max(P[0][1], P[P.length - 1][1])
        // 높이 대비: 길이 × 몫만큼 짧게. 맞춤 a = 1이면 아래 끝 그대로(위에서 줄임), −1이면 위 끝 그대로, 0이면 가운데
        const cut = (y1 - y0) * st.pillar, a = st.pillarAlign
        const top = y0 + cut * (1 + a) / 2, bot = y1 - cut * (1 - a) / 2
        return { ...s, points: P.map(([x, y]): Vec => [x, top + (y - y0) * (bot - top) / ((y1 - y0) || 1)]) }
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

/** 모서리 굴림: 잉크를 r만큼 줄였다 둥글게 늘려 바깥 모서리를 굴림(가는 줄기가 사라지지 않게 r은 가장 가는 줄기 반의 0.9배까지) */
export function roundCorners(ink: MultiPolygon, stems: readonly Stem[], corner: number): MultiPolygon {
  if (corner <= 0 || !ink.length) return ink
  const thin = Math.min(...stems.map((s) => s.closed ? Math.min(...s.thickness, s.ring?.tx ?? 1, s.ring?.ty ?? 1) : Math.min(s.thickness, ...(s.widths ?? []))))
  const r = corner * 0.45 * (Number.isFinite(thin) ? thin : 0.06)
  if (r <= 0) return ink
  const paths = ink.flatMap((poly) => poly.map((ring) => ring.slice(0, -1).map(([x, y]) => ({ x, y }))))
  const shrunk = inflatePathsD(paths, -r, JoinType.Miter, EndType.Polygon, 4, 8, 0.0005)
  const back = inflatePathsD(shrunk, r, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
  return ringsToMp(back.map((path) => path.map((q): Vec => [q.x, q.y])))
}



/**
 * 안쪽 모서리 파기(잉크 트랩, 하니무스 12-15 「세 번째 거」): 굵어져 획이 만나는 안쪽 모서리를 쐐기로 살짝 판다.
 * 두 줄기 이상이 만나 잉크 쪽으로 오목한 모서리(흰 쪽 각 20~140°)를 찾아, 흰 쪽 이등분선 반대로 깊이 d만큼 세모를 뺀다.
 * d = 세기 × 0.45 × 평균 두께 × min(1, 평균 두께 / 120u) — 굵을수록 깊다 [임시].
 */
export function inkTrap(ink: MultiPolygon, stems: readonly Stem[], trap: number): MultiPolygon {
  if (trap <= 0 || !ink.length || !stems.length) return ink
  const ts = stems.map((s) => s.closed ? s.thickness.reduce((a, b) => a + b, 0) / Math.max(1, s.thickness.length) : s.thickness)
  const mean = ts.reduce((a, b) => a + b, 0) / ts.length
  const d = trap * 0.45 * mean * Math.min(1, mean / 0.12)
  if (!(d > 0.002)) return ink
  const probe = Math.max(0.01, d * 0.5)
  // 두 줄기 이상이 만나는 자리만(ㅇ 속공간 끝처럼 줄기 하나의 굽은 곳은 파지 않음)
  const near = (v: Vec, s: Stem) => {
    const half = s.closed ? Math.max(...s.thickness, s.ring?.tx ?? 0, s.ring?.ty ?? 0) / 2 : Math.max(s.thickness, ...(s.widths ?? [])) / 2
    const P = s.points, m = s.closed ? P.length : P.length - 1
    for (let k = 0; k < m; k++) {
      const a = P[k], b = P[(k + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1
      const t = Math.max(0, Math.min(1, ((v[0] - a[0]) * dx + (v[1] - a[1]) * dy) / L2))
      if (Math.hypot(v[0] - a[0] - t * dx, v[1] - a[1] - t * dy) <= half + 0.012) return true
    }
    return false
  }
  const isJoin = (v: Vec) => { let c = 0; for (const s of stems) if (near(v, s) && ++c >= 2) return true; return false }
  const notches: Vec[][] = []
  for (const poly of ink) poly.forEach((raw, ri) => {
    const ring = (raw.length > 1 && raw[0][0] === raw[raw.length - 1][0] && raw[0][1] === raw[raw.length - 1][1] ? raw.slice(0, -1) : raw) as Vec[]
    const n = ring.length
    if (n < 4) return
    let area = 0
    for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1] }
    const sgn = Math.sign(area) * (ri === 0 ? 1 : -1)
    // 둘레를 따라 dist만큼 간 점
    const walk = (i: number, dir: 1 | -1, dist: number): Vec => {
      let p = ring[i], left = dist
      for (let k = 1; k < n; k++) {
        const q = ring[(i + dir * k + n * 4) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1])
        if (L >= left) return [p[0] + ((q[0] - p[0]) * left) / L, p[1] + ((q[1] - p[1]) * left) / L]
        left -= L; p = q
      }
      return p
    }
    const cand: { i: number; th: number }[] = []
    for (let i = 0; i < n; i++) {
      const v = ring[i], a = walk(i, -1, probe), b = walk(i, 1, probe)
      const cross = (v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0])
      if (Math.sign(cross) === sgn || cross === 0) continue // 잉크 쪽으로 볼록 = 바깥 모서리
      const e1 = [a[0] - v[0], a[1] - v[1]], e2 = [b[0] - v[0], b[1] - v[1]]
      const th = Math.acos(Math.max(-1, Math.min(1, (e1[0] * e2[0] + e1[1] * e2[1]) / (Math.hypot(...e1) * Math.hypot(...e2) || 1))))
      if (th > (20 * Math.PI) / 180 && th < (140 * Math.PI) / 180 && isJoin(v)) cand.push({ i, th })
    }
    // 같은 모서리에서 하나만(가장 뾰족한 점)
    cand.sort((x, y) => x.th - y.th)
    const taken: Vec[] = []
    for (const { i } of cand) {
      const v = ring[i]
      if (taken.some((t) => Math.hypot(t[0] - v[0], t[1] - v[1]) < probe * 1.5)) continue
      taken.push(v)
      const w = d * 0.55
      const p1 = walk(i, -1, w), p2 = walk(i, 1, w)
      const bx = (p1[0] - v[0]) / w + (p2[0] - v[0]) / w, by = (p1[1] - v[1]) / w + (p2[1] - v[1]) / w
      const bl = Math.hypot(bx, by) || 1
      const ux = bx / bl, uy = by / bl // 흰 쪽
      notches.push([[v[0] + ux * 0.002, v[1] + uy * 0.002], p1, [v[0] - ux * d, v[1] - uy * d], p2])
    }
  })
  if (!notches.length) return ink
  const polys = notches.map((r): MultiPolygon => [[[...r, r[0]]]])
  const cut = union(polys[0], ...polys.slice(1))
  return difference(ink, cut)
}
