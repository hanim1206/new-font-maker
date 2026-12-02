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
/** 한 칸을 몇 픽셀로 그릴지. 너무 큰 그림은 한 변 8000px 안으로 줄인다. */
const PX_PER_CELL = 600
const MAX_SIDE = 8000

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

interface InkShape { path: Path2D; m: DOMMatrix; spot: InkSpot; rule: CanvasFillRule; alpha: number }

/** 그려진 글자 SVG에서 칠할 path를 모은다(path 좌표 → 글자 칸 0–100 변환 포함). */
function shapesOf(svg: SVGSVGElement, spot: InkSpot): InkShape[] {
  const root = svg.getScreenCTM()
  if (!root) return []
  const toSvg = root.inverse(), out: InkShape[] = []
  for (const path of svg.querySelectorAll('path')) {
    const own = path.getScreenCTM(), d = path.getAttribute('d')
    if (!own || !d) continue
    const style = getComputedStyle(path)
    if (style.display === 'none' || style.visibility === 'hidden' || style.fill === 'none') continue
    let alpha = 1
    for (let node: Element | null = path; node && node !== svg; node = node.parentElement) alpha *= Number(getComputedStyle(node).opacity || 1)
    if (alpha <= 0) continue
    const m = toSvg.multiply(own)
    out.push({ path: new Path2D(d), m, spot, rule: style.fillRule === 'evenodd' ? 'evenodd' : 'nonzero', alpha })
  }
  return out
}

/** 글자 하나의 잉크 상자. 굵은 글자는 닿자 · 홀자 · 받침을 층마다 따로 SVG로 그리므로 층을 모두 합친다. */
function boxOfLayers(layers: readonly SVGSVGElement[]): InkBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const svg of layers) {
    const ink = svg.querySelector('g') as SVGGraphicsElement | null
    if (!ink) continue
    const box = ink.getBBox()
    if (box.width <= 0 || box.height <= 0) continue
    x0 = Math.min(x0, box.x); y0 = Math.min(y0, box.y)
    x1 = Math.max(x1, box.x + box.width); y1 = Math.max(y1, box.y + box.height)
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** 그려진 글자 SVG들(글자 순서, 글자마다 층 SVG 전부, 빈칸 · 줄바꿈은 빈 목록) → 투명 배경 PNG. */
export async function inkPngOf(glyphs: readonly (readonly SVGSVGElement[])[], chars: readonly string[], look: StickerLook): Promise<Blob | null> {
  const spots = inkLayout(chars)
  const boxes = glyphs.map(boxOfLayers)
  const edge = look.outline ? look.outlineWidth : 0
  const all = unionInk(boxes, spots, PAD + edge)
  if (!all) return null
  const scale = Math.min(PX_PER_CELL / INK_CELL, MAX_SIDE / all.w, MAX_SIDE / all.h)
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(all.w * scale); canvas.height = Math.ceil(all.h * scale)
  const ctx = canvas.getContext('2d')!
  const shapes = glyphs.flatMap((layers, i) => { const spot = spots[i]; return spot ? layers.flatMap((svg) => shapesOf(svg, spot)) : [] })
  const place = (shape: InkShape) => {
    ctx.setTransform(scale, 0, 0, scale, (shape.spot.x - all.x) * scale, (shape.spot.y - all.y) * scale)
    ctx.transform(shape.m.a, shape.m.b, shape.m.c, shape.m.d, shape.m.e, shape.m.f)
    ctx.globalAlpha = shape.alpha
  }
  // 테두리를 먼저 모두 깔고 글자 안을 그 위에 — 옆 글자 테두리가 글자를 덮지 않게.
  if (look.outline && edge > 0) {
    ctx.strokeStyle = look.outline
    ctx.fillStyle = look.outline
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'
    for (const shape of shapes) {
      place(shape)
      // 칸 단위 두께 → path 단위(선은 가운데 걸치므로 두 배)
      ctx.lineWidth = (edge * 2) / Math.sqrt(Math.abs(shape.m.a * shape.m.d - shape.m.b * shape.m.c))
      ctx.stroke(shape.path)
      ctx.fill(shape.path, shape.rule)
    }
  }
  ctx.fillStyle = look.fill
  for (const shape of shapes) { place(shape); ctx.fill(shape.path, shape.rule) }
  return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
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
