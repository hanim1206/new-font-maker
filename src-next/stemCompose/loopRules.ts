import { ANNYEONG_CHO, ANNYEONG_JONG, ANNYEONG_VALUES as A, bar, HIEUT_BARE, legs, openRing, post, type LoopForm } from './annyeong'
import { MIX, nearest, split } from './rules'
import { move } from './strokes'
import type { Composed, Stroke } from './types'

/**
 * 좋은안녕 세우기. rules.ts와 같은 규칙: 줄 수로 높이 나누기 · 옆이 모자라면 너비 넓히기 · 너비는 몇 종류.
 * 다른 것은 하나 — 자소끼리 획을 나눠 쓴다. ㅇ 밑줄은 ㅡ에 눕고(은), ㄱ 기둥은 보에 서고(굿), ㅜ 기둥은 받침 ㅅ의 기둥이 되고(굿),
 * 그릇 밑에서 받침 ㅇ이 이어진다(녕). 줄 수가 줄어 높이가 남으므로 굵기는 그대로다.
 */
const FLAT = 'ㅗㅛㅜㅠㅡ'
const has = (set: string, c: string) => c !== '' && set.includes(c)
type Tagged = { tag: string; stroke: Stroke }
const tag = (t: string, s: Stroke[]): Tagged[] => s.map((stroke) => ({ tag: t, stroke }))
interface Room { rows: number; gaps: number; share: number }

/** 줄 · 틈을 뺀 나머지를 몫대로. 넘치면 가로 · 세로 굵기를 같이 줄인다 */
function rooms(list: Room[], H: number): { t: number; g: number; h: number[] } {
  const sum = (k: 'rows' | 'gaps' | 'share') => list.reduce((a, r) => a + r[k], 0), rows = sum('rows'), gaps = sum('gaps'), share = sum('share')
  const g = gaps ? Math.max(A.gapMin, Math.min(A.gap, (H - rows * A.stem) / gaps)) : A.gap, t = Math.min(A.stem, (H - gaps * g) / rows), rest = Math.max(0, H - rows * t - gaps * g)
  return { t, g, h: list.map((r) => r.rows * t + r.gaps * g + (share ? (rest * r.share) / share : 0)) }
}
const roomOf = (f: LoopForm, final = false): Room => ({ rows: f.rows, gaps: f.gaps, share: final ? f.shareFinal : f.share })
const GAP: Room = { rows: 0, gaps: 1, share: 0 }, NONE: Room = { rows: 0, gaps: 0, share: 0 }

interface Stack { out: Tagged[]; t: number; g: number; bar: number; jongTop: number }
/** 첫닿자 위 · 가로홀자 · 받침. w = 첫닿자와 보의 너비, fw = 받침 너비 */
function stack(c: string, v: string, f: string, w: number, fw: number, ju: string, drop = 0, sink = 0): Stack {
  const cho = ANNYEONG_CHO[c], up = has('ㅗㅛ', v), down = has('ㅜㅠㅝ', v), two = has('ㅛㅠ', v)
  const jong = !f ? null : f === 'ㅎ' && !down ? HIEUT_BARE : ANNYEONG_JONG[f], lands = up ? undefined : cho.lands, shared = down && v === 'ㅜ' && f === 'ㅅ', into = up ? cho.inside : undefined, open = has('ㅅㅆㅈㅉㅊㄲㄸㅃ', c)
  // 기둥을 나눠 쓰면 줄이 적어 키가 자라지 않는다(굿)
  const H = f && !shared ? A.heightFinal : A.height, jin = jong?.tuckFinal ?? 0
  const list: Room[] = [roomOf(cho)]
  list.push(lands === 'lie' ? { rows: -1, gaps: 0, share: 0 } : lands === 'stand' ? NONE : up ? { rows: 0, gaps: into ? 0.4 : open ? 0.2 : 0, share: into ? 0.2 : f ? 0.38 : 1 } : GAP)
  list.push({ rows: 1, gaps: 0, share: 0 })
  list.push(down && !shared ? { rows: 0, gaps: v === 'ㅝ' ? 1.4 : 0, share: v === 'ㅝ' ? 0.6 : f ? 0.6 : 1.25 } : NONE)
  if (jong) list.push(shared ? NONE : down && v !== 'ㅝ' ? { rows: 0, gaps: 0.6, share: 0 } : GAP, { ...roomOf(jong, true), share: jong.shareFinal + (shared ? 0.25 : 0) })
  const { t, g, h } = rooms(list, H - drop - sink), hc = h[0], yb = hc + h[1], mh = jong ? h[h.length - 1] : 0, jt = H - mh - drop
  const inset = Math.min(cho.inset ?? 0, w * 0.11), cw = w - 2 * inset, tall = lands === 'stand' ? yb + t / 2 : hc
  const at = two ? (into ? [0.3, 0.58] : [0.31, 0.69]) : [into ? into(hc, t)[0] - 0.04 : 0.5]
  const vowel: Stroke[] = [bar(0, w, yb + t / 2, t, '보')]
  const top = into ? Math.min(into(hc, t)[1], yb - 26) : open ? hc + g * 0.2 : hc - t / 2
  if (up) for (const k of at) vowel.push(post(w * k, top, yb + t / 2, t, '짧은기둥'))
  if (down && !shared) for (const k of at) vowel.push(post(w * k, yb + t / 2, yb + t + h[3], t, '기둥'))
  const last = !jong ? [] : shared ? legs(fw, H - drop - yb - t / 2, t) : move(jong.draw(fw - 2 * jin, mh, t, false), jin, 0)
  return { out: [...tag('CH0', move(cho.draw(cw, tall, t, false), inset, drop)), ...tag(ju, move(vowel, 0, drop)), ...tag('JO0', move(last, 0, (shared ? yb + t / 2 : jt) + drop))], t, g, bar: yb + t + drop, jongTop: jt + drop }
}

const sideWidth = (v: string) => { const two = has('ㅐㅒㅔㅖ', v), inner = has('ㅓㅕㅔㅖ', v), outer = has('ㅏㅑ', v); return { two, inner, outer, width: (two ? 2 * A.stem + A.pairGap : A.stem) + (outer ? A.outer : 0) } }
/** 옆 홀자. h = 기둥 높이, mid = 곁줄기를 나누는 높이, low = ㅝ ㅞ의 곁줄기 가운데 */
function posts(v: string, W: number, t: number, h: number | ((x: number) => number), mid: number, low?: number, raise = false): Stroke[] {
  const s = sideWidth(v), x = W - s.width + t / 2, foot = (at: number) => (typeof h === 'number' ? h : h(at)), rows = low !== undefined ? [low] : (has('ㅕㅖ', v) ? [0.21, 0.41] : has('ㅑㅒ', v) ? [0.36, 0.58] : [raise ? 0.3 : 0.47]).map((k) => mid * k), out = [post(x, 0, foot(x), t, '기둥')], x2 = x + t + A.pairGap
  if (s.two) out.push(post(x2, 0, foot(x2), t, '기둥'))
  for (const y of rows) {
    if (s.inner) out.push(bar(x - t / 2 - A.inner, x, y, t, '곁줄기'))
    else if (s.outer) out.push(bar(x, W, y, t, '곁줄기'))
    else if (s.two) out.push(bar(x, x2, y, t, '곁줄기'))
  }
  return out
}

/** 한 글자 세우기(좋은안녕) */
export function composeAnnyeong(char: string): Composed {
  const [c, v, f] = split(char), cho = ANNYEONG_CHO[c], jong = f ? ANNYEONG_JONG[f] : null, mix = MIX[v], widest = A.widths[A.widths.length - 1]
  const done = (strokes: Tagged[], t: number, width: number): Composed => ({ char, strokes, t, v: t, width }), pick = (need: number) => A.widths.find((k) => k >= need - 6) ?? nearest(A.widths, widest)
  if (has(FLAT, v)) { const s = stack(c, v, f, 360, 360, 'JU0'); return done(s.out, s.t, 360) }
  const sideV = mix ? mix[1] : v, s = sideWidth(sideV)
  // ㅕ 곁줄기는 ㄴ처럼 오른쪽 위가 빈 닿자 위로 들어간다(녕)
  const tuck = !mix && s.inner && has('ㄴ', c) && (!f || f === 'ㅇ'), branch = s.inner && !mix && !tuck ? A.inner - 16 : 0
  const W = pick(Math.max(cho.need + A.sideGap + s.width + branch, jong ? jong.need : 0)), w = W - s.width - A.sideGap - branch, fw = W - (s.outer ? 14 : 0)
  if (mix) {
    const drop = f ? A.dropFinal : A.drop, sink = f || mix[0] === 'ㅜ' || mix[0] === 'ㅝ' ? 0 : A.drop / 2, q = stack(c, mix[0], f, w, W, 'JU_H0', drop, sink), bottom = f ? q.jongTop - q.g : A.height, low = s.inner ? Math.min(bottom - q.t / 2, q.bar + q.g + q.t / 2) : undefined
    return done([...q.out.filter((x) => x.tag !== 'JO0'), ...tag('JU_V0', posts(sideV, W, q.t, bottom, q.bar, low)), ...q.out.filter((x) => x.tag === 'JO0')], q.t, W)
  }
  if (!jong) {
    const h = A.height - 2 * A.drop
    return done([...tag('CH0', move(cho.draw(w, h, A.stem, true), 0, A.drop)), ...tag('JU0', posts(v, W, A.stem, A.height, A.height))], A.stem, W)
  }
  const linked = f === 'ㅇ' && !!cho.bowl, { t, g, h } = rooms([roomOf(cho), linked ? NONE : { rows: 0, gaps: 0.5, share: 0 }, linked ? { rows: 1, gaps: 1, share: 0.92 } : roomOf(jong, true)], A.heightFinal - A.dropFinal)
  const first = h[0] + A.dropFinal
  const jt = A.heightFinal - h[2], loop = linked ? openRing(fw, A.heightFinal - first + t / 2, t, W - s.width + t / 2 - 43) : null, end = f === 'ㄴ' ? jt + 22 : jt - g * 0.6
  const last = loop ? move([loop.stroke], 0, first - t / 2) : move(jong.draw(fw - 1.5 * (jong.tuckFinal ?? 0), h[2], t, false), (jong.tuckFinal ?? 0) / 2, jt)
  // 홀자 기둥은 열린 고리 위에 선다(녕)
  const foot = loop ? (x: number) => first - t / 2 + loop.topAt(x) : end, mid = loop ? first + 14 : end
  return done([...tag('CH0', move(cho.draw(w, h[0], t, true), 0, A.dropFinal)), ...tag('JU0', posts(v, W, t, foot, mid, undefined, tuck)), ...tag('JO0', last)], t, W)
}
