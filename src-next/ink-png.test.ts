import { describe, expect, it } from 'vitest'
import { inkLayout, unionInk } from './inkPng'

describe('잉크 PNG 자리', () => {
  it('글자는 한 칸, 빈칸은 반 칸, 줄바꿈은 다음 줄 맨 앞', () => {
    expect(inkLayout(['가', ' ', '나', '\n', '다'])).toEqual([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 150, y: 0 }, null, { x: 0, y: 110 }])
  })
  it('잉크 상자를 자리만큼 옮겨 합치고 여백을 둔다, 빈칸 · 줄바꿈은 건너뛴다', () => {
    const box = unionInk([{ x: 10, y: 20, w: 80, h: 60 }, null, { x: 5, y: 10, w: 90, h: 85 }], [{ x: 0, y: 0 }, null, { x: 150, y: 110 }], 6)
    expect(box).toEqual({ x: 10 - 6, y: 20 - 6, w: 245 - 10 + 12, h: 205 - 20 + 12 })
  })
  it('잉크가 하나도 없으면 null', () => {
    expect(unionInk([null, { x: 0, y: 0, w: 0, h: 0 }], [{ x: 0, y: 0 }, { x: 100, y: 0 }])).toBeNull()
  })
})
