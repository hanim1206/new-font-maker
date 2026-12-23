import type { Stem } from '../stemEngine/types'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { buildContourFontBuffer, type ContourGlyphInput, type FontGeneratorResult } from '../../src/services/fontGenerator'
import { otfToTtf } from '../../src/services/ttfFromOtf'
import { inkToFontContours, pointCount } from './contours'
import { advanceOf, inkShiftOf, stemGlyphInk, type StemFontSettings } from './glyphs'

/** 점 줄이기(u): 질감 · 망점이 꺼져 있으면 1u, 켜져 있으면 0.5u(설계 board/beaver/2026-12-16-줄기-OTF-TTF-설계.md 4절) */
export const epsilonOf = (s: StemFontSettings) => (s.st.rough || s.st.bleed || s.st.ht ? 0.5 : 1)

export interface StemFontResult {
  otf: FontGeneratorResult
  ttf?: ArrayBuffer
  /** 뼈대가 있어 그린 글자 · 뼈대가 없어 뺀 글자 수 · 그리다 실패한 글자 */
  made: number
  missing: number
  failed: string[]
  pointsPerGlyph: number
  ms: { ink: number; build: number; ttf: number }
}

/** 한글 11,172자 가운데 뼈대가 있는 글자만 그려 OTF(+ TTF)로 묶는다. 뼈대 없는 글자는 아직 넣지 않는다(빌려 채우기는 G2). */
export async function exportStemFont(
  avg: ReadonlyMap<string, Stem[]>,
  settings: StemFontSettings,
  options: {
    familyName: string; asciiFamilyName?: string; ttf?: boolean; epsilon?: number; only?: readonly string[]
    /** 글자 잉크를 따로 그리는 길(시험판: 직접 그은 휨 · 줄기 고치기까지 화면 그대로). 없으면 stemGlyphInk */
    inkFor?: (char: string, stems: Stem[]) => MultiPolygon | null
    /** 글자마다 폭이 다른 꼴(세우기): 글자 폭 · 왼쪽으로 옮길 양(u). 없으면 모든 글자가 설정 값 하나 */
    metricsFor?: (char: string) => { advance: number; shift: number }
    /** 그린 글자 수 알림. 주면 40자마다 한 번 쉬어 화면이 멈추지 않게 함 */
    onProgress?: (done: number, total: number) => void
    /** 취소(창을 닫고 「예」): 쉴 때마다 보고 멈춘다 */
    signal?: AbortSignal
  },
): Promise<StemFontResult> {
  const epsilon = options.epsilon ?? epsilonOf(settings)
  const advance = Math.round(advanceOf(settings))
  const shift = inkShiftOf(settings)
  const t0 = performance.now()
  const glyphs: ContourGlyphInput[] = []
  const failed: string[] = []
  let missing = 0, points = 0
  const chars = options.only ?? Array.from({ length: 11172 }, (_, i) => String.fromCharCode(0xac00 + i))
  const total = chars.filter((c) => avg.has(c)).length
  for (const ch of chars) {
    const stems = avg.get(ch)
    if (!stems) { missing++; continue }
    if (options.onProgress && (glyphs.length + failed.length) % 40 === 0) {
      options.onProgress(glyphs.length + failed.length, total)
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (options.signal?.aborted) throw new DOMException('폰트 만들기를 취소했어요.', 'AbortError')
    }
    try {
      const ink = options.inkFor ? options.inkFor(ch, stems) : stemGlyphInk(stems, settings)
      const own = options.metricsFor?.(ch)
      const contours = ink ? inkToFontContours(ink, { shift: own?.shift ?? shift, epsilon }) : []
      points += pointCount(contours)
      glyphs.push({ unicode: ch.codePointAt(0)!, advanceWidth: own ? Math.round(own.advance) : advance, contours })
    } catch (error) {
      console.error(`줄기 글자 실패: ${ch}`, error)
      failed.push(ch)
    }
  }
  const t1 = performance.now()
  const otf = await buildContourFontBuffer(glyphs, { familyName: options.familyName, asciiFamilyName: options.asciiFamilyName, weightClass: settings.weight })
  const t2 = performance.now()
  const ttf = options.ttf && otf.bytes ? otfToTtf(otf.bytes) : undefined
  const t3 = performance.now()
  return {
    otf, ttf, made: glyphs.length, missing, failed,
    pointsPerGlyph: glyphs.length ? Math.round(points / glyphs.length) : 0,
    ms: { ink: Math.round(t1 - t0), build: Math.round(t2 - t1), ttf: Math.round(t3 - t2) },
  }
}
