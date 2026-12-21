import { useCallback, useEffect, useRef, useState } from 'react'
import type { Manifest } from '../domain/models.ts'
import { loadCatalogWithFallback, type CatalogResult } from '../data/catalog.ts'

export interface CatalogState {
  manifest: Manifest | null
  loading: boolean
  stale: boolean
  error: string | null
  retry: () => void
}

let cachedCatalog: CatalogResult | null = null
let inFlightCatalog: Promise<CatalogResult> | null = null

function fetchCatalogShared(forceRefresh: boolean): Promise<CatalogResult> {
  if (!forceRefresh && cachedCatalog && !cachedCatalog.stale) {
    return Promise.resolve(cachedCatalog)
  }
  if (!forceRefresh && inFlightCatalog) {
    return inFlightCatalog
  }
  const p = loadCatalogWithFallback()
    .then(res => {
      cachedCatalog = res
      return res
    })
    .finally(() => {
      if (inFlightCatalog === p) {
        inFlightCatalog = null
      }
    })
  inFlightCatalog = p
  return p
}

export function useCatalog(): CatalogState {
  const [manifest, setManifest] = useState<Manifest | null>(() => cachedCatalog?.manifest ?? null)
  const [loading, setLoading] = useState(() => cachedCatalog === null)
  const [stale, setStale] = useState(() => cachedCatalog?.stale ?? false)
  const [error, setError] = useState<string | null>(() => cachedCatalog?.error ?? null)
  const [nonce, setNonce] = useState(0)
  const forceRef = useRef(false)

  const retry = useCallback(() => {
    forceRef.current = true
    setNonce(n => n + 1)
  }, [])

  useEffect(() => {
    let active = true
    const force = forceRef.current
    forceRef.current = false

    if (!force && cachedCatalog && !cachedCatalog.stale) {
      setManifest(cachedCatalog.manifest)
      setStale(cachedCatalog.stale)
      setError(cachedCatalog.error ?? null)
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    fetchCatalogShared(force)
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
