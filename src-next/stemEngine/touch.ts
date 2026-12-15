import { inkGap } from './rules'
import type { Stem } from './types'

/**
 * 굵어져서 서로 안 이어진 두 줄기 외곽선이 틈보다 가까워질 때 푸는 법(줄기 시험판, 하니무스 12-15 아이디어).
 * - 'keep'   : 그대로(겹쳐도 둠)
 * - 'cut'    : 만나는 자리에 흰 선 — 앞선 줄기 잉크를 틈만큼 부풀려 뒤 줄기에서 깎는다(그리기에서, drawStems `cuts`)
 * - 'shorten': 뒤 줄기의 열린 끝을 틈이 날 때까지 줄인다(길이의 40%까지). 끝을 줄여도 안 되면(몸통끼리 붙음) 깎기로 넘긴다
 * 누가 비키나: 홀자 > 첫닿자 > 받침(닿자가 홀자를 넘지 않음), 같은 자리면 나중에 쓴 줄기(번호 큰 쪽)가 비킨다.
 */
export type TouchMode = 'keep' | 'cut' | 'shorten'

/** [앞선 줄기 번호, 비키는 줄기 번호, (있으면) 이 자리 틈] */
export type Cut = [number, number] | [number, number, number]

/** 앞에 오는(안 깎이는) 자소: 'vowel' = 홀자 > 첫닿자 > 받침, 'cons' = 첫닿자 > 받침 > 홀자(하니무스 12-15 「닿자가 앞인 경우도」) */
export type Front = 'vowel' | 'cons'
const rank = (tag: string, front: Front = 'vowel') => front === 'cons'
  ? (tag.startsWith('CH') ? 2 : tag.startsWith('JU') ? 0 : 1)
  : (tag.startsWith('JU') ? 2 : tag.startsWith('CH') ? 1 : 0)

const linked = (a: Stem, b: Stem) =>
  (!a.closed && (a.rel.head === b.n || a.rel.tail === b.n)) || (!b.closed && (b.rel.head === a.n || b.rel.tail === a.n))

/** 비키는 쪽이 뒤에 오게 두 줄기 차례를 정한다 */
function order(a: Stem, b: Stem, front: Front = 'vowel'): [Stem, Stem] {
  const ra = rank(a.tag, front), rb = rank(b.tag, front)
  if (ra !== rb) return ra > rb ? [a, b] : [b, a]
  return a.n < b.n ? [a, b] : [b, a]
}

const MAX_TRIM = 0.4

function trimmed(s: Stem, end: 'head' | 'tail', k: number): Stem {
  if (s.closed || k <= 0) return s
  const P = s.points
  const points = end === 'head' ? P.slice(k) : P.slice(0, P.length - k)
  const widths = s.widths && (end === 'head' ? s.widths.slice(k) : s.widths.slice(0, s.widths.length - k))
  return { ...s, points, ...(widths ? { widths } : {}), cap: end === 'head' ? [0, s.cap[1]] : [s.cap[0], 0] }
}

/** 한 끝을 줄여 틈을 내 본다. 된 줄기 또는 null */
function shortenEnd(lead: Stem, s: Stem, gap: number, all: readonly Stem[]): Stem | null {
  if (s.closed) return null
  const limit = Math.floor((s.points.length - 2) * MAX_TRIM)
  const P = s.points
  const near = (p: [number, number]) => Math.min(...lead.points.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])))
  // 앞선 줄기에 가까운 열린 끝부터
  // 다른 줄기가 와서 닿은 끝(모서리)은 줄이지 않는다
  const touched = (p: [number, number]) => all.some((y) => !y.closed && y !== s && (
    (y.rel.head === s.n && Math.hypot(y.points[0][0] - p[0], y.points[0][1] - p[1]) < 0.05) ||
    (y.rel.tail === s.n && Math.hypot(y.points[y.points.length - 1][0] - p[0], y.points[y.points.length - 1][1] - p[1]) < 0.05)))
  const ends = (['head', 'tail'] as const).filter((e) => s.rel[e] === null && !touched(e === 'head' ? P[0] : P[P.length - 1]))
    .sort((x, y) => near(x === 'head' ? P[0] : P[P.length - 1]) - near(y === 'head' ? P[0] : P[P.length - 1]))
  for (const end of ends) {
    for (let k = 1; k <= limit; k++) {
      const t = trimmed(s, end, k)
      if (inkGap(lead, t) >= gap) return t
    }
  }
  return null
}

export function resolveTouches(stems: readonly Stem[], gap: number, mode: TouchMode, front: Front = 'vowel'): { stems: Stem[]; cuts: Cut[] } {
  const out = [...stems]
  const cuts: Cut[] = []
  if (mode === 'keep') return { stems: out, cuts }
  const at = new Map(stems.map((s, i) => [s.n, i]))
  for (let i = 0; i < stems.length; i++) for (let j = i + 1; j < stems.length; j++) {
    if (linked(stems[i], stems[j])) continue
    const [lead0, back0] = order(out[i], out[j], front)
    if (inkGap(lead0, back0) >= gap) continue
    if (mode === 'shorten') {
      const t = shortenEnd(lead0, back0, gap, out)
      if (t) { out[at.get(back0.n)!] = t; continue }
    }
    cuts.push([lead0.n, back0.n])
  }
  return { stems: out, cuts }
}

/** 원래 디자인(ref)에서 붙어 있던 짝인가: 안 이어진 두 줄기 잉크 틈이 4u 아래 */
export const TOUCH0 = 0.004

/**
 * 최소 틈(하니무스 12-15 「진짜 닿을 만한 상황에서만」): 원래 디자인(ref)에서 떨어져 있던 안 이어진 두 줄기가
 * 굵기 · 레이아웃 · 휨 때문에 min(최소 틈, 원래 틈)보다 가까워졌을 때만, 비키는 줄기를 그 틈만큼 깎는다.
 * 원래 붙어 있던 짝(흰 선 몫) · 이어진 줄기(ㅐ 보와 기둥처럼 설계로 만나는 곳)는 건드리지 않는다.
 */
export function minGapCuts(stems: readonly Stem[], ref: readonly Stem[], minGap: number): Cut[] {
  if (minGap <= 0) return []
  const refOf = new Map(ref.map((s) => [s.n, s]))
  const cuts: Cut[] = []
  for (let i = 0; i < stems.length; i++) for (let j = i + 1; j < stems.length; j++) {
    const a = stems[i], b = stems[j]
    if (linked(a, b)) continue
    const ra = refOf.get(a.n), rb = refOf.get(b.n)
    const g0 = ra && rb ? inkGap(ra, rb) : Infinity
    if (g0 < TOUCH0) continue
    const want = Math.min(minGap, g0)
    if (inkGap(a, b) >= want - 0.0005) continue
    const [lead, back] = order(a, b)
    cuts.push([lead.n, back.n, want])
  }
  return cuts
}

/** 원래 붙어 있던 짝만 남긴다(흰 선은 원래 디자인에서 붙은 자소에만) */
export function originalTouches(cuts: readonly Cut[], ref: readonly Stem[]): Cut[] {
  const refOf = new Map(ref.map((s) => [s.n, s]))
  return cuts.filter(([a, b]) => { const ra = refOf.get(a), rb = refOf.get(b); return !!ra && !!rb && inkGap(ra, rb) < TOUCH0 })
}
