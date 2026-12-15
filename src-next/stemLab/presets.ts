import type { BendKind, DrawnBends } from '../stemEngine/bend'

/**
 * 기본 붓(줄기 시험판). 손으로 긋지 않아도 「기본 획이 있다고 치고」 휨 꼴을 단추로 고른다(하니무스 12-15).
 * 여섯 줄기 모두에 같은 꼴을 입힌다. r은 그은 길이에 견준 옆 어긋남(긋기 판과 같은 값).
 */

export type PresetId = 'straight' | 'bow' | 'wave' | 'shaky'

export interface Preset { id: PresetId; label: string; bends: DrawnBends }

const KINDS: BendKind[] = ['vertical', 'shortVertical', 'horizontal', 'longHorizontal', 'diagonal']
const N = 24

function line(r: (t: number) => number) {
  return Array.from({ length: N + 1 }, (_, i) => ({ t: i / N, r: r(i / N) }))
}

function loop(k: (a: number) => number) {
  return Array.from({ length: 32 }, (_, i) => {
    const a = (i / 32) * 2 * Math.PI
    const m = k(a)
    return { x: 0.5 + 0.5 * m * Math.cos(a), y: 0.5 + 0.5 * m * Math.sin(a) }
  })
}

/** 고정 씨앗 흔들림(늘 같은 꼴) */
function noise(seed: number) {
  const v = Array.from({ length: 9 }, (_, i) => { const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x) })
  return (t: number) => {
    const x = t * 8, i = Math.floor(x), f = x - i
    const a = v[Math.min(8, i)], b = v[Math.min(8, i + 1)]
    return a + (b - a) * (f * f * (3 - 2 * f))
  }
}

/** em 기준 흔들림: 0.06em마다 마디, 늘 같은 꼴 */
function noiseEm(seed: number, step = 0.06) {
  const knot = (i: number) => { const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return x - Math.floor(x) }
  return (s: number) => {
    const x = s / step, i = Math.floor(x), f = x - i
    const a = knot(i), b = knot(i + 1)
    return a + (b - a) * (f * f * (3 - 2 * f))
  }
}

function all(r: (t: number, at: number) => number, k: (a: number) => number, wave?: (s: number, at: number) => number): DrawnBends {
  const out: DrawnBends = {}
  KINDS.forEach((kind, at) => { out[kind] = { shape: line((t) => r(t, at)), ...(wave ? { wave: (s: number) => wave(s, at) } : {}) } })
  out.circle = { loop: loop(k) }
  return out
}

/** 씨앗 → 0–1 수(늘 같은 값) */
const rand = (seed: number, k: number) => { const x = Math.sin(seed * 91.17 + k * 12.9898) * 43758.5453; return x - Math.floor(x) }

/**
 * 붓 하나. 물결 · 흔들림은 seed마다 다른 파장 · 세기 · 위상(같은 붓을 다시 누르면 seed가 바뀐다, 하니무스 12-15).
 * seed 0 = 처음 꼴(한 물결 0.3em · 12u, 흔들림 마디 0.06em · ±12u). em 기준이라 길든 짧든 같은 꼴.
 */
export function makePreset(id: PresetId, seed = 0): Preset {
  if (id === 'straight') return { id, label: '곧게', bends: all(() => 0, () => 1) }
  if (id === 'bow') {
    // 다시 누르면: 휨 세기 · 방향 · 볼록한 자리(가운데 / 앞 / 뒤)가 바뀜
    const amp = seed ? (0.02 + 0.03 * rand(seed, 7)) * (rand(seed, 8) < 0.5 ? -1 : 1) : 0.035
    const skew = seed ? 0.6 + 0.8 * rand(seed, 9) : 1
    const rot = seed ? 2 * Math.PI * rand(seed, 10) : 0
    return { id, label: '살짝 휨', bends: all((t) => amp * Math.sin(Math.PI * Math.pow(t, skew)), (a) => 1 + 0.06 * Math.cos(2 * a + rot)) }
  }
  if (id === 'wave') {
    const period = seed ? 0.16 + 0.32 * rand(seed, 1) : 0.3
    const amp = seed ? 0.008 + 0.01 * rand(seed, 2) : 0.012
    const phase = seed ? 2 * Math.PI * rand(seed, 3) : 0
    const lobes = seed ? 4 + Math.floor(5 * rand(seed, 4)) : 6
    return { id, label: '물결', bends: all((t) => (amp / 0.4) * Math.sin(Math.PI * t * (0.6 / period)), (a) => 1 + 0.08 * Math.cos(lobes * a + phase), (s) => amp * Math.sin((2 * Math.PI * s) / period + phase)) }
  }
  const step = seed ? 0.035 + 0.06 * rand(seed, 5) : 0.06
  const amp = seed ? 0.02 + 0.012 * rand(seed, 6) : 0.024
  const off = seed * 13
  return { id, label: '흔들림', bends: all((t, at) => 0.03 * (noise(at + 1 + off)(t) - 0.5) * Math.sin(Math.PI * t) * 2,
    (a) => 1 + 0.06 * Math.sin(3 * a + 1 + seed) + 0.05 * Math.sin(7 * a + 2 + 2 * seed) + 0.03 * Math.sin(11 * a + 3 * seed),
    (s, at) => amp * (noiseEm(at + 1 + off, step)(s) - 0.5)) }
}

export const PRESET_IDS: PresetId[] = ['straight', 'bow', 'wave', 'shaky']
export const PRESETS: Preset[] = PRESET_IDS.map((id) => makePreset(id))

/** 붓 미리보기 선(세로 줄기 꼴, 0–1 상자) */
export function previewPath(bends: DrawnBends, w = 1, h = 1): string {
  const shape = bends.vertical?.shape
  if (!shape) return ''
  return shape.map((p, i) => `${i ? 'L' : 'M'}${((0.5 + p.r * 3) * w).toFixed(1)} ${((0.1 + 0.8 * p.t) * h).toFixed(1)}`).join('')
}
