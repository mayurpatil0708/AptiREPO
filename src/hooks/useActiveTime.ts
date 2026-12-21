import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Tracks active foreground milliseconds for the currently open ungraded item.
 * Pauses on blur, hidden tab, or when `running` is false.
 * Pass `emitDisplayMs = false` when the caller only reads `getElapsed()` on demand.
 */
export function useActiveTime(
  itemKey: string,
  baseActiveMs: number,
  running: boolean,
  onCheckpoint?: (totalMs: number) => void,
  emitDisplayMs: boolean = true,
) {
  const baseRef = useRef(baseActiveMs)
  baseRef.current = baseActiveMs
  const accRef = useRef(baseActiveMs)
  const startPerfRef = useRef<number | null>(null)
  const [displayMs, setDisplayMs] = useState(baseActiveMs)
  const checkpointRef = useRef(onCheckpoint)

  useEffect(() => {
    checkpointRef.current = onCheckpoint
  }, [onCheckpoint])

  const getElapsed = useCallback(() => {
    const extra = startPerfRef.current !== null ? Math.max(0, performance.now() - startPerfRef.current) : 0
    return Math.round(accRef.current + extra)
  }, [])

  const closeInterval = useCallback(() => {
    if (startPerfRef.current !== null) {
      accRef.current += Math.max(0, performance.now() - startPerfRef.current)
      startPerfRef.current = null
    }
    return Math.round(accRef.current)
  }, [])

  useEffect(() => {
    accRef.current = baseRef.current
    startPerfRef.current = null
    if (emitDisplayMs) {
      setDisplayMs(baseRef.current)
    }
  }, [itemKey, emitDisplayMs])

  useEffect(() => {
    if (!running) {
      const total = closeInterval()
      if (emitDisplayMs) setDisplayMs(total)
      return
    }

    const startIfVisible = () => {
      if (!document.hidden && document.hasFocus() && startPerfRef.current === null) {
        startPerfRef.current = performance.now()
      }
    }
    const pauseNow = (flushCheckpoint: boolean) => {
      const wasActive = startPerfRef.current !== null
      const total = closeInterval()
      if (emitDisplayMs) setDisplayMs(total)
      if (flushCheckpoint && wasActive && checkpointRef.current) {
        checkpointRef.current(total)
      }
    }

    startIfVisible()
    const uiTimer = emitDisplayMs
      ? window.setInterval(() => {
          setDisplayMs(getElapsed())
        }, 500)
      : null
    const saveTimer = window.setInterval(() => {
      if (startPerfRef.current !== null && checkpointRef.current) {
        checkpointRef.current(getElapsed())
      }
    }, 5000)

    const onVis = () => {
      if (document.hidden) pauseNow(true)
      else startIfVisible()
    }
    const onBlur = () => pauseNow(false)
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', startIfVisible)
    window.addEventListener('blur', onBlur)

    return () => {
      if (uiTimer !== null) window.clearInterval(uiTimer)
      window.clearInterval(saveTimer)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', startIfVisible)
      window.removeEventListener('blur', onBlur)
      pauseNow(true)
    }
  }, [running, itemKey, emitDisplayMs, closeInterval, getElapsed])

  return { displayMs, getElapsed, closeInterval }
}
