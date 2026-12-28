import { PRESS_N } from './style'

/** 압력 동그라미: 자리 t(획 처음 0 ~ 끝 1) · 두께 몫 k */
export type PressPt = { t: number; k: number }

/** 동그라미들 → 획 처음 → 끝 두께 몫 표본(지나는 매끈한 곡선, 이웃 둘 사이로 가둬 출렁이지 않게) */
export function ptsToPress(pts: readonly PressPt[], lo: number, hi: number): number[] {
  const P = [...pts].sort((a, b) => a.t - b.t)
  return Array.from({ length: PRESS_N }, (_, i) => {
    const t = i / (PRESS_N - 1)
    let j = 0
    while (j < P.length - 2 && P[j + 1].t < t) j++
    const a = P[Math.max(0, j - 1)], b = P[j], c = P[Math.min(P.length - 1, j + 1)], d = P[Math.min(P.length - 1, j + 2)]
    const span = c.t - b.t
    const u = span > 1e-6 ? Math.max(0, Math.min(1, (t - b.t) / span)) : 0
    const m1 = (c.k - a.k) / ((c.t - a.t) || 1) * span, m2 = (d.k - b.k) / ((d.t - b.t) || 1) * span
    const u2 = u * u, u3 = u2 * u
    let v = (2 * u3 - 3 * u2 + 1) * b.k + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * c.k + (u3 - u2) * m2
    v = Math.max(Math.min(b.k, c.k), Math.min(Math.max(b.k, c.k), v))
    return Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000
  })
}
export const FLAT_PTS: PressPt[] = [{ t: 0, k: 1 }, { t: 1, k: 1 }]

