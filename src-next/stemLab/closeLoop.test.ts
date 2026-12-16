import { describe, expect, it } from 'vitest'
import { penClosesOnItself } from '../../src/services/penStrokeFit'
import { closeLoop } from './closeLoop'

describe('덜 그은 동그라미', () => {
  it('3/4 바퀴만 그어도 빈 호를 메워 닫힌 선이 된다', () => {
    const raw = Array.from({ length: 40 }, (_, i) => { const a = (i / 39) * 1.5 * Math.PI; return { x: 0.4 + 0.3 * Math.cos(a), y: 0.5 + 0.25 * Math.sin(a) } })
    expect(penClosesOnItself(raw)).toBe(false)
    const closed = closeLoop(raw)
    expect(penClosesOnItself(closed)).toBe(true)
    const last = closed[closed.length - 1]
    expect(Math.hypot(last.x - raw[0].x, last.y - raw[0].y)).toBeLessThan(1e-6)
  })
})
