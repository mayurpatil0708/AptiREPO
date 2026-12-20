import { useEffect, useRef, useState } from 'react'

export interface DeadlineState {
  remainingMs: number
  expired: boolean
  clockJumpWarning: boolean
}

export function useDeadline(
  deadlineAt: number | null,
  lastSavedAt: number,
  active: boolean,
  onExpire: () => void,
  onThreshold?: (thresholdSec: number) => void,
  alertsFired?: readonly number[],
  timerAlerts?: boolean,
): DeadlineState {
  const [now, setNow] = useState(() => Math.max(Date.now(), lastSavedAt))
  const [clockJumpWarning, setClockJumpWarning] = useState(false)
  const expireCalledRef = useRef(false)
  const floorRef = useRef(Math.max(Date.now(), lastSavedAt))
  const firedRef = useRef<Set<number>>(new Set(alertsFired ?? []))
  const onExpireRef = useRef(onExpire)
  const onThresholdRef = useRef(onThreshold)
  onExpireRef.current = onExpire
  onThresholdRef.current = onThreshold

  useEffect(() => {
    expireCalledRef.current = false
    firedRef.current = new Set(alertsFired ?? [])
  }, [deadlineAt])

  useEffect(() => {
    if (!active || deadlineAt === null) return

    const tick = () => {
      const wall = Date.now()
      if (wall + 5000 < floorRef.current) {
        setClockJumpWarning(true)
      }
      const effective = Math.max(wall, floorRef.current)
      floorRef.current = effective
      setNow(effective)

      const rem = Math.max(0, deadlineAt - effective)
      if (rem <= 0 && !expireCalledRef.current) {
        expireCalledRef.current = true
        onExpireRef.current()
        return
      }
      if (timerAlerts && onThresholdRef.current) {
        const remSec = Math.ceil(rem / 1000)
        const crossed = [300, 60].filter(th => remSec <= th && !firedRef.current.has(th))
        if (crossed.length > 0) {
          const urgent = Math.min(...crossed)
          for (const th of crossed) firedRef.current.add(th)
          onThresholdRef.current(urgent)
        }
      }
    }

    tick()
    let id: number | null = null
    const startInterval = () => {
      if (id !== null) window.clearInterval(id)
      if (!document.hidden) {
        id = window.setInterval(tick, 250)
      }
    }
    startInterval()

    const onVis = () => {
      tick()
      startInterval()
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('pageshow', tick)
    return () => {
      if (id !== null) window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('pageshow', tick)
    }
  }, [active, deadlineAt, timerAlerts])

  if (deadlineAt === null) {
    return { remainingMs: 0, expired: false, clockJumpWarning: false }
  }
  const remainingMs = Math.max(0, deadlineAt - now)
  return { remainingMs, expired: remainingMs <= 0, clockJumpWarning }
}
