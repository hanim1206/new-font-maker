import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, Info, Lock } from 'lucide-react'
import { Badge } from './components/ui/badge'
import { Checkbox } from './components/ui/checkbox'
import { Button } from './components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './components/ui/dialog'
import { Input } from './components/ui/input'
import { Pressable } from './components/ui/pressable'
import { Switch } from './components/ui/switch'
import { ALL_OFF, LADDER, LADDER_FLOORS, LADDER_GROUPS, toggled, type LadderFloor, type LadderItem } from './moldLadder'
import { boardOff, keyOf, setOff, useBoardOff } from './moldOff'
import { FLOOR_LAYERS, FLOOR_NAMES, SAFE_ZONE_FLOOR, floorAvgOf, floorBundleOf, floorKindOf, FORMULA_RIGHT, formulaOf, withFormula, floorLevelOf, withFloorKind, withFloorLevel, type FloorLevel } from './moldFloor'
import { useNotoModel } from './notoModel'
import styles from './MoldLabPage.module.css'

/**
 * 보정 사다리 패널(하니무스 2026-11-29, 문지르기 판 아래 접이식). 목업 없이 진행(하니무스 승인).
 * - 줄 = 번호 · 이름 · 목적(왜) · 필수/선택 · 이 글자에 바뀐 몫 · 켜짐. 이름을 누르면 보정 사전 내용이 열린다.
 * - 스위치는 판 전체(문지르기 판 글자 모두)에 먹는다. 0번 = 전부 끔, 한 칸 올리기 = 다음 번호 켜기.
 * - 고른 글자: 0번 · 지금 · 차이(파랑 = 켠 보정이 늘린 곳, 빨강 = 줄인 곳).
 * 범위 안/밖(range)은 다음 단계라 여기 없다.
 */

/** 차이 그림 한 변(px). 글자는 `GLYPH`px로 그려 가운데에 둔다. */
const N = 120
const GLYPH = 84
/** 보이는 비교 글자 크기(폰 한 줄에 셋). */
const SHOWN = 64

type Render = (char: string, size: number, offs: string) => ReactNode

/** 숨긴 자리에 글자를 그리고 잉크를 N × N 비트로 읽는다(SVG를 그림으로 바꿔 캔버스에 찍는다). */
function Probe({ char, offs, render, onBits }: { char: string; offs: string; render: Render; onBits: (bits: Uint8Array) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const node = useMemo(() => render(char, GLYPH, offs), [render, char, offs])
  useEffect(() => {
    let alive = true
    const box = ref.current
    if (!box) return
    const id = requestAnimationFrame(() => { void inkBits(box).then((bits) => { if (alive) onBits(bits) }) })
    return () => { alive = false; cancelAnimationFrame(id) }
  }, [node, onBits])
  return <div ref={ref} className={styles.ladderProbe} aria-hidden="true">{node}</div>
}

async function inkBits(box: HTMLElement): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = N
  const ctx = canvas.getContext('2d')!
  const at = box.getBoundingClientRect()
  for (const svg of [...box.querySelectorAll('svg')]) {
    const rect = svg.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', String(rect.width))
    clone.setAttribute('height', String(rect.height))
    // 색은 무엇이든 잉크 하나로(검정). 투명 · 없음은 그대로.
    for (const el of [...clone.querySelectorAll('*')]) for (const attr of ['fill', 'stroke']) {
      const v = el.getAttribute(attr)
      if (v && v !== 'none' && v !== 'transparent') el.setAttribute(attr, '#000')
    }
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }))
    try {
      const img = new Image()
      await new Promise<void>((done, fail) => { img.onload = () => done(); img.onerror = () => fail(new Error('svg')); img.src = url })
      ctx.drawImage(img, rect.left - at.left, rect.top - at.top, rect.width, rect.height)
    } catch { /* 못 읽은 층은 건너뛴다 */ } finally { URL.revokeObjectURL(url) }
  }
  const data = ctx.getImageData(0, 0, N, N).data
  const bits = new Uint8Array(N * N)
  for (let i = 0; i < bits.length; i++) bits[i] = data[i * 4 + 3] > 127 ? 1 : 0
  return bits
}

/** 바뀐 몫 = 한쪽에만 있는 잉크 ÷ 둘 중 한쪽이라도 있는 잉크. */
function changedShare(a: Uint8Array, b: Uint8Array): number {
  let diff = 0, union = 0
  for (let i = 0; i < a.length; i++) { if (a[i] || b[i]) union++; if (a[i] !== b[i]) diff++ }
  return union ? diff / union : 0
}

function DiffCanvas({ before, after }: { before?: Uint8Array; after?: Uint8Array }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !before || !after) return
    const ctx = canvas.getContext('2d')!
    const css = getComputedStyle(canvas)
    const rgb = (name: string) => css.getPropertyValue(name).trim().split(/\s+/).map(Number)
    const ink = rgb('--color-foreground'), grew = rgb('--color-primary'), shrank = rgb('--color-destructive')
    const img = ctx.createImageData(N, N)
    for (let i = 0; i < N * N; i++) {
      const c = before[i] && after[i] ? ink : after[i] ? grew : before[i] ? shrank : null
      if (!c) continue
      img.data.set([c[0], c[1], c[2], before[i] && after[i] ? 70 : 255], i * 4)
    }
    ctx.putImageData(img, 0, 0)
  }, [before, after])
  return <canvas ref={ref} width={N} height={N} className={styles.ladderDiff} data-testid="ladder-diff" />
}

/** 넓은 화면이면 사다리를 판 오른쪽 칸에 늘 펼친다(CSS와 같은 900px). */
const WIDE = '(min-width: 900px)'
function useWide(): boolean {
  return useSyncExternalStore((fn) => { const m = window.matchMedia(WIDE); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) }, () => window.matchMedia(WIDE).matches, () => false)
}

export function MoldLadderPanel({ render, renderBoxes, char, setChar }: { render: Render; renderBoxes: (char: string, size: number, offs: string, before?: string) => ReactNode; char: string; setChar: (char: string) => void }) {
  const wide = useWide()
  const [folded, setOpen] = useState(false)
  const open = wide || folded
  // 입력칸은 한글 조합 중(ㄱ → 가 → 각)에도 자유롭게 쓰고, 완성 글자가 나오면 그 마지막 글자로 바꾼다.
  const [draft, setDraft] = useState<string | null>(null)
  // 이 글자에서 뒤집어도 그림이 안 바뀌는 줄은 회색으로 비활성(하니무스 2026-11-29 "해당하는 글자 관련된 조건만 액티브" · "접지말고 비활").
  const [info, setInfo] = useState<{ title: string; sub: string; rows: [string, string][] } | null>(null)
  const openItem = (item: LadderItem) => {
    const group = LADDER_GROUPS.find((g) => g.id === item.group)
    const rows: [string, string][] = [['이름', item.codeName ?? item.name], ['무엇을 하나', item.what], ['언제 도나', item.when], ['무엇을 움직이나', item.moves], ['잘 보이는 글자', item.best || item.example || ''], ['끄면', item.caution ?? ''], ['그룹', group ? `${group.name} — ${group.blurb}` : ''], ['코드', item.code.replace(/`/g, '')]]
    setInfo({ title: `${item.no}. ${item.title ?? item.name} · ${item.kind}`, sub: item.why, rows: rows.filter(([, v]) => v) })
  }
  const openFloor = (item: LadderFloor) => setInfo({ title: `${item.name} · 항상 켜진 바닥`, sub: item.does, rows: [['왜 끌 수 없나', item.why], ['코드', item.code.replace(/`/g, '')]] })
  const board = useBoardOff()
  const offList = board ? board.split(',') : []
  const onCount = LADDER.filter((item) => !offList.includes(item.off)).length
  // 바닥 층과 값 출처(`moldFloor.ts`). 바닥은 「보정 없음」에도 남는다(하니무스 2026-11-29).
  const level = floorLevelOf(offList)
  const useAvg = floorAvgOf(offList)
  const kind = floorKindOf(offList)
  const withFloor = (list: readonly string[]) => withFloorLevel(list, level, useAvg)
  const formula = level === 2 && formulaOf(offList)
  const floorName = kind ? FLOOR_NAMES[kind] : `${level}층 ${FLOOR_LAYERS[level].name}${formula ? ' → 2′ 무게중심 공식' : ''} · ${useAvg ? '평균 값' : '노토 값'}`
  const otherName = level === 3 && !useAvg ? FLOOR_NAMES.avg : FLOOR_NAMES.noto
  const zero = keyOf(withFloor(ALL_OFF))
  const otherZero = keyOf(level === 3 && !useAvg ? withFloorKind(ALL_OFF, 'avg') : withFloorKind(ALL_OFF, 'noto'))
  const { bundle } = useNotoModel()
  const floorCount = useMemo(() => (bundle && useAvg ? floorBundleOf(bundle, level, true) : null), [bundle, level, useAvg])
  // 층 쌓기(하니무스 2026-11-29 「완전 민자부터 보정완성된것까지」 「하나씩 쌓아갈때마다 칸에서 어떻게 글자가 달라지는지」): 0~3층은 보정 없이, 마지막은 3층 + 보정 전체.
  const stack = useMemo(() => [...([0, 1, 2, 3] as FloorLevel[]).map((l) => keyOf(withFloorLevel(ALL_OFF, l, useAvg))), keyOf(withFloorLevel([], 3, useAvg))], [useAvg])
  // 2′ 층(하니무스 2026-11-29 승인): ㅏ 받침 없는 글자에서 2층 닿자 덧값 대신 거북이 무게중심 공식.
  const code = char.charCodeAt(0) - 0xac00
  const initialJamo = code >= 0 && code < 11172 ? 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor(code / 588)] : ''
  const isRightA = code >= 0 && code < 11172 && Math.floor((code % 588) / 28) === 0 && code % 28 === 0
  const formulaFace = isRightA ? FORMULA_RIGHT.faces[initialJamo] : undefined
  const twoKey = keyOf(withFloorLevel(ALL_OFF, 2, useAvg)), formulaKey = keyOf(withFormula(ALL_OFF, useAvg))
  const layer2Face = useMemo(() => {
    if (!bundle || !initialJamo) return undefined
    const layer = floorBundleOf(bundle, 2, useAvg).bundle.model.targets[FORMULA_RIGHT.target]?.layers[FORMULA_RIGHT.context]
    return layer ? layer.representative + (layer.effects.initial[initialJamo] ?? 0) : undefined
  }, [bundle, useAvg, initialJamo])
  const formulaGap = useMemo(() => {
    const d = Object.values(FORMULA_RIGHT.faces).map((f) => Math.abs(f.diff))
    return { near: d.filter((x) => x <= 10).length, all: d.length, mean: d.reduce((a, b) => a + b, 0) / d.length }
  }, [])
  const stackCounts = useMemo(() => (bundle && useAvg ? ([0, 1, 2, 3] as FloorLevel[]).map((l) => floorBundleOf(bundle, 3, true).parts[(['base', 'medial', 'jamo', 'pair'] as const)[l]]) : null), [bundle, useAvg])
  // 줄마다 "그 줄만 뒤집은" 그림을 그려 지금 그림과 견준다.
  const flips = useMemo(() => LADDER.map((item) => keyOf(toggled(offList, item.off))), [board]) // eslint-disable-line react-hooks/exhaustive-deps
  const [bits, setBits] = useState<Record<string, Uint8Array>>({})
  const reporters = useMemo(() => {
    const out: Record<string, (b: Uint8Array) => void> = {}
    for (const key of new Set([board, zero, otherZero, ...stack, ...(formulaFace ? [twoKey, formulaKey] : []), ...flips])) out[key] = (b) => setBits((now) => ({ ...now, [`${char}|${key}`]: b }))
    return out
  }, [board, zero, otherZero, stack, flips, char, formulaFace, twoKey, formulaKey])
  const got = (key: string) => bits[`${char}|${key}`]
  const now = got(board)
  const set = (list: readonly string[]) => setOff(list)
  const shareOf = (item: LadderItem) => { const flip = got(flips[LADDER.indexOf(item)]); return now && flip ? changedShare(now, flip) : undefined }
  const idleOf = (item: LadderItem) => { const share = shareOf(item); return share !== undefined && share < 0.0005 }
  const idleCount = LADDER.filter(idleOf).length

  return <section className={styles.ladder} aria-label="보정 사다리" data-testid="ladder" data-open={open || undefined} data-side={wide || undefined}>
    <div className={styles.ladderBar}>
      {wide
        ? <h2 className={styles.ladderTitle} data-testid="ladder-toggle">보정 사다리 · 켬 {onCount}/{LADDER.length}</h2>
        : <Button variant="ghost" size="sm" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="ladder-toggle">
          {open ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}보정 사다리 · 켬 {onCount}/{LADDER.length}
        </Button>}
      <div className={styles.ladderSteps}>
        {/* 하니무스 2026-11-29 「전체 적용 전체 해제」 → 「체크박스나 라디오로... 버튼 말고」. 체크 = 전부 켬, 풀면 전부 끔(바닥은 지금 고른 칸 그대로). */}
        <label className={styles.ladderAll}>
          <Checkbox checked={onCount === LADDER.length} onCheckedChange={(checked) => set(withFloor(checked === true ? [] : ALL_OFF))} data-testid="ladder-all" />
          보정 전체 적용{onCount > 0 && onCount < LADDER.length ? ` (지금 ${onCount}/${LADDER.length})` : ''}
        </label>
      </div>
      <div className={styles.ladderSteps} data-testid="ladder-floor">
        <span className={styles.ladderFloorLabel}>바닥</span>
        {(['flat', 'avg', 'noto'] as const).map((to) => <Button key={to} variant="chip" size="chip-sm" onClick={() => set(withFloorKind(boardOff(), to))} aria-pressed={kind === to} data-testid={`ladder-floor-${to}`}>{FLOOR_NAMES[to]}</Button>)}
      </div>
      <p className={styles.ladderSource} data-testid="ladder-source">바닥 출처 · {floorName}: {FLOOR_LAYERS.filter((l) => l.level <= level).map((l) => l.adds).join(' + ')}. 값은 {useAvg
        ? <>{SAFE_ZONE_FLOOR.source}{floorCount && <> — {floorCount.count.filled + floorCount.count.borrowed}칸 중 평균 {floorCount.count.filled}칸(「왜」 {floorCount.count.why}칸, 나머지 임시){floorCount.count.few > 0 && <>, 뿌리 2~4개로만 잰 칸 {floorCount.count.few}</>}{floorCount.count.spread > 0 && <>, 뿌리끼리 많이 흩어져 가운데값을 쓴 칸 {floorCount.count.spread}</>}{floorCount.count.borrowed > 0 && <>, <b>{floorCount.count.borrowed}칸은 노토 값을 빌림(추출기가 다른 폰트의 ㅐ · ㅔ 안기둥 · 곁줄기를 못 잡음)</b></>}</>}.</>
        : <>노토에서 잰 값{level === 3 ? ' — 노토 디자이너의 시각 보정이 바닥에 깔려 있음' : ''}.</>}</p>
    </div>
    {open && <div className={styles.ladderBody}>
      <div className={styles.ladderCompare}>
        <label className={styles.ladderPick}>
          <span>글자</span>
          <Input value={draft ?? char} onFocus={(event) => event.currentTarget.select()} onChange={(event) => { const text = event.target.value; setDraft(text); const last = [...text].reverse().find((c) => /[가-힣]/.test(c)); if (last) setChar(last) }} onBlur={() => setDraft(null)} data-testid="ladder-char" />
          <span>판에서 글자를 톡 누르면 바뀝니다</span>
        </label>
        <figure className={styles.ladderFig}><div className={styles.ladderGlyph}>{render(char, SHOWN, zero)}</div><figcaption>보정 없음 · {floorName}</figcaption></figure>
        <figure className={styles.ladderFig}><div className={styles.ladderGlyph}>{render(char, SHOWN, board)}</div><figcaption>지금 · 켬 {onCount}</figcaption></figure>
        <figure className={styles.ladderFig}><DiffCanvas before={got(zero)} after={now} /><figcaption><span className={styles.ladderGrew}>파랑</span> 늘어난 곳 · <span className={styles.ladderShrank}>빨강</span> 줄어든 곳</figcaption></figure>
        <figure className={styles.ladderFig} data-testid="ladder-other-floor"><div className={styles.ladderGlyph}>{render(char, SHOWN, otherZero)}</div><figcaption>견주기 · {otherName}, 보정 없음</figcaption></figure>
      </div>
      <div className={styles.ladderStack} data-testid="ladder-stack">
        <div className={styles.ladderStackBar}>
          <h3 className={styles.ladderGroupName}>층 쌓기 · 완전 민짜에서 보정 완성까지</h3>
          <span className={styles.ladderFloorLabel}>값</span>
          {([false, true] as const).map((a) => <Button key={String(a)} variant="chip" size="chip-sm" onClick={() => set(withFloorLevel(boardOff(), level, a))} aria-pressed={useAvg === a} data-testid={`ladder-stack-${a ? 'avg' : 'noto'}`}>{a ? '평균 값' : '노토 값'}</Button>)}
        </div>
        <div className={styles.ladderStackRow}>
          {stack.map((key, at) => {
            const layer = FLOOR_LAYERS[at]
            const before = at > 0 ? got(stack[at - 1]) : undefined, after = got(key)
            const share = before && after ? changedShare(before, after) : undefined
            const counted = layer && stackCounts ? stackCounts[at] : null
            const pick = () => set(at < 4 ? withFloorLevel(ALL_OFF, at as FloorLevel, useAvg) : withFloorLevel([], 3, useAvg))
            const on = at < 4 ? board === key : board === key
            return <figure key={key} className={styles.ladderStackFig} data-on={on || undefined} data-testid={`ladder-stack-${at}`}>
              <Pressable className={styles.ladderStackPick} onClick={pick} aria-label={`${at}층 고르기`}>
                <div className={styles.ladderGlyph}>{render(char, SHOWN, key)}</div>
                <div className={styles.ladderStackDiff}>{at < 4 ? renderBoxes(char, 64, key, at > 0 ? stack[at - 1] : undefined) : <DiffCanvas before={before} after={after} />}</div>
              </Pressable>
              <figcaption>
                <b>{at}. {layer ? layer.name : '+ 보정 전체'}</b>
                <span>{layer ? layer.adds : `엔진 보정 ${LADDER.length}개(사다리 줄) · 이 글자엔 ${LADDER.length - idleCount}개가 돎`}</span>
                {layer && <code>{layer.object}</code>}
                {at > 0 && <span>{share === undefined ? '…' : share < 0.0005 ? '이 글자엔 안 바뀜' : `앞 층보다 ${(share * 100).toFixed(1)}% 바뀜`}</span>}
                {counted && <span>평균 {counted.filled}{counted.borrowed ? ` · 노토 빌림 ${counted.borrowed}` : ''}{counted.few + counted.spread ? ` · 덜 믿을 칸 ${counted.few + counted.spread}` : ''}{counted.why ? ` · 왜 ${counted.why}` : ''}</span>}
                {!useAvg && layer && <span>노토 값</span>}
              </figcaption>
            </figure>
          })}
        </div>
        <p className={styles.ladderNote}>위는 그 층의 글자, 아래는 그 층의 칸 — 주황 첫닿자 · 연두 홀자 · 보라 받침, 점선은 앞 층의 칸. 4층은 보정이 칸 안 획까지 옮겨서 앞 층과 겹친 그림(<span className={styles.ladderGrew}>파랑</span> 늘어난 곳 · <span className={styles.ladderShrank}>빨강</span> 줄어든 곳). 그림을 누르면 판이 그 층으로 바뀝니다. 0층은 섞임홀자(과 · 귀)가 부서지는 게 정상입니다 — 홀자 덧값이 줄기 자리를 잡아 줍니다.</p>
      </div>
      <div className={styles.ladderStack} data-testid="ladder-formula">
        <h3 className={styles.ladderGroupName}>2′ 닿자 덧값 대신 무게중심 공식 · ㅏ 받침 없는 글자 · 임시</h3>
        {formulaFace ? <div className={styles.ladderFormulaRow}>
          {[{ key: twoKey, name: `2. 닿자 덧값(${useAvg ? '평균' : '노토'} 상수)` }, { key: formulaKey, name: '2′. 무게중심 공식' }].map(({ key, name }) =>
            <figure key={key} className={styles.ladderStackFig} data-on={board === key || undefined} data-testid={key === formulaKey ? 'ladder-formula-on' : 'ladder-formula-two'}>
              <Pressable className={styles.ladderStackPick} onClick={() => set(key === formulaKey ? withFormula(ALL_OFF, useAvg) : withFloorLevel(ALL_OFF, 2, useAvg))} aria-label={`${name} 고르기`}>
                <div className={styles.ladderGlyph}>{render(char, SHOWN, key)}</div>
              </Pressable>
              <figcaption><b>{name}</b></figcaption>
            </figure>)}
          <figure className={styles.ladderStackFig}>
            <div className={styles.ladderStackPick}><DiffCanvas before={got(twoKey)} after={got(formulaKey)} /></div>
            <figcaption>
              <b>2 → 2′</b>
              <span>{(() => { const a = got(twoKey), b = got(formulaKey); return a && b ? `${(changedShare(a, b) * 100).toFixed(1)}% 바뀜` : '…' })()}</span>
              <span>{initialJamo} 오른쪽 면 상수 {layer2Face?.toFixed(0) ?? '…'}u → 공식 {formulaFace.value.toFixed(0)}u ({layer2Face === undefined ? '' : `${formulaFace.value - layer2Face > 0 ? '+' : ''}${(formulaFace.value - layer2Face).toFixed(0)}u`})</span>
              <span>{formulaFace.why}</span>
            </figcaption>
          </figure>
        </div> : <p className={styles.ladderNote}>「{char}」은 ㅏ 받침 없는 글자가 아니라 공식 칸을 안 그립니다. 가 · 까 · 나 · 다 … 하 중 하나를 넣어 보세요.</p>}
        <p className={styles.ladderNote}>공식은 ㅏ 짜임 첫닿자 오른쪽 면(initial.roleFaces.right)만 바꿉니다. 틈 = max(바닥 홑 8 · 쌍 5.5, 40.6 − 모양값), 글자 높이 %. ㄷ · ㅌ · ㄹ은 짧은 획 기준. 닿자 19개 중 {formulaGap.near}개가 노토 상수와 10u 안쪽, 평균 차이 {formulaGap.mean.toFixed(0)}u. 크게 다른 ㄸ · ㅃ · ㅍ · ㄱ · ㅆ이 공식 탓인지 면 잡는 법 탓인지는 아직 못 가름(거북이, 가설). 기둥 자리는 노토 모델 예측, 공식 틈은 본문 고딕 평균이라 노토보다 넓음.</p>
      </div>
      <div className={styles.ladderFilter}>
        <span>{char} 에 도는 보정 {LADDER.length - idleCount}개</span>
        {idleCount > 0 && <span>이 글자엔 안 도는 {idleCount}개는 숨김</span>}
      </div>
      {LADDER_GROUPS.map((group) => {
        // 이 글자에서 안 도는 줄은 숨긴다(하니무스 2026-11-29 "안보이게 해도 될듯. disabled말고").
        const items = LADDER.filter((item) => item.group === group.id && !idleOf(item))
        if (!items.length) return null
        return <div key={group.id} className={styles.ladderGroup}>
          <h3 className={styles.ladderGroupName}>{group.name}</h3>
          {items.map((item) => {
            const on = !offList.includes(item.off)
            const share = shareOf(item)
            return <div key={item.id} className={styles.ladderRow} data-on={on || undefined} data-testid={`ladder-row-${item.off}`}>
              <span className={styles.ladderNo}>{item.no}</span>
              <Pressable className={styles.ladderText} onClick={() => openItem(item)} aria-label={`${item.title ?? item.name} 설명 열기`} data-testid={`ladder-info-${item.off}`}>
                <span className={styles.ladderName}>{item.title ?? item.name}{item.example && <span className={styles.ladderExample}>{item.example}</span>}<Info aria-hidden="true" className={styles.ladderInfoIcon} /></span>
                <span className={styles.ladderWhy}>{item.why}</span>
                {item.short && <span className={styles.ladderCaution}>⚠ {item.short}</span>}
              </Pressable>
              <Badge variant={item.kind === '필수' ? 'default' : 'muted'}>{item.kind}</Badge>
              <Badge variant="muted" title="이 글자에서 이 줄을 뒤집으면 바뀌는 잉크 몫" data-testid={`ladder-share-${item.off}`}>{share === undefined ? '…' : share < 0.0005 ? '이 글자엔 안 돎' : `${(share * 100).toFixed(1)}%`}</Badge>
              <Switch checked={on} onCheckedChange={() => set(toggled(boardOff(), item.off))} aria-label={`${item.name} ${on ? '끄기' : '켜기'}`} data-testid={`ladder-switch-${item.off}`} />
            </div>
          })}
        </div>
      })}
      <div className={styles.ladderGroup} data-testid="ladder-floors">
        <h3 className={styles.ladderGroupName}>항상 켜진 바닥 · 끌 수 없음</h3>
        {LADDER_FLOORS.map((item) => <div key={item.name} className={styles.ladderRow} data-floor="true">
          <span className={styles.ladderNo}><Lock aria-hidden="true" className={styles.ladderInfoIcon} /></span>
          <Pressable className={styles.ladderText} onClick={() => openFloor(item)} aria-label={`${item.name} 설명 열기`}>
            <span className={styles.ladderName}>{item.name}<Info aria-hidden="true" className={styles.ladderInfoIcon} /></span>
            <span className={styles.ladderWhy}>{item.does}</span>
          </Pressable>
          <Badge variant="muted">바닥</Badge>
          <span />
          <Switch checked disabled aria-label={`${item.name} 항상 켜짐`} />
        </div>)}
      </div>
      <p className={styles.ladderNote}>전체 해제는 보정을 모두 끈 그림이지만 바닥은 남습니다. 노토 칸 바닥에는 노토가 글자마다 맞춘 자리가 들어 있어, 그 위에 보정을 켜면 같은 보정을 두 번 하는 셈이 되기 쉽습니다. ⚠ 표시 셋은 꺼도 옛 길로 돌아갈 뿐 보정이 없어지지 않습니다. 필수 · 선택과 목적 한 줄은 아직 짐작입니다. 범위 안/밖 판정은 다음 단계입니다.</p>
      <div className={styles.ladderProbes}>
        {Object.entries(reporters).map(([key, onBits]) => <Probe key={`${char}|${key}`} char={char} offs={key} render={render} onBits={onBits} />)}
      </div>
    </div>}
    <Dialog open={!!info} onOpenChange={(next) => { if (!next) setInfo(null) }}>
      <DialogContent data-testid="ladder-dialog">
        {info && <>
          <DialogHeader>
            <DialogTitle>{info.title}</DialogTitle>
            <DialogDescription>{info.sub}</DialogDescription>
          </DialogHeader>
          <dl className={styles.ladderSpec}>
            {info.rows.map(([label, value]) => <div key={label} className={styles.ladderSpecRow}><dt>{label}</dt><dd className={label === '코드' ? styles.ladderCode : undefined}>{value}</dd></div>)}
          </dl>
        </>}
      </DialogContent>
    </Dialog>
  </section>
}
