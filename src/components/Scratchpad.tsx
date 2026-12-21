import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Redo2, Save, Trash2, Undo2, X } from 'lucide-react'
import { Button } from './Button.tsx'

export interface Stroke {
  points: { x: number; y: number }[]
}

export function Scratchpad({
  open,
  onClose,
  strokes,
  onStrokesChange,
  textScratch,
  onTextChange,
  onSaveAsNote,
}: {
  open: boolean
  onClose: () => void
  strokes: Stroke[]
  onStrokesChange: (next: Stroke[]) => void
  textScratch: string
  onTextChange: (next: string) => void
  onSaveAsNote?: (text: string) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const rafRef = useRef<number | null>(null)
  const [redoStack, setRedoStack] = useState<Stroke[]>([])
  const [mode, setMode] = useState<'draw' | 'text'>('draw')
  const [confirmClear, setConfirmClear] = useState(false)
  const drawingRef = useRef(false)
  const currentStrokeRef = useRef<Stroke | null>(null)
  const strokesRef = useRef(strokes)
  strokesRef.current = strokes

  const paint = useCallback((list: Stroke[], activeStroke?: Stroke | null) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    const rect = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.floor(rect.width))
    const h = Math.max(1, Math.floor(rect.height))
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#142038'
    ctx.strokeStyle = ink
    ctx.lineWidth = 2.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    const drawOne = (st: Stroke) => {
      if (st.points.length < 2) {
        const p = st.points[0]
        if (p) {
          ctx.beginPath()
          ctx.arc(p.x * w, p.y * h, 1.4, 0, Math.PI * 2)
          ctx.fillStyle = ink
          ctx.fill()
        }
        return
      }
      ctx.beginPath()
      ctx.moveTo(st.points[0]!.x * w, st.points[0]!.y * h)
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i]!.x * w, st.points[i]!.y * h)
      }
      ctx.stroke()
    }
    for (const s of list) drawOne(s)
    if (activeStroke) drawOne(activeStroke)
  }, [])

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    } else if (!open && wasOpenRef.current) {
      if (returnFocusRef.current?.isConnected) {
        returnFocusRef.current.focus?.()
      }
      returnFocusRef.current = null
    }
    wasOpenRef.current = open
  }, [open])

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!open || mode !== 'draw') return
    paint(strokes)
    const onResize = () => paint(strokesRef.current, currentStrokeRef.current)
    window.addEventListener('resize', onResize)
    const observer = new MutationObserver(() => {
      paint(strokesRef.current, currentStrokeRef.current)
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => {
      window.removeEventListener('resize', onResize)
      observer.disconnect()
    }
  }, [open, mode, strokes, paint])

  if (!open) return null

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drawingRef.current = true
    currentStrokeRef.current = { points: [getNormPoint(e)] }
    setRedoStack([])
    paint(strokes, currentStrokeRef.current)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !currentStrokeRef.current) return
    currentStrokeRef.current.points.push(getNormPoint(e))
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null
        paint(strokesRef.current, currentStrokeRef.current)
      })
    }
  }

  const handlePointerUp = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (!drawingRef.current || !currentStrokeRef.current) return
    drawingRef.current = false
    const finished = currentStrokeRef.current
    currentStrokeRef.current = null
    onStrokesChange([...strokes, finished])
  }

  const handleUndo = () => {
    if (strokes.length === 0) return
    const last = strokes[strokes.length - 1]!
    onStrokesChange(strokes.slice(0, -1))
    setRedoStack(r => [...r, last])
  }

  const handleRedo = () => {
    if (redoStack.length === 0) return
    const last = redoStack[redoStack.length - 1]!
    setRedoStack(r => r.slice(0, -1))
    onStrokesChange([...strokes, last])
  }

  return (
    <section
      aria-label="Rough work scratchpad"
      className="surface-card p-4 space-y-3 border-[var(--action)]/40"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-[var(--ink)]">Scratchpad</h3>
          <div className="inline-flex rounded-lg border border-[var(--line)] overflow-hidden text-xs" role="group" aria-label="Scratchpad mode">
            <button
              type="button"
              aria-pressed={mode === 'draw'}
              onClick={() => setMode('draw')}
              className={`px-3.5 min-h-[44px] font-medium cursor-pointer ${mode === 'draw' ? 'bg-[var(--action)] text-[var(--on-action)]' : 'bg-[var(--surface)] text-[var(--ink)]'}`}
            >
              Draw
            </button>
            <button
              type="button"
              aria-pressed={mode === 'text'}
              onClick={() => setMode('text')}
              className={`px-3.5 min-h-[44px] font-medium cursor-pointer ${mode === 'text' ? 'bg-[var(--action)] text-[var(--on-action)]' : 'bg-[var(--surface)] text-[var(--ink)]'}`}
            >
              Text
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'draw' && (
            <>
              <Button size="sm" variant="ghost" className="min-w-[44px]" onClick={handleUndo} disabled={strokes.length === 0} aria-label="Undo stroke">
                <Undo2 size={15} aria-hidden="true" />
              </Button>
              <Button size="sm" variant="ghost" className="min-w-[44px]" onClick={handleRedo} disabled={redoStack.length === 0} aria-label="Redo stroke">
                <Redo2 size={15} aria-hidden="true" />
              </Button>
            </>
          )}
          {!confirmClear ? (
            <Button
              size="sm"
              variant="ghost"
              className="min-w-[44px]"
              onClick={() => setConfirmClear(true)}
              aria-label="Clear scratchpad"
            >
              <Trash2 size={15} aria-hidden="true" />
            </Button>
          ) : (
            <div className="inline-flex items-center gap-1">
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  onStrokesChange([])
                  onTextChange('')
                  setRedoStack([])
                  setConfirmClear(false)
                }}
              >
                Clear
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
                Cancel
              </Button>
            </div>
          )}
          <Button size="sm" variant="secondary" onClick={onClose}>
            <X size={15} aria-hidden="true" /> Return to question
          </Button>
        </div>
      </div>

      {mode === 'draw' ? (
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-48 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] touch-none cursor-crosshair"
          aria-label="Drawing surface for rough calculations"
        />
      ) : (
        <div className="space-y-2">
          <textarea
            value={textScratch}
            onChange={e => onTextChange(e.target.value)}
            rows={6}
            aria-label="Rough work text area"
            placeholder="Type equations or rough working here…"
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] p-3 text-sm mono-block text-[var(--ink)]"
          />
          {onSaveAsNote && textScratch.trim() && (
            <Button size="sm" variant="secondary" onClick={() => onSaveAsNote(textScratch.trim())}>
              <Save size={14} aria-hidden="true" /> Save as note
            </Button>
          )}
        </div>
      )}

      <p className="text-xs text-[var(--muted)] m-0">
        Rough work stays in memory for this item and clears on page reload. Clearing never removes your answer.
      </p>
    </section>
  )
}
