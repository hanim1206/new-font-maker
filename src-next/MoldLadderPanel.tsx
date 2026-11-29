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
import { FLOOR_NAMES, SAFE_ZONE_FLOOR, avgFloorOf, floorKindOf, withFloorKind, type FloorKind } from './moldFloor'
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

export function MoldLadderPanel({ render, char, setChar }: { render: Render; char: string; setChar: (char: string) => void }) {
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
  // 바닥: 평균 칸(본문 고딕 평균) / 민짜 칸(노토 자소별 덧값을 뺌, 견주기용) / 노토 칸(지금까지의 바닥). 바닥은 「보정 없음」에도 남는다(하니무스 2026-11-29).
  const kind = floorKindOf(offList)
  const withFloor = (list: readonly string[], to: FloorKind = kind) => withFloorKind(list, to)
  const otherKind: FloorKind = kind === 'noto' ? 'avg' : 'noto'
  const zero = keyOf(withFloor(ALL_OFF))
  const otherZero = keyOf(withFloor(ALL_OFF, otherKind))
  const { bundle } = useNotoModel()
  const avgCount = useMemo(() => (bundle ? avgFloorOf(bundle).count : null), [bundle])
  // 줄마다 "그 줄만 뒤집은" 그림을 그려 지금 그림과 견준다.
  const flips = useMemo(() => LADDER.map((item) => keyOf(toggled(offList, item.off))), [board]) // eslint-disable-line react-hooks/exhaustive-deps
  const [bits, setBits] = useState<Record<string, Uint8Array>>({})
  const reporters = useMemo(() => {
    const out: Record<string, (b: Uint8Array) => void> = {}
    for (const key of new Set([board, zero, otherZero, ...flips])) out[key] = (b) => setBits((now) => ({ ...now, [`${char}|${key}`]: b }))
    return out
  }, [board, zero, otherZero, flips, char])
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
        {(['flat', 'avg', 'noto'] as const).map((to) => <Button key={to} variant="chip" size="chip-sm" onClick={() => set(withFloor(boardOff(), to))} aria-pressed={kind === to} data-testid={`ladder-floor-${to}`}>{FLOOR_NAMES[to]}</Button>)}
      </div>
      <p className={styles.ladderSource} data-testid="ladder-source">바닥 출처 · {kind === 'avg'
        ? <>평균 칸 = {SAFE_ZONE_FLOOR.source}. {avgCount ? <>칸 {avgCount.filled + avgCount.borrowed}개 중 평균 값 {avgCount.filled}개(그중 「왜」 붙은 것 {avgCount.why}개, 나머지는 임시){avgCount.borrowed > 0 && <>, <b>{avgCount.borrowed}개는 아직 노토 값을 빌림</b></>}.</> : '불러오는 중.'} 닿자마다 덧값과 자모쌍 보정항은 뺐음. 홀자마다 덧값(섞임홀자 줄기 자리)도 평균 값(없는 칸은 노토).</>
        : <>짜임마다 대푯값 하나는 노토에서 잰 값. 닿자마다 덧값과 자모쌍 보정항은 {kind === 'flat' ? '뺐음(민짜 칸, 견주기용). 홀자마다 덧값(섞임홀자 줄기 자리)은 노토 값 그대로' : '노토에서 잰 값 그대로(노토 칸) — 노토 디자이너의 시각 보정이 바닥에 깔려 있음'}.</>}</p>
    </div>
    {open && <div className={styles.ladderBody}>
      <div className={styles.ladderCompare}>
        <label className={styles.ladderPick}>
          <span>글자</span>
          <Input value={draft ?? char} onFocus={(event) => event.currentTarget.select()} onChange={(event) => { const text = event.target.value; setDraft(text); const last = [...text].reverse().find((c) => /[가-힣]/.test(c)); if (last) setChar(last) }} onBlur={() => setDraft(null)} data-testid="ladder-char" />
          <span>판에서 글자를 톡 누르면 바뀝니다</span>
        </label>
        <figure className={styles.ladderFig}><div className={styles.ladderGlyph}>{render(char, SHOWN, zero)}</div><figcaption>보정 없음 · {FLOOR_NAMES[kind]}</figcaption></figure>
        <figure className={styles.ladderFig}><div className={styles.ladderGlyph}>{render(char, SHOWN, board)}</div><figcaption>지금 · 켬 {onCount}</figcaption></figure>
        <figure className={styles.ladderFig}><DiffCanvas before={got(zero)} after={now} /><figcaption><span className={styles.ladderGrew}>파랑</span> 늘어난 곳 · <span className={styles.ladderShrank}>빨강</span> 줄어든 곳</figcaption></figure>
        <figure className={styles.ladderFig} data-testid="ladder-other-floor"><div className={styles.ladderGlyph}>{render(char, SHOWN, otherZero)}</div><figcaption>견주기 · {FLOOR_NAMES[otherKind]}, 보정 없음</figcaption></figure>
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
