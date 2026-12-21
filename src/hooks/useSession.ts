import { useEffect, useState } from 'react'
import type { Snapshot, TestSession } from '../domain/models.ts'
import { db } from '../store/db.ts'
import { reconcileSessionDeadline } from '../store/repository.ts'

export interface LoadedSessionState {
  session: TestSession | null
  snapshots: Map<string, Snapshot>
  loading: boolean
  missingSnapshots: number
  error: string | null
}

export function useSession(sessionId: string | undefined): LoadedSessionState {
  const [state, setState] = useState<LoadedSessionState>({
    session: null,
    snapshots: new Map(),
    loading: true,
    missingSnapshots: 0,
    error: null,
  })

  useEffect(() => {
    if (!sessionId) {
      setState({ session: null, snapshots: new Map(), loading: false, missingSnapshots: 0, error: 'Missing session ID.' })
      return
    }
    let active = true
    setState({ session: null, snapshots: new Map(), loading: true, missingSnapshots: 0, error: null })
    ;(async () => {
      try {
        const sess = await reconcileSessionDeadline(sessionId)
        if (!active) return
        if (!sess) {
          setState({ session: null, snapshots: new Map(), loading: false, missingSnapshots: 0, error: null })
          return
        }
        const map = new Map<string, Snapshot>()
        let missing = 0
        const snaps = await Promise.all(
          sess.items.map(it => db.snapshots.get([it.ref.id, it.ref.sha256])),
        )
        for (let i = 0; i < sess.items.length; i++) {
          const it = sess.items[i]!
          const s = snaps[i]
          if (s) {
            map.set(`${it.ref.id}:${it.ref.sha256}`, s)
          } else {
            missing++
          }
        }
        if (!active) return
        setState({ session: sess, snapshots: map, loading: false, missingSnapshots: missing, error: null })
      } catch (err) {
        if (!active) return
        setState({
          session: null,
          snapshots: new Map(),
          loading: false,
          missingSnapshots: 0,
          error: err instanceof Error ? err.message : 'Unable to read session.',
        })
      }
    })()
    return () => {
      active = false
    }
  }, [sessionId])

  return state
}
