import { describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { BoxConfig, DecomposedSyllable, JamoData, LayoutType, StrokeDataV2 } from '../../src/types'
import { RECIPE, SEAT_TECHNICAL, compose, inkExtent, seatInk } from './index'

/** 획 앉히기(잉크 끝 맞춤). 가상 획의 숫자는 지어낸 것이다(연구 값 아님). */
const stroke = (points: [number, number][], thickness = 0.1, more: Partial<StrokeDataV2> = {}): StrokeDataV2 =>
  ({ id: 's', points: points.map(([x, y]) => ({ x, y })), closed: false, thickness, ...more }) as StrokeDataV2
const INK: BoxConfig = { x: 0.1, y: 0.2, width: 0.5, height: 0.6 }
/** 꺾인 획(가로 + 세로) · 한 줄 획 · 칸을 다 안 채우는 사용자 획 */
const BENT = [stroke([[0, 0], [1, 0], [1, 1]])]
const BAR = [stroke([[0, 0.5], [1, 0.5]])]
const CUSTOM = [stroke([[0.2, 0.3], [0.7, 0.3]]), stroke([[0.45, 0.3], [0.45, 0.9]], 0.06), stroke([[0.25, 0.9], [0.6, 0.8]], 0.08)]
const edges = (strokes: StrokeDataV2[], box: BoxConfig, weight = 1, cap: 'butt' | 'round' | 'square' = 'butt') => {
  const ink = inkExtent(strokes, box, weight, cap)!
  return { x: ink.min.x, y: ink.min.y, width: ink.max.x - ink.min.x, height: ink.max.y - ink.min.y }
}
const near = (a: BoxConfig, b: BoxConfig) => { for (const key of ['x', 'y', 'width', 'height'] as const) expect(a[key]).toBeCloseTo(b[key], 5) }

describe('잉크 끝 맞춤 계산', () => {
  it('앉힌 뒤 잉크 끝이 받은 상자와 같다', () => {
    const seat = seatInk(BENT, INK, 1, 'butt')!
    expect(seat.fit).toEqual({ x: 'fit', y: 'fit' })
    near(edges(BENT, seat.box), INK)
    expect(seat.off).toBeLessThan(1e-5)
  })
  it('굵기가 달라져도 잉크 끝은 그대로고, 획 칸이 안으로 준다', () => {
    const thin = seatInk(BENT, INK, 1, 'butt')!, thick = seatInk(BENT, INK, 2, 'butt')!
    near(edges(BENT, thick.box, 2), INK)
    expect(thick.box.width).toBeLessThan(thin.box.width)
    expect(thick.box.height).toBeLessThan(thin.box.height)
  })
  it('상자가 어디서 왔든 같은 계산이다(아무 상자나 넣어도 맞춘다)', () => {
    for (const ink of [{ x: 0, y: 0, width: 1, height: 1 }, { x: 0.33, y: 0.6, width: 0.21, height: 0.37 }]) near(edges(CUSTOM, seatInk(CUSTOM, ink, 1, 'butt')!.box), ink)
  })
  it('끝 모양(둥금 · 네모)을 세어 맞춘다', () => {
    for (const cap of ['round', 'square'] as const) near(edges(CUSTOM, seatInk(CUSTOM, INK, 1, cap)!.box, 1, cap), INK)
    const own = [stroke([[0, 0.5], [1, 0.5]], 0.1, { linecap: 'round' }), stroke([[0.5, 0], [0.5, 1]])]
    near(edges(own, seatInk(own, INK, 1, 'butt')!.box), INK)
  })
  it('한 줄 덩이: 굵기 방향은 못 맞추니 상자 가운데에 두고 「flat」이라 알린다. 길이 방향은 맞춘다', () => {
    const seat = seatInk(BAR, INK, 1, 'butt')!
    expect(seat.fit).toEqual({ x: 'fit', y: 'flat' })
    const ink = edges(BAR, seat.box)
    expect(ink.x).toBeCloseTo(INK.x, 5)
    expect(ink.width).toBeCloseTo(INK.width, 5)
    expect(ink.height).toBeCloseTo(0.1, 5)
    expect(ink.y + ink.height / 2).toBeCloseTo(INK.y + INK.height / 2, 5)
    expect(seat.off).toBeCloseTo((INK.height - 0.1) / 2, 5)
    expect(seat.residual.y).toBeCloseTo((INK.height - 0.1) / 2, 5)
    expect(seat.residual.x).toBeLessThan(SEAT_TECHNICAL.CLOSE)
  })
  it('굵기가 상자보다 크면 가운데에 두고 「tight」라 알린다', () => {
    const seat = seatInk(BENT, { x: 0.4, y: 0.4, width: 0.05, height: 0.5 }, 1, 'butt')!
    expect(seat.fit).toEqual({ x: 'tight', y: 'fit' })
    const ink = edges(BENT, seat.box)
    expect(ink.x + ink.width / 2).toBeCloseTo(0.425, 4)
  })
  it('되풀이 위끝까지 못 맞추면 fit이 아니라 unconverged로 남기고 잔차를 적는다', () => {
    // 굽은 획 + 기운 획은 칸 비가 바뀌면 굵기의 나가는 쪽도 바뀌어 한 번에 안 맞는다.
    const CURVY = [stroke([[0, 1], [1, 0]], 0.2), { ...stroke([[0, 0], [1, 1]], 0.15), points: [{ x: 0, y: 0, handleOut: { x: 1, y: 0 } }, { x: 1, y: 1, handleIn: { x: 0, y: 1 } }] } as StrokeDataV2]
    const seat = seatInk(CURVY, INK, 1, 'butt', CURVY, { rounds: 1, close: 1e-12 })!
    expect(seat.rounds).toBe(1)
    expect(seat.fit.x === 'unconverged' || seat.fit.y === 'unconverged').toBe(true)
    for (const axis of ['x', 'y'] as const) if (seat.fit[axis] === 'unconverged') expect(seat.residual[axis]).toBeGreaterThan(1e-12)
    const loose = seatInk(CURVY, INK, 1, 'butt', CURVY, { rounds: 0, close: SEAT_TECHNICAL.CLOSE })!
    near(edges(CURVY, seatInk(CURVY, INK, 1, 'butt')!.box), INK)
    expect(loose.fit).toEqual({ x: 'unconverged', y: 'unconverged' })
    expect(loose.off).toBeGreaterThan(SEAT_TECHNICAL.CLOSE)
  })
  it('맞았다고 친 축은 잔차가 늘 CLOSE 안이다', () => {
    const seat = seatInk(CUSTOM, INK, 1.7, 'round')!
    for (const axis of ['x', 'y'] as const) { expect(seat.fit[axis]).toBe('fit'); expect(seat.residual[axis]).toBeLessThan(SEAT_TECHNICAL.CLOSE) }
  })
  it('계산용 기술 상수는 따로 드러나고, 재료표의 연구 상수는 0이다', () => {
    expect(Object.keys(SEAT_TECHNICAL).sort()).toEqual(['CLOSE', 'DEPTH', 'MIN_SPAN', 'ROUNDS', 'SAMPLES', 'TURN'])
    const out = compose({ syllable: syllable(orderOf('각')), weight: 1 })
    expect(out.trace[out.trace.length - 1].materials.constants).toEqual({})
  })
  it('획이 없으면 null', () => {
    expect(seatInk([], INK, 1, 'butt')).toBeNull()
  })
})

describe('사용자 자모의 모양', () => {
  it('획은 고치지 않고 칸만 돌려준다 — 칸 안에서 획끼리의 자리 비는 그대로다', () => {
    const before = JSON.stringify(CUSTOM)
    const seat = seatInk(CUSTOM, INK, 1, 'butt')!
    expect(JSON.stringify(CUSTOM)).toBe(before)
    expect(Object.keys(seat.box).sort()).toEqual(['height', 'width', 'x', 'y'])
  })
  it('칸을 다 안 채우는 획도 잉크 끝이 상자에 닿는다', () => {
    near(edges(CUSTOM, seatInk(CUSTOM, INK, 1, 'butt')!.box), INK)
  })
  it('기준 틀이 있으면 틀로 맞춘다 — 획 하나를 밖으로 옮겨도 칸이 안 바뀌고 나머지 획이 제자리에 있다', () => {
    const moved = [CUSTOM[0], CUSTOM[1], stroke([[0.25, 1.3], [0.6, 1.2]], 0.08)]
    const framed = seatInk(moved, INK, 1, 'butt', CUSTOM)!
    expect(framed.box).toEqual(seatInk(CUSTOM, INK, 1, 'butt')!.box)
    const free = seatInk(moved, INK, 1, 'butt')!
    expect(free.box.height).toBeLessThan(framed.box.height)
  })
})

const CHO = Object.keys(baseJamos.choseong), JUNG = Object.keys(baseJamos.jungseong), JONG = Object.keys(baseJamos.jongseong)
const BELOW = [8, 12, 13, 17, 18]
function syllable(order: number): DecomposedSyllable {
  const first = Math.floor(order / 588), vowel = Math.floor(order / 28) % 21, final = order % 28
  const jung = (baseJamos.jungseong as unknown as Record<string, JamoData>)[JUNG[vowel]]
  const kind = jung.horizontalStrokes && jung.verticalStrokes ? 'mixed' : BELOW.includes(vowel) ? 'horizontal' : 'vertical'
  return {
    char: String.fromCodePoint(0xac00 + order),
    choseong: (baseJamos.choseong as unknown as Record<string, JamoData>)[CHO[first]],
    jungseong: jung,
    jongseong: final ? (baseJamos.jongseong as unknown as Record<string, JamoData>)[JONG[final - 1]] : null,
    layoutType: `choseong-jungseong-${kind}${final ? '-jongseong' : ''}` as LayoutType,
  }
}
const orderOf = (char: string) => char.codePointAt(0)! - 0xac00

describe('차림표 단계', () => {
  it('맨 끝 단계이고, 잉크 상자는 그대로 둔 채 획 칸을 따로 돌려준다', () => {
    expect(RECIPE.steps[RECIPE.steps.length - 1]).toMatchObject({ id: 'seat', status: 'ready', enabled: true, data: null })
    const out = compose({ syllable: syllable(orderOf('괜')), weight: 1 })
    const last = out.trace[out.trace.length - 1]
    expect(last).toMatchObject({ id: 'seat', status: 'applied', moved: [], materials: { shape: ['strokeInkExtent'], nameTable: 0, constants: {} } })
    expect(last.after).toBe(last.before)
    expect(Object.keys(out.seats!).sort()).toEqual(['CH', 'JO', 'JU_H', 'JU_V'])
    expect(out.trace[0].seats).toBeNull()
  })
  it('끄면 획 칸이 없다(null). 다른 것으로 대신 채우지 않는다', () => {
    expect(compose({ syllable: syllable(orderOf('각')), weight: 1, off: new Set(['seat']) }).seats).toBeNull()
  })
  it('획이 없는 자소는 건너뛰고 자취에 적는다', () => {
    const bare = { ...syllable(orderOf('각')), jongseong: null }
    const out = compose({ syllable: bare, weight: 1 })
    expect(out.seats!.JO).toBeUndefined()
    expect(out.trace[out.trace.length - 1].note).toContain('JO: no strokes')
  })
  it('앱 기본 자모 11,172자: 맞춘 축은 모두 잉크 끝이 상자와 같고, 못 맞춘 축은 한 줄 덩이(굵기 방향)뿐이다', () => {
    const count = { fit: 0, flat: 0, tight: 0, unconverged: 0 }
    const flatParts = new Set<string>()
    let worst = 0
    for (let order = 0; order < 11172; order += 1) {
      const one = syllable(order)
      const out = compose({ syllable: one, weight: 1 })
      for (const [part, ink] of Object.entries(out.boxes!)) {
        const jamo = part === 'CH' ? one.choseong! : part === 'JO' ? one.jongseong! : one.jungseong!
        const strokes = (part === 'JU_H' ? jamo.horizontalStrokes : part === 'JU_V' ? jamo.verticalStrokes : jamo.strokes ?? [...(jamo.verticalStrokes ?? []), ...(jamo.horizontalStrokes ?? [])])!
        const seat = seatInk(strokes, ink, 1, 'butt')!
        expect(out.seats![part as 'CH']).toEqual(seat.box)
        const got = edges(strokes, seat.box)
        for (const axis of ['x', 'y'] as const) {
          count[seat.fit[axis]] += 1
          if (seat.fit[axis] === 'fit') worst = Math.max(worst, Math.abs(got[axis] - ink[axis]), Math.abs(got[axis === 'x' ? 'width' : 'height'] - ink[axis === 'x' ? 'width' : 'height']))
          else flatParts.add(`${jamo.char}${part === 'JU_H' ? ' 가로 덩이' : part === 'JU_V' ? ' 세로 덩이' : ''} ${axis}`)
        }
      }
    }
    console.info('seat 11172', JSON.stringify(count), 'worst', worst, [...flatParts].join(' | '))
    expect(worst).toBeLessThan(1e-5)
    expect(count.tight).toBe(0)
    expect(count.unconverged).toBe(0)
    // 한 줄 덩이 = 획 하나가 곧게 선 덩이: ㅡ · ㅣ, 섞임홀자 ㅚ · ㅟ · ㅢ의 세로 덩이, ㅢ의 가로 덩이
    expect([...flatParts].sort()).toEqual(['ㅚ 세로 덩이 x', 'ㅟ 세로 덩이 x', 'ㅡ y', 'ㅢ 가로 덩이 y', 'ㅢ 세로 덩이 x', 'ㅣ x'])
  })
})

describe('닿자 문맥 벌(contextStrokes)', () => {
  /** 기본 획은 넓은 가로획, 아래 벌만 짧은 세로획 둘 — 어느 벌을 골랐는지 칸 모양으로 갈린다. */
  const wide = stroke([[0, 0.5], [1, 0.5]]), bottom = [stroke([[0.2, 0], [0.2, 1]]), stroke([[0.8, 0], [0.8, 1]])]
  const jamo = { char: 'X', type: 'choseong', strokes: [wide], contextStrokes: { bottom } } as unknown as JamoData
  const run = (layoutType: LayoutType, first: JamoData = jamo) => compose({ syllable: { ...syllable(orderOf('고')), choseong: first, layoutType }, weight: 1 })
  const INK_CH = (layoutType: LayoutType) => run(layoutType).boxes!.CH!

  it('짜임에 맞는 벌로 앉힌다(아래 짜임 = 아래 벌, 옆 짜임 = 기본 획)', () => {
    expect(run('choseong-jungseong-horizontal').seats!.CH).toEqual(seatInk(bottom, INK_CH('choseong-jungseong-horizontal'), 1, 'butt')!.box)
    expect(run('choseong-jungseong-vertical').seats!.CH).toEqual(seatInk([wide], INK_CH('choseong-jungseong-vertical'), 1, 'butt')!.box)
  })
  it('받침도 같은 벌 규칙이다', () => {
    const out = compose({ syllable: { ...syllable(orderOf('곡')), jongseong: { ...jamo, type: 'jongseong' } as JamoData }, weight: 1 })
    expect(out.seats!.JO).toEqual(seatInk(bottom, out.boxes!.JO!, 1, 'butt')!.box)
  })
  it('홀자는 문맥 벌을 보지 않는다', () => {
    const vowel = { ...(baseJamos.jungseong as unknown as Record<string, JamoData>)[JUNG[8]], contextStrokes: { bottom } } as JamoData
    const out = compose({ syllable: { ...syllable(orderOf('고')), jungseong: vowel }, weight: 1 })
    expect(out.seats!.JU).toEqual(seatInk(vowel.strokes!, out.boxes!.JU!, 1, 'butt')!.box)
  })
  it('갈라서 다 지운 빈 벌은 기본 획으로 대신하지 않는다(앱처럼 세로부 · 가로부로 넘어가고, 없으면 획 없음)', () => {
    const emptied = { ...jamo, contextStrokes: { bottom: [] } } as unknown as JamoData
    const out = run('choseong-jungseong-horizontal', emptied)
    expect(out.seats!.CH).toBeUndefined()
    expect(out.trace[out.trace.length - 1].note).toContain('CH: no strokes')
  })
  it('틀에도 벌이 있으면 그 벌의 틀로 맞춘다', () => {
    const moved = [bottom[0], stroke([[0.8, 0], [0.8, 1.4]])]
    const framed = { ...jamo, contextStrokes: { bottom: moved }, frame: { strokes: [wide], contextStrokes: { bottom } } } as unknown as JamoData
    const out = run('choseong-jungseong-horizontal', framed)
    expect(out.seats!.CH).toEqual(seatInk(moved, out.boxes!.CH!, 1, 'butt', bottom)!.box)
    expect(out.seats!.CH).toEqual(run('choseong-jungseong-horizontal').seats!.CH)
  })
})
