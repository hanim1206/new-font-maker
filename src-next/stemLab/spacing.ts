import { EndType, JoinType, inflatePathsD } from 'clipper2-ts'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { difference, intersection, union } from '../../src/services/polygonBoolean'
import type { Stem } from '../stemEngine/types'

/**
 * 자소 사이 틈 = 모든 계산(형태 · 펜 · 촉 · 대비 · 휨 · 부리 · 모서리 · 질감) 뒤 맨 마지막 후보정(하니무스 12-15).
 * 자소마다 따로 그린 잉크끼리 재서, 틈보다 가까우면
 * - 'cut'  흰 선: 뒤에 쓴 자소를 앞 자소 잉크 + 틈만큼 깎는다
 * - 'push' 밀어내기: 뒤에 쓴 자소를 앞 자소에서 멀어지는 쪽으로 옮겨 틈만큼 빈 공간을 낸다(최대 80u)
 * 앞뒤는 필순: 자소 안 가장 앞 줄기 번호가 작은 쪽이 먼저 쓴 자소(「위」 = ㅇ → ㅜ → ㅣ).
 */
export type GapMode = 'off' | 'cut' | 'push'

type Vec = [number, number]

/** 자소 묶음 이름: 첫닿자 CH0 · 쌍닿자 뒤 CH1 · 홀자(섞임 홀자 조각까지) JU · 받침 JO0 · JO1 */
export const jamoKey = (tag: string) => (tag.startsWith('JU') ? 'JU' : tag || '?')

export function jamoGroups(stems: readonly Stem[]): Stem[][] {
  const m = new Map<string, Stem[]>()
  for (const s of stems) {
    const k = jamoKey(s.tag)
    m.set(k, [...(m.get(k) ?? []), s])
  }
  return [...m.values()].sort((a, b) => Math.min(...a.map((s) => s.n)) - Math.min(...b.map((s) => s.n)))
}

function area(mp: MultiPolygon): number {
  let a = 0
  for (const poly of mp) poly.forEach((ring, i) => {
    let s = 0
    for (let k = 0; k < ring.length - 1; k++) s += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
    a += (i === 0 ? 1 : -1) * Math.abs(s / 2)
  })
  return a
}

function grow(ink: MultiPolygon, d: number): MultiPolygon {
  if (d <= 0) return ink
  const paths = ink.map((poly) => poly[0].slice(0, -1).map(([x, y]) => ({ x, y })))
  const out = inflatePathsD(paths, d, JoinType.Round, EndType.Polygon, 2, 8, 0.0005)
  const rings = out.map((p) => { const r = p.map((q): Vec => [q.x, q.y]); return [...r, r[0]] }).filter((r) => r.length >= 4)
  return rings.length ? union(rings.map((r) => [r])) : []
}

interface Box { x0: number; y0: number; x1: number; y1: number }
function boxOf(mp: MultiPolygon): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const poly of mp) for (const [x, y] of poly[0] ?? []) {
    b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y)
  }
  return b
}
const apart = (a: Box, b: Box, g: number) => a.x1 + g < b.x0 || b.x1 + g < a.x0 || a.y1 + g < b.y0 || b.y1 + g < a.y0

/** a 잉크에서 g보다 가까운 b 잉크가 있나 */
function tooClose(a: MultiPolygon, b: MultiPolygon, g: number): boolean {
  if (!a.length || !b.length || apart(boxOf(a), boxOf(b), g)) return false
  return area(intersection(grow(a, g * 0.98), b)) > 1e-7
}

const shift = (mp: MultiPolygon, dx: number, dy: number): MultiPolygon =>
  mp.map((poly) => poly.map((ring) => ring.map(([x, y]): Vec => [x + dx, y + dy])))

const PUSH_MAX = 0.08
const PUSH_STEP = 0.002

/** 자소 잉크들(필순 차례)을 틈 규칙으로 맞춰 하나로 합친다 */
export function settleGaps(inks: readonly MultiPolygon[], gap: number, mode: GapMode): MultiPolygon {
  const placed: MultiPolygon[] = []
  for (const ink0 of inks) {
    let ink = ink0
    if (mode !== 'off' && gap > 0 && ink.length) {
      const near = placed.filter((a) => tooClose(a, ink, gap))
      if (near.length && mode === 'cut') {
        ink = difference(ink, grow(union(near[0], ...near.slice(1)), gap))
      } else if (near.length && mode === 'push') {
        // 앞 자소들 가운데에서 이 자소 가운데로 가는 쪽으로 민다
        const a = boxOf(union(near[0], ...near.slice(1))), b = boxOf(ink)
        let dx = (b.x0 + b.x1) / 2 - (a.x0 + a.x1) / 2, dy = (b.y0 + b.y1) / 2 - (a.y0 + a.y1) / 2
        const L = Math.hypot(dx, dy) || 1
        dx /= L; dy /= L
        if (!Number.isFinite(dx) || (dx === 0 && dy === 0)) dy = 1
        for (let t = PUSH_STEP; t <= PUSH_MAX + 1e-9; t += PUSH_STEP) {
          const moved = shift(ink0, dx * t, dy * t)
          ink = moved
          if (!placed.some((p) => tooClose(p, moved, gap))) break
        }
      }
    }
    placed.push(ink)
  }
  const all = placed.filter((g) => g.length)
  return all.length ? union(all[0], ...all.slice(1)) : []
}
