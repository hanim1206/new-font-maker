/**
 * 글자 잉크만 투명 PNG로 — 글자 스티커(하니무스 2026-12-02 「검정색 글씨 부분만 피엔지로 … 인스타 스티커」).
 * 글자 SVG(viewBox 0 0 100 100)의 path를 캔버스에 직접 칠한다. 바탕 · 카드 틀은 넣지 않는다.
 * SVG를 그림(img)으로 바꿔 그리면 아이폰 사파리에서 첫닿자만 나와서(하니무스 캡처) 직접 칠한다.
 */

/** 한 칸 = 100단위(글자 판과 같은 칸, 칸 사이 틈 없음). 빈칸은 반 칸, 줄 사이는 한 칸 + 10. */
export const INK_CELL = 100
export const INK_SPACE = 50
export const INK_LINE = 110
/** 가장자리 여백(단위). 테두리 두께는 따로 더한다. */
const PAD = 6
/** 한 칸을 몇 픽셀로 그릴지. 너무 큰 그림은 한 변 4096px 안으로(아이폰 캔버스 한도 안쪽) 줄인다. */
const PX_PER_CELL = 600
const MAX_SIDE = 4096

/** 스티커 색 고르기 칸(사용자가 고르는 글자 색이라 화면 토큰이 아니다). */
export const STICKER_COLORS = [
  { name: '검정', value: '#1a1a1a' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '흰색', value: '#ffffff' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '빨강', value: '#ff3b30' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '주황', value: '#ff9500' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '노랑', value: '#ffcc00' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '초록', value: '#34c759' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '파랑', value: '#007aff' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
  { name: '분홍', value: '#ff2d92' }, // style-guard: allow 스티커 글자 색(사용자 그림 값)
] as const

export interface StickerLook {
  /** 글자 안 색. */
  fill: string
  /** 테두리 색. 없으면 테두리 없음. */
  outline: string | null
  /** 테두리 두께(글자 칸 100 기준 단위, 글자 바깥으로 나가는 폭). */
  outlineWidth: number
}

export interface InkBox { x: number; y: number; w: number; h: number }
export interface InkSpot { x: number; y: number }

/** 글자마다 놓일 자리(단위). 줄바꿈(\n)은 자리가 없고(`null`) 다음 줄로. 왼쪽 맞춤. */
export function inkLayout(chars: readonly string[]): (InkSpot | null)[] {
  let x = 0, y = 0
  return chars.map((char) => {
    if (char === '\n') { x = 0; y += INK_LINE; return null }
    const spot = { x, y }
    x += char.trim() ? INK_CELL : INK_SPACE
    return spot
  })
}

/** 글자마다의 잉크 상자(칸 안 단위)를 자리만큼 옮겨 합치고 여백을 둔다. 잉크가 없으면 `null`. */
export function unionInk(boxes: readonly (InkBox | null)[], spots: readonly (InkSpot | null)[], pad = PAD): InkBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  boxes.forEach((box, i) => {
    const spot = spots[i]
    if (!box || !spot || box.w <= 0 || box.h <= 0) return
    x0 = Math.min(x0, spot.x + box.x); y0 = Math.min(y0, spot.y + box.y)
    x1 = Math.max(x1, spot.x + box.x + box.w); y1 = Math.max(y1, spot.y + box.y + box.h)
  })
  return x0 === Infinity ? null : { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 }
}

/** 칠할 path 하나. 채움 또는 선(중심선 획은 `fill: none` + 선 굵기로 그려진다) — 둘 다일 수도 있다. */
interface InkShape {
  path: Path2D
  /** path 좌표 → 글자 칸(SVG 사용자 단위 0–100). */
  m: DOMMatrix
  spot: InkSpot
  rule: CanvasFillRule
  alpha: number
  fill: boolean
  /** 선 굵기(path 단위). 0이면 선 없음. */
  line: number
  cap: CanvasLineCap
  join: CanvasLineJoin
  miter: number
  /** 글자 칸 단위 잉크 상자(선 굵기 포함). */
  box: InkBox | null
}

/** path에서 그림 뿌리(svg)까지 SVG transform 속성만 곱한다. 화면 배치(getScreenCTM)는 안 쓴다 — 사파리에서 어긋났다(하니무스 2026-12-02 「또 사라지네」). */
function matrixToSvg(path: SVGGraphicsElement, svg: SVGSVGElement): DOMMatrix {
  let m = new DOMMatrix()
  for (let node: Element | null = path; node && node !== svg; node = node.parentElement) {
    const own = (node as SVGGraphicsElement).transform?.baseVal.consolidate()
    if (own) m = new DOMMatrix([own.matrix.a, own.matrix.b, own.matrix.c, own.matrix.d, own.matrix.e, own.matrix.f]).multiply(m)
  }
  return m
}

function boxThrough(m: DOMMatrix, x: number, y: number, w: number, h: number): InkBox {
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) => m.transformPoint(new DOMPoint(px, py)))
  const xs = corners.map((point) => point.x), ys = corners.map((point) => point.y)
  const x0 = Math.min(...xs), y0 = Math.min(...ys)
  return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 }
}

const CAPS: readonly CanvasLineCap[] = ['butt', 'round', 'square']
const JOINS: readonly CanvasLineJoin[] = ['miter', 'round', 'bevel']

/** 그려진 글자 SVG에서 칠할 path를 모은다. */
function shapesOf(svg: SVGSVGElement, spot: InkSpot): InkShape[] {
  const out: InkShape[] = []
  for (const path of svg.querySelectorAll('path')) {
    const d = path.getAttribute('d')
    if (!d) continue
    const style = getComputedStyle(path)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const fill = style.fill !== 'none'
    const line = style.stroke !== 'none' ? parseFloat(style.strokeWidth) || 0 : 0
    if (!fill && line <= 0) continue
    let alpha = 1
    for (let node: Element | null = path; node && node !== svg; node = node.parentElement) alpha *= Number(getComputedStyle(node).opacity || 1)
    if (alpha <= 0) continue
    const m = matrixToSvg(path, svg)
    let box: InkBox | null = null
    try {
      const own = path.getBBox(), half = line / 2
      if (own.width > 0 || own.height > 0) box = boxThrough(m, own.x - half, own.y - half, own.width + line, own.height + line)
    } catch { /* 안 그려진 path는 상자 없음 */ }
    out.push({
      path: new Path2D(d), m, spot, alpha, box, fill, line,
      rule: style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero',
      cap: CAPS.includes(style.strokeLinecap as CanvasLineCap) ? style.strokeLinecap as CanvasLineCap : 'butt',
      join: JOINS.includes(style.strokeLinejoin as CanvasLineJoin) ? style.strokeLinejoin as CanvasLineJoin : 'miter',
      miter: parseFloat(style.strokeMiterlimit) || 4,
    })
  }
  return out
}

/** 그려진 글자 SVG들(글자 순서, 글자마다 층 SVG 전부 — 굵은 글자는 닿자 · 홀자 · 받침이 층마다 따로다, 빈칸 · 줄바꿈은 빈 목록) → 투명 배경 PNG. */
export async function inkPngOf(glyphs: readonly (readonly SVGSVGElement[])[], chars: readonly string[], look: StickerLook): Promise<Blob | null> {
  const spots = inkLayout(chars)
  const perChar = glyphs.map((layers, i) => { const spot = spots[i]; return spot ? layers.flatMap((svg) => shapesOf(svg, spot)) : [] })
  const boxes = perChar.map((shapes) => {
    const own = shapes.map((shape) => shape.box).filter((box): box is InkBox => box !== null)
    return unionInk(own, own.map(() => ({ x: 0, y: 0 })), 0)
  })
  const edge = look.outline ? look.outlineWidth : 0
  const all = unionInk(boxes, spots, PAD + edge)
  if (!all) return null
  const scale = Math.min(PX_PER_CELL / INK_CELL, MAX_SIDE / all.w, MAX_SIDE / all.h)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(all.w * scale); canvas.height = Math.ceil(all.h * scale)
  const ctx = canvas.getContext('2d')!
  const shapes = perChar.flat()
  const place = (shape: InkShape) => {
    ctx.setTransform(scale, 0, 0, scale, (shape.spot.x - all.x) * scale, (shape.spot.y - all.y) * scale)
    ctx.transform(shape.m.a, shape.m.b, shape.m.c, shape.m.d, shape.m.e, shape.m.f)
    ctx.globalAlpha = shape.alpha
  }
  // 칸 단위 두께 → path 단위
  const unit = (shape: InkShape) => 1 / Math.sqrt(Math.abs(shape.m.a * shape.m.d - shape.m.b * shape.m.c))
  const paint = (shape: InkShape, color: string, grow: number) => {
    place(shape)
    ctx.fillStyle = color; ctx.strokeStyle = color
    if (shape.fill) ctx.fill(shape.path, shape.rule)
    if (shape.line > 0 || grow > 0) {
      // 테두리는 둥글게 두른다. 선 획은 제 끝 모양 그대로.
      ctx.lineCap = grow > 0 ? 'round' : shape.cap
      ctx.lineJoin = grow > 0 ? 'round' : shape.join
      ctx.miterLimit = shape.miter
      ctx.lineWidth = shape.line + grow * 2 * unit(shape)
      if (ctx.lineWidth > 0) ctx.stroke(shape.path)
    }
  }
  // 테두리를 먼저 모두 깔고 글자 안을 그 위에 — 옆 글자 테두리가 글자를 덮지 않게.
  if (look.outline && edge > 0) for (const shape of shapes) paint(shape, look.outline, edge)
  for (const shape of shapes) paint(shape, look.fill, 0)
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  // 아이폰은 캔버스 메모리 합계에 한도가 있어 다 쓴 캔버스는 바로 비운다.
  canvas.width = 0; canvas.height = 0
  return png
}

/** PNG → data URL. 화면에 그림으로 띄워 길게 눌러 저장하게(blob 주소보다 폰 저장이 잘 됨). */
export function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
