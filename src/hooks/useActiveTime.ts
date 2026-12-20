import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Tracks active foreground milliseconds for the currently open ungraded item.
 * Pauses on blur, hidden tab, or when `running` is false.
 */
export function useActiveTime(
  itemKey: string,
  baseActiveMs: number,
  running: boolean,
  onCheckpoint?: (totalMs: number) => void,
) {
  const accRef = useRef(baseActiveMs)
  const startPerfRef = useRef<number | null>(null)
  const [displayMs, setDisplayMs] = useState(baseActiveMs)
  const checkpointRef = useRef(onCheckpoint)
  checkpointRef.current = onCheckpoint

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
    accRef.current = baseActiveMs
    startPerfRef.current = running && !document.hidden && document.hasFocus() ? performance.now() : null
    setDisplayMs(baseActiveMs)
  }, [itemKey, baseActiveMs])

  useEffect(() => {
    if (!running) {
      const total = closeInterval()
      setDisplayMs(total)
      return
    }

    const startIfVisible = () => {
      if (!document.hidden && document.hasFocus() && startPerfRef.current === null) {
        startPerfRef.current = performance.now()
      }
    }
    const pauseNow = () => {
      const total = closeInterval()
      setDisplayMs(total)
    }

    startIfVisible()
    const uiTimer = window.setInterval(() => {
      setDisplayMs(getElapsed())
    }, 500)
    const saveTimer = window.setInterval(() => {
      if (startPerfRef.current !== null && checkpointRef.current) {
        checkpointRef.current(getElapsed())
      }
    }, 5000)

    const onVis = () => {
      if (document.hidden) pauseNow()
      else startIfVisible()
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', startIfVisible)
    window.addEventListener('blur', pauseNow)

    return () => {
      window.clearInterval(uiTimer)
      window.clearInterval(saveTimer)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', startIfVisible)
      window.removeEventListener('blur', pauseNow)
      pauseNow()
    }
  }, [running, itemKey, closeInterval, getElapsed])

  return { displayMs, getElapsed, closeInterval }
}
