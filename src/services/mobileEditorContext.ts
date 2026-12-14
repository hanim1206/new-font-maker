import { CHOSEONG_LIST, JONGSEONG_LIST, JUNGSEONG_LIST } from '../data/Hangul'
import { adoptFamilyStrokes, familyOfSyllable, hasFamilyStrokes, wholeJamoStrokes } from '../utils/jamoContextStrokes'
import { easeBendForFamily } from '../utils/giyeokBendEase'
import type {
  BoxConfig,
  DecomposedSyllable,
  JamoData,
  LayoutType,
  MobileEditorPart,
  Part,
  StrokeDataV2,
  StrokeLinecap,
  StrokeLinejoin,
  StrokeRenderStyle,
} from '../types'
import { classifyJungseong } from '../utils/hangulUtils'
import { COMPOUND_JONGSEONG } from '../utils/jamoLinkUtils'
import { DEFAULT_HORIZONTAL_INK_ENDS, getJamoRenderBox } from '../utils/jamoGeometry'
import { inkInsideShiftOf } from './inkBoundShift'
import { placeStemStroke } from './stemBend'

const CHOSEONG_CAROUSEL = [
  'ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
  'ㄲ', 'ㄸ', 'ㅃ', 'ㅆ', 'ㅉ',
]

const JUNGSEONG_CAROUSEL = [
  'ㅗ', 'ㅛ', 'ㅜ', 'ㅠ', 'ㅡ',
  'ㅏ', 'ㅑ', 'ㅓ', 'ㅕ', 'ㅣ',
  'ㅐ', 'ㅔ', 'ㅒ', 'ㅖ',
  'ㅘ', 'ㅙ', 'ㅚ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅢ',
]

const JONGSEONG_CAROUSEL = [
  'ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
  'ㄲ', 'ㄳ', 'ㄵ', 'ㄶ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅄ', 'ㅆ',
]

export interface SyllableJamoChars {
  choseong: string
  jungseong: string
  jongseong: string
}

export interface RenderedStrokeTarget {
  editorPart: MobileEditorPart
  renderPart: Part
  jamo: JamoData
  stroke: StrokeDataV2
  box: BoxConfig
}

export interface JamoContextPreview {
  id: string
  label: string
  syllable: string | null
  active: boolean
}

export function getSyllableJamoChars(char: string): SyllableJamoChars {
  const code = char.charCodeAt(0) - 0xac00
  if (code < 0 || code > 11171) {
    return { choseong: 'ㄱ', jungseong: 'ㅗ', jongseong: 'ㅁ' }
  }
  return {
    choseong: CHOSEONG_LIST[Math.floor(code / 588)],
    jungseong: JUNGSEONG_LIST[Math.floor((code % 588) / 28)],
    jongseong: JONGSEONG_LIST[code % 28],
  }
}

export function composeSyllable(chars: SyllableJamoChars): string {
  const choseongIndex = (CHOSEONG_LIST as readonly string[]).indexOf(chars.choseong)
  const jungseongIndex = (JUNGSEONG_LIST as readonly string[]).indexOf(chars.jungseong)
  const jongseongIndex = (JONGSEONG_LIST as readonly string[]).indexOf(chars.jongseong)
  if (choseongIndex < 0 || jungseongIndex < 0 || jongseongIndex < 0) return '곰'
  return String.fromCharCode(0xac00 + choseongIndex * 588 + jungseongIndex * 28 + jongseongIndex)
}

const CONTEXT_CHOSEONG = ['ㄱ', 'ㄴ', 'ㄹ', 'ㅁ', 'ㅅ']
const CONTEXT_JUNGSEONG = {
  vertical: ['ㅏ', 'ㅓ', 'ㅣ', 'ㅐ', 'ㅔ'],
  horizontal: ['ㅗ', 'ㅜ', 'ㅡ', 'ㅛ', 'ㅠ'],
  mixed: ['ㅘ', 'ㅝ', 'ㅚ', 'ㅟ', 'ㅢ'],
} as const
const CONTEXT_JONGSEONG = ['ㄱ', 'ㄴ', 'ㄹ', 'ㅁ', 'ㅇ']

export function getLayoutContextSyllables(syllable: string, layoutType: LayoutType): string[] {
  if (layoutType === 'choseong-only') return [syllable, ...CONTEXT_CHOSEONG].filter((value, index, values) => values.indexOf(value) === index).slice(0, 5)
  if (layoutType === 'jungseong-vertical-only') return [syllable, ...CONTEXT_JUNGSEONG.vertical].filter((value, index, values) => values.indexOf(value) === index).slice(0, 5)
  if (layoutType === 'jungseong-horizontal-only') return [syllable, ...CONTEXT_JUNGSEONG.horizontal].filter((value, index, values) => values.indexOf(value) === index).slice(0, 5)
  if (layoutType === 'jungseong-mixed-only') return [syllable, ...CONTEXT_JUNGSEONG.mixed].filter((value, index, values) => values.indexOf(value) === index).slice(0, 5)

  const vowelKind = layoutType.includes('mixed') ? 'mixed' : layoutType.includes('horizontal') ? 'horizontal' : 'vertical'
  const hasFinal = layoutType.includes('jongseong')
  const generated = CONTEXT_CHOSEONG.map((choseong, index) => composeSyllable({
    choseong,
    jungseong: CONTEXT_JUNGSEONG[vowelKind][index],
    jongseong: hasFinal ? CONTEXT_JONGSEONG[index] : '',
  }))
  return [syllable, ...generated].filter((value, index, values) => values.indexOf(value) === index).slice(0, 5)
}

export function getJamoCandidates(part: MobileEditorPart): string[] {
  if (part === 'CH') return CHOSEONG_CAROUSEL
  if (part === 'JU') return JUNGSEONG_CAROUSEL
  return JONGSEONG_CAROUSEL
}

/** 빠른 탐색 중심에서는 정밀하게, 바깥에서는 더 빠르게 후보를 넘긴다. */
export function getAcceleratedQuickPickOffset(movementX: number): number {
  const direction = Math.sign(movementX)
  const distance = Math.abs(movementX)
  if (distance < 12) return 0

  const effectiveDistance = distance - 12
  const linearSteps = effectiveDistance / 22
  const acceleratedSteps = (effectiveDistance * effectiveDistance) / 1800
  return direction * Math.max(1, Math.round(linearSteps + acceleratedSteps))
}

function charForPart(chars: SyllableJamoChars, part: MobileEditorPart): string {
  if (part === 'CH') return chars.choseong
  if (part === 'JU') return chars.jungseong
  return chars.jongseong
}

export function replaceSyllablePart(
  syllable: string,
  part: MobileEditorPart,
  jamoChar: string
): string {
  const chars = getSyllableJamoChars(syllable)
  if (part === 'CH') chars.choseong = jamoChar
  else if (part === 'JU') chars.jungseong = jamoChar
  else chars.jongseong = jamoChar
  return composeSyllable(chars)
}

export function getCarouselSyllables(
  syllable: string,
  part: MobileEditorPart
): { previous: string; current: string; next: string } {
  if (part === 'CH' && CHOSEONG_CAROUSEL.includes(syllable)) {
    const currentIndex = CHOSEONG_CAROUSEL.indexOf(syllable)
    return {
      previous: CHOSEONG_CAROUSEL[(currentIndex - 1 + CHOSEONG_CAROUSEL.length) % CHOSEONG_CAROUSEL.length],
      current: syllable,
      next: CHOSEONG_CAROUSEL[(currentIndex + 1) % CHOSEONG_CAROUSEL.length],
    }
  }
  const chars = getSyllableJamoChars(syllable)
  const currentJamo = charForPart(chars, part)
  const candidates = getJamoCandidates(part)
  const currentIndex = Math.max(0, candidates.indexOf(currentJamo))
  const previousJamo = candidates[(currentIndex - 1 + candidates.length) % candidates.length]
  const nextJamo = candidates[(currentIndex + 1) % candidates.length]
  return {
    previous: replaceSyllablePart(syllable, part, previousJamo),
    current: syllable,
    next: replaceSyllablePart(syllable, part, nextJamo),
  }
}

/**
 * 현재 활성 자소를 대표적인 조합 문맥에 넣어 비교한다.
 * 완성 자소 복사본을 만들지 않고 음절만 바꾸므로 모든 카드는 같은 기본형 데이터를 사용한다.
 */
export function getJamoContextPreviews(
  syllable: string,
  part: MobileEditorPart
): JamoContextPreview[] {
  const current = getSyllableJamoChars(syllable)
  const vowelType = classifyJungseong(current.jungseong)

  if (part === 'JU') {
    const hasFinal = current.jongseong !== ''
    return [
      { id: 'giyeok', label: 'ㄱ 초성', syllable: composeSyllable({ choseong: 'ㄱ', jungseong: current.jungseong, jongseong: '' }), active: current.choseong === 'ㄱ' && !hasFinal },
      { id: 'giyeok-final', label: 'ㄱ 초성+받침', syllable: composeSyllable({ choseong: 'ㄱ', jungseong: current.jungseong, jongseong: 'ㄴ' }), active: current.choseong === 'ㄱ' && hasFinal },
      { id: 'mieum', label: 'ㅁ 초성', syllable: composeSyllable({ choseong: 'ㅁ', jungseong: current.jungseong, jongseong: '' }), active: current.choseong === 'ㅁ' && !hasFinal },
      { id: 'mieum-final', label: 'ㅁ 초성+받침', syllable: composeSyllable({ choseong: 'ㅁ', jungseong: current.jungseong, jongseong: 'ㄴ' }), active: current.choseong === 'ㅁ' && hasFinal },
    ]
  }

  if (part === 'CH') {
    const consonant = CHOSEONG_CAROUSEL.includes(syllable) ? syllable : current.choseong
    const hasFinal = current.jongseong !== ''
    const isVertical = vowelType === 'vertical'
    const isHorizontal = vowelType === 'horizontal'
    return [
      {
        id: 'standalone',
        label: '단독 사용',
        syllable: consonant,
        active: syllable === consonant,
      },
      {
        id: 'vertical-no-final',
        label: '세로모음',
        syllable: composeSyllable({ choseong: consonant, jungseong: 'ㅏ', jongseong: '' }),
        active: isVertical && !hasFinal,
      },
      {
        id: 'vertical-with-final',
        label: '세로모음+받침',
        syllable: composeSyllable({ choseong: consonant, jungseong: 'ㅏ', jongseong: 'ㄹ' }),
        active: isVertical && hasFinal,
      },
      {
        id: 'horizontal-no-final',
        label: '가로모음',
        syllable: composeSyllable({ choseong: consonant, jungseong: 'ㅗ', jongseong: '' }),
        active: isHorizontal && !hasFinal,
      },
      {
        id: 'horizontal-with-final',
        label: '가로모음+받침',
        syllable: composeSyllable({ choseong: consonant, jungseong: 'ㅗ', jongseong: 'ㅁ' }),
        active: isHorizontal && hasFinal,
      },
    ]
  }

  const consonant = current.jongseong
  const compoundEntries = Object.entries(COMPOUND_JONGSEONG)
  const preferredCompound = compoundEntries.find(([compound, [first, second]]) => (
    compound === 'ㄶ' && (first === consonant || second === consonant)
  ))
  const frontCompound = preferredCompound?.[1][0] === consonant
    ? preferredCompound[0]
    : compoundEntries.find(([, [first]]) => first === consonant)?.[0]
  const backCompound = preferredCompound?.[1][1] === consonant
    ? preferredCompound[0]
    : compoundEntries.find(([, [, second]]) => second === consonant)?.[0]
  const isCompound = consonant in COMPOUND_JONGSEONG
  const canBeSingleFinal = consonant !== ''
    && !isCompound
    && (JONGSEONG_LIST as readonly string[]).includes(consonant)

  return [
    {
      id: 'single-final',
      label: '홑받침',
      syllable: canBeSingleFinal ? syllable : null,
      active: canBeSingleFinal,
    },
    {
      id: 'compound-front',
      label: '겹받침 · 앞',
      syllable: frontCompound
        ? composeSyllable({ choseong: 'ㅇ', jungseong: 'ㅏ', jongseong: frontCompound })
        : null,
      active: false,
    },
    {
      id: 'compound-back',
      label: '겹받침 · 뒤',
      syllable: backCompound
        ? composeSyllable({ choseong: 'ㅇ', jungseong: 'ㅏ', jongseong: backCompound })
        : null,
      active: false,
    },
  ]
}

export function getActiveJamo(
  syllable: DecomposedSyllable,
  part: MobileEditorPart
): JamoData | null {
  if (part === 'CH') return syllable.choseong
  if (part === 'JU') return syllable.jungseong
  return syllable.jongseong
}

export function getPartLabel(part: MobileEditorPart): string {
  if (part === 'CH') return '초성'
  if (part === 'JU') return '중성'
  return '종성'
}

function targets(
  editorPart: MobileEditorPart,
  renderPart: Part,
  jamo: JamoData | null,
  strokes: StrokeDataV2[] | undefined,
  box: BoxConfig | undefined,
  ink: TargetInkStyle,
  drawnStrokes: StrokeDataV2[] | undefined = strokes,
): RenderedStrokeTarget[] {
  if (!jamo || !strokes || !box) return []
  // 칸은 그리기가 실제로 긋는 획(첫닿자는 굽힘을 줄인 획)으로 센다 — 겨냥 칸 = 그린 칸.
  const renderedBox = targetRenderBox(jamo, drawnStrokes ?? strokes, box, ink)
  // 홀자 줄기는 화면(`resolveGlyphInkPrimitives`)과 같이 이 칸에서도 받침 없는 칸의 em 휨을 지켜 보여 준다.
  return strokes.map((stroke) => ({ editorPart, renderPart, jamo, ...(editorPart === 'JU' ? placeStemStroke(jamo, stroke, renderedBox) : { stroke, box: renderedBox }) }))
}

/**
 * 겨냥 칸을 셀 때 그리기(`resolveGlyphInkPrimitives`)와 맞출 값. 가로 잉크 한계의 끝 비우기가 굵기 · 끝 모양을 보므로,
 * 그리는 쪽과 같은 값을 넘겨야 겨냥 칸 = 그린 칸이다. 안 주면 굵기 ×1 · 획에 없으면 'round'(그리기의 폴백과 같다).
 */
export interface TargetInkStyle {
  weightMultiplier?: number
  globalLinecap?: StrokeLinecap
  /** 안 나(ink) 마무리(그린 잉크가 한계 밖이면 자소를 통째로 안으로)를 겨냥 칸에도 같이 하려면 그리기와 같은 꺾임 · 붓. */
  globalLinejoin?: StrokeLinejoin
  strokeStyle?: StrokeRenderStyle
}

/** 그리기와 같은 가로 한계를 지난 자소 칸. 겨냥 칸 · 펜 상자가 같이 쓴다. */
export function targetRenderBox(jamo: JamoData, strokes: StrokeDataV2[], box: BoxConfig, ink: TargetInkStyle = {}): BoxConfig {
  return getJamoRenderBox(jamo, strokes, box, ink.weightMultiplier ?? 1, undefined, { globalLinecap: ink.globalLinecap })
}

export function getRenderedStrokeTargets(
  syllable: DecomposedSyllable,
  boxes: Partial<Record<Part, BoxConfig>>,
  ink: TargetInkStyle = {},
): RenderedStrokeTarget[] {
  return strokeTargets(syllable, boxes, ink, false)
}

/**
 * 그리기(`resolveGlyphInkPrimitives`)가 실제로 긋는 획 · 칸으로 펼친다. 틈 셈 · 안전 셈이 쓴다 — 잉크 사이 거리는 그린 잉크로 재야 해서.
 * 겨냥 · 편집은 이것을 쓰지 않는다(저장 획을 고쳐야 하니 `getRenderedStrokeTargets`). 다른 점은 하나: 계열 변형이 없는 첫닿자 ㄱ 무리는
 * 그리기처럼 굽힘을 줄인 획(`easeBendForFamily`, 기본 세기)이다. 획 id는 저장 획과 같다.
 */
export function getDrawnStrokeTargets(
  syllable: DecomposedSyllable,
  boxes: Partial<Record<Part, BoxConfig>>,
  ink: TargetInkStyle = {},
): RenderedStrokeTarget[] {
  return strokeTargets(syllable, boxes, ink, true)
}

function strokeTargets(
  syllable: DecomposedSyllable,
  boxes: Partial<Record<Part, BoxConfig>>,
  ink: TargetInkStyle,
  drawn: boolean,
): RenderedStrokeTarget[] {
  // 닿자는 이 문맥 계열의 획 변형을 겨냥하고, 편집은 그 변형을 기본 획으로 올린 자모에 적용한다.
  const family = familyOfSyllable(syllable)
  const cho = syllable.choseong ? adoptFamilyStrokes(syllable.choseong, family) : null
  const jong = syllable.jongseong ? adoptFamilyStrokes(syllable.jongseong, family) : null
  // 그리기(`easedChoseong`)처럼 계열 변형이 없는 첫닿자 ㄱ 무리는 굽힘을 줄여 긋는다. 칸 · 안 나 마무리는 늘 그 획으로 재고,
  // 펼치는 획만 갈린다: 겨냥(`getRenderedStrokeTargets`)은 저장 획, 틈 셈(`getDrawnStrokeTargets`)은 굽힘 줄인 획.
  const choStrokes = cho ? wholeJamoStrokes(cho) : undefined
  const choDrawn = cho && choStrokes && syllable.choseong && !hasFamilyStrokes(syllable.choseong, family)
    ? easeBendForFamily(cho.char, choStrokes, family)
    : choStrokes
  const drawnOf = new Map<string, StrokeDataV2>((choDrawn ?? []).map((stroke) => [stroke.id, stroke]))
  const result = [
    ...targets('CH', 'CH', cho, drawn ? choDrawn : choStrokes, boxes.CH, ink, choDrawn),
    ...targets('JO', 'JO', jong, jong ? wholeJamoStrokes(jong) : undefined, boxes.JO, ink),
  ]
  // 통째 상자(섞임홀자가 아님). ㅒ · ㅖ처럼 획을 세로부 칸에만 둔 홀자도 겨냥한다.
  if (boxes.JU && syllable.jungseong) {
    result.push(...targets('JU', 'JU', syllable.jungseong, wholeJamoStrokes(syllable.jungseong), boxes.JU, ink))
  } else if (syllable.jungseong) {
    result.push(
      ...targets(
        'JU',
        'JU_H',
        syllable.jungseong,
        syllable.jungseong.horizontalStrokes ?? syllable.jungseong.strokes,
        boxes.JU_H,
        ink,
      ),
      ...targets(
        'JU',
        'JU_V',
        syllable.jungseong,
        syllable.jungseong.verticalStrokes ?? syllable.jungseong.strokes,
        boxes.JU_V,
        ink,
      )
    )
  }
  return keepTargetsInsideBounds(result, ink, (target) => (target.renderPart === 'CH' ? drawnOf.get(target.stroke.id) : undefined) ?? target.stroke)
}

/** 그리기의 안 나 마무리(`keepInkInsideBounds`)와 같은 가로 이동을 겨냥 칸에도. 자소(그린 칸)마다 통째로 옮긴다. */
function keepTargetsInsideBounds(targets: RenderedStrokeTarget[], ink: TargetInkStyle, drawnStrokeOf: (target: RenderedStrokeTarget) => StrokeDataV2): RenderedStrokeTarget[] {
  if (DEFAULT_HORIZONTAL_INK_ENDS !== 'ink') return targets
  const weightMultiplier = ink.weightMultiplier ?? 1
  const shiftOf = new Map<Part, number>()
  for (const part of new Set(targets.map((target) => target.renderPart))) {
    const shift = inkInsideShiftOf(targets.filter((target) => target.renderPart === part).map((target) => ({
      stroke: drawnStrokeOf(target),
      box: target.box,
      weightMultiplier,
      effectiveLinecap: target.stroke.linecap ?? ink.globalLinecap ?? 'round',
      effectiveLinejoin: target.stroke.linejoin ?? ink.globalLinejoin ?? 'round',
    })), { min: 0, max: 1 }, ink.strokeStyle)
    if (shift !== 0) shiftOf.set(part, shift)
  }
  if (shiftOf.size === 0) return targets
  return targets.map((target) => {
    const shift = shiftOf.get(target.renderPart)
    return shift === undefined ? target : { ...target, box: { ...target.box, x: target.box.x + shift } }
  })
}
