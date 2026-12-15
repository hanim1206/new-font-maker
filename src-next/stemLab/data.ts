import type { Stem } from '../stemEngine/types'
import { headSplit } from '../stemEngine/fromP1'

/**
 * 줄기 시험판 뼈대: P1 평균 글자 줄기(typetalog julgi/p26 평균(p16_avg.py + avg_trim.py), 본문 고딕 평균).
 * P1 통과선(칸마다 3u)을 모든 폰트 · 굵기에서 넘지 않은 글자 906자 × 굵기 9.
 * 만드는 법: typetalog `study/engine-fit/bottom-up/p7/stemlab_data.py`(정수 u로 줄임).
 *
 * 한 줄기 = 열린 [n, 이름, 점 x y …, 두께, 머리 내밈, 맺음 내밈, 머리 닿음, 맺음 닿음, 자소 자리]
 *         고리 [n, 이름, 점 x y …, 점마다 두께[], [가로 두께, 세로 두께] | 0, 자소 자리]
 * 자소 자리 = tg 목록 번호(CH0 첫닿자 · JU0 홀자 · JU_H0 / JU_V0 섞임홀자 가로 · 세로 · JO0 받침 …)
 */
type Packed = [number, number, number[], number | number[], ...unknown[]]
interface AvgFile { nm: string[]; tg: string[]; g: Record<string, Packed[]> }

export const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const
export type Weight = typeof WEIGHTS[number]

const files = import.meta.glob<AvgFile>('./data/avg-*.json', { import: 'default' })
const cache = new Map<Weight, Promise<Map<string, Stem[]>>>()

const U = 1000

function flatPairs(flat: number[]): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]])
  return out
}

/**
 * 머리 → 다리 꺾임을 부드럽게(하니무스 12-15 「상」: ㅅ 꼭대기가 네모 기둥처럼 끊겨 보임).
 * 실제 900 「상」(노토 · 프리텐다드 · SUIT · 고딕 A1)은 머리 기둥이 다리로 휘며 넓어짐 → 꺾임 앞뒤 두께 하나 거리에서
 * 중심선을 고르게 펴고, 두께는 ht에서 t로 그 거리만큼 이어 줄인다(계단 없이). [임시] 거리 = 두께 하나
 */
function softHead(split: { points: [number, number][]; widths: number[] }, P: [number, number][], kn: number, ht: number, t: number) {
  const pts = split.points.map((q): [number, number] => [q[0], q[1]])
  const arc = [0]
  for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  let fk = 0
  for (let i = 1; i <= Math.min(kn, P.length - 1); i++) fk += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])
  for (let pass = 0; pass < 4; pass++) {
    const prev = pts.map((q): [number, number] => [q[0], q[1]])
    for (let i = 1; i < pts.length - 1; i++) if (Math.abs(arc[i] - fk) < t) {
      pts[i] = [(prev[i - 1][0] + 2 * prev[i][0] + prev[i + 1][0]) / 4, (prev[i - 1][1] + 2 * prev[i][1] + prev[i + 1][1]) / 4]
    }
  }
  const widths = arc.map((d) => d < fk ? ht : d < fk + t ? ht + (t - ht) * (d - fk) / t : t)
  return { points: pts, widths }
}

function unpack(nm: string[], tg: string[], s: Packed): Stem {
  const [n, name, flat, t] = s
  const points: [number, number][] = []
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i] / U, flat[i + 1] / U])
  if (Array.isArray(t)) {
    const tt = s[4] as [number, number] | 0
    return { closed: true, n, tag: tg[s[5] as number] ?? '', name: nm[name], points, thickness: t.map((v) => v / U), ring: tt ? { tx: tt[0] / U, ty: tt[1] / U } : undefined }
  }
  const [capH, capT, head, tail, tag, kn, ht] = s.slice(4) as [number, number, number | null, number | null, number, number?, number?]
  // 삐침 머리 두께(P1 kn · ht, 폰트들 가운데값): 꺾임 점 앞은 ht
  const split = kn && ht ? softHead(headSplit(flatPairs(flat), kn, ht, t), flatPairs(flat), kn, ht, t) : null
  return {
    closed: false, n, tag: tg[tag] ?? '', name: nm[name],
    points: split ? split.points.map(([x, y]): [number, number] => [x / U, y / U]) : points,
    thickness: t / U, ...(split ? { widths: split.widths.map((v) => v / U) } : {}),
    cap: [capH / U, capT / U], rel: { head, tail },
  }
}

/**
 * 머리가 다른 줄기 몸에 닿는 줄기(ㅅ ㅈ ㅊ 내림 등): 머리를 상대 중심선을 따라 두께 하나만큼 거슬러 올려 그린다.
 * 하니무스 12-15 「상」: 내림이 삐침 중심선 아래에서 시작해 머리 기둥 오른쪽에 하얀 틈 · 턱이 생겼음.
 * 실제 900 「상」 네 폰트는 머리 기둥 가장자리가 그대로 내림 윗선으로 이어짐. [임시] 거리 = 상대 두께 하나
 */
function shareHead(stems: Stem[]): Stem[] {
  return stems.map((s) => {
    if (s.closed || s.rel.head === null || s.points.length < 2) return s
    const p = stems.find((o) => o.n === s.rel.head)
    if (!p || p.closed || !p.widths) return s
    const h = s.points[0]
    let k = 0, best = Infinity
    p.points.forEach((q, i) => { const d = Math.hypot(q[0] - h[0], q[1] - h[1]); if (d < best) { best = d; k = i } })
    if (best > p.thickness) return s
    const add: [number, number][] = []
    let left = p.thickness
    for (let i = k; i > 0 && left > 0; i--) {
      const a = p.points[i], b = p.points[i - 1], d = Math.hypot(b[0] - a[0], b[1] - a[1])
      const f = Math.min(1, left / Math.max(d, 1e-9))
      add.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f])
      left -= d
    }
    if (!add.length) return s
    const points = [...add.reverse(), ...s.points]
    return { ...s, points, ...(s.widths ? { widths: [...add.map(() => s.widths![0]), ...s.widths] } : {}) }
  })
}

/** 굵기 하나의 평균 글자 줄기(글자 → 줄기 목록, em 0–1) */
export function loadAvg(weight: Weight): Promise<Map<string, Stem[]>> {
  let got = cache.get(weight)
  if (!got) {
    const load = files[`./data/avg-${weight}.json`]
    got = load().then((file) => new Map(Object.entries(file.g).map(([char, list]) => [char, shareHead(list.map((s) => unpack(file.nm, file.tg, s)))])))
    cache.set(weight, got)
  }
  return got
}
