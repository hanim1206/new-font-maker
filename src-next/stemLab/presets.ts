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

function all(r: (t: number, at: number) => number, k: (a: number) => number): DrawnBends {
  const out: DrawnBends = {}
  KINDS.forEach((kind, at) => { out[kind] = { shape: line((t) => r(t, at)) } })
  out.circle = { loop: loop(k) }
  return out
}

export const PRESETS: Preset[] = [
  { id: 'straight', label: '곧게', bends: all(() => 0, () => 1) },
  { id: 'bow', label: '살짝 휨', bends: all((t) => 0.035 * Math.sin(Math.PI * t), (a) => 1 + 0.04 * Math.cos(2 * a)) },
  { id: 'wave', label: '물결', bends: all((t) => 0.022 * Math.sin(3 * Math.PI * t), (a) => 1 + 0.04 * Math.cos(5 * a)) },
  { id: 'shaky', label: '흔들림', bends: all((t, at) => 0.03 * (noise(at + 1)(t) - 0.5) * Math.sin(Math.PI * t) * 2, (a) => 1 + 0.06 * (noise(7)(a / (2 * Math.PI)) - 0.5)) },
]

/** 붓 미리보기 선(세로 줄기 꼴, 0–1 상자) */
export function previewPath(bends: DrawnBends, w = 1, h = 1): string {
  const shape = bends.vertical?.shape
  if (!shape) return ''
  return shape.map((p, i) => `${i ? 'L' : 'M'}${((0.5 + p.r * 3) * w).toFixed(1)} ${((0.1 + 0.8 * p.t) * h).toFixed(1)}`).join('')
}
