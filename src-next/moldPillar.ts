import type { BoxConfig, Part } from '../src/types'
import type { HaloStroke } from './moldHalo'
import { off } from './moldOff'

/**
 * 닿자 너비 식(거북이 2026-12-04 「닿자 크기 식」 식 2, 하니무스 12-04 「너비는 새 식, 틈은 식 D」):
 * 홀자에 기둥이 하나 더 들어오면(ㅣ → ㅐ ㅒ) 첫닿자 오른 끝이 「기둥 한 칸 − 0.5 × 기준 틈」만큼 물러난다. 바깥 벽은 제자리.
 * 기준 틈 = 기둥 하나(ㅣ) 글자의 닿자 오른 끝 ~ 기둥 왼 끝, 기둥 한 칸 = 첫 기둥 왼 끝이 물러난 양. 둘 다 그릴 획에서 잰다 — 닿자 이름 표를 안 본다.
 * 여기서는 닿자 너비만 정한다. 자리(틈)는 뒤에서 식 D(`moldRoom.ts`)가 잡는다. 세로(높이 · 위아래)는 안 건드린다.
 * 상수 하나(0.5). ㅔ ㅖ(곁줄기) · 섞임 짜임은 그림 합의 전이라 범위 밖.
 */
export const PILLAR_GAP_SHARE = 0.5
/** 끄기 이름(`?off=pillarWidth`). 끄면 평균 칸 표의 너비 그대로. */
export const PILLAR_RULE = () => !off('pillarWidth')

const SBASE = 0xac00, I_INDEX = 20
const TWO_PILLARS = new Set([1, 3])
/** 이 글자의 「기둥 하나」 짝(같은 첫닿자 · 받침에 ㅣ). 식이 안 닿는 글자는 null. */
export function pillarBaseOf(char: string): string | null {
  const n = char.charCodeAt(0) - SBASE
  if (char.length !== 1 || n < 0 || n >= 11172) return null
  const cho = Math.floor(n / 588), jung = Math.floor((n % 588) / 28), jong = n % 28
  return TWO_PILLARS.has(jung) ? String.fromCharCode(SBASE + (cho * 21 + I_INDEX) * 28 + jong) : null
}

export interface Walls { left: number; right: number; pillar: number }
/** 첫닿자 잉크의 왼 · 오른 끝과 홀자 첫 기둥의 왼 끝(글자 칸 좌표). 세로로 선 토막만 반 두께를 더한다. */
export function wallsOf(strokes: readonly HaloStroke[]): Walls | null {
  let left = Infinity, right = -Infinity, pillar = Infinity
  for (const stroke of strokes) {
    const half = stroke.thickness / 2, points = stroke.closed && stroke.points.length ? [...stroke.points, stroke.points[0]] : stroke.points
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], upright = Math.abs(b.y - a.y) > Math.abs(b.x - a.x)
      const lo = Math.min(a.x, b.x) - (upright ? half : 0), hi = Math.max(a.x, b.x) + (upright ? half : 0)
      if (stroke.part === 'CH') { left = Math.min(left, lo); right = Math.max(right, hi) }
      else if (stroke.part !== 'JO' && upright && Math.abs(b.y - a.y) > 0.2) pillar = Math.min(pillar, lo)
    }
  }
  return Number.isFinite(left) && Number.isFinite(right) && Number.isFinite(pillar) ? { left, right, pillar } : null
}

/** 닿자 오른 끝이 물러나는 양. */
export const pillarRetreat = (base: Walls, targetPillar: number) => (base.pillar - targetPillar) - PILLAR_GAP_SHARE * (base.pillar - base.right)

/**
 * 기둥 둘 글자의 첫닿자 칸(가로만). `base`는 기둥 하나 글자의 벽(식 D까지 입힌 뒤), `baseBox`는 그 글자의 첫닿자 칸.
 * `wallsAt(칸)`은 기둥 둘 글자를 그 첫닿자 칸으로 그렸을 때의 벽이다. 칸과 잉크 끝이 비례하지 않아(두께는 그대로) 몇 번 되먹여 맞춘다.
 */
export function pillarBox(start: BoxConfig, baseBox: BoxConfig, base: Walls, wallsAt: (box: BoxConfig) => Walls | null): BoxConfig | null {
  const first = wallsAt(start)
  if (!first) return null
  const left = base.left, right = base.right - pillarRetreat(base, first.pillar)
  if (!(right - left > 0.02)) return null
  let box: BoxConfig = { ...start, x: baseBox.x, width: baseBox.width }
  for (let i = 0; i < 6; i++) {
    const now = wallsAt(box)
    if (!now || !(now.right - now.left > 1e-6)) return null
    box = { ...box, width: box.width * (right - left) / (now.right - now.left) }
    const moved = wallsAt(box)
    if (!moved) return null
    box = { ...box, x: box.x + (left - moved.left) }
  }
  return box.width > 0.02 ? box : null
}

export type PillarBoxes = Partial<Record<Part, BoxConfig>>
