import spec from './moldLadder.json'

/**
 * 보정 사다리(하니무스 2026-11-29): 엔진 보정을 무보정 0번에서 한 칸씩 켜 보는 표.
 * 명세(이름 · 왜 · 필수/선택 · 그룹 · 순서)는 `moldLadder.json` 한 곳이다 — 원본은 project-files `study/correction-ladder/보정-명세.json`(고양이).
 * 그룹을 바꾸거나 순서를 옮기려면 그 JSON만 고친다. 여기 코드는 id → 엔진 스위치 이름만 안다.
 */
export interface LadderGroup { id: string; name: string; blurb: string }
export interface LadderSpec { id: string; group: string; name: string; why: string; kind: string; what: string; when: string; moves: string; best: string; code: string; switch: string; switchNote: string; title?: string; example?: string; codeName?: string }
export interface LadderItem extends LadderSpec { no: number; off: string; caution?: string; short?: string }
/** 스위치가 없던 것(명세 `missing`). 바닥은 끌 수 없고(잠금), 숨김은 사다리에서 뺀다. */
export interface LadderFloor { name: string; does: string; why: string; code: string }

/** 명세 id → 엔진이 읽는 끄기 이름(`moldOff.ts` `off`). 보정 사전 캡처의 `?off=` 이름 그대로. */
export const LADDER_SWITCH: Record<string, string> = {
  'halo-side': 'haloSide', 'halo-top': 'haloTop', 'halo-final': 'haloFinal', 'gap-floor': 'gapFloor',
  stack900: 'stack900', 'even-gap': 'evenGap', 'counter-v': 'counterV', 'counter-h': 'counterH', 'narrow-round': 'narrowRound', arm900: 'arm900',
  pattern: 'pattern', kkokji: 'kkokji', arm: 'arm', budget: 'budget',
  'final-follow': 'finalFollow', 'open-wall': 'openWall',
  // 조건부(그 조작을 할 때만 돎, 하니무스 2026-11-29 승인): 명세 `missing`의 이름 → 스위치
  '울타리': 'fence', '굽은 ㄱ 덜 굽히기': 'giyeokBend', '닿자 줄일 때 넓힘 상한': 'jamoWidenCap', '무게중심 · 첫닿자 납작 막기': 'centerChKeep',
}

/** 꺼도 "보정 없음"이 되지 않는 줄(비버 2026-11-29 주문 확인). */
const SHORT: Record<string, string> = { stack900: '끄면 옛 길(보정 없음 아님)', 'even-gap': '끄면 옛 식(보정 없음 아님)', 'open-wall': '보정이 아니라 벽' }
const CAUTION: Record<string, string> = {
  stack900: '끄면 보정 없음이 아니라 옛 길(풍선 굵기 · 쌓인 획 법칙)로 그립니다.',
  'even-gap': '끄는 것이 아니라 옛 식(기둥 두께에서 셈)으로 바꿉니다. 대비를 만졌을 때만 차이가 납니다.',
  'open-wall': '보정이 아니라 벽입니다. 끄면 탈네모를 안 써서 네모 그대로입니다(보정 사전 「끔」 그림과 같음).',
}

const KINDS = (spec as { missing_kinds?: Record<string, string[]> }).missing_kinds ?? {}
const kindOf = (name: string) => Object.entries(KINDS).find(([, names]) => names.includes(name))?.[0] ?? ''
const MISSING = (spec as { missing?: LadderFloor[] }).missing ?? []

/** 조건부 줄 묶음(명세 그룹 뒤에 붙는다). */
export const CONDITIONAL_GROUP: LadderGroup = { id: 'conditional', name: '그 조작을 할 때만', blurb: '명세에서 「그 조작을 할 때만 돎」으로 나눈 넷입니다(긋기 · 닿자 크기 · 무게중심). 재 보니 굽은 ㄱ 덜 굽히기와 울타리는 기본값에서도 고 · 과 · 코 같은 글자를 바꿉니다(2026-11-29 비버 잼).' }
const conditional: LadderSpec[] = MISSING.filter((item) => kindOf(item.name).startsWith('조건부') && LADDER_SWITCH[item.name]).map((item) => ({
  id: item.name, group: CONDITIONAL_GROUP.id, name: item.name, title: item.name, why: item.does, kind: '조건부', what: item.does, when: item.why, moves: '', best: '', code: item.code, switch: 'none', switchNote: '',
}))

export const LADDER_GROUPS: readonly LadderGroup[] = [...spec.groups, CONDITIONAL_GROUP]
/** 사다리 번호는 명세 JSON의 그룹 순서 → 그 안의 줄 순서, 그다음 조건부. */
export const LADDER: readonly LadderItem[] = [...spec.groups.flatMap((group) => (spec.items as LadderSpec[]).filter((item) => item.group === group.id)), ...conditional]
  .filter((item) => LADDER_SWITCH[item.id])
  .map((item, at) => ({ ...item, no: at + 1, off: LADDER_SWITCH[item.id], ...(CAUTION[item.id] ? { caution: CAUTION[item.id], short: SHORT[item.id] } : {}) }))

/** 항상 켜진 바닥(끌 수 없음, 회색 잠금으로 보이기만). 숨김(붓촉)은 뺀다. */
export const LADDER_FLOORS: readonly LadderFloor[] = MISSING.filter((item) => kindOf(item.name).startsWith('바닥'))

export const ALL_OFF: readonly string[] = LADDER.map((item) => item.off)

/** 한 칸 올리기: 꺼진 줄 가운데 번호가 가장 앞인 것을 켠다. */
export function stepUp(offList: readonly string[]): string[] {
  const next = LADDER.find((item) => offList.includes(item.off))
  return next ? offList.filter((name) => name !== next.off) : [...offList]
}
/** 한 칸 내리기: 켜진 줄 가운데 번호가 가장 뒤인 것을 끈다. */
export function stepDown(offList: readonly string[]): string[] {
  const last = [...LADDER].reverse().find((item) => !offList.includes(item.off))
  return last ? [...offList, last.off] : [...offList]
}
export function toggled(offList: readonly string[], name: string): string[] {
  return offList.includes(name) ? offList.filter((item) => item !== name) : [...offList, name]
}
