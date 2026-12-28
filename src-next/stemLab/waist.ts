import type { Stem } from '../stemEngine/types'
import { applyEdits, type StemEdits } from './editStems'

/**
 * 무게 중심 [임시]: 바깥 틀(글자 키 · 기둥 위아래 끝)은 두고 안쪽 허리선에 걸린 줄기만 같이 올리고 내린다.
 * 근거 = 11-21 재기(네모틀 42벌: 무게 중심은 잉크 가운데가 아니라 곁줄기 · 보 높이와 첫닿자 밑). 줄기 엔진으로 다시 잰 값은 아님.
 * d = 옮김(em, 아래 +).
 * - 세로홀자(보 없음): 곁줄기 · 걸침을 d만큼(기둥을 따라 미끄러짐), 첫닿자는 위 끝을 두고 밑 끝이 d만큼(받침이 있으면 d/2).
 * - 가로 · 섞임홀자(보 있음): 보와 보 위 줄기는 d만큼, 보 아래로 내려가는 줄기는 아래 끝을 두고 늘고 줆,
 *   첫닿자는 위 끝을 두고 밑 끝이 d만큼, 받침은 아래 끝을 두고 위 끝이 d만큼.
 */
type Vec = [number, number]
const span = (stems: readonly Stem[]): [number, number] | null => {
  const ys = stems.flatMap((s) => s.points.map((p) => p[1]))
  return ys.length ? [Math.min(...ys), Math.max(...ys)] : null
}
const mapY = (s: Stem, f: (y: number) => number): Stem => ({ ...s, points: s.points.map(([x, y]): Vec => [x, f(y)]) }) as Stem
const MIN = 0.4

export function applyWaist(input: readonly Stem[], d: number): Stem[] {
  if (!d) return input as Stem[]
  let stems = input as Stem[]
  const isCH = (s: Stem) => s.tag.startsWith('CH'), isJO = (s: Stem) => s.tag.startsWith('JO'), isJU = (s: Stem) => s.tag.startsWith('JU')
  const beams = stems.filter((s) => isJU(s) && s.name === '보')
  // 한쪽 끝을 두고 다른 끝을 d만큼(묶음째 같은 비라 묶음 안 닿음은 그대로). 너무 눌리지 않게 처음 높이의 40%까지만
  const stretch = (pick: (s: Stem) => boolean, keep: 'top' | 'bottom', move: number) => {
    const b = span(stems.filter(pick))
    if (!b) return
    const h = b[1] - b[0]
    if (h <= 0) return
    const k = Math.max(MIN, (keep === 'top' ? h + move : h - move) / h)
    stems = stems.map((s) => pick(s) ? mapY(s, (y) => keep === 'top' ? b[0] + (y - b[0]) * k : b[1] - (b[1] - y) * k) : s)
  }
  // 곁줄기 · 걸침(섞임홀자의 세로 쪽 포함)
  const side: Record<number, { dx: number; dy: number; k: number }> = {}
  for (const s of stems) if (isJU(s) && (s.name === '곁줄기' || s.name === '걸침')) side[s.n] = { dx: 0, dy: d, k: 1 }
  if (beams.length) {
    const beamY = Math.min(...beams.map((s) => span([s])![0]))
    const horiz = (s: Stem) => isJU(s) && s.tag !== 'JU_V0' && s.name !== '곁줄기' && s.name !== '걸침'
    stems = stems.map((s) => {
      if (!horiz(s)) return s
      const b = span([s])!
      if (s.name === '보' || b[1] <= beamY + 1e-6) return mapY(s, (y) => y + d)
      // 보 아래로 내려가는 줄기(ㅜ ㅠ 짧은기둥): 아래 끝 고정
      const h = b[1] - b[0], k = Math.max(MIN, (h - d) / (h || 1))
      return mapY(s, (y) => b[1] - (b[1] - y) * k)
    })
    stretch(isJO, 'bottom', d)
  }
  // 세로홀자 + 받침: 첫닿자 밑이 받침에 닿지 않게 절반만 [임시]
  stretch(isCH, 'top', !beams.length && stems.some(isJO) ? d / 2 : d)
  return Object.keys(side).length ? applyEdits(stems, side as StemEdits) : stems
}
