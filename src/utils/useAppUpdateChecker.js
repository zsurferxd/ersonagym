import { useEffect, useState } from 'react'

const CHECK_INTERVAL_MS = 60_000

export function useAppUpdateChecker() {
  const [updateAvailable, setUpdateAvailable] = useState(false)

  useEffect(() => {
    const currentVersion = import.meta.env.VITE_APP_BUILD_VERSION
    if (import.meta.env.DEV || !currentVersion) return undefined

    let active = true

    const checkVersion = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (active && data?.version && String(data.version) !== String(currentVersion)) {
          setUpdateAvailable(true)
        }
      } catch {
        // Ignore transient network errors
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkVersion()
      }
    }

    const intervalId = window.setInterval(checkVersion, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', checkVersion)

    return () => {
      active = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', checkVersion)
    }
  }, [])

  return updateAvailable
}
