import type { BoxConfig, LayoutType, Part } from '../src/types'
import { SEAMS_OF, type Edge } from './gapDrag'
import { engineGapOf } from './moldGap'

/**
 * 이음 옮기기(합친 화면 설계, 하니무스 2026-12-03 23:38 「ㅇㅇ」 — 규칙 한 장: 프로젝트 파일 `board/lad/2026-12-03-2340_Fable_인상부위-합친화면-규칙한장.md`).
 * 사용자가 남기는 값은 짜임마다 숫자 둘뿐이다: 옆(x) · 위아래(y). 그 방향의 이음(자소끼리 마주 보는 틈)이 모두 같이 간다 — 틈 넓이는 그대로, 홀자 · 받침선의 자리만 바뀐다.
 * 틈 끌기 = 한 방향, 점 = 두 방향. 짜임별 예외(ㅗ 통째로 · ㅘ 통째로 · ㅏ 옆으로)는 이 한 규칙에서 나온다.
 * 틈 넓이는 보정 몫, 닿자 크기는 레일 몫이라 여기 없다. 멈춤은 그리기 전에 획 사이 거리로 센다(`clearanceOf` · `deficitOf`).
 */

export type Axis = 'x' | 'y'
/** 열쇠 = `shiftKey`. 값 = 처음 자리에서 옮긴 양(em, +는 오른쪽 · 아래). */
export type Shifts = Readonly<Record<string, number>>

/** 가 · 각의 닿자|홀자 세로 이음은 묶는다(거북이 400 여덟 뿌리 상관 0.80). */
const TIED_SIDE = new Set<LayoutType>(['choseong-jungseong-vertical', 'choseong-jungseong-vertical-jongseong'])
export const shiftKey = (layout: LayoutType, axis: Axis) => `${axis === 'x' && TIED_SIDE.has(layout) ? 'side' : layout}|${axis}`
export const shiftOf = (shifts: Shifts, layout: LayoutType, axis: Axis) => shifts[shiftKey(layout, axis)] ?? 0
/** 이 짜임에서 끌 수 있는 방향. */
export const axesOf = (layout: LayoutType): Axis[] => [...new Set((SEAMS_OF[layout]?.seams ?? []).map((seam) => seam.axis))]
export const isShifted = (shifts: Shifts, layout: LayoutType) => Math.abs(shiftOf(shifts, layout, 'x')) > 1e-9 || Math.abs(shiftOf(shifts, layout, 'y')) > 1e-9

function moveEdge(box: BoxConfig, edge: Edge, d: number): BoxConfig {
  if (edge === 'left') return { ...box, x: box.x + d, width: box.width - d }
  if (edge === 'right') return { ...box, width: box.width + d }
  if (edge === 'top') return { ...box, y: box.y + d, height: box.height - d }
  return { ...box, height: box.height + d }
}

/** 풀린 칸 → 이음을 옮긴 칸. 바깥 벽은 그대로, 이음 양쪽 자소가 나눠 가진다. */
export function shiftedBoxes(boxes: Partial<Record<Part, BoxConfig>>, layout: LayoutType, shifts: Shifts): Partial<Record<Part, BoxConfig>> {
  const def = SEAMS_OF[layout]
  const dx = shiftOf(shifts, layout, 'x'), dy = shiftOf(shifts, layout, 'y')
  if (!def || (!dx && !dy)) return boxes
  const out: Partial<Record<Part, BoxConfig>> = { ...boxes }
  const done = new Set<string>()
  for (const seam of def.seams) {
    const d = seam.axis === 'x' ? dx : dy
    if (!d) continue
    for (const face of [...seam.a, ...seam.b]) {
      const key = `${face.part}.${face.edge}`
      const box = out[face.part]
      if (done.has(key) || !box) continue
      done.add(key)
      out[face.part] = moveEdge(box, face.edge, d)
    }
  }
  // 섞임 + 받침: 세로 홀자 밑이 내려가면 위끝도 같이 내려간다(늘어나기만 하면 곁줄기가 덜 내려가 ㅜ에 닿는다 — 줙). 위로는 처음 자리(바깥 벽)를 안 넘는다.
  if (dy > 0 && out.JU_V && def.seams.some((seam) => seam.id === 'hV')) out.JU_V = moveEdge(out.JU_V, 'top', dy)
  return out
}

// ── 획 사이 거리(그리기 전에 센다) ──

type Pt = readonly [number, number]
/** 이보다 가까우면 붙어 있는 쌍(꺾임 · 이은 획). 그런 쌍은 틈 대신 벌어짐(`open`)으로 잰다. */
const TOUCHING = 0.004
/** 획 하나: 중심선(글자 칸 좌표) · 두께 · 앵커 자리(다리 = 앵커에서 앵커까지). */
export interface InkStroke { part: Part; points: readonly { x: number; y: number }[]; anchors?: ReadonlySet<number>; thickness: number; closed?: boolean; /** 열린 끝이 각진 끝(butt)이면 잉크가 끝점에서 멈춘다. 아니면 반 두께 더 나간다. */ butt?: boolean; /** 끝이 다른 자소에 닿아도 되는 줄기(꼭지 · 곁줄기 · ㄱ 내림). 첫닿자 ↔ 홀자 쌍에서만 본다. */ soft?: boolean }
interface Quad { leg: string; stroke: number; index: number; of: number; closed: boolean; thickness: number; pts: readonly [Pt, Pt, Pt, Pt]; min: Pt; max: Pt }

interface Leg { pts: Pt[]; thickness: number }
function quadsOf(strokes: readonly InkStroke[]): { quads: Quad[]; legs: Map<string, Leg> } {
  const out: Quad[] = []
  const legs = new Map<string, Leg>()
  strokes.forEach((stroke, s) => {
    const pts = stroke.closed ? [...stroke.points, stroke.points[0]] : stroke.points
    const h = stroke.thickness / 2
    const made: Omit<Quad, 'of'>[] = []
    let leg = 0
    for (let i = 0; i + 1 < pts.length; i++) {
      if (i > 0 && (stroke.anchors?.has(i) ?? true)) leg++
      let ax = pts[i].x, ay = pts[i].y, bx = pts[i + 1].x, by = pts[i + 1].y
      const len = Math.hypot(bx - ax, by - ay)
      if (len < 1e-9) continue
      const id = `${s}:${leg}`
      const own = legs.get(id) ?? { pts: [[ax, ay] as Pt], thickness: stroke.thickness }
      own.pts.push([bx, by])
      legs.set(id, own)
      const ux = (bx - ax) / len, uy = (by - ay) / len
      if (!stroke.closed && !stroke.butt) {
        if (i === 0) { ax -= ux * h; ay -= uy * h }
        if (i + 2 === pts.length) { bx += ux * h; by += uy * h }
      }
      const nx = -uy * h, ny = ux * h
      const q: [Pt, Pt, Pt, Pt] = [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]
      made.push({ leg: `${s}:${leg}`, stroke: s, index: leg, closed: !!stroke.closed, thickness: stroke.thickness, pts: q, min: [Math.min(...q.map((p) => p[0])), Math.min(...q.map((p) => p[1]))], max: [Math.max(...q.map((p) => p[0])), Math.max(...q.map((p) => p[1]))] })
    }
    for (const q of made) out.push({ ...q, of: leg + 1 })
  })
  return { quads: out, legs }
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
const crosses = (a: Pt, b: Pt, c: Pt, d: Pt) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0
function pointSeg(p: Pt, a: Pt, b: Pt): { d: number; at: Pt } {
  const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0
  const x = a[0] + vx * t, y = a[1] + vy * t
  return { d: Math.hypot(p[0] - x, p[1] - y), at: [(p[0] + x) / 2, (p[1] + y) / 2] }
}
const inside = (p: Pt, q: readonly Pt[]) => { let sign = 0; for (let i = 0; i < 4; i++) { const c = cross(q[i], q[(i + 1) % 4], p); if (Math.abs(c) < 1e-12) continue; if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c) } return true }
function quadGap(p: Quad, q: Quad): { d: number; at: Pt } {
  if (inside(p.pts[0], q.pts) || inside(q.pts[0], p.pts)) return { d: 0, at: p.pts[0] }
  let best = { d: Infinity, at: p.pts[0] as Pt }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const a = p.pts[i], b = p.pts[(i + 1) % 4], c = q.pts[j], d = q.pts[(j + 1) % 4]
    if (crosses(a, b, c, d)) return { d: 0, at: a }
    for (const got of [pointSeg(a, c, d), pointSeg(b, c, d), pointSeg(c, a, b), pointSeg(d, a, b)]) if (got.d < best.d) best = got
  }
  return best
}

/** `open`: 붙어 있는 다리 쌍(꺾임 · 이은 획)의 벌어짐 — 한 다리의 먼 끝에서 다른 다리까지 남은 잉크 틈. 닿자가 눌려 꺾임이 접히거나 곁줄기가 사라지는 것을 잡는다. */
export interface Clear { gap: number; open?: number; at: Pt; floor: number; parts: readonly [Part, Part]; /** 한 획의 중심선이 다른 획의 중심선을 가로지른다(끝이 상대 획 속을 지나 반대쪽으로 나옴). 처음부터 닿아 있던 쌍은 틈이 0이라 얼마나 파고들었는지 못 재므로 이것으로 막는다(머: 곁줄기가 ㅁ 벽을 뚫음). */ pierced?: boolean; /** 첫닿자 ↔ 홀자 쌍이고 한쪽이 닿아도 되는 줄기다. */ soft?: boolean }
/** 바닥: 값 하나이거나 쌍마다 다른 값. */
export type Floor = number | ((clear: Clear) => number)
const floorOf = (floor: Floor | undefined, clear: Clear) => (typeof floor === 'function' ? floor(clear) : floor ?? clear.floor)
const softOf = (a: InkStroke, b: InkStroke) => (a.soft || b.soft) && ((a.part === 'CH' && b.part === 'JU') || (a.part === 'JU' && b.part === 'CH')) || undefined
const toLine = (p: Pt, line: readonly Pt[]) => { let best = Infinity; for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, pointSeg(p, line[i], line[i + 1]).d); return best }
function openingOf(a: Leg, b: Leg): { d: number; at: Pt } {
  const far = (leg: Leg, other: Leg) => { const ends = [leg.pts[0], leg.pts[leg.pts.length - 1]].map((p) => ({ p, d: toLine(p, other.pts) })); return ends[0].d > ends[1].d ? ends[0] : ends[1] }
  const fa = far(a, b), fb = far(b, a), least = fa.d < fb.d ? fa : fb
  return { d: Math.max(0, least.d - (a.thickness + b.thickness) / 2), at: least.p }
}
/**
 * 다리 쌍마다 가장 좁은 잉크 틈(em). 다른 획끼리는 모두, 같은 획 안에서는 이웃하지 않은 다리끼리(ㄹ의 가로줄기 사이 · ㅇ 속).
 * 바닥은 엔진 틈 바닥 하나(`engineGapOf` — 자소 사이 · 자소 안 · 막힌 속 같은 값).
 */
export function clearanceOf(strokes: readonly InkStroke[]): Map<string, Clear> {
  const { quads, legs } = quadsOf(strokes)
  const out = new Map<string, Clear>()
  const joined = new Set<string>(), pierced = new Set<string>()
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  for (let i = 0; i < quads.length; i++) for (let j = i + 1; j < quads.length; j++) {
    const p = quads[i], q = quads[j]
    if (p.leg === q.leg) continue
    if (p.stroke === q.stroke) {
      const far = Math.abs(p.index - q.index)
      if (far < 2 || (p.closed && far === p.of - 1)) { joined.add(`${p.leg}|${q.leg}`); continue }
    }
    const key = `${p.leg}|${q.leg}`
    const had = out.get(key)
    if (p.stroke !== q.stroke && !pierced.has(key) && crosses(mid(p.pts[0], p.pts[3]), mid(p.pts[1], p.pts[2]), mid(q.pts[0], q.pts[3]), mid(q.pts[1], q.pts[2]))) pierced.add(key)
    const apart = Math.hypot(Math.max(0, p.min[0] - q.max[0], q.min[0] - p.max[0]), Math.max(0, p.min[1] - q.max[1], q.min[1] - p.max[1]))
    if (had && apart >= had.gap) continue
    const got = quadGap(p, q)
    if (!had || got.d < had.gap) out.set(key, { gap: got.d, at: got.at, floor: engineGapOf(Math.max(p.thickness, q.thickness)), parts: [strokes[p.stroke].part, strokes[q.stroke].part], soft: softOf(strokes[p.stroke], strokes[q.stroke]) })
  }
  for (const [key, clear] of out) if (clear.gap < TOUCHING) joined.add(key)
  for (const key of joined) {
    const [a, b] = key.split('|'), la = legs.get(a), lb = legs.get(b)
    if (!la || !lb) continue
    const open = openingOf(la, lb), had = out.get(key)
    out.set(key, { gap: had?.gap ?? 0, open: open.d, at: had && had.gap >= TOUCHING ? had.at : open.at, floor: engineGapOf(Math.max(la.thickness, lb.thickness)), parts: [strokes[Number(a.split(':')[0])].part, strokes[Number(b.split(':')[0])].part], soft: softOf(strokes[Number(a.split(':')[0])], strokes[Number(b.split(':')[0])]) })
  }
  for (const key of pierced) { const clear = out.get(key); if (clear) clear.pierced = true }
  return out
}


/** 뚫고 나온 쌍의 모자람(어떤 바닥보다 크게). */
const PIERCED = 1
/** 여유 = 지금 틈 − 지켜야 할 틈(min(바닥, 처음 틈)). 처음부터 붙은 쌍은 벌어짐으로 잰다. 잴 것이 없으면 null. */
function slackOf(clear: Clear, first: Clear | undefined, floor?: Floor): number | null {
  if (!first) return null
  if (clear.pierced && !first.pierced) return -PIERCED
  // 붙어 있던 쌍이 떨어졌으면(곁줄기가 다 줄어 기둥 밖으로) 벌어짐 0으로 친다.
  // 닿아도 되는 줄기가 처음부터 닿아 있다가 떨어지는 것은 괜찮다(ㄱ 내림 끝 ↔ 보).
  if (first.gap < TOUCHING && clear.soft && clear.open === undefined) return clear.gap
  if (first.gap < TOUCHING) return first.open === undefined ? null : (clear.open ?? 0) - Math.min(floorOf(floor, clear), first.open)
  return clear.gap - Math.min(floorOf(floor, clear), first.gap)
}

/**
 * 처음(`rest`)보다 나빠진 가장 큰 모자람: 쌍마다 지켜야 할 틈 = min(바닥, 처음 틈). 그보다 좁으면 모자란 만큼.
 * `floor`를 주면 엔진 바닥 대신 그 값(최소 틈 손잡이).
 */
export function deficitOf(now: ReadonlyMap<string, Clear>, rest: ReadonlyMap<string, Clear>, floor?: Floor, only?: (parts: readonly [Part, Part]) => boolean): { deficit: number; at: Pt | null; parts: readonly [Part, Part] | null } {
  let worst = 0, at: Pt | null = null, parts: readonly [Part, Part] | null = null
  for (const [key, clear] of now) {
    const first = rest.get(key)
    if (only && !only(clear.parts)) continue
    const got = slackOf(clear, first, floor)
    if (got !== null && -got > worst + 1e-9) { worst = -got; at = clear.at; parts = clear.parts }
  }
  // 붙어 있던 쌍이 아예 없어졌으면(다리 길이 0 — 곁줄기가 사라짐) 벌어짐 0으로 친다.
  for (const [key, first] of rest) {
    if (now.has(key) || first.gap >= TOUCHING || first.open === undefined || (only && !only(first.parts))) continue
    const need = Math.min(floorOf(floor, first), first.open)
    if (need > worst + 1e-9) { worst = need; at = first.at; parts = first.parts }
  }
  return { deficit: worst, at, parts }
}

/** 지금 가장 빠듯한 곳(여유 = 틈 − 지켜야 할 틈이 가장 작은 쌍). 멈췄을 때 「막은 곳」으로 보여 준다. */
export function tightestOf(now: ReadonlyMap<string, Clear>, rest: ReadonlyMap<string, Clear>, floor?: Floor, only?: (parts: readonly [Part, Part]) => boolean): { at: Pt; parts: readonly [Part, Part]; gap: number; room: number } | null {
  let best: { at: Pt; parts: readonly [Part, Part]; gap: number; room: number } | null = null, slack = Infinity
  for (const [key, clear] of now) {
    const first = rest.get(key)
    if (only && !only(clear.parts)) continue
    const room = slackOf(clear, first, floor)
    if (room !== null && room < slack) { slack = room; best = { at: clear.at, parts: clear.parts, gap: clear.gap, room } }
  }
  return best
}

/**
 * 끈 양을 「획이 닿으려는 순간」까지로 줄인다. 가로 · 세로를 따로(한 축이 막혀도 다른 축은 간다).
 * `deficit(shifts)` = 그 값으로 놓았을 때의 모자람. 시작보다 나빠지지 않는 가장 먼 곳까지 간다.
 */
/** 막히는 곳을 찾는 걸음(em). 엔진 틈 바닥보다 작게 — 한 걸음에 바닥을 건너뛰지 않는다. */
const STEP = 0.02
export function clampShift(start: Shifts, layout: LayoutType, want: Partial<Record<Axis, number>>, deficit: (shifts: Shifts) => number, opts?: { /** 넘으면 안 되는 모자람(안 주면 출발 자리의 모자람). 끄는 동안 걸음마다 다시 재면 조금씩 밀리므로 잡은 순간의 값을 준다. */ base?: number; /** 막힌 곳을 좁혀 찾는 횟수(기본 8). */ fine?: number }): { shifts: Shifts; stopped: Axis | null } {
  const base = (opts?.base ?? deficit(start)) + 1e-6
  let now: Shifts = start, stopped: Axis | null = null
  for (const axis of ['x', 'y'] as const) {
    const d = want[axis]
    if (!d) continue
    const key = shiftKey(layout, axis)
    const at = (t: number): Shifts => ({ ...now, [key]: (start[key] ?? 0) + d * t })
    // 가는 길을 잘게 나눠 처음 막히는 곳을 찾는다 — 모자람은 한쪽으로만 커지지 않는다(곁줄기가 다 줄면 쌍이 사라져 다시 0이 된다). 끝만 보면 그 너머로 건너뛴다.
    const steps = Math.max(1, Math.min(32, Math.ceil(Math.abs(d) / STEP)))
    let lo = 0, hi = 0
    for (let i = 1; i <= steps; i++) { if (deficit(at(i / steps)) <= base) lo = i / steps; else { hi = i / steps; break } }
    if (!hi) { now = at(1); continue }
    for (let i = 0; i < (opts?.fine ?? 8); i++) { const mid = (lo + hi) / 2; if (deficit(at(mid)) <= base) lo = mid; else hi = mid }
    now = at(lo)
    stopped = axis
  }
  return { shifts: now, stopped }
}
