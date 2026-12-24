import { useEffect, useRef } from 'react'

// A response belongs to the current panel and its latest request only.
export function useRequest() {
  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])
  return () => {
    pending.current?.abort()
    pending.current = new AbortController()
    return pending.current.signal
  }
}
