import type { Stem } from '../stemEngine/types'
import type { StemEdit, StemEdits } from './editStems'

/**
 * 닿자 가족 범위 [임시] (하니무스 노트 12-15 18:29 「닿자 가족에서 공통 영역 스타일 공통 적용」, 안 P7-6).
 * 한 글자에서 첫닿자 줄기를 고치면, 고른 범위(이 글자만 · 같은 닿자 · 닿자 가족)의 다른 글자 첫닿자에도 같은 고침을 옮긴다.
 * 가족 표와 「같이 바뀌는 줄기」 고르는 법은 눈으로 보려고 넣은 값 — 줄기 사전 규칙 아님. 받침은 아직 안 옮긴다.
 */
export type Scope = 'glyph' | 'same' | 'family'

const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ']
/** 닿자 → 가족 뿌리 */
export const ROOT: Readonly<Record<string, string>> = {
  ㄱ: 'ㄱ', ㅋ: 'ㄱ', ㄲ: 'ㄱ',
  ㄴ: 'ㄴ', ㄷ: 'ㄴ', ㅌ: 'ㄴ', ㄸ: 'ㄴ',
  ㄹ: 'ㄹ',
  ㅁ: 'ㅁ', ㅂ: 'ㅁ', ㅍ: 'ㅁ', ㅃ: 'ㅁ',
  ㅅ: 'ㅅ', ㅈ: 'ㅅ', ㅊ: 'ㅅ', ㅆ: 'ㅅ', ㅉ: 'ㅅ',
  ㅇ: 'ㅇ', ㅎ: 'ㅇ',
}

/** 글자의 첫닿자(한글 음절이 아니면 null) */
export function choOf(char: string): string | null {
  const code = char.codePointAt(0) ?? 0
  if (code < 0xac00 || code > 0xd7a3) return null
  return CHO[Math.floor((code - 0xac00) / 588)]
}

/** 가족 이름(범위 단추에 보이는 닿자들) */
export const familyOf = (cho: string): string[] => CHO.filter((c) => ROOT[c] === ROOT[cho])

type Vec = [number, number]
const mean = (s: Stem, axis: 0 | 1) => s.points.reduce((a, p) => a + p[axis], 0) / s.points.length
const pick = (list: Stem[], by: (s: Stem) => number): Stem | undefined => list.length ? list.reduce((a, b) => (by(b) < by(a) ? b : a)) : undefined

/**
 * 한 닿자 묶음(자리 tag 하나)에서 가족이 같이 쓰는 줄기에 몫 이름을 붙인다. 줄기 번호 → 몫.
 * ㄱ 가족: 위 가로줄기 · 꺾여 내려오는 줄기 / ㄴ 가족: 세로줄기 · 아래 가로줄기 / ㅁ 가족: 두 세로줄기 · 아래 가로줄기
 * ㅅ 가족: 삐침 · 내림 / ㅇ 가족: 둥근줄기 / ㄹ: 차례대로
 */
export function rolesOf(stems: readonly Stem[], tag: string, root: string): Map<number, string> {
  const own = stems.filter((s) => s.tag === tag)
  const named = (...names: string[]) => own.filter((s) => names.includes(s.name))
  const out = new Map<number, string>()
  const put = (s: Stem | undefined, role: string) => { if (s && !out.has(s.n)) out.set(s.n, role) }
  const bars = named('가로줄기'), posts = named('세로줄기')
  switch (root) {
    case 'ㄱ':
      put(pick(bars, (s) => mean(s, 1)), 'top')
      put(named('삐침', '세로줄기', '내림')[0], 'fall')
      break
    case 'ㄴ':
      put(pick(posts, (s) => mean(s, 0)), 'post')
      put(pick(bars, (s) => -mean(s, 1)), 'floor')
      break
    case 'ㅁ':
      put(pick(posts, (s) => mean(s, 0)), 'left')
      put(pick(posts, (s) => -mean(s, 0)), 'right')
      put(pick(bars, (s) => -mean(s, 1)), 'floor')
      break
    case 'ㅅ':
      put(named('삐침')[0], 'left')
      put(named('내림')[0], 'right')
      break
    case 'ㅇ':
      put(named('둥근줄기')[0], 'ring')
      break
    default:
      own.forEach((s, i) => put(s, `${s.name}${i}`))
  }
  return out
}

const sizeOf = (stems: readonly Stem[], tag: string): Vec => {
  const pts = stems.filter((s) => s.tag === tag).flatMap((s) => s.points)
  if (!pts.length) return [1, 1]
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  return [Math.max(...xs) - Math.min(...xs) || 1, Math.max(...ys) - Math.min(...ys) || 1]
}

const choTags = (stems: readonly Stem[]) => [...new Set(stems.filter((s) => s.tag.startsWith('CH')).map((s) => s.tag))]

/** 이 고침이 범위에 따라 다른 글자에도 먹는가 */
export function reaches(srcChar: string, dstChar: string, scope: Scope): boolean {
  if (srcChar === dstChar) return true
  const a = choOf(srcChar), b = choOf(dstChar)
  if (!a || !b || scope === 'glyph') return false
  return scope === 'same' ? a === b : ROOT[a] === ROOT[b]
}

/**
 * srcChar에서 고친 값(첫닿자 줄기만)을 dstChar의 줄기 번호로 옮긴다.
 * 옮김 거리는 두 닿자 묶음의 크기 비로 줄이고 늘인다(작은 ㄱ에는 작게). 두께 몫은 그대로.
 * 쌍닿자는 묶음(CH0 · CH1)마다 같은 고침을 받는다(ㄲ = ㄱ 두 번).
 */
export function spreadEdits(srcChar: string, srcStems: readonly Stem[], srcEdits: StemEdits, dstChar: string, dstStems: readonly Stem[], scope: Scope): StemEdits {
  if (srcChar === dstChar) return srcEdits
  if (!reaches(srcChar, dstChar, scope)) return {}
  const root = ROOT[choOf(srcChar)!]
  const byN = new Map(srcStems.map((s) => [s.n, s]))
  const out: Record<number, StemEdit> = {}
  for (const key of Object.keys(srcEdits)) {
    const n = Number(key), stem = byN.get(n), edit = srcEdits[n]
    if (!stem || !edit || !stem.tag.startsWith('CH')) continue
    const role = rolesOf(srcStems, stem.tag, root).get(n)
    if (!role) continue
    const [sw, sh] = sizeOf(srcStems, stem.tag)
    for (const tag of choTags(dstStems)) {
      const [dw, dh] = sizeOf(dstStems, tag)
      for (const [dn, dRole] of rolesOf(dstStems, tag, root)) {
        if (dRole !== role) continue
        out[dn] = { dx: edit.dx * dw / sw, dy: edit.dy * dh / sh, k: edit.k }
      }
    }
  }
  return out
}
