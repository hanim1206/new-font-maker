import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { difference, intersection, union } from '../../src/services/polygonBoolean'
import { drawStems } from '../stemEngine/draw'
import type { Stem } from '../stemEngine/types'
import { applyEdits, type StemEdits } from './editStems'
import { applyWaist } from './waist'

/**
 * 줄기 시험판 「꼴 바꾸기」 넷(하니무스 12-15 「추천한 것 넣어 줘」).
 * ① 획 끝 · ② 기울기 · 너비 · ③ 획 대비는 줄기에, ④ 질감(거칠기 · 번짐)은 다 그린 잉크에 건다.
 * 모두 [임시] 값 — 시험판에서 눈으로 보려고 넣은 것, 사전 · 엔진 규칙 아님.
 */
export type EndShape = 'flat' | 'round' | 'sharp'
/** 부리(하니무스 12-15 새 구조): 획 머리 · 획 끝마다 끔 · 얹기(끝에 펜 모양 판을 얹어 매끈하게 이음) · 틀기(촉이 꺾이며 눌려 한쪽으로 휨) */
export type SerifMode = 'none' | 'add' | 'twist'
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
  /** 망점(하프톤) 켬 1 · 끔 0 — 획 안을 점으로 채움 */
  ht: number
  /** 망점 점 크기(간격의 몫 0.2~1, 1이면 이웃 점과 맞닿음) */
  htSize: number
  /** 망점 간격(u) */
  htStep: number
  /** 망점 줄 각도(°) */
  htAngle: number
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
  /** 부리: 획 머리(첫 점) · 획 끝(끝 점), 열린 끝에만 */
  serifHead: SerifMode
  serifTail: SerifMode
  /** 부리 세기 0~1 · 길이 0~1 [임시] */
  serifSize: number
  serifLen: number
  /** 홀자 · 받침 자리 옮김(u): 가로 + 오른쪽 · 세로 + 아래 */
  juX: number
  juY: number
  /** 가로 홀자(보) 자리 — juX · juY는 세로 홀자(기둥) 자리. 섞임 홀자는 두 쪽을 따로 옮김 */
  juHX: number
  juHY: number
  jongX: number
  jongY: number
  /** 촉이 획 방향을 따라 도는 몫 0~1(0 = 늘 같은 각, 1 = 획 방향만큼 돎) */
  nibFollow: number
  /** 압력: 획 처음 → 끝(0~1)을 고르게 나눈 두께 몫(1 = 그대로). 점토처럼 당겨 만든다.
   * 가로 쪽 줄기 press · 세로 쪽 줄기 pressV(사이 기울기는 섞음) · 동그라미 pressO(꼭대기에서 왼쪽으로 돌아 한 바퀴, 하니무스 12-15 「가로 세로 다르게, ㅇ ㅎ는?」) */
  press: number[]
  pressV: number[]
  pressO: number[]
  /** 납작 붓 촉 0~0.8(0 = 둥근 촉, 방향 상관없이 같은 두께) */
  nib: number
  /** 뾰족한 펜의 뾰족함 0~1(끝 가늘어지는 길이 · 끝 두께) */
  sharp: number
  /** 붓 촉 각도(도, 가로에서 시계 반대로 +). 줄기가 이 방향으로 가면 가늘고, 직각으로 가면 굵다 */
  nibAngle: number
}
/** 압력 표본 수(처음 · 끝 포함) */
export const PRESS_N = 21
export const FLAT_PRESS: number[] = Array.from({ length: PRESS_N }, () => 1)
export const PLAIN_STYLE: GlyphStyle = { end: 'flat', slant: 0, width: 1, contrast: 0, rough: 0, bleed: 0, ht: 0, htSize: 0.8, htStep: 40, htAngle: 45, beam: 0, beam2: 0, beamGap: 0, pillar: 0, double: 0, serifHead: 'none', serifTail: 'none', serifSize: 0.5, serifLen: 0.5, juX: 0, juY: 0, juHX: 0, juHY: 0, jongX: 0, jongY: 0, nibFollow: 0, press: FLAT_PRESS, pressV: FLAT_PRESS, pressO: FLAT_PRESS, nib: 0, nibAngle: 30, sharp: 0.5, cho: 1, jong: 1, splitX: 0, splitY: 0, ju: 1, choX: 0, choY: 0, corner: 0, pillarAlign: 0, waist: 0 }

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
/** 두 기둥 홀자(ㅐ ㅔ ㅒ ㅖ …)를 좁힐 수 있는 한도(하니무스 12-15 「홀자를 좁히면 ㅐ 두 기둥이 너무 얇아짐」):
 * 기둥 사이가 얇은 틈 PILLAR_GAP + 기둥 두께 PILLAR_KEEP배 아래로는 안 좁힘. 1 = 못 좁힘 */
export const PILLAR_GAP = 0.004, PILLAR_KEEP = 0.75
function pillarFloor(stems: readonly Stem[]): number {
  const ps = stems.filter((s) => isJU(s) && !s.closed && s.name === '기둥').map((s) => ({ x: meanX(s), t: s.thickness as number })).sort((a, b) => a.x - b.x)
  let f = 0
  for (let i = 1; i < ps.length; i++) {
    const d = ps[i].x - ps[i - 1].x, t = (ps[i].t + ps[i - 1].t) / 2
    if (d > 0) f = Math.max(f, (PILLAR_KEEP * t + PILLAR_GAP) / d)
  }
  return Math.min(1, f)
}
/** 한 자소 안 나란한 줄기(축 0 = 세로줄기끼리 좌우, 1 = 가로줄기끼리 위아래)가 이 몫 아래로 줄면 속공간(두께 40%)이 없어짐 */
function parFloor(stems: readonly Stem[], axis: 0 | 1): number {
  const ps = stems.filter((s) => !s.closed).map((s) => {
    const P = s.points, a = P[0], b = P[P.length - 1], h = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])
    return { h, at: P.reduce((m, p) => m + p[axis], 0) / P.length, t: s.thickness as number }
  }).filter((p) => p.h === (axis === 1)).sort((a, b) => a.at - b.at)
  let f = 0
  for (let i = 1; i < ps.length; i++) {
    const d = ps[i].at - ps[i - 1].at, t = (ps[i].t + ps[i - 1].t) / 2
    if (d > t) f = Math.max(f, 1.4 * t / d)
  }
  return Math.min(1, f)
}
/** 경계 양쪽이 모두 넉넉할 때만 옮긴다(한쪽이 거의 없으면 나눌 것이 없음 — 값이 튀지 않게) */
const roomy = (lo: number, b: number, hi: number) => b - lo > 0.12 && hi - b > 0.12
/** 나눔 몫: 경계가 움직이는 최대 거리 = 글자 폭(높이)의 15% [임시] */
const SPLIT = 0.15
/**
 * 자소 나눔 [임시]: 바깥 테두리는 그대로 두고 닿자↔홀자 경계(가로 모임은 가로, 세로 모임은 세로)와 윗부분↔받침 경계를 옮긴다.
 * 한쪽이 커지면 다른 쪽이 그만큼 작아진다(엮인 값). 짜임은 닿자 · 홀자 가운데 차이로 가름(섞임은 더 긴 쪽 축).
 */
/**
 * 위아래로 쌓인 두 자소 나눔(하니무스 12-15 「한: 받침을 납작하게 하면 ㄴ이 일자」 · 「자소 사이 간격이 먼저 조절되고, 자소 안 최소 틈은 최후의 보루」):
 * 커지는 쪽은 그대로 늘리고, 줄어드는 쪽은 먼저 두 자소 사이 틈을 내준다(위아래로 겹친 줄기 짝마다 최소 틈까지).
 * 그래도 모자랄 때만 줄어드는 쪽을 제 바깥 끝 기준으로 납작하게(원래 키의 55% · 줄기 키 ≥ 가장 굵은 두께까지). lo · hi = 판 위아래, b → b2 = 나눔 줄
 */
function stackSplit(stems: Stem[], isUp: (s: Stem) => boolean, isDown: (s: Stem) => boolean, lo: number, b: number, hi: number, b2: number): Stem[] {
  if (b2 === b) return stems
  const tMin = Math.min(...stems.map((s) => (typeof s.thickness === 'number' ? s.thickness : Math.min(...s.thickness))))
  const gMin = Math.max(0.004, 0.25 * tMin)
  // 줄기 잉크 상자: 점마다 줄기에 직각으로 반 두께만큼(끝 쪽으로는 안 늘림 — ㄴ 세로줄기 머리가 위로 두께만큼 올라간 셈이 되지 않게)
  const bx = (s: Stem) => {
    const h = halfT(s), P = s.points, n = P.length, xs: number[] = [], ys: number[] = []
    for (let i = 0; i < n; i++) {
      const a = P[Math.max(0, i - 1)], c = P[Math.min(n - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy) || 1
      const ox = (-dy / L) * h, oy = (dx / L) * h
      xs.push(P[i][0] + ox, P[i][0] - ox); ys.push(P[i][1] + oy, P[i][1] - oy)
    }
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }
  const ups = stems.filter(isUp), downs = stems.filter(isDown)
  // 위아래로 겹친(가로로 같은 자리인) 짝과 원래 틈. 원래 겹쳐 있던 짝은 안 봄(흰 선 · 최소 틈이 맡음)
  const pairs: { u: number; d: number; need: number }[] = []
  ups.forEach((u, i) => downs.forEach((d, k) => {
    const a = bx(u), c = bx(d), c0 = c.y0 - a.y1
    if (Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0) > 0 && c0 >= 0) pairs.push({ u: i, d: k, need: Math.min(gMin, c0) })
  }))
  const grow = b2 > b
  // t = 나눔 줄을 끈 만큼 중 얼마나 쓰나(1 = 다)
  // 커지는 쪽은 나눔 줄 양쪽을 따로 늘이고 줄임(나눔 줄 너머로 뻗은 줄기 — 퀴 ㅟ 기둥 — 가 칸 밖으로 나가지 않게)
  const stretch = (s: Stem, t: number) => { const c = b + (b2 - b) * t; return mapPts(s, ([x, y]) => [x, slide(y, lo, b, hi, c)]) }
  const squash = (s: Stem, k: number) => grow ? mapPts(s, ([x, y]) => [x, hi - (hi - y) * k]) : mapPts(s, ([x, y]) => [x, lo + (y - lo) * k])
  const bigs = grow ? ups : downs, smalls = grow ? downs : ups
  const fits = (k: number, t: number) => {
    const big = bigs.map((s) => stretch(s, t)), small = smalls.map((s) => squash(s, k))
    const U2 = grow ? big : small, D2 = grow ? small : big
    return pairs.every((p) => bx(D2[p.d]).y0 - bx(U2[p.u]).y1 >= p.need - 1e-6)
  }
  let k = 1, t = 1
  if (!pairs.length) k = grow ? (hi - b2) / ((hi - b) || 1) : (b2 - lo) / ((b - lo) || 1) // 겹친 짝이 없으면(옆으로 놓인 꼴) 옛 꼴대로
  else if (!fits(1, 1)) {
    // 바닥: 원래 키의 55%, 그리고 줄기 키(점 사이)가 가장 굵은 줄기 두께보다는 크게(ㄴ 세로줄기가 가로줄기 위로 보이게)
    const ys = smalls.flatMap((s) => s.points.map((p) => p[1])), H = Math.max(...ys) - Math.min(...ys)
    const floor = Math.min(1, Math.max(0.55, H > 0 ? Math.max(...smalls.map((s) => 2 * halfT(s))) / H : 1))
    if (fits(floor, 1)) {
      let a = floor, z = 1
      for (let i = 0; i < 14; i++) { const m = (a + z) / 2; if (fits(m, 1)) a = m; else z = m }
      k = a
    } else {
      // 바닥까지 눌러도 모자라면 커지는 쪽을 거기서 멈춤(자소끼리 겹치지 않게)
      k = floor
      let a = 0, z = 1
      for (let i = 0; i < 14; i++) { const m = (a + z) / 2; if (fits(k, m)) a = m; else z = m }
      t = a
    }
  }
  const big2 = new Map(bigs.map((s) => [s, stretch(s, t)]))
  return stems.map((s) => big2.get(s) ?? (smalls.includes(s) ? squash(s, k) : s))
}

function split(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = input as Stem[]
  const isCH = (s: Stem) => s.tag.startsWith('CH'), isJO = (s: Stem) => s.tag.startsWith('JO')
  const all = boxOf(stems)
  if (!all) return stems
  if (st.splitY) {
    const top = boxOf(stems.filter((s) => !isJO(s))), jo = boxOf(stems.filter(isJO))
    if (top && jo && roomy(all.y0, (top.y1 + jo.y0) / 2, all.y1)) {
      const b = (top.y1 + jo.y0) / 2, b2 = b - st.splitY * SPLIT * (all.y1 - all.y0)
      stems = stackSplit(stems, (s) => !isJO(s), isJO, all.y0, b, all.y1, b2)
    }
  }
  if (st.splitX) {
    const ch = boxOf(stems.filter(isCH)), ju = boxOf(stems.filter(isJU)), top = boxOf(stems.filter((s) => !isJO(s)))
    if (ch && ju && top) {
      const dx = (ju.x0 + ju.x1) / 2 - (ch.x0 + ch.x1) / 2, dy = (ju.y0 + ju.y1) / 2 - (ch.y0 + ch.y1) / 2
      if (dx >= dy) {
        const b = (ch.x1 + Math.max(ch.x1, ju.x0)) / 2, fmin = pillarFloor(stems)
        const b2 = Math.min(b + st.splitX * SPLIT * (all.x1 - all.x0), Math.max(b, top.x1 - fmin * (top.x1 - b)))
        if (roomy(top.x0, b, top.x1)) stems = stems.map((s) => isJO(s) ? s : mapPts(s, ([x, y]) => [slide(x, top.x0, b, top.x1, b2), y]))
      } else {
        const b = (ch.y1 + Math.max(ch.y1, ju.y0)) / 2, b2 = b + st.splitX * SPLIT * (top.y1 - top.y0)
        // 섞임 홀자(퀴 과)는 가로 쪽만 닿자 아래 「받침처럼」 위아래로 나눔, 세로 쪽(기둥)은 그대로(하니무스 12-15)
        const mixed = stems.some((s) => s.tag.startsWith('JU_H')) && stems.some((s) => s.tag.startsWith('JU_V'))
        const low = mixed ? (s: Stem) => s.tag.startsWith('JU_H') : isJU
        if (roomy(top.y0, b, top.y1)) stems = stackSplit(stems, isCH, low, top.y0, b, top.y1, b2)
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
  // 자리 패드는 화면 방향 그대로(하니무스 12-15: 축을 맞바꾸니 「조」에서 끈 쪽과 반대로 감)
  // 크기는 자리 · 길이만 줄이고 두께는 그대로(하니무스 12-15 「닿자 크기만 줄지 획이 얇아지지 않게」): 속공간이 메워질 만큼은 안 줄임
  const sizeFloor = (pick: (s: Stem) => boolean) => { const g = stems.filter(pick); return Math.max(parFloor(g, 0), parFloor(g, 1)) }
  if (st.cho !== 1 || st.choX || st.choY) around(isCH, st.cho < 1 ? Math.max(st.cho, sizeFloor(isCH)) : st.cho, st.choX / U, st.choY / U)
  if (st.jong !== 1 || st.jongX || st.jongY) around(isJO, st.jong < 1 ? Math.max(st.jong, sizeFloor(isJO)) : st.jong, st.jongX / U, st.jongY / U)
  if (st.ju < 1) around(isJU, Math.max(st.ju, pillarFloor(stems)))
  else if (st.ju > 1) {
    // 홀자를 키울 때 글자 칸 위아래는 안 넘게(하니무스 12-15 「퀴: 홀자를 옆으로 키우니 높이가 올라가 칸을 뚫음」):
    // 가로는 그대로 키우고, 세로는 칸 키 안에서만 · 넘치면 칸 안으로 밀어 넣음. 세로 홀자 · 섞임은 키가 이미 칸만 해서 옆으로만 커짐
    const all = boxOf(stems), b = boxOf(stems.filter(isJU))
    if (all && b) {
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, ky = Math.max(1, Math.min(st.ju, (all.y1 - all.y0) / ((b.y1 - b.y0) || 1)))
      const y0 = cy + (b.y0 - cy) * ky, y1 = cy + (b.y1 - cy) * ky, dy = y0 < all.y0 ? all.y0 - y0 : y1 > all.y1 ? all.y1 - y1 : 0
      stems = stems.map((s) => isJU(s) ? mapPts(s, ([x, y]) => [cx + (x - cx) * st.ju, cy + (y - cy) * ky + dy]) : s)
    }
  }
  // 홀자 자리는 세로 쪽 · 가로 쪽 따로(하니무스 12-15): 섞임은 JU_V · JU_H 꼬리표로, 홑 홀자는 가장 긴 줄기 방향으로 가름
  if (st.juX || st.juY || st.juHX || st.juHY) {
    const ju = stems.filter(isJU)
    const tagged = ju.some((s) => s.tag.startsWith('JU_H') || s.tag.startsWith('JU_V'))
    let wide = false
    if (!tagged) {
      let hx = 0, vy = 0
      for (const s of ju) {
        if (s.closed) continue
        const P = s.points, a = P[0], b = P[P.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])) hx = Math.max(hx, L); else vy = Math.max(vy, L)
      }
      wide = hx > vy
    }
    const isH = (s: Stem) => tagged ? s.tag.startsWith('JU_H') : wide
    stems = stems.map((s) => {
      if (!isJU(s)) return s
      const dx = (isH(s) ? st.juHX : st.juX) / U, dy = (isH(s) ? st.juHY : st.juY) / U
      return dx || dy ? mapPts(s, ([x, y]) => [x + dx, y + dy]) : s
    })
  }
  // 닿자가 가로 홀자(보)를 침범하지 않게(하니무스 12-15 「퀴 ㅋ을 내리면 ㅜ 보를 뚫음 — 멈추지 말고 삐져나온 만큼 삭제」):
  // 닿자는 끈 만큼 움직이고, 원래 닿자 아래 끝 ↔ 보 위 끝 사이보다 아래로 나간 닿자 획만 잘라 냄
  stems = guardBo(input, stems)
  return stems
}

const halfT = (s: Stem) => (typeof s.thickness === 'number' ? s.thickness : Math.max(...s.thickness)) / 2
const lowOfS = (ss: readonly Stem[]) => Math.max(...ss.flatMap((s) => s.points.map((p) => p[1] + halfT(s))))
const topOfS = (ss: readonly Stem[]) => Math.min(...ss.flatMap((s) => s.points.map((p) => p[1] - halfT(s))))
/** 가로 쪽 홀자 줄기(보 · ㅡ): 섞임은 JU_H 꼬리표, 홑 홀자는 가장 긴 줄기가 가로일 때. 그중 누운 줄기만 */
function boStems(stems: readonly Stem[]): Stem[] {
  const ju = stems.filter(isJU)
  const tagged = ju.some((s) => s.tag.startsWith('JU_H') || s.tag.startsWith('JU_V'))
  let wide = false
  if (!tagged) {
    let hx = 0, vy = 0
    for (const s of ju) {
      if (s.closed) continue
      const P = s.points, a = P[0], b = P[P.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])) hx = Math.max(hx, L); else vy = Math.max(vy, L)
    }
    wide = hx > vy
  }
  return ju.filter((s) => (tagged ? s.tag.startsWith('JU_H') : wide) && !s.closed && (() => { const P = s.points, a = P[0], b = P[P.length - 1]; return Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) })())
}
function guardBo(input: readonly Stem[], stems: Stem[]): Stem[] {
  const isCH = (s: Stem) => s.tag.startsWith('CH')
  const cho0 = input.filter(isCH), bo0 = boStems(input)
  if (!cho0.length || !bo0.length) return stems
  const low0 = lowOfS(cho0), boTop0 = topOfS(bo0)
  if (boTop0 < (topOfS(cho0) + low0) / 2) return stems // 보가 닿자 밑에 없음(세로 홀자 쪽 등)
  const bo = boStems(stems)
  if (!bo.length) return stems
  const want = topOfS(bo) - (boTop0 - low0)
  // 통째로 넘는 가로줄기(ㄷ 바닥)는 빼지 않고 위로 올려 남김(하니무스 12-15 「두: ㄷ 맨 아래 획이 사라짐」 — 획은 어떤 경우에도 안 사라지게).
  // 위 가로줄기와는 두께 1.4배 사이를 지킴(속공간이 안 메워지게), 거기서도 모자라면 그 자리(겹친 곳은 흰 선이 맡음)
  const flat = (s: Stem) => { const P = s.points, a = P[0], b = P[P.length - 1]; return Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) }
  const lift = new Map<number, number>()
  for (const s of stems) {
    if (!isCH(s) || s.closed || !flat(s)) continue
    const Y = want - halfT(s), ys = s.points.map((p) => p[1])
    if (Math.min(...ys) <= Y) continue
    const above = stems.filter((o) => isCH(o) && o !== s && !o.closed && flat(o) && Math.max(...o.points.map((p) => p[1])) < Math.min(...ys))
    const floor = above.length ? Math.max(...above.map((o) => Math.max(...o.points.map((p) => p[1])))) + 1.4 * (halfT(s) + Math.max(...above.map(halfT))) : -1
    lift.set(s.n, Math.max(Y, floor) - Math.max(...ys))
  }
  const liftY = lift.size ? Math.max(...stems.filter((s) => lift.has(s.n)).map((s) => Math.max(...s.points.map((p) => p[1])) + lift.get(s.n)!)) : -Infinity
  const gone = new Set<number>()
  const out = stems.map((s) => {
    if (!isCH(s) || s.closed) return s
    if (lift.has(s.n)) { const d = lift.get(s.n)!; return { ...s, points: s.points.map(([x, y]): Vec => [x, y + d]) } as Stem }
    const P = s.points as Vec[], Y = Math.max(want - halfT(s), liftY)
    if (P.every((p) => p[1] <= Y)) return s
    // 통째로 넘는 다른 줄기도 빼지 않고 그 꼴 그대로 위로 올림
    if (P.every((p) => p[1] > Y)) { const d = Y - Math.max(...P.map((p) => p[1])); return { ...s, points: P.map(([x, y]): Vec => [x, y + d]) } as Stem }
    // 넘친 끝에서부터 잘라 Y 위치에서 끝냄(두 끝 다 넘치면 앞 끝 쪽 토막만 남김)
    let pts = P
    const cutFrom = (Q: Vec[]): Vec[] => {
      const i = Q.findIndex((p) => p[1] > Y)
      if (i <= 0) return Q
      const a = Q[i - 1], b = Q[i], t = (Y - a[1]) / (b[1] - a[1])
      return [...Q.slice(0, i), [a[0] + (b[0] - a[0]) * t, Y]]
    }
    if (pts[pts.length - 1][1] > Y || pts.some((p) => p[1] > Y)) pts = cutFrom(pts[0][1] <= Y ? pts : [...pts].reverse())
    if (pts !== P && P[0][1] > Y) pts = [...pts].reverse()
    return pts.length >= 2 ? { ...s, points: pts } as Stem : (gone.add(s.n), s)
  })
  if (!gone.size) return out
  return out.filter((s) => !gone.has(s.n)).map((s) => s.closed || !s.rel ? s : { ...s, rel: { head: s.rel.head != null && gone.has(s.rel.head) ? null : s.rel.head, tail: s.rel.tail != null && gone.has(s.rel.tail) ? null : s.rel.tail } } as Stem)
}

/** 개성 규칙 셋(보 높이 · 두 기둥 높이 · 쌍닿자 크기)을 뼈대에 건다 */
function personality(input: readonly Stem[], st: GlyphStyle): Stem[] {
  let stems = balance(input, st)
  if (st.waist) stems = applyWaist(stems, st.waist / U)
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
  // 보 높이: 곁줄기 · 걸침을 위아래로(기둥에 닿은 끝은 기둥을 따라 미끄러짐 — editStems)
  // 보 하나 홀자(ㅏ ㅐ ㅓ …)는 beam, 곁줄기가 둘인 홀자(ㅑ ㅕ ㅒ ㅖ)는 beam2 ± beamGap/2(위 보는 위로, 아래 보는 아래로)
  // 기둥을 짧게 했으면 보도 짧아진 기둥 안으로(하니무스 12-15 「계」: ㅖ 아래 곁줄기가 짧아진 기둥 밑에 매달렸음)
  if (st.beam || st.beam2 || st.beamGap || st.pillar) {
    const e: Record<number, { dx: number; dy: number; k: number }> = {}
    // 보 둘 = 곁줄기 둘(ㅑ ㅕ ㅖ) 또는 걸침 둘(ㅒ, 두 기둥 사이)
    const side0 = stems.filter((s) => isJU(s) && s.name === '곁줄기'), bars = stems.filter((s) => isJU(s) && s.name === '걸침')
    const side = side0.length >= 2 ? side0 : bars.length >= 2 ? bars : side0
    if (side.length >= 2) {
      const ys = side.map((s) => ({ s, y: s.points.reduce((a, p) => a + p[1], 0) / s.points.length })).sort((a, b) => a.y - b.y)
      const mid = (ys[0].y + ys[ys.length - 1].y) / 2
      for (const { s, y } of ys) e[s.n] = { dx: 0, dy: (st.beam2 + (y < mid ? -1 : 1) * st.beamGap / 2) / U, k: 1 }
      if (side === side0) for (const s of stems) if (isJU(s) && s.name === '걸침') e[s.n] = { dx: 0, dy: st.beam2 / U, k: 1 }
      // 두 보는 순서만 안 바뀌면 붙을 수 있음(하니무스 12-15 「아래 보가 위로 안 올라감」): 사이(가장자리)는 보 두께 반까지,
      // 더 좁으면 두 보를 같은 몫으로 벌림. 더 가까운 틈은 「틈」 단계(thinParallel)가 보를 가늘게 해서 지킴
      let need = 0
      for (const a of ys) for (const b of ys) {
        if (!(a.y < mid && b.y >= mid)) continue
        const h = halfT(a.s) + halfT(b.s), dist = (b.y + e[b.s.n].dy) - (a.y + e[a.s.n].dy)
        need = Math.max(need, h * 1.5 - dist)
      }
      if (need > 0) for (const { s, y } of ys) e[s.n].dy += (y < mid ? -1 : 1) * need / 2
    } else {
      for (const s of stems) if (isJU(s) && (s.name === '곁줄기' || s.name === '걸침')) e[s.n] = { dx: 0, dy: st.beam / U, k: 1 }
    }
    // 보가 기둥 끝을 넘지 않게(하니무스 12-15 「보 하나일 때 위아래 움직일 수 있는 폭이 좁다」 → 패드 한도는 넓히고 글자마다 여기서 막음):
    // 보 가운데는 기둥 위 끝 · 아래 끝에서 보 두께만큼 안쪽까지. 기둥이 둘이면 두 기둥이 겹치는 높이 안
    const pil = stems.filter((s) => isJU(s) && !s.closed && s.name === '기둥')
    if (pil.length) {
      let p0 = Math.max(...pil.map((s) => Math.min(...s.points.map((q) => q[1])))), p1 = Math.min(...pil.map((s) => Math.max(...s.points.map((q) => q[1]))))
      // 닿자 키 안에서만(하니무스 12-15 「보 높이 최대 · 최소가 함께 있는 닿자 높이를 넘지 않게」): 보 가장자리가 닿자 잉크 위 끝 ~ 아래 끝 안
      const cho = stems.filter((s) => s.tag.startsWith('CH'))
      if (cho.length) {
        const h = Math.max(...Object.keys(e).map((k) => stems.find((s) => s.n === Number(k))).filter((s): s is Stem => !!s).map(halfT))
        p0 = Math.max(p0, topOfS(cho) - h); p1 = Math.min(p1, lowOfS(cho) + h)
      }
      // 보들을 같이 옮김(보 둘이면 사이 · 순서 그대로): 위로 넘친 만큼 내리고, 아래로 넘친 만큼 올림
      let up = 0, dn = 0
      for (const s of stems) {
        const v = e[s.n]
        if (!v || s.closed) continue
        const y = s.points.reduce((a, q) => a + q[1], 0) / s.points.length + v.dy, m = 2 * halfT(s)
        up = Math.max(up, p0 + m - y); dn = Math.max(dn, y - (p1 - m))
      }
      const shift = up > 0 && dn > 0 ? 0 : up > 0 ? up : -dn
      if (shift) for (const k in e) e[k].dy += shift
    }
    if (Object.keys(e).length) stems = applyEdits(stems, e as StemEdits)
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
    // 작아지는 쪽이 속공간을 잃지 않게(하니무스 12-15 「쌍닿자 크기 바꿀 때 획이 사라지지 않게」): 나란한 줄기 사이가
    // 두께의 40% 아래로는 안 줄임(ㅃ 작은 ㅂ 속이 메워지던 흠)
    const fx = { CH0: parFloor(stems.filter((x) => x.tag === 'CH0'), 0), CH1: parFloor(stems.filter((x) => x.tag === 'CH1'), 0) }
    const fy = { CH0: parFloor(stems.filter((x) => x.tag === 'CH0'), 1), CH1: parFloor(stems.filter((x) => x.tag === 'CH1'), 1) }
    let wa2 = Math.max(0.2 * room, Math.min(0.8 * room, wa * (1 + st.double)))
    wa2 = Math.min(Math.max(wa2, fx.CH0 * wa), room - fx.CH1 * wb)
    const d = Math.max(-0.5, Math.min(0.5, st.double))
    const sx = { CH0: wa2 / (wa || 1), CH1: (room - wa2) / (wb || 1) }
    const sy = { CH0: Math.min(1, Math.max(fy.CH0, 1 + d)), CH1: Math.min(1, Math.max(fy.CH1, 1 - d)) }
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

/**
 * 부리(새 구조) [임시]: 가로 · 세로 쪽 줄기(기울어진 삐침 · 내림은 뺌)의 열린 끝마다.
 * 얹기 = 끝에 획보다 조금 넓은 판을 얹고 몸통과 쐐기로 매끈하게 이음. 틀기 = 촉이 꺾이며 눌린 듯 한쪽(가로는 위, 세로는 왼쪽)으로 휘어 솟음.
 * 세기 = 판 너비 · 솟는 높이, 길이 = 판 두께 · 이음 길이.
 */
export function serifs(stems: readonly Stem[], head: SerifMode, tail: SerifMode, size = 0.5, len = 0.5): MultiPolygon {
  if (head === 'none' && tail === 'none') return []
  const out: MultiPolygon = []
  const ring = (pts: Vec[]) => out.push([[...pts, pts[0]]])
  for (const s of stems) {
    if (s.closed || s.points.length < 2) continue
    const P = s.points as Vec[]
    const h = horizontalness(P)
    if (h > 0.3 && h < 0.7) continue
    for (const end of ['head', 'tail'] as const) {
      const mode = end === 'head' ? head : tail
      if (mode === 'none' || s.rel[end] !== null) continue
      const i = end === 'head' ? 0 : P.length - 1
      const w = s.widths?.[i] ?? s.thickness
      // 끝 방향: 끝에서 두께만큼 뒤 점을 본다(끝 한 마디가 짧아 방향이 튀지 않게)
      let j = i
      const step = end === 'head' ? 1 : -1
      while (j + step >= 0 && j + step < P.length && Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]) < w) j += step
      const dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1], l = Math.hypot(dx, dy)
      if (!l) continue
      const d: Vec = [dx / l, dy / l]
      // 휘는 쪽: 가로 줄기는 위(−y), 세로 줄기는 왼쪽(−x)
      let n: Vec = [-d[1], d[0]]
      if (h >= 0.7 ? n[1] > 0 : n[0] > 0) n = [-n[0], -n[1]]
      const cap = end === 'head' ? s.cap[0] : s.cap[1]
      const e: Vec = [P[i][0] + d[0] * cap, P[i][1] + d[1] * cap]
      const at = (along: number, across: number): Vec => [e[0] + d[0] * along + n[0] * across, e[1] + d[1] * along + n[1] * across]
      if (mode === 'add') {
        // 판 + 받침 쐐기가 짧은 줄기(짧은기둥 등)보다 길면 줄기 건너편으로 삐져나와 옆 자소에 흰 선을 끌어옴(하니무스 12-16 「록 받침 ㄱ 뭉개짐」)
        // → 줄기 길이의 60% 안으로 줄임
        const room = 0.6 * lenOfPts(P)
        let L = w * (0.2 + 0.3 * len), B = w * (0.3 + 0.8 * len)
        if (L + B > room) { const k = Math.max(0, room) / (L + B); L *= k; B *= k }
        const W = w * (0.5 + 0.3 * size)
        ring([at(0, W), at(0, -W), at(-L, -W), at(-L, W)])
        ring([at(-L, W), at(-L - B, w / 2), at(-L, w / 2)])
        ring([at(-L, -W), at(-L - B, -w / 2), at(-L, -w / 2)])
      } else {
        const H = w * (0.12 + 0.5 * size), L = Math.min(w * (0.6 + 1.0 * len), 0.6 * lenOfPts(P))
        ring([at(-L, w / 2), at(0.05 * w, w / 2 + H), at(0.12 * w, w / 2), at(0, -w / 2), at(-0.5 * w, -w / 2)])
      }
    }
  }
  return out
}

/**
 * 압력(하니무스 12-15 「획 가장자리를 점토처럼 당김」) [임시]: 획 처음 → 끝을 고르게 나눈 두께 몫을 열린 줄기 두께에 곱한다.
 * 다른 줄기와 닿은 끝 가까이(길이 20%)는 몫을 1로 되돌려 이음이 가늘어지지 않게, 열린 끝이 많이 가늘면(0.6 아래) 끝 덧붙임을 없애 뾰족하게.
 */
export const pressAt = (press: readonly number[], f: number) => {
  const x = Math.max(0, Math.min(1, f)) * (press.length - 1), i = Math.min(press.length - 2, Math.floor(x)), t = x - i
  return press[i] * (1 - t) + press[i + 1] * t
}
const flat = (p: readonly number[]) => p.every((v) => Math.abs(v - 1) < 1e-3)
export function pressStems(stems: readonly Stem[], press: readonly number[], pressV: readonly number[] = press, pressO?: readonly number[]): Stem[] {
  const noOpen = flat(press) && flat(pressV), noRing = !pressO || flat(pressO)
  if (noOpen && noRing) return stems as Stem[]
  const ease = (x: number) => { const t = Math.max(0, Math.min(1, x / 0.2)); return t * t * (3 - 2 * t) }
  /** 끝에서 두께 몇 배 거리(d)만큼: 끝 0.55 → 두께 0.8배 거리에서 1, 둥근 꼴로 */
  const tip = (d: number) => { const t = Math.max(0, Math.min(1, d / 0.8)); return 0.55 + 0.45 * Math.sin((t * Math.PI) / 2) }
  return stems.map((s): Stem => {
    if (s.closed) {
      if (noRing || s.points.length < 3) return s
      // 동그라미: 타원 붓(tx 옆 · ty 위아래)을 점마다 두께로 풀고, 꼭대기에서 왼쪽(시계 반대)으로 돈 몫만큼 압력
      const Q = s.points as Vec[], n = Q.length
      const top = Q.reduce((m, p, i) => (p[1] < Q[m][1] ? i : m), 0)
      const cx = Q.reduce((a, p) => a + p[0], 0) / n
      // 꼭대기 다음 점이 왼쪽이면 차례대로, 아니면 거꾸로 돈다
      const dir = Q[(top + 1) % n][0] < cx || Q[(top + 1) % n][0] < Q[top][0] ? 1 : -1
      const thickness = Q.map((_, i) => {
        const a = Q[(i - 1 + n) % n], b = Q[(i + 1) % n]
        const tx0 = b[0] - a[0], ty0 = b[1] - a[1], l = Math.hypot(tx0, ty0) || 1
        const nx = -ty0 / l, ny = tx0 / l
        const w = s.ring ? Math.hypot(s.ring.tx * nx, s.ring.ty * ny) : s.thickness[i]
        const step = ((i - top) * dir + n) % n
        return w * Math.max(0.05, pressAt(pressO!, step / n))
      })
      return { ...s, ring: undefined, thickness }
    }
    if (noOpen || s.points.length < 2) return s
    const P = s.points as Vec[]
    const h = horizontalness(P)
    const arc = [0]
    for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    const L = arc[arc.length - 1] || 1
    const at = (f: number) => h * pressAt(press, f) + (1 - h) * pressAt(pressV, f)
    const widths = P.map((_, i) => {
      const f = arc[i] / L
      let k = at(f)
      if (s.rel.head !== null) k = 1 + (k - 1) * ease(f)
      if (s.rel.tail !== null) k = 1 + (k - 1) * ease(1 - f)
      // 붓 느낌(하니무스 12-15 「붓 시작이 네모나면 안 될 듯」): 열린 끝은 짧게 살짝 가늘게 들어가고 빠짐(네모 단면 대신)
      if (s.rel.head === null) k *= tip(arc[i] / (s.widths?.[0] ?? s.thickness))
      if (s.rel.tail === null) k *= tip((L - arc[i]) / (s.widths?.[P.length - 1] ?? s.thickness))
      return (s.widths?.[i] ?? s.thickness) * Math.max(0.05, k)
    })
    const cap: [number, number] = [s.rel.head === null ? 0 : s.cap[0], s.rel.tail === null ? 0 : s.cap[1]]
    return { ...s, widths, cap }
  })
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

const growMp = (mp: MultiPolygon, d: number): MultiPolygon => {
  const paths = mp.flatMap((poly) => poly.map((ring) => ring.slice(0, -1).map(([x, y]) => ({ x, y }))))
  return paths.length ? ringsToMp(inflatePathsD(paths, d, JoinType.Round, EndType.Polygon, 2, 8, 0.001).map((path) => path.map((q): Vec => [q.x, q.y]))) : []
}
/**
 * 번짐이 메우면 안 되는 틈 자리(하니무스 12-15 「번짐을 가장 높이 해도 틈은 지켜」): 서로 직접 이어지지 않은 두 줄기 사이
 * (ㅐ 두 기둥 · ㅑ 두 보 · 나란한 가로줄기) 가운데, 두 줄기 모두에서 번짐 + 틈 거리 안인 빈 곳. 이어진 줄기 모서리(뭉근해지는 자리)는 안 막음
 */
/**
 * 망점(하프톤, 하니무스 12-15 통화 「질감에 새 효과」): 기운 격자 점 가운데가 잉크 안이면 점 하나. 점 반지름은 min(크기, 테두리까지 거리)라
 * 점이 잉크 밖으로 안 나감 → 틈 · 속공간 · 흰 선은 그대로, 가장자리 점은 작아짐. 크기 100% 넘으면 이웃 점과 겹쳐 합쳐짐(200%까지). [임시]
 */
export function halftoneInk(ink: MultiPolygon, sizeK: number, stepU: number, angleDeg: number): MultiPolygon {
  if (!ink.length || stepU <= 0) return ink
  const step = stepU / U, R = 0.5 * step * Math.max(0.05, Math.min(2, sizeK))
  const edges: [number, number, number, number][] = []
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const poly of ink) for (const ring of poly) for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[i + 1]
    edges.push([ax, ay, bx, by])
    x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); y0 = Math.min(y0, ay); y1 = Math.max(y1, ay)
  }
  const inside = (x: number, y: number) => {
    let c = false
    for (const [ax, ay, bx, by] of edges) if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c
    return c
  }
  const dist = (x: number, y: number, lim: number) => {
    let m = lim * lim
    for (const [ax, ay, bx, by] of edges) {
      if (Math.min(ax, bx) - lim > x || Math.max(ax, bx) + lim < x || Math.min(ay, by) - lim > y || Math.max(ay, by) + lim < y) continue
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0
      const ex = ax + t * dx - x, ey = ay + t * dy - y
      m = Math.min(m, ex * ex + ey * ey)
    }
    return Math.sqrt(m)
  }
  const a = (angleDeg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, half = Math.hypot(x1 - x0, y1 - y0) / 2 + step
  const out: MultiPolygon = []
  const n = Math.ceil(half / step), SEG = 14
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const u = i * step, v = j * step
    const x = cx + u * c - v * sn, y = cy + u * sn + v * c
    if (x < x0 || x > x1 || y < y0 || y > y1 || !inside(x, y)) continue
    const r = Math.min(R, dist(x, y, R) * 0.92)
    if (r < 0.0012) continue
    const ring: Vec[] = []
    for (let k = 0; k <= SEG; k++) { const t = (k % SEG) * 2 * Math.PI / SEG; ring.push([x + r * Math.cos(t), y + r * Math.sin(t)]) }
    out.push([ring])
  }
  // 크기 100% 넘으면 이웃 점이 겹침 → 합쳐야 짝홀 칠하기에서 구멍이 안 남
  if (sizeK > 1 && out.length > 1) {
    let acc: MultiPolygon = []
    for (let i = 0; i < out.length; i += 60) acc = union(acc, ...out.slice(i, i + 60))
    return acc
  }
  return out
}

export function bleedKeep(ink: MultiPolygon, stems: readonly Stem[], bleedU: number, gap: number): MultiPolygon {
  const D = bleedU / U + gap
  const one = stems.map((s) => ({ s, ink: drawStems([s], { joins: false }).ink }))
  const box = (mp: MultiPolygon) => {
    const pts = mp.flatMap((poly) => poly[0] ?? [])
    return pts.length ? [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] : null
  }
  const boxes = one.map((o) => box(o.ink))
  const linked = (a: Stem, b: Stem) => (!a.closed && a.rel && (a.rel.head === b.n || a.rel.tail === b.n)) || (!b.closed && b.rel && (b.rel.head === a.n || b.rel.tail === a.n))
  const grown = new Map<number, MultiPolygon>()
  const g = (i: number) => { if (!grown.has(i)) grown.set(i, growMp(one[i].ink, D)); return grown.get(i)! }
  const zones: MultiPolygon[] = []
  for (let i = 0; i < one.length; i++) for (let j = i + 1; j < one.length; j++) {
    const a = boxes[i], b = boxes[j]
    if (!a || !b || a[0] > b[2] + 2 * D || b[0] > a[2] + 2 * D || a[1] > b[3] + 2 * D || b[1] > a[3] + 2 * D) continue
    if (linked(one[i].s, one[j].s)) continue
    // 대비 · 촉 · 휨으로 한두 곳 살짝 닿은 짝(ㅐ 두 기둥)도 틈은 지킴 — 크게 겹친(엇갈린) 짝만 뺌
    const hh = Math.min(halfT(one[i].s), halfT(one[j].s))
    if (mpArea(intersection(one[i].ink, one[j].ink)) > 1.5 * hh * hh) continue
    const z = intersection(g(i), g(j))
    if (z.length) zones.push(z)
  }
  if (!zones.length) return []
  const z = zones.length > 1 ? union(zones[0], ...zones.slice(1)) : zones[0]
  return difference(z, ink)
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
export function nibStems(stems: readonly Stem[], nib: number, angleDeg: number, follow = 0): Stem[] {
  if (!nib) return stems as Stem[]
  const phi = (angleDeg * Math.PI) / 180
  const norm = 1 - nib + nib * (2 / Math.PI)
  const f = (theta: number) => (1 - nib + nib * Math.abs(Math.sin(theta - phi))) / norm
  return stems.map((s): Stem => {
    if (s.closed) {
      // 속공간은 지킴(하니무스 12-15 「촉 각도를 올려도 ㅇ 속공간 최소 틈은 지켜」): 고리가 두꺼워져도 속 반지름은 원래의 60%까지만 줄어듦
      const Q = s.points as Vec[], n = Q.length
      const cx = Q.reduce((m, q) => m + q[0], 0) / n, cy = Q.reduce((m, q) => m + q[1], 0) / n
      const cap = (t0: number, t: number, r: number) => t <= t0 ? t : Math.min(t, Math.max(t0, 2 * (r - Math.max(0.6 * (r - t0 / 2), 0.004))))
      if (!s.ring) {
        return { ...s, thickness: s.thickness.map((t, i) => { const a = Q[(i - 1 + n) % n], b = Q[(i + 1) % n]; return cap(t, t * f(Math.atan2(-(b[1] - a[1]), b[0] - a[0])), Math.hypot(Q[i][0] - cx, Q[i][1] - cy)) }) }
      }
      const xs = Q.map((q) => q[0]), ys = Q.map((q) => q[1]), rx = (Math.max(...xs) - Math.min(...xs)) / 2, ry = (Math.max(...ys) - Math.min(...ys)) / 2
      return { ...s, ring: { ...s.ring, tx: cap(s.ring.tx, s.ring.tx * f(Math.PI / 2), rx), ty: cap(s.ring.ty, s.ring.ty * f(0), ry) } }
    }
    const P = s.points as Vec[]
    if (P.length < 2) return s
    // 따라 돎: 촉 각 = 처음 각 + 몫 × (지금 방향 − 처음 방향). 방향은 이어 펴서(±π 건너뜀 없이) 잰다
    // 방향은 앞뒤로 약 25u 떨어진 점으로 잼(바로 옆 점만 보면 촘촘한 점의 떨림이 두께로 튀어 사선 가장자리가 우글우글 — 하니무스 12-15)
    const SPAN = 0.025
    const raw = P.map((_, i) => {
      let a = i, b = i
      while (a > 0 && Math.hypot(P[i][0] - P[a][0], P[i][1] - P[a][1]) < SPAN) a--
      while (b < P.length - 1 && Math.hypot(P[b][0] - P[i][0], P[b][1] - P[i][1]) < SPAN) b++
      if (a === b) { a = Math.max(0, i - 1); b = Math.min(P.length - 1, i + 1) }
      return Math.atan2(-(P[b][1] - P[a][1]), P[b][0] - P[a][0])
    })
    const th = [raw[0]]
    for (let i = 1; i < raw.length; i++) { let dt = raw[i] - raw[i - 1]; while (dt > Math.PI) dt -= 2 * Math.PI; while (dt < -Math.PI) dt += 2 * Math.PI; th.push(th[i - 1] + dt) }
    const mul = P.map((_, i) => f(th[i] - follow * (th[i] - th[0])))
    // 한 번 더 고르게: 앞뒤 약 40u 길이 안 점들의 삼각 가중 평균(꺾임에서 두께가 툭 바뀌지 않게)
    const acc = [0]
    for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    const WIN = 0.04
    const sm = mul.map((_, i) => {
      let sw = 0, sv = 0
      for (let j = 0; j < P.length; j++) { const dd = Math.abs(acc[j] - acc[i]); if (dd > WIN) continue; const w = 1 - dd / WIN + 1e-3; sw += w; sv += w * mul[j] }
      return sv / sw
    })
    const widths = P.map((_, i) => (s.widths?.[i] ?? s.thickness) * sm[i])
    return { ...s, widths }
  })
}

/** 모서리 굴림: 잉크를 r만큼 줄였다 둥글게 늘려 바깥 모서리를 굴림(가는 줄기가 사라지지 않게 r은 가장 가는 줄기 반의 0.9배까지) */
export function roundCorners(ink: MultiPolygon, stems: readonly Stem[], corner: number): MultiPolygon {
  if (corner <= 0 || !ink.length) return ink
  const thin = Math.min(...stems.map((s) => s.closed ? Math.min(...s.thickness, s.ring?.tx ?? 1, s.ring?.ty ?? 1) : Math.min(s.thickness, ...(s.widths ?? []))))
  // 모서리 굴림은 고르게(끝 굴림은 roundEnds가 줄기마다 따로) — 하니무스 12-15 「촉 모양 변화」
  const r = corner * 0.45 * (Number.isFinite(thin) ? thin : 0.06)
  if (r <= 0) return ink
  const paths = ink.flatMap((poly) => poly.map((ring) => ring.slice(0, -1).map(([x, y]) => ({ x, y }))))
  // 먼저 아주 조금 부풀려 둥근 끝 원과 몸통 사이 실금을 메운다: 안 메우면 줄였다 늘릴 때 실금이 턱 · 끊김으로 커졌다
  // (하니무스 12-15 「둥근 펜에서 닿는 데가 끊겨」)
  const eps = 0.0015
  const healed = inflatePathsD(paths, eps, JoinType.Miter, EndType.Polygon, 4, 8, 0.0005)
  const shrunk = inflatePathsD(healed, -(r + eps), JoinType.Miter, EndType.Polygon, 4, 8, 0.0005)
  const back = inflatePathsD(shrunk, r, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
  return ringsToMp(back.map((path) => path.map((q): Vec => [q.x, q.y])))
}




/**
 * 납작 촉 끝 모양(하니무스 12-15 「촉 각도 바꿀 때 왜 머리랑 꼬리는 안 바뀌어?」): 그리기는 끝을 늘 줄기에 직각으로 자르므로,
 * 촉을 쓰면 열린 끝(다른 줄기가 와 닿지 않은 끝)을 촉 날 방향으로 비스듬히 다시 자른다. 끝 각도는 촉 각도만 따름(납작함은 두께 차만 — 하니무스 12-15 「납작함 올리면 기울기가 돌아가」).
 * 부리를 켠 끝은 부리가 정하므로 건너뜀. 기울기는 줄기 반 두께의 1.5배까지만(촉이 줄기와 거의 나란할 때 끝이 길게 뻗지 않게) [임시]
 */
export function nibEnds(ink: MultiPolygon, stems: readonly Stem[], nib: number, angleDeg: number, follow: number, skipHead: boolean, skipTail: boolean, corner = 0): MultiPolygon {
  if ((!nib && corner <= 0) || !ink.length) return ink
  const phi0 = (angleDeg * Math.PI) / 180
  const NIB_ANGLE0 = (PLAIN_STYLE.nibAngle * Math.PI) / 180
  const cut: MultiPolygon = [], add: MultiPolygon = []
  // 깎는 네모 안에 들어온 다른 줄기 잉크는 되살림(하니무스 12-15 「납작함 올리면 겹치는 부분이 하얗게」)
  const keep: MultiPolygon[] = []
  for (const s of stems) {
    if (s.closed || s.points.length < 2) continue
    const P = s.points as Vec[]
    const th0 = Math.atan2(-(P[1][1] - P[0][1]), P[1][0] - P[0][0])
    for (const [end, idx, ref] of [['head', 0, 1], ['tail', P.length - 1, P.length - 2]] as const) {
      if ((end === 'head' ? skipHead : skipTail) || s.rel[end] !== null) continue
      const p = P[idx], h = (s.widths?.[idx] ?? s.thickness) / 2
      // 다른 줄기 끝이 이 끝에 와 닿으면(ㄱ 모서리 등) 모서리라 건너뜀
      if (stems.some((y) => y !== s && !y.closed && (['head', 'tail'] as const).some((e2) => {
        if (y.rel[e2] !== s.n) return false
        const q = y.points[e2 === 'head' ? 0 : y.points.length - 1] as Vec
        return Math.hypot(q[0] - p[0], q[1] - p[1]) <= h + y.thickness / 2 + 0.01
      }))) continue
      // 끝점이 다른 줄기 몸통 위에 얹혀 있으면 모서리(하니무스 12-15 「구림 1」 글: 대비 95%로 가로가 실처럼 가늘어지자
      // 겹친 넓이가 작아 열린 끝으로 보고 ㄱ 꺾임에 세모를 붙였음)
      if (stems.some((y) => y !== s && !y.closed && y.points.length > 1 && distToLine(p, y.points as Vec[]) < halfT(y) + 0.25 * h)) continue
      // 끝 방향은 반 두께쯤 떨어진 점으로(바로 옆 점은 물결 · 흔들림에 방향이 튐)
      let rf: number = ref
      for (let q = ref; q >= 0 && q < P.length; q += end === 'head' ? 1 : -1) { rf = q; if (Math.hypot(p[0] - P[q][0], p[1] - P[q][1]) >= h) break }
      const L = Math.hypot(p[0] - P[rf][0], p[1] - P[rf][1]) || 1
      const d: Vec = [(p[0] - P[rf][0]) / L, (p[1] - P[rf][1]) / L], n: Vec = [-d[1], d[0]]
      const E: Vec = [p[0] + d[0] * s.cap[end === 'head' ? 0 : 1], p[1] + d[1] * s.cap[end === 'head' ? 0 : 1]]
      const th = Math.atan2(-(p[1] - P[rf][1]) * (end === 'head' ? -1 : 1), (p[0] - P[rf][0]) * (end === 'head' ? -1 : 1))
      // 끝 = 줄기에 직각인 면을 (촉 각도 − 처음 각도)만큼 돌린 면. 납작함은 끝 모양을 안 바꿈(하니무스 12-15 「네모에서 납작함 80%면 끝이 대각선으로 뾰족해짐」)
      // 끝 기울기는 ±30°까지(따라 돎이 크고 줄기가 많이 휘면 끝이 눕다시피 해서 꼴이 무너짐 — 「지」 ㅈ 내림)
      let rot = nib ? phi0 - NIB_ANGLE0 + follow * (th - th0) : 0
      rot = Math.atan2(Math.sin(rot), Math.cos(rot))
      if (Math.abs(rot) > Math.PI / 2) rot -= Math.sign(rot) * Math.PI
      rot = Math.max(-Math.PI / 6, Math.min(Math.PI / 6, rot))
      if (Math.abs(rot) < 1e-3 && corner <= 0) continue
      let k = Math.abs(rot) < 1e-3 ? 0 : Math.abs(Math.cos(rot)) < 1e-6 ? 1.5 * h : h * Math.tan(rot)
      k = Math.max(-1.5 * h, Math.min(1.5 * h, k))
      // 굴림(촉 모양): 끝 꼴의 두 귀를 제 반 두께 × corner로(줄기마다 제 두께 기준, 1 = 반원) — 비스듬한 끝도 같이 굴림
      const r = Math.min(1, corner) * h * 0.98
      // 기울인 끝은 원래 끝보다 길게 나가지 않음(하니무스 12-15 「촉 각도를 바꿔도 닿자가 홀자를 침범하지 않게」 · 맺 ㅐ 기둥 끝이 ㅈ을 끊음):
      // 먼 귀가 원래 끝 자리, 가까운 귀는 그만큼 안쪽
      const sh = Math.abs(k)
      const m = 2 * Math.abs(k) + r + 0.004
      const at = (a: number, b: number): Vec => [E[0] + d[0] * (a - sh) + n[0] * b, E[1] + d[1] * (a - sh) + n[1] * b]
      const H = h * 1.02
      const box: MultiPolygon = [[[at(-m + sh, -H), at(m + 0.004, -H), at(m + 0.004, H), at(-m + sh, H), at(-m + sh, -H)]]]
      const others = stems.filter((y) => y !== s)
      const piece = others.length ? intersection(drawStems(others, { joins: true }).ink, box) : []
      // 다른 줄기와 겹친 끝(ㄱ 모서리처럼 따로 그은 두 획이 만나는 곳)은 건드리지 않음 — 이 줄기 잉크와 실제로 겹친 만큼만 셈
      // (하니무스 12-15 「틈 0%면 둥글던 줄기 끝이 일자」: 옆 자소 잉크가 네모 안에 들어오기만 해도 건너뛰었음)
      const touching = piece.length ? intersection(piece, drawStems([s], { joins: false }).ink) : []
      if (mpArea(touching) > 0.15 * h * h) continue
      cut.push(box[0])
      if (piece.length) keep.push(piece)
      const back = m + 1.5 * h
      let quad: Vec[] = [at(-back, -h), at(-k, -h), at(k, h), at(-back, h), at(-back, -h)]
      if (r > 1e-4) {
        const path = quad.slice(0, -1).map(([x, y]) => ({ x, y }))
        const inn = inflatePathsD([path], -r, JoinType.Miter, EndType.Polygon, 4, 8, 0.0005)
        const out = inflatePathsD(inn, r, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
        if (out.length) { const q = out[0].map((v): Vec => [v.x, v.y]); quad = [...q, q[0]] }
      }
      // 끝 꼴은 깎은 네모 안만(하니무스 12-15 「지 ㅈ 이상」: 휜 내림 끝에서 곧은 꼴이 뒤로 길게 나가 줄기 밖에 덩어리)
      add.push(...intersection([quad], box))
    }
  }
  if (!cut.length) return ink
  return union(difference(ink, union(cut[0], ...cut.slice(1))), ...add, ...keep.filter((k) => k.length))
}

function mpArea(mp: MultiPolygon): number {
  let A = 0
  for (const poly of mp) poly.forEach((ring, i) => { let a = 0; for (let j = 0; j < ring.length - 1; j++) a += ring[j][0] * ring[j + 1][1] - ring[j + 1][0] * ring[j][1]; A += (i === 0 ? 1 : -1) * Math.abs(a / 2) })
  return A
}

/** 점 p에서 꺾은선까지 거리 */
function distToLine(p: Vec, line: readonly Vec[]): number {
  let best = Infinity
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L)) : 0
    best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy))
  }
  return line.length === 1 ? Math.hypot(p[0] - line[0][0], p[1] - line[0][1]) : best
}

/**
 * 획은 어떤 경우에도 안 사라짐(하니무스 12-15 「한이 힌으로」: 너비를 줄이면 ㅏ 곁줄기가 기둥 두께 안으로 숨었음).
 * 홀자 곁줄기 · 짧은기둥처럼 한 끝은 다른 줄기에 닿고 한 끝은 열린 줄기: 열린 끝이 닿은 줄기 가장자리 밖으로 나온 길이가
 * 원래(평균 글자)의 60% 또는 제 두께의 60% 가운데 작은 것보다 짧아지면, 열린 끝을 제 방향으로 그만큼 늘림 [임시]
 */
export function keepPoke(stems: readonly Stem[], orig: readonly Stem[]): Stem[] {
  const poke = (s: Stem, all: readonly Stem[]): { d: number; at: 'head' | 'tail' } | null => {
    if (s.closed || s.points.length < 2) return null
    const at = s.rel.head !== null && s.rel.tail === null ? 'tail' : s.rel.tail !== null && s.rel.head === null ? 'head' : null
    if (!at) return null
    const p = all.find((o) => o.n === (at === 'tail' ? s.rel.head : s.rel.tail))
    if (!p || p.closed) return null
    const P = s.points as Vec[], end = at === 'tail' ? P[P.length - 1] : P[0], prev = at === 'tail' ? P[P.length - 2] : P[1]
    const L = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1, cap = at === 'tail' ? s.cap[1] : s.cap[0]
    const tip: Vec = [end[0] + (end[0] - prev[0]) / L * cap, end[1] + (end[1] - prev[1]) / L * cap]
    return { d: distToLine(tip, p.points as Vec[]) - halfT(p), at }
  }
  return stems.map((s) => {
    if (s.closed || !isJU(s) || (s.name !== '곁줄기' && s.name !== '짧은기둥')) return s
    const o = orig.find((x) => x.n === s.n)
    const now = poke(s, stems), was = o && poke(o, orig)
    if (!now || !was || was.d <= 0) return s
    const want = 0.6 * Math.min(was.d, 2 * halfT(s))
    if (now.d >= want) return s
    const P = s.points.map((q): Vec => [q[0], q[1]])
    const i = now.at === 'tail' ? P.length - 1 : 0, j = now.at === 'tail' ? P.length - 2 : 1
    const L = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]) || 1, add = want - now.d
    P[i] = [P[i][0] + (P[i][0] - P[j][0]) / L * add, P[i][1] + (P[i][1] - P[j][1]) / L * add]
    return { ...s, points: P }
  })
}


function lenOfPts(P: readonly Vec[]): number { let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L }
