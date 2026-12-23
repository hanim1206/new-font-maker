import { describe, expect, it } from 'vitest'
import { drawStems } from '../stemEngine/draw'
// @ts-expect-error opentype.js에 타입 정의 파일 없음
import * as opentype from 'opentype.js'
import { exportStemFont } from '../stemExport/exportFont'
import { DEFAULT_STEM_FONT_SETTINGS } from '../stemExport/glyphs'
import { ARKO } from './arko'
import { compose } from './rules'
import { toStems } from './toStems'

const H = ARKO.values.height
const at = (i: number) => String.fromCharCode(0xac00 + i)
const all = Array.from({ length: 11172 }, (_, i) => compose(at(i), ARKO))

describe('글자 세우기 규칙', () => {
  it('11,172자 모두 줄기가 나오고 점 · 굵기가 멀쩡하다', () => {
    const bad = all.filter((g) => !g.strokes.length || g.strokes.some(({ stroke: s }) => s.points.length < 2 || s.points.flat().some((v) => !Number.isFinite(v)) || s.widths.some((w) => !(w > 0))))
    expect(bad.map((g) => g.char)).toEqual([])
  })
  it('너비는 다섯 종류뿐이다(정한 것 88 · 89)', () => {
    expect([...new Set(all.map((g) => g.width))].sort()).toEqual([285, 315, 355, 390, 421])
  })
  it('세로획은 80, 가장 넓은 글자에서 모자랄 때만 68', () => {
    for (const g of all) if (g.v !== 80) expect([g.v, g.width]).toEqual([68, 421])
    expect(compose('땡', ARKO).v).toBe(68)
  })
  it('가로획은 줄이 많을수록 얇아지고 세로획보다 굵지 않다(정한 것 72 · 74 · 75)', () => {
    const t = ['스', '르', '름', '를'].map((c) => compose(c, ARKO).t)
    expect(t[0]).toBe(80)
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeLessThanOrEqual(t[i - 1])
    expect(t[3]).toBeLessThan(45)
    expect(all.every((g) => g.t <= g.v + 1e-9 && g.t > 20)).toBe(true)
  })
  it('엔진 잉크가 글자 높이 · 너비 칸 안에 꼭 찬다(파이썬 식 답과 같은 값)', () => {
    for (const c of '아르코썸페스타좋은숲땡훨닭없를톨') {
      const g = compose(c, ARKO), pts = drawStems(toStems(g, H, { height: 1, top: 0 })).ink.flat(2).map(([x, y]) => [x * H, y * H])
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      expect(Math.abs(Math.min(...ys)), c).toBeLessThan(1.5)
      expect(Math.abs(Math.max(...ys) - H), c).toBeLessThan(1.5)
      expect(Math.abs(Math.min(...xs)), c).toBeLessThan(1.5)
      expect(Math.abs(Math.max(...xs) - g.width), c).toBeLessThan(2.5)
    }
  })
  it('섞임홀자는 가로 · 세로 자리를 나눠 적는다', () => {
    const tags = new Set(compose('훨', ARKO).strokes.map((s) => s.tag))
    expect([...tags].sort()).toEqual(['CH0', 'JO0', 'JU_H0', 'JU_V0'])
  })
})

describe('글자마다 폭이 다른 폰트 뽑기', () => {
  it('글자 폭 = 너비 + 양옆 여백, 왼쪽 여백도 그대로 들어간다', async () => {
    const only = ['스', '타', '땡'], u = 840 / H, side = 12, width = (c: string) => compose(c, ARKO).width
    const stems = new Map(only.map((c) => [c, toStems(compose(c, ARKO), H)]))
    const r = await exportStemFont(stems, DEFAULT_STEM_FONT_SETTINGS, { familyName: '세우기시험', asciiFamilyName: 'SeugiTest', only, epsilon: 0.5, inkFor: (_, s) => drawStems(s).ink, metricsFor: (c) => ({ advance: (width(c) + 2 * side) * u, shift: -side * u }) })
    const font = opentype.parse(r.otf.bytes!)
    for (const c of only) {
      const g = font.charToGlyph(c), box = g.getBoundingBox()
      expect(g.advanceWidth).toBe(Math.round((width(c) + 2 * side) * u))
      expect(Math.abs(box.x1 - side * u)).toBeLessThan(3)
      expect(Math.abs(g.advanceWidth - box.x2 - side * u)).toBeLessThan(5)
    }
  })
})
