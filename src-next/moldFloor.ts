import type { NotoPresetModelBundle } from './notoPreset'
import safeZone from './safeZoneFloor.json'

/**
 * 사다리 바닥 고르기(하니무스 2026-11-29 「민짜 칸 0번 + 노토 칸 견주기」).
 *
 * 칸 값 = 짜임 대푯값 + 자소별 덧값(노토에서 잼) + 자모쌍 셀 보정항(노토에서 잼). 뒤의 둘은 노토 디자이너가 글자마다 맞춘 자리라
 * 그대로 두면 「보정 없음」에도 노토의 시각 보정이 깔린다. `notoJamo`를 끄면 닿자별 덧값과 셀 보정항을 0으로 둔 「민짜 칸」에서 그린다.
 * 홀자별 덧값(섞임홀자마다 다른 줄기 자리)은 남긴다 — 노토에서 잰 값이지만 빼면 글자가 부서진다.
 * 짜임 대푯값은 아직 노토 값이다(여러 폰트 패밀리 값으로 바꾸는 건 다음 일).
 */
export const FLOOR_SWITCH = 'notoJamo'

const flat = new WeakMap<NotoPresetModelBundle, NotoPresetModelBundle>()

/** 자소별 덧값 · 셀 보정항을 뺀 묶음. 같은 묶음이면 같은 객체를 돌려준다(그림 기억 열쇠가 안 흔들리게). */
export function flatFloorOf(bundle: NotoPresetModelBundle): NotoPresetModelBundle {
  const hit = flat.get(bundle)
  if (hit) return hit
  const targets: NotoPresetModelBundle['model']['targets'] = {}
  for (const [target, { layers }] of Object.entries(bundle.model.targets)) {
    targets[target] = {
      layers: Object.fromEntries(Object.entries(layers).map(([id, layer]) => [id, {
        ...layer,
        // 홀자별 덧값은 남긴다 — ㅘ · ㅝ · ㅢ처럼 홀자마다 줄기 자리가 달라서, 빼면 섞임홀자가 닿자와 겹친다(과 · 귀). 이건 노토의 시각 보정이 아니라 홀자 모양 자리다.
        effects: { initial: {}, medial: layer.effects.medial, final: {} },
        interaction: layer.interaction ? { ...layer.interaction, applied: false } : layer.interaction,
      }])),
    }
  }
  const made = { ...bundle, model: { ...bundle.model, targets } } as NotoPresetModelBundle
  flat.set(bundle, made)
  return made
}

/**
 * 평균 칸(하니무스 2026-11-29 「기본값이 폰트 평균이면 사다리에 평균 칸 탭」). 본문용 고딕 설계 뿌리 8개의 가운데 값(뿌리마다 한 표, 노토는 그중 한 표).
 * 값은 거북이가 재서 `safeZoneFloor.json`에 넣는다 — 단위와 칸 이름은 노토 모델(`public/noto-preset/model.json`)과 같다.
 * 민짜 칸처럼 자소별 덧값 · 자모쌍 보정항은 빼고, 짜임 대푯값과 홀자 두께를 평균 값으로 바꾼다. 평균 값이 없는 칸은 노토 값을 빌린다(화면에 개수를 띄움).
 * 값마다 `why`(왜 그 값인가)를 둔다. 없으면 「임시」.
 */
export const AVG_FLOOR_SWITCH = 'avgFloor'

export type FloorKind = 'avg' | 'flat' | 'noto'
export const floorKindOf = (list: readonly string[]): FloorKind => (list.includes(AVG_FLOOR_SWITCH) ? 'avg' : list.includes(FLOOR_SWITCH) ? 'flat' : 'noto')
/** 바닥 스위치만 갈아 끼운다(셋 중 하나만 켜짐). */
export const withFloorKind = (list: readonly string[], kind: FloorKind): string[] => {
  const rest = list.filter((name) => name !== FLOOR_SWITCH && name !== AVG_FLOOR_SWITCH)
  return kind === 'avg' ? [...rest, FLOOR_SWITCH, AVG_FLOOR_SWITCH] : kind === 'flat' ? [...rest, FLOOR_SWITCH] : rest
}
export const FLOOR_NAMES: Record<FloorKind, string> = { avg: '평균 칸', flat: '민짜 칸', noto: '노토 칸' }

interface SafeZoneValue { value: number; why?: string | null }
export interface SafeZoneFloor {
  schema: 'safe-zone-floor-v1'
  /** 무엇의 가운데인가(예: 본문용 고딕 설계 뿌리 8개, 보통 굵기). */
  source: string
  targets: Record<string, Record<string, SafeZoneValue>>
  thickness: Record<string, Record<string, SafeZoneValue>>
  /** 홀자별 덧값(섞임홀자 줄기 자리). 타깃 → 짜임 → 홀자. 없으면 노토 덧값. */
  medialEffects?: Record<string, Record<string, Record<string, SafeZoneValue>>>
}
export const SAFE_ZONE_FLOOR = safeZone as SafeZoneFloor

/** 평균 칸이 채운 칸 수 · 노토를 빌린 칸 수 · 그중 「왜」가 붙은 수. */
export interface AvgFloorCount { filled: number; borrowed: number; why: number }

const avg = new WeakMap<NotoPresetModelBundle, { bundle: NotoPresetModelBundle; count: AvgFloorCount }>()

export function avgFloorOf(bundle: NotoPresetModelBundle, zone: SafeZoneFloor = SAFE_ZONE_FLOOR): { bundle: NotoPresetModelBundle; count: AvgFloorCount } {
  const hit = zone === SAFE_ZONE_FLOOR ? avg.get(bundle) : undefined
  if (hit) return hit
  const base = flatFloorOf(bundle)
  const count: AvgFloorCount = { filled: 0, borrowed: 0, why: 0 }
  const take = (got: SafeZoneValue | undefined, fallback: number) => {
    if (!got || !Number.isFinite(got.value)) { count.borrowed += 1; return fallback }
    count.filled += 1
    if (got.why) count.why += 1
    return got.value
  }
  const targets: NotoPresetModelBundle['model']['targets'] = {}
  for (const [target, { layers }] of Object.entries(base.model.targets)) {
    targets[target] = { layers: Object.fromEntries(Object.entries(layers).map(([id, layer]) => {
      const medial = Object.fromEntries(Object.entries(layer.effects.medial).map(([jamo, value]) => [jamo, take(zone.medialEffects?.[target]?.[id]?.[jamo], value)]))
      return [id, { ...layer, representative: take(zone.targets[target]?.[id], layer.representative), effects: { ...layer.effects, medial } }]
    })) }
  }
  const thickness: NotoPresetModelBundle['thickness'] = {}
  for (const [medial, roles] of Object.entries(base.thickness)) {
    thickness[medial] = Object.fromEntries(Object.entries(roles).map(([role, value]) => [role, typeof value === 'number' ? take(zone.thickness[medial]?.[role], value) : value]))
  }
  const made = { bundle: { ...base, model: { ...base.model, targets }, thickness } as NotoPresetModelBundle, count }
  if (zone === SAFE_ZONE_FLOOR) avg.set(bundle, made)
  return made
}
