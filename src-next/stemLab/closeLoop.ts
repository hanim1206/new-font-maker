import { penClosesOnItself, type PenPoint } from '../../src/services/penStrokeFit'

/**
 * 동그라미를 다 돌리지 않고 떼도 동그라미로 받는다(하니무스 12-15): 끝 → 시작 사이 빈 호를
 * 그은 범위의 타원(가운데 · 반지름은 그은 점에서)으로 같은 방향으로 이어 메운다.
 */
export function closeLoop(raw: readonly PenPoint[]): PenPoint[] {
  if (raw.length < 3 || penClosesOnItself(raw)) return [...raw]
  const xs = raw.map((p) => p.x), ys = raw.map((p) => p.y)
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2
  const rx = (Math.max(...xs) - Math.min(...xs)) / 2 || 1e-3, ry = (Math.max(...ys) - Math.min(...ys)) / 2 || 1e-3
  let area = 0
  for (let i = 0; i < raw.length; i++) { const a = raw[i], b = raw[(i + 1) % raw.length]; area += a.x * b.y - b.x * a.y }
  const dir = area >= 0 ? 1 : -1
  const angle = (p: PenPoint) => Math.atan2((p.y - cy) / ry, (p.x - cx) / rx)
  const radius = (p: PenPoint) => Math.hypot((p.x - cx) / rx, (p.y - cy) / ry)
  const end = raw[raw.length - 1], start = raw[0]
  const a0 = angle(end)
  let sweep = (angle(start) - a0) * dir
  while (sweep <= 0) sweep += 2 * Math.PI
  const r0 = radius(end), r1 = radius(start)
  const n = Math.max(4, Math.ceil(sweep / 0.1))
  const fill: PenPoint[] = []
  for (let k = 1; k <= n; k++) {
    const f = k / n, a = a0 + dir * sweep * f, r = r0 + (r1 - r0) * f
    fill.push({ x: cx + rx * r * Math.cos(a), y: cy + ry * r * Math.sin(a) })
  }
  return [...raw, ...fill]
}
