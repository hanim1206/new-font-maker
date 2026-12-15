import type { OpenStem, RingStem, Stem } from './types'

/**
 * 그은 줄기 여섯의 휨을 뼈대 줄기에 입힌다(줄기 시험판, 엔진 2).
 *
 * - 입력은 긋기 판이 내는 모양 그대로: 곧은 줄기는 축 방향 몫 `t`(0→1)와 옆 어긋남 `r`(그은 길이에 견준 값),
 *   동그라미는 그은 범위를 0–1로 편 닫힌 점.
 * - 곧은 줄기는 「휨」만 옮긴다. 시작 → 끝을 잇는 곧은 몫은 빼므로 줄기 끝 자리는 그대로다
 *   (끝이 다른 줄기에 닿아 있어서, 끝을 옮기면 닿음이 깨진다).
 * - 동그라미는 가운데에서 본 반지름의 들쭉날쭉을 고리 점에 곱한다(평균 반지름 = 1, 0.85~1.15로 자름).
 * - 어느 줄기에 입히나: 모든 줄기(하니무스 12-15 댓글 「모든 획에 반영된 건 아닌 것 같은데」).
 *   삐침 → 그은 대각선, 내림 → 그 거울, 둥근줄기 → 동그라미. 나머지는 방향 · 길이로 고른다:
 *   세로로 서면 기둥(길면) · 짧은기둥(짧으면), 가로로 누우면 보(길면) · 곁줄기(짧으면).
 *   닿자 가로줄기 · 세로줄기 · 걸침 · 꼭지 · 덧줄기도 여기에 든다.
 */

export type BendKind = 'vertical' | 'shortVertical' | 'horizontal' | 'longHorizontal' | 'diagonal' | 'circle'

interface RelPoint { t: number; r: number; handleIn?: { t: number; r: number }; handleOut?: { t: number; r: number } }
interface LoopPoint { x: number; y: number; handleIn?: { x: number; y: number }; handleOut?: { x: number; y: number } }

export interface DrawnBend {
  /** 곧은 줄기: 그은 모양(머리 → 맺음) */
  shape?: RelPoint[]
  /** 동그라미: 0–1로 편 닫힌 점 */
  loop?: LoopPoint[]
}

export type DrawnBends = Partial<Record<BendKind, DrawnBend>>

/** 줄기 사전 이름 → 그은 줄기 종류. 내림은 삐침을 좌우로 뒤집어 쓴다 */
export const BEND_OF: Readonly<Record<string, { kind: BendKind; mirror?: boolean }>> = {
  기둥: { kind: 'vertical' },
  짧은기둥: { kind: 'shortVertical' },
  곁줄기: { kind: 'horizontal' },
  보: { kind: 'longHorizontal' },
  삐침: { kind: 'diagonal' },
  내림: { kind: 'diagonal', mirror: true },
  둥근줄기: { kind: 'circle' },
}

/** 길다 · 짧다를 가르는 길이(em). 평균 글자 기둥은 0.6 안팎, 곁줄기 · 꼭지는 0.1~0.2 */
const LONG = 0.35

/** 줄기 하나에 어느 그은 줄기를 입히나 */
export function kindOf(stem: Stem): { kind: BendKind; mirror?: boolean } {
  if (stem.closed) return { kind: 'circle' }
  const named = BEND_OF[stem.name]
  if (named && (named.kind === 'diagonal' || named.kind === 'circle')) return named
  const a = stem.points[0], b = stem.points[stem.points.length - 1]
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1])
  const long = Math.hypot(dx, dy) > LONG
  if (dy >= dx) return { kind: long ? 'vertical' : 'shortVertical' }
  return { kind: long ? 'longHorizontal' : 'horizontal' }
}

const RING_LIMIT: [number, number] = [0.85, 1.15]
const SAMPLES = 48

type Vec = [number, number]

function cubic(a: number, b: number, c: number, d: number, u: number): number {
  const v = 1 - u
  return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d
}

/** 그은 모양을 촘촘한 (t, r) 꺾은선으로 편다(앵커 사이는 손잡이 3차 곡선) */
function sampleShape(shape: RelPoint[]): Vec[] {
  const out: Vec[] = []
  for (let i = 0; i < shape.length - 1; i++) {
    const a = shape[i], b = shape[i + 1]
    const h1 = a.handleOut ?? a, h2 = b.handleIn ?? b
    for (let k = 0; k < SAMPLES; k++) {
      const u = k / SAMPLES
      out.push([cubic(a.t, h1.t, h2.t, b.t, u), cubic(a.r, h1.r, h2.r, b.r, u)])
    }
  }
  const last = shape[shape.length - 1]
  out.push([last.t, last.r])
  return out
}

/** t에서의 휨(곧은 몫을 뺀 옆 어긋남) */
function bendAt(line: Vec[], t: number): number {
  const r1 = line[line.length - 1][1]
  let r = line[0][1]
  if (t <= line[0][0]) r = line[0][1]
  else if (t >= line[line.length - 1][0]) r = r1
  else {
    for (let i = 0; i < line.length - 1; i++) {
      const [ta, ra] = line[i], [tb, rb] = line[i + 1]
      if ((t - ta) * (t - tb) <= 0 && tb !== ta) { r = ra + (rb - ra) * (t - ta) / (tb - ta); break }
    }
  }
  return r - r1 * t
}

/** 이어진 끝 가까이에서 휨을 0으로 부드럽게 줄이는 길이(줄기 길이에 견준 몫) */
const JOIN_RAMP = 0.25
const ease = (x: number) => (x >= 1 ? 1 : x <= 0 ? 0 : x * x * (3 - 2 * x))

function bendOpen(points: Vec[], shape: RelPoint[], mirror: boolean, joined: [boolean, boolean] = [false, false]): Vec[] {
  const a = points[0], b = points[points.length - 1]
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  if (len < 1e-6 || shape.length < 2) return points
  const ax: Vec = [dx / len, dy / len]
  // 긋기 판과 같은 법선 (축 y, −축 x): 세로 줄기면 r > 0이 화면 오른쪽
  const nx: Vec = [ax[1], -ax[0]]
  const line = sampleShape(shape)
  const sign = mirror ? -1 : 1
  return points.map((p) => {
    const t = ((p[0] - a[0]) * ax[0] + (p[1] - a[1]) * ax[1]) / len
    const tc = Math.min(1, Math.max(0, t))
    // 다른 줄기와 이어진 끝은 끝 방향을 뼈대 그대로 두어 꺾임 · 이음이 꺾이지 않게(휨은 가운데에만)
    const w = (joined[0] ? ease(tc / JOIN_RAMP) : 1) * (joined[1] ? ease((1 - tc) / JOIN_RAMP) : 1)
    const off = sign * bendAt(line, tc) * len * w
    return [p[0] + nx[0] * off, p[1] + nx[1] * off]
  })
}

/** 그은 동그라미에서 각도마다 반지름 몫(평균 1) */
function loopRadius(loop: LoopPoint[]): (angle: number) => number {
  const pts: Vec[] = []
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length]
    const h1 = a.handleOut ?? a, h2 = b.handleIn ?? b
    for (let k = 0; k < SAMPLES; k++) {
      const u = k / SAMPLES
      pts.push([cubic(a.x, h1.x, h2.x, b.x, u), cubic(a.y, h1.y, h2.y, b.y, u)])
    }
  }
  const c: Vec = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
  const polar = pts.map((p) => [Math.atan2(p[1] - c[1], p[0] - c[0]), Math.hypot(p[0] - c[0], p[1] - c[1])] as Vec)
  const mean = polar.reduce((s, p) => s + p[1], 0) / polar.length || 1
  polar.sort((p, q) => p[0] - q[0])
  return (angle: number) => {
    let best = polar[0], d = Infinity
    for (const p of polar) {
      const e = Math.abs(Math.atan2(Math.sin(angle - p[0]), Math.cos(angle - p[0])))
      if (e < d) { d = e; best = p }
    }
    return Math.min(RING_LIMIT[1], Math.max(RING_LIMIT[0], best[1] / mean))
  }
}

function bendRing(stem: RingStem, loop: LoopPoint[]): RingStem {
  if (loop.length < 3) return stem
  const pts = stem.points
  const c: Vec = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const rx = (Math.max(...xs) - Math.min(...xs)) / 2 || 1, ry = (Math.max(...ys) - Math.min(...ys)) / 2 || 1
  const radius = loopRadius(loop)
  return {
    ...stem,
    points: pts.map((p) => {
      // 납작한 고리도 그은 동그라미의 같은 자리를 보게, 각도는 고리를 동그랗게 편 뒤 잰다
      const k = radius(Math.atan2((p[1] - c[1]) / ry, (p[0] - c[0]) / rx))
      return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k]
    }),
  }
}

/** 휜 줄기 위에서 점 p에 가장 가까운 자리가 얼마나 옮겨졌나 */
function shiftNear(before: Vec[], after: Vec[], p: Vec): Vec {
  let best = 0, d = Infinity
  for (let i = 0; i < before.length; i++) {
    const e = Math.hypot(before[i][0] - p[0], before[i][1] - p[1])
    if (e < d) { d = e; best = i }
  }
  return [after[best][0] - before[best][0], after[best][1] - before[best][1]]
}

/**
 * 뼈대 줄기 + 그은 휨 → 새 줄기 목록(입력은 안 바꿈).
 * 휜 줄기에 끝이 닿아 있던 줄기(곁줄기 · 짧은기둥 …)는 제 휨을 입은 뒤, 닿은 자리가 옮겨진 만큼 따라간다:
 * 다른 끝이 열려 있으면 통째로, 두 끝이 다 닿아 있으면 끝마다 따로 옮기고 사이는 고르게 잇는다.
 */
export function bendStems(stems: readonly Stem[], drawn: DrawnBends): Stem[] {
  const bent = bendOwn(stems, drawn)
  const byN = new Map(stems.map((stem, i) => [stem.n, i]))
  return bent.map((stem, i) => {
    if (stem.closed) return stem
    const orig = stems[i].points
    const end = (target: number | null, at: Vec): Vec | null => {
      const j = target == null ? undefined : byN.get(target)
      if (j === undefined || bent[j] === stems[j]) return null
      const d = shiftNear(stems[j].points, bent[j].points, at)
      return Math.hypot(d[0], d[1]) > 1e-9 ? d : null
    }
    const pts = stem.points
    const head = end(stem.rel.head, orig[0]), tail = end(stem.rel.tail, orig[orig.length - 1])
    if (!head && !tail) return stem
    const h = head ?? (stem.rel.head == null ? tail! : [0, 0])
    const t = tail ?? (stem.rel.tail == null ? head! : [0, 0])
    const last = pts.length - 1 || 1
    return { ...stem, points: pts.map((p, k) => {
      const u = k / last
      return [p[0] + h[0] * (1 - u) + t[0] * u, p[1] + h[1] * (1 - u) + t[1] * u] as Vec
    }) }
  })
}

/** 끝이 다른 줄기와 이어져 있나(제가 닿거나, 다른 줄기 끝이 제 끝 바로 옆에 와서 닿은 모서리) */
function joinedEnds(stem: OpenStem, stems: readonly Stem[]): [boolean, boolean] {
  const P = stem.points
  const out: [boolean, boolean] = [stem.rel.head != null, stem.rel.tail != null]
  const h = stem.thickness / 2
  for (const y of stems) {
    if (y === stem || y.closed) continue
    for (const [e, i] of [['head', 0], ['tail', y.points.length - 1]] as const) {
      if (y.rel[e] !== stem.n) continue
      const q = y.points[i]
      const reach = h + y.thickness / 2 + 0.01
      if (Math.hypot(q[0] - P[0][0], q[1] - P[0][1]) <= reach) out[0] = true
      if (Math.hypot(q[0] - P[P.length - 1][0], q[1] - P[P.length - 1][1]) <= reach) out[1] = true
    }
  }
  return out
}

function bendOwn(stems: readonly Stem[], drawn: DrawnBends): Stem[] {
  return stems.map((stem) => {
    const how = kindOf(stem)
    const bend = drawn[how.kind]
    if (!bend) return stem
    if (stem.closed) return bend.loop ? bendRing(stem, bend.loop) : stem
    if (!bend.shape) return stem
    // 긋기 판과 같은 방향(세로 · 대각선은 위 → 아래, 가로는 왼 → 오른)으로 맞춘 뒤 입힌다
    const a = stem.points[0], b = stem.points[stem.points.length - 1]
    const horizontal = how.kind === 'horizontal' || how.kind === 'longHorizontal'
    const flip = horizontal ? b[0] < a[0] : b[1] < a[1]
    const pts = flip ? [...stem.points].reverse() : stem.points
    const j = joinedEnds(stem, stems)
    const bent = bendOpen(pts, bend.shape, how.mirror === true, flip ? [j[1], j[0]] : j)
    return { ...stem, points: flip ? bent.reverse() : bent }
  })
}

/** 휨을 촘촘히 받게 열린 줄기 중심선을 고른 간격 점으로 다시 찍는다(꼴은 그대로). 고리는 그대로 */
export function densify(stems: readonly Stem[], step = 0.02): Stem[] {
  return stems.map((stem) => {
    if (stem.closed || stem.points.length < 2) return stem
    const P = stem.points
    const arc = [0]
    for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    const total = arc[arc.length - 1]
    const n = Math.max(P.length, Math.ceil(total / step) + 1)
    if (n === P.length || total <= 0) return stem
    const out: Vec[] = []
    let j = 0
    for (let k = 0; k < n; k++) {
      const s = (k / (n - 1)) * total
      while (j < P.length - 2 && arc[j + 1] < s) j++
      const f = arc[j + 1] > arc[j] ? (s - arc[j]) / (arc[j + 1] - arc[j]) : 0
      out.push([P[j][0] + (P[j + 1][0] - P[j][0]) * f, P[j][1] + (P[j + 1][1] - P[j][1]) * f])
    }
    return { ...stem, points: out }
  })
}
