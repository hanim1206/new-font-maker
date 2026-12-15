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
  /** 꺾임 점 번호(p23~) */
  kn?: number
  /** 삐침 머리 두께(u, p23~). 있으면 점 0~kn은 이 두께 */
  ht?: number
}

/**
 * 머리 두께: 꺾임 점(kn)에서 두께가 바뀌게 점을 촘촘히 다시 놓는다
 * (julgi/p16_toS.py와 같음: 고른 간격 max(12, 길이/5u) 점 + 꺾임 자리 한 점, 꺾임 앞 = ht, 꺾임부터 = t)
 */
export function headSplit(P: [number, number][], kn: number, ht: number, t: number): { points: [number, number][]; widths: number[] } {
  const arc = [0]
  for (let i = 1; i < P.length; i++) arc.push(arc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  const L = arc[arc.length - 1]
  const fk = arc[Math.min(kn, P.length - 1)]
  const n = Math.max(12, Math.floor(L / 5))
  const ds = [...new Set([...Array.from({ length: n + 1 }, (_, i) => (i * L) / n), fk])].sort((a, b) => a - b)
  const at = (d: number): [number, number] => {
    let j = 0
    while (j < P.length - 2 && arc[j + 1] < d) j++
    const f = arc[j + 1] > arc[j] ? (d - arc[j]) / (arc[j + 1] - arc[j]) : 0
    return [P[j][0] + (P[j + 1][0] - P[j][0]) * f, P[j][1] + (P[j + 1][1] - P[j][1]) * f]
  }
  return { points: ds.map(at), widths: ds.map((d) => (d < fk - 1e-6 ? ht : t)) }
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
    const split = s.ht && s.kn ? headSplit(s.P, s.kn, s.ht, t) : null
    return {
      closed: false, n: s.n, tag: s.tag, name: s.nm,
      points: split ? split.points.map(([x, y]): [number, number] => [x / U, y / U]) : points,
      thickness: t / U,
      ...(split ? { widths: split.widths.map((v) => v / U) } : {}),
      cap: [(s.cap?.[0] ?? 0) / U, (s.cap?.[1] ?? 0) / U],
      rel: { head: s.rel?.머리 ?? null, tail: s.rel?.맺음 ?? null },
    }
  })
}
