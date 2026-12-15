import type { Stem } from './types'

/** P1 꾸러미(julgi p20 꼴, em 1000 단위 u) 한 줄기 */
export interface P1PackStem {
  n: number
  tag: string
  nm: string
  closed: boolean
  P: [number, number][]
  t: number | number[]
  tt?: [number, number]
  cap?: [number, number]
  rel?: { 머리: number | null; 맺음: number | null }
}

const U = 1000

/** P1 꾸러미 줄기 → 엔진 줄기(em 0–1). 값은 옮기기만 하고 고치지 않는다 */
export function stemsFromP1(pack: P1PackStem[]): Stem[] {
  return pack.map((s): Stem => {
    const points = s.P.map(([x, y]): [number, number] => [x / U, y / U])
    if (s.closed) {
      const t = Array.isArray(s.t) ? s.t : points.map(() => s.t as number)
      return {
        closed: true, n: s.n, tag: s.tag, name: s.nm, points,
        thickness: t.map((v) => v / U),
        ring: s.tt ? { tx: s.tt[0] / U, ty: s.tt[1] / U } : undefined,
      }
    }
    const t = Array.isArray(s.t) ? s.t[0] : s.t
    return {
      closed: false, n: s.n, tag: s.tag, name: s.nm, points,
      thickness: t / U,
      cap: [(s.cap?.[0] ?? 0) / U, (s.cap?.[1] ?? 0) / U],
      rel: { head: s.rel?.머리 ?? null, tail: s.rel?.맺음 ?? null },
    }
  })
}
