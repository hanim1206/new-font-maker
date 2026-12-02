import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { ClipboardPaste, Copy, Delete, Dices, Download, ZoomOut } from 'lucide-react'
import { Button } from './components/ui/button'
import { PagerBar } from './components/ui/pager-bar'
import { TickTape } from './components/ui/tick-tape'
import { ChoiceGroup, ChoiceItem } from './components/ui/choice-group'
import { WheelPicker } from './components/ui/wheel-picker'
import { Input } from './components/ui/input'
import { dataUrlOf, inkPngOf, STICKER_COLORS } from './inkPng'
import { Textarea } from './components/ui/textarea'
import { Checkbox } from './components/ui/checkbox'
import { Pressable } from './components/ui/pressable'

/** 스티커 테두리 두께(글자 칸 100 기준). */
const STICKER_EDGE = 7
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './components/ui/dialog'
import type { Look } from './moldLab'
import {
  batchCols, clamp, EDGE_PULL, edgeOver, rollRub, RUB_BATCHES, TYPED_ID, typedBatch, RUB_ENDS, RUB_KEYS, RUB_NAMES, RUB_ROWS, RUB_STEPS, rubOf, rubView, setRub, settle, soft, tapZoom, zoomAround, ZOOM_MAX, ZOOM_MIN, type RubKey,
} from './moldRub'
import styles from './MoldLabPage.module.css'

/**
 * 글자 문지르기 판(하니무스 2026-11-27, 인상 잡기 도트판 대신 · 시안 study/font-key/rub/).
 * - 왼쪽 세로 휠 = 속성 고르기(고른 줄이 맨 위, 이름 밑에 값).
 * - 아래 눈금 섬 = 값 바꾸기. 값은 여기서만 바뀐다.
 * - 글자 판 = 묶음의 고정 격자를 보는 창. 한 손 밀기 = 옆 열 · 아래 행 넘기기(빨리 밀면 여러 칸, 놓으면 칸에 앉음, 격자 끝에서 멈춤),
 *   톡 = 한 단계 확대(4 → 1열), 두 손 오므리기 = 축소, 오른쪽 아래 단추 = 한 손 축소.
 * - 묶음 바꾸기 = 위 좌우 단추, 또는 좌우 끝에서 더 당겼다 놓기.
 * 글자는 빚기 엔진 그대로(`renderGlyph` = MoldLabPage의 MoldGlyph).
 */

/** 격자 한 칸의 바탕 크기(px). 확대는 이 판을 통째로 늘린다(글자는 SVG라 흐려지지 않는다). */
const BASE = 120
const GLYPH = 78
const GAP = 0
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface Cam { zoom: number; x: number; y: number }
type Gesture =
  | { kind: 'pan'; x0: number; y0: number; cx: number; cy: number; moved: boolean; t: number; lx: number; ly: number; vx: number; vy: number }
  | { kind: 'pinch'; d0: number; z0: number; c: number; r: number }

/** 시간 재기(하니무스 주문: 휠 미는 동안 계산 속도). 값이 바뀐 때부터 판 글자를 다 그린 다음 프레임까지. */
declare global { interface Window { __rubTimes?: number[] } }

const RubCell = memo(function RubCell({ char, render }: { char: string; render: (char: string, size: number) => ReactNode }) {
  return <>{render(char, GLYPH)}</>
})

export function MoldRubPlate({ look, home, setLook, onBegin, renderGlyph, locks, note, picked, onPick }: {
  look: Look
  home: Look
  setLook: (next: Look) => void
  onBegin: () => void
  renderGlyph: (char: string, size: number) => ReactNode
  locks?: Partial<Record<RubKey, number>>
  /** 판 아래 작은 알림(굵기 멈춤 · 넓어짐 등). */
  note?: string
  /** 톡 누른 글자(보정 사다리가 따라 본다). */
  picked?: string
  onPick?: (char: string) => void
}) {
  const [sel, setSel] = useState(0)
  const key = RUB_KEYS[sel]
  const [batchAt, setBatchAt] = useState(0)
  // 맨 앞 「직접 입력」(쓴 글자가 카드로, 하니무스 2026-12-02 첫 화면에 바로 보이게) + 짜임 여섯 묶음. 처음 글은 첫 짜임 묶음 글자.
  const [typed, setTyped] = useState(() => RUB_BATCHES[0]?.rows.flat().join('') ?? '')
  const batches = useMemo(() => [typedBatch(typed), ...RUB_BATCHES], [typed])
  const batch = batches[batchAt]
  const isTyped = batch.id === TYPED_ID
  const cols = batchCols(batch), rows = batch.rows.length
  const [cam, setCam] = useState<Cam>({ zoom: ZOOM_MAX, x: 0, y: 0 })
  const [size, setSize] = useState({ w: 260, h: 300 })
  const [edge, setEdge] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<Gesture | null>(null)
  /** 손으로 끄는 동안의 창(리액트 상태 밖). 놓을 때 여기서 앉힌다. */
  const liveRef = useRef<Cam | null>(null)
  const view = rubView(cols, rows, cam.zoom, size.w, size.h)

  // 판 크기 재기
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const measure = () => setSize({ w: stage.clientWidth, h: stage.clientHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(stage)
    return () => watch.disconnect()
  }, [])

  /** 창을 그린다. 손으로 끄는 동안은 리액트를 거치지 않고 바로(animate 없음), 놓으면 미끄러져 앉는다. */
  const place = useCallback((zoom: number, x: number, y: number, animate: boolean) => {
    const layer = layerRef.current
    if (!layer) return
    const cell = size.w / zoom
    layer.style.transition = animate && !reduceMotion() ? 'transform 260ms cubic-bezier(.2,.8,.2,1)' : 'none'
    layer.style.transform = `translate(${(-x * cell).toFixed(2)}px, ${(-y * cell).toFixed(2)}px) scale(${(cell / BASE).toFixed(4)})`
  }, [size.w])
  useLayoutEffect(() => { place(cam.zoom, cam.x, cam.y, true) }, [cam, place])

  // 보이는 열 · 행만 엔진으로 그린다(창 ±1). 나머지 칸은 빈 카드.
  const near = (c: number, r: number) => c >= Math.floor(cam.x) - 1 && c <= Math.ceil(cam.x + cam.zoom) && r >= Math.floor(cam.y) - 1 && r <= Math.ceil(cam.y + view.visRows)

  const goBatch = (at: number, dir: number) => {
    if (!batches[at]) return
    const next = batches[at], v = rubView(batchCols(next), next.rows.length, cam.zoom, size.w, size.h)
    setBatchAt(at)
    setCam({ zoom: cam.zoom, x: dir < 0 ? v.maxX : 0, y: 0 })
  }

  const cellAt = (event: { clientX: number; clientY: number }) => {
    const box = stageRef.current!.getBoundingClientRect(), cell = size.w / cam.zoom
    return { c: Math.floor((event.clientX - box.left) / cell + cam.x), r: Math.floor((event.clientY - box.top) / cell + cam.y) }
  }
  const centre = () => ({ c: cam.x + cam.zoom / 2, r: cam.y + view.visRows / 2 })

  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    pts.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()], c = centre()
      gesture.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: cam.zoom, c: c.c, r: c.r }
    } else if (pts.current.size === 1) {
      gesture.current = { kind: 'pan', x0: event.clientX, y0: event.clientY, cx: cam.x, cy: cam.y, moved: false, t: performance.now(), lx: event.clientX, ly: event.clientY, vx: 0, vy: 0 }
    }
  }
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || !pts.current.has(event.pointerId)) return
    pts.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (g.kind === 'pinch' && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()]
      const zoom = clamp(g.z0 * g.d0 / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), ZOOM_MIN - 0.2, ZOOM_MAX + 0.3)
      const v = rubView(cols, rows, zoom, size.w, size.h)
      place(zoom, clamp(g.c - zoom / 2, 0, v.maxX), clamp(g.r - v.visRows / 2, 0, v.maxY), false)
      liveRef.current = { zoom, x: clamp(g.c - zoom / 2, 0, v.maxX), y: clamp(g.r - v.visRows / 2, 0, v.maxY) }
    } else if (g.kind === 'pan') {
      const dx = event.clientX - g.x0, dy = event.clientY - g.y0, cell = size.w / cam.zoom
      if (Math.hypot(dx, dy) > 7) g.moved = true
      if (!g.moved) return
      const rawX = g.cx - dx / cell
      // 옆으로 미는 손짓일 때만 끝 당기기를 센다.
      const over = Math.abs(dx) > Math.abs(dy) * 1.2 ? edgeOver(rawX, g.cx, view.maxX) : 0
      setEdge((now) => (Math.abs(now - over) > 0.02 || (over === 0) !== (now === 0) ? over : now))
      const x = soft(rawX, 0, view.maxX), y = view.maxY > 0 ? soft(g.cy - dy / cell, 0, view.maxY) : 0
      place(cam.zoom, x, y, false)
      liveRef.current = { zoom: cam.zoom, x, y }
      const now = performance.now(), k = Math.max(8, now - g.t)
      g.vx = 0.6 * g.vx + 0.4 * (-(event.clientX - g.lx) / cell / k * 1000)
      g.vy = 0.6 * g.vy + 0.4 * (-(event.clientY - g.ly) / cell / k * 1000)
      g.t = now; g.lx = event.clientX; g.ly = event.clientY
    }
  }
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    pts.current.delete(event.pointerId)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch' && pts.current.size >= 2) return
    gesture.current = null
    const liveNow = liveRef.current
    liveRef.current = null
    if (g.kind === 'pinch') {
      pts.current.clear()
      const next = zoomAround((liveNow ?? cam).zoom, { c: g.c, r: g.r }, cols, rows, size.w, size.h)
      setCam({ zoom: next.zoom, ...next.cam })
      return
    }
    setEdge(0)
    if (!g.moved) {
      const at = cellAt(event), char = batch.rows[at.r]?.[at.c]
      if (char && char.trim()) onPick?.(char)
      const next = tapZoom(cam.zoom, cam, at, cols, rows, size.w, size.h)
      if (next) setCam({ zoom: next.zoom, ...next.cam })
      return
    }
    if (Math.abs(edge) >= EDGE_PULL && batches[batchAt + Math.sign(edge)]) { goBatch(batchAt + Math.sign(edge), Math.sign(edge)); return }
    const still = performance.now() - g.t > 90, live = liveNow ?? cam
    setCam({ zoom: cam.zoom, x: settle(live.x, g.vx, view.maxX, still), y: settle(live.y, g.vy, view.maxY, still) })
    // 같은 칸에 다시 앉으면 상태가 안 바뀌어 그리기가 안 돈다 — 바로 제자리로.
    place(cam.zoom, settle(live.x, g.vx, view.maxX, still), settle(live.y, g.vy, view.maxY, still), true)
  }
  // 쓴 글이 바뀌면 줄 수가 달라진다 — 창을 맨 앞 · 맨 위로(확대는 그대로).
  const typeText = (text: string) => { setTyped(text); setCam((now) => ({ zoom: now.zoom, x: 0, y: 0 })) }
  // 글자 스티커(하니무스 2026-12-02): 쓴 글자를 잉크만 투명 PNG로 — 여러 줄 · 글자 안 색 · 테두리. 아티팩트는 파일 받기가 막혀 화면에 그림으로 띄워 길게 눌러 저장 · 복사.
  const [stickerOpen, setStickerOpen] = useState(false)
  const [stickerText, setStickerText] = useState('')
  const [stickerFill, setStickerFill] = useState<string>(STICKER_COLORS[0].value)
  const [stickerEdge, setStickerEdge] = useState<string | null>(null)
  const [edgeColor, setEdgeColor] = useState<string>(STICKER_COLORS[1].value)
  const [sticker, setSticker] = useState<{ url: string; blob: Blob } | null>(null)
  const [copyNote, setCopyNote] = useState('')
  const stickerChars = useMemo(() => [...stickerText.replace(/\r/g, '')], [stickerText])
  const inkRef = useRef<HTMLDivElement>(null)
  const openSticker = () => { setStickerText(typed.trim()); setSticker(null); setCopyNote(''); setStickerOpen(true) }
  // 글 · 색 · 테두리가 바뀌면 조금 기다렸다 다시 그린다(숨은 글자가 다 그려진 뒤).
  useEffect(() => {
    if (!stickerOpen) return
    let live = true
    const timer = window.setTimeout(() => requestAnimationFrame(async () => {
      const box = inkRef.current
      if (!box || !live) return
      const svgs = stickerChars.map((_, at) => box.querySelector<SVGSVGElement>(`[data-ink-at="${at}"] svg`))
      const png = await inkPngOf(svgs, stickerChars, { fill: stickerFill, outline: stickerEdge ? edgeColor : null, outlineWidth: STICKER_EDGE })
      if (!live) return
      setSticker(png ? { url: await dataUrlOf(png), blob: png } : null)
    }), 250)
    return () => { live = false; window.clearTimeout(timer) }
  }, [stickerOpen, stickerChars, stickerFill, stickerEdge, edgeColor, renderGlyph])
  const copySticker = async () => {
    if (!sticker) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': sticker.blob })])
      setCopyNote('복사했어요')
    } catch {
      setCopyNote('이 화면에선 복사가 막혀 있어요 · 그림을 길게 눌러 저장해 주세요')
    }
  }
  const pasteSticker = async () => {
    try { const text = await navigator.clipboard.readText(); if (text) setStickerText((now) => now + text) } catch { setCopyNote('이 화면에선 붙여넣기가 막혀 있어요 · 칸을 길게 눌러 붙여넣어 주세요') }
  }
  const zoomBy = (step: number) => {
    const next = zoomAround(cam.zoom + step, centre(), cols, rows, size.w, size.h)
    setCam({ zoom: next.zoom, ...next.cam })
  }
  // 마우스 휠: 위로 확대, 아래로 축소(passive 아니게).
  const wheelRef = useRef<(event: WheelEvent) => void>(() => {})
  wheelRef.current = (event: WheelEvent) => { event.preventDefault(); zoomBy(event.deltaY > 0 ? 1 : -1) }
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const on = (event: WheelEvent) => wheelRef.current(event)
    stage.addEventListener('wheel', on, { passive: false })
    return () => stage.removeEventListener('wheel', on)
  }, [])

  // ── 값 ──
  const vals = useMemo(() => RUB_KEYS.map((k) => rubOf(look, k)), [look])
  // 칸이 둘뿐인 속성은 숫자 대신 그 칸 이름(네모 · 탈네모).
  const shown = (k: RubKey, v: number) => RUB_STEPS[k]?.length === 2 ? RUB_ENDS[k][RUB_STEPS[k]!.indexOf(v)] ?? v : v
  const wheelItems = useMemo(() => RUB_KEYS.map((k, i) => ({ id: k, label: RUB_NAMES[k], detail: shown(k, vals[i]) })), [vals])
  const lookRef = useRef(look)
  lookRef.current = look
  const t0 = useRef<number | null>(null)
  const [lastMs, setLastMs] = useState<number | null>(null)
  const change = (k: number) => {
    t0.current = performance.now()
    const next = setRub(lookRef.current, home, key, k)
    lookRef.current = next
    setLook(next)
  }
  useLayoutEffect(() => {
    const start = t0.current
    if (start === null) return
    t0.current = null
    const raf = requestAnimationFrame(() => {
      const ms = performance.now() - start
      ;(window.__rubTimes ??= []).push(ms)
      if (window.__rubTimes.length > 200) window.__rubTimes.shift()
      setLastMs(Math.round(ms))
    })
    return () => cancelAnimationFrame(raf)
  }, [look])
  const lock = locks?.[key]
  const value = vals[sel]

  const edgeTo = edge !== 0 ? batches[batchAt + Math.sign(edge)] : undefined
  const zoomText = cam.zoom <= 1 ? '한 열' : `${cam.zoom}열`

  return <section className={styles.rub} aria-label="글자 문지르기" data-testid="mold-rub" data-render-ms={lastMs ?? undefined}>
    <div className={styles.rubWheel}>
      <WheelPicker items={wheelItems} value={sel} onValueChange={setSel} aria-label="속성 고르기" data-testid="rub-wheel" />
    </div>
    <div className={styles.rubMain} data-typed={isTyped || undefined}>
      <PagerBar index={batchAt} count={batches.length} label={batch.name} onPrev={() => goBatch(batchAt - 1, -1)} onNext={() => goBatch(batchAt + 1, 1)} data-testid="rub-pager" />
      {isTyped && <div className={styles.rubTypedRow}>
        <Input value={typed} onChange={(event) => typeText(event.target.value)} placeholder="글자를 써 보세요" aria-label="카드에 볼 글자" data-testid="rub-typed" />
        <Button variant="outline" size="sm" onClick={openSticker} aria-label="글자 스티커 만들기" data-testid="rub-typed-png"><Download aria-hidden="true" />PNG</Button>
      </div>}
      {/* PNG로 받을 글줄: 쓴 그대로(빈칸 포함) 안 보이게 그려 둔다. 판 칸은 보이는 것만 그려서 못 쓴다. */}
      {stickerOpen && <div ref={inkRef} className={styles.bakeHidden} aria-hidden="true">
        {stickerChars.map((char, at) => <span key={`${at}-${char}`} data-ink-at={at}>{char.trim() ? renderGlyph(char, 100) : null}</span>)}
      </div>}
      <div
        ref={stageRef}
        className={styles.rubStage}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        role="group"
        aria-label={`${batch.name} 묶음, ${zoomText} 보기`}
        data-testid="rub-stage"
        data-zoom={cam.zoom}
        data-cam={`${cam.x},${cam.y}`}
        data-batch={batch.id}
      >
        <div ref={layerRef} className={styles.rubLayer} style={{ width: cols * BASE, height: rows * BASE }}>
          {batch.rows.map((row, r) => row.map((char, c) => <div key={`${batch.id}-${r}-${c}`} className={styles.rubCell} style={{ left: c * BASE + GAP / 2, top: r * BASE + GAP / 2, width: BASE - GAP, height: BASE - GAP }} data-testid={`rub-cell-${r}-${c}`} data-char={char} data-picked={picked === char || undefined}>
            {near(c, r) ? <RubCell char={char} render={renderGlyph} /> : null}
          </div>))}
        </div>
        {isTyped && rows === 0 && <p className={styles.rubTypedEmpty} data-testid="rub-typed-empty">위 칸에 쓴 한글이 카드로 나와요</p>}
        {edgeTo && <span className={styles.rubEdge} data-side={edge > 0 ? 'right' : 'left'} data-go={Math.abs(edge) >= EDGE_PULL || undefined} data-testid="rub-edge">
          {Math.abs(edge) >= EDGE_PULL ? '놓으면 ' : '더 당기면 '}{edgeTo.name}
        </span>}
        {cam.zoom < ZOOM_MAX && <Button variant="outline" size="icon" className={styles.rubZoomOut} onPointerDown={(event) => event.stopPropagation()} onClick={() => zoomBy(1)} aria-label="작게 보기" data-testid="rub-zoom-out"><ZoomOut aria-hidden="true" /></Button>}
      </div>
    </div>
    <div className={styles.rubTapeRow}>
      <div className={styles.rubRead}>
        <strong data-testid="rub-name">{RUB_NAMES[key]}</strong>
        <span className={styles.rubEnds}>{RUB_ENDS[key][0]} ↔ {RUB_ENDS[key][1]}{lock !== undefined && value >= lock && lock < RUB_ROWS ? ' · 더 가면 획이 붙어요' : ''}</span>
        <Button variant="ghost" size="icon" onClick={() => { onBegin(); t0.current = performance.now(); setLook(rollRub(lookRef.current, home, Math.random, locks)) }} aria-label="주사위 · 아홉 값 아무렇게나" data-testid="rub-dice"><Dices aria-hidden="true" /></Button>
        <output className={styles.rubValue} data-testid="rub-value" data-value={value}>{shown(key, value)}</output>
      </div>
      <p className={styles.rubNote} data-testid="mold-readout" aria-live="polite">{note ?? ''}</p>
      {/* 칸이 나뉜 속성(탈네모: 네모 / 탈네모)은 눈금 대신 그 칸만 */}
      {RUB_STEPS[key] ? <ChoiceGroup variant="segment" className={styles.rubSteps} aria-label={`${RUB_NAMES[key]} 값`} data-testid="rub-steps">
        {RUB_STEPS[key]!.map((k, i, all) => <ChoiceItem key={k} checked={value === k} onClick={() => { if (value !== k) { onBegin(); change(k) } }} data-testid={`rub-step-${k}`}>{all.length === 2 ? RUB_ENDS[key][i] : k}</ChoiceItem>)}
      </ChoiceGroup> : <TickTape value={value} max={RUB_ROWS} lock={lock} onValueChange={change} onBegin={onBegin} label={`${RUB_NAMES[key]} 값`} valueText={`${RUB_NAMES[key]} ${value}`} data-testid="rub-tape" />}
    </div>
    <Dialog open={stickerOpen} onOpenChange={setStickerOpen}>
      <DialogContent className={styles.rubStickerDialog} data-testid="rub-sticker">
        <DialogHeader>
          <DialogTitle>글자 스티커</DialogTitle>
          <DialogDescription>그림을 길게 눌러 사진에 저장하세요. 바둑판은 투명한 곳이에요.</DialogDescription>
        </DialogHeader>
        <div className={styles.rubSticker} data-testid="rub-sticker-view">
          {sticker ? <img src={sticker.url} alt={`${stickerText.trim()} 글자 스티커`} data-testid="rub-sticker-img" /> : <span className={styles.rubStickerNote}>{stickerChars.some((char) => char.trim()) ? '그리는 중…' : '글자를 써 보세요'}</span>}
        </div>
        <Textarea value={stickerText} onChange={(event) => setStickerText(event.target.value)} rows={3} placeholder="글자를 써 보세요 · 엔터로 줄바꿈" aria-label="스티커 글자" data-testid="rub-sticker-text" />
        <div className={styles.rubTypedRow}>
          <Button variant="outline" size="sm" onClick={() => setStickerText('')} disabled={!stickerText} data-testid="rub-sticker-clear"><Delete aria-hidden="true" />전체 삭제</Button>
          <Button variant="outline" size="sm" onClick={pasteSticker} data-testid="rub-sticker-paste"><ClipboardPaste aria-hidden="true" />붙여넣기</Button>
        </div>
        <div className={styles.rubStickerRow} role="radiogroup" aria-label="글자 색">
          <span className={styles.rubStickerLabel}>글자 색</span>
          {STICKER_COLORS.map((color) => <Pressable key={color.value} role="radio" aria-checked={stickerFill === color.value} aria-label={`글자 ${color.name}`} className={styles.rubSwatch} style={{ background: color.value }} onClick={() => setStickerFill(color.value)} data-testid={`rub-sticker-fill-${color.name}`} />)}
        </div>
        <div className={styles.rubStickerRow} role="radiogroup" aria-label="테두리">
          <label className={styles.rubStickerLabel}><Checkbox checked={!!stickerEdge} onCheckedChange={(checked) => setStickerEdge(checked === true ? 'on' : null)} data-testid="rub-sticker-edge" />테두리</label>
          {STICKER_COLORS.map((color) => <Pressable key={color.value} role="radio" aria-checked={!!stickerEdge && edgeColor === color.value} aria-label={`테두리 ${color.name}`} className={styles.rubSwatch} style={{ background: color.value }} onClick={() => { setEdgeColor(color.value); setStickerEdge('on') }} data-testid={`rub-sticker-edge-${color.name}`} />)}
        </div>
        <div className={styles.rubTypedRow}>
          <Button variant="outline" size="sm" onClick={copySticker} disabled={!sticker} data-testid="rub-sticker-copy"><Copy aria-hidden="true" />복사</Button>
          <span className={styles.rubStickerNote} aria-live="polite" data-testid="rub-sticker-note">{copyNote}</span>
        </div>
      </DialogContent>
    </Dialog>
  </section>
}
