import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { acquireWriterLease, releaseWriterLease } from '../store/repository.ts'

const pendingReleases = new Map<string, number>()

function getTabOwnerId(fallbackRef: MutableRefObject<string | null>): string {
  try {
    const key = 'ccpp:tab-owner-id'
    const existing = sessionStorage.getItem(key)
    if (existing) return existing
    const id = fallbackRef.current ?? crypto.randomUUID()
    fallbackRef.current = id
    sessionStorage.setItem(key, id)
    return id
  } catch {
    if (!fallbackRef.current) {
      fallbackRef.current = crypto.randomUUID()
    }
    return fallbackRef.current
  }
}

export function useWriter(sessionId: string | undefined, enabled: boolean): boolean {
  const [hasLease, setHasLease] = useState(true)
  const fallbackOwnerRef = useRef<string | null>(null)

  useEffect(() => {
    if (!sessionId || !enabled) {
      setHasLease(true)
      return
    }
    let active = true
    const owner = getTabOwnerId(fallbackOwnerRef)
    const releaseKey = `${sessionId}:${owner}`

    // Cancel any deferred release from an immediate React StrictMode remount
    const pending = pendingReleases.get(releaseKey)
    if (pending !== undefined) {
      window.clearTimeout(pending)
      pendingReleases.delete(releaseKey)
    }

    const renew = async () => {
      try {
        const ok = await acquireWriterLease(sessionId, owner)
        if (active) setHasLease(ok)
      } catch {
        if (active) setHasLease(true)
      }
    }

    void renew()
    const timer = window.setInterval(renew, 3000)

    return () => {
      active = false
      window.clearInterval(timer)
      const prev = pendingReleases.get(releaseKey)
      if (prev !== undefined) window.clearTimeout(prev)
      const tid = window.setTimeout(() => {
        pendingReleases.delete(releaseKey)
        releaseWriterLease(sessionId, owner).catch(() => {})
      }, 100)
      pendingReleases.set(releaseKey, tid)
    }
  }, [sessionId, enabled])

  return hasLease
}
