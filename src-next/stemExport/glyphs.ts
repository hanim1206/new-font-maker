import type { MultiPolygon } from '../../src/services/polygonBoolean'
import type { Stem } from '../stemEngine/types'
import { inkOf, lookOf, makeGlyph, stemT } from '../stemLab/StemLabPage'
import { PLAIN_STYLE, type GlyphStyle } from '../stemLab/style'
import { spectrumBends } from '../stemLab/presets'
import type { GapMode } from '../stemLab/spacing'
import type { Preset, Weight } from '../stemLab/data'

/**
 * 폰트로 뽑을 값 = 줄기 시험판 「값 복사」 JSON(stemLab: 1)에서 글자 모양에 닿는 것만.
 * G0(12-16)는 형태 · 도구 · 굵기 · 틈 · 자간 · 붓 스펙트럼까지. 글자별 줄기 고침(edits) · 압력 점(pressPts) · 내가 그은 붓(source mine) · 그리드는 아직 안 읽는다.
 */
export interface StemFontSettings {
  weight: Weight
  /** 뼈대 프리셋(없으면 지금 쓰는 것) */
  preset?: Preset
  st: GlyphStyle
  /** 붓 스펙트럼 막대 값 · 다시 뽑기 씨앗 */
  spec: number
  seed: number
  /** 틈 막대(그 굵기 가장 얇은 줄기 두께의 %) · 틈 켬/끔 */
  gapPct: number
  space: GapMode
  /** 자간(u) */
  track: number
}

export const DEFAULT_STEM_FONT_SETTINGS: StemFontSettings = { weight: 400, st: PLAIN_STYLE, spec: 0, seed: 0, gapPct: 20, space: 'on', track: 0 }

/** 「값 복사」 JSON → 설정. 모르는 칸은 처음 값. 아직 안 읽는 칸이 있으면 ignored에 이름을 돌려준다. */
export function settingsFromSnapshot(json: string): { settings: StemFontSettings; ignored: string[] } {
  const v = JSON.parse(json) as Record<string, unknown>
  if (v.stemLab !== 1) throw new Error('줄기 시험판 값(stemLab: 1)이 아닙니다.')
  const d = DEFAULT_STEM_FONT_SETTINGS
  const num = (x: unknown, fallback: number) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback)
  const st = { ...PLAIN_STYLE, ...(v.st as Partial<GlyphStyle> | undefined) }
  // 「값 복사」는 압력을 빼고 담는다(pressPts 따로). G0는 평평한 압력.
  st.press = PLAIN_STYLE.press; st.pressV = PLAIN_STYLE.pressV; st.pressO = PLAIN_STYLE.pressO
  const ignored: string[] = []
  if (v.edits && Object.keys(v.edits as object).length) ignored.push('edits')
  if (Array.isArray(v.pressPts) && v.pressPts.length) ignored.push('pressPts')
  if (v.source === 'mine') ignored.push('source:mine')
  if (v.gridKind && v.gridKind !== 'none') ignored.push('grid')
  const weight = num(v.weight, d.weight) as Weight
  return {
    settings: { weight, st, spec: num(v.spec, d.spec), seed: num(v.seed, d.seed), gapPct: num(v.gapPct, d.gapPct), space: (v.space as GapMode) ?? d.space, track: num(v.track, d.track) },
    ignored,
  }
}

/**
 * 뼈대 칸 = 노토 글자 단위 그대로(UPM 1000, 밑선 880, 한글 글자 폭 920u · 잉크는 460u 가운데 — 🐢 12-16 확인).
 * 글자 폭 = 920 × 너비 + 자간. 너비는 500u 가운데로 늘이므로(style.ts shape) 잉크 가운데는 500 − 40 × 너비로 옮겨 간다.
 */
export const NOTO_FRAME = { advance: 920, center: 460 } as const
export const advanceOf = (s: StemFontSettings) => NOTO_FRAME.advance * s.st.width + s.track
/** 폰트 x = 1000 × 잉크 x − inkShiftOf(s) */
export const inkShiftOf = (s: StemFontSettings) => (500 + (NOTO_FRAME.center - 500) * s.st.width) - advanceOf(s) / 2

/** 시험판 화면과 같은 길로 한 글자 잉크(em 0–1, y 아래로). 뼈대 없는 글자는 null */
export function stemGlyphInk(stems: Stem[] | undefined, s: StemFontSettings): MultiPolygon | null {
  if (!stems) return null
  const thick = 1
  const gap = ((s.gapPct / 100) * stemT(s.weight, s.preset)[1] * thick) / 1000
  const made = makeGlyph(stems, spectrumBends(s.spec, s.seed), thick, gap, 'keep', s.st)
  return inkOf(made.stems, made.cuts, gap, lookOf(s.st, s.space), stems)
}
