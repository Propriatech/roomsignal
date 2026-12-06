'use client'

import { useEffect } from 'react'

/** Enregistre le service worker (sans cache) pour que le site soit installable. */
export default function EnregistrerSw() {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])
  return null
}
