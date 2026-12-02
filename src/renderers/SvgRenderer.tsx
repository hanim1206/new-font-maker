import { useMemo, useId, type ReactNode } from 'react'
import type { DecomposedSyllable, BoxConfig, Part, ResolvedCenterlinePrimitive, ResolvedStrokeInkSource, StrokeDataV2, LayoutSchema } from '../types'
import { PART_COLORS } from '../constants/editorColors'
import { pointsToSvgD } from '../utils/pathUtils'
import { weightToMultiplier } from '../utils/globalStyleUtils'
import { isCounterKeepOn } from '../stores/globalStyleStore'
import type { GlobalStyle } from '../stores/globalStyleStore'
import { brushInkGroupsToMergedSvgPaths, brushInkGroupsToSvgPaths, strokeToBrushInkGroups, type InkSvgPath } from '../services/brushGeometry'
import { centerlineInkGroups } from '../services/finalGlyphInk'
import { resolveGlyphInkPrimitives } from '../services/glyphInkResolver'
import { needsFilledRenderInk, stemScaleOf, strokeToRenderInkGroups, verticalWidthFactorOf } from '../services/strokeRenderGeometry'
import { stemBeakGroupOf, stemBeakInkGroups } from '../services/stemBeak'
import { miterLimitOf } from '../services/strokeJoin'
import { useGroupBeakResolver } from '../stores/jamoGroupStore'
import type { GroupBeakResolver } from '../stores/jamoGroupStore'

/** 전역 스타일이 없을 때 면 그리기가 쓰는 기본(둥근 붓촉, 둥글기 · 대비 없음). */
const DEFAULT_FILLED_STYLE = { mode: 'brush' as const, brush: { tip: 'round' as const, aspectRatio: 1, angle: 0 } }

// 파트별 스타일 (자모 편집 시 비편집 파트 흐리게 표시 등)
export interface PartStyle {
  fillColor?: string
  opacity?: number
  hidden?: boolean  // true이면 해당 파트 렌더링 스킵 (StrokeOverlay가 대신 렌더링)
  /** 이 파트의 잉크 묶음에 거는 SVG 필터(`url(#id)`). 필터 정의는 쓰는 쪽이 `children`으로 넣는다 — 획 편집이 통째로 고른 자소에 테두리를 두르는 데 쓴다. */
  filter?: string
}

interface SvgRendererProps {
  syllable: DecomposedSyllable
  // boxes 또는 schema 중 하나 사용 (schema 우선)
  boxes?: Partial<Record<Part, BoxConfig>>
  schema?: LayoutSchema
  size?: number
  fillColor?: string
  backgroundColor?: string
  showDebugBoxes?: boolean
  // 시각적 캔버스 비율 (논리 좌표계는 1:1 유지, 시각적으로만 세로 확장)
  // 1.0 = 1:1, 1.1 = 1:1.1, 1.15 = 1:1.15
  visualHeightRatio?: number
  // 정규화 좌표계의 일부 박스만 편집 뷰포트로 표시
  viewportBox?: BoxConfig
  // 글로벌 스타일 (기울기, 두께 등)
  globalStyle?: GlobalStyle
  // 파트별 스타일 오버라이드 (fillColor, opacity)
  partStyles?: Partial<Record<Part, PartStyle>>
  // SVG 안에 추가 렌더링할 children (slant transform 그룹 내부에 배치)
  children?: ReactNode
  // 글리프 잉크 아래에 깔 요소 (부품 상자·고스트 등). slant 그룹 안, 글리프보다 먼저 그린다.
  underlay?: ReactNode
  // 기울지 않는 깔개 (눈금·글자몸·기준선·부품 상자). slant 그룹 밖, 맨 아래에 그린다.
  straightUnderlay?: ReactNode
  // SVG overflow 제어 (기본: 'visible')
  overflow?: 'visible' | 'hidden'
  // 글리프를 viewBox 영역 내로 클리핑 (overflow와 독립적으로 설정 가능)
  // 기본: overflow='hidden'이면 true
  clipGlyphs?: boolean
  // path에 CSS transition 적용 여부 (기본: false)
  enableTransition?: boolean
  // 잉크를 그리는 길. `auto`(기본)는 기본 스타일이면 브라우저 선 그리기(SVG stroke), 둥글기 · 붓촉이 있으면 면.
  // `filled`는 늘 면 — 레이아웃 · 추출과 같은 한 입구(`centerlineInkGroups`)로 테두리를 만들어 칠한다. 획 편집 캔버스가 쓴다: 고치는 자리에서 보이는 그림이 곧 폰트에 들어가는 그림이다.
  ink?: 'auto' | 'filled'
  // 굵기 배율을 직접 준다. 없으면 `globalStyle.weight`에서 계산한다. 실험실(굵기 보정 층)이 노토 곡선을 대 볼 때만 쓴다.
  weightMultiplier?: number
  // 묶음 부리를 직접 준다. 없으면 이 기기의 묶음 저장소를 읽는다. 남의 폰트를 그릴 때(관리자 미리보기) 내 묶음이 섞이지 않게.
  groupBeakOf?: GroupBeakResolver
  // 획 하나만 다른 색으로(랩 강조용). undefined면 부위 색.
  strokeColorOf?: (source: ResolvedStrokeInkSource) => string | undefined
  // SVG ref 전달
  svgRef?: React.RefObject<SVGSVGElement | null>
  // 추가 className (반응형 크기 조절 등)
  className?: string
  // 잉크를 다시 맞추는 가로 경계(글자 칸 0~1 기준). 기본은 0~1 — 칸 밖으로 나가는 중심선은 자소 칸째 안으로 민다.
  // 칸을 이미 잉크로 푼 쪽(빚기 풍선 굵기)은 넓게 줘서 끈다.
  horizontalInkBounds?: { min: number; max: number }
  /** 굽은 ㄱ 덜 굽히기 비율. 빼면 기본(`BEND_EASE_DEFAULT`), `false`면 끔(빚기 보정 사다리). */
  bendEase?: Readonly<{ bottom: number; mixed: number }> | false
}

// SVG viewBox 기준 크기
const VIEW_BOX_SIZE = 100
const HORIZONTAL_INK_BOUNDS = { min: 0, max: 1 } as const

/** 기존 기하 함수는 획을 읽기만 한다. readonly 경계는 이 어댑터 한 곳에서만 좁힌다. */
function asLegacyReadonlyStroke(stroke: ResolvedCenterlinePrimitive['stroke']): StrokeDataV2 {
  return stroke as StrokeDataV2
}

export function SvgRenderer({
  syllable,
  boxes: boxesProp,
  schema,
  size = 100,
  fillColor = '#1a1a1a',
  backgroundColor = 'transparent',
  showDebugBoxes = false,
  visualHeightRatio = 1.0, // 기본값: 1:1 정사각 비율
  viewportBox,
  globalStyle,
  partStyles,
  overflow = 'visible',
  clipGlyphs,
  enableTransition = false,
  ink = 'auto',
  weightMultiplier: weightMultiplierProp,
  groupBeakOf: groupBeakOfProp,
  strokeColorOf,
  children,
  underlay,
  straightUnderlay,
  svgRef,
  className,
  horizontalInkBounds = HORIZONTAL_INK_BOUNDS,
  bendEase,
}: SvgRendererProps) {
  // 글리프 클리핑 여부 (명시적 prop 우선, 없으면 overflow='hidden'과 동일)
  const shouldClipGlyphs = clipGlyphs ?? (overflow === 'hidden')
  const clipRawId = useId()
  const clipId = `glyph-clip${clipRawId.replace(/:/g, '')}`

  // 글로벌 스타일 값 (기본값 적용)
  const slant = globalStyle?.slant ?? 0
  const weightMultiplier = weightMultiplierProp ?? (globalStyle ? weightToMultiplier(globalStyle.weight) : 1.0)
  // 속공간 지키기 — 실효 스타일의 스위치. 기본 꺼짐, 굵기 400 이하는 resolver가 아무것도 안 바꾼다.
  const counterKeepOn = isCounterKeepOn(globalStyle)
  const counterKeepStemScale = stemScaleOf(globalStyle?.strokeStyle)
  // 스위치 켬/끔 두 벌을 들고 있는다 — 자동 보정을 껐다 켜며 견줄 때 한 번 계산한 쪽은 바로 돌아온다.
  // 나머지 입력이 바뀌면 통째로 새 캐시라 묵은 값이 남지 않는다.
  const counterKeepVariants = useMemo(
    () => new Map<boolean, ReturnType<typeof resolveGlyphInkPrimitives>>(),
    [boxesProp, globalStyle?.linecap, globalStyle?.linejoin, globalStyle?.strokeStyle, schema, syllable, weightMultiplier, counterKeepStemScale, horizontalInkBounds, bendEase],
  )
  const resolvedInk = useMemo(() => {
    const cached = counterKeepVariants.get(counterKeepOn)
    if (cached) return cached
    const resolved = resolveGlyphInkPrimitives({
      syllable,
      placement: schema
        ? { kind: 'schema', schema }
        : { kind: 'boxes', boxes: boxesProp ?? {} },
      weightMultiplier,
      globalLinecap: globalStyle?.linecap,
      globalLinejoin: globalStyle?.linejoin,
      // viewportBox는 조판 창의 크기일 뿐 잉크를 다시 맞추는 경계가 아니다.
      // Design Body보다 돌출된 획도 편집기와 같은 형태로 보여야 한다.
      horizontalInkBounds,
      counterKeep: counterKeepOn ? { stemScale: counterKeepStemScale } : undefined,
      bendEase,
      strokeStyle: globalStyle?.strokeStyle,
      openEndAlign: true,
    })
    counterKeepVariants.set(counterKeepOn, resolved)
    return resolved
  }, [counterKeepVariants, boxesProp, globalStyle?.linecap, globalStyle?.linejoin, schema, syllable, weightMultiplier, counterKeepOn, counterKeepStemScale, horizontalInkBounds, bendEase])
  const centerlines = useMemo(() => resolvedInk.primitives.map((primitive) => {
    if (primitive.kind !== 'centerline') {
      throw new Error(`SvgRenderer가 지원하지 않는 잉크 primitive입니다: ${primitive.kind}`)
    }
    return primitive
  }), [resolvedInk.primitives])
  const boxes = resolvedInk.boxes
  const renderOrder = resolvedInk.renderOrder
  // 세로줄기 부리: 획 데이터가 아니라 전역 스타일이 얹는 면이다. 추출기와 같은 함수로 만든다.
  const stemBeak = globalStyle?.stemBeak
  const beakRenderStyle = globalStyle?.strokeStyle
  // 사용자 묶음에 부리 값이 있으면 그 자소의 획은 그 값을 쓴다.
  const storedGroupBeakOf = useGroupBeakResolver()
  const groupBeakOf = groupBeakOfProp ?? storedGroupBeakOf
  const beakPathsById = useMemo(() => {
    const groups = stemBeakInkGroups(centerlines.map((primitive) => ({
      stroke: asLegacyReadonlyStroke(primitive.stroke),
      box: primitive.box,
      // 부리는 기둥 폭에 맞춘다. 가로·세로 대비가 있으면 기둥이 그만큼 굵다.
      weightMultiplier: primitive.weightMultiplier * verticalWidthFactorOf(beakRenderStyle),
      group: stemBeakGroupOf(primitive.source),
      style: groupBeakOf(primitive.source),
    })), stemBeak, beakRenderStyle)
    return new Map(centerlines.map((primitive, index) => [primitive.id, brushInkGroupsToSvgPaths(groups[index], VIEW_BOX_SIZE)]))
  }, [centerlines, stemBeak, beakRenderStyle, groupBeakOf])

  const renderStyle = useMemo(
    () => globalStyle?.strokeStyle ?? (globalStyle?.brush ? { mode: 'brush' as const, brush: globalStyle.brush } : undefined),
    [globalStyle?.strokeStyle, globalStyle?.brush],
  )
  // 채운 윤곽(면)은 획마다 한 번만 만든다. 그리기마다 다시 만들면 구불구불한 획(점 수백 개)이 글자마다 오프셋 · 합치기를 되풀이해 글줄이 느렸다(하니무스 2026-12-02).
  // 조각이 여럿이면 한 path로 모은다(`brushInkGroupsToMergedSvgPaths`) — 구불구불한 획 하나가 `<path>` 수백 개가 되던 것.
  const filledPathsById = useMemo(() => {
    const out = new Map<string, { paths: InkSvgPath[]; filled: boolean }>()
    for (const primitive of centerlines) {
      if (ink === 'filled') {
        // 그 스타일에서 면을 못 만들면(붓 말고 다른 모드의 각진 끝) 아래 옛 길로 그린다.
        const made = centerlineInkGroups(primitive, renderStyle ?? DEFAULT_FILLED_STYLE)
        if (made.ok && made.groups.length > 0) { out.set(primitive.id, { paths: brushInkGroupsToMergedSvgPaths(made.groups, VIEW_BOX_SIZE), filled: true }); continue }
      }
      // 둥근 붓촉이라도 전역 둥글기가 있으면 SVG stroke로는 못 그려 OTF와 같은 채운 윤곽으로 간다.
      if (renderStyle && needsFilledRenderInk(renderStyle)) {
        const stroke = asLegacyReadonlyStroke(primitive.stroke)
        const groups = renderStyle.mode === 'brush' && renderStyle.brush.tip !== 'round'
          ? strokeToBrushInkGroups(stroke, primitive.box, primitive.weightMultiplier, renderStyle.brush)
          : strokeToRenderInkGroups(stroke, primitive.box, primitive.weightMultiplier, renderStyle, { join: { linejoin: primitive.effectiveLinejoin, miterLimit: miterLimitOf(renderStyle) } })
        out.set(primitive.id, { paths: brushInkGroupsToMergedSvgPaths(groups, VIEW_BOX_SIZE), filled: false })
      }
    }
    return out
  }, [centerlines, ink, renderStyle])

  const renderPrimitive = (
    primitive: ResolvedCenterlinePrimitive,
    color: string
  ) => {
    const stroke = asLegacyReadonlyStroke(primitive.stroke)
    // V2 통합 렌더링: 모든 획을 path로 렌더링
    const d = pointsToSvgD(stroke.points, stroke.closed, primitive.box, VIEW_BOX_SIZE)
    if (!d) return null
    const strokeWidth = stroke.thickness * primitive.weightMultiplier * VIEW_BOX_SIZE
    const beaks = beakPathsById.get(primitive.id) ?? []

    const filledInk = filledPathsById.get(primitive.id)
    if (filledInk) {
      return (
        <g key={primitive.id} data-ink={filledInk.filled ? 'filled' : undefined}>
          {filledInk.paths.map((path, index) => <path key={`${primitive.id}-${filledInk.filled ? 'ink' : 'brush'}-${index}`} d={path.d} fill={color} fillRule={path.fillRule} />)}
          {beaks.map((path, index) => <path key={`${primitive.id}-beak-${index}`} d={path} fill={color} data-stem-beak="true" />)}
        </g>
      )
    }

    if (beaks.length > 0) {
      return (
        <g key={primitive.id}>
          <path d={d} fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap={primitive.effectiveLinecap} strokeLinejoin={primitive.effectiveLinejoin} strokeMiterlimit={miterLimitOf(renderStyle)} />
          {beaks.map((path, index) => <path key={`${primitive.id}-beak-${index}`} d={path} fill={color} data-stem-beak="true" />)}
        </g>
      )
    }

    return (
      <path
        key={primitive.id}
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap={primitive.effectiveLinecap}
        strokeLinejoin={primitive.effectiveLinejoin}
        strokeMiterlimit={miterLimitOf(renderStyle)}
        style={enableTransition ? { transition: 'd 0.15s ease, stroke-width 0.15s ease' } : undefined}
      />
    )
  }

  const renderDebugBox = (box: BoxConfig, color: string, label: string) => {
    if (!showDebugBoxes) return null
    return (
      <g key={`debug-${label}`}>
        <rect
          x={box.x * VIEW_BOX_SIZE}
          y={box.y * VIEW_BOX_SIZE}
          width={box.width * VIEW_BOX_SIZE}
          height={box.height * VIEW_BOX_SIZE}
          fill={color}
          fillOpacity={1}
        />
        <text
          x={(box.x + 0.02) * VIEW_BOX_SIZE}
          y={(box.y + 0.08) * VIEW_BOX_SIZE}
          fontSize={6}
          fill={color}
          fillOpacity={0.5}
        >
          {label}
        </text>
      </g>
    )
  }

  // 부분별 렌더링 헬퍼
  const renderPart = (part: Part) => {
    const ps = partStyles?.[part]
    // hidden이면 렌더링 스킵 (StrokeOverlay가 대신 렌더링)
    if (ps?.hidden) return null
    const partColor = ps?.fillColor ?? fillColor
    const partOpacity = ps?.opacity ?? 1
    const partPrimitives = centerlines.filter((primitive) => primitive.source.part === part)
    if (partPrimitives.length === 0) return null

    return (
      <g key={part} opacity={partOpacity} filter={ps?.filter}>
        {partPrimitives.map((primitive) => renderPrimitive(primitive, strokeColorOf?.(primitive.source) ?? partColor))}
      </g>
    )
  }

  const debugBoxColors = PART_COLORS

  // 실제 사용되는 박스만 디버그 박스로 표시
  const getDebugBoxes = () => {
    if (!showDebugBoxes) return []
    return renderOrder
      .filter((part) => {
        if (!boxes[part]) return false
        if (part === 'CH') return syllable.choseong !== null
        if (part === 'JU' || part === 'JU_H' || part === 'JU_V') {
          return syllable.jungseong !== null
        }
        return syllable.jongseong !== null
      })
      .map((part) => {
        const box = boxes[part]
        const color = debugBoxColors[part]
        return { part, box, color }
      })
  }

  // 시각적 캔버스 크기 계산 (논리 좌표계는 VIEW_BOX_SIZE x VIEW_BOX_SIZE 유지)
  const visualHeight = VIEW_BOX_SIZE * visualHeightRatio
  const svgHeight = size * visualHeightRatio
  const viewport = viewportBox
    ? { x: viewportBox.x * VIEW_BOX_SIZE, y: viewportBox.y * VIEW_BOX_SIZE, width: viewportBox.width * VIEW_BOX_SIZE, height: viewportBox.height * VIEW_BOX_SIZE }
    : { x: 0, y: 0, width: VIEW_BOX_SIZE, height: visualHeight }

  // slant(기울기) 변환: 캔버스 중심 기준 skewX
  const centerX = VIEW_BOX_SIZE / 2
  const centerY = visualHeight / 2
  const slantTransform = slant !== 0
    ? `translate(${centerX}, ${centerY}) skewX(${-slant}) translate(${-centerX}, ${-centerY})`
    : undefined

  return (
    <svg
      ref={svgRef}
      width={size}
      height={svgHeight}
      viewBox={`${viewport.x} ${viewport.y} ${viewport.width} ${viewport.height}`}
      className={className}
      style={{ backgroundColor, overflow, touchAction: 'none' }}
    >
      {/* 디버그 박스 - 실제 사용되는 박스만 표시 */}
      {showDebugBoxes &&
        getDebugBoxes().map(({ part, box, color }) =>
          box ? renderDebugBox(box, color, part) : null
        )}

      {/* 글리프 클리핑용 (clipGlyphs 또는 overflow='hidden' 시 viewBox 영역 내로 제한) */}
      {shouldClipGlyphs && (
        <defs>
          <clipPath id={clipId}>
            <rect x={viewport.x} y={viewport.y} width={viewport.width} height={viewport.height} />
          </clipPath>
        </defs>
      )}

      {/* 곧은 깔개 — 글자가 기울어도 자리의 기준은 곧게 남는다. 이벤트 없음. */}
      {straightUnderlay && <g pointerEvents="none">{straightUnderlay}</g>}

      {/* 글자 전체에 slant 적용 */}
      <g transform={slantTransform}>
        {/* 잉크 아래 깔개 (부품 상자·고스트). 이벤트 없음. */}
        {underlay && <g pointerEvents="none">{underlay}</g>}
        {/* 글리프 렌더링 — clipGlyphs이면 clipPath로 제한 */}
        <g clipPath={shouldClipGlyphs ? `url(#${clipId})` : undefined} pointerEvents="none">
          {renderOrder.map((part) => renderPart(part))}
        </g>
        {/* 추가 오버레이 (StrokeOverlay 등) — 클리핑 밖에서 렌더 */}
        {children}
      </g>
    </svg>
  )
}
