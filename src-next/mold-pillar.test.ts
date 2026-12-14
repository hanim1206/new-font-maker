import { describe, expect, it } from 'vitest'
import type { BoxConfig } from '../src/types'
import type { HaloStroke } from './moldHalo'
import { PILLAR_GAP_SHARE, pillarBaseOf, pillarBox, pillarRetreat, wallsOf } from './moldPillar'

const line = (part: HaloStroke['part'], x1: number, y1: number, x2: number, y2: number, thickness = 0.1): HaloStroke => ({ part, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], thickness } as HaloStroke)

describe('닿자 너비 식 — 기둥 하나 늘면 틈 절반', () => {
  it('기둥 둘 홀자(ㅐ ㅒ)만 짝이 있다 — 같은 첫닿자 · 받침에 ㅣ', () => {
    expect(pillarBaseOf('개')).toBe('기')
    expect(pillarBaseOf('걜')).toBe('길')
    expect(pillarBaseOf('기')).toBeNull()
    expect(pillarBaseOf('게')).toBeNull()
    expect(pillarBaseOf('괘')).toBeNull()
    expect(pillarBaseOf('a')).toBeNull()
  })

  it('벽: 세로로 선 토막만 반 두께를 더하고, 기둥은 받침을 뺀 홀자의 긴 세로줄기', () => {
    const walls = wallsOf([line('CH', 0.1, 0.2, 0.4, 0.2), line('CH', 0.4, 0.2, 0.4, 0.6), line('JU', 0.7, 0.1, 0.7, 0.9), line('JU', 0.6, 0.5, 0.7, 0.5), line('JO', 0.2, 0.7, 0.2, 0.95)])
    expect(walls!.left).toBeCloseTo(0.1)
    expect(walls!.right).toBeCloseTo(0.45)
    expect(walls!.pillar).toBeCloseTo(0.65)
  })

  it('물러남 = 기둥 한 칸 − 0.5 × 기준 틈', () => {
    expect(PILLAR_GAP_SHARE).toBe(0.5)
    expect(pillarRetreat({ left: 0.1, right: 0.5, pillar: 0.7 }, 0.55)).toBeCloseTo(0.15 - 0.1)
  })

  it('칸: 바깥 벽은 짝 글자 자리 그대로, 오른 끝만 물러난다 — 두께가 있어도 되먹여 맞춘다', () => {
    const half = 0.05
    // 닿자 잉크 = 칸 왼쪽 끝 ~ 칸 오른쪽 끝 + 반 두께(오른쪽에 세로줄기)
    const wallsAt = (box: BoxConfig) => ({ left: box.x, right: box.x + box.width + half, pillar: 0.55 })
    const base = { left: 0.1, right: 0.5, pillar: 0.7 }
    const box = pillarBox({ x: 0.05, y: 0.1, width: 0.3, height: 0.5 }, { x: 0.1, y: 0.1, width: 0.35, height: 0.5 }, base, wallsAt)!
    const now = wallsAt(box)
    expect(now.left).toBeCloseTo(0.1)
    expect(now.right).toBeCloseTo(0.5 - 0.05)
    expect(box.y).toBe(0.1)
    expect(box.height).toBe(0.5)
  })
})
