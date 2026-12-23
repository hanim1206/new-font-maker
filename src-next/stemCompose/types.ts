/**
 * 세우기 = 글자 코드 → 줄기 목록. 줄기 엔진(stemEngine)은 받은 줄기를 그리기만 하고, 여기서 자리 · 크기 · 굵기를 정한다.
 * 둘로 나눈다: 규칙(rules.ts, 어느 폰트에나) + 폰트 꼴(arko.ts 같은 파일, 폰트마다).
 * 단위는 폰트 꼴 파일의 칸(아르코 = 글자 높이 362), 원점은 글자 잉크 왼쪽 위, y 아래로.
 */
export type Pt = [number, number]

/** 줄기 하나(폰트 꼴 칸). 열린 줄기는 끝이 반듯하고 점 끝 = 잉크 끝 */
export interface Stroke {
  name: string
  points: Pt[]
  widths: number[]
  closed: boolean
}

/** 자소를 칸(w × h)에 그릴 때 받는 굵기: 가로획 t · 세로획 v */
export interface Pen {
  t: number
  v: number
  /** 막힌 속공간 최소 높이. null이면 규칙이 안 걸리는 글자 */
  counter: number | null
}

export interface JamoForm {
  /** 가로획 줄 수(세로로 쌓이는 가로획. 세로획은 안 셈, 꼭지 같은 짧은 것은 절반) */
  rows: number
  /** 가로획 사이 속 틈 수 */
  gaps: number
  /** 막힌 속공간이 있는 자소: 최소 속공간을 따로 떼고 남는 속 틈 수. 없으면 막힌 속공간이 없음 */
  closed?: number
  /** 속 틈 수는 그대로지만 막힌 속공간 규칙을 켜는 겹받침(ㄻ ㄼ) */
  counterRule?: boolean
  /** 아래가 트였나(짧은기둥이 속으로 들어갈 수 있음) */
  open?: boolean
  /** 옆이 움푹해 받침 없는 ㅔ의 곁줄기가 속으로 들어가나(원본 페) */
  sideNook?: boolean
  draw: (w: number, h: number, pen: Pen) => Stroke[]
}

export interface ComposeValues {
  height: number
  /** 세로획(가로획도 이보다 굵지 않음) · 너비가 끝까지 찬 글자의 세로획 */
  stem: number
  stemNarrow: number
  /** 넉넉할 때 틈(자소 사이 = 자소 안) */
  gap: number
  /** 빽빽할 때: 자소 사이 · 자소 안 · 트인 닿자와 홀자 사이 · 붙인 짧은기둥이 보이는 높이 */
  gapTight: number
  gapInner: number
  gapOpen: number
  pillarShow: number
  /** 막힌 속공간 최소 높이 */
  counter: number
  /** 글자 너비 종류 · 이 너비를 넘으면 세로획도 가늘게 */
  widths: readonly number[]
  narrowOver: number
  /** 가로홀자 글자 너비 · 세로홀자 앞 첫닿자 너비 · 받침이 있을 때 더하는 너비 */
  wideWidth: number
  choWidth: number
  choWidthFinalExtra: number
  /** 곁줄기 길이 */
  branch: number
}

export interface FontForms {
  name: string
  values: ComposeValues
  cho: Readonly<Record<string, JamoForm>>
  jong: Readonly<Record<string, JamoForm>>
  /** 세로홀자 앞에서 더 넓은 첫닿자 · 받침이 이보다 좁으면 글자를 넓힘 */
  choWidths: Readonly<Record<string, number>>
  jongNeeds: Readonly<Record<string, number>>
  /** 속공간 규칙이 걸린 겹받침의 필요한 너비 */
  jongNeedsClosed: Readonly<Record<string, number>>
  /** 두 기둥이 이어진 세로홀자(ㅔ ㅖ ㅞ)의 두 기둥 */
  joinedPosts: (x: number, h: number, v: number, gap: number) => Stroke[]
}

export interface Composed {
  char: string
  strokes: { tag: string; stroke: Stroke }[]
  /** 가로획 굵기 · 세로획 굵기 · 글자 너비(종류) */
  t: number
  v: number
  width: number
}
