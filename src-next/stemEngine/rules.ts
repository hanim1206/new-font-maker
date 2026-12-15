import type { Stem } from './types'

/**
 * 휨을 입힌 뒤 지키는 기본 규칙(줄기 시험판 · 엔진 2, 하니무스 12-15 「지금은 자동으로 보정해서」).
 *
 * - 닿자가 홀자를 넘지 않는다, 가로줄기가 닿지 않은 세로줄기를 넘지 않는다(「에」 곁줄기 ↔ 둘째 기둥) —
 *   둘 다 「서로 이어지지 않은 두 줄기 사이 틈이 휨 때문에 좁아지면 안 된다」로 본다.
 * - 뼈대(평균 글자)에서 두 줄기 잉크 틈 g0을 재고, 휜 뒤 틈이 min(g0, GAP_MIN)보다 좁아지면
 *   두 줄기의 휨을 같은 몫 k(0~1)만큼만 남긴다(k는 반 가르기로 가장 크게). 줄기 끝은 휨에서 안 움직이므로 이음은 그대로다.
 * - 뼈대에서 이미 붙어 있던 두 줄기(g0 ≤ 0)는 안 본다 — 본문 고딕이 일부러 붙인 곳이다.
 * - 사전 · 켜고 끄기는 나중(하니무스 「나중에 정했으면」). 지금은 늘 켠다.
 */

/** 휜 뒤에도 남길 틈(em). 20u — 400 굵기 닿자 ↔ 홀자 틈 가운데의 약 절반 [임시] */
export const GAP_MIN = 0.02

type Vec = [number, number]

function segDist(p: Vec, a: Vec, b: Vec): number {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l = dx * dx + dy * dy
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

function segs(s: Stem): [Vec, Vec][] {
  const P = s.points as Vec[]
  const out: [Vec, Vec][] = []
  for (let i = 0; i < P.length - 1; i++) out.push([P[i], P[i + 1]])
  if (s.closed && P.length > 2) out.push([P[P.length - 1], P[0]])
  return out
}

/** 줄기 바깥 반 두께(고리는 가장 두꺼운 곳) */
function halfOf(s: Stem): number {
  if (!s.closed) return s.thickness / 2
  const t = s.ring ? Math.max(s.ring.tx, s.ring.ty) : Math.max(...s.thickness)
  return t / 2
}

/** 두 줄기 잉크 사이 틈(중심선 거리 − 반 두께 둘). 음수 = 겹침 */
export function inkGap(a: Stem, b: Stem): number {
  let d = Infinity
  const sa = segs(a), sb = segs(b)
  for (const p of a.points as Vec[]) for (const [q, r] of sb) d = Math.min(d, segDist(p, q, r))
  for (const p of b.points as Vec[]) for (const [q, r] of sa) d = Math.min(d, segDist(p, q, r))
  return d - halfOf(a) - halfOf(b)
}

const linked = (a: Stem, b: Stem) =>
  (!a.closed && (a.rel.head === b.n || a.rel.tail === b.n)) || (!b.closed && (b.rel.head === a.n || b.rel.tail === a.n))

function blend(base: Stem, bent: Stem, k: number): Stem {
  if (k >= 1) return bent
  return { ...bent, points: bent.points.map((p, i) => [base.points[i][0] + (p[0] - base.points[i][0]) * k, base.points[i][1] + (p[1] - base.points[i][1]) * k] as Vec) } as Stem
}

/**
 * base = 휨 전 뼈대, bent = bendStems 결과(같은 차례 · 같은 점 수). 고친 목록과 고친 줄기 번호를 낸다.
 */
export function keepApart(base: readonly Stem[], bent: readonly Stem[], gapMin = GAP_MIN): { stems: Stem[]; fixed: number[] } {
  const keep = bent.map(() => 1)
  for (let i = 0; i < base.length; i++) for (let j = i + 1; j < base.length; j++) {
    const a0 = base[i], b0 = base[j]
    if (bent[i] === a0 && bent[j] === b0) continue
    if (linked(a0, b0)) continue
    const g0 = inkGap(a0, b0)
    if (g0 <= 0) continue
    const need = Math.min(g0, gapMin)
    const ok = (k: number) => inkGap(blend(a0, bent[i], Math.min(keep[i], k)), blend(b0, bent[j], Math.min(keep[j], k))) >= need - 1e-9
    if (ok(1)) continue
    let lo = 0, hi = 1
    for (let step = 0; step < 10; step++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m }
    keep[i] = Math.min(keep[i], lo)
    keep[j] = Math.min(keep[j], lo)
  }
  // 이어진 줄기(이음 · 닿음)는 같은 몫으로: 따로 줄이면 닿은 끝이 떨어진다
  for (let pass = 0; pass < base.length; pass++) {
    let changed = false
    for (let i = 0; i < base.length; i++) for (let j = 0; j < base.length; j++) {
      if (i !== j && keep[j] < keep[i] && linked(base[i], base[j])) { keep[i] = keep[j]; changed = true }
    }
    if (!changed) break
  }
  const fixed: number[] = []
  const stems = bent.map((s, i) => {
    if (keep[i] >= 1) return s
    fixed.push(s.n)
    return blend(base[i], s, keep[i])
  })
  return { stems, fixed }
}
