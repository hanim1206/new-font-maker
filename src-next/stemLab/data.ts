import type { Stem } from '../stemEngine/types'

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

function unpack(nm: string[], tg: string[], s: Packed): Stem {
  const [n, name, flat, t] = s
  const points: [number, number][] = []
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i] / U, flat[i + 1] / U])
  if (Array.isArray(t)) {
    const tt = s[4] as [number, number] | 0
    return { closed: true, n, tag: tg[s[5] as number] ?? '', name: nm[name], points, thickness: t.map((v) => v / U), ring: tt ? { tx: tt[0] / U, ty: tt[1] / U } : undefined }
  }
  const [capH, capT, head, tail, tag] = s.slice(4) as [number, number, number | null, number | null, number]
  return { closed: false, n, tag: tg[tag] ?? '', name: nm[name], points, thickness: t / U, cap: [capH / U, capT / U], rel: { head, tail } }
}

/** 굵기 하나의 평균 글자 줄기(글자 → 줄기 목록, em 0–1) */
export function loadAvg(weight: Weight): Promise<Map<string, Stem[]>> {
  let got = cache.get(weight)
  if (!got) {
    const load = files[`./data/avg-${weight}.json`]
    got = load().then((file) => new Map(Object.entries(file.g).map(([char, list]) => [char, list.map((s) => unpack(file.nm, file.tg, s))])))
    cache.set(weight, got)
  }
  return got
}
