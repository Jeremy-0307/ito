import { useCallback, useEffect, useState } from 'react'
import { collect, type LiveState } from './live'

// The ordinary development and library servers never have access to Chrome tabs.
export const liveBuild = import.meta.env.MODE === 'live'
const inExtension = liveBuild && location.protocol === 'chrome-extension:'

export function useLive(inbox: boolean) {
  const [state, setState] = useState<LiveState>()
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((n) => n + 1), [])
  useEffect(() => {
    if (!inExtension) return
    let active = true
    let generation = 0
    let timeout: number
    async function sync() {
      const ticket = ++generation
      clearTimeout(timeout)
      if (document.hidden) {
        if (inbox) setState(undefined)
        return
      }
      const next = await collect(inbox)
      if (!active || ticket !== generation) return
      setState(next)
      timeout = window.setTimeout(sync, inbox ? 5000 : 15000)
    }
    void sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      active = false
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [inbox, revision])
  const current = state && !!state.sources.whatsapp === inbox ? state : undefined
  return liveBuild ? { state: current, refresh, inExtension } : undefined
}
