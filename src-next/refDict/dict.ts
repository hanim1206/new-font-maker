/**
 * 사전 먼저 분석기 · 줄기 사전 읽기.
 * 평균 글자 줄기 꾸러미(stemLab/data avg-<굵기>.json 꼴: nm 이름 · tg 자소 자리 · g 글자 → 줄기)를 푼다.
 */
import type { DictStem } from './model'
import type { Pt } from './nib'

type Packed = [number, number, number[], number | number[], ...unknown[]]
export interface AvgFile { nm: string[]; tg: string[]; g: Record<string, Packed[]>; fail?: string[] }

const U = 1000

export function unpackGlyph(file: AvgFile, list: Packed[]): DictStem[] {
  return list.map((s): DictStem => {
    const [n, name, flat, t] = s
    const points: Pt[] = []
    for (let i = 0; i < flat.length; i += 2) points.push([flat[i] / U, flat[i + 1] / U])
    if (Array.isArray(t)) {
      const tt = s[4] as [number, number] | 0
      const mean = tt ? (tt[0] + tt[1]) / 2 : t.reduce((a, v) => a + v, 0) / t.length
      return { n, name: file.nm[name], tag: file.tg[s[5] as number] ?? '', closed: true, points, thickness: mean / U, rel: { head: null, tail: null } }
    }
    const [, , head, tail, tag] = s.slice(4) as [number, number, number | null, number | null, number]
    return { n, name: file.nm[name], tag: file.tg[tag] ?? '', closed: false, points, thickness: t / U, rel: { head: head ?? null, tail: tail ?? null } }
  })
}

export class Dict {
  private files: AvgFile[]
  constructor(files: AvgFile[]) { this.files = files }
  has(ch: string): boolean { return this.files.some((f) => ch in f.g) }
  get(ch: string): DictStem[] | null {
    for (const f of this.files) if (ch in f.g) return unpackGlyph(f, f.g[ch])
    return null
  }
  chars(): string[] { return [...new Set(this.files.flatMap((f) => Object.keys(f.g)))] }
}

/** 잉크 상자(중심선 ± 반 두께) */
export function inkBox(stems: DictStem[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const s of stems) for (const [x, y] of s.points) {
    const h = s.thickness / 2
    if (x - h < x0) x0 = x - h
    if (x + h > x1) x1 = x + h
    if (y - h < y0) y0 = y - h
    if (y + h > y1) y1 = y + h
  }
  return { x0, y0, x1, y1 }
}

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
export function jamoOf(ch: string): { cho: string; jung: string; jong: string } | null {
  const c = ch.charCodeAt(0) - 0xac00
  if (c < 0 || c > 11171) return null
  return { cho: CHO[Math.floor(c / 588)], jung: JUNG[Math.floor((c % 588) / 28)], jong: JONG[c % 28] }
}
/** 줄기 자리 꼬리표(CH0 · JU0 · JU_H0 · JO1 …) → 자소 */
export function jamoOfTag(ch: string, tag: string): string {
  const j = jamoOf(ch)
  if (!j) return ''
  if (tag.startsWith('CH')) return j.cho
  if (tag.startsWith('JU')) return j.jung
  return j.jong
}
