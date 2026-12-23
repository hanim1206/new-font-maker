import { hbar, move, vbar } from './strokes'
import type { Composed, FontForms, JamoForm, Pen, Stroke } from './types'

/**
 * 글자 세우기 규칙: 어느 폰트에나 거는 것만(번호 = typetalog 정한것.md). 값과 자소 꼴은 폰트 꼴 파일에서 받는다.
 *  1 줄 수 = 세로로 쌓이는 가로획 수로 높이를 나눈다(74)      2 넘치면 가로획만 가늘게, 세로획 · 틈 · 키는 그대로(72 · 75)
 *  3 옆으로 모자라면 너비를 넓힌다(73)                        4 너비는 몇 종류로 묶는다, 가장 넓은 것도 모자라면 그때만 세로획(88 · 89)
 *  5 막힌 속공간은 먼저 떼어 둔다(87)                        6 곁줄기 굵기 = 가로획(84)
 *  7 짧은기둥은 가운데, 닿자 기둥이 옆으로 내려오면 반대쪽(77)
 */
export const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
/** 섞임홀자 = 아래 홀자 + 옆 홀자. ㅝ ㅞ의 아래는 곁줄기 자리만큼 기둥이 긴 ㅜ */
export const MIX: Record<string, [string, string]> = { ㅘ: ['ㅗ', 'ㅏ'], ㅙ: ['ㅗ', 'ㅐ'], ㅚ: ['ㅗ', 'ㅣ'], ㅝ: ['ㅝ', 'ㅓ'], ㅞ: ['ㅝ', 'ㅔ'], ㅟ: ['ㅜ', 'ㅣ'], ㅢ: ['ㅡ', 'ㅣ'] }
const FLAT = 'ㅗㅛㅜㅠㅡ'
const has = (set: string, c: string) => c !== '' && set.includes(c)

export function split(char: string): [string, string, string] {
  const n = char.codePointAt(0)! - 0xac00
  return [CHO[Math.floor(n / 588)], JUNG[Math.floor((n % 588) / 28)], JONG[n % 28]]
}

interface Ctx { font: FontForms; c: string; f: string; cho: JamoForm; jong: JamoForm | null; v: number; counter: number | null }
type Tagged = { tag: string; stroke: Stroke }
const tag = (t: string, s: Stroke[]): Tagged[] => s.map((stroke) => ({ tag: t, stroke }))

/** 자소 안에서 가로획 말고 드는 높이: 속 틈 + 막힌 속공간 */
const inside = (x: Ctx, form: JamoForm | null, gap: number) =>
  !form ? 0 : x.counter !== null && form.closed !== undefined ? form.closed * gap + x.counter : form.gaps * gap
const penOf = (x: Ctx, t: number): Pen => ({ t, v: x.v, counter: x.counter })

/** 짧은기둥 · 기둥의 [가운데, 너비] */
function pillars(x: Ctx, v: string, w: number): [number, number][] {
  const side = has('ㄱㅋ', x.c)
  if (v === 'ㅛ') return side ? [[w * 0.2, w * 0.22], [w * 0.49, w * 0.22]] : [[w * 0.29, w * 0.25], [w * 0.71, w * 0.25]]
  if (v === 'ㅠ') return [[w * 0.28, w * 0.25], [w * 0.72, w * 0.25]]
  return [[w / 2 - (v === 'ㅗ' && side ? 40 : 0), x.v]]
}

/** 위아래로 쌓기: 첫닿자 / 보(+ 기둥) / 받침. fw = 받침 너비(섞임홀자면 옆 홀자까지) */
function stack(x: Ctx, v: string, w: number, fw: number, ju: string): { out: Tagged[]; t: number; bar: number; jongTop: number } {
  const { height: H, gap: G, gapInner: GI, gapTight: GB, gapOpen: GO, pillarShow: GJ } = x.font.values
  const { c, f, cho, jong } = x, V = x.v, up = has('ㅗㅛ', v), down = has('ㅜㅠㅝ', v)
  if (up && c === 'ㅋ' && !f) {   // 기둥이 보 위 틈까지 내려오고 짧은기둥은 반대쪽
    const h = 2 * V + G, yb = H - V
    return { out: [...tag('CH0', kieukLong(x, w, h, V, yb - G - h)), ...tag(ju, [hbar(0, w, yb + V / 2, V, '보'), ...pillars(x, v, w).map(([px, pw]) => vbar(px, h + G, yb + 9, pw, '짧은기둥'))])], t: V, bar: H, jongTop: H }
  }
  let open = !!cho.open
  if ((up && !f && has('ㅅㅆ', c)) || (v === 'ㅛ' && !has('ㄱㅋ', c)) || (v === 'ㅗ' && has('ㄲㅉ', c))) open = false
  const many = cho.rows >= 3, wb = f ? (many ? 1.25 : 1.1) : 1, wm = f && many ? 1.1 : 1, gi = f ? GI : G
  const Z = up && c === 'ㅋ' ? 30 : open ? GO : up && f ? GJ : f ? GB : G
  const show = up && !f && !open ? 0.5 : 0, post = !down ? 0 : v === 'ㅝ' ? 1.3 : f ? 0.45 : 0.8, gb = f ? (down ? GO : GB) : 0
  const fr = jong?.rows ?? 0, inF = inside(x, jong, GI)
  const free = H - inside(x, cho, gi) - Z - gb - inF
  const t = Math.min(V, free / (cho.rows + wb + show + post + fr * wm)), tb = Math.min(V, wb * t), tm = Math.min(V, wm * t), mh = fr * tm + inF
  const rest = Math.max(0, free - t * (cho.rows + show + post) - tb - fr * tm), st = post * t + (down ? rest * 0.45 : 0)
  const yb = H - mh - gb - st - tb, h = yb - Z - show * t, ps = pillars(x, v, w)
  const vowel = [hbar(0, w, yb + tb / 2, tb, '보')]
  if (down) vowel.push(...ps.map(([px, pw]) => vbar(px, yb + tb - 1, yb + tb + st, pw, '기둥')))
  if (up) {
    const top = v === 'ㅗ' && c === 'ㅅ' && !f ? h + G : c === 'ㄱ' ? t + (f ? GB : G) : open && c !== 'ㅋ' ? yb - GO - 26 : c === 'ㄲ' ? h - 1 : h - t / 2
    vowel.push(...ps.map(([px, pw]) => vbar(px, top, yb + tb / 2, pw, '짧은기둥')))
  }
  const top = up && c === 'ㅋ' ? kieukLong(x, w, h, t, Z - GO) : cho.draw(w, h, penOf(x, t))
  return { out: [...tag('CH0', top), ...tag(ju, vowel), ...tag('JO0', jong ? move(jong.draw(fw, mh, penOf(x, tm)), 0, H - mh) : [])], t, bar: yb + tb, jongTop: H - mh }
}
/** 기둥이 leg만큼 더 내려오는 ㅋ(가운데 가로줄기 자리는 그대로) */
const kieukLong = (x: Ctx, w: number, h: number, t: number, leg: number): Stroke[] => [...x.cho.draw(w, h, penOf(x, t)), vbar(w - x.v / 2, h - 1, h + leg, x.v)]

/** 옆 홀자를 X부터. 돌려줌: 줄기 · 받침이 닿는 오른쪽 끝. inner = ㅝ ㅞ의 안쪽 곁줄기 [가운데 높이, 굵기] */
function posts(x: Ctx, v: string, X: number, h: number, t: number, mid: number, inner?: [number, number], link = 34): { out: Stroke[]; end: number } {
  const { branch, gap: G } = x.font.values, V = x.v, two = has('ㅑㅕㅒㅖ', v), tt = two ? Math.min(t, h * 0.27) : t, out: Stroke[] = []
  const rows = v === 'ㅖ' ? [h * 0.36, h * 0.75] : two ? [h * 0.28, h * 0.72] : has('ㅐ', v) ? [h / 2] : [mid]
  let at = X
  if (has('ㅓㅕㅔㅖ', v)) {
    if (inner) out.push(hbar(at - 40, at + 1, inner[0], inner[1], '곁줄기'))
    else { out.push(...rows.map((m) => hbar(at, at + link + (v === 'ㅖ' ? 70 : 1), m, tt, '곁줄기'))); at += link }
  }
  let end = at + V
  if (has('ㅣㅏㅑㅓㅕ', v)) out.push(vbar(at + V / 2, 0, h, V, '기둥'))
  if (has('ㅏㅑ', v)) out.push(...rows.map((m) => hbar(end - 1, end + branch, m, tt, '곁줄기')))
  if (has('ㅐㅒ', v)) { end = at + 2 * V + 34; out.push(vbar(at + V / 2, 0, h, V, '기둥'), vbar(end - V / 2, 0, h, V, '기둥'), ...rows.map((m) => hbar(at + V - 1, end - V + 1, m, tt, '곁줄기'))) }
  if (has('ㅔㅖ', v)) { end = at + 2 * V + G; out.push(...x.font.joinedPosts(at, h, V, G)) }
  return { out, end }
}

/** 한 글자 세우기 */
export function compose(char: string, font: FontForms): Composed {
  const val = font.values, [c, v, f] = split(char), H = val.height, G = val.gap
  const cho = font.cho[c], jong = f ? font.jong[f] : null, mix = MIX[v]
  // 막힌 속공간 규칙이 걸리나: 받침이 있거나, ㅂ ㅃ이 아래 홀자와 쌓일 때(나머지는 속이 이미 넓다)
  const counterOn = f ? cho.closed !== undefined || jong!.closed !== undefined || !!jong!.counterRule : has('ㅂㅃ', c) && v !== 'ㅡ' && (has(FLAT, v) || !!mix)
  const x: Ctx = { font, c, f, cho, jong, v: val.stem, counter: counterOn ? val.counter : null }
  const need = f ? (counterOn ? font.jongNeedsClosed[f] : font.jongNeeds[f]) ?? 0 : 0
  const nook = !!cho.sideNook && v === 'ㅔ' && !f

  if (has(FLAT, v)) {
    const width = nearest(val.widths, Math.max(val.wideWidth, need))
    const s = stack(x, v, width, width, 'JU0')
    return { char, strokes: s.out, t: s.t, v: x.v, width }
  }
  const sideV = mix ? mix[1] : v, inner: [number, number] | undefined = mix && mix[0] === 'ㅝ' ? [0, 1] : undefined
  const over = has('ㅏㅑ', sideV) ? val.branch : 0
  const endOf = (w: number) => posts(x, sideV, w + G, 300, x.v, 150, inner, nook ? 1 : 34).end
  // 3 · 4 자연스러운 너비 → 가장 가까운 종류 → 그 너비가 되게 첫닿자 너비를 맞춤
  const extra = mix || (f && has('ㅏㅣ', v) && !has('ㄲㄸㅃㅉ', c)) ? val.choWidthFinalExtra : 0
  let w = Math.max(font.choWidths[c] ?? val.choWidth, val.choWidth + extra)
  if (f && endOf(w) < need - 0.5) w += need - endOf(w)
  const natural = endOf(w) + over, width = nearest(val.widths, natural), widest = val.widths[val.widths.length - 1]
  if (natural > val.narrowOver && width === widest) x.v = val.stemNarrow
  w = width - over - endOf(0)
  const E = endOf(w), X = w + G, V = x.v

  if (mix) {
    const s = stack(x, mix[0], w, E, 'JU_H0'), t = s.t, down = mix[0] === 'ㅜ' || mix[0] === 'ㅝ'
    let side: Stroke[]
    if (v === 'ㅘ') side = posts(x, 'ㅏ', X, s.bar, t, s.bar * 0.3 + t / 2).out
    else {
      const bottom = f ? s.jongTop - (down ? val.gapOpen : val.gapTight) : H
      const ti = Math.min(t, bottom - s.bar - val.gapInner)
      side = posts(x, sideV, X, bottom, Math.min(t, V), bottom > H - 1 ? bottom * 0.27 + t / 2 : bottom / 2, inner ? [bottom - ti / 2, ti] : undefined).out
    }
    return { char, strokes: [...s.out.filter((q) => q.tag !== 'JO0'), ...tag('JU_V0', side), ...s.out.filter((q) => q.tag === 'JO0')], t, v: V, width }
  }

  // 옆 홀자: 첫닿자 | 기둥 / 받침
  let h = H, t = V, tm = 0, mh = 0
  if (jong) {
    const loose = (H - inside(x, cho, G) - G - inside(x, jong, G)) / (cho.rows + jong.rows) >= V - 0.01
    const gi = loose ? G : val.gapInner, gb = loose ? G : val.gapTight, wm = cho.rows >= 3 ? 1.1 : 1
    t = Math.min(V, (H - inside(x, cho, gi) - gb - inside(x, jong, gi)) / (cho.rows + jong.rows * wm)); tm = Math.min(V, t * wm)
    mh = (has('ㄴㄱ', f) && loose ? 1.8 : jong.rows) * tm + inside(x, jong, gi); h = H - mh - gb
  }
  const side = posts(x, v, X, h, t, f ? h / 2 : h * (v === 'ㅔ' ? 0.42 : 0.27) + t / 2, undefined, nook ? 1 : 34)
  return { char, strokes: [...tag('CH0', cho.draw(w, h, penOf(x, t))), ...tag('JU0', side.out), ...tag('JO0', jong ? move(jong.draw(E, mh, penOf(x, tm)), 0, H - mh) : [])], t, v: V, width }
}
export const nearest = (kinds: readonly number[], w: number) => kinds.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a))
