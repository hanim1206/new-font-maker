/**
 * 줄기 엔진의 입력 꼴. 줄기 = 꺾임에서 꺾임까지 한 조각(줄기 사전 원리 4).
 * P1(실제 폰트 줄기 재기)이 내는 꾸러미를 그대로 받는다. 좌표는 em 0–1(y 아래로).
 */
export type StemEnd = 'head' | 'tail'

export interface OpenStem {
  closed: false
  /** 글자 안 줄기 번호. rel이 이 번호를 가리킨다 */
  n: number
  /** 자소 자리(CH0 첫닿자 · JU_H0 / JU_V0 홀자 · JO0 받침 …) */
  tag: string
  /** 줄기 사전 이름(가로줄기 · 세로줄기 · 삐침 · 내림 · 꼭지 …) */
  name: string
  /** 중심선 점(머리 → 맺음) */
  points: [number, number][]
  /** 두께 하나 */
  thickness: number
  /** 점마다 두께(P1 p23 삐침 머리 두께 ht: 꺾임 점 kn 앞은 ht, 뒤는 thickness). 없으면 모두 thickness */
  widths?: number[]
  /** 열린 끝을 중심선 끝에서 더 내민 길이(머리, 맺음) */
  cap: [number, number]
  /** 끝이 닿는 줄기 번호(이음 · 닿음). null = 열린 끝 */
  rel: { head: number | null; tail: number | null }
}

export interface RingStem {
  closed: true
  n: number
  tag: string
  name: string
  /** 닫힌 중심선(첫 점을 끝에 다시 넣지 않는다) */
  points: [number, number][]
  /** 점마다 두께(ring이 없을 때 쓴다) */
  thickness: number[]
  /** 타원 붓: 가로 두께 · 세로 두께. 있으면 이걸로 긋는다 */
  ring?: { tx: number; ty: number }
}

export type Stem = OpenStem | RingStem

export const isRingStem = (stem: Stem): stem is RingStem => stem.closed
