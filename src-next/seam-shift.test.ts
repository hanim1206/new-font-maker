import { describe, expect, it } from 'vitest'
import type { BoxConfig, Part } from '../src/types'
import { axesOf, clampShift, clearanceOf, deficitOf, shiftKey, shiftedBoxes, type InkStroke } from './seamShift'

const box = (x: number, y: number, width: number, height: number): BoxConfig => ({ x, y, width, height })
const V = 'choseong-jungseong-vertical', VJ = 'choseong-jungseong-vertical-jongseong', HJ = 'choseong-jungseong-horizontal-jongseong', MJ = 'choseong-jungseong-mixed-jongseong'

describe('이음 옮기기', () => {
  it('가 · 각의 옆 이음은 한 값을 같이 쓴다', () => {
    expect(shiftKey(V, 'x')).toBe(shiftKey(VJ, 'x'))
    expect(shiftKey(VJ, 'y')).not.toBe(shiftKey(HJ, 'y'))
    expect(axesOf(V)).toEqual(['x'])
    expect(axesOf(VJ).sort()).toEqual(['x', 'y'])
  })
  it('옆으로 옮기면 틈 넓이는 그대로, 바깥 벽도 그대로', () => {
    const boxes = { CH: box(0.1, 0.1, 0.4, 0.8), JU: box(0.6, 0.1, 0.3, 0.8) }
    const out = shiftedBoxes(boxes, V, { [shiftKey(V, 'x')]: 0.1 })
    expect(out.CH!.x).toBeCloseTo(0.1)
    expect(out.CH!.width).toBeCloseTo(0.5)
    expect(out.JU!.x).toBeCloseTo(0.7)
    expect(out.JU!.x + out.JU!.width).toBeCloseTo(0.9)
    expect(out.JU!.x - (out.CH!.x + out.CH!.width)).toBeCloseTo(0.1)
  })
  it('곡: 위아래 한 값에 ㅗ가 통째로(높이 그대로)', () => {
    const boxes = { CH: box(0.2, 0.1, 0.6, 0.25), JU: box(0.1, 0.4, 0.8, 0.2), JO: box(0.2, 0.65, 0.6, 0.25) }
    const out = shiftedBoxes(boxes, HJ, { [shiftKey(HJ, 'y')]: 0.05 })
    expect(out.JU!.y).toBeCloseTo(0.45)
    expect(out.JU!.height).toBeCloseTo(0.2)
    expect(out.CH!.height).toBeCloseTo(0.3)
    expect(out.JO!.y + out.JO!.height).toBeCloseTo(0.9)
  })
  it('섞임 + 받침: 세로 홀자 위끝은 내려갈 때만 따라간다', () => {
    const boxes: Partial<Record<Part, BoxConfig>> = { CH: box(0.1, 0.1, 0.5, 0.25), JU_H: box(0.1, 0.4, 0.55, 0.2), JU_V: box(0.7, 0.1, 0.2, 0.5), JO: box(0.2, 0.65, 0.6, 0.25) }
    const down = shiftedBoxes(boxes, MJ, { [shiftKey(MJ, 'y')]: 0.05 })
    expect(down.JU_V!.y).toBeCloseTo(0.15)
    expect(down.JU_V!.height).toBeCloseTo(0.5)
    const up = shiftedBoxes(boxes, MJ, { [shiftKey(MJ, 'y')]: -0.05 })
    expect(up.JU_V!.y).toBeCloseTo(0.1)
    expect(up.JU_V!.height).toBeCloseTo(0.45)
  })
})

const bar = (part: Part, y: number, x0 = 0.2, x1 = 0.8): InkStroke => ({ part, points: [{ x: x0, y }, { x: x1, y }], thickness: 0.06, butt: true })

describe('획 사이 거리', () => {
  it('나란한 두 줄기의 잉크 틈 = 중심 거리 − 두께', () => {
    const got = [...clearanceOf([bar('CH', 0.3), bar('JU', 0.5)]).values()]
    expect(got).toHaveLength(1)
    expect(got[0].gap).toBeCloseTo(0.14)
  })
  it('각진 끝은 끝점에서 멈추고, 둥근 끝은 반 두께 더 나간다', () => {
    const stem: InkStroke = { part: 'JU', points: [{ x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }], thickness: 0.06, butt: true }
    const flat = [...clearanceOf([bar('CH', 0.3, 0.2, 0.7), stem]).values()][0].gap
    const round = [...clearanceOf([{ ...bar('CH', 0.3, 0.2, 0.7), butt: false }, stem]).values()][0].gap
    expect(flat).toBeCloseTo(0.17)
    expect(round).toBeCloseTo(0.14)
  })
  it('한 획 안의 이웃하지 않은 다리끼리도 잰다(ㄹ의 가로줄기 사이)', () => {
    const rieul: InkStroke = { part: 'JO', points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.3 }, { x: 0.2, y: 0.3 }, { x: 0.2, y: 0.4 }, { x: 0.8, y: 0.4 }], thickness: 0.06, butt: true }
    const got = clearanceOf([rieul])
    expect(got.get('0:0|0:2')!.gap).toBeCloseTo(0.04)
    expect(got.get('0:0|0:1')!.open).toBeCloseTo(0.1 - 0.06)
  })
  it('처음부터 붙은 쌍은 놓아 주고, 바닥 밑으로 더 좁아진 쌍만 모자람으로 센다', () => {
    const rest = clearanceOf([bar('CH', 0.3), bar('JU', 0.5), { part: 'JU', points: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.9 }], thickness: 0.06, butt: true }])
    const near = clearanceOf([bar('CH', 0.43), bar('JU', 0.5), { part: 'JU', points: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.9 }], thickness: 0.06, butt: true }])
    expect(deficitOf(rest, rest).deficit).toBe(0)
    const got = deficitOf(near, rest)
    expect(got.deficit).toBeCloseTo(0.025 - 0.01)
    expect(got.parts).toEqual(['CH', 'JU'])
  })
  it('모자람이 다시 0이 되는 곳 너머로 건너뛰지 않는다', () => {
    // 0.1 ~ 0.15에서만 막힌다(곁줄기가 다 줄어 쌍이 사라지는 꼴). 끝(0.3)은 안 막혀 보여도 0.1에서 멈춰야 한다.
    const deficit = (shifts: Record<string, number>) => { const x = shifts[shiftKey(VJ, 'x')] ?? 0; return x > 0.1 && x < 0.15 ? 0.01 : 0 }
    expect(clampShift({}, VJ, { x: 0.3 }, deficit).shifts[shiftKey(VJ, 'x')]).toBeCloseTo(0.1, 2)
  })
  it('붙은 다리는 벌어짐으로 잰다 — 닿자가 눌려 꺾임이 접히면 모자람', () => {
    const giyeok = (w: number): InkStroke => ({ part: 'CH', points: [{ x: 0.5 - w, y: 0.2 }, { x: 0.5, y: 0.2 }, { x: 0.5 - w * 0.9, y: 0.6 }], thickness: 0.06, butt: true })
    const rest = clearanceOf([giyeok(0.3)])
    expect(rest.get('0:0|0:1')!.open).toBeGreaterThan(0.1)
    expect(deficitOf(clearanceOf([giyeok(0.25)]), rest).deficit).toBe(0)
    expect(deficitOf(clearanceOf([giyeok(0.02)]), rest).deficit).toBeGreaterThan(0.01)
  })
  it('닿으려는 순간까지만 가고, 막힌 축만 멈춘다', () => {
    // 모자람: x가 0.1을 넘으면 생긴다. y는 안 막힌다.
    const deficit = (shifts: Record<string, number>) => Math.max(0, (shifts[shiftKey(VJ, 'x')] ?? 0) - 0.1)
    const got = clampShift({}, VJ, { x: 0.3, y: 0.2 }, deficit)
    expect(got.shifts[shiftKey(VJ, 'x')]).toBeCloseTo(0.1, 3)
    expect(got.shifts[shiftKey(VJ, 'y')]).toBeCloseTo(0.2)
    expect(got.stopped).toBe('x')
  })

  describe('닿아도 되는 줄기(꼭지 · 곁줄기)', () => {
    const bar = (y: number, soft?: boolean): InkStroke => ({ part: 'JU', points: [{ x: 0.5, y }, { x: 0.5, y: y + 0.2 }], thickness: 0.04, butt: true, soft })
    const cho: InkStroke = { part: 'CH', points: [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.3 }], thickness: 0.04, butt: true }
    const floor = (clear: { soft?: boolean }) => (clear.soft ? 0.005 : 0.04)
    it('첫닿자 ↔ 홀자 쌍만 soft로 읽고, 그 쌍은 낮은 바닥까지 간다', () => {
      const rest = clearanceOf([cho, bar(0.42, true)]), near = clearanceOf([cho, bar(0.33, true)])
      expect([...near.values()][0].soft).toBe(true)
      expect(deficitOf(near, rest, floor).deficit).toBe(0)
      const hard = clearanceOf([cho, bar(0.33)])
      expect(deficitOf(hard, clearanceOf([cho, bar(0.42)]), floor).deficit).toBeGreaterThan(0.02)
    })
    it('처음부터 닿아 있던 soft 쌍이 떨어지는 것은 모자람이 아니다', () => {
      const rest = clearanceOf([cho, bar(0.321, true)]), apart = clearanceOf([cho, bar(0.4, true)])
      expect(deficitOf(apart, rest, floor).deficit).toBe(0)
    })
  })

  it('처음부터 닿아 있던 줄기가 상대 획을 뚫고 나오면 모자람으로 친다', () => {
    const wall: InkStroke = { part: 'CH', points: [{ x: 0.4, y: 0.2 }, { x: 0.4, y: 0.8 }], thickness: 0.06, butt: true }
    const stub = (x: number): InkStroke => ({ part: 'JU', points: [{ x, y: 0.5 }, { x: 0.8, y: 0.5 }], thickness: 0.06, butt: true })
    const rest = clearanceOf([wall, stub(0.43)])
    expect(deficitOf(clearanceOf([wall, stub(0.41)]), rest).deficit).toBe(0)
    expect(deficitOf(clearanceOf([wall, stub(0.33)]), rest).deficit).toBeGreaterThan(0.5)
  })
})
