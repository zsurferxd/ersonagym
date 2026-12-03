import { useEffect, useRef } from 'react'

let pendingBackCleanup = null

/**
 * Syncs an open UI layer (form, drawer, modal, or sub-tab) with browser history
 * so pressing the browser Back button closes that layer instead of leaving the app.
 * Coordinates simultaneous close+open transitions via microtask coalescing.
 */
export function useHistoryBack(isOpen, onClose, keyPrefix = 'layer') {
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined

    const modalId = `${keyPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const baseState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {}

    if (
      pendingBackCleanup &&
      window.history.state?.modalId === pendingBackCleanup.modalId
    ) {
      pendingBackCleanup.cancelled = true
      pendingBackCleanup = null
      window.history.replaceState({ ...baseState, modalId }, '', window.location.href)
    } else {
      window.history.pushState({ ...baseState, modalId }, '', window.location.href)
    }

    let closedViaPopState = false

    const handlePopState = () => {
      if (window.history.state?.modalId !== modalId) {
        closedViaPopState = true
        onCloseRef.current?.()
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      if (!closedViaPopState && window.history.state?.modalId === modalId) {
        const entry = { modalId, cancelled: false }
        pendingBackCleanup = entry
        queueMicrotask(() => {
          if (pendingBackCleanup === entry) {
            pendingBackCleanup = null
          }
          if (!entry.cancelled && window.history.state?.modalId === modalId) {
            window.history.back()
          }
        })
      }
    }
  }, [isOpen, keyPrefix])
}
