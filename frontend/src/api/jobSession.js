// One job owns the upload, socket, result requests and navigation at a time.
let active

export function cancelJob() {
  active?.abort()
  active = null
}

export function beginJob() {
  cancelJob()
  active = new AbortController()
  return active.signal
}

export function delay(ms, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(id)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}
