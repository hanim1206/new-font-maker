import type { NotoPresetModelBundle } from './notoPreset'
import safeZone from './safeZoneFloor.json'
import formulaRight from './formulaInitialRight.json'

/**
 * 사다리 바닥(하니무스 2026-11-29). 칸 값은 네 층을 쌓아 만든다 — 사다리는 「완전 민짜 → 보정 완성」을 층마다 보여 준다.
 *
 * 0 완전 민짜   = 짜임 칸 대푯값(짜임 6 × 타깃 40) + 홀자 두께만. 섞임홀자(과 · 귀)는 부서진다.
 * 1 + 홀자 덧값 = `effects.medial`(홀자마다 줄기 자리). 「민짜 칸」 단추가 여기.
 * 2 + 닿자 덧값 = `effects.initial` · `effects.final`(첫닿자 · 받침마다 칸 크기).
 * 3 + 자모쌍 보정항 = `interaction.cells`(첫닿자×홀자 · 홀자×받침 짝마다). 「노토 칸」이 여기 — 지금 제품 바닥.
 * (4 + 보정 전체 = 엔진 보정, 사다리 줄. 바닥 밖이다.)
 *
 * 값 출처는 둘: 노토(코퍼스에서 잰 값) / 평균(본문 고딕 설계 뿌리 8개 가운데, `safeZoneFloor.json`). 평균 값이 없는 칸은 노토를 빌린다.
 * 스위치(끈 목록 이름): `floorBare`=0층 · `notoJamo`=1층 · `floorPairless`=2층 · 없음=3층, `avgFloor`=평균 값.
 */
export type FloorLevel = 0 | 1 | 2 | 3
export const FLOOR_SWITCH = 'notoJamo'
export const AVG_FLOOR_SWITCH = 'avgFloor'
const LEVEL_SWITCHES: Record<FloorLevel, string | null> = { 0: 'floorBare', 1: FLOOR_SWITCH, 2: 'floorPairless', 3: null }
export const FORMULA_SWITCH = 'floorFormula'
const ALL_FLOOR_SWITCHES = ['floorBare', FLOOR_SWITCH, 'floorPairless', AVG_FLOOR_SWITCH, FORMULA_SWITCH]

export const floorLevelOf = (list: readonly string[]): FloorLevel => (list.includes('floorBare') ? 0 : list.includes(FLOOR_SWITCH) ? 1 : list.includes('floorPairless') ? 2 : 3)
export const floorAvgOf = (list: readonly string[]): boolean => list.includes(AVG_FLOOR_SWITCH)
/** 바닥 스위치만 갈아 끼운다. */
export function withFloorLevel(list: readonly string[], level: FloorLevel, useAvg: boolean): string[] {
  const rest = list.filter((name) => !ALL_FLOOR_SWITCHES.includes(name))
  const sw = LEVEL_SWITCHES[level]
  return [...rest, ...(sw ? [sw] : []), ...(useAvg ? [AVG_FLOOR_SWITCH] : [])]
}

/** 바닥 고르기 단추 셋(하니무스 순서 민짜 · 평균 · 노토). 층 쌓기 줄에서 다른 층을 고르면 셋 다 안 눌린 채로 둔다. */
export type FloorKind = 'flat' | 'avg' | 'noto'
// 평균 칸 = 노토 칸과 같은 3층, 값만 평균(거북이 새 판이 닿자 · 받침 덧값과 자모쌍 보정항까지 채움). 하니무스 2026-11-29 「평균을 기본으로」 — 판을 처음 열면 평균 칸.
const KIND_OF: Record<FloorKind, { level: FloorLevel; avg: boolean }> = { flat: { level: 1, avg: false }, avg: { level: 3, avg: true }, noto: { level: 3, avg: false } }
export const FLOOR_NAMES: Record<FloorKind, string> = { flat: '민짜 칸', avg: '평균 칸', noto: '노토 칸' }
export function floorKindOf(list: readonly string[]): FloorKind | null {
  const level = floorLevelOf(list), useAvg = floorAvgOf(list)
  return (Object.keys(KIND_OF) as FloorKind[]).find((kind) => KIND_OF[kind].level === level && KIND_OF[kind].avg === useAvg) ?? null
}
export const withFloorKind = (list: readonly string[], kind: FloorKind): string[] => withFloorLevel(list, KIND_OF[kind].level, KIND_OF[kind].avg)

/** 층 쌓기 줄에 쓰는 이름과 「어떤 객체에 어떤 값」. */
export const FLOOR_LAYERS: { level: FloorLevel; name: string; adds: string; object: string }[] = [
  { level: 0, name: '완전 민짜', adds: '짜임 칸 대푯값 + 홀자 두께', object: 'targets[타깃].layers[짜임].representative · thickness[홀자][역할]' },
  { level: 1, name: '+ 홀자 덧값', adds: '홀자마다 줄기 자리(섞임홀자)', object: 'layers[짜임].effects.medial[홀자]' },
  { level: 2, name: '+ 닿자 덧값', adds: '첫닿자 · 받침마다 칸 크기', object: 'layers[짜임].effects.initial · final[닿자]' },
  { level: 3, name: '+ 자모쌍 보정항', adds: '자모 짝마다 덧값(27칸)', object: 'layers[짜임].interaction.cells[짝]' },
]

interface SafeZoneValue { value: number; why?: string | null; roots?: number; trust?: 'ok' | 'few' | 'spread' }
type PerJamo = Record<string, Record<string, Record<string, SafeZoneValue>>>
export interface SafeZoneFloor {
  schema: 'safe-zone-floor-v1'
  /** 무엇의 가운데인가(예: 본문용 고딕 설계 뿌리 8개, 보통 굵기). */
  source: string
  targets: Record<string, Record<string, SafeZoneValue>>
  thickness: Record<string, Record<string, SafeZoneValue>>
  /** 층별 덧값. 타깃 → 짜임 → 자모. 없으면 노토 덧값. */
  medialEffects?: PerJamo
  initialEffects?: PerJamo
  finalEffects?: PerJamo
  /** 자모쌍 보정항. 타깃 → 짜임 → { pair, cells: { 'ㄱ×ㅏ': 값 } }. model.json에 있는 칸만. */
  cellTerms?: Record<string, Record<string, { pair?: string; cells: Record<string, SafeZoneValue> }>>
}
export const SAFE_ZONE_FLOOR = safeZone as SafeZoneFloor

/** 평균 값이 채운 칸 수 · 노토를 빌린 칸 수 · 그중 「왜」가 붙은 수 · 뿌리 2~4개로만 잰 칸(few) · 뿌리끼리 40u 넘게 흩어져 가운데값을 쓴 칸(spread). */
export interface AvgFloorCount { filled: number; borrowed: number; why: number; few: number; spread: number }
export type FloorCountPart = 'base' | 'medial' | 'jamo' | 'pair'
export interface FloorResult { bundle: NotoPresetModelBundle; count: AvgFloorCount; parts: Record<FloorCountPart, AvgFloorCount> }

const memo = new WeakMap<NotoPresetModelBundle, Map<string, FloorResult>>()
const zero = (): AvgFloorCount => ({ filled: 0, borrowed: 0, why: 0, few: 0, spread: 0 })

/** 층 · 출처대로 칸 묶음을 만든다. 같은 묶음 · 같은 층이면 같은 객체(그림 기억 열쇠가 안 흔들리게). */
export function floorBundleOf(bundle: NotoPresetModelBundle, level: FloorLevel, useAvg: boolean, zone: SafeZoneFloor = SAFE_ZONE_FLOOR): FloorResult {
  const key = `${level}|${useAvg}`
  const cache = zone === SAFE_ZONE_FLOOR ? (memo.get(bundle) ?? memo.set(bundle, new Map()).get(bundle)!) : null
  const hit = cache?.get(key)
  if (hit) return hit
  const parts: Record<FloorCountPart, AvgFloorCount> = { base: zero(), medial: zero(), jamo: zero(), pair: zero() }
  const take = (part: FloorCountPart, got: SafeZoneValue | undefined, fallback: number) => {
    if (!useAvg) return fallback
    if (!got || !Number.isFinite(got.value)) { parts[part].borrowed += 1; return fallback }
    parts[part].filled += 1
    if (got.why) parts[part].why += 1
    if (got.trust === 'few') parts[part].few += 1
    if (got.trust === 'spread') parts[part].spread += 1
    return got.value
  }
  const perJamo = (part: FloorCountPart, from: Record<string, number>, given: PerJamo | undefined, target: string, id: string) =>
    Object.fromEntries(Object.entries(from).map(([jamo, value]) => [jamo, take(part, given?.[target]?.[id]?.[jamo], value)]))
  const targets: NotoPresetModelBundle['model']['targets'] = {}
  for (const [target, { layers }] of Object.entries(bundle.model.targets)) {
    targets[target] = { layers: Object.fromEntries(Object.entries(layers).map(([id, layer]) => {
      const effects = {
        medial: level >= 1 ? perJamo('medial', layer.effects.medial, zone.medialEffects, target, id) : {},
        initial: level >= 2 ? perJamo('jamo', layer.effects.initial, zone.initialEffects, target, id) : {},
        final: level >= 2 ? perJamo('jamo', layer.effects.final, zone.finalEffects, target, id) : {},
      }
      const given = zone.cellTerms?.[target]?.[id]
      const interaction = !layer.interaction ? layer.interaction : level < 3 ? { ...layer.interaction, applied: false }
        : { ...layer.interaction, cells: layer.interaction.applied ? layer.interaction.cells?.map((entry) => ({ ...entry, term: take('pair', given?.cells[entry.cell.join('×')], entry.term) })) : layer.interaction.cells }
      return [id, { ...layer, representative: take('base', zone.targets[target]?.[id], layer.representative), effects, interaction }]
    })) }
  }
  const thickness: NotoPresetModelBundle['thickness'] = {}
  for (const [medial, roles] of Object.entries(bundle.thickness)) {
    thickness[medial] = Object.fromEntries(Object.entries(roles).map(([role, value]) => [role, typeof value === 'number' ? take('base', zone.thickness[medial]?.[role], value) : value]))
  }
  const count = (Object.values(parts) as AvgFloorCount[]).reduce((sum, part) => ({ filled: sum.filled + part.filled, borrowed: sum.borrowed + part.borrowed, why: sum.why + part.why, few: sum.few + part.few, spread: sum.spread + part.spread }), zero())
  const made: FloorResult = { bundle: { ...bundle, model: { ...bundle.model, targets }, thickness } as NotoPresetModelBundle, count, parts }
  cache?.set(key, made)
  return made
}

/** 1층(민짜 칸), 노토 값. */
export const flatFloorOf = (bundle: NotoPresetModelBundle): NotoPresetModelBundle => floorBundleOf(bundle, 1, false).bundle
/** 평균 칸(3층, 평균 값). */
export const avgFloorOf = (bundle: NotoPresetModelBundle, zone: SafeZoneFloor = SAFE_ZONE_FLOOR): FloorResult => floorBundleOf(bundle, 3, true, zone)

/**
 * 2′ 층(하니무스 2026-11-29 승인, 거북이 무게중심 공식): 2층에서 ㅏ 짜임(right) 첫닿자 오른쪽 면만 공식 자리로 바꾼다.
 * 틈 = max(바닥 홑 8 · 쌍 5.5, 40.6 − 모양값)(글자 높이 %), ㄷ·ㅌ·ㄹ은 짧은 획 기준. 자리 = 기둥 왼쪽 면 − 틈.
 * 임시: 기둥 자리는 노토 모델 예측, 공식 틈은 본문 고딕 평균(노토보다 넓음). ㅏ만 맞춰 봤고, 같은 덧값을 쓰는 ㅐ · ㅑ · ㅓ 칸도 같이 움직인다.
 */
export interface FormulaFace { value: number; why: string; diff: number }
export const FORMULA_RIGHT = formulaRight as { source: string; target: string; context: string; faces: Record<string, FormulaFace> }
export const formulaOf = (list: readonly string[]): boolean => list.includes(FORMULA_SWITCH)
export const withFormula = (list: readonly string[], useAvg: boolean): string[] => [...withFloorLevel(list, 2, useAvg), FORMULA_SWITCH]

const formulaMemo = new WeakMap<NotoPresetModelBundle, Map<boolean, NotoPresetModelBundle>>()
export function formulaBundleOf(bundle: NotoPresetModelBundle, useAvg: boolean): NotoPresetModelBundle {
  const cache = formulaMemo.get(bundle) ?? formulaMemo.set(bundle, new Map()).get(bundle)!
  const hit = cache.get(useAvg)
  if (hit) return hit
  const base = floorBundleOf(bundle, 2, useAvg).bundle
  const { target, context, faces } = FORMULA_RIGHT
  const layer = base.model.targets[target]?.layers[context]
  if (!layer) return base
  const initial = { ...layer.effects.initial }
  for (const [jamo, face] of Object.entries(faces)) initial[jamo] = face.value - layer.representative
  const targets = { ...base.model.targets, [target]: { layers: { ...base.model.targets[target].layers, [context]: { ...layer, effects: { ...layer.effects, initial } } } } }
  const made = { ...base, model: { ...base.model, targets } } as NotoPresetModelBundle
  cache.set(useAvg, made)
  return made
}

/** 평균 칸에서 뿌리끼리 크게 갈려 가운데값을 쓴 칸(trust spread) 가운데 이 글자가 쓰는 칸(하니무스 2026-11-29 「추천대로」: 값은 그대로, 걸린 글자만 표시). */
export interface SpreadCell { target: string; part: string; value: number }
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
const PART_NAME: Record<string, string> = { targets: '짜임 대푯값', initialEffects: '첫닿자 덧값', medialEffects: '홀자 덧값', finalEffects: '받침 덧값', cellTerms: '자모쌍 보정항' }
export function spreadCellsOf(char: string, zone: SafeZoneFloor = SAFE_ZONE_FLOOR): SpreadCell[] {
  const code = char.charCodeAt(0) - 0xac00
  if (!(code >= 0 && code < 11172)) return []
  const jamo = { initial: CHO[Math.floor(code / 588)], medial: JUNG[Math.floor((code % 588) / 28)], final: code % 28 ? JONG[code % 28] : '' }
  const layer = (jamo.medial && 'ㅘㅙㅚㅝㅞㅟㅢ'.includes(jamo.medial) ? 'mixed' : 'ㅗㅛㅜㅠㅡ'.includes(jamo.medial) ? 'bottom' : 'right') + (jamo.final ? '-final' : '')
  const out: SpreadCell[] = []
  const hit = (part: string, target: string, got: SafeZoneValue | undefined) => { if (got?.trust === 'spread') out.push({ target, part: PART_NAME[part], value: got.value }) }
  for (const [target, layers] of Object.entries(zone.targets)) hit('targets', target, layers[layer])
  for (const [part, key] of [['initialEffects', 'initial'], ['medialEffects', 'medial'], ['finalEffects', 'final']] as const) {
    if (!jamo[key]) continue
    for (const [target, layers] of Object.entries(zone[part] ?? {})) hit(part, target, layers[layer]?.[jamo[key]])
  }
  for (const [target, layers] of Object.entries(zone.cellTerms ?? {})) {
    const term = layers[layer]
    if (!term) continue
    if (!term.pair) continue
    const [a, b] = term.pair.split('×') as (keyof typeof jamo)[]
    if (jamo[a] && jamo[b]) hit('cellTerms', target, term.cells[`${jamo[a]}×${jamo[b]}`])
  }
  return out
}
