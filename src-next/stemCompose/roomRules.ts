import { neck, stand } from './nib'
import { MIX, nearest, split } from './rules'
import { bar, post, SEOUL_CHO, SEOUL_JONG, SEOUL_VALUES as S, slantRun, type NibForm, type NibPen } from './seoul'
import { move } from './strokes'
import type { Composed, Stroke } from './types'

/**
 * 서울력 세우기. rules.ts(아르코)와 같은 규칙: 줄 수로 높이 나누기 · 넘치면 가로획만 가늘게 · 옆이 모자라면 너비 넓히기 ·
 * 너비는 몇 종류 · 곁줄기 굵기 = 가로획. 다른 것은 하나 — 높이가 남을 때 어디에 주나.
 * 아르코는 가로획을 세로획만큼 굵히고, 서울력은 가로획(38.5)을 그대로 두고 속공간을 넓힌다(원본 여섯 자).
 */
const FLAT = 'ㅗㅛㅜㅠㅡ'
const has = (set: string, c: string) => c !== '' && set.includes(c)
type Tagged = { tag: string; stroke: Stroke }
const tag = (t: string, s: Stroke[]): Tagged[] => s.map((stroke) => ({ tag: t, stroke }))
/** fixed = 빽빽해도 줄이지 않는 높이(짧은기둥) */
interface Room { rows: number; gaps: number; share: number; fixed?: number }

/** 높이 나누기: 가로획 · 최소 틈을 먼저 놓고 남는 높이를 몫대로. 모자라면 틈을 gapMin까지 줄이고, 그래도 모자라면 가로획만 가늘게 */
function rooms(list: Room[]): { t: number; g: number; h: number[] } {
  const rows = list.reduce((a, r) => a + r.rows, 0), gaps = list.reduce((a, r) => a + r.gaps, 0), share = list.reduce((a, r) => a + r.share, 0), H = S.height - list.reduce((a, r) => a + (r.fixed ?? 0), 0)
  const g = Math.max(S.gapMin, Math.min(S.gap, (H - rows * S.bar) / gaps)), t = Math.min(S.bar, (H - gaps * g) / rows)
  const rest = Math.max(0, H - rows * t - gaps * g)
  return { t, g, h: list.map((r) => r.rows * t + r.gaps * g + (r.fixed ?? 0) + (share ? (rest * r.share) / share : 0)) }
}
const roomOf = (f: NibForm, final = false): Room => ({ rows: f.rows, gaps: f.gaps, share: final ? f.shareFinal : f.share })

/** 짧은기둥 [왼쪽, 너비] */
function pillars(v: string, c: string, w: number, V: number): [number, number][] {
  if (has('ㅛㅠ', v)) { const p = Math.min(V, w * 0.22), left = v === 'ㅛ' && has('ㄱㅋ', c) ? [0.2, 0.52] : [0.29, 0.71]; return left.map((k) => [w * k - p / 2, p]) }
  const mid = v === 'ㅗ' && has('ㄱㅋ', c) ? (w - V) * 0.5 : w / 2, p = Math.min(V, w * 0.36)
  return [[mid - p / 2, p]]
}

/** 위아래로 쌓기. w = 첫닿자 · 보 너비, fw = 받침 너비 */
function stack(c: string, v: string, f: string, w: number, fw: number, pen: number, ju: string): { out: Tagged[]; t: number; g: number; bar: number; jongTop: number } {
  const cho = SEOUL_CHO[c], jong = f ? SEOUL_JONG[f] : null, up = has('ㅗㅛ', v), down = has('ㅜㅠㅝ', v)
  // 짧은기둥 셋: 막힌 닿자에 붙음(봄) · 트인 닿자 속으로 들어감 · 다리가 많은 닿자 밑에 떨어져 섬
  const apart = up && (has('ㄲㅆㅈㅉㅊ', c) || (v === 'ㅛ' && c === 'ㅅ'))
  const touch = down && !!jong?.roof, sits = up && !cho.open && !apart   // 붙은 기둥(울 ㅜ-ㄹ · 봄 ㅗ-ㅂ)
  const list: Room[] = [roomOf(cho), up && jong ? { rows: 0, gaps: 0, share: 0.25, fixed: apart ? S.pillar.below : S.pillar.joined } : { rows: 0, gaps: apart ? 1.6 : 1, share: up ? 0.25 : 0 }, { rows: 1, gaps: 0, share: 0 }]
  if (down && jong && v !== 'ㅝ') list.push({ rows: 0, gaps: 0, share: 0.15, fixed: touch ? S.pillar.joined : S.pillar.loose })
  else if (down) list.push({ rows: v === 'ㅝ' ? 1 : 0, gaps: v === 'ㅝ' ? 2 : touch ? 1 : 1.3, share: jong ? 0.15 : v === 'ㅝ' ? 1.6 : 1.1 })
  if (jong && !touch) list.push({ rows: 0, gaps: 1, share: 0 })
  if (jong) list.push(roomOf(jong, true))
  const { t, g, h } = rooms(list), H = S.height, p: NibPen = { t, v: pen }
  const hc = h[0], yb = hc + h[1], end = yb + t + (down ? h[3] : 0), mh = jong ? h[h.length - 1] : 0, jt = H - mh, vowel = bar(0, w, yb, t, '보')
  const stand1 = ([x, q]: [number, number], y0: number, y1: number, name: string) => stand(name, x, q, y0, y1, { tr: true }, { a: 3, b: 3 })
  for (const [x, q] of pillars(v, c, w, pen)) {
    if (up && sits) vowel.push(neck('짧은기둥', [x + q / 2, hc - 9], [x + q / 2, yb + 9], q - 8))
    else if (up) {   // 트인 닿자: ㄱ ㅋ은 가로줄기 밑까지, ㅅ ㅈ ㅊ은 두 다리 사이로 조금
      const top = apart || (c === 'ㅅ' && hc < 150) ? hc + 11 : c === 'ㄱ' ? t + g : c === 'ㅋ' ? hc - (hc - t) * 0.54 + t + g : yb - Math.min(46, h[1] + hc * 0.14)
      vowel.push(...stand1([x, q], Math.min(top, yb - 14), yb + 12, '짧은기둥'))
    } else if (down && touch) vowel.push(neck('기둥', [x + q / 2, yb + t - 9], [x + q / 2, jt + 9], q - 8))
    else if (down) vowel.push(...stand('기둥', x, q, yb + t - 12, f === 'ㄴ' && !has('ㅠ', v) && ju === 'JU0' ? H - t - 1.65 * g : end, { br: true }, { a: 3, b: 3 }))
  }
  return { out: [...tag('CH0', cho.draw(w, hc, p, false)), ...tag(ju, vowel), ...tag('JO0', jong ? move(jong.draw(fw, mh, p, false), 0, jt) : [])], t, g, bar: yb + t, jongTop: jt }
}

/** 옆 홀자가 차지하는 너비(오른쪽 끝 정렬, ㅏ ㅑ의 곁줄기는 원본 산처럼 칸 밖으로 나간다) */
function sideWidth(v: string, pen: number): { v: number; width: number; two: boolean; inner: boolean } {
  const two = has('ㅐㅒㅔㅖ', v), V = two ? Math.min(pen, S.stemPair) : pen, inner = has('ㅓㅕㅔㅖ', v)
  return { v: V, two, inner, width: (two ? 2 * V + S.pairGap : V) + (inner ? S.branch : 0) }
}
/** 안쪽 곁줄기가 첫닿자의 빈 곳으로 더 들어가는 길이: 비스듬한 ㄱ ㅋ의 다리 옆 · ㄴ ㄷ의 트인 옆. 틈은 그대로 둔다 */
function reachIn(c: string, w: number, h: number, V: number, t: number, g: number, rows: number[], q: number): number {
  const top = Math.min(...rows), low = Math.max(...rows) + q
  if (has('ㄱㄲㅋ', c)) { const one = c === 'ㄲ' ? (w - 16) / 2 : w; return Math.max(0, slantRun(one, h, V) * Math.max(0, top / h) ** 1.9) }
  const clear = low < h - t - g && (c === 'ㄴ' || (has('ㄷㄸ', c) && top > t + g))
  return clear && has('ㄴㄷㄸ', c) ? S.reach : 0
}
/** 옆 홀자. mid = 곁줄기 가운데 높이를 재는 높이, low = ㅝ ㅞ의 곁줄기 윗선 */
function posts(v: string, W: number, pen: number, h: number, mid: number, t: number, low?: number, reach?: (rows: number[], q: number) => number): Stroke[] {
  const s = sideWidth(v, pen), x = W - (s.two ? 2 * s.v + S.pairGap : s.v), out: Stroke[] = [], q = Math.min(t, mid * 0.2)
  const rows = (has('ㅑㅕㅒㅖ', v) ? [0.34, 0.66] : [0.5]).map((k) => mid * k - q / 2), long = S.branch + (reach?.(rows, q) ?? 0)
  if (s.inner) for (const y of low === undefined ? rows : [low]) out.push(...bar(x - long, x + 14, y, q, '곁줄기', { l: true }))
  out.push(...post(x, s.v, 0, h))
  if (s.two) {
    const x2 = x + s.v + S.pairGap
    out.push(...post(x2, s.v, 0, h))
    if (has('ㅐㅒ', v)) for (const y of rows) out.push(neck('곁줄기', [x + s.v - 9, y + q / 2], [x2 + 9, y + q / 2], q))
  }
  if (has('ㅏㅑ', v)) for (const y of rows) out.push(...bar(x + s.v - 14, W + S.branch - 4, y, q, '곁줄기', { r: true }))
  return out
}

/** 한 글자 세우기(서울력) */
export function composeSeoul(char: string): Composed {
  const [c, v, f] = split(char), cho = SEOUL_CHO[c], jong = f ? SEOUL_JONG[f] : null, mix = MIX[v], widest = S.widths[S.widths.length - 1]
  const done = (strokes: Tagged[], t: number, V: number, width: number): Composed => ({ char, strokes, t, v: V, width })
  if (has(FLAT, v)) {
    const w = S.widths[0], s = stack(c, v, f, w, w, S.stem, 'JU0')
    return done(s.out, s.t, S.stem, w)
  }
  const sideV = mix ? mix[1] : v
  // ㅅ ㅈ 무리는 어깨가 비어 곁줄기가 그 자리로 들어간다(원본 서). 섞임홀자의 곁줄기는 보 아래로
  const tuck = (!!cho.nook && has('ㅓㅔ', sideV) && !mix) || (!!mix && has('ㅓㅔ', sideV)) ? S.branch : 0
  const need = (V: number) => cho.posts * V + cho.room + S.sideGap + sideWidth(sideV, V).width - tuck
  // 옆으로 모자라면 너비를 넓히고(73 · 88), 가장 넓은 것도 모자라면 그때만 세로획(89)
  const kinds = S.widths.filter((k) => k >= need(S.stem) - 6), W = kinds.length ? kinds[0] : nearest(S.widths, widest)
  let V = S.stem
  while (V > 60 && need(V) > W + 6) V -= 0.5
  const s = sideWidth(sideV, V), w = W - s.width - S.sideGap + tuck

  if (mix) {
    const q = stack(c, mix[0], f, w, W, V, 'JU_H0'), down = has('ㅜㅝ', mix[0]), bottom = f ? q.jongTop - q.g : S.height
    const low = tuck ? Math.min(bottom - q.t, q.bar + q.g) : undefined
    const side = posts(sideV, W, V, bottom, down && !tuck ? q.bar - q.t : bottom, q.t, low)
    return done([...q.out.filter((x) => x.tag !== 'JO0'), ...tag('JU_V0', side), ...q.out.filter((x) => x.tag === 'JO0')], q.t, V, W)
  }
  const into = (h: number, t: number, g: number) => (rows: number[], q: number) => reachIn(c, w, h, V, t, g, rows, q)
  if (!jong) {
    const { t } = rooms([roomOf(cho)])
    return done([...tag('CH0', cho.draw(w, S.height, { t, v: V }, true)), ...tag('JU0', posts(v, W, V, S.height, S.height, t, undefined, into(S.height, t, S.gap)))], t, V, W)
  }
  const { t, g, h } = rooms([roomOf(cho), { rows: 0, gaps: 1, share: 0 }, roomOf(jong, true)])
  // 받침 ㄴ 위에서는 기둥이 ㄴ의 가로줄기 바로 위까지 내려온다(원본 산)
  const low = f === 'ㄴ' ? S.height - t - 1.65 * g : h[0]
  return done([...tag('CH0', cho.draw(w, h[0], { t, v: V }, true)), ...tag('JU0', posts(v, W, V, low, h[0], t, undefined, into(h[0], t, g))), ...tag('JO0', move(jong.draw(W, h[2], { t, v: S.stem }, false), 0, S.height - h[2]))], t, V, W)
}
