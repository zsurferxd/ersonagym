import { useEffect, useState } from 'react'
import { getLocalDateKey } from './formatters'

/**
 * Tracks the current local YYYY-MM-DD date key and refreshes automatically
 * across midnight rollovers or when the browser tab regains visibility/focus.
 */
export function useTodayKey() {
  const [todayKey, setTodayKey] = useState(() => getLocalDateKey(new Date().toISOString()))

  useEffect(() => {
    let timerId = null

    const syncToday = () => {
      const current = getLocalDateKey(new Date().toISOString())
      setTodayKey((prev) => (prev === current ? prev : current))
    }

    const scheduleNextMidnight = () => {
      if (timerId) clearTimeout(timerId)
      const now = new Date()
      const midnight = Date.parse(`${getLocalDateKey(now)}T00:00:00+07:00`)
      const delay = midnight + 86400000 - now.getTime() + 100
      timerId = setTimeout(() => {
        syncToday()
        scheduleNextMidnight()
      }, delay)
    }

    scheduleNextMidnight()
    window.addEventListener('focus', syncToday)
    document.addEventListener('visibilitychange', syncToday)

    return () => {
      if (timerId) clearTimeout(timerId)
      window.removeEventListener('focus', syncToday)
      document.removeEventListener('visibilitychange', syncToday)
    }
  }, [])

  return todayKey
}
