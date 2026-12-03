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
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        1
      )
      const delay = Math.max(1000, nextMidnight.getTime() - now.getTime())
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
