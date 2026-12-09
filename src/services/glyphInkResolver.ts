import type {
  BoxConfig,
  DecomposedSyllable,
  InkChannel,
  JamoData,
  Part,
  ResolveGlyphInkInput,
  ResolvedCenterlinePrimitive,
  ResolvedGlyphInkResult,
  ResolvedStrokeInkSource,
  StrokeDataV2,
  StrokeRenderStyle,
  MedialFamily,
} from '../types'
import { resolveSyllableContextualInkSafety } from '../utils/contextualInkSafety'
import { DEFAULT_HORIZONTAL_INK_ENDS, getJamoRenderBox } from '../utils/jamoGeometry'
import { calculateBoxes } from '../utils/layoutCalculator'
import { familyOfSyllable, hasFamilyStrokes, strokesForFamily } from '../utils/jamoContextStrokes'
import { easeBendForFamily } from '../utils/giyeokBendEase'
import { counterKeepStrokeFactors, jamoOfPart } from './counterKeep'
import { placeStemStroke } from './stemBend'
import { alignOpenEnds } from './openEndAlign'
import { centerlineInkGroups } from './finalGlyphInk'

const DEFAULT_HORIZONTAL_INK_BOUNDS = { min: 0, max: 1 } as const

function getRenderOrder(layoutType: DecomposedSyllable['layoutType']): Part[] {
  if (layoutType === 'choseong-jungseong-mixed-jongseong') {
    return ['CH', 'JU_H', 'JO', 'JU_V']
  }
  if (layoutType === 'choseong-jungseong-mixed') {
    return ['CH', 'JU_H', 'JU_V']
  }
  if (layoutType === 'jungseong-mixed-only') {
    return ['JU_H', 'JU_V']
  }
  return ['CH', 'JU', 'JO']
}

function cloneBoxes(
  source: Readonly<Partial<Record<Part, BoxConfig>>>,
): Partial<Record<Part, BoxConfig>> {
  const result: Partial<Record<Part, BoxConfig>> = {}
  for (const part of ['CH', 'JU', 'JU_H', 'JU_V', 'JO'] as const) {
    const box = source[part]
    if (box) result[part] = { ...box }
  }
  return result
}

function resolveBoxes(input: ResolveGlyphInkInput): Partial<Record<Part, BoxConfig>> {
  if (input.placement.kind === 'schema') {
    return calculateBoxes(input.placement.schema, {
      cho: input.syllable.choseong?.char ?? '',
      jung: input.syllable.jungseong?.char ?? '',
      jong: input.syllable.jongseong?.char ?? '',
    })
  }
  if (input.placement.kind === 'boxes') return cloneBoxes(input.placement.boxes)
  return cloneBoxes(input.placement.resolvedPartGrid.boxes)
}

interface SelectedStroke {
  stroke: StrokeDataV2
  channel: InkChannel
}

interface SelectedPartStrokes {
  jamo: JamoData
  strokes: StrokeDataV2[]
  sources: SelectedStroke[]
}

function selectMixedChannel(
  jamo: JamoData,
  channel: 'horizontalStrokes' | 'verticalStrokes',
): SelectedPartStrokes | null {
  // 기존 화면·OTF의 `channelStrokes || strokes` 의미를 그대로 보존한다.
  const channelStrokes = jamo[channel]
  const strokes = channelStrokes || jamo.strokes
  if (!strokes || strokes.length === 0) return null
  const resolvedChannel: InkChannel = channelStrokes ? channel : 'strokes'
  return {
    jamo,
    strokes,
    sources: strokes.map((stroke) => ({ stroke, channel: resolvedChannel })),
  }
}

function selectGeneralChannels(jamo: JamoData, family: MedialFamily | null): SelectedPartStrokes | null {
  const strokes = strokesForFamily(jamo, family)
  if (strokes && strokes.length > 0) {
    return {
      jamo,
      strokes,
      sources: strokes.map((stroke) => ({ stroke, channel: 'strokes' })),
    }
  }

  const vertical = jamo.verticalStrokes || []
  const horizontal = jamo.horizontalStrokes || []
  const sources: SelectedStroke[] = [
    ...vertical.map((stroke) => ({ stroke, channel: 'verticalStrokes' as const })),
    ...horizontal.map((stroke) => ({ stroke, channel: 'horizontalStrokes' as const })),
  ]
  if (sources.length === 0) return null
  return { jamo, strokes: sources.map(({ stroke }) => stroke), sources }
}

/** 첫닿자 ㄱ 무리: 아래 · 섞임 벌에서 내림 굽음을 엔진이 줄인다(`giyeokBendEase.ts`). 사용자가 그 벌을 갈라 그렸으면 손 안 댐. */
function easedChoseong(selected: SelectedPartStrokes, syllable: DecomposedSyllable, input: ResolveGlyphInkInput): SelectedPartStrokes {
  // 홀자를 뺀 채 첫닿자만 그리는 곳(빚기 굵을 때 겹 그리기)도 있다 — 홀자가 없으면 짜임으로 벌을 읽는다.
  const family = familyOfSyllable(syllable) ?? familyOfLayout(syllable.layoutType)
  if (hasFamilyStrokes(selected.jamo, family)) return selected
  const strokes = easeBendForFamily(selected.jamo.char, selected.strokes, family, input.bendEase ?? undefined)
  if (strokes === selected.strokes) return selected
  return { jamo: selected.jamo, strokes, sources: strokes.map((stroke, index) => ({ stroke, channel: selected.sources[index].channel })) }
}

function familyOfLayout(layoutType: DecomposedSyllable['layoutType']): MedialFamily | null {
  if (layoutType.startsWith('choseong-jungseong-mixed')) return 'mixed'
  if (layoutType.startsWith('choseong-jungseong-horizontal')) return 'bottom'
  if (layoutType.startsWith('choseong-jungseong-vertical')) return 'right'
  return null
}

function selectPartStrokes(
  part: Part,
  syllable: DecomposedSyllable,
): SelectedPartStrokes | null {
  if (part === 'JU_H') {
    return syllable.jungseong
      ? selectMixedChannel(syllable.jungseong, 'horizontalStrokes')
      : null
  }
  if (part === 'JU_V') {
    return syllable.jungseong
      ? selectMixedChannel(syllable.jungseong, 'verticalStrokes')
      : null
  }

  const jamo = part === 'CH'
    ? syllable.choseong
    : part === 'JU'
      ? syllable.jungseong
      : syllable.jongseong
  // 닿자는 홀자 계열별 획 변형이 있을 수 있다. 홀자 자신은 변형이 없다.
  return jamo ? selectGeneralChannels(jamo, part === 'JU' ? null : familyOfSyllable(syllable)) : null
}

function primitiveId(source: ResolvedStrokeInkSource): string {
  return ['centerline', source.glyphId, source.part, source.channel, source.jamoId, source.strokeId]
    .map((segment) => encodeURIComponent(segment))
    .join(':')
}

function resolvePartPrimitives(
  glyphId: string,
  part: Part,
  syllable: DecomposedSyllable,
  boxes: Partial<Record<Part, BoxConfig>>,
  input: ResolveGlyphInkInput,
): ResolvedCenterlinePrimitive<ResolvedStrokeInkSource>[] {
  const rawBox = boxes[part]
  const picked = selectPartStrokes(part, syllable)
  if (!rawBox || !picked) return []
  const selected = part === 'CH' ? easedChoseong(picked, syllable, input) : picked

  const box = getJamoRenderBox(
    selected.jamo,
    selected.strokes,
    rawBox,
    input.weightMultiplier,
    input.horizontalInkBounds ?? DEFAULT_HORIZONTAL_INK_BOUNDS,
    { mode: input.horizontalInkEnds, globalLinecap: input.globalLinecap },
  )

  return selected.sources.map(({ stroke: stored, channel }) => {
    // 홀자 줄기는 이 칸에서도 받침 없는 칸의 em 휨을 지킨다. 곧은 획은 획도 칸도 그대로.
    const { stroke, box: placedBox } = part === 'CH' || part === 'JO' ? { stroke: stored, box } : placeStemStroke(selected.jamo, stored, box, channel)
    const source: ResolvedStrokeInkSource = {
      kind: 'stroke',
      glyphId,
      part,
      channel,
      jamoId: selected.jamo.char,
      strokeId: stroke.id,
    }
    return {
      kind: 'centerline',
      coordinateSpace: 'stroke-local-with-glyph-box',
      id: primitiveId(source),
      source,
      stroke,
      box: { ...placedBox },
      weightMultiplier: input.weightMultiplier,
      effectiveLinecap: stroke.linecap ?? input.globalLinecap ?? 'round',
      effectiveLinejoin: stroke.linejoin ?? input.globalLinejoin ?? 'round',
    }
  })
}

/** 그린 잉크를 잴 획 스타일이 없을 때 쓰는 것(둥근 붓촉 = 각진 끝 · 꺾임은 일자 stroker). */
const INK_MEASURE_STYLE: StrokeRenderStyle = { mode: 'brush', brush: { tip: 'round', aspectRatio: 1, angle: 0 } }
const INK_BOUND_EPSILON = 0.000001

/**
 * 안 「나」(#91) 마무리: 자소마다 실제로 그릴 잉크(끝 맞추기 · 속공간 지키기 뒤, 그릴 스타일로)의 가로 끝을 재고,
 * 가로 잉크 한계 밖이면 그 자소를 통째로 안으로 옮긴다. 가운데선에서 셈한 비움(`jamoInkEndReserve`)이
 * 못 담는 것(곡선을 편 마지막 토막 방향, 뾰족 꺾임, 붓 모양)만 메운다. 폭은 바꾸지 않는다.
 */
function keepInkInsideBounds(
  primitives: ResolvedCenterlinePrimitive<ResolvedStrokeInkSource>[],
  input: ResolveGlyphInkInput,
): ResolvedCenterlinePrimitive<ResolvedStrokeInkSource>[] {
  const bounds = input.horizontalInkBounds ?? DEFAULT_HORIZONTAL_INK_BOUNDS
  const style = input.strokeStyle ?? INK_MEASURE_STYLE
  const shiftOf = new Map<Part, number>()
  for (const part of new Set(primitives.map((primitive) => primitive.source.part))) {
    let min = Infinity
    let max = -Infinity
    for (const primitive of primitives) {
      if (primitive.source.part !== part) continue
      const made = centerlineInkGroups(primitive, style)
      if (!made.ok) continue
      for (const group of made.groups) for (const contour of group) for (const point of contour) {
        if (point.x < min) min = point.x
        if (point.x > max) max = point.x
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) continue
    const left = bounds.min - min
    const right = max - bounds.max
    // 둘 다 넘치면(폭이 한계보다 넓음) 양쪽 넘침을 같게.
    const shift = left > INK_BOUND_EPSILON && right > INK_BOUND_EPSILON
      ? (left - right) / 2
      : left > INK_BOUND_EPSILON ? left : right > INK_BOUND_EPSILON ? -right : 0
    if (shift !== 0) shiftOf.set(part, shift)
  }
  if (shiftOf.size === 0) return primitives
  return primitives.map((primitive) => {
    const shift = shiftOf.get(primitive.source.part)
    return shift === undefined ? primitive : { ...primitive, box: { ...primitive.box, x: primitive.box.x + shift } }
  })
}

/**
 * 화면과 OTF가 공유할 자모 채널·박스·문맥 안전·획 속성을 순수하게 해석한다.
 * 현재 조각은 기존 중심선만 반환하며 저장소나 출력 좌표계를 알지 못한다.
 */
export function resolveGlyphInkPrimitives(
  input: ResolveGlyphInkInput,
): ResolvedGlyphInkResult<ResolvedCenterlinePrimitive<ResolvedStrokeInkSource>> {
  const boxes = resolveBoxes(input)
  const safety = resolveSyllableContextualInkSafety(input.syllable, boxes)
  const renderOrder = getRenderOrder(safety.syllable.layoutType)
  const glyphId = input.syllable.char
  let primitives = renderOrder.flatMap((part) => (
    resolvePartPrimitives(glyphId, part, safety.syllable, boxes, input)
  ))

  // 끝 맞추기: 열린 각진 끝이 같은 자소 꺾임과 같은 줄이면 꺾임 바깥선까지 늘린다(ㄹ · ㅌ, `openEndAlign.ts`).
  // 속공간 지키기는 늘린 끝(그려질 모양)으로 재고, 두께가 정해진 뒤 늘린 길이를 그 두께로 다시 잰다.
  const align = input.openEndAlign === true
  const centerlines = primitives
  if (align) primitives = alignOpenEnds(primitives, input.strokeStyle)

  // 속공간 지키기: 굵기 400 초과에서 자소별로 획 두께를 덜 굵게 해 속공간 · 자소 사이 틈을 남긴다.
  // 상자는 원래 두께로 이미 놓였고 여기서는 두께만 굽는다 — 화면 · 부리 · OTF가 전부 이 두께를 그대로 쓴다.
  if (input.counterKeep && input.weightMultiplier > 1 && primitives.length > 0) {
    const { factors } = counterKeepStrokeFactors(
      primitives.map((primitive) => ({ stroke: primitive.stroke as StrokeDataV2, box: primitive.box as BoxConfig, part: jamoOfPart(primitive.source.part) })),
      input.weightMultiplier,
      input.counterKeep.stemScale,
    )
    if (factors.some((factor) => factor !== 1)) {
      const thinned = centerlines.map((primitive, index) => (
        factors[index] === 1 ? primitive : { ...primitive, stroke: { ...primitive.stroke, thickness: primitive.stroke.thickness * factors[index] } }
      ))
      primitives = align ? alignOpenEnds(thinned, input.strokeStyle) : thinned
    }
  }

  if ((input.horizontalInkEnds ?? DEFAULT_HORIZONTAL_INK_ENDS) === 'ink') primitives = keepInkInsideBounds(primitives, input)

  return {
    boxes,
    renderOrder,
    limitedParts: [...safety.limitedParts],
    primitives,
  }
}
