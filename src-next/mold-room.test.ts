import { describe, expect, it } from 'vitest'
import type { HaloStroke } from './moldHalo'
import { GAP_MIN, PX, gapMinOf, opennessOfClosed, roomBoxes, roomFit, visFitOf } from './moldRoom'
import visCenter from './moldVisCenter.json'

const syl = (c: string, v: string, f?: string) => ({ choseong: { char: c }, jungseong: { char: v }, ...(f ? { jongseong: { char: f } } : {}) }) as never
// ㄱ 비슷한 닿자(가로 + 세로) 하나와 ㅏ 기둥 하나. 칸 좌표, 두께 0.08.
const strokes = (chX: number, pillarX: number, w = 0.3): HaloStroke[] => [
  { part: 'CH', points: [{ x: chX, y: 0.25 }, { x: chX + w, y: 0.25 }, { x: chX + w, y: 0.6 }], thickness: 0.08, cap: 'butt' },
  { part: 'JU', points: [{ x: pillarX, y: 0.1 }, { x: pillarX, y: 0.85 }], thickness: 0.08, cap: 'butt' },
]

describe('틈 규칙 · 식 D 보이는 가운데', () => {
  it('닿자 보이는 가운데를 「시작 ~ 홀자 벽」의 r 자리로 옮긴다(닿자 이름과 상관없이 같은 r)', () => {
    const a = roomFit(syl('ㄱ', 'ㅏ'), strokes(0.15, 0.72), 0)!, b = roomFit(syl('ㅂ', 'ㅏ'), strokes(0.15, 0.72), 0)!
    expect(a.family).toBe('side')
    const r = visFitOf('side', false, 'main', 0)!.r
    expect((a.center + a.dx * PX - a.start) / (a.wall - a.start)).toBeCloseTo(r, 2)
    expect(b.dx).toBeCloseTo(a.dx, 6)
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
  it('900 틈 최소값은 닿자 잉크에서 잰 닫힘으로 다르다', () => {
    expect(opennessOfClosed(0.9)).toBe('closed')
    expect(opennessOfClosed(0.4)).toBe('half')
    expect(opennessOfClosed(0.1)).toBe('open')
    expect(gapMinOf('closed', 1)).toBe(GAP_MIN[900].closed)
    expect(gapMinOf('open', 0)).toBe(GAP_MIN[400])
  })
  it('받침도 식 D로 옮긴다(좌우 · 위아래)', () => {
    const withJo = [...strokes(0.15, 0.72), { part: 'JO', points: [{ x: 0.2, y: 0.8 }, { x: 0.6, y: 0.8 }], thickness: 0.08, cap: 'butt' } as HaloStroke]
    const fit = roomFit(syl('ㄱ', 'ㅏ', 'ㄴ'), withJo, 0)!
    expect(Number.isFinite(fit.finalDx) && Number.isFinite(fit.finalDy)).toBe(true)
    expect(fit.finalDy).not.toBe(0)
  })
  it('상수 파일에 닿자 · 받침 이름이 없다(이름 표 0)', () => {
    expect(JSON.stringify(visCenter)).not.toMatch(/[ㄱ-ㅎ]/)
  })
})
