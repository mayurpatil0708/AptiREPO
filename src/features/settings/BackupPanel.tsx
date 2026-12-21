import React, { useCallback, useRef, useState } from 'react'
import { Download, RotateCcw, Upload } from 'lucide-react'
import type { Manifest } from '../../domain/models.ts'
import {
  exportBackup,
  markBackupExported,
  MAX_BACKUP_BYTES,
  resetAllProgress,
  restoreBackup,
  validateBackupPayload,
  type BackupValidationReport,
} from '../../store/backup.ts'
import { formatBytes } from '../../utils/format.ts'
import { Button } from '../../components/Button.tsx'
import { Banner } from '../../components/Status.tsx'
import { Dialog } from '../../components/Dialog.tsx'

export function BackupPanel({
  manifest,
  onChanged,
}: {
  manifest: Manifest | null
  onChanged?: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null)
  const [report, setReport] = useState<BackupValidationReport | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetConfirmText, setResetConfirmText] = useState('')

  const closeReset = useCallback(() => {
    setResetOpen(false)
    setResetConfirmText('')
  }, [])

  const handleExport = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const { blob, filename } = await exportBackup()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      await markBackupExported().catch(() => {})
      setMessage({
        tone: 'success',
        text: `Exported ${filename}. Keep it private — it includes your notes and saved question snapshots.`,
      })
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof Error ? err.message : 'Export failed.' })
    } finally {
      setBusy(false)
    }
  }

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setMessage(null)
    setReport(null)
    if (file.size > MAX_BACKUP_BYTES) {
      setMessage({
        tone: 'danger',
        text: `Backup file is too large (${formatBytes(file.size)}). Maximum allowed size is ${formatBytes(MAX_BACKUP_BYTES)}.`,
      })
      return
    }
    try {
      const raw = await file.text()
      const res = validateBackupPayload(raw, manifest)
      setReport(res)
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof Error ? err.message : 'Could not read file.' })
    }
  }

  const handleRestore = async () => {
    if (!report?.valid || !report.backup) return
    setBusy(true)
    try {
      await restoreBackup(report.backup)
      setReport(null)
      setMessage({ tone: 'success', text: 'Backup restored successfully.' })
      onChanged?.()
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof Error ? err.message : 'Restore failed.' })
    } finally {
      setBusy(false)
    }
  }

  const handleReset = async () => {
    if (resetConfirmText.trim() !== 'RESET') return
    setBusy(true)
    try {
      await resetAllProgress()
      closeReset()
      setMessage({ tone: 'info', text: 'All local progress and preferences have been reset.' })
      onChanged?.()
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof Error ? err.message : 'Reset failed.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--muted)] m-0">
        Your progress, notes, and backups are stored locally on this device and are never uploaded to any server.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" loading={busy} onClick={handleExport}>
          <Download size={16} aria-hidden="true" /> Export backup JSON
        </Button>
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          <Upload size={16} aria-hidden="true" /> Validate & import backup
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleFilePick}
          aria-label="Choose backup JSON file"
        />
        <Button variant="danger" onClick={() => setResetOpen(true)}>
          <RotateCcw size={16} aria-hidden="true" /> Reset all progress…
        </Button>
      </div>

      {message && <Banner tone={message.tone}>{message.text}</Banner>}

      {report && (
        <div className="surface-card p-4 space-y-3 border-[var(--action)]/40">
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {report.valid ? 'Backup validation passed' : 'Backup validation failed'}
          </h3>
          {!report.valid && (
            <ul className="list-disc pl-5 text-xs text-[var(--danger)] space-y-1">
              {report.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}
          {report.warnings.map((w, i) => (
            <Banner key={i} tone="warning">{w}</Banner>
          ))}
          {report.valid && report.counts && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs tabular-nums">
                <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Sessions: <strong>{report.counts.sessions}</strong></div>
                <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Attempts: <strong>{report.counts.attempts}</strong></div>
                <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Bookmarks: <strong>{report.counts.bookmarks}</strong></div>
                <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Notes: <strong>{report.counts.notes}</strong></div>
                <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Queue: <strong>{report.counts.queue}</strong></div>
                <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Snapshots: <strong>{report.counts.snapshots}</strong></div>
                {report.counts.mistakeTags > 0 && (
                  <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Mistake tags: <strong>{report.counts.mistakeTags}</strong></div>
                )}
                {report.counts.dailyPlans > 0 && (
                  <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Daily plans: <strong>{report.counts.dailyPlans}</strong></div>
                )}
                {report.counts.customPresets > 0 && (
                  <div className="p-2 rounded-lg bg-[var(--surface-alt)]">Saved presets: <strong>{report.counts.customPresets}</strong></div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" loading={busy} onClick={handleRestore}>
                  Replace current progress with backup
                </Button>
                <Button variant="secondary" onClick={() => setReport(null)}>Cancel</Button>
              </div>
            </div>
          )}
          {!report.valid && (
            <Button size="sm" variant="secondary" onClick={() => setReport(null)}>Dismiss</Button>
          )}
        </div>
      )}

      <Dialog
        open={resetOpen}
        title="Reset all local progress?"
        description="This permanently removes sessions, attempts, bookmarks, notes, and queue items from this browser."
        onClose={closeReset}
        footer={
          <>
            <Button variant="secondary" onClick={closeReset}>Cancel</Button>
            <Button
              variant="danger"
              disabled={resetConfirmText.trim() !== 'RESET'}
              loading={busy}
              onClick={handleReset}
            >
              Reset permanently
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <label htmlFor="reset-confirm-input" className="block text-[var(--muted)] m-0">
            Consider exporting a backup first. Type <strong className="text-[var(--ink)]">RESET</strong> below to confirm.
          </label>
          <input
            id="reset-confirm-input"
            type="text"
            autoComplete="off"
            value={resetConfirmText}
            onChange={e => setResetConfirmText(e.target.value)}
            placeholder="Type RESET"
            className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-sm font-semibold"
          />
        </div>
      </Dialog>
    </div>
  )
}
