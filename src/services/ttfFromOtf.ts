// @ts-expect-error opentype.js에 타입 정의 파일 없음
import * as opentype from 'opentype.js'
import { readSfnt, writeSfnt } from './openTypePackaging'

/**
 * OTF(CFF) → TTF(glyf). opentype.js는 CFF만 쓰므로 TrueType 윤곽 표는 여기서 짠다.
 * 윤곽은 만든 OTF를 다시 읽어 그대로 옮긴다(같은 점 · 같은 정수 좌표). 곧은 선(L)만 받는다 — 곡선(C · Q)이 있으면 멈춘다.
 * 방향만 뒤집는다(CFF 바깥 반시계 → TrueType 바깥 시계). cmap · name · OS/2 · hhea · hmtx · post는 OTF 것을 그대로 쓴다.
 * 힌트는 넣지 않는다.
 */

interface Pt { x: number; y: number }

function contoursOf(glyph: { name: string; path: { commands: Array<{ type: string; x: number; y: number }> } }): Pt[][] {
  const out: Pt[][] = []
  let cur: Pt[] | null = null
  for (const cmd of glyph.path.commands) {
    if (cmd.type === 'M') { cur = [{ x: Math.round(cmd.x), y: Math.round(cmd.y) }]; out.push(cur) }
    else if (cmd.type === 'L') cur?.push({ x: Math.round(cmd.x), y: Math.round(cmd.y) })
    else if (cmd.type === 'Z') cur = null
    else throw new Error(`TTF 변환은 아직 곧은 선만 받습니다(${glyph.name}: ${cmd.type})`)
  }
  return out.map((c) => {
    const d = c.filter((p, i) => i === 0 || p.x !== c[i - 1].x || p.y !== c[i - 1].y)
    while (d.length > 1 && d[0].x === d[d.length - 1].x && d[0].y === d[d.length - 1].y) d.pop()
    // 첫 점은 그대로 두고 방향만 뒤집는다(OTF와 같은 시작점)
    return d.length ? [d[0], ...d.slice(1).reverse()] : d
  }).filter((c) => c.length >= 3)
}

/** 단순 글리프 하나(곧은 선 = 모두 on-curve). 빈 글리프는 길이 0 */
export function encodeSimpleGlyph(contours: readonly Pt[][]): Uint8Array {
  if (contours.length === 0) return new Uint8Array(0)
  const pts = contours.flat()
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const flags: number[] = [], xb: number[] = [], yb: number[] = []
  let px = 0, py = 0
  for (const p of pts) {
    const dx = p.x - px, dy = p.y - py
    let f = 0x01
    if (dx === 0) f |= 0x10
    else if (Math.abs(dx) < 256) { f |= 0x02 | (dx > 0 ? 0x10 : 0); xb.push(Math.abs(dx)) }
    else xb.push((dx >> 8) & 0xff, dx & 0xff)
    if (dy === 0) f |= 0x20
    else if (Math.abs(dy) < 256) { f |= 0x04 | (dy > 0 ? 0x20 : 0); yb.push(Math.abs(dy)) }
    else yb.push((dy >> 8) & 0xff, dy & 0xff)
    flags.push(f); px = p.x; py = p.y
  }
  // 같은 깃발이 이어지면 되풀이(0x08)로 묶는다
  const fb: number[] = []
  for (let i = 0; i < flags.length;) {
    let n = 1
    while (i + n < flags.length && flags[i + n] === flags[i] && n < 256) n++
    if (n > 1) { fb.push(flags[i] | 0x08, n - 1); i += n } else { fb.push(flags[i]); i++ }
  }
  const head = 10 + 2 * contours.length + 2
  const buf = new Uint8Array(head + fb.length + xb.length + yb.length)
  const v = new DataView(buf.buffer)
  v.setInt16(0, contours.length)
  v.setInt16(2, Math.min(...xs)); v.setInt16(4, Math.min(...ys)); v.setInt16(6, Math.max(...xs)); v.setInt16(8, Math.max(...ys))
  let end = -1
  contours.forEach((c, i) => { end += c.length; v.setUint16(10 + 2 * i, end) })
  v.setUint16(head - 2, 0) // 힌트 없음
  buf.set(fb, head); buf.set(xb, head + fb.length); buf.set(yb, head + fb.length + xb.length)
  return buf
}

/**
 * hmtx 왼쪽 여백(lsb)을 글리프 xMin으로 맞춘다. TrueType은 lsb와 glyf xMin이 어긋나면
 * 그리는 쪽이 글자를 그만큼 옮긴다(fontTools 확인: lsb 0이면 잉크가 왼쪽 끝 0으로 붙음).
 * 빈 글리프는 0. hhea의 minLeftSideBearing · minRightSideBearing · xMaxExtent도 같이 맞춘다.
 */
export function setLeftSideBearings(tables: Array<{ tag: string; data: Uint8Array }>, xMins: readonly number[], xMaxs?: readonly number[]): void {
  const hhea = tables.find((t) => t.tag === 'hhea'), hmtx = tables.find((t) => t.tag === 'hmtx')
  if (!hhea || !hmtx) throw new Error('hhea · hmtx 표가 없습니다.')
  const hh = new DataView(hhea.data.buffer, hhea.data.byteOffset, hhea.data.byteLength)
  const hm = new DataView(hmtx.data.buffer, hmtx.data.byteOffset, hmtx.data.byteLength)
  const numH = hh.getUint16(34)
  let minL = Infinity, minR = Infinity, maxExt = -Infinity
  xMins.forEach((x, i) => {
    const lsbAt = i < numH ? 4 * i + 2 : 4 * numH + 2 * (i - numH)
    if (lsbAt + 2 > hmtx.data.byteLength) return
    hm.setInt16(lsbAt, Math.round(x))
    if (xMaxs) {
      const adv = hm.getUint16(4 * Math.min(i, numH - 1))
      if (xMaxs[i] > x) { minL = Math.min(minL, x); minR = Math.min(minR, adv - xMaxs[i]); maxExt = Math.max(maxExt, xMaxs[i]) }
    }
  })
  if (xMaxs && Number.isFinite(minL)) { hh.setInt16(12, Math.round(minL)); hh.setInt16(14, Math.round(minR)); hh.setInt16(16, Math.round(maxExt)) }
}

export function otfToTtf(otf: ArrayBuffer): ArrayBuffer {
  const font = opentype.parse(otf)
  const n = font.glyphs.length
  const parts: Uint8Array[] = []
  let maxPoints = 0, maxContours = 0
  const xMins: number[] = [], xMaxs: number[] = []
  for (let i = 0; i < n; i++) {
    const cs = contoursOf(font.glyphs.get(i))
    xMins.push(cs.length ? Math.min(...cs.flat().map((p) => p.x)) : 0)
    xMaxs.push(cs.length ? Math.max(...cs.flat().map((p) => p.x)) : 0)
    maxPoints = Math.max(maxPoints, cs.reduce((a, c) => a + c.length, 0)); maxContours = Math.max(maxContours, cs.length)
    parts.push(encodeSimpleGlyph(cs))
  }
  const pad = (len: number) => (len + 3) & ~3
  const glyf = new Uint8Array(parts.reduce((a, p) => a + pad(p.length), 0))
  const loca = new Uint8Array(4 * (n + 1))
  const lv = new DataView(loca.buffer)
  let at = 0
  parts.forEach((p, i) => { lv.setUint32(4 * i, at); glyf.set(p, at); at += pad(p.length) })
  lv.setUint32(4 * n, at)

  const maxp = new Uint8Array(32)
  const mv = new DataView(maxp.buffer)
  mv.setUint32(0, 0x00010000); mv.setUint16(4, n); mv.setUint16(6, maxPoints); mv.setUint16(8, maxContours)
  mv.setUint16(14, 2) // maxZones

  const file = readSfnt(otf)
  const tables = file.tables.filter((t) => t.tag !== 'CFF ' && t.tag !== 'maxp' && t.tag !== 'glyf' && t.tag !== 'loca')
  const head = tables.find((t) => t.tag === 'head')
  if (!head) throw new Error('head 표가 없습니다.')
  const hv = new DataView(head.data.buffer, head.data.byteOffset, head.data.byteLength)
  hv.setInt16(50, 1) // indexToLocFormat = long
  setLeftSideBearings(tables, xMins, xMaxs)
  return writeSfnt({ sfntVersion: 0x00010000, tables: [...tables, { tag: 'glyf', data: glyf }, { tag: 'loca', data: loca }, { tag: 'maxp', data: maxp }] })
}

/** OTF도 hmtx lsb를 글리프 xMin으로(CFF 그리기엔 안 쓰이지만 검사기 · 일부 프로그램이 읽음) */
export function fixOtfSideBearings(otf: ArrayBuffer): ArrayBuffer {
  const font = opentype.parse(otf)
  const xMins: number[] = [], xMaxs: number[] = []
  for (let i = 0; i < font.glyphs.length; i++) {
    const cs = contoursOf(font.glyphs.get(i))
    xMins.push(cs.length ? Math.min(...cs.flat().map((p) => p.x)) : 0)
    xMaxs.push(cs.length ? Math.max(...cs.flat().map((p) => p.x)) : 0)
  }
  const file = readSfnt(otf)
  setLeftSideBearings(file.tables, xMins, xMaxs)
  return writeSfnt(file)
}
