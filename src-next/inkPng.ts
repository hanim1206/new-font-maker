/**
 * 글자 잉크만 투명 PNG로(하니무스 2026-12-02 「검정색 글씨 부분만 피엔지로 … 인스타 스티커」).
 * 글자 SVG(viewBox 0 0 100 100)를 한 줄로 이어 붙여, 잉크가 닿은 곳만 남기고 잘라 그린다. 바탕 · 카드 틀은 넣지 않는다.
 */

/** 한 칸 = 100단위(글자 판과 같은 칸, 칸 사이 틈 없음). 빈칸은 반 칸. */
export const INK_CELL = 100
export const INK_SPACE = 50
/** 가장자리 여백(단위). 스티커 테두리가 잘리지 않게. */
const PAD = 6
/** 한 칸을 몇 픽셀로 그릴지. 너무 긴 글은 가로 8000px 안으로 줄인다. */
const PX_PER_CELL = 600
const MAX_WIDTH = 8000

export interface InkBox { x: number; y: number; w: number; h: number }

/** 글자마다 놓일 가로 자리(단위). */
export function inkAdvances(chars: readonly string[]): number[] {
  let x = 0
  return chars.map((char) => { const at = x; x += char.trim() ? INK_CELL : INK_SPACE; return at })
}

/** 글자마다의 잉크 상자(칸 안 단위)를 가로 자리만큼 옮겨 합친다. 잉크가 없으면 `null`. */
export function unionInk(boxes: readonly (InkBox | null)[], at: readonly number[]): InkBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  boxes.forEach((box, i) => {
    if (!box || box.w <= 0 || box.h <= 0) return
    x0 = Math.min(x0, at[i] + box.x); y0 = Math.min(y0, box.y)
    x1 = Math.max(x1, at[i] + box.x + box.w); y1 = Math.max(y1, box.y + box.h)
  })
  return x0 === Infinity ? null : { x: x0 - PAD, y: y0 - PAD, w: x1 - x0 + PAD * 2, h: y1 - y0 + PAD * 2 }
}

/** 그려진 글자 SVG들(글자 순서, 빈칸은 `null`) → 투명 배경 PNG. */
export async function inkPngOf(svgs: readonly (SVGSVGElement | null)[], chars: readonly string[]): Promise<Blob | null> {
  const at = inkAdvances(chars)
  const boxes = svgs.map((svg) => {
    const ink = svg?.querySelector('g') as SVGGraphicsElement | null
    if (!ink) return null
    const box = ink.getBBox()
    return { x: box.x, y: box.y, w: box.width, h: box.height }
  })
  const all = unionInk(boxes, at)
  if (!all) return null
  const parts = svgs.map((svg, i) => svg ? `<g transform="translate(${at[i]} 0)">${svg.innerHTML}</g>` : '').join('')
  const scale = Math.min(PX_PER_CELL / INK_CELL, MAX_WIDTH / all.w)
  const width = Math.ceil(all.w * scale), height = Math.ceil(all.h * scale)
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${all.x} ${all.y} ${all.w} ${all.h}">${parts}</svg>`
  const url = URL.createObjectURL(new Blob([doc], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width; canvas.height = height
    canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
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
