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

/**
 * 프리셋 두 벌: now = 본문 고딕 다섯 폰트 평균(data/), wide = 카카오 작은글씨 · 라인 시드 · IBM 플렉스까지 섞은 평균(data/wide/).
 * wide는 새 값이 없는 글자를 지금 값으로 채운 온전한 한 벌(wide/meta.json에 어느 글자인지). 만드는 법: scripts/stem-lab-artifact/widePreset.mjs
 * 되돌리기 = DEFAULT_PRESET 한 줄.
 */
export type Preset = 'now' | 'wide'
export const DEFAULT_PRESET: Preset = 'wide'
export interface WideMeta {
  /** 새 값을 쓴 글자 수 · 폰트에 들어가는 글자 수(음절) */
  newChars: number
  drawable: number
  /** 지금 값을 쓴 글자: 새 파일에 없음 · 새 값이 통과 못 함 · 꼴이 깨짐 · 줄기 방향이 틀어짐 */
  kept: { missing: string; fail: string; broken: string; bent: string }
  fail: number
  jamoKept: number
  /** 지금과 줄기 구조(수 · 이름 · 점 수)가 달라진 글자 */
  restructured: string
  stemT: Record<string, [number, number, number]>
}
/** 새 프리셋 자료가 아직 없으면 null */
export const WIDE_META: WideMeta | null = Object.values(import.meta.glob<WideMeta>('./data/wide/meta.json', { import: 'default', eager: true }))[0] ?? null

const files = import.meta.glob<AvgFile>(['./data/avg-*.json', './data/wide/avg-*.json'], { import: 'default' })
const cache = new Map<string, Promise<Map<string, Stem[]>>>()
const dirOf = (preset: Preset) => (preset === 'wide' ? './data/wide' : './data')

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

/** 자료 파일 한 벌(nm · tg · g) → 글자마다 줄기 목록. 프리셋 비교 판도 씀 */
export function unpackFile(file: unknown): Map<string, Stem[]> {
  const f = file as AvgFile
  return new Map(Object.entries(f.g).map(([char, list]) => [char, shareHead(list.map((s) => unpack(f.nm, f.tg, s)))]))
}

/** 굵기 하나의 평균 글자 줄기(글자 → 줄기 목록, em 0–1) */
export function loadAvg(weight: Weight, preset: Preset = DEFAULT_PRESET): Promise<Map<string, Stem[]>> {
  const key = `${preset}-${weight}`
  let got = cache.get(key)
  if (!got) {
    const load = files[`${dirOf(preset)}/avg-${weight}.json`]
    if (!load) return Promise.reject(new Error(`프리셋 자료가 없어요(${preset} ${weight}).`))
    got = load().then(unpackFile)
    cache.set(key, got)
  }
  return got
}

/**
 * 11,172자(G2, 🐢 P1 p27): 906자 밖 10,266자는 굵기마다 gzip 한 파일(data/full/avg-<굵기>-rest.bin, 약 3MB).
 * 폰트를 받을 때만 그 굵기 하나를 불러온다(화면은 906자 그대로). 만드는 법: scripts/stem-lab-artifact/restData.mjs
 * fail = 칸 하나라도 P1 통과선(3u)을 넘은 글자(p28 1,380자). 하니무스 12-16 23시 「그거 빼줘」: 통과한 글자만 옮김 → 폰트에서 뺌(자료 파일엔 남김)
 */
const restFiles = import.meta.glob<string>(['./data/full/avg-*-rest.bin', './data/wide/full/avg-*-rest.bin'], { query: '?url', import: 'default' })
const fullCache = new Map<string, Promise<{ stems: Map<string, Stem[]>; fail: string[] }>>()

async function readRest(url: string): Promise<AvgFile & { fail: string[] }> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`글자 자료를 못 불러왔어요(${res.status}).`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  // 서버가 gzip을 이미 풀어 줬으면 그대로 JSON
  const text = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(bytes)
  return JSON.parse(text) as AvgFile & { fail: string[] }
}

/** 906자 + 나머지 파일(풀린 JSON) → 통과한 글자(p28 9,792자), 통과 못 한 글자는 뺌. 명령줄 뽑기(scripts/font-check/exportStemFont.ts)도 씀 */
export function mergeRest(base: ReadonlyMap<string, Stem[]>, file: unknown): { stems: Map<string, Stem[]>; fail: string[] } {
  const f = file as AvgFile & { fail: string[] }
  const stems = new Map(base)
  const fail = new Set(f.fail)
  for (const [char, list] of Object.entries(f.g)) if (!fail.has(char)) stems.set(char, shareHead(list.map((s) => unpack(f.nm, f.tg, s))))
  for (const char of fail) stems.delete(char) // 906자 안에도 새 판에서 통과 못 한 글자가 있으면 폰트에선 뺌(p29: 1자)
  return { stems, fail: f.fail }
}

/** 굵기 하나의 통과한 글자 줄기(906자는 loadAvg와 같은 것) + 뺀 글자 목록 */
export function loadFull(weight: Weight, preset: Preset = DEFAULT_PRESET): Promise<{ stems: Map<string, Stem[]>; fail: string[] }> {
  const key = `${preset}-${weight}`
  let got = fullCache.get(key)
  if (!got) {
    const load = restFiles[`${dirOf(preset)}/full/avg-${weight}-rest.bin`]
    if (!load) return Promise.reject(new Error(`프리셋 자료가 없어요(${preset} ${weight}).`))
    got = Promise.all([loadAvg(weight, preset), load().then(readRest)]).then(([base, file]) => mergeRest(base, file))
    got.catch(() => fullCache.delete(key))
    fullCache.set(key, got)
  }
  return got
}
