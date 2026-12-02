import { describe, expect, it } from 'vitest'
import { inkAdvances, unionInk } from './inkPng'

describe('잉크 PNG 자리', () => {
  it('글자는 한 칸, 빈칸은 반 칸씩 간다', () => {
    expect(inkAdvances(['가', ' ', '나'])).toEqual([0, 100, 150])
  })
  it('잉크 상자를 자리만큼 옮겨 합치고 여백을 둔다, 빈칸은 건너뛴다', () => {
    const box = unionInk([{ x: 10, y: 20, w: 80, h: 60 }, null, { x: 5, y: 10, w: 90, h: 85 }], [0, 100, 150])
    expect(box).toEqual({ x: 10 - 6, y: 10 - 6, w: 245 - 10 + 12, h: 95 - 10 + 12 })
  })
  it('잉크가 하나도 없으면 null', () => {
    expect(unionInk([null, { x: 0, y: 0, w: 0, h: 0 }], [0, 100])).toBeNull()
  })
})
