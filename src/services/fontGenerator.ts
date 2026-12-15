/**
 * opentype.js를 사용한 OTF 폰트 생성 및 다운로드
 *
 * 파이프라인:
 * 1. collectGlyphDataWithPlacement() — 스토어에서 글리프 데이터 수집
 * 2. strokeToContours() — 각 획을 윤곽 컨투어로 변환
 * 3. contoursToPath() — 컨투어를 opentype.js Path로 변환
 * 4. opentype.Font — 폰트 조립 → `openTypePackaging`으로 cmap · name 정리 → `openTypeValidation` 확인 → 다운로드
 */
// @ts-expect-error opentype.js에 타입 정의 파일 없음
import * as opentype from 'opentype.js'
import { fontVersionText } from './fontRevision'
import { createFontIdentity, DEFAULT_FAMILY_NAME, styleFlagsOf, styleNameForWeight } from './fontIdentity'
import type { FontIdentity } from './fontIdentity'
import { WINDOWS_LANGUAGE_KOREAN, finalizeOpenTypePackaging } from './openTypePackaging'
import type { OpenTypeNaming } from './openTypePackaging'
import { summarizeValidation, validateOpenTypeForIOS } from './openTypeValidation'
import type { OpenTypeValidationReport } from './openTypeValidation'
import { strokeToContours } from './strokeToOutline'
import type { Contour } from './strokeToOutline'
import {
  allExportChars,
  collectGlyphDataWithPlacement,
  UPM,
  DEFAULT_ADVANCE_WIDTH,
  ASCENDER,
  DESCENDER,
  OS2_CODE_PAGE_RANGE_1,
  OS2_UNICODE_RANGE_1,
  OS2_UNICODE_RANGE_2,
} from './fontExportUtils'
import { LINE_METRICS, SPACE_ADVANCE, WIN_METRICS } from './fontMetrics'
import { useGlobalStyleStore } from '../stores/globalStyleStore'
import type { GlyphData, GlyphPlacementResolver } from './fontExportUtils'
import { mergeStrokeContourGroupsForCff } from './contourBoolean'
import { simplifyMergedContours } from './contourSimplify'
import { brushInkGroupsToFontContours, strokeToBrushInkGroups } from './brushGeometry'
import { needsFilledRenderInk, strokeToRenderInkGroups, verticalWidthFactorOf } from './strokeRenderGeometry'
import { miterLimitOf } from './strokeJoin'
import { stemBeakInkGroups } from './stemBeak'
import type { DeepReadonly } from '../types'
import type { FinalGlyphInk } from './finalGlyphInk'
import { projectFinalGlyphInkToFontContours } from './finalGlyphInk'
import { compactGlyphForCff, replaceCffCharStrings } from './cffCharStrings'
import { subroutinizeForExport } from './cffSubroutinizeRunner'
import type { CompactGlyph } from './cffCharStrings'
import { licenseNamingOf } from './fontLicense'
import { fixOtfSideBearings } from './ttfFromOtf'

// ===== 타입 정의 =====

/** 폰트 생성 옵션 */
/** 어떤 글자를 넣을지. `hangul-only`가 기본. `compatibility`는 U+0020~U+007E도 `latinSource`에서 받아 넣는다. */
export type ExportCoverageMode = 'hangul-only' | 'compatibility'

/** compatibility 모드에서 영문 · 숫자 윤곽을 대는 곳. 없는 글자는 null — 자리 채우기 글리프를 지어내지 않는다. */
export interface LatinGlyphSource {
  glyphFor(codePoint: number): { advanceWidth: number; contours: Contour[] } | null
}

export interface ExportCoverageOptions {
  mode: ExportCoverageMode
  latinSource?: LatinGlyphSource
}

/** compatibility 모드에서 실제로 들어간 · 못 채운 ASCII 글자. */
export interface LatinCoverageResult {
  requested: number
  provided: number
  missing: number[]
}

export interface FontGeneratorOptions {
  familyName?: string
  /** name ID 2. 없으면 전역 굵기로 정한다(600 이상 Bold, 아니면 Regular). */
  styleName?: string
  /** 사용자가 직접 정한 영문 가족 이름. 없으면 `familyName`을 로마자로 옮긴다(`fontIdentity.ts`). */
  asciiFamilyName?: string
  /** 글자 범위. 없으면 한글 전용. */
  coverage?: ExportCoverageOptions
  onProgress?: (completed: number, total: number, phase: string) => void
  /** 자소 상자 출처. 화면과 같은 칸 해석을 넘기면 받은 폰트가 화면과 같아진다. 없으면 스키마. */
  placementOf?: GlyphPlacementResolver
  /** 이 폰트를 몇 번째 받는지. 파일 버전이 `1.00n`이 된다(`fontRevision.ts`). 없으면 1.000. */
  revision?: number
  /** 합친 뒤 윤곽 단순화 허용오차(1000 UPM 단위, `contourSimplify.ts`). 없으면 단순화하지 않는다. 승인 전 측정용. */
  simplifyEpsilon?: number
  /**
   * 미리 굳힌 한글 운반형(병렬 추출, 플랜 2026-10-02). 주면 수집 · 변환 단계를 건너뛰고 조립부터 한다.
   * `allExportChars()` 순서여야 cmap이 직렬 추출과 같다.
   */
  hangulPortables?: readonly PortableHangulGlyph[]
  /** 제작 번호(폰트 id · 추출 버전). 설명(name ID 10)에 들어가 운영자만 대조할 수 있다. 개인 정보는 넣지 않는다. */
  serial?: string
}

/** 폰트 생성 결과 */
export interface FontGeneratorResult {
  success: boolean
  glyphCount: number
  fileSize?: number
  error?: string
  /** `placementOf`를 줬는데도 스키마 상자로 떨어진 음절 수. 기본 획이면 0이어야 한다. */
  schemaFallbackCount?: number
  /** 윤곽을 만들지 못해 빈 글리프로 넣은 글자. 폰트는 만들어졌다. */
  skippedChars?: string[]
  /** 만든 파일 그대로. 완료 페이지가 `FontFace`로 그리고 `다시 받기`에 쓴다. */
  bytes?: ArrayBuffer
  /** 내려받은 파일 이름(`이름.otf`). */
  fileName?: string
  /** 파일에 쓴 이름 체계(ASCII 정식 이름 · PostScript 이름 · 한국어 이름). */
  identity?: FontIdentity
  /** 만든 파일을 iOS 기준으로 다시 읽어 본 결과. `ok`가 false면 오류가 있다. */
  validation?: OpenTypeValidationReport
  /** compatibility 모드에서 ASCII를 얼마나 채웠는지. 한글 전용이면 없다. */
  latinCoverage?: LatinCoverageResult
}

export type { FontIdentity } from './fontIdentity'
export { createFontIdentity } from './fontIdentity'

export interface FinalRegionGlyphData {
  unicode: number
  char: string
  advanceWidth: number
  finalInk: DeepReadonly<FinalGlyphInk>
  originX: number
  slant: number
}

function ringSignedArea(ring: readonly Readonly<{ x: number; y: number }>[]): number {
  return ring.reduce((sum, point, index) => {
    const next = ring[(index + 1) % ring.length]
    return sum + point.x * next.y - next.x * point.y
  }, 0) / 2
}

function hasFiniteRingPoints(ring: readonly Readonly<{ x: number; y: number }>[]): boolean {
  return ring.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
}

function assertFinalRegionGlyphData(glyphData: FinalRegionGlyphData): void {
  if ([...glyphData.char].length !== 1 || glyphData.char.codePointAt(0) !== glyphData.unicode
    || !Number.isInteger(glyphData.unicode) || glyphData.unicode < 0 || glyphData.unicode > 0x10FFFF) {
    throw new Error('Shape final glyph의 char와 unicode가 일치해야 합니다.')
  }
  if (!Number.isFinite(glyphData.advanceWidth) || glyphData.advanceWidth <= 0
    || !Number.isFinite(glyphData.originX) || !Number.isFinite(glyphData.slant)) {
    throw new Error('Shape final glyph의 advanceWidth, originX, slant가 유효해야 합니다.')
  }
  if (!Array.isArray(glyphData.finalInk.regions) || glyphData.finalInk.regions.length === 0) {
    throw new Error('Shape final glyph의 regions가 비어 있습니다.')
  }
  for (const region of glyphData.finalInk.regions) {
    if (!Array.isArray(region.outer) || !Array.isArray(region.holes) || region.outer.length < 3 || ringSignedArea(region.outer) >= 0
      || !hasFiniteRingPoints(region.outer)) {
      throw new Error('Shape final glyph outer ring이 유효한 시계 방향 윤곽이어야 합니다.')
    }
    for (const hole of region.holes) {
      if (!Array.isArray(hole) || hole.length < 3 || ringSignedArea(hole) <= 0
        || !hasFiniteRingPoints(hole)) {
        throw new Error('Shape final glyph hole ring이 유효한 반시계 방향 윤곽이어야 합니다.')
      }
    }
  }
}

export interface CmapMapping {
  codePoint: number
  glyphIndex: number
}

const CMAP_FORMAT_4_MAX_LENGTH = 0xffff
const CMAP_FORMAT_4_BASE_LENGTH = 16
const CMAP_FORMAT_4_BYTES_PER_SEGMENT = 8
type LocalizedFontName = Record<string, string>
type PlatformFontNames = Record<string, LocalizedFontName>
type OpenTypeFontNames = Record<'unicode' | 'macintosh' | 'windows', PlatformFontNames>

/**
 * format 4 cmap은 길이 필드가 uint16이라 병합 후 segment가 8,189개를 넘을 수 없다.
 * opentype.js가 손상된 길이를 기록하기 전에 명시적으로 출력을 중단한다.
 */
export function assertCmapFormat4Capacity(mappings: readonly CmapMapping[]): void {
  for (const mapping of mappings) {
    if (!Number.isInteger(mapping.codePoint) || !Number.isInteger(mapping.glyphIndex)) {
      throw new Error('cmap 매핑에는 정수 Unicode와 글리프 인덱스가 필요합니다.')
    }
    if (mapping.codePoint < 0 || mapping.codePoint > 0x10ffff || mapping.glyphIndex < 0) {
      throw new Error('cmap 매핑이 유효한 Unicode 또는 글리프 인덱스 범위를 벗어났습니다.')
    }
    if (mapping.codePoint === 0xffff) {
      throw new Error('U+FFFF는 cmap format 4 terminator로 예약되어 있습니다.')
    }
  }

  const bmpMappings = mappings
    .filter(({ codePoint }) => codePoint >= 0 && codePoint < 0xffff)
    .slice()
    .sort((a, b) => a.codePoint - b.codePoint)

  let mergedRunCount = 0
  let previous: CmapMapping | undefined

  for (const mapping of bmpMappings) {
    if (previous?.codePoint === mapping.codePoint) {
      throw new Error(`중복된 Unicode cmap 매핑입니다: U+${mapping.codePoint.toString(16).toUpperCase()}`)
    }

    const continuesPreviousRun = previous !== undefined
      && mapping.codePoint === previous.codePoint + 1
      && mapping.glyphIndex === previous.glyphIndex + 1
    if (!continuesPreviousRun) mergedRunCount += 1
    previous = mapping
  }

  // 마지막 U+FFFF terminator segment까지 format 4 길이에 포함한다.
  const format4Length = CMAP_FORMAT_4_BASE_LENGTH
    + CMAP_FORMAT_4_BYTES_PER_SEGMENT * (mergedRunCount + 1)
  if (format4Length > CMAP_FORMAT_4_MAX_LENGTH) {
    throw new Error(
      `Unicode cmap 구간이 format 4 용량을 초과했습니다 (${mergedRunCount.toLocaleString()}개).`,
    )
  }
}

/** OS/2 achVendID · name ID 3에 쓰는 4자 제작자 표시. */
export const FONT_VENDOR_ID = 'FTMK'

/** 인쇄 가능한 ASCII(U+0021~U+007E). compatibility 모드가 채우려는 범위. */
export const ASCII_PRINTABLE_CODE_POINTS: readonly number[] = Array.from({ length: 0x7e - 0x21 + 1 }, (_, index) => 0x21 + index)

/**
 * opentype.js 안의 이름은 CFF Top DICT(FontName · FullName · FamilyName · Weight · version)의 출처로만 쓴다.
 * name 표 자체는 `finalizeOpenTypePackaging`이 다시 쓴다. 그래서 여기엔 ASCII 영문만 넣어 CFF와 name이 같은 값을 갖게 한다.
 */
function applyEnglishFontNames(font: InstanceType<typeof opentype.Font>, identity: FontIdentity, revision = 0): void {
  const names = font.names as OpenTypeFontNames
  const version = fontVersionText(revision)
  for (const platform of ['unicode', 'macintosh', 'windows'] as const) {
    names[platform] = {
      copyright: { en: licenseNamingOf().copyright },
      fontFamily: { en: identity.asciiFamilyName },
      fontSubfamily: { en: identity.styleName },
      uniqueID: { en: uniqueIdText(identity, revision) },
      fullName: { en: identity.fullName },
      version: { en: `Version ${version}` },
      postScriptName: { en: identity.postScriptName },
      preferredFamily: { en: identity.asciiFamilyName },
      preferredSubfamily: { en: identity.styleName },
    }
  }
}


/** name ID 3. 버전이 들어가므로 같은 이름으로 다시 받아도 파일마다 다르다 — iOS가 새 파일로 알아본다. */
function uniqueIdText(identity: FontIdentity, revision = 0): string {
  return `${fontVersionText(revision)};${FONT_VENDOR_ID};${identity.postScriptName}`
}

/** name 표에 쓸 값. ID 1 · 2 · 4 · 6과 한국어 localized 이름을 한 출처(`identity`)에서, 출처 · 라이선스는 `fontLicense.ts`에서 만든다. */
export function namingOf(identity: FontIdentity, revision = 0, serial?: string): OpenTypeNaming {
  const license = licenseNamingOf(serial)
  return {
    ...license,
    familyName: identity.asciiFamilyName,
    subfamilyName: identity.styleName,
    uniqueId: uniqueIdText(identity, revision),
    fullName: identity.fullName,
    version: `Version ${fontVersionText(revision)}`,
    postScriptName: identity.postScriptName,
    localized: identity.localizedFamilyName && identity.localizedFullName
      ? [{ windowsLanguageId: WINDOWS_LANGUAGE_KOREAN, familyName: identity.localizedFamilyName, fullName: identity.localizedFullName }]
      : [],
  }
}

/** opentype.js 출력 → iOS 친화 OTF(Unicode cmap · 정리된 name · 스타일 비트 · 버전). 모든 추출 경로가 이 문을 지난다. */
function packageFont(
  font: InstanceType<typeof opentype.Font>,
  identity: FontIdentity,
  revision = 0,
  cff?: { charStrings: readonly Uint8Array[]; globalSubrs: readonly Uint8Array[] },
  serial?: string,
): ArrayBuffer {
  // 글리프를 `compactGlyphForCff`로 굳혔으면 opentype.js는 대역 윤곽으로 묶고, CharStrings(와 전역 서브루틴)만 진짜 바이트로 갈아 끼운다.
  const raw = cff ? replaceCffCharStrings(font.toArrayBuffer() as ArrayBuffer, cff.charStrings, cff.globalSubrs) : font.toArrayBuffer() as ArrayBuffer
  return finalizeOpenTypePackaging(raw, { naming: namingOf(identity, revision, serial), macStyle: styleFlagsOf(identity.styleName), revision })
}

/** fsSelection: 스타일 이름과 같은 답. Bold면 BOLD(0x20), 아니면 REGULAR(0x40). Italic은 아직 안 만든다. */
function fsSelectionOf(styleName: string): number {
  const flags = styleFlagsOf(styleName)
  const bits = (flags.bold ? 0x0020 : 0) | (flags.italic ? 0x0001 : 0)
  return bits === 0 ? 0x0040 : bits
}

// ===== 컨투어 → opentype.js Path 변환 =====

/**
 * 윤곽 컨투어 배열을 opentype.js Path로 변환
 *
 * ContourPoint.onCurve에 따라:
 * - true: lineTo (on-curve 점)
 * - false: off-curve 제어점으로 축적 후 curveTo
 */
function contoursToPath(contours: Contour[]): InstanceType<typeof opentype.Path> {
  const path = new opentype.Path()

  for (const contour of contours) {
    if (contour.length < 3) continue

    // 첫 on-curve 점 찾기
    let startIdx = 0
    for (let i = 0; i < contour.length; i++) {
      if (contour[i].onCurve) {
        startIdx = i
        break
      }
    }

    // 시작점으로 이동
    path.moveTo(contour[startIdx].x, contour[startIdx].y)

    // 나머지 점 순회
    const len = contour.length
    let i = 1
    const offCurveBuffer: Array<{ x: number; y: number }> = []

    while (i < len) {
      const idx = (startIdx + i) % len
      const point = contour[idx]

      if (point.onCurve) {
        if (offCurveBuffer.length === 0) {
          // 직선
          path.lineTo(point.x, point.y)
        } else if (offCurveBuffer.length === 1) {
          // Quadratic bezier (opentype.js quadraticCurveTo)
          path.quadraticCurveTo(
            offCurveBuffer[0].x, offCurveBuffer[0].y,
            point.x, point.y
          )
          offCurveBuffer.length = 0
        } else if (offCurveBuffer.length >= 2) {
          // Cubic bezier
          path.curveTo(
            offCurveBuffer[0].x, offCurveBuffer[0].y,
            offCurveBuffer[1].x, offCurveBuffer[1].y,
            point.x, point.y
          )
          offCurveBuffer.length = 0
        }
      } else {
        offCurveBuffer.push({ x: point.x, y: point.y })
      }

      i++
    }

    // 남은 off-curve 점 처리 (시작점으로 닫기)
    const startPoint = contour[startIdx]
    if (offCurveBuffer.length === 1) {
      path.quadraticCurveTo(
        offCurveBuffer[0].x, offCurveBuffer[0].y,
        startPoint.x, startPoint.y
      )
    } else if (offCurveBuffer.length >= 2) {
      path.curveTo(
        offCurveBuffer[0].x, offCurveBuffer[0].y,
        offCurveBuffer[1].x, offCurveBuffer[1].y,
        startPoint.x, startPoint.y
      )
    }

    path.close()
  }

  return path
}

// ===== 글리프 생성 =====

/**
 * GlyphData → OTF에 들어가는 최종 컨투어(폰트 좌표, 획 겹침 합친 뒤).
 * 화면 잉크와 맞는지 재는 테스트가 같은 값을 보도록 따로 뺐다.
 */
export function glyphDataToFontContours(glyphData: GlyphData, simplifyEpsilon?: number): Contour[] {
  // CFF 1은 겹친 컨투어를 even-odd로 상쇄하므로 획별 잉크 묶음을 유지한다.
  const contourGroups: Contour[][] = []

  for (const resolved of glyphData.strokes) {
    const renderStyle = glyphData.strokeStyle ?? { mode: 'brush' as const, brush: glyphData.brush }
    // 둥근 붓촉이라도 전역 둥글기가 있으면 화면과 같은 채운 윤곽(`strokeToRenderInkGroups`)으로 간다.
    if (needsFilledRenderInk(renderStyle)) {
      const groups = brushInkGroupsToFontContours(
        renderStyle.mode === 'brush' && renderStyle.brush.tip !== 'round'
          ? strokeToBrushInkGroups(resolved.stroke, resolved.box, glyphData.weightMultiplier, renderStyle.brush)
          : strokeToRenderInkGroups(resolved.stroke, resolved.box, glyphData.weightMultiplier, renderStyle, { join: { linejoin: resolved.effectiveLinejoin, miterLimit: miterLimitOf(renderStyle) } }),
        UPM,
        ASCENDER,
        glyphData.slant,
      )
      contourGroups.push(...groups)
      continue
    }
    const contours = strokeToContours(
      resolved.stroke,
      resolved.box,
      UPM,
      {
        weightMultiplier: glyphData.weightMultiplier,
        slant: glyphData.slant,
        globalLinecap: resolved.effectiveLinecap,
        globalLinejoin: resolved.effectiveLinejoin,
        miterLimit: miterLimitOf(renderStyle),
        ascender: ASCENDER,
      }
    )
    if (contours.length > 0) contourGroups.push(contours)
  }

  // 세로줄기 부리: 화면과 같은 함수로 만든 면을 획 잉크와 함께 합친다.
  const beakGroups = stemBeakInkGroups(glyphData.strokes.map((resolved, index) => ({
    stroke: resolved.stroke,
    box: resolved.box,
    // 부리는 기둥 폭에 맞춘다(화면과 같이 가로·세로 대비를 읽는다).
    weightMultiplier: glyphData.weightMultiplier * verticalWidthFactorOf(glyphData.strokeStyle),
    group: resolved.beakGroup ?? `stroke-${index}`,
    style: resolved.beakStyle,
  })), glyphData.stemBeak, glyphData.strokeStyle)
  contourGroups.push(...brushInkGroupsToFontContours(beakGroups.flat(), UPM, ASCENDER, glyphData.slant))

  // 합치기 전에는 단순화하지 않는다 — 살짝 닿는 획이 떨어져 윤곽 개수가 바뀐다(G1에서 확인, 10-02). 합친 뒤에만 ε를 쓴다.
  let mergedContours: Contour[]
  try {
    mergedContours = mergeStrokeContourGroupsForCff(contourGroups)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`${glyphData.char}(U+${glyphData.unicode.toString(16).toUpperCase()}) 컨투어 합치기 실패: ${reason}`)
  }
  return simplifyEpsilon ? simplifyMergedContours(mergedContours, simplifyEpsilon) : mergedContours
}

/**
 * GlyphData → opentype.js Glyph 변환
 */
function createGlyph(
  glyphData: GlyphData,
  simplifyEpsilon?: number,
): InstanceType<typeof opentype.Glyph> {
  const mergedContours = glyphDataToFontContours(glyphData, simplifyEpsilon)

  // 겹침이 제거된 컨투어 → opentype.js Path
  const path = contoursToPath(mergedContours)

  // 유니코드 이름 생성
  const unicodeHex = glyphData.unicode.toString(16).toUpperCase().padStart(4, '0')

  return new opentype.Glyph({
    name: `uni${unicodeHex}`,
    unicode: glyphData.unicode,
    advanceWidth: glyphData.advanceWidth,
    path: path,
  })
}

/** 윤곽을 못 만든 글자. 자리(cmap · 너비)는 지키고 모양만 비운다. */
function createEmptyGlyph(glyphData: GlyphData): InstanceType<typeof opentype.Glyph> {
  const unicodeHex = glyphData.unicode.toString(16).toUpperCase().padStart(4, '0')
  return new opentype.Glyph({
    name: `uni${unicodeHex}`,
    unicode: glyphData.unicode,
    advanceWidth: glyphData.advanceWidth,
    path: new opentype.Path(),
  })
}

// ===== 병렬 추출 운반형 (플랜 2026-10-02 추출 워커 병렬) =====

/** Worker · 자식 프로세스가 글자 하나를 수집 → 윤곽 → CharString까지 굳혀 나르는 형태. 구조 복제(postMessage)로 넘어간다. */
export interface PortableHangulGlyph {
  unicode: number
  char: string
  advanceWidth: number
  charString: Uint8Array
  inkBox: { y1: number; y2: number } | null
  /** opentype.js getMetrics 대역 두 점(`compactGlyphForCff`의 stub). 윤곽 없으면 null. */
  stub: { x1: number; y1: number; x2: number; y2: number } | null
  /** 윤곽 생성이 실패해 빈 글리프로 넣었다. */
  skipped: boolean
  /** `placementOf`를 줬는데도 스키마 상자로 떨어졌다. */
  schemaFallback: boolean
}

/** 글자 하나를 수집부터 CharString까지. 직렬 경로(createGlyph → compactGlyphForCff)와 같은 코드가 돌아 결과 바이트가 같다. */
export function portableHangulGlyphOf(
  char: string,
  placementOf: GlyphPlacementResolver | undefined,
  simplifyEpsilon?: number,
): PortableHangulGlyph | null {
  const data = collectGlyphDataWithPlacement(char, placementOf)
  if (!data) return null
  let glyph: InstanceType<typeof opentype.Glyph>
  let skipped = false
  try {
    glyph = createGlyph(data, simplifyEpsilon)
  } catch (error) {
    console.error(`글리프 생성 실패, 빈 글리프로 넣음: ${data.char}`, error)
    skipped = true
    glyph = createEmptyGlyph(data)
  }
  const compact = compactGlyphForCff(glyph)
  const commands = (glyph.path as InstanceType<typeof opentype.Path>).commands as Array<{ type: string; x?: number; y?: number }>
  const stub = commands.length >= 2 && commands[0].type === 'M' && commands[1].type === 'L'
    ? { x1: commands[0].x ?? 0, y1: commands[0].y ?? 0, x2: commands[1].x ?? 0, y2: commands[1].y ?? 0 }
    : null
  return {
    unicode: data.unicode,
    char: data.char,
    advanceWidth: data.advanceWidth,
    charString: compact.charString,
    inkBox: compact.inkBox,
    stub,
    skipped,
    schemaFallback: data.unicode >= 0xAC00 && data.placementKind === 'schema',
  }
}

/** 운반형 → 조립용 글리프. 대역 윤곽(stub)까지 직렬 경로와 같게 복원한다. */
function glyphOfPortable(portable: PortableHangulGlyph): InstanceType<typeof opentype.Glyph> {
  const path = new opentype.Path()
  if (portable.stub) {
    path.moveTo(portable.stub.x1, portable.stub.y1)
    path.lineTo(portable.stub.x2, portable.stub.y2)
  }
  const unicodeHex = portable.unicode.toString(16).toUpperCase().padStart(4, '0')
  return new opentype.Glyph({
    name: `uni${unicodeHex}`,
    unicode: portable.unicode,
    advanceWidth: portable.advanceWidth,
    path,
  })
}

/** Shape final regions에는 출력 좌표 투영만 적용한다. Boolean과 획 확장은 재실행하지 않는다. */
function createFinalRegionGlyph(
  glyphData: FinalRegionGlyphData,
): InstanceType<typeof opentype.Glyph> {
  const contours = projectFinalGlyphInkToFontContours(glyphData.finalInk, {
    upm: UPM,
    ascender: ASCENDER,
    slant: glyphData.slant,
    originX: glyphData.originX,
  })
  const unicodeHex = glyphData.unicode.toString(16).toUpperCase().padStart(4, '0')
  return new opentype.Glyph({
    name: `uni${unicodeHex}`,
    unicode: glyphData.unicode,
    advanceWidth: glyphData.advanceWidth,
    path: contoursToPath(contours),
  })
}

/**
 * 자동 문맥 선택이 연결되기 전, 검증된 Shape request 하나를 실제 OTF로 확인하는 명시적 seam.
 * 전체 11,223자를 미리 면으로 만들지 않고 전달된 한 글리프만 소비한다.
 */
export function buildFinalRegionPrototypeFontBuffer(
  glyphData: FinalRegionGlyphData,
  familyName = 'FontMaker Shape Prototype',
): ArrayBuffer {
  assertFinalRegionGlyphData(glyphData)
  const identity = createFontIdentity(familyName, 'Regular')
  const glyphs = [
    createNotdefGlyph(),
    createSpaceGlyph(SPACE_ADVANCE),
    createFinalRegionGlyph(glyphData),
  ]
  const font = new opentype.Font({
    familyName: identity.asciiFamilyName,
    styleName: 'Regular',
    unitsPerEm: UPM,
    ascender: LINE_METRICS.ascender,
    descender: LINE_METRICS.descender,
    glyphs,
    tables: { os2: { sTypoAscender: ASCENDER, sTypoDescender: DESCENDER, sTypoLineGap: 0, achVendID: FONT_VENDOR_ID } },
  })
  applyEnglishFontNames(font, identity)
  return packageFont(font, identity)
}

/**
 * .notdef 글리프 생성 (빈 사각형)
 */
function createNotdefGlyph(): InstanceType<typeof opentype.Glyph> {
  const path = new opentype.Path()

  // 외곽 사각형 (시계 방향)
  const margin = 50
  const w = DEFAULT_ADVANCE_WIDTH - margin * 2
  const h = UPM * 0.8
  const y0 = 0

  path.moveTo(margin, y0)
  path.lineTo(margin + w, y0)
  path.lineTo(margin + w, y0 + h)
  path.lineTo(margin, y0 + h)
  path.close()

  // 내부 빈 공간 (반시계 방향 = 구멍)
  const inset = 40
  path.moveTo(margin + inset, y0 + inset)
  path.lineTo(margin + inset, y0 + h - inset)
  path.lineTo(margin + w - inset, y0 + h - inset)
  path.lineTo(margin + w - inset, y0 + inset)
  path.close()

  return new opentype.Glyph({
    name: '.notdef',
    unicode: 0,
    advanceWidth: DEFAULT_ADVANCE_WIDTH,
    path: path,
  })
}

/**
 * 스페이스 글리프 생성
 */
function createSpaceGlyph(advanceWidth: number): InstanceType<typeof opentype.Glyph> {
  return new opentype.Glyph({
    name: 'space',
    unicode: 32,
    advanceWidth,
    path: new opentype.Path(),
  })
}

// ===== 다운로드 =====

/**
 * ArrayBuffer를 TTF 파일로 다운로드. 완료 페이지의 `다시 받기`도 같은 길.
 */
export function downloadTTF(
  arrayBuffer: ArrayBuffer,
  fileName: string = 'kangul.otf'
): void {
  const blob = new Blob([arrayBuffer], { type: 'font/otf' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()

  // 정리
  setTimeout(() => {
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }, 100)
}

// ===== 청크 처리 유틸리티 =====

/**
 * 대량 항목을 청크 단위로 처리 (UI 블로킹 방지)
 */
async function processInChunks<T, R>(
  items: T[],
  processor: (item: T) => R,
  chunkSize: number = 100,
  onProgress?: (done: number, total: number) => void
): Promise<R[]> {
  const results: R[] = []

  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize)
    for (const item of chunk) {
      results.push(processor(item))
    }

    const done = Math.min(i + chunkSize, items.length)
    onProgress?.(done, items.length)

    // UI 스레드에 제어권 양보
    await new Promise(resolve => setTimeout(resolve, 0))
  }

  return results
}

/**
 * 윈도우는 usWinAscent/usWinDescent 밖의 잉크를 잘라 그리고, 그 합을 줄 높이로 쓴다. 바닥은 노토(1160 / 288, `WIN_METRICS`)라
 * 맥(hhea)과 같은 1.448em. 획을 위아래로 크게 옮긴 글자도 잘리지 않게 실제 잉크 끝까지 넓힌다.
 */
export function windowsClipMetrics(
  glyphs: ReadonlyArray<InstanceType<typeof opentype.Glyph>>,
): { usWinAscent: number; usWinDescent: number } {
  return windowsClipMetricsOfBoxes(glyphs.map((glyph) => glyph.path?.commands.length ? glyph.getBoundingBox() : null))
}

/** 잉크 상자로 재는 쪽. 윤곽을 CharString으로 굳힌 뒤에는 이 상자만 남는다. */
function windowsClipMetricsOfBoxes(
  boxes: ReadonlyArray<{ y1: number; y2: number } | null>,
): { usWinAscent: number; usWinDescent: number } {
  let yMax: number = WIN_METRICS.ascent
  let yMin: number = -WIN_METRICS.descent
  for (const box of boxes) {
    if (!box) continue
    yMax = Math.max(yMax, box.y2)
    yMin = Math.min(yMin, box.y1)
  }
  return { usWinAscent: Math.ceil(yMax), usWinDescent: Math.ceil(-yMin) }
}

// ===== 메인 생성 함수 =====

/** compatibility 모드의 영문 · 숫자 글리프. 출처가 없거나 글자를 못 주면 넣지 않는다. */
function createLatinGlyphs(coverage: ExportCoverageOptions | undefined): { glyphs: Array<InstanceType<typeof opentype.Glyph>>; result?: LatinCoverageResult } {
  if (!coverage || coverage.mode !== 'compatibility') return { glyphs: [] }
  const glyphs: Array<InstanceType<typeof opentype.Glyph>> = []
  const missing: number[] = []
  for (const codePoint of ASCII_PRINTABLE_CODE_POINTS) {
    const source = coverage.latinSource?.glyphFor(codePoint) ?? null
    if (!source) { missing.push(codePoint); continue }
    glyphs.push(new opentype.Glyph({
      name: `uni${codePoint.toString(16).toUpperCase().padStart(4, '0')}`,
      unicode: codePoint,
      advanceWidth: source.advanceWidth,
      path: contoursToPath(source.contours),
    }))
  }
  return { glyphs, result: { requested: ASCII_PRINTABLE_CODE_POINTS.length, provided: glyphs.length, missing } }
}

/** 파일 이름. 사용자가 적은 이름(한글 그대로)에 `.otf`. */
export function exportFileNameOf(familyName: string): string {
  const sanitizedName = familyName.replace(/[^a-zA-Z0-9가-힣ㄱ-ㅎㅏ-ㅣ\s_-]/g, '').trim() || DEFAULT_FAMILY_NAME
  return `${sanitizedName}.otf`
}

/**
 * OTF 바이트를 만든다(내려받지 않는다). 테스트 · 스크립트 · 완료 페이지가 같은 파일을 본다.
 *
 * 전체 파이프라인:
 * 1. 스토어에서 전체 글리프 데이터 수집 (11,000+ 글리프)
 * 2. 각 글리프의 획을 윤곽 컨투어로 변환
 * 3. opentype.js 폰트 조립 → `finalizeOpenTypePackaging`(Unicode cmap · name · 스타일 비트 · 버전)
 * 4. `validateOpenTypeForIOS`로 다시 읽어 확인
 *
 * async로 구현하여 UI 블로킹 방지 (100개씩 청크 처리)
 */
export async function generateFontBuffer(
  options: FontGeneratorOptions = {}
): Promise<FontGeneratorResult> {
  const {
    familyName = DEFAULT_FAMILY_NAME,
    asciiFamilyName,
    onProgress,
    placementOf,
    revision = 0,
    coverage,
    simplifyEpsilon,
    hangulPortables,
    serial,
  } = options

  // 단계별 걸린 시간(ms). 느린 폰트(손글씨체 등)의 병목을 콘솔에서 바로 보려고 끝에 한 줄로 찍는다.
  const clock = performance.now()
  const marks: Array<[string, number]> = []
  const mark = (label: string): void => { marks.push([label, Math.round(performance.now() - clock)]) }

  try {
    // Phase 1: 글리프 데이터 수집. 운반형이 오면 호출자(병렬 러너)가 이미 수집 · 변환 진행을 보고했다.
    if (!hangulPortables) onProgress?.(0, 1, '글리프 데이터 수집 중...')

    // 모델 상자는 글자마다 획을 칸에 맞추느라 전수에 십여 초가 걸린다. 나눠 돌려 진행 표시가 멈추지 않게 한다.
    // 운반형이 오면(병렬 추출) Worker가 수집을 이미 했으므로 건너뛴다.
    const glyphDataList = hangulPortables ? [] : (await processInChunks(
      allExportChars(),
      (char) => collectGlyphDataWithPlacement(char, placementOf),
      placementOf ? 100 : 2000,
      (done, total) => onProgress?.(done, total, '글리프 데이터 수집 중...'),
    )).filter((data): data is GlyphData => data !== null)
    mark('수집')
    const schemaFallbackCount = placementOf
      ? (hangulPortables
        ? hangulPortables.filter((portable) => portable.schemaFallback).length
        : glyphDataList.filter((data) => data.unicode >= 0xAC00 && data.placementKind === 'schema').length)
      : undefined

    const hangulCodePoints = hangulPortables
      ? hangulPortables.map((portable) => portable.unicode)
      : glyphDataList.map((data) => data.unicode)
    if (hangulCodePoints.length === 0) {
      return { success: false, glyphCount: 0, error: '생성할 글리프가 없습니다.' }
    }

    // 글리프 순서: .notdef · space · (compatibility 모드 ASCII) · 한글. cmap은 이 순서 하나에서 나온다.
    const latin = createLatinGlyphs(coverage)
    const hangulFirstIndex = 2 + latin.glyphs.length
    assertCmapFormat4Capacity([
      { codePoint: 0x20, glyphIndex: 1 },
      ...latin.glyphs.map((glyph, index) => ({ codePoint: glyph.unicode as number, glyphIndex: index + 2 })),
      ...hangulCodePoints.map((codePoint, index) => ({
        codePoint,
        glyphIndex: index + hangulFirstIndex,
      })),
    ])

    // Phase 2: 글리프 변환 (획 → 윤곽)
    const glyphs: Array<InstanceType<typeof opentype.Glyph>> = [
      createNotdefGlyph(),
      createSpaceGlyph(SPACE_ADVANCE),
      ...latin.glyphs,
    ]

    // 한 글자가 실패해도 폰트 전체를 버리지 않는다. 그 글자만 빈 글리프로 넣고 알린다(피드백 35).
    // 만들자마자 윤곽을 CharString 바이트로 굳힌다. opentype.js가 윤곽 전체를 숫자 배열로 묶으면 아이폰에서 메모리가 터진다.
    const skippedChars: string[] = []
    const compacted: CompactGlyph[] = glyphs.map((glyph) => compactGlyphForCff(glyph))
    const hangulGlyphs = hangulPortables
      ? hangulPortables.map((portable) => {
        if (portable.skipped) skippedChars.push(portable.char)
        compacted.push({ charString: portable.charString, inkBox: portable.inkBox })
        return glyphOfPortable(portable)
      })
      : await processInChunks(
        glyphDataList,
        (data) => {
          let glyph: InstanceType<typeof opentype.Glyph>
          try {
            glyph = createGlyph(data, simplifyEpsilon)
          } catch (error) {
            console.error(`글리프 생성 실패, 빈 글리프로 넣음: ${data.char}`, error)
            skippedChars.push(data.char)
            glyph = createEmptyGlyph(data)
          }
          compacted.push(compactGlyphForCff(glyph))
          return glyph
        },
        100,
        (done, total) => {
          onProgress?.(done, total, '글리프 윤곽 변환 중...')
        }
      )

    glyphs.push(...hangulGlyphs)
    mark('윤곽 변환')

    // Phase 3: 폰트 조립. 서브루틴(파일 줄이기)은 Worker에서 조립과 같이 돈다.
    onProgress?.(0, 1, '폰트 파일 생성 중...')
    const subroutinized = subroutinizeForExport(compacted.map((entry) => entry.charString))

    // 글로벌 스타일에서 weight 가져오기. 스타일 이름 · fsSelection · macStyle은 전부 이 하나에서 나온다.
    const styleState = useGlobalStyleStore.getState()
    const usWeightClass = styleState.style.weight || 400
    const styleName = options.styleName ?? styleNameForWeight(usWeightClass)
    const identity = createFontIdentity(familyName, styleName, { asciiFamilyName })
    const fsSelection = fsSelectionOf(identity.styleName)

    const font = new opentype.Font({
      familyName: identity.asciiFamilyName,
      styleName: identity.styleName,
      unitsPerEm: UPM,
      ascender: LINE_METRICS.ascender,
      descender: LINE_METRICS.descender,
      glyphs: glyphs,
      // opentype.js는 weightClass ≥ 600이면 head.macStyle에 bold를 켠다. 굵기는 OS/2에만 두고 macStyle은 스타일 이름을 따라 packageFont가 맞춘다.
      widthClass: 5,       // Normal
      fsSelection,
      tables: {
        os2: {
          usWeightClass,
          usWidthClass: 5,
          achVendID: FONT_VENDOR_ID,
          // Basic Latin(space) + Hangul Compatibility Jamo(bit 52) + Hangul Syllables(bit 56)
          ulUnicodeRange1: OS2_UNICODE_RANGE_1,
          ulUnicodeRange2: OS2_UNICODE_RANGE_2,
          ulUnicodeRange3: 0x00000000,
          ulUnicodeRange4: 0x00000000,
          // CP949 Korean Wansung (bit 19)
          ulCodePageRange1: OS2_CODE_PAGE_RANGE_1,
          ulCodePageRange2: 0,
          // Windows 클리핑 메트릭 (양수값, macOS는 hhea 사용하므로 영향 없음)
          ...windowsClipMetricsOfBoxes(compacted.map((entry) => entry.inkBox)),
          sTypoAscender: ASCENDER,
          sTypoDescender: DESCENDER,
          sTypoLineGap: 0,
          fsSelection,
        },
      },
    })

    // CFF 이름의 출처. name 표는 packageFont가 같은 identity로 다시 쓴다.
    applyEnglishFontNames(font, identity, revision)

    // Phase 4: 묶고 다시 읽어 확인
    mark('폰트 객체 조립')
    const subroutines = await subroutinized
    mark('서브루틴 대기')
    const arrayBuffer = packageFont(font, identity, revision, subroutines, serial)
    mark('패키징')
    const validation = validateOpenTypeForIOS(arrayBuffer)
    mark('검사')
    console.info('[OTF 추출 시간 누적 ms]', Object.fromEntries(marks))
    if (!validation.ok) console.error('OTF 검사 오류:', summarizeValidation(validation), validation.issues.filter((issue) => issue.severity === 'error'))
    else if (validation.issues.some((issue) => issue.severity === 'warning')) console.warn('OTF 검사 경고:', validation.issues.filter((issue) => issue.severity === 'warning'))

    return {
      success: true,
      glyphCount: glyphs.length,
      fileSize: arrayBuffer.byteLength,
      schemaFallbackCount,
      skippedChars,
      bytes: arrayBuffer,
      fileName: exportFileNameOf(familyName),
      identity,
      validation,
      latinCoverage: latin.result,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('폰트 생성 실패:', error)
    return {
      success: false,
      glyphCount: 0,
      error: `폰트 생성 실패: ${message}`,
    }
  }
}

/** 이미 폰트 좌표(1000u, y 위로, CFF 방향)로 만든 한글 윤곽 하나. 줄기 엔진 추출(`src-next/stemExport`)이 쓴다. */
export interface ContourGlyphInput {
  unicode: number
  advanceWidth: number
  contours: Contour[]
}

export interface ContourFontOptions {
  familyName: string
  asciiFamilyName?: string
  /** OS/2 usWeightClass. 스타일 이름도 이것으로 정한다(600 이상 Bold) */
  weightClass: number
  revision?: number
  serial?: string
}

/**
 * 윤곽 목록 → OTF. 옛 추출과 같은 문(.notdef · space · CharString 굳히기 · 서브루틴 · `packageFont` · iOS 검사)을 지난다.
 * 스토어를 읽지 않는다. 글리프 순서 = .notdef · space · 받은 순서.
 */
export async function buildContourFontBuffer(input: readonly ContourGlyphInput[], options: ContourFontOptions): Promise<FontGeneratorResult> {
  if (input.length === 0) return { success: false, glyphCount: 0, error: '생성할 글리프가 없습니다.' }
  assertCmapFormat4Capacity([{ codePoint: 0x20, glyphIndex: 1 }, ...input.map((g, i) => ({ codePoint: g.unicode, glyphIndex: i + 2 }))])
  const glyphs = [createNotdefGlyph(), createSpaceGlyph(SPACE_ADVANCE), ...input.map((g) => new opentype.Glyph({
    name: `uni${g.unicode.toString(16).toUpperCase().padStart(4, '0')}`,
    unicode: g.unicode,
    advanceWidth: g.advanceWidth,
    path: contoursToPath(g.contours),
  }))]
  const compacted = glyphs.map((glyph) => compactGlyphForCff(glyph))
  const subroutinized = subroutinizeForExport(compacted.map((entry) => entry.charString))
  const styleName = styleNameForWeight(options.weightClass)
  const identity = createFontIdentity(options.familyName, styleName, { asciiFamilyName: options.asciiFamilyName })
  const fsSelection = fsSelectionOf(identity.styleName)
  const font = new opentype.Font({
    familyName: identity.asciiFamilyName,
    styleName: identity.styleName,
    unitsPerEm: UPM,
    ascender: LINE_METRICS.ascender,
    descender: LINE_METRICS.descender,
    glyphs,
    widthClass: 5,
    fsSelection,
    tables: {
      os2: {
        usWeightClass: options.weightClass,
        usWidthClass: 5,
        achVendID: FONT_VENDOR_ID,
        ulUnicodeRange1: OS2_UNICODE_RANGE_1,
        ulUnicodeRange2: OS2_UNICODE_RANGE_2,
        ulUnicodeRange3: 0,
        ulUnicodeRange4: 0,
        ulCodePageRange1: OS2_CODE_PAGE_RANGE_1,
        ulCodePageRange2: 0,
        ...windowsClipMetricsOfBoxes(compacted.map((entry) => entry.inkBox)),
        sTypoAscender: ASCENDER,
        sTypoDescender: DESCENDER,
        sTypoLineGap: 0,
        fsSelection,
      },
    },
  })
  applyEnglishFontNames(font, identity, options.revision ?? 0)
  // opentype.js는 hmtx lsb를 0으로 써서, 글리프 xMin으로 맞춘다(줄기 엔진 글자는 왼쪽 여백이 있음)
  const bytes = fixOtfSideBearings(packageFont(font, identity, options.revision ?? 0, await subroutinized, options.serial))
  const validation = validateOpenTypeForIOS(bytes)
  return { success: true, glyphCount: glyphs.length, fileSize: bytes.byteLength, bytes, fileName: exportFileNameOf(options.familyName), identity, validation }
}

/** `generateFontBuffer` + 내려받기. 화면의 추출 단추가 부른다. */
export async function generateAndDownloadFont(
  options: FontGeneratorOptions = {}
): Promise<FontGeneratorResult> {
  const result = await generateFontBuffer(options)
  if (result.success && result.bytes) downloadTTF(result.bytes, result.fileName)
  return result
}

/**
 * 프로토타입: 단일 문자의 글리프만 포함하는 테스트 폰트 생성
 *
 * 브라우저 콘솔에서 빠른 테스트용:
 * ```
 * import { downloadPrototypeFont } from './services/fontGenerator'
 * downloadPrototypeFont('가')
 * ```
 */
export async function downloadPrototypeFont(
  char: string = 'ㄱ',
  familyName: string = 'FontMaker Prototype'
): Promise<FontGeneratorResult> {
  try {
    const { collectGlyphDataForChar } = await import('./fontExportUtils')
    const glyphData = collectGlyphDataForChar(char)
    if (!glyphData) {
      return { success: false, glyphCount: 0, error: `'${char}'의 글리프 데이터를 찾을 수 없습니다.` }
    }

    assertCmapFormat4Capacity([
      { codePoint: 0x20, glyphIndex: 1 },
      { codePoint: glyphData.unicode, glyphIndex: 2 },
    ])

    const glyphs = [
      createNotdefGlyph(),
      createSpaceGlyph(SPACE_ADVANCE),
      createGlyph(glyphData),
    ]

    const identity = createFontIdentity(familyName, 'Regular')

    const font = new opentype.Font({
      familyName: identity.asciiFamilyName,
      styleName: identity.styleName,
      unitsPerEm: UPM,
      ascender: LINE_METRICS.ascender,
      descender: LINE_METRICS.descender,
      glyphs,
      tables: {
        os2: {
          achVendID: FONT_VENDOR_ID,
          ulUnicodeRange1: OS2_UNICODE_RANGE_1,
          ulUnicodeRange2: OS2_UNICODE_RANGE_2,
          ulCodePageRange1: OS2_CODE_PAGE_RANGE_1,
          ...windowsClipMetrics(glyphs),
          sTypoAscender: ASCENDER,
          sTypoDescender: DESCENDER,
          sTypoLineGap: 0,
        },
      },
    })

    applyEnglishFontNames(font, identity)

    const arrayBuffer = packageFont(font, identity)
    downloadTTF(arrayBuffer, `${familyName}-prototype.otf`)

    return {
      success: true,
      glyphCount: glyphs.length,
      fileSize: arrayBuffer.byteLength,
      identity,
      validation: validateOpenTypeForIOS(arrayBuffer),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { success: false, glyphCount: 0, error: message }
  }
}
