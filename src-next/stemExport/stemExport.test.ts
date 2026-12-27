import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
// @ts-expect-error opentype.js에 타입 정의 파일 없음
import * as opentype from 'opentype.js'
import { inkToFontContours, reverseContours } from './contours'
import { encodeSimpleGlyph } from '../../src/services/ttfFromOtf'
import { exportStemFont } from './exportFont'
import { advanceOf, DEFAULT_STEM_FONT_SETTINGS, inkShiftOf, settingsFromSnapshot, stemGlyphInk } from './glyphs'
import { PLAIN_STYLE } from '../stemLab/style'
import { loadAvg, mergeRest } from '../stemLab/data'
import type { MultiPolygon } from '../../src/services/polygonBoolean'

type P = { x: number; y: number }
const area = (c: readonly P[]) => c.reduce((a, p, i) => { const q = c[(i + 1) % c.length]; return a + p.x * q.y - q.x * p.y }, 0) / 2

describe('줄기 잉크 → 폰트 윤곽', () => {
  const square: MultiPolygon = [[
    [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.1, 0.4]],
    [[0.2, 0.2], [0.3, 0.2], [0.3, 0.3], [0.2, 0.3]],
  ]]

  it('칸 위 = 880u, 칸 아래로 갈수록 y가 준다', () => {
    const [outer] = inkToFontContours(square, { shift: 0, epsilon: 0 })
    expect(Math.min(...outer.map((p) => p.x))).toBe(100)
    expect(Math.max(...outer.map((p) => p.x))).toBe(400)
    expect(Math.max(...outer.map((p) => p.y))).toBe(780)
    expect(Math.min(...outer.map((p) => p.y))).toBe(480)
  })

  it('shift만큼 왼쪽으로 옮긴다', () => {
    const [outer] = inkToFontContours(square, { shift: 100, epsilon: 0 })
    expect(Math.min(...outer.map((p) => p.x))).toBe(0)
  })

  it('굵은 홀의 짧은기둥이 흰 띠에 지워지지 않고 ㅎ과 보를 잇는다(「흘」로 읽히지 않게), 넉넉한 호는 흰 띠 그대로', async () => {
    const rest = JSON.parse(gunzipSync(readFileSync(new URL('../stemLab/data/wide/full/avg-900-rest.bin', import.meta.url))).toString('utf8'))
    const avg = mergeRest(await loadAvg(900, 'wide'), rest).stems
    const settings = { ...DEFAULT_STEM_FONT_SETTINGS, weight: 900 as const, preset: 'wide' as const }
    // 짧은기둥 세로 금에서 고리 밑 ~ 보 사이가 비는 칸(1u) 수
    const holes = (ch: string) => {
      const stems = avg.get(ch)!
      const ink = stemGlyphInk(stems, settings)!
      const short = stems.find((s) => s.name === '짧은기둥' && s.tag.startsWith('JU'))!
      const ring = stems.find((s) => s.closed && s.tag.startsWith('CH'))!
      const x = short.points[0][0], from = Math.max(...ring.points.map((p) => p[1])), to = short.points[short.points.length - 1][1]
      const inside = (y: number) => ink.flat().reduce((n, r) => r.reduce((m, a, i) => {
        const b = r[(i + 1) % r.length]
        return (a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]) ? m + 1 : m
      }, n), 0) % 2 === 1
      let n = 0
      for (let y = from; y < to; y += 0.001) if (!inside(y)) n++
      return n
    }
    expect(holes('홀')).toBe(0)
    expect(holes('호')).toBeGreaterThan(5)
  })

  it('노토 칸: 너비 1이면 글자 폭 920 · 옮김 0, 너비가 바뀌어도 잉크 가운데가 글자 폭 가운데', () => {
    const s1 = { ...DEFAULT_STEM_FONT_SETTINGS }
    expect(advanceOf(s1)).toBe(920)
    expect(inkShiftOf(s1)).toBe(0)
    const s2 = { ...DEFAULT_STEM_FONT_SETTINGS, st: { ...PLAIN_STYLE, width: 1.25 }, track: 40 }
    // 잉크 가운데 460u가 너비 1.25로 늘면 450u → 폰트에서 글자 폭 가운데(1190/2)
    expect(450 - inkShiftOf(s2)).toBeCloseTo(advanceOf(s2) / 2)
  })

  it('CFF 방향: 바깥 반시계(넓이 +) · 구멍 시계(넓이 −), TrueType은 뒤집힘', () => {
    const [outer, hole] = inkToFontContours(square, { shift: 0, epsilon: 0 })
    expect(area(outer)).toBeGreaterThan(0)
    expect(area(hole)).toBeLessThan(0)
    const [tOuter, tHole] = reverseContours([outer, hole])
    expect(area(tOuter)).toBeLessThan(0)
    expect(area(tHole)).toBeGreaterThan(0)
  })

  it('반올림 뒤 넓이 1u² 아래 부스러기는 버린다', () => {
    const crumb: MultiPolygon = [[[[0.5, 0.5], [0.5004, 0.5], [0.5004, 0.5004]]]]
    expect(inkToFontContours(crumb, { shift: 0, epsilon: 0 })).toHaveLength(0)
  })
})

describe('TrueType 단순 글리프', () => {
  it('점 · 끝점 번호 · 상자를 적는다', () => {
    const bytes = encodeSimpleGlyph([[{ x: 0, y: 0 }, { x: 0, y: 700 }, { x: 300, y: 700 }, { x: 300, y: 0 }]])
    const v = new DataView(bytes.buffer)
    expect(v.getInt16(0)).toBe(1)
    expect([v.getInt16(2), v.getInt16(4), v.getInt16(6), v.getInt16(8)]).toEqual([0, 0, 300, 700])
    expect(v.getUint16(10)).toBe(3)
  })
})

describe('「값 복사」 JSON 읽기', () => {
  it('모양 값은 읽고, 아직 안 읽는 칸은 이름을 돌려준다', () => {
    const { settings, ignored } = settingsFromSnapshot(JSON.stringify({ stemLab: 1, weight: 900, st: { width: 1.1 }, gapPct: 30, track: 20, edits: { 가: { 1: {} } } }))
    expect(settings.weight).toBe(900)
    expect(settings.st.width).toBe(1.1)
    expect(settings.track).toBe(20)
    expect(ignored).toEqual(['edits'])
  })
})

/** 점 p에서 선분 모음까지 가장 가까운 거리 */
function distToRings(p: P, rings: readonly P[][]): number {
  let best = Infinity
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length]
    const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy))
  }
  return best
}
const ringsOfGlyph = (g: { path: { commands: Array<{ type: string; x: number; y: number }> } }): P[][] => {
  const out: P[][] = []
  for (const c of g.path.commands) {
    if (c.type === 'M') out.push([{ x: c.x, y: c.y }])
    else if (c.type === 'L') out[out.length - 1].push({ x: c.x, y: c.y })
  }
  return out
}

/** hmtx에서 글리프 i의 lsb를 바로 읽는다(opentype.js는 lsb를 다시 셈해서 못 믿음) */
function lsbOf(bytes: ArrayBuffer, i: number): number {
  const v = new DataView(bytes)
  const n = v.getUint16(4)
  const at = (tag: string) => {
    for (let k = 0; k < n; k++) {
      const o = 12 + 16 * k
      if (String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)) === tag) return v.getUint32(o + 8)
    }
    throw new Error(tag)
  }
  const numH = v.getUint16(at('hhea') + 34), hm = at('hmtx')
  return v.getInt16(i < numH ? hm + 4 * i + 2 : hm + 4 * numH + 2 * (i - numH))
}

describe('화면 = 파일(400, 글자 열둘)', () => {
  const CHARS = [...'한글가나다빠뷁쀍홟값읽앉']
  it('OTF · TTF를 다시 읽은 윤곽이 화면 잉크와 1.5u 안', async () => {
    const avg = await loadAvg(400)
    const only = CHARS.filter((c) => avg.has(c))
    expect(only.length).toBeGreaterThan(5)
    const r = await exportStemFont(avg, DEFAULT_STEM_FONT_SETTINGS, { familyName: '줄기시험', asciiFamilyName: 'StemTest', ttf: true, only })
    expect(r.failed).toEqual([])
    expect(r.otf.validation?.ok).toBe(true)
    const otf = opentype.parse(r.otf.bytes!)
    const ttf = opentype.parse(r.ttf!)
    expect(ttf.glyphs.length).toBe(otf.glyphs.length)
    let worst = 0
    for (const ch of only) {
      const screen = inkToFontContours(stemGlyphInk(avg.get(ch), DEFAULT_STEM_FONT_SETTINGS)!, { shift: inkShiftOf(DEFAULT_STEM_FONT_SETTINGS), epsilon: 0 })
      for (const font of [otf, ttf]) {
        const file = ringsOfGlyph(font.charToGlyph(ch))
        for (const ring of file) for (const p of ring) worst = Math.max(worst, distToRings(p, screen))
        for (const ring of screen) for (const p of ring) worst = Math.max(worst, distToRings(p, file))
      }
    }
    expect(worst).toBeLessThanOrEqual(1.5)
    // 왼쪽 여백(hmtx lsb) = 글리프 xMin. TrueType은 어긋나면 그리는 쪽이 글자를 옮긴다
    for (const font of [otf, ttf]) {
      for (const ch of only) {
        const g = font.charToGlyph(ch)
        const xs = ringsOfGlyph(g).flat().map((p) => p.x)
        expect(lsbOf(font === otf ? r.otf.bytes! : r.ttf!, g.index)).toBe(Math.min(...xs))
      }
    }
  }, 120000)
})

describe('아이폰 설정 프로파일', () => {
  it('폰트 꾸러미 하나, 바이트가 그대로 돌아온다', async () => {
    const { fontProfile } = await import('./mobileconfig')
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 60, 62, 38]).buffer
    const xml = fontProfile({ displayName: '줄기체 <A&B> 400', fileName: 'Julgi-AB-400.otf', bytes, key: 'AB-400' })
    expect(xml).toContain('<string>com.apple.font</string>')
    expect(xml).toContain('줄기체 &lt;A&amp;B&gt; 400')
    const b64 = xml.match(/<data>([\s\S]*?)<\/data>/)![1].replace(/\s/g, '')
    expect([...atob(b64)].map((c) => c.charCodeAt(0))).toEqual([0, 1, 2, 250, 255, 60, 62, 38])
    expect(xml.match(/com\.hangulkangul\.julgi\.AB400/g)?.length).toBe(2)
  })
})
