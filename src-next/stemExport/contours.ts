import type { MultiPolygon } from '../../src/services/polygonBoolean'
import type { Contour } from '../../src/services/strokeToOutline'
import { simplifyMergedContours } from '../../src/services/contourSimplify'
import { BASELINE_Y, UPM } from '../../src/services/fontMetrics'

/**
 * 줄기 잉크(em 0–1, y 아래로, 겹침은 이미 합쳐짐) → 폰트 윤곽(1000u, y 위로, 정수).
 * - 가로: x = 1000·ink − shift(글자 폭 가운데에 잉크 가운데가 오게, `inkShiftOf`)
 * - 세로: 옛 추출과 같은 기준, 칸 위 0 = 880u(밑선 위), 칸 아래 1 = −120u
 * - 방향: CFF 꼴(바깥 반시계 · 구멍 시계, y 위로). TrueType은 `reverseContours`로 뒤집는다
 * - 점 줄이기: 옛 추출과 같은 Douglas-Peucker(`simplifyMergedContours`), ε는 u
 */
export interface InkToContoursOptions {
  /** 폰트 x = 1000 × 잉크 x − shift */
  shift: number
  /** 점 줄이기 허용 오차(u). 0이면 안 줄임 */
  epsilon: number
  /** 이보다 작은 넓이(u²)의 고리는 버린다(질감 부스러기 · 반올림 찌꺼기) */
  minArea?: number
}

const signedArea = (c: Contour) => {
  let a = 0
  for (let i = 0; i < c.length; i++) {
    const p = c[i], q = c[(i + 1) % c.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

export function inkToFontContours(ink: MultiPolygon, options: InkToContoursOptions): Contour[] {
  const dx = options.shift
  const minArea = options.minArea ?? 1
  const out: Contour[] = []
  for (const polygon of ink) {
    polygon.forEach((ring, k) => {
      const c: Contour = []
      for (const [x, y] of ring) {
        const p = { x: Math.round(x * UPM - dx), y: Math.round(BASELINE_Y - y * UPM), onCurve: true }
        const last = c[c.length - 1]
        if (!last || last.x !== p.x || last.y !== p.y) c.push(p)
      }
      while (c.length > 1 && c[0].x === c[c.length - 1].x && c[0].y === c[c.length - 1].y) c.pop()
      if (c.length < 3) return
      const a = signedArea(c)
      if (Math.abs(a) < minArea) return
      const wantPositive = k === 0
      out.push((a > 0) === wantPositive ? c : c.reverse())
    })
  }
  if (!(options.epsilon > 0)) return out
  // 줄인 뒤 너무 작아진 고리 · 방향이 뒤집힌 고리는 줄이기 전 것으로 둔다
  return simplifyMergedContours(out, options.epsilon).map((c, i) => {
    const before = signedArea(out[i]), after = signedArea(c)
    return c.length >= 3 && Math.sign(after) === Math.sign(before) && Math.abs(after) >= minArea ? c : out[i]
  })
}

/** TrueType 방향(바깥 시계)으로 */
export const reverseContours = (contours: readonly Contour[]): Contour[] => contours.map((c) => [...c].reverse())

export const pointCount = (contours: readonly Contour[]) => contours.reduce((n, c) => n + c.length, 0)
