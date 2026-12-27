import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { difference, intersection, union } from '../../src/services/polygonBoolean'
import { drawStems } from '../stemEngine/draw'
import type { OpenStem, Stem } from '../stemEngine/types'
import { PILLAR_GAP, PILLAR_KEEP } from './style'

/**
 * 자소 사이 틈 = 모든 계산(형태 · 펜 · 촉 · 대비 · 휨 · 부리 · 모서리 · 질감) 뒤 맨 마지막 후보정(하니무스 12-15).
 * 자소마다 따로 그린 잉크끼리 재서, 틈보다 가까우면
 * - 'cut'  흰 선: 뒤에 쓴 자소를 앞 자소 잉크 + 틈만큼 깎는다
 * - 'push' 밀어내기: 뒤에 쓴 자소를 앞 자소에서 멀어지는 쪽으로 옮겨 틈만큼 빈 공간을 낸다(최대 80u)
 * 앞뒤는 필순: 자소 안 가장 앞 줄기 번호가 작은 쪽이 먼저 쓴 자소(「위」 = ㅇ → ㅜ → ㅣ).
 */
export type GapMode = 'off' | 'cut' | 'push' | 'min' | 'on'

type Vec = [number, number]

/** 자소 묶음 이름: 첫닿자 CH0 · 쌍닿자 뒤 CH1 · 홀자(섞임 홀자 조각까지) JU · 받침 JO0 · JO1 */
export const jamoKey = (tag: string) => (tag.startsWith('JU') ? 'JU' : tag || '?')

export function jamoGroups(stems: readonly Stem[]): Stem[][] {
  const m = new Map<string, Stem[]>()
  for (const s of stems) {
    const k = jamoKey(s.tag)
    m.set(k, [...(m.get(k) ?? []), s])
  }
  return [...m.values()].sort((a, b) => Math.min(...a.map((s) => s.n)) - Math.min(...b.map((s) => s.n)))
}

/**
 * 흰 선 앞뒤(누가 그대로 남고 누가 깎이나). 하니무스가 짝마다 정함(12-15 「뭐가 앞으로 가야 될지 내가 한번 정해 볼게」),
 * 표에 없는 짝은 필순(먼저 쓴 자소가 앞). 새 규칙은 이 표에 한 줄 더하면 된다.
 */
export type JamoKind = 'cho' | 'choShut' | 'choOpen' | 'vowelH' | 'vowelV' | 'vowelMix' | 'jong'
export const FRONT_RULES: { front: JamoKind; back: JamoKind; why: string }[] = [
  // 하니무스 12-15(도 · 토 · 고를 보고): 닿자와 가로 홀자(ㅗ ㅛ ㅜ ㅠ ㅡ)가 만나면
  // 바닥이 막힌 닿자(ㄴ ㄷ ㄹ ㅁ ㅂ ㅇ ㅌ ㅍ ㅎ)는 닿자가 앞, 바닥이 뚫린 닿자(ㄱ ㅋ ㅅ ㅈ ㅊ, 획이 아래로 뻗음)는 홀자가 앞
  { front: 'choShut', back: 'vowelH', why: '바닥 막힌 닿자 · 가로 홀자 → 닿자가 앞' },
  { front: 'vowelH', back: 'choOpen', why: '바닥 뚫린 닿자 · 가로 홀자 → 홀자가 앞' },
  // 하니무스 12-15: 닿자 · 섞임 홀자(ㅘ ㅝ ㅟ ㅢ …)도 아래 가로 쪽과 닿는 곳은 같은 바닥 규칙
  { front: 'choShut', back: 'vowelMix', why: '바닥 막힌 닿자 · 섞임 홀자 → 닿자가 앞' },
  { front: 'vowelMix', back: 'choOpen', why: '바닥 뚫린 닿자 · 섞임 홀자 → 홀자가 앞' },
]
const lenOfPts = (P: readonly Vec[]) => { let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L }
/** 닿자 바닥이 막혔나: 고리가 바닥에 닿거나, 바닥 가까이(두께 1.5배 안)에 가로 줄기가 있으면 막힘(ㄴ ㄷ ㄹ ㅁ ㅂ ㅇ ㅌ ㅍ ㅎ) */
function shutBottom(g: readonly Stem[]): boolean {
  let bottom = -Infinity
  for (const s of g) for (const p of s.points) bottom = Math.max(bottom, p[1])
  return g.some((s) => {
    const P = s.points as Vec[], t = typeof s.thickness === 'number' ? s.thickness : Math.max(...s.thickness)
    if (s.closed) return Math.max(...P.map((p) => p[1])) >= bottom - t
    const a = P[0], b = P[P.length - 1]
    return Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) && P.reduce((m, p) => m + p[1], 0) / P.length >= bottom - 1.5 * t
  })
}
/** 자소 묶음이 무엇인지(여럿일 수 있음: 섞임 홀자 = 가로 · 세로 둘 다) */
export function kindsOf(g: readonly Stem[]): Set<JamoKind> {
  const k = new Set<JamoKind>()
  const tag = g[0]?.tag ?? ''
  if (tag.startsWith('CH')) { k.add('cho'); k.add(shutBottom(g) ? 'choShut' : 'choOpen') }
  else if (tag.startsWith('JO')) k.add('jong')
  else if (tag.startsWith('JU')) {
    const h = g.some((s) => s.tag.startsWith('JU_H')), v = g.some((s) => s.tag.startsWith('JU_V'))
    if (h && v) k.add('vowelMix'); else if (h) k.add('vowelH'); else if (v) k.add('vowelV')
    if (!k.size) {
      // 홑 홀자: 가장 긴 가로 줄기가 가장 긴 세로 줄기보다 길면 가로 홀자(ㅗ ㅜ ㅡ), 아니면 세로 홀자(ㅏ ㅣ)
      let hx = 0, vy = 0
      for (const s of g) {
        if (s.closed) continue
        const P = s.points as Vec[], a = P[0], b = P[P.length - 1]
        if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1])) hx = Math.max(hx, lenOfPts(P)); else vy = Math.max(vy, lenOfPts(P))
      }
      k.add(hx > vy ? 'vowelH' : 'vowelV')
    }
  }
  return k
}
const mustFront = (a: readonly Stem[], b: readonly Stem[]) => {
  const ka = kindsOf(a), kb = kindsOf(b)
  return FRONT_RULES.some((r) => ka.has(r.front) && kb.has(r.back))
}
/**
 * 크기 몫이 많이 기울면 덜 받은 쪽이 앞(하니무스 12-15 「홀자가 닿자에 비해 너무 밀렸으면 홀자를 앞으로, 반대면 반대로 · 닿자랑 받침도」).
 * 두 자소 넓이 비를 원래 뼈대의 비와 견줘 SHARE_TIP배 넘게 벌어지면 표보다 이것이 먼저 [임시]. null = 표대로
 */
const SHARE_TIP = 1.15
const areaOf = (g: readonly Stem[]) => {
  const P = g.flatMap((s) => s.points)
  if (!P.length) return 0
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1])
  return Math.max(1e-4, (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)))
}
function shareFront(a: readonly Stem[], b: readonly Stem[], orig?: readonly Stem[]): boolean | null {
  if (!orig) return null
  const ka = jamoKey(a[0]?.tag ?? ''), kb = jamoKey(b[0]?.tag ?? '')
  const cho = (k: string) => k.startsWith('CH')
  if (!((cho(ka) && (kb === 'JU' || kb.startsWith('JO'))) || (cho(kb) && (ka === 'JU' || ka.startsWith('JO'))))) return null
  const oa = orig.filter((s) => jamoKey(s.tag) === ka), ob = orig.filter((s) => jamoKey(s.tag) === kb)
  if (!oa.length || !ob.length) return null
  const r = (areaOf(a) / areaOf(b)) / (areaOf(oa) / areaOf(ob))
  if (r < 1 / SHARE_TIP) return true
  if (r > SHARE_TIP) return false
  return null
}
/** 흰 선 차례: 필순에서 시작해, 표가 앞이라 한 자소는 그 상대보다 앞으로. orig가 있으면 크기 몫이 기운 짝은 덜 받은 쪽이 앞 */
export function frontOrder(groups: readonly Stem[][], orig?: readonly Stem[]): Stem[][] {
  const out: Stem[][] = []
  const before = (g: readonly Stem[], x: readonly Stem[]) => shareFront(g, x, orig) ?? mustFront(g, x)
  for (const g of groups) {
    const at = out.findIndex((x) => before(g, x))
    if (at < 0) out.push(g); else out.splice(at, 0, g)
  }
  return out
}

function area(mp: MultiPolygon): number {
  let a = 0
  for (const poly of mp) poly.forEach((ring, i) => {
    let s = 0
    for (let k = 0; k < ring.length - 1; k++) s += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
    a += (i === 0 ? 1 : -1) * Math.abs(s / 2)
  })
  return a
}

function grow(ink: MultiPolygon, d: number): MultiPolygon {
  if (d <= 0) return ink
  const paths = ink.map((poly) => poly[0].slice(0, -1).map(([x, y]) => ({ x, y })))
  const out = inflatePathsD(paths, d, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
  const rings = out.map((p) => { const r = p.map((q): Vec => [q.x, q.y]); return [...r, r[0]] }).filter((r) => r.length >= 4)
  return rings.length ? union(rings.map((r) => [r])) : []
}

interface Box { x0: number; y0: number; x1: number; y1: number }
function boxOf(mp: MultiPolygon): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const poly of mp) for (const [x, y] of poly[0] ?? []) {
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y)
  }
  return b
}
const apart = (a: Box, b: Box, g: number) => a.x1 + g < b.x0 || b.x1 + g < a.x0 || a.y1 + g < b.y0 || b.y1 + g < a.y0

/** a 잉크에서 g보다 가까운 b 잉크가 있나 */
function tooClose(a: MultiPolygon, b: MultiPolygon, g: number): boolean {
  if (!a.length || !b.length || apart(boxOf(a), boxOf(b), g)) return false
  return area(intersection(grow(a, g * 0.98), b)) > 1e-7
}

const shift = (mp: MultiPolygon, dx: number, dy: number): MultiPolygon =>
  mp.map((poly) => poly.map((ring) => ring.map(([x, y]): Vec => [x + dx, y + dy])))

/** 이만큼(em) 안이면 닿은 것으로 본다 */
const TOUCH_TOL = 0.002
/** 흰 선 폭 = 틈 그대로(하니무스 12-15: 자소 사이 흰 선 = 한 자소 안 최소 틈) */
const LINE_K = 1
const PUSH_MAX = 0.08
const PUSH_STEP = 0.002

/** 자소 잉크들(필순 차례)을 틈 규칙으로 맞춰 하나로 합친다 */
export function settleGaps(inks: readonly MultiPolygon[], gap: number, mode: GapMode): MultiPolygon {
  const placed: MultiPolygon[] = []
  for (const ink0 of inks) {
    let ink = ink0
    if (mode !== 'off' && gap > 0 && ink.length) {
      const near = placed.filter((a) => tooClose(a, ink, gap))
      if (near.length && mode === 'cut') {
        // 흰 선은 실제로 닿은 곳만(하니무스 12-15 「틈 이슈」 화 · 지 · 위 · 피): 떨어진 자소는 안 깎고,
        // 닿은 자리 둘레(틈 거리 안)만 앞 자소에서 틈만큼 떼어 낸다 — 옛 꼴은 가깝기만 해도 뒤 자소를 앞 자소 꼴로 크게 파먹었음
        const front = union(near[0], ...near.slice(1))
        // 하니무스 12-15 「마처럼 닿는 면이 일자인 애들도 침범한 애들과 같은 흰 띠」: 겹친 곳 · 맞닿은 곳뿐 아니라 틈보다 가까운 곳도
        // 앞 자소에서 틈만큼 떨어지게(흰 띠 폭이 어디서나 같게)
        const w = gap * LINE_K
        const touch = intersection(grow(front, Math.max(TOUCH_TOL, w * 0.98)), ink)
        if (area(touch) > 1e-7) ink = difference(ink, intersection(grow(front, w), grow(touch, w)))
      } else if (near.length && mode === 'push') {
        // 앞 자소들 가운데에서 이 자소 가운데로 가는 쪽으로 민다
        const a = boxOf(union(near[0], ...near.slice(1))), b = boxOf(ink)
        let dx = (b.x0 + b.x1) / 2 - (a.x0 + a.x1) / 2, dy = (b.y0 + b.y1) / 2 - (a.y0 + a.y1) / 2
        const L = Math.hypot(dx, dy) || 1
        dx /= L; dy /= L
        if (!Number.isFinite(dx) || (dx === 0 && dy === 0)) dy = 1
        for (let t = PUSH_STEP; t <= PUSH_MAX + 1e-9; t += PUSH_STEP) {
          const moved = shift(ink0, dx * t, dy * t)
          ink = moved
          if (!placed.some((p) => tooClose(p, moved, gap))) break
        }
      }
    }
    placed.push(ink)
  }
  const all = placed.filter((g) => g.length)
  return all.length ? union(all[0], ...all.slice(1)) : []
}

/** 짧은기둥이 닿자와 보 사이에 보이는 길이가 흰 띠의 이 배수보다 짧으면 띠를 내지 않고 닿자에 붙인다 */
const SHORT_STEM_K = 2.2
/**
 * 굵은 「홀」의 ㅗ 짧은기둥이 흰 띠에 거의 다 지워져 「흘」로 읽히는 것을 막는다(하니무스 12-28 「황흘한 이라고 되는데」).
 * 흰 띠 규칙(닿자가 앞)은 그대로 두고, 띠를 내면 남는 짧은기둥이 띠만큼도 안 될 때만 깎인 만큼을 되돌려 닿자에 이어 붙인다.
 * 돌려주는 값 = 되돌릴 잉크(없으면 빈 것). `one` = 줄기들을 화면과 같은 꼴로 그리는 함수
 */
export function shortStemBridge(stems: readonly Stem[], gap: number, one: (stems: Stem[]) => MultiPolygon): MultiPolygon {
  const shorts = stems.filter((s) => !s.closed && s.name === '짧은기둥' && s.tag.startsWith('JU'))
  const cho = stems.filter((s) => s.tag.startsWith('CH'))
  if (gap <= 0 || !shorts.length || !cho.length || !shutBottom(cho)) return []
  const rest = stems.filter((s) => s.tag.startsWith('JU') && !shorts.includes(s))
  const choInk = one(cho), restInk = rest.length ? one(rest) : []
  const back = shorts.map((s) => {
    const ink = one([s])
    // 닿자 밑으로 내려오는 ㅗ ㅛ만: 닿자에 닿아 있어야 한다(ㅜ ㅠ는 보 아래에 있어 안 닿음)
    if (!ink.length || !choInk.length || area(intersection(ink, choInk)) < 1e-6) return []
    // 보 밑으로 삐져나온 끝은 안 셈: 짧은기둥이 보에 붙은 점 위쪽만
    const y = Math.max(...s.points.map((p) => p[1]))
    const above = intersection(ink, [[[[-1, -1], [2, -1], [2, y], [-1, y]]]])
    const clear = difference(above, restInk.length ? union(choInk, restInk) : choInk)
    if (area(clear) / (s as OpenStem).thickness >= SHORT_STEM_K * gap) return []
    return intersection(ink, grow(choInk, gap * 1.02))
  }).filter((ink) => ink.length)
  return back.length ? union(back[0], ...back.slice(1)) : []
}

/* ───────── 최소 틈(하니무스 12-15): 겹친 걸 깎거나 옮기지 않고, 처음부터 안 겹치게 획을 짧게 줄인다 ─────────
 * 누가 줄이나: 홀자 = 기준(그대로) → 첫닿자가 양보 → 받침은 위(첫닿자 · 홀자)에 맞춰 줄임. 쌍닿자 · 겹받침 뒤 조각은 앞 조각에 양보.
 * 열린 끝을 줄여도 안 되는 곳(몸통이 닿음 · 같은 홀자 두 기둥 ㅐ ㅔ)은 앞 줄기에서 틈만큼 얇은 일자로 깎는다(흰 선과 같은 깎기).
 */
const rankOf = (tag: string) => (tag.startsWith('JU') ? 3 : tag === 'CH0' ? 2 : tag.startsWith('CH') ? 1.5 : tag === 'JO0' ? 1 : 0.5)

const linkedPair = (a: Stem, b: Stem) =>
  (!a.closed && (a.rel.head === b.n || a.rel.tail === b.n)) || (!b.closed && (b.rel.head === a.n || b.rel.tail === a.n))

const lenOf = (P: readonly Vec[]) => { let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L }

/** 열린 줄기 한 끝을 길이 L만큼 줄인다(점 사이는 이어서 자름) */
function trimEnd(s: OpenStem, end: 'head' | 'tail', L: number): OpenStem {
  const P = (end === 'head' ? s.points : [...s.points].reverse()) as Vec[]
  const W = s.widths && (end === 'head' ? s.widths : [...s.widths].reverse())
  let left = L, i = 0
  while (i < P.length - 1) {
    const d = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1])
    if (d >= left) break
    left -= d; i++
  }
  if (i >= P.length - 1) return s
  const a = P[i], b = P[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = left / d
  let pts: Vec[] = [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...P.slice(i + 1)]
  let ws = W && [W[i], ...W.slice(i + 1)]
  if (end === 'tail') { pts = pts.reverse(); ws = ws && [...ws].reverse() }
  return { ...s, points: pts, ...(ws ? { widths: ws } : {}) }
}

/**
 * within = 한 자소 안 짝만(하니무스 12-15 「자소끼리는 흰 선, 한 자소 안 겹치는 획은 최소 틈」).
 * orig = 고치기 전 뼈대(같은 줄기 번호): 원래 4u 안으로 붙어 있던 짝은 안 건드리고, 원래 틈이 최소 틈보다 좁았으면 그 원래 틈까지만 지킨다
 * (원래 디자인을 바꾸지 않게 — ㄹ ㅌ 가로줄기끼리처럼 원래 떨어진 짝이 굵기 · 휨으로 가까워질 때만).
 */
/**
 * 한 자소 안 나란한 줄기(ㄹ ㅌ ㅌ의 가로줄기 셋 등)가 납작해져 최소 틈보다 가까우면 둘 다 가늘게(하니무스 12-15
 * 「받침 ㄹ이 납작해지면 ㅁ처럼 되고 가운데 선이 생김」). 끝을 줄여서는 안 풀리는 짝이라 두께로 맞춤, 원래 두께의 75%까지(하니무스 「획이 너무 얇아지지 않게」).
 */
function thinParallel(stems: Stem[], gap: number, orig?: readonly Stem[]): Stem[] {
  const lay = (s: Stem) => {
    if (s.closed || typeof s.thickness !== 'number') return null
    const P = s.points as Vec[], a = P[0], b = P[P.length - 1]
    const h = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]), ax = h ? 0 : 1, cr = h ? 1 : 0
    const lo = Math.min(...P.map((p) => p[ax])), hi = Math.max(...P.map((p) => p[ax]))
    return { h, lo, hi, at: P.reduce((m, p) => m + p[cr], 0) / P.length, t: s.thickness }
  }
  const info = stems.map(lay)
  const k = stems.map(() => 1)
  for (let i = 0; i < stems.length; i++) for (let j = i + 1; j < stems.length; j++) {
    const A = info[i], B = info[j], a = stems[i], b = stems[j]
    if (!A || !B || A.h !== B.h || jamoKey(a.tag) !== jamoKey(b.tag) || linkedPair(a, b)) continue
    if (Math.min(A.hi, B.hi) - Math.max(A.lo, B.lo) <= 0) continue
    const d = Math.abs(A.at - B.at), half = ((a.thickness as number) + (b.thickness as number)) / 2
    // 원래 틈이 최소 틈보다 좁았으면 그 원래 틈까지만(ㅐ 두 기둥 · 굵은 ㅌ처럼 원래 빽빽한 곳은 그대로)
    let g = gap
    const oa = orig?.find((x) => x.n === a.n), ob = orig?.find((x) => x.n === b.n)
    const OA = oa && lay(oa), OB = ob && lay(ob)
    if (OA && OB) g = Math.min(g, Math.abs(OA.at - OB.at) - (OA.t + OB.t) / 2)
    if (g <= 0.002 || half + g <= d) continue
    // 두 기둥 홀자(ㅐ ㅔ …): 기둥 두께는 지키고 사이 틈부터 얇은 틈까지 줄임, 그래도 모자라면 기둥을 75%까지만 가늘게
    const pillars = a.name === '기둥' && b.name === '기둥' && !A.h
    if (pillars) g = Math.min(g, Math.max(PILLAR_GAP, d - half))
    if (half + g <= d) continue
    const f = Math.max(PILLAR_KEEP, (d - g) / half)
    k[i] = Math.min(k[i], f); k[j] = Math.min(k[j], f)
  }
  // ㅎ 둘째 가로줄기 ↔ 동그라미처럼 가로줄기 바로 밑에 고리가 있으면, 가로줄기를 짧게 말고 가늘게(하니무스 12-15 「한 ㅎ 가로줄기가 짧아짐」)
  for (let i = 0; i < stems.length; i++) {
    const A = info[i], a = stems[i]
    if (!A || !A.h) continue
    for (const r of stems) {
      if (!r.closed || jamoKey(r.tag) !== jamoKey(a.tag)) continue
      const R = r.points as Vec[], rt = Math.max(...(r.thickness as number[])) / 2
      const top = Math.min(...R.map((p) => p[1])) - rt, x0 = Math.min(...R.map((p) => p[0])), x1 = Math.max(...R.map((p) => p[0]))
      if (A.at > top || Math.min(A.hi, x1) - Math.max(A.lo, x0) <= 0) continue
      let g = gap
      const oa = orig?.find((x) => x.n === a.n), or = orig?.find((x) => x.n === r.n)
      const OA = oa && lay(oa)
      if (OA && or?.closed) g = Math.min(g, Math.min(...(or.points as Vec[]).map((p) => p[1])) - Math.max(...(or.thickness as number[])) / 2 - (OA.at + OA.t / 2))
      const t = a.thickness as number * k[i]
      if (g <= 0.002 || A.at + t / 2 + g <= top) continue
      k[i] = Math.min(k[i], Math.max(PILLAR_KEEP, 2 * (top - g - A.at) / (a.thickness as number)))
    }
  }
  return stems.map((s, i) => k[i] < 1 ? { ...s, thickness: (s.thickness as number) * k[i] } as Stem : s)
}

export function minGapStems(stems: readonly Stem[], gap: number, round = false, opt: { within?: boolean; orig?: readonly Stem[] } = {}): { stems: Stem[]; cuts: [number, number, number][] } {
  const cuts: [number, number, number][] = []
  if (gap <= 0) return { stems: [...stems], cuts }
  const out = opt.within ? thinParallel([...stems], gap, opt.orig) : [...stems]
  const one = (s: Stem) => drawStems([s], { round }).ink
  // 같은 차례면 긴 줄기가 먼저(짧은 줄기가 양보) — 위의 ㅣ가 ㅜ 보 때문에 1/3 줄던 흠(하니무스 12-15 「틈 이슈」)
  const order = out.map((_, i) => i).sort((i, j) => rankOf(out[j].tag) - rankOf(out[i].tag) || lenOf(out[j].points as Vec[]) - lenOf(out[i].points as Vec[]) || out[i].n - out[j].n)
  const placed: { i: number; ink: MultiPolygon }[] = []
  const origInk = new Map<number, MultiPolygon>()
  const oInk = (n: number) => {
    if (!origInk.has(n)) { const o = opt.orig?.find((x) => x.n === n); origInk.set(n, o ? one(o) : []) }
    return origInk.get(n)!
  }
  /** 이 짝이 지킬 틈(0 = 안 건드림) */
  const limit = (a: Stem, b: Stem): number => {
    if (opt.within && jamoKey(a.tag) !== jamoKey(b.tag)) return 0
    if (linkedPair(a, b)) return 0
    if (!opt.orig) return gap
    const oa = oInk(a.n), ob = oInk(b.n)
    if (!oa.length || !ob.length) return gap
    if (tooClose(oa, ob, 0.004)) return 0
    let g = gap
    while (g > 0.002 && tooClose(oa, ob, g)) g /= 2
    return g > 0.002 ? g : 0
  }
  for (const i of order) {
    let s = out[i]
    let ink = one(s)
    const others = placed.map((p) => ({ ...p, g: limit(out[p.i], s) })).filter((p) => p.g > 0)
    const near = () => others.filter((p) => tooClose(p.ink, ink, p.g))
    let hit = near()
    if (hit.length && !s.closed) {
      const obst = union(hit[0].ink, ...hit.slice(1).map((h) => h.ink))
      const ob = boxOf(obst), oc: Vec = [(ob.x0 + ob.x1) / 2, (ob.y0 + ob.y1) / 2]
      const P = s.points as Vec[]
      const ends = (['head', 'tail'] as const).filter((e) => s.closed ? false : (s as OpenStem).rel[e] === null)
        .sort((x, y) => { const px = x === 'head' ? P[0] : P[P.length - 1], py = y === 'head' ? P[0] : P[P.length - 1]; return Math.hypot(px[0] - oc[0], px[1] - oc[1]) - Math.hypot(py[0] - oc[0], py[1] - oc[1]) })
      const total = lenOf(P)
      for (const e of ends) {
        const tryL = (L: number) => { const t = trimEnd(s as OpenStem, e, L); return { t, ink: one(t) } }
        // 한 자소 안에서는 끝만 조금(두께 1.5배까지) — 몸통 가운데가 가까운 것을 끝을 반 넘게 잘라 풀던 흠(하니무스 12-16 「ㅎ 둘째 가로줄기 짧아져」, 무게 중심 −60)
        const tt = (s as OpenStem).thickness
        const max = opt.within ? Math.min(total * 0.6, 1.5 * tt) : total * 0.6
        const far = tryL(max)
        if (others.some((p) => tooClose(p.ink, far.ink, p.g))) continue
        let lo = 0, hi = max
        for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2; const r = tryL(m); if (others.some((p) => tooClose(p.ink, r.ink, p.g))) lo = m; else hi = m }
        const r = tryL(hi)
        s = r.t; ink = r.ink
        break
      }
      out[i] = s
      hit = near()
    }
    // 줄여도 남는 곳: 앞 줄기에서 틈만큼 일자로 깎기
    for (const h of hit) cuts.push([out[h.i].n, s.n, h.g])
    placed.push({ i, ink })
  }
  return { stems: out, cuts }
}
