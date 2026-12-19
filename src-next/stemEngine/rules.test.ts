import { describe, expect, it } from 'vitest'
import { bendStems } from './bend'
import { GAP_MIN, inkGap, keepApart } from './rules'
import type { OpenStem } from './types'

const col = (n: number, x: number, tag: string): OpenStem => ({ closed: false, n, tag, name: '기둥', points: Array.from({ length: 9 }, (_, i) => [x, 0.1 + i * 0.1] as [number, number]), thickness: 0.06, cap: [0, 0], rel: { head: null, tail: null } })

describe('기본 규칙: 안 이어진 줄기 틈 지키기', () => {
  it('휨 때문에 닿자 기둥이 홀자 기둥에 붙으면 휨을 줄여 틈을 남긴다', () => {
    const base = [col(0, 0.4, 'CH0'), { ...col(1, 0.5, 'JU0'), name: '내림' }]
    const bent = bendStems(base, { vertical: { shape: [{ t: 0, r: 0 }, { t: 0.5, r: 0.15 }, { t: 1, r: 0 }] } })
    expect(inkGap(bent[0], bent[1])).toBeLessThan(GAP_MIN)
    const { stems, fixed } = keepApart(base, bent)
    expect(fixed.length).toBeGreaterThan(0)
    expect(inkGap(stems[0], stems[1])).toBeGreaterThanOrEqual(GAP_MIN - 1e-6)
  })
})
