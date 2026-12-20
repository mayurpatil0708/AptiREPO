import { useCallback, useEffect, useState } from 'react'
import type { Manifest } from '../domain/models.ts'
import { loadCatalogWithFallback } from '../data/catalog.ts'

export interface CatalogState {
  manifest: Manifest | null
  loading: boolean
  stale: boolean
  error: string | null
  retry: () => void
}

export function useCatalog(): CatalogState {
  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [loading, setLoading] = useState(true)
  const [stale, setStale] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  const retry = useCallback(() => setNonce(n => n + 1), [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    loadCatalogWithFallback()
      .then(res => {
        if (!active) return
        setManifest(res.manifest)
        setStale(res.stale)
        setError(res.error ?? null)
      })
      .catch(err => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Failed to load catalog.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [nonce])

  return { manifest, loading, stale, error, retry }
}
