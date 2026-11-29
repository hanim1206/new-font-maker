import type { NotoPresetModelBundle } from './notoPreset'

/**
 * 사다리 바닥 고르기(하니무스 2026-11-29 「민짜 칸 0번 + 노토 칸 견주기」).
 *
 * 칸 값 = 짜임 대푯값 + 자소별 덧값(노토에서 잼) + 자모쌍 셀 보정항(노토에서 잼). 뒤의 둘은 노토 디자이너가 글자마다 맞춘 자리라
 * 그대로 두면 「보정 없음」에도 노토의 시각 보정이 깔린다. `notoJamo`를 끄면 둘을 0으로 둔 「민짜 칸」에서 그린다.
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
        effects: { initial: {}, medial: {}, final: {} },
        interaction: layer.interaction ? { ...layer.interaction, applied: false } : layer.interaction,
      }])),
    }
  }
  const made = { ...bundle, model: { ...bundle.model, targets } } as NotoPresetModelBundle
  flat.set(bundle, made)
  return made
}
