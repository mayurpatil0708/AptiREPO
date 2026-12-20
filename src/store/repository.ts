import type {
  AttemptRecord,
  Bookmark,
  Confidence,
  Difficulty,
  ItemState,
  Mode,
  Note,
  Option,
  Pool,
  QuestionRef,
  Snapshot,
  TestSession,
  TopicProgress,
  WrongQueueItem,
} from '../domain/models.ts'
import { mastery, requeue } from '../domain/rules.ts'
import { gradeItem } from '../features/runner/grading.ts'
import { db, type MetaControlRow } from './db.ts'
import { broadcastSync, getSettings } from './preferences.ts'

const LEASE_TTL_MS = 12_000

export async function ensureControl(): Promise<MetaControlRow> {
  const existing = await db.meta.get('control')
  if (existing && 'openId' in existing) return existing
  const fresh: MetaControlRow = {
    key: 'control',
    openId: null,
    catalogVersion: null,
    generation: 1,
    queueBackfilled: true,
  }
  await db.meta.put(fresh)
  return fresh
}

export async function getOpenSession(): Promise<TestSession | undefined> {
  const control = await ensureControl()
  if (!control.openId) return undefined
  const sess = await db.sessions.get(control.openId)
  if (!sess || sess.status === 'submitted') {
    await db.transaction('rw', db.meta, async () => {
      const c = await db.meta.get('control')
      if (c && 'openId' in c && c.openId === control.openId) {
        await db.meta.put({ ...c, openId: null })
      }
    })
    return undefined
  }
  return sess
}

export async function acquireWriterLease(sessionId: string, owner: string): Promise<boolean> {
  const now = Date.now()
  const key = `writer:${sessionId}`
  return db.transaction('rw', db.meta, async () => {
    const existing = await db.meta.get(key)
    if (!existing || existing.key !== key) {
      await db.meta.put({ key, owner, expiresAt: now + LEASE_TTL_MS })
      return true
    }
    if ('owner' in existing && (existing.owner === owner || existing.expiresAt < now)) {
      await db.meta.put({ key, owner, expiresAt: now + LEASE_TTL_MS })
      return true
    }
    return false
  })
}

export async function releaseWriterLease(sessionId: string, owner: string): Promise<void> {
  const key = `writer:${sessionId}`
  await db.transaction('rw', db.meta, async () => {
    const existing = await db.meta.get(key)
    if (existing && 'owner' in existing && existing.owner === owner) {
      await db.meta.delete(key)
    }
  })
}

export interface CreateSessionInput {
  mode: Mode
  label: string
  version: string
  pools: Pool[]
  shuffled: boolean
  snapshots: Snapshot[]
  durationMinutes: number | null
  penaltyHundredths: number
  replaceExistingOpen?: boolean
}

export async function createSession(input: CreateSessionInput): Promise<TestSession> {
  if (input.snapshots.length === 0) throw new Error('Cannot start an empty session.')
  const settings = await getSettings()
  const now = Date.now()
  const id = crypto.randomUUID()
  const timedTargetMs =
    input.durationMinutes !== null
      ? Math.max(1000, Math.floor((input.durationMinutes * 60_000) / input.snapshots.length))
      : null

  const items: ItemState[] = input.snapshots.map((snap, i) => ({
    ref: snap.ref,
    visited: i === 0,
    marked: false,
    choice: null,
    confidence: null,
    checkedAt: null,
    activeMs: 0,
    targetMs: timedTargetMs ?? settings.targetsSec[snap.ref.difficulty] * 1000,
  }))

  const session: TestSession = {
    id,
    version: input.version,
    revision: 1,
    mode: input.mode,
    label: input.label,
    status: 'active',
    pools: input.pools,
    shuffled: input.shuffled,
    items,
    cursor: 0,
    createdAt: now,
    startedAt: now,
    deadlineAt: input.durationMinutes !== null ? now + input.durationMinutes * 60_000 : null,
    lastSavedAt: now,
    submittedAt: null,
    finish: null,
    hiddenCount: 0,
    penaltyHundredths: input.mode === 'mock' || input.mode === 'custom' ? input.penaltyHundredths : 0,
    alertsFired: [],
  }

  await db.transaction(
    'rw',
    [db.meta, db.sessions, db.snapshots, db.attempts, db.queue, db.progress],
    async () => {
      const control = (await db.meta.get('control')) as MetaControlRow | undefined
      const gen = control?.generation ?? 1
      if (control?.openId) {
        const existing = await db.sessions.get(control.openId)
        if (existing && existing.status !== 'submitted') {
          if (!input.replaceExistingOpen) {
            throw new Error('ACTIVE_SESSION_EXISTS')
          }
          await finalizeSessionInTx(existing, 'manual', now)
        }
      }
      // Deduplicate snapshots by [ref.id+ref.sha256]
      for (const s of input.snapshots) {
        const hit = await db.snapshots.get([s.ref.id, s.ref.sha256])
        if (!hit) {
          await db.snapshots.put(s)
        }
      }
      await db.sessions.add(session)
      await db.meta.put({
        key: 'control',
        openId: session.id,
        catalogVersion: control?.catalogVersion ?? input.version,
        generation: gen,
        queueBackfilled: true,
      })
    },
  )

  broadcastSync('session-created')
  return session
}

async function applyAttemptAndQueueInTx(attempt: AttemptRecord): Promise<void> {
  const existingAttempt = await db.attempts.get([attempt.sessionId, attempt.ordinal])
  if (existingAttempt) return
  await db.attempts.add(attempt)
  const existingQueue = await db.queue.get(attempt.ref.id)
  const nextQueue = requeue(existingQueue, attempt)
  if (nextQueue === undefined) {
    if (existingQueue) await db.queue.delete(attempt.ref.id)
  } else if (nextQueue !== existingQueue) {
    await db.queue.put(nextQueue)
  }
  await db.progress.delete(attempt.ref.topicKey)
}

async function finalizeSessionInTx(
  session: TestSession,
  finish: 'manual' | 'timeout',
  now: number,
): Promise<TestSession> {
  if (session.status === 'submitted') return session
  const submittedAt =
    finish === 'timeout' && session.deadlineAt !== null ? session.deadlineAt : now

  for (let i = 0; i < session.items.length; i++) {
    const item = session.items[i]!
    if (item.checkedAt !== null) continue
    const snap = await db.snapshots.get([item.ref.id, item.ref.sha256])
    if (!snap) continue
    const attempt = gradeItem(
      session.id,
      i,
      session.mode,
      item,
      snap,
      session.penaltyHundredths,
      submittedAt,
    )
    await applyAttemptAndQueueInTx(attempt)
  }

  const next: TestSession = {
    ...session,
    status: 'submitted',
    submittedAt,
    finish,
    lastSavedAt: Math.max(session.lastSavedAt, now),
    revision: session.revision + 1,
  }
  await db.sessions.put(next)
  const control = await db.meta.get('control')
  if (control && 'openId' in control && control.openId === session.id) {
    await db.meta.put({ ...control, openId: null })
  }
  return next
}

export async function reconcileSessionDeadline(sessionId: string): Promise<TestSession | undefined> {
  const now = Date.now()
  return db.transaction(
    'rw',
    [db.meta, db.sessions, db.snapshots, db.attempts, db.queue, db.progress],
    async () => {
      const sess = await db.sessions.get(sessionId)
      if (!sess) return undefined
      if (sess.status === 'submitted') return sess
      if (sess.deadlineAt !== null && now >= sess.deadlineAt) {
        const finalized = await finalizeSessionInTx(sess, 'timeout', now)
        broadcastSync('session-timeout')
        return finalized
      }
      return sess
    },
  )
}

export async function reconcileAllOpenDeadlines(): Promise<void> {
  const open = await getOpenSession()
  if (open && open.deadlineAt !== null && Date.now() >= open.deadlineAt) {
    await reconcileSessionDeadline(open.id)
  }
}

export async function updateSessionItem(
  sessionId: string,
  ordinal: number,
  patch: Partial<Pick<ItemState, 'choice' | 'marked' | 'confidence' | 'visited' | 'activeMs'>>,
  extra?: {
    cursor?: number
    hiddenCountDelta?: number
    alertFired?: number
  },
): Promise<TestSession> {
  const now = Date.now()
  return db.transaction(
    'rw',
    [db.meta, db.sessions, db.snapshots, db.attempts, db.queue, db.progress],
    async () => {
      const sess = await db.sessions.get(sessionId)
      if (!sess) throw new Error('Session not found')
      if (sess.status === 'submitted') return sess
      if (sess.deadlineAt !== null && now >= sess.deadlineAt) {
        return finalizeSessionInTx(sess, 'timeout', now)
      }
      const items = sess.items.slice()
      const cur = items[ordinal]
      if (!cur) throw new Error('Item ordinal out of range')
      // Do not allow changing choice/confidence on an already checked item
      if (cur.checkedAt !== null) {
        items[ordinal] = {
          ...cur,
          visited: true,
          marked: patch.marked ?? cur.marked,
        }
      } else {
        items[ordinal] = {
          ...cur,
          ...patch,
          activeMs:
            patch.activeMs !== undefined
              ? Math.max(cur.activeMs, Math.round(patch.activeMs))
              : cur.activeMs,
        }
      }
      const nextCursor = extra?.cursor !== undefined
        ? Math.max(0, Math.min(items.length - 1, extra.cursor))
        : sess.cursor
      if (items[nextCursor]) {
        items[nextCursor] = { ...items[nextCursor]!, visited: true }
      }
      const alertsFired =
        extra?.alertFired !== undefined && !sess.alertsFired.includes(extra.alertFired)
          ? [...sess.alertsFired, extra.alertFired]
          : sess.alertsFired

      const next: TestSession = {
        ...sess,
        items,
        cursor: nextCursor,
        hiddenCount: sess.hiddenCount + (extra?.hiddenCountDelta ?? 0),
        alertsFired,
        lastSavedAt: Math.max(sess.lastSavedAt, now),
        revision: sess.revision + 1,
      }
      await db.sessions.put(next)
      return next
    },
  )
}

export async function checkPracticeItem(
  sessionId: string,
  ordinal: number,
  activeMs: number,
  choice: Option,
  confidence: Confidence | null,
): Promise<{ session: TestSession; attempt: AttemptRecord }> {
  const now = Date.now()
  const result = await db.transaction(
    'rw',
    [db.meta, db.sessions, db.snapshots, db.attempts, db.queue, db.progress],
    async () => {
      const sess = await db.sessions.get(sessionId)
      if (!sess) throw new Error('Session not found')
      if (sess.mode !== 'practice' && sess.mode !== 'revision') {
        throw new Error('Check is only available in practice or revision mode.')
      }
      if (sess.status === 'submitted') {
        const prev = await db.attempts.get([sessionId, ordinal])
        if (!prev) throw new Error('Session already submitted.')
        return { session: sess, attempt: prev }
      }
      if (sess.deadlineAt !== null && now >= sess.deadlineAt) {
        const fin = await finalizeSessionInTx(sess, 'timeout', now)
        const prev = await db.attempts.get([sessionId, ordinal])
        if (!prev) throw new Error('Deadline expired before check.')
        return { session: fin, attempt: prev }
      }
      const existingAttempt = await db.attempts.get([sessionId, ordinal])
      if (existingAttempt) {
        return { session: sess, attempt: existingAttempt }
      }
      const item = sess.items[ordinal]
      if (!item) throw new Error('Invalid ordinal')
      const snap = await db.snapshots.get([item.ref.id, item.ref.sha256])
      if (!snap) throw new Error('Missing question snapshot.')

      const updatedItem: ItemState = {
        ...item,
        visited: true,
        choice,
        confidence,
        activeMs: Math.max(item.activeMs, Math.round(activeMs)),
        checkedAt: now,
      }
      const attempt = gradeItem(sessionId, ordinal, sess.mode, updatedItem, snap, 0, now)
      await applyAttemptAndQueueInTx(attempt)

      const items = sess.items.slice()
      items[ordinal] = updatedItem
      const next: TestSession = {
        ...sess,
        items,
        lastSavedAt: Math.max(sess.lastSavedAt, now),
        revision: sess.revision + 1,
      }
      await db.sessions.put(next)
      return { session: next, attempt }
    },
  )
  broadcastSync('attempt-checked')
  return result
}

export async function pauseUntimedSession(sessionId: string, cursor: number, activeMs: number): Promise<TestSession> {
  const now = Date.now()
  return db.transaction('rw', db.sessions, async () => {
    const sess = await db.sessions.get(sessionId)
    if (!sess) throw new Error('Session not found')
    if (sess.deadlineAt !== null || sess.status === 'submitted') return sess
    const items = sess.items.slice()
    const cur = items[cursor]
    if (cur && cur.checkedAt === null) {
      items[cursor] = { ...cur, visited: true, activeMs: Math.max(cur.activeMs, Math.round(activeMs)) }
    }
    const next: TestSession = {
      ...sess,
      items,
      cursor,
      status: 'paused',
      lastSavedAt: Math.max(sess.lastSavedAt, now),
      revision: sess.revision + 1,
    }
    await db.sessions.put(next)
    broadcastSync('session-paused')
    return next
  })
}

export async function resumeSession(sessionId: string): Promise<TestSession | undefined> {
  const now = Date.now()
  return db.transaction('rw', [db.meta, db.sessions, db.snapshots, db.attempts, db.queue, db.progress], async () => {
    const sess = await db.sessions.get(sessionId)
    if (!sess) return undefined
    if (sess.deadlineAt !== null && now >= sess.deadlineAt) {
      return finalizeSessionInTx(sess, 'timeout', now)
    }
    if (sess.status === 'paused') {
      const next: TestSession = {
        ...sess,
        status: 'active',
        lastSavedAt: Math.max(sess.lastSavedAt, now),
        revision: sess.revision + 1,
      }
      await db.sessions.put(next)
      return next
    }
    return sess
  })
}

export async function submitSession(sessionId: string, finish: 'manual' | 'timeout' = 'manual'): Promise<TestSession> {
  const now = Date.now()
  const res = await db.transaction(
    'rw',
    [db.meta, db.sessions, db.snapshots, db.attempts, db.queue, db.progress],
    async () => {
      const sess = await db.sessions.get(sessionId)
      if (!sess) throw new Error('Session not found')
      const resolvedFinish =
        sess.deadlineAt !== null && now >= sess.deadlineAt ? 'timeout' : finish
      return finalizeSessionInTx(sess, resolvedFinish, now)
    },
  )
  broadcastSync('session-submitted')
  return res
}

export async function toggleBookmark(ref: QuestionRef, snapshot?: Snapshot): Promise<boolean> {
  return db.transaction('rw', [db.bookmarks, db.snapshots], async () => {
    const existing = await db.bookmarks.get(ref.id)
    if (existing) {
      await db.bookmarks.delete(ref.id)
      broadcastSync('bookmark')
      return false
    }
    if (snapshot) {
      const hasSnap = await db.snapshots.get([ref.id, ref.sha256])
      if (!hasSnap) await db.snapshots.put(snapshot)
    }
    const row: Bookmark = { ref, createdAt: Date.now() }
    await db.bookmarks.put(row)
    broadcastSync('bookmark')
    return true
  })
}

export async function saveNote(ref: QuestionRef, text: string, flagged: boolean, snapshot?: Snapshot): Promise<void> {
  const clean = text.slice(0, 4000)
  await db.transaction('rw', [db.notes, db.snapshots], async () => {
    if (clean.trim().length === 0 && !flagged) {
      await db.notes.delete(ref.id)
    } else {
      if (snapshot) {
        const hasSnap = await db.snapshots.get([ref.id, ref.sha256])
        if (!hasSnap) await db.snapshots.put(snapshot)
      }
      const row: Note = { ref, text: clean, flagged, updatedAt: Date.now() }
      await db.notes.put(row)
    }
  })
  broadcastSync('note')
}

export async function removeWrongQueueItem(id: string): Promise<WrongQueueItem | undefined> {
  return db.transaction('rw', db.queue, async () => {
    const prev = await db.queue.get(id)
    if (prev) await db.queue.delete(id)
    return prev
  })
}

export async function restoreWrongQueueItem(item: WrongQueueItem): Promise<void> {
  await db.queue.put(item)
}

/** Recompute TopicProgress strictly from latest nonblank committed attempts matching current file digests. */
export async function computeTopicProgressMap(
  topicDigests: Map<string, { version: string; digests: Record<Difficulty, string> }>,
): Promise<Map<string, TopicProgress>> {
  const attempts = await db.attempts.toArray()
  // Sort ascending by (gradedAt, sessionId, ordinal) and keep last nonblank per ID
  const sorted = attempts
    .filter(a => a.correct !== null)
    .sort((a, b) => {
      if (a.gradedAt !== b.gradedAt) return a.gradedAt - b.gradedAt
      if (a.sessionId !== b.sessionId) return a.sessionId < b.sessionId ? -1 : 1
      return a.ordinal - b.ordinal
    })

  const latestById = new Map<string, AttemptRecord>()
  for (const a of sorted) {
    const meta = topicDigests.get(a.ref.topicKey)
    if (!meta) continue
    if (meta.digests[a.ref.difficulty] !== a.ref.sha256) continue
    latestById.set(a.ref.id, a)
  }

  const map = new Map<string, TopicProgress>()
  for (const [topicKey, meta] of topicDigests.entries()) {
    map.set(topicKey, {
      topicKey,
      version: meta.version,
      byDifficulty: {
        easy: { n: 0, c: 0, f: 0 },
        medium: { n: 0, c: 0, f: 0 },
        hard: { n: 0, c: 0, f: 0 },
      },
      mastery: 0,
      lastAnsweredAt: null,
    })
  }

  for (const a of latestById.values()) {
    const tp = map.get(a.ref.topicKey)
    if (!tp) continue
    const band = tp.byDifficulty[a.ref.difficulty]
    band.n += 1
    if (a.correct) {
      band.c += 1
      if (a.activeMs <= a.targetMs) {
        band.f += 1
      }
    }
    if (tp.lastAnsweredAt === null || a.gradedAt > tp.lastAnsweredAt) {
      tp.lastAnsweredAt = a.gradedAt
    }
  }

  for (const tp of map.values()) {
    tp.mastery = mastery(tp.byDifficulty)
  }

  return map
}
