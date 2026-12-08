import { describe, expect, it } from 'vitest'
import baseJamos from '../../src/data/baseJamos.json'
import type { DecomposedSyllable, JamoData, LayoutType, Part, StrokeDataV2 } from '../../src/types'
import { RECIPE, VIS_CENTER, compose, rasterize } from './index'
import type { Recipe, VisCenterRow } from './index'
import { maskBox, maskCentroid } from './inkRaster'

/** 식 D 자리(꺼 둔 단계). 가상 획의 숫자는 지어낸 것이다(연구 값 아님). s · r은 자료 파일 값을 읽어 쓴다. */
const ON: Recipe = { ...RECIPE, steps: RECIPE.steps.map((step) => (step.id === 'visCenter' ? { ...step, enabled: true } : step)) }
const CELL = 1 / VIS_CENTER.ruler.cellsPerEm
const stroke = (points: [number, number][], thickness = 0.1, more: Partial<StrokeDataV2> = {}): StrokeDataV2 =>
  ({ id: 's', points: points.map(([x, y]) => ({ x, y })), closed: false, thickness, ...more }) as StrokeDataV2

const CHO = Object.keys(baseJamos.choseong), JUNG = Object.keys(baseJamos.jungseong), JONG = Object.keys(baseJamos.jongseong)
const BELOW = [8, 12, 13, 17, 18]
function syllable(order: number): DecomposedSyllable {
  const first = Math.floor(order / 588), vowel = Math.floor(order / 28) % 21, final = order % 28
  const jung = (baseJamos.jungseong as unknown as Record<string, JamoData>)[JUNG[vowel]]
  const kind = jung.horizontalStrokes && jung.verticalStrokes ? 'mixed' : BELOW.includes(vowel) ? 'horizontal' : 'vertical'
  return {
    char: String.fromCodePoint(0xac00 + order),
    choseong: (baseJamos.choseong as unknown as Record<string, JamoData>)[CHO[first]],
    jungseong: jung,
    jongseong: final ? (baseJamos.jongseong as unknown as Record<string, JamoData>)[JONG[final - 1]] : null,
    layoutType: `choseong-jungseong-${kind}${final ? '-jongseong' : ''}` as LayoutType,
  }
}
const orderOf = (char: string) => char.codePointAt(0)! - 0xac00
const stepOf = (out: ReturnType<typeof compose>) => out.trace.find((row) => row.id === 'visCenter')!
const rowsOf = (out: ReturnType<typeof compose>) => stepOf(out).detail as VisCenterRow[]

describe('잉크 칸 칠하기', () => {
  it('곧은 가로 획: 잉크 상자는 가운데선 ± 굵기 반, 끝 모양만큼 길어진다(칸 하나 안)', () => {
    const box = { x: 0, y: 0, width: 1, height: 1 }
    for (const [cap, grow] of [['butt', 0], ['square', 0.05], ['round', 0.05]] as const) {
      const painted = rasterize([{ strokes: [stroke([[0.2, 0.5], [0.8, 0.5]])], box }], 1, cap, VIS_CENTER.ruler.cellsPerEm)!
      const ink = maskBox(painted.raster, painted.masks[0])!
      const em = (cells: number, origin: number) => (origin + cells) / painted.raster.cells
      expect(Math.abs(em(ink.left, painted.raster.left) - (0.2 - grow))).toBeLessThanOrEqual(CELL)
      expect(Math.abs(em(ink.right, painted.raster.left) - (0.8 + grow))).toBeLessThanOrEqual(CELL)
      expect(Math.abs(em(ink.top, painted.raster.top) - 0.45)).toBeLessThanOrEqual(CELL)
      expect(Math.abs(em(ink.bottom, painted.raster.top) - 0.55)).toBeLessThanOrEqual(CELL)
      const middle = maskCentroid(painted.raster, painted.masks[0])!
      expect(Math.abs((painted.raster.left + middle.x) / painted.raster.cells - 0.5)).toBeLessThan(CELL)
    }
  })
  it('꺾인 획의 바깥 모서리는 깎인 이음으로 채운다(구멍이 없다)', () => {
    const painted = rasterize([{ strokes: [stroke([[0.2, 0.2], [0.8, 0.2], [0.8, 0.8]])], box: { x: 0, y: 0, width: 1, height: 1 } }], 1, 'butt', VIS_CENTER.ruler.cellsPerEm)!
    const { raster, masks } = painted
    const at = (x: number, y: number) => masks[0][(Math.floor(y * raster.cells) - raster.top) * raster.width + Math.floor(x * raster.cells) - raster.left]
    expect(at(0.8, 0.2)).toBe(1)
    expect(at(0.82, 0.18)).toBe(1)
    expect(at(0.5, 0.5)).toBe(0)
  })
})

describe('식 D 자리 단계', () => {
  it('차림표에서 꺼 두었다: 기본으로 돌리면 「꺼 둠」이고 칸이 그대로다', () => {
    const step = RECIPE.steps.find((row) => row.id === 'visCenter')!
    expect(step).toMatchObject({ status: 'ready', enabled: false })
    expect(step.data?.sha256).toBe(VIS_CENTER.source.sha256)
    const out = compose({ syllable: syllable(orderOf('각')), weight: 1 })
    expect(stepOf(out)).toMatchObject({ status: 'off', moved: [], detail: [] })
    expect(out.boxes).toEqual(compose({ syllable: syllable(orderOf('각')), weight: 1, off: new Set(['visCenter']) }).boxes)
  })

  it('정의 그대로: 네모 첫닿자 + 기둥 홀자면 첫닿자 가운데가 s + r × (기둥 왼 면 − s)에 온다(칸 하나 안)', () => {
    const jamo = (type: JamoData['type'], strokes: StrokeDataV2[]) => ({ char: 'x', type, strokes }) as unknown as JamoData
    const synthetic: DecomposedSyllable = {
      char: String.fromCodePoint(0xac00), layoutType: 'choseong-jungseong-vertical', jongseong: null,
      choseong: jamo('choseong', [stroke([[0, 0.5], [1, 0.5]])]), jungseong: jamo('jungseong', [stroke([[0.5, 0], [0.5, 1]])]),
    }
    const boxes = { CH: { x: 0.1, y: 0.3, width: 0.3, height: 0.1 }, JU: { x: 0.65, y: 0.05, width: 0.1, height: 0.9 } }
    const recipe: Recipe = { ...ON, steps: ON.steps.filter((step) => step.id === 'visCenter') }
    const out = compose({ syllable: synthetic, boxes, weight: 1 }, recipe)
    const side = VIS_CENTER.groups.find((group) => group.id === 'side' && group.final === 0)!
    const target = side.s + side.r * (0.65 - side.s)
    const ch = out.boxes!.CH!
    expect(Math.abs(ch.x + ch.width / 2 - target)).toBeLessThanOrEqual(CELL)
    expect(ch.width).toBe(boxes.CH.width)
    expect(ch.y).toBe(boxes.CH.y)
    expect(out.boxes!.JU).toBe(boxes.JU)
    expect(rowsOf(out)).toHaveLength(1)
    expect(stepOf(out).materials.constants).toMatchObject({ 'side.s': side.s, 'side.r': side.r, mix: VIS_CENTER.mix, armShare: VIS_CENTER.armShare })
  })

  it('짜임마다 맞는 묶음을 잰다: 받침 있는 옆 짜임은 첫닿자 좌우 · 위아래와 받침 위아래', () => {
    const groups = (char: string) => rowsOf(compose({ syllable: syllable(orderOf(char)), weight: 1 }, ON)).map((row) => row.group)
    expect(groups('가')).toEqual(['side'])
    expect(groups('각')).toEqual(['side', 'sideFinal', 'finalSide'])
    expect(groups('쓰')).toEqual(['below'])
    expect(groups('곡')).toEqual(['below', 'finalBelow'])
    expect(groups('과')).toEqual(['mixedX', 'mixedY'])
    expect(groups('괜')).toEqual(['mixedX', 'mixedY', 'finalMixed'])
  })

  it('④ 받침 · 아래 · 섞임은 새로 잰 글자가 든 r(제한 통과)이고, 새로 잰 글자는 자취에 「새로 잰 글자」로 남는다', () => {
    const missing = VIS_CENTER.newlyMeasured.finalBelow[0]
    const out = compose({ syllable: syllable(missing), weight: 1 }, ON)
    const row = rowsOf(out).find((one) => one.group === 'finalBelow')!
    expect(row).toMatchObject({ status: 'limitedPass', newlyMeasuredGlyph: true })
    expect(stepOf(out).note).toContain('newly measured glyph')
    const used = rowsOf(compose({ syllable: syllable(orderOf('곡')), weight: 1 }, ON)).find((one) => one.group === 'finalBelow')!
    expect(VIS_CENTER.newlyMeasured.finalBelow.includes(orderOf('곡'))).toBe(false)
    expect(used).toMatchObject({ status: 'limitedPass', newlyMeasuredGlyph: false })
    expect(VIS_CENTER.newlyMeasured.finalBelow).toHaveLength(1321)
    expect(VIS_CENTER.newlyMeasured.finalMixed).toHaveLength(1129)
    expect(VIS_CENTER.groups.filter((group) => group.part === 'JO').map((group) => [group.id, group.r])).toEqual([['finalSide', 0.4744], ['finalBelow', 0.4154], ['finalMixed', 0.3959]])
  })

  it('손으로 옮긴 칸은 옮기지 않는다', () => {
    const keep = new Set<Part>(['CH'])
    const base = compose({ syllable: syllable(orderOf('각')), weight: 1 })
    const out = compose({ syllable: syllable(orderOf('각')), boxes: base.boxes, weight: 1, keep, off: new Set(['startBoard']) }, ON)
    expect(out.boxes!.CH).toEqual(base.boxes!.CH)
    expect(out.boxes!.JO).not.toEqual(base.boxes!.JO)
    expect(rowsOf(out).filter((row) => row.part === 'CH').every((row) => row.kept && row.shift === 0)).toBe(true)
  })

  it('앱 기본 자모(97자마다 하나, 116자): 모두 재고, 식 자리에 칸 하나 안으로 오고, 크기 · 홀자 칸은 그대로다', () => {
    let rows = 0
    for (let order = 0; order < 11172; order += 97) {
      const plain = compose({ syllable: syllable(order), weight: 1 })
      const out = compose({ syllable: syllable(order), weight: 1 }, ON)
      const step = stepOf(out)
      expect(step.status, String.fromCodePoint(0xac00 + order)).toBe('applied')
      expect(step.note).not.toContain('not measured')
      expect(step.note).not.toContain('round limit')
      for (const row of rowsOf(out)) { expect(Math.abs(row.target - row.v)).toBeLessThan(CELL); rows += 1 }
      for (const part of Object.keys(plain.boxes!) as Part[]) {
        expect(out.boxes![part]!.width).toBe(plain.boxes![part]!.width)
        expect(out.boxes![part]!.height).toBe(plain.boxes![part]!.height)
        if (part !== 'CH' && part !== 'JO') expect(out.boxes![part]).toEqual(plain.boxes![part])
      }
    }
    expect(rows).toBeGreaterThan(230)
  })
})
