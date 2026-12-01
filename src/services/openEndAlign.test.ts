import { describe, expect, it } from 'vitest'
import type { ResolvedCenterlinePrimitive, ResolvedStrokeInkSource, StrokeDataV2 } from '../types'
import { alignOpenEnds } from './openEndAlign'

/** ㄹ 꼴 중심선 하나: 위 가로(왼 → 오른) → 아래 → 왼 → 아래 → 오른. 시작점 x와 가운데 왼 꺾임 x가 같다. 칸 = 글자 칸 그대로. */
const rieul = (cap: 'butt' | 'round' = 'butt', closed = false): ResolvedCenterlinePrimitive<ResolvedStrokeInkSource> => ({
  kind: 'centerline', coordinateSpace: 'stroke-local-with-glyph-box', id: 'r',
  source: { kind: 'stroke', glyphId: '로', part: 'CH', channel: 'strokes', jamoId: 'ㄹ', strokeId: 's1' },
  stroke: { id: 's1', closed, thickness: 0.06, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.45 }, { x: 0.2, y: 0.45 }, { x: 0.2, y: 0.7 }, { x: 0.8, y: 0.7 }] } as StrokeDataV2,
  box: { x: 0, y: 0, width: 1, height: 1 }, weightMultiplier: 1, effectiveLinecap: cap, effectiveLinejoin: 'miter',
})

describe('끝 맞추기(ㄹ · ㅌ 열린 끝 = 꺾임 바깥선)', () => {
  it('ㄹ 시작 끝은 가운데 왼 꺾임 바깥선까지, 맺음 끝은 가운데 오른 꺾임 바깥선까지 늘어난다', () => {
    const [out] = alignOpenEnds([rieul()])
    const p = out.stroke.points
    expect(p[0].x).toBeCloseTo(0.2 - 0.03, 9)
    expect(p[0].y).toBe(0.2)
    expect(p[5].x).toBeCloseTo(0.8 + 0.03, 9)
    // 꺾임 점은 그대로.
    expect(p.slice(1, 5)).toEqual(rieul().stroke.points.slice(1, 5))
  })
  it('둥근 끝 · 닫힌 획 · 같은 줄 꺾임이 없는 획은 그대로', () => {
    for (const primitive of [rieul('round'), rieul('butt', true)]) expect(alignOpenEnds([primitive])[0]).toBe(primitive)
    const lone = { ...rieul(), stroke: { ...rieul().stroke, points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }] } }
    expect(alignOpenEnds([lone])[0]).toBe(lone)
  })
  it('세로줄기 배율이 있으면 가로 끝은 세로 토막 두께의 절반만큼', () => {
    const [out] = alignOpenEnds([rieul()], { mode: 'brush', brush: { tip: 'round', aspectRatio: 1, angle: 0 }, stemScale: 1.2 } as never)
    expect(out.stroke.points[0].x).toBeCloseTo(0.2 - 0.03 * 1.2, 9)
  })
  it('다른 획에 닿은 끝(ㅋ 가운데 가로가 기둥에 닿음)은 이음이라 그대로', () => {
    // ㅋ 꼴: 위 가로 → 오른 기둥(꺾임 0.8, 0.2). 가운데 가로 끝 0.8은 꺾임과 같은 줄이지만 기둥 위에 있다.
    const kieuk = { ...rieul(), id: 'k1', stroke: { ...rieul().stroke, id: 'k1', points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }] } }
    const bar = { ...rieul(), id: 'k2', stroke: { ...rieul().stroke, id: 'k2', points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] } }
    expect(alignOpenEnds([kieuk, bar])[1]).toBe(bar)
  })
})
