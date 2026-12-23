import { bar, curling, flowing, MORNING_CHO, MORNING_JONG, MORNING_VALUES as M, post, type HangForm, type HangPen } from './morning'
import { MIX, nearest, split } from './rules'
import { move } from './strokes'
import type { Composed, Stroke } from './types'

/**
 * 모닝스페셜 세우기. rules.ts와 같은 규칙: 줄 수로 높이 나누기 · 넘치면 가로획만 가늘게 · 옆이 모자라면 너비 넓히기 · 너비는 몇 종류 ·
 * 곁줄기 굵기 = 가로획 · 홀자 기둥 자리는 닿자 · 받침 높이가 아니라 홀자와의 틈에서(정한 것 94).
 * 다른 것은 둘 — 받침이 있으면 글자 키가 아래로 자란다(303 → 397, 윗선은 그대로), 남는 높이는 서울력처럼 속공간으로.
 */
const FLAT = 'ㅗㅛㅜㅠㅡ'
const has = (set: string, c: string) => c !== '' && set.includes(c)
/** 다리가 벌어지는 닿자. 받침이 있는 글자에서 납작해지지 않게 높이를 더 받고, 기둥은 다리 사이로 떨어져 선다 */
const LEGS = 'ㅅㅆㅈㅉㅊ'
type Tagged = { tag: string; stroke: Stroke }
const tag = (t: string, s: Stroke[]): Tagged[] => s.map((stroke) => ({ tag: t, stroke }))
/** fixed = 줄지 않는 틈 */
interface Room { rows: number; gaps: number; share: number; fixed?: number }

function rooms(list: Room[], height: number): { t: number; g: number; h: number[] } {
  const sum = (k: 'rows' | 'gaps' | 'share') => list.reduce((a, r) => a + r[k], 0), rows = sum('rows'), gaps = sum('gaps'), share = sum('share'), H = height - list.reduce((a, r) => a + (r.fixed ?? 0), 0)
  const g = Math.max(M.gapMin, Math.min(M.gap, (H - rows * M.bar) / gaps)), t = Math.min(M.bar, (H - gaps * g) / rows), rest = Math.max(0, H - rows * t - gaps * g)
  return { t, g, h: list.map((r) => r.rows * t + r.gaps * g + (r.fixed ?? 0) + (share ? (rest * r.share) / share : 0)) }
}
const roomOf = (f: HangForm, final = false): Room => ({ rows: f.rows, gaps: f.gaps, share: final ? f.shareFinal : f.share })

function stack(c: string, v: string, f: string, w: number, fw: number, V: number, ju: string): { out: Tagged[]; t: number; g: number; bar: number; jongTop: number } {
  const cho = MORNING_CHO[c], jong = f ? MORNING_JONG[f] : null, H = jong ? M.heightFinal : M.height, up = has('ㅗㅛ', v), down = has('ㅜㅠㅝ', v), flow = v === 'ㅗ' && !!cho.flows, into = up && !flow ? cho.inside : undefined
  // ㅗ 기둥은 닿자에 붙는다. 다리 사이 · ㄲ ㄸ 사이에서는 떨어진다
  const apart = has(LEGS + 'ㄲㄸ', c), near = up && !apart ? 0 : jong ? M.nearFinal : M.near, legs = !!jong && (has(LEGS, c) || has(LEGS, f)), list: Room[] = [{ ...roomOf(cho), share: jong && has(LEGS, c) ? cho.share * 2 : cho.share }]
  if (up) list.push({ rows: 0, gaps: 0, fixed: flow ? 0 : into ? 14 : near, share: into ? 0.5 : jong ? (flow ? 2.4 : 1.1) : 2 })
  else list.push(v === 'ㅡ' && !jong ? { rows: 0, gaps: 0, fixed: M.gapFlat, share: 0 } : { rows: 0, gaps: 1, share: 0 })
  list.push({ rows: 1, gaps: 0, share: 0 })
  if (down) list.push({ rows: v === 'ㅝ' ? 1 : 0, gaps: v === 'ㅝ' ? 2 : 0, share: v === 'ㅝ' ? 0.8 : legs ? 2 : jong ? 0.95 : 1.9 })
  if (jong) list.push(down && v !== 'ㅝ' ? { rows: 0, gaps: 0, fixed: near, share: 0 } : { rows: 0, gaps: 1, share: 0 }, { ...roomOf(jong, true), share: has(LEGS, f) ? jong.shareFinal * 2 : jong.shareFinal })
  const { t, g, h } = rooms(list, H), p: HangPen = { t, v: V }, hc = h[0], yb = hc + h[1], mh = jong ? h[h.length - 1] : 0, jt = H - mh
  const two = has('ㅛㅠ', v), q = Math.min(V, w * 0.22), at = two ? (into ? [0.24, 0.56] : [0.3, 0.7]) : [into ? into(w, hc, p)[0] : 0.5]
  const vowel: Stroke[] = flow ? flowing(w, hc - 8, yb, p) : bar(0, w, yb, t, '보')
  if (up && !flow) {
    const top = into ? Math.min(into(w, hc, p)[1], yb - 24) : apart ? hc + 8 : hc - 6
    // 자리가 있으면 원본 모처럼 굽어 보가 되고, 모자라면 곧게 선다
    if (!two && yb - top > 58) vowel.splice(0, vowel.length, ...curling(w, w * at[0], q, top, yb, t))
    else for (const k of at) vowel.push(...post(w * k - q / 2, q, top, yb + t * 0.7, '짧은기둥'))
  }
  if (down) for (const k of at) vowel.push(...post(w * k - q / 2, q, yb + t * 0.3, yb + t + h[3], '기둥'))
  // 굽은 ㅗ가 ㅁ의 아래를 닫으므로 ㅁ은 아래 가로획 없이(원본 모)
  const top = cho.draw(w, hc, p, false)
  return { out: [...tag('CH0', flow ? top.filter((s) => !(s.name === '가로줄기' && s.points[0][1] > hc / 2)) : top), ...tag(ju, vowel), ...tag('JO0', jong ? move(jong.draw(fw, mh, p, false), 0, jt) : [])], t, g, bar: yb + t, jongTop: jt }
}

const sideWidth = (v: string, V: number) => { const two = has('ㅐㅒㅔㅖ', v), inner = has('ㅓㅕㅔㅖ', v), outer = has('ㅏㅑ', v); return { two, inner, outer, width: (two ? 2 * V + M.pairGap : V) + (inner ? M.branch : 0) + (outer ? M.branch : 0) } }
/** 옆 홀자. h = 기둥 높이, mid = 곁줄기를 나누는 높이, low = ㅝ ㅞ의 곁줄기 윗선 */
function posts(v: string, W: number, V: number, h: number, mid: number, t: number, low?: number, reach = 0, capped = false): Stroke[] {
  const s = sideWidth(v, V), x = W - s.width + (s.inner ? M.branch : 0), rows = low !== undefined ? [low] : (has('ㅕㅖ', v) ? (capped ? [0.42, 0.7] : [0.27, 0.53]) : has('ㅑㅒ', v) ? [0.36, 0.62] : [0.5]).map((k) => mid * k - t / 2), out: Stroke[] = [...post(x, V, 0, h, '기둥')]
  if (s.two) out.push(...post(x + V + M.pairGap, V, 0, h, '기둥'))
  for (const y of rows) {
    if (s.inner) out.push(...bar(x - M.branch - reach, x + 12, y, t, '곁줄기'))
    else if (s.outer) out.push(...bar(x + V - 12, W, y, t, '곁줄기'))
    else if (has('ㅐㅒ', v)) out.push(...bar(x + V - 12, x + V + M.pairGap + 12, y, t, '곁줄기'))
  }
  return out
}

/** 한 글자 세우기(모닝스페셜) */
export function composeMorning(char: string): Composed {
  const [c, v, f] = split(char), cho = MORNING_CHO[c], jong = f ? MORNING_JONG[f] : null, mix = MIX[v], widest = M.widths[M.widths.length - 1]
  const done = (strokes: Tagged[], t: number, V: number, width: number): Composed => ({ char, strokes, t, v: V, width })
  const pick = (need: number) => M.widths.find((k) => k >= need - 6) ?? nearest(M.widths, widest), needJong = (V: number) => (jong ? jong.posts * V + jong.room : 0)
  if (has(FLAT, v)) {
    const W = pick(Math.max(cho.wide || jong?.wide || has('ㅛㅠ', v) ? 285 : 251, needJong(M.stem), cho.posts * M.stem + cho.room)), s = stack(c, v, f, W, W, M.stem, 'JU0')
    return done(s.out, s.t, M.stem, W)
  }
  const sideV = mix ? mix[1] : v, tuck = mix ? (has('ㅓㅔ', sideV) ? M.branch : 0) : has('ㅓㅕㅔㅖ', sideV) ? cho.nook ?? 0 : 0
  const need = (V: number) => cho.posts * V + cho.room + M.sideGap + sideWidth(sideV, V).width - tuck
  const W = pick(Math.max(need(M.stem), needJong(M.stem), 285))
  let V = M.stem
  while (V > 30 && need(V) > W + 6) V -= 0.5
  const w = W - sideWidth(sideV, V).width - M.sideGap + tuck
  if (mix) {
    const q = stack(c, mix[0], f, w, W, V, 'JU_H0'), bottom = f ? q.jongTop - q.g : M.height, low = tuck ? Math.min(bottom - q.t, q.bar + q.g) : undefined
    return done([...q.out.filter((x) => x.tag !== 'JO0'), ...tag('JU_V0', posts(sideV, W, V, bottom, tuck ? bottom : q.bar - q.t, q.t, low)), ...q.out.filter((x) => x.tag === 'JO0')], q.t, V, W)
  }
  if (!jong) {
    const { t } = rooms([roomOf(cho)], M.height), h = Math.min(M.height, cho.tall ? w * cho.tall : M.height)
    return done([...tag('CH0', move(cho.draw(w, h, { t, v: V }, true), 0, (M.height - h) / 2)), ...tag('JU0', posts(v, W, V, M.height, M.height, t, undefined, cho.reach, has('ㅈㅉㅊ', c)))], t, V, W)
  }
  const { t, h } = rooms([roomOf(cho), { rows: 0, gaps: 1, share: 0 }, { ...roomOf(jong, true), share: has(LEGS, f) ? jong.shareFinal * 1.5 : jong.shareFinal }], M.heightFinal)
  return done([...tag('CH0', cho.draw(w, h[0], { t, v: V }, true)), ...tag('JU0', posts(v, W, V, h[0], h[0], t, undefined, cho.reach, has('ㅈㅉㅊ', c))), ...tag('JO0', move(jong.draw(W, h[2], { t, v: M.stem }, false), 0, M.heightFinal - h[2]))], t, V, W)
}
