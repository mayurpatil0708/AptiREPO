import { useEffect, useState } from 'react'
import { acquireWriterLease, releaseWriterLease } from '../store/repository.ts'

function getTabOwnerId(): string {
  try {
    const key = 'ccpp:tab-owner-id'
    const existing = sessionStorage.getItem(key)
    if (existing) return existing
    const id = crypto.randomUUID()
    sessionStorage.setItem(key, id)
    return id
  } catch {
    return crypto.randomUUID()
  }
}

export function useWriter(sessionId: string | undefined, enabled: boolean): boolean {
  const [hasLease, setHasLease] = useState(true)

  useEffect(() => {
    if (!sessionId || !enabled) {
      setHasLease(true)
      return
    }
    let active = true
    const owner = getTabOwnerId()

    const renew = async () => {
      try {
        const ok = await acquireWriterLease(sessionId, owner)
        if (active) setHasLease(ok)
      } catch {
        if (active) setHasLease(true)
      }
    }

    renew()
    const timer = window.setInterval(renew, 3000)

    return () => {
      active = false
      window.clearInterval(timer)
      releaseWriterLease(sessionId, owner).catch(() => {})
    }
  }, [sessionId, enabled])

  return hasLease
}
