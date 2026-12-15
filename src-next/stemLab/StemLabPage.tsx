import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import type { PenPoint } from '../../src/services/penStrokeFit'
import type { MultiPolygon } from '../../src/services/polygonBoolean'
import { pointsToSvgD } from '../../src/utils/pathUtils'
import { Button } from '../components/ui/button'
import { ChoiceGroup, ChoiceItem } from '../components/ui/choice-group'
import { Input } from '../components/ui/input'
import { Pressable } from '../components/ui/pressable'
import { Field, RangeBar } from '../components/ui/range'
import { EDIT_COLOR } from '../editColors'
import { drawnStem, STEMS, stemInfo, type DrawnStem, type StemKind } from '../strokeLab'
import { bendStems, densify, type DrawnBends } from '../stemEngine/bend'
import { keepApart } from '../stemEngine/rules'
import { resolveTouches, type Cut, type TouchMode } from '../stemEngine/touch'
import { drawStems } from '../stemEngine/draw'
import type { Stem } from '../stemEngine/types'
import { loadAvg, WEIGHTS, type Weight } from './data'
import { closeLoop } from './closeLoop'
import { applyEdits, type StemEdits } from './editStems'
import { PLAIN_STYLE, sharpenEnds, styleBase, textureInk, type EndShape, type GlyphStyle } from './style'
import { makePreset, PRESETS, previewPath, type PresetId } from './presets'
import styles from './StemLabPage.module.css'

/**
 * 줄기 시험판(P7 · 엔진 2). 줄기 여섯을 그으면 글자가 생기고, 판에서 본다.
 * 옛 빚기 시험판(`/mold-lab`)과 섞지 않는다 — 가져오는 것은 긋기 판의 입력 읽기(`strokeLab.ts` `drawnStem`)뿐이고,
 * 그 뒤(뼈대 · 휨 입히기 · 그리기)는 모두 `stemEngine`이 한다. 칸 상자 · 흐림 선 · 사다리 · 저장 · 써 넣기 없음.
 * 뼈대 = P1 평균 글자 줄기(`data.ts`). 그은 것은 이 기기에만(localStorage), 휨만 옮긴다.
 */

const PAD_W = 0.75
const VIEW = 1000
const PAD_INK = 0.06
const UNIT_BOX = { x: 0, y: 0, width: 1, height: 1 }
const SAVE_KEY = 'stem-lab-raws-v1'
const SAMPLE = '한글가나다마바하파 표준화 귀여운 흔들림'

type Step = 'draw' | 'board'
type Raws = Partial<Record<StemKind, PenPoint[]>>

function Guide({ kind }: { kind: StemKind }) {
  const props = { fill: 'none', stroke: EDIT_COLOR.editGuide, strokeWidth: 4, strokeDasharray: '12 16', strokeLinecap: 'round' as const }
  const cx = PAD_W * VIEW / 2
  if (kind === 'vertical') return <line x1={cx} y1={150} x2={cx} y2={850} {...props} />
  if (kind === 'shortVertical') return <line x1={cx} y1={340} x2={cx} y2={660} {...props} />
  if (kind === 'horizontal') return <line x1={cx - 150} y1={500} x2={cx + 150} y2={500} {...props} />
  if (kind === 'longHorizontal') return <line x1={70} y1={500} x2={PAD_W * VIEW - 70} y2={500} {...props} />
  if (kind === 'diagonal') return <line x1={cx + 200} y1={240} x2={cx - 200} y2={760} {...props} />
  return <circle cx={cx} cy={500} r={240} {...props} />
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value))
function pointsOf(event: ReactPointerEvent<SVGSVGElement>): PenPoint[] {
  const rect = event.currentTarget.getBoundingClientRect()
  const native = event.nativeEvent as globalThis.PointerEvent & { getCoalescedEvents?: () => globalThis.PointerEvent[] }
  const list = native.getCoalescedEvents?.() ?? []
  const one = (x: number, y: number) => ({ x: clamp((x - rect.left) / rect.width * PAD_W, PAD_W), y: clamp((y - rect.top) / rect.height, 1) })
  return list.length ? list.map((item) => one(item.clientX, item.clientY)) : [one(event.clientX, event.clientY)]
}
const rawPath = (raw: readonly PenPoint[]) => raw.map((point, i) => `${i === 0 ? 'M' : 'L'}${(point.x * VIEW).toFixed(1)} ${(point.y * VIEW).toFixed(1)}`).join(' ')

function readRaws(): Raws {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}') as Raws } catch { return {} }
}

/** 그은 줄기 → 엔진 2 입력(휨 모양만) */
function bendsOf(stems: Partial<Record<StemKind, DrawnStem>>): DrawnBends {
  const out: DrawnBends = {}
  for (const [kind, stem] of Object.entries(stems) as [StemKind, DrawnStem | undefined][]) {
    if (stem?.ok) out[kind] = { shape: stem.shape, loop: stem.loop }
  }
  return out
}

function inkD(ink: MultiPolygon): string {
  let d = ''
  for (const polygon of ink) for (const ring of polygon) {
    d += ring.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * VIEW).toFixed(1)} ${(y * VIEW).toFixed(1)}`).join('') + 'Z'
  }
  return d
}

type Look = Pick<GlyphStyle, 'end' | 'rough' | 'bleed'>
const inkOf = (stems: Stem[], cuts: Cut[] | undefined, gap: number | undefined, look?: Look) => {
  const ink = drawStems(stems, { joins: true, cuts, gap, round: look?.end === 'round' }).ink
  return look && (look.rough || look.bleed) ? textureInk(ink, look.rough, look.bleed) : ink
}

function Glyph({ stems, cuts, gap, size, testId, look }: { stems: Stem[] | undefined; cuts?: Cut[]; gap?: number; size: number; testId?: string; look?: Look }) {
  const d = useMemo(() => stems ? inkD(inkOf(stems, cuts, gap, look)) : '', [stems, cuts, gap, look])
  return <svg viewBox="-20 -20 1040 1040" width={size} height={size} className={styles.glyph} data-testid={testId} data-empty={!stems || undefined}>
    {stems ? <path d={d} fill={EDIT_COLOR.foreground} fillRule="evenodd" /> : <text x={500} y={560} textAnchor="middle" fontSize={140} fill={EDIT_COLOR.editGuide}>없음</text>}
  </svg>
}

function DrawStep({ raws, setRaws, stems, onDone }: { raws: Raws; setRaws: (update: (all: Raws) => Raws) => void; stems: Partial<Record<StemKind, DrawnStem>>; onDone: () => void }) {
  const [kind, setKind] = useState<StemKind>('vertical')
  const [current, setCurrent] = useState<PenPoint[] | null>(null)
  const drawing = useRef<PenPoint[] | null>(null)
  const active = useRef<number | null>(null)
  const padRef = useRef<SVGSVGElement>(null)
  // iOS Safari는 SVG의 `touch-action: none`을 건너뛰기도 한다. 터치 이동을 직접 막는다.
  useEffect(() => {
    const pad = padRef.current
    if (!pad) return
    const block = (event: TouchEvent) => { if (event.cancelable) event.preventDefault() }
    pad.addEventListener('touchstart', block, { passive: false })
    pad.addEventListener('touchmove', block, { passive: false })
    return () => { pad.removeEventListener('touchstart', block); pad.removeEventListener('touchmove', block) }
  }, [])
  const stem = stems[kind]
  const info = stemInfo(kind)
  const index = STEMS.findIndex((item) => item.kind === kind)
  const next = STEMS[index + 1]
  const note = stem && !stem.ok ? '다시 한 번 그어 주세요' : stem?.ok ? `${info.term}로 받았어요. 휨만 글자에 옮겨요.` : info.hint

  return <section className={styles.panel} aria-label="긋기">
    <nav className={styles.stems} aria-label="줄기">
      {STEMS.map((item, at) => <Button key={item.kind} variant="chip" size="chip" aria-selected={item.kind === kind} data-done={stems[item.kind]?.ok || undefined} onClick={() => setKind(item.kind)} data-testid={`stem-kind-${item.kind}`}>
        {stems[item.kind]?.ok ? <Check aria-hidden="true" /> : <span className={styles.stemNo}>{at + 1}</span>}{item.label}
      </Button>)}
    </nav>
    <svg ref={padRef} viewBox={`0 0 ${PAD_W * VIEW} ${VIEW}`} className={styles.pad} data-testid="stem-pad"
      onPointerDown={(event) => {
        if ((event.pointerType === 'mouse' && event.button !== 0) || active.current !== null) return
        event.currentTarget.setPointerCapture(event.pointerId)
        active.current = event.pointerId
        drawing.current = pointsOf(event)
        setCurrent(drawing.current)
      }}
      onPointerMove={(event) => {
        if (!drawing.current || event.pointerId !== active.current) return
        drawing.current = [...drawing.current, ...pointsOf(event)]
        setCurrent(drawing.current)
      }}
      onPointerUp={(event) => {
        if (event.pointerId !== active.current) return
        active.current = null
        const points = drawing.current
        drawing.current = null
        setCurrent(null)
        if (points && points.length >= 2) setRaws((all) => ({ ...all, [kind]: points }))
      }}
      onPointerCancel={() => { active.current = null; drawing.current = null; setCurrent(null) }}>
      <Guide kind={kind} />
      {!current && stem?.ok && <path d={pointsToSvgD(stem.fit.stroke.points, kind === 'circle', UNIT_BOX, VIEW)} fill="none" stroke={EDIT_COLOR.foreground} strokeWidth={PAD_INK * VIEW} strokeLinecap="round" strokeLinejoin="round" />}
      {current && <path d={rawPath(current)} fill="none" stroke={EDIT_COLOR.foreground} strokeWidth={PAD_INK * VIEW} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
    <p className={styles.padNote} data-state={stem && !stem.ok ? 'warn' : stem?.ok ? 'done' : undefined}>{note}</p>
    <div className={styles.actions}>
      <Button variant="outline" size="block" disabled={!raws[kind]} onClick={() => setRaws((all) => ({ ...all, [kind]: undefined }))}><RotateCcw aria-hidden="true" />다시 긋기</Button>
      {next
        ? <Button variant={stem?.ok ? 'default' : 'outline'} size="block" onClick={() => setKind(next.kind)} data-testid="stem-next">{next.label}<ChevronRight aria-hidden="true" /></Button>
        : <Button size="block" onClick={onDone} data-testid="stem-to-board">판으로<ChevronRight aria-hidden="true" /></Button>}
    </div>
  </section>
}

type Source = 'mine' | PresetId

/** 굵기 몫을 모든 줄기 두께에 곱한다 */
function thicken(stems: Stem[], k: number): Stem[] {
  if (k === 1) return stems
  return stems.map((s) => s.closed
    ? { ...s, thickness: s.thickness.map((t) => t * k), ring: s.ring && { tx: s.ring.tx * k, ty: s.ring.ty * k } }
    : { ...s, thickness: s.thickness * k })
}

/** 뼈대 → 굵기 → 휨 → 기본 규칙(닿자 · 홀자 안 넘기, 안 이어진 줄기 안 넘기) → 만날 때 풀기 */
function makeGlyph(avg: Stem[], bends: DrawnBends, thick: number, gap: number, mode: TouchMode, st: GlyphStyle = PLAIN_STYLE): { stems: Stem[]; cuts: Cut[] } {
  const base = thicken(densify(styleBase(avg, st)), thick)
  const out = resolveTouches(bendStems(base, bends, (own) => keepApart(base, own, gap).stems), gap, mode)
  return st.end === 'sharp' ? { ...out, stems: sharpenEnds(out.stems) } : out
}

const ENDS: { id: EndShape; label: string }[] = [
  { id: 'flat', label: '뭉툭하게' },
  { id: 'round', label: '둥글게' },
  { id: 'sharp', label: '날카롭게' },
]
const styleCount = (st: GlyphStyle) => (Object.keys(PLAIN_STYLE) as (keyof GlyphStyle)[]).filter((k) => st[k] !== PLAIN_STYLE[k]).length

const TOUCH: { mode: TouchMode; label: string }[] = [
  { mode: 'keep', label: '그대로' },
  { mode: 'cut', label: '흰 선으로 깎기' },
]

function SourceCard({ label, path, selected, disabled, onClick, testId }: { label: string; path: string; selected: boolean; disabled?: boolean; onClick: () => void; testId: string }) {
  return <Button variant="chip" size="chip" className={styles.source} aria-pressed={selected} disabled={disabled} onClick={onClick} data-testid={testId}>
    <svg viewBox="0 0 40 60" className={styles.sourcePreview} aria-hidden="true">
      {path && <path d={path} fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" />}
    </svg>
    <span>{label}</span>
  </Button>
}

/** 판에서 글자 하나 고치기: 줄기를 눌러 고르고 끌어 옮긴다, 두께는 막대. 휨 · 규칙은 고친 뼈대 위에 다시 건다 */
function GlyphEditor({ char, base, made, cuts, gap, look, edits, setEdits, onClose }: {
  char: string; base: Stem[]; made: Stem[]; cuts?: Cut[]; gap: number; look: Look
  edits: StemEdits; setEdits: (next: StemEdits) => void; onClose: () => void
}) {
  const [sel, setSel] = useState<number | null>(null)
  const drag = useRef<{ n: number; x: number; y: number; dx: number; dy: number; k: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const d = useMemo(() => inkD(inkOf(made, cuts, gap, look)), [made, cuts, gap, look])
  const at = (event: ReactPointerEvent): [number, number] => {
    const m = svg.current?.getScreenCTM()
    if (!m) return [0, 0]
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m.inverse())
    return [p.x / VIEW, p.y / VIEW]
  }
  const start = (n: number) => (event: ReactPointerEvent<SVGPathElement>) => {
    event.stopPropagation()
    svg.current?.setPointerCapture(event.pointerId)
    setSel(n)
    const [x, y] = at(event)
    const e = edits[n] ?? { dx: 0, dy: 0, k: 1 }
    drag.current = { n, x, y, ...e }
  }
  const move = (event: ReactPointerEvent<SVGSVGElement>) => {
    const g = drag.current
    if (!g) return
    const [x, y] = at(event)
    setEdits({ ...edits, [g.n]: { dx: g.dx + x - g.x, dy: g.dy + y - g.y, k: g.k } })
  }
  const end = () => { drag.current = null }
  const cur = sel != null ? edits[sel] ?? { dx: 0, dy: 0, k: 1 } : null
  const selStem = sel != null ? made.find((s) => s.n === sel) : undefined
  const line = (s: Stem) => s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * VIEW).toFixed(1)} ${(y * VIEW).toFixed(1)}`).join('') + (s.closed ? 'Z' : '')
  return <section className={styles.editor} aria-label={`「${char}」 고치기`} data-testid="stem-editor">
    <div className={styles.editorHead}>
      <strong>「{char}」 줄기 고치기</strong>
      <span>줄기를 눌러 끌면 옮겨요</span>
    </div>
    <svg ref={svg} viewBox="-20 -20 1040 1040" className={styles.editorPad} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerDown={() => setSel(null)}>
      <path d={d} fill={EDIT_COLOR.foreground} fillRule="evenodd" opacity={0.85} />
      {selStem && <path d={line(selStem)} fill="none" stroke={EDIT_COLOR.editSelect} strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none" />}
      {base.map((s) => <path key={s.n} d={line(made.find((m) => m.n === s.n) ?? s)} fill="none" stroke="transparent" strokeWidth={70} strokeLinecap="round" onPointerDown={start(s.n)} data-testid={`stem-edit-${s.n}`} style={{ cursor: 'grab' }} />)}
    </svg>
    {cur && sel != null && <Field label={`줄기 두께 · ${selStem?.name ?? ''}`} value={`${Math.round(cur.k * 100)}%`}>
      <RangeBar min={50} max={200} step={5} value={Math.round(cur.k * 100)} onChange={(event) => setEdits({ ...edits, [sel]: { ...cur, k: Number(event.target.value) / 100 } })} aria-label="줄기 두께" data-testid="stem-edit-thick" />
    </Field>}
    <div className={styles.actions}>
      <Button variant="outline" onClick={() => { setEdits({}); setSel(null) }} data-testid="stem-edit-reset"><RotateCcw aria-hidden="true" />이 글자 되돌리기</Button>
      <Button onClick={onClose} data-testid="stem-edit-close"><Check aria-hidden="true" />다 고쳤어요</Button>
    </div>
  </section>
}

function Board({ bends, onBack }: { bends: DrawnBends; onBack: () => void }) {
  const [text, setText] = useState(SAMPLE)
  const [weight, setWeight] = useState<Weight>(400)
  const mine = Object.keys(bends).length > 0
  const [source, setSource] = useState<Source>(mine ? 'mine' : 'bow')
  const thick = 100
  const [gapU, setGapU] = useState(20)
  const [mode, setMode] = useState<TouchMode>('keep')
  const [avg, setAvg] = useState<Map<string, Stem[]> | null>(null)
  useEffect(() => {
    let live = true
    setAvg(null)
    void loadAvg(weight).then((map) => { if (live) setAvg(map) })
    return () => { live = false }
  }, [weight])
  const [seed, setSeed] = useState(0)
  const used = useMemo(() => source === 'mine' ? bends : makePreset(source, seed).bends, [source, seed, bends])
  // 고른 붓을 또 누르면(물결 · 흔들림) 다른 파장으로
  const pick = (id: Source) => { if (id === source) setSeed((n) => n + 1); else { setSource(id); setSeed(0) } }
  const [st, setSt] = useState<GlyphStyle>(PLAIN_STYLE)
  const look = useMemo<Look>(() => ({ end: st.end, rough: st.rough, bleed: st.bleed }), [st.end, st.rough, st.bleed])
  const [view, setView] = useState<'cells' | 'line'>('cells')
  const [edits, setEditsAll] = useState<Record<string, StemEdits>>({})
  const [open, setOpen] = useState<string | null>(null)
  const glyphs = useMemo(() => [...text].map((char) => {
    if (!char.trim()) return { char, space: true as const }
    const raw = avg?.get(char)
    const base = raw && applyEdits(raw, edits[char] ?? {})
    return { char, base, made: base && makeGlyph(base, used, thick / 100, gapU / 1000, mode, st) }
  }), [avg, text, used, thick, gapU, mode, edits, st])
  const cells = glyphs.filter((g) => !('space' in g)) as { char: string; base?: Stem[]; made?: { stems: Stem[]; cuts: Cut[] } }[]
  const opened = open ? cells.find((g) => g.char === open) : undefined
  const missing = avg ? cells.filter((g) => !g.made).length : 0

  return <section className={styles.panel} aria-label="판">
    <Input value={text} onChange={(event) => setText(event.target.value)} aria-label="글자 넣기" data-testid="stem-text" />
    <Field as="div" label="굵기" value={weight} className={styles.firstField}>
      <ChoiceGroup variant="segment" aria-label="평균 글자 굵기">
        {WEIGHTS.map((w) => <ChoiceItem key={w} checked={weight === w} onClick={() => setWeight(w)} data-testid={`stem-weight-${w}`}>{w}</ChoiceItem>)}
      </ChoiceGroup>
    </Field>
    <div className={styles.sources} role="group" aria-label="붓">
      <SourceCard label="내가 그은" path={previewPath(bends, 40, 60)} selected={source === 'mine'} disabled={!mine} onClick={() => pick('mine')} testId="stem-source-mine" />
      {PRESETS.map((p) => <SourceCard key={p.id} label={p.label} path={previewPath(source === p.id ? used : p.bends, 40, 60)} selected={source === p.id} onClick={() => pick(p.id)} testId={`stem-source-${p.id}`} />)}
    </div>
    <ChoiceGroup variant="segment" aria-label="획이 만날 때">
      {TOUCH.map((t) => <ChoiceItem key={t.mode} checked={mode === t.mode} onClick={() => setMode(t.mode)} data-testid={`stem-touch-${t.mode}`}>{t.label}</ChoiceItem>)}
    </ChoiceGroup>
    {mode === 'cut' && <Field label="획 사이 틈" value={`${gapU}u`}>
      <RangeBar min={0} max={60} step={2} value={gapU} onChange={(event) => setGapU(Number(event.target.value))} aria-label="획 사이 틈" data-testid="stem-gap" />
    </Field>}
    <details className={styles.styleBox} data-testid="stem-style">
      <summary>꼴 바꾸기{styleCount(st) ? ` · ${styleCount(st)}개 바꿈` : ''}</summary>
      <Field as="div" label="획 끝">
        <ChoiceGroup variant="segment" aria-label="획 끝">
          {ENDS.map((e) => <ChoiceItem key={e.id} checked={st.end === e.id} onClick={() => setSt({ ...st, end: e.id })} data-testid={`stem-end-${e.id}`}>{e.label}</ChoiceItem>)}
        </ChoiceGroup>
      </Field>
      <Field label="기울기" value={`${st.slant}°`}>
        <RangeBar min={-15} max={15} step={1} value={st.slant} onChange={(event) => setSt({ ...st, slant: Number(event.target.value) })} aria-label="기울기" data-testid="stem-slant" />
      </Field>
      <Field label="너비(장평)" value={`${Math.round(st.width * 100)}%`}>
        <RangeBar min={75} max={125} step={1} value={Math.round(st.width * 100)} onChange={(event) => setSt({ ...st, width: Number(event.target.value) / 100 })} aria-label="너비" data-testid="stem-width" />
      </Field>
      <Field label="획 대비 · 가로 가늘게 세로 굵게" value={`${Math.round(st.contrast * 100)}%`}>
        <RangeBar min={0} max={100} step={5} value={Math.round(st.contrast * 100)} onChange={(event) => setSt({ ...st, contrast: Number(event.target.value) / 100 })} aria-label="획 대비" data-testid="stem-contrast" />
      </Field>
      <Field label="거칠기" value={`${st.rough}u`}>
        <RangeBar min={0} max={12} step={1} value={st.rough} onChange={(event) => setSt({ ...st, rough: Number(event.target.value) })} aria-label="거칠기" data-testid="stem-rough" />
      </Field>
      <Field label="잉크 번짐" value={`${st.bleed}u`}>
        <RangeBar min={0} max={30} step={1} value={st.bleed} onChange={(event) => setSt({ ...st, bleed: Number(event.target.value) })} aria-label="잉크 번짐" data-testid="stem-bleed" />
      </Field>
      <Button variant="outline" size="sm" onClick={() => setSt(PLAIN_STYLE)} data-testid="stem-style-reset"><RotateCcw aria-hidden="true" />꼴 처음으로</Button>
    </details>
    <ChoiceGroup variant="segment" aria-label="보기">
      <ChoiceItem checked={view === 'cells'} onClick={() => setView('cells')} data-testid="stem-view-cells">칸으로</ChoiceItem>
      <ChoiceItem checked={view === 'line'} onClick={() => setView('line')} data-testid="stem-view-line">문장으로</ChoiceItem>
    </ChoiceGroup>
    {view === 'cells'
      ? <div className={styles.grid} data-testid="stem-board" aria-busy={!avg}>
        {cells.map((g, at) => <Pressable key={`${g.char}-${at}`} className={styles.cell} aria-pressed={open === g.char} disabled={!g.made} onClick={() => setOpen(open === g.char ? null : g.char)} aria-label={`「${g.char}」 고치기`}>
          <Glyph stems={avg ? g.made?.stems : undefined} cuts={g.made?.cuts} gap={gapU / 1000} size={96} testId={`stem-glyph-${at}`} look={look} />
          {edits[g.char] && Object.keys(edits[g.char]).length > 0 && <span className={styles.editedDot} aria-label="고침" />}
        </Pressable>)}
      </div>
      : <div className={styles.line} data-testid="stem-line" aria-busy={!avg}>
        {glyphs.map((g, at) => 'space' in g
          ? <span key={`s-${at}`} className={styles.lineSpace} />
          : <Pressable key={`${g.char}-${at}`} className={styles.lineGlyph} disabled={!g.made} onClick={() => setOpen(g.char)} aria-label={`「${g.char}」 고치기`}>
            <Glyph stems={avg ? g.made?.stems : undefined} cuts={g.made?.cuts} gap={gapU / 1000} size={44} look={look} />
          </Pressable>)}
      </div>}
    {opened?.base && opened.made && <GlyphEditor key={opened.char} char={opened.char} base={opened.base} made={opened.made.stems} cuts={opened.made.cuts} gap={gapU / 1000} look={look}
      edits={edits[opened.char] ?? {}} setEdits={(next) => setEditsAll((all) => ({ ...all, [opened.char]: next }))} onClose={() => setOpen(null)} />}
    <p className={styles.padNote}>{!avg ? '줄기 불러오는 중' : missing ? `「없음」 ${missing}자 = 통과 글자 823자 밖` : '평균 글자 줄기 · 통과 글자 823자'}</p>
    <Button variant="outline" size="block" onClick={onBack} data-testid="stem-to-draw"><ChevronLeft aria-hidden="true" />다시 긋기</Button>
  </section>
}

export function StemLabPage() {
  const [step, setStep] = useState<Step>('draw')
  const [raws, setRawsState] = useState<Raws>(readRaws)
  const setRaws = (update: (all: Raws) => Raws) => setRawsState((all) => {
    const next = update(all)
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(next)) } catch { /* 저장 못 해도 화면은 그대로 */ }
    return next
  })
  const stems = useMemo(() => {
    const out: Partial<Record<StemKind, DrawnStem>> = {}
    for (const info of STEMS) { const raw = raws[info.kind]; if (raw) out[info.kind] = drawnStem(info.kind === 'circle' ? closeLoop(raw) : raw, info.kind) }
    return out
  }, [raws])
  const bends = useMemo(() => bendsOf(stems), [stems])
  const done = STEMS.filter((item) => stems[item.kind]?.ok).length

  return <main className={styles.page}>
    <header className={styles.header}>
      <span className={styles.eyebrow}>줄기 시험판 · 엔진 2</span>
      <ChoiceGroup variant="segment" aria-label="단계">
        <ChoiceItem checked={step === 'draw'} onClick={() => setStep('draw')} data-testid="stem-step-draw">1 줄기 긋기 {done}/{STEMS.length}</ChoiceItem>
        <ChoiceItem checked={step === 'board'} onClick={() => setStep('board')} data-testid="stem-step-board">2 판</ChoiceItem>
      </ChoiceGroup>
    </header>
    {step === 'draw'
      ? <DrawStep raws={raws} setRaws={setRaws} stems={stems} onDone={() => setStep('board')} />
      : <Board bends={bends} onBack={() => setStep('draw')} />}
  </main>
}
