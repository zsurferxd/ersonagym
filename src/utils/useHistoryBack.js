import { useEffect, useRef } from 'react'

/**
 * Syncs an open UI layer (form, drawer, modal, or sub-tab) with browser history
 * so pressing the browser Back button closes that layer instead of leaving the app.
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

    window.history.pushState(
      { ...baseState, modalId },
      '',
      window.location.href
    )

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
        window.history.back()
      }
    }
  }, [isOpen, keyPrefix])
}
