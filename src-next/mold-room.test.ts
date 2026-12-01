import { describe, expect, it } from 'vitest'
import type { HaloStroke } from './moldHalo'
import { GAP_MIN, PX, opennessOf, roomBoxes, roomFit, roomRatioOf } from './moldRoom'

const syl = (c: string, v: string, f?: string) => ({ choseong: { char: c }, jungseong: { char: v }, ...(f ? { jongseong: { char: f } } : {}) }) as never
// ㄱ 비슷한 닿자(가로 + 세로) 하나와 ㅏ 기둥 하나. 칸 좌표, 두께 0.08.
const strokes = (chX: number, pillarX: number, w = 0.3): HaloStroke[] => [
  { part: 'CH', points: [{ x: chX, y: 0.25 }, { x: chX + w, y: 0.25 }, { x: chX + w, y: 0.6 }], thickness: 0.08, cap: 'butt' },
  { part: 'JU', points: [{ x: pillarX, y: 0.1 }, { x: pillarX, y: 0.85 }], thickness: 0.08, cap: 'butt' },
]

describe('틈 규칙 · 남은 자리 비례', () => {
  it('닿자 가운데를 「원점 ~ 기둥」 안 기준 비율 자리로 옮긴다', () => {
    const fit = roomFit(syl('ㄱ', 'ㅏ'), strokes(0.15, 0.72), 0)!
    expect(fit.family).toBe('side')
    const centerAfter = fit.center + fit.dx * PX
    expect((centerAfter - fit.start) / (fit.wall - fit.start)).toBeCloseTo(roomRatioOf('side', 'ㄱ', '', 'f', 0)!, 2)
  })
  it('기둥이 오른쪽으로 가면 닿자도 비율만큼 따라간다(크기는 그대로)', () => {
    const a = roomFit(syl('ㄱ', 'ㅏ'), strokes(0.15, 0.72), 0)!, b = roomFit(syl('ㄱ', 'ㅏ'), strokes(0.15, 0.82), 0)!
    const moved = (b.center + b.dx * PX) - (a.center + a.dx * PX)
    expect(moved).toBeGreaterThan(0)
    expect(moved).toBeLessThan(0.1 * PX)
    const boxes = roomBoxes({ CH: { x: 0.1, y: 0.2, width: 0.4, height: 0.5 } }, b)
    expect(boxes.CH!.width).toBe(0.4)
  })
  it('사용자가 손으로 옮긴 칸은 다시 옮기지 않는다(C037)', () => {
    const fit = roomFit(syl('ㄱ', 'ㅏ'), strokes(0.15, 0.82), 0)!
    const ch = { x: 0.1, y: 0.2, width: 0.4, height: 0.5 }
    expect(fit.dx).not.toBe(0)
    expect(roomBoxes({ CH: ch }, fit, new Set(['CH'] as const)).CH).toEqual(ch)
    expect(roomBoxes({ CH: ch }, fit, new Set(['JO'] as const)).CH).not.toEqual(ch)
  })
  it('틈이 최소보다 좁으면 바깥으로 민다(400 11px)', () => {
    const fit = roomFit(syl('ㄱ', 'ㅏ'), strokes(0.05, 0.6, 0.55), 0)!
    expect(fit.pushed).toBeGreaterThan(0)
    expect(fit.gap).toBeCloseTo(GAP_MIN[400], 5)
  })
  it('900 틈 최소값은 닿자 트임마다 다르다', () => {
    expect(opennessOf('side', 'ㅁ')).toBe('closed')
    expect(opennessOf('side', 'ㄴ')).toBe('open')
    expect(opennessOf('side', 'ㄱ')).toBe('half')
  })
  it('900 표에 없는 닿자도 비율을 낸다', () => {
    expect(roomRatioOf('side', 'ㅈ', '', 'f', 1)).toBeGreaterThan(0.3)
  })
})
