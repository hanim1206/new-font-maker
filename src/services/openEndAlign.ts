import type { AnchorPoint, BoxConfig, ResolvedCenterlinePrimitive, ResolvedStrokeInkSource, StrokeRenderStyle } from '../types'
import { contrastWidthOf, stemScaleWidthOf } from './flatStrokeGeometry'
import { contrastOf, hasRoundness, stemScaleOf } from './strokeRenderGeometry'

/**
 * 끝 맞추기(하니무스 2026-12-01 「ㄹ 꺾임이 시작획보다 바깥으로 빠짐」, 틈 놀이판 「당연넣어」. 고양이 판 `engine-board/render.ts` `draw` 「끝 맞추기」와 같은 규칙).
 * 각진 끝(butt)은 중심선 끝에서 끊기고 꺾임은 두께 절반만큼 바깥으로 나가서, ㄹ · ㅌ처럼 열린 끝과 꺾임이 같은 줄에 있으면 끝이 안쪽으로 들어가 보였다.
 *
 * 1. 자소마다 중심선 꺾임 점(가로 · 세로 토막이 만나는 점, 곡선 손잡이 없는 점)을 모은다.
 * 2. 열린 획(닫힌 획 빼고) 끝을 하나씩 본다. 끝 토막이 가로(|dy| < 0.2|dx|)면 같은 자소에 x가 `SAME_LINE` 안에서 같고 y는 다른 꺾임이 있나 본다. 세로면 x · y를 바꿔 본다.
 * 3. 있으면 그 끝을 획 방향 바깥으로, 그 꺾임의 바깥선(꺾임 중심 ± 맞선 토막 두께의 절반)까지 늘린다.
 * 0.2 · 0.006em은 임시 값(고양이 판과 같음). 둥근 · 네모 끝은 이미 두께 절반만큼 나가 있어 손 안 댄다. 납작 · 네모 붓촉도 붓촉이 끝을 만들어서 뺀다.
 */
export const END_AXIS_SLOPE = 0.2
export const SAME_LINE = 0.006

type Primitive = ResolvedCenterlinePrimitive<ResolvedStrokeInkSource>
interface Corner { x: number; y: number; /** 꺾임에서 세로 토막 두께의 절반(가로 끝이 맞출 바깥선) · 가로 토막 두께의 절반(세로 끝이 맞출 바깥선). em. */ halfV: number; halfH: number }

const emOf = (box: Readonly<BoxConfig>, point: { x: number; y: number }) => ({ x: box.x + point.x * box.width, y: box.y + point.y * box.height })

/** 가로 · 세로 토막 두께 배율. 면 그리기(`centerlineInkGroups`)와 같은 분기: 둥글기 · 대비 · 세로줄기 배율이 있을 때만 방향마다 다르다. */
function widthFactorsOf(style: StrokeRenderStyle | undefined): { v: number; h: number } {
  if (!style || !hasRoundness(style)) return { v: 1, h: 1 }
  const contrast = contrastOf(style), stem = stemScaleOf(style)
  const byContrast = contrastWidthOf(contrast), byStem = stemScaleWidthOf(stem)
  const at = (direction: { x: number; y: number }) => byContrast(direction, false) * byStem(direction, false)
  return { v: at({ x: 0, y: 1 }), h: at({ x: 1, y: 0 }) }
}

/** 한 글자의 중심선 묶음에 끝 맞추기를 입힌다. 바뀐 것이 없으면 받은 배열 그대로. */
export function alignOpenEnds(primitives: Primitive[], strokeStyle?: StrokeRenderStyle): Primitive[] {
  if (strokeStyle?.mode === 'brush' && strokeStyle.brush.tip !== 'round') return primitives
  const factor = widthFactorsOf(strokeStyle)
  // 둥글기 · 대비 · 세로줄기 배율이 있으면 면 그리기가 끝 모양과 상관없이 각진 끝으로 긋는다(`centerlineInkGroups`).
  const allButt = hasRoundness(strokeStyle)
  // 자소마다(부위 + 자모) 꺾임 점.
  const keyOf = (primitive: Primitive) => `${primitive.source.part}|${primitive.source.jamoId}`
  const corners = new Map<string, Corner[]>()
  // 자소마다 다른 획의 토막(앵커끼리 곧은 줄로 본다)과 두께 절반. 끝이 여기 닿아 있으면 이음(ㅋ · ㅌ 가운데 가로)이라 열린 끝이 아니다.
  const segments = new Map<string, { owner: Primitive; a: { x: number; y: number }; b: { x: number; y: number }; half: number }[]>()
  for (const primitive of primitives) {
    const em = primitive.stroke.points.map((point) => emOf(primitive.box, point))
    const half = primitive.stroke.thickness * primitive.weightMultiplier / 2
    const list = segments.get(keyOf(primitive)) ?? []
    for (let j = 1; j < em.length; j++) list.push({ owner: primitive, a: em[j - 1], b: em[j], half })
    if (primitive.stroke.closed && em.length > 2) list.push({ owner: primitive, a: em[em.length - 1], b: em[0], half })
    segments.set(keyOf(primitive), list)
  }
  const touchesOther = (primitive: Primitive, p: { x: number; y: number }) => (segments.get(keyOf(primitive)) ?? []).some(({ owner, a, b, half }) => {
    if (owner === primitive) return false
    const vx = b.x - a.x, vy = b.y - a.y, length2 = vx * vx + vy * vy
    const t = length2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / length2))
    return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy)) <= half + 1e-6
  })
  for (const primitive of primitives) {
    const points = primitive.stroke.points
    const half = primitive.stroke.thickness * primitive.weightMultiplier / 2
    const list = corners.get(keyOf(primitive)) ?? []
    for (let j = 1; j < points.length - 1; j++) {
      const b = points[j]
      if (b.handleIn || b.handleOut) continue
      const a = emOf(primitive.box, points[j - 1]), c = emOf(primitive.box, points[j + 1]), m = emOf(primitive.box, b)
      const h1 = Math.abs(m.y - a.y) < Math.abs(m.x - a.x), h2 = Math.abs(c.y - m.y) < Math.abs(c.x - m.x)
      if (h1 !== h2) list.push({ x: m.x, y: m.y, halfV: half * factor.v, halfH: half * factor.h })
    }
    corners.set(keyOf(primitive), list)
  }
  let changed = false
  const out = primitives.map((primitive) => {
    const points = primitive.stroke.points
    const list = corners.get(keyOf(primitive)) ?? []
    if (primitive.stroke.closed || points.length < 2 || list.length === 0 || (primitive.effectiveLinecap !== 'butt' && !allButt)) return primitive
    const box = primitive.box
    if (box.width <= 1e-9 || box.height <= 1e-9) return primitive
    let next: AnchorPoint[] | null = null
    for (const [j, k] of [[0, 1], [points.length - 1, points.length - 2]] as const) {
      const end = points[j]
      if (end.handleIn || end.handleOut) continue
      const a = emOf(box, end), b = emOf(box, points[k])
      const dx = a.x - b.x, dy = a.y - b.y, length = Math.hypot(dx, dy)
      if (length < 1e-6) continue
      const horizontal = Math.abs(dy) < END_AXIS_SLOPE * Math.abs(dx), vertical = Math.abs(dx) < END_AXIS_SLOPE * Math.abs(dy)
      if (!horizontal && !vertical) continue
      if (touchesOther(primitive, a)) continue
      const corner = list.find((c) => horizontal
        ? Math.abs(c.x - a.x) < SAME_LINE && Math.abs(c.y - a.y) > SAME_LINE
        : Math.abs(c.y - a.y) < SAME_LINE && Math.abs(c.x - a.x) > SAME_LINE)
      if (!corner) continue
      // 끝을 꺾임 바깥선(꺾임 중심 ± 맞선 토막 두께 절반)에 맞춘다. 끝이 꺾임 중심과 조금 어긋나 있어도(0.006em 안) 바깥선을 넘지 않게
      // 끝에서 「얼마나」가 아니라 「어디까지」로 잰다(늘리는 양은 두께 절반을 넘지 않음). 이미 바깥선 밖이면 손 안 댄다.
      const sign = horizontal ? Math.sign(dx) : Math.sign(dy)
      const half = horizontal ? corner.halfV : corner.halfH
      const at = horizontal ? a.x : a.y
      // 바깥선은 꺾임 쪽과 끝 쪽 중 안쪽 것. 꺾임 토막이 비스듬하면(ㅋ) 꺾임 바깥선이 끝 자리 바깥선보다 멀어 삐져나온다.
      const target = sign > 0 ? Math.min((horizontal ? corner.x : corner.y) + half, at + half) : Math.max((horizontal ? corner.x : corner.y) - half, at - half)
      const by = (target - at) * sign
      if (by <= 1e-9) continue
      next ??= points.map((point) => ({ ...point }))
      next[j] = horizontal ? { ...next[j], x: end.x + sign * by / box.width } : { ...next[j], y: end.y + sign * by / box.height }
    }
    if (!next) return primitive
    changed = true
    return { ...primitive, stroke: { ...primitive.stroke, points: next } }
  })
  return changed ? out : primitives
}
