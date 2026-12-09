import { describe, expect, it } from 'vitest'
// 옛 기본 획(2026-02) 고정. ㄱ 직각 골격을 전제한 기하 테스트다.
import baseJamos from '../src/data/fixtures/baseJamosLegacy2026-02.json'
import type { JamoData, StrokeDataV2 } from '../src/types'
import { applyComponentPlacementProfile } from '../src/data/componentPlacementProfiles'
import { fitStrokesToBox, getJamoRenderBox, jamoInkEndReserve, measureJamoGeometry } from '../src/utils/jamoGeometry'

const jamos = baseJamos as unknown as {
  choseong: Record<string, JamoData>
  jungseong: Record<string, JamoData>
  jongseong: Record<string, JamoData>
}

describe('잉크 마스터 지오메트리', () => {
  it('세로획의 실제 잉크 비율을 획 두께까지 포함해 계산한다', () => {
    const strokes = jamos.jungseong['ㅣ'].strokes!
    const geometry = measureJamoGeometry(strokes)!
    expect(geometry.width).toBeCloseTo(0.07)
    expect(geometry.height).toBeCloseTo(1.07)
    expect(geometry.aspectRatio).toBeCloseTo(0.07 / 1.07)
  })

  it('곡선은 핸들 상자가 아니라 실제 베지어 곡선의 극값으로 측정한다', () => {
    const curve: StrokeDataV2 = {
      id: 'curve',
      closed: false,
      thickness: 0.1,
      points: [
        { x: 0, y: 0, handleOut: { x: 0, y: 1 } },
        { x: 1, y: 0, handleIn: { x: 1, y: 1 } },
      ],
    }
    const geometry = measureJamoGeometry([curve])!
    expect(geometry.centerlineBounds.maxY).toBeCloseTo(0.75)
  })

  it('직사각형 슬롯에서도 ㄱ의 원본 가로세로 비율을 유지한다', () => {
    const strokes = jamos.choseong['ㄱ'].strokes!
    const fitted = fitStrokesToBox(strokes, { x: 0.1, y: 0.1, width: 0.25, height: 0.7 })
    expect(fitted.width).toBeCloseTo(fitted.height)
    expect(fitted.width).toBeCloseTo(0.18)
  })

  it('기존 ㅏ는 좁은 슬롯의 세로 높이를 그대로 사용한다', () => {
    const jamo = jamos.jungseong['ㅏ']
    const target = { x: 0.68, y: 0.1, width: 0.18, height: 0.8 }
    expect(getJamoRenderBox(jamo, jamo.strokes!, target)).toEqual(target)
  })

  it('슬롯 밖 획은 고정폭 EM의 실제 잉크 경계 안에서만 뻗는다', () => {
    const source = jamos.jungseong['ㅏ']
    const jamo: JamoData = {
      ...source,
      strokes: source.strokes!.map((stroke) => stroke.id === 'ㅏ-2'
        ? { ...stroke, points: stroke.points.map((point, index) => index === stroke.points.length - 1 ? { ...point, x: 1.345 } : point) }
        : stroke),
    }
    const target = { x: 0.750625, y: 0.075, width: 0.174375, height: 0.85 }
    const fitted = getJamoRenderBox(jamo, jamo.strokes!, target)
    const geometry = measureJamoGeometry(jamo.strokes!)!
    const inkMin = fitted.x
      + geometry.centerlineBounds.minX * fitted.width
      - jamo.strokes![0].thickness / 2
    const inkMax = fitted.x
      + geometry.centerlineBounds.maxX * fitted.width
      + jamo.strokes![0].thickness / 2
    expect(fitted.width).toBeLessThanOrEqual(target.width)
    expect(inkMin).toBeGreaterThanOrEqual(0)
    expect(inkMax).toBeLessThanOrEqual(1)
  })

  it('왼쪽으로 조금 돌출된 ㅜ의 가로획을 점으로 축소하지 않는다', () => {
    const source = jamos.jungseong['ㅜ']
    const jamo: JamoData = {
      ...source,
      strokes: source.strokes!.map((stroke) => stroke.id === 'ㅜ-1'
        ? { ...stroke, points: [{ x: -.01, y: .125 }, { x: .99, y: .125 }] }
        : stroke),
    }
    const target = { x: .085, y: .375, width: .85, height: .25 }
    const fitted = getJamoRenderBox(jamo, jamo.strokes!, target, 1, { min: .075, max: .925 })
    expect(fitted.width).toBeGreaterThan(.7)
    expect(fitted.x + -.01 * fitted.width - .035).toBeGreaterThanOrEqual(.075 - .000001)
    expect(fitted.x + .99 * fitted.width + .035).toBeLessThanOrEqual(.925 + .000001)
  })

  it('잉크 정규화로 표시한 신규 마스터에만 균일 스케일을 적용한다', () => {
    const base = jamos.choseong['ㄱ']
    const jamo: JamoData = { ...base, geometryMode: 'ink-normalized' }
    const target = { x: 0.1, y: 0.1, width: 0.25, height: 0.7 }
    const fitted = getJamoRenderBox(jamo, jamo.strokes!, target)
    expect(fitted.width).toBeCloseTo(fitted.height)
    expect(fitted).not.toEqual(target)
  })
})

describe('조합 배치 프로필', () => {
  it('기존 ㅏ padding을 자모가 아닌 JU 레이아웃 영역에 동일하게 적용한다', () => {
    const boxes = applyComponentPlacementProfile(
      { JU: { x: 0.6, y: 0.1, width: 0.325, height: 0.8 } },
      'ㅏ',
    )
    expect(boxes.JU).toEqual({ x: 0.673125, y: 0.1, width: 0.251875, height: 0.8 })
  })
})

// #91 가로 잉크 한계 — 끝마다 비우는 양(안 가 = stroke-max, 나 = ink, 다 = butt-flat).
describe('가로 잉크 끝 비우기', () => {
  const box = { x: 0, y: 0, width: 1, height: 1 }
  const line = (linecap: StrokeDataV2['linecap'], from: [number, number], to: [number, number], thickness = 0.1): StrokeDataV2 => ({
    id: 'l', closed: false, thickness, linecap,
    points: [{ x: from[0], y: from[1] }, { x: to[0], y: to[1] }],
  })
  const jamo = { geometryMode: 'slot-normalized' } as unknown as JamoData

  it('옛 동작(stroke-max)은 늘 가장 굵은 획 두께의 반이다', () => {
    expect(jamoInkEndReserve([line('butt', [0.1, 0.5], [0.9, 0.5])], box, 1, { mode: 'stroke-max' })).toEqual({ left: 0.05, right: 0.05 })
  })

  it('기본은 안 나(ink): butt 가로 끝은 안 비운다', () => {
    const reserve = jamoInkEndReserve([line('butt', [0.1, 0.5], [0.9, 0.5])], box, 1)
    expect(reserve.left).toBeCloseTo(0); expect(reserve.right).toBeCloseTo(0)
  })

  it('butt 가로획 끝은 ink · butt-flat 둘 다 0', () => {
    const strokes = [line('butt', [0.1, 0.5], [0.9, 0.5])]
    const ink = jamoInkEndReserve(strokes, box, 1, { mode: 'ink' })
    expect(ink.left).toBeCloseTo(0); expect(ink.right).toBeCloseTo(0)
    expect(jamoInkEndReserve(strokes, box, 1, { mode: 'butt-flat' })).toEqual({ left: 0, right: 0 })
  })

  it('세로획은 ink도 두께의 반을 비운다(가로로 두께만큼 잉크가 있다)', () => {
    const strokes = [line('butt', [0.5, 0.1], [0.5, 0.9])]
    const ink = jamoInkEndReserve(strokes, box, 2, { mode: 'ink' })
    expect(ink.left).toBeCloseTo(0.1); expect(ink.right).toBeCloseTo(0.1)
    expect(jamoInkEndReserve(strokes, box, 2, { mode: 'butt-flat' })).toEqual({ left: 0.1, right: 0.1 })
  })

  it('round · square 가로 끝은 두께의 반만큼 나간다', () => {
    for (const cap of ['round', 'square'] as const) {
      const ink = jamoInkEndReserve([line(cap, [0.1, 0.5], [0.9, 0.5])], box, 1, { mode: 'ink' })
      expect(ink.left).toBeCloseTo(0.05); expect(ink.right).toBeCloseTo(0.05)
      expect(jamoInkEndReserve([line(cap, [0.1, 0.5], [0.9, 0.5])], box, 1, { mode: 'butt-flat' })).toEqual({ left: 0.05, right: 0.05 })
    }
  })

  it('획에 linecap이 없으면 globalLinecap을 따른다', () => {
    const strokes = [line(undefined, [0.1, 0.5], [0.9, 0.5])]
    expect(jamoInkEndReserve(strokes, box, 1, { mode: 'butt-flat', globalLinecap: 'butt' })).toEqual({ left: 0, right: 0 })
    expect(jamoInkEndReserve(strokes, box, 1, { mode: 'butt-flat', globalLinecap: 'round' })).toEqual({ left: 0.05, right: 0.05 })
  })

  it('한쪽 끝만 가로 butt면 그쪽만 0(ㅏ 곁줄기 꼴: 왼쪽 기둥, 오른쪽 butt 끝)', () => {
    const strokes = [line('butt', [0.3, 0.1], [0.3, 0.9]), line('butt', [0.3, 0.5], [0.8, 0.5])]
    const flat = jamoInkEndReserve(strokes, box, 1, { mode: 'butt-flat' })
    expect(flat).toEqual({ left: 0.05, right: 0 })
    const ink = jamoInkEndReserve(strokes, box, 1, { mode: 'ink' })
    expect(ink.left).toBeCloseTo(0.05); expect(ink.right).toBeCloseTo(0)
  })

  it('getJamoRenderBox 기본값은 안 나(ink)와 같다', () => {
    const strokes = [line('butt', [0, 0.5], [1, 0.5])]
    const target = { x: 0, y: 0, width: 1, height: 1 }
    expect(getJamoRenderBox(jamo, strokes, target, 2)).toEqual(getJamoRenderBox(jamo, strokes, target, 2, undefined, { mode: 'ink' }))
  })

  it('ink면 butt 가로획 가운데선이 칸 끝까지 간다(헛 비움 없음)', () => {
    const strokes = [line('butt', [0, 0.5], [1, 0.5])]
    const target = { x: 0, y: 0, width: 1, height: 1 }
    const now = getJamoRenderBox(jamo, strokes, target, 2, undefined, { mode: 'stroke-max' })
    expect(now.x).toBeCloseTo(0.1); expect(now.width).toBeCloseTo(0.8)
    const ink = getJamoRenderBox(jamo, strokes, target, 2, undefined, { mode: 'ink' })
    expect(ink.x).toBeCloseTo(0); expect(ink.width).toBeCloseTo(1)
  })
})
