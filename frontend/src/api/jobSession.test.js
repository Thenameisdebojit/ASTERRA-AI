import { afterEach, expect, it, vi } from 'vitest'
import { beginJob, cancelJob, delay } from './jobSession'
import { JobSocket } from './client'
import { useApp } from '../store/useAppStore'

afterEach(() => {
  cancelJob()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('cancels the previous poll when another job starts', async () => {
  vi.useFakeTimers()
  const first = beginJob()
  const pending = delay(1000, first)
  const next = beginJob()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(vi.getTimerCount()).toBe(0)
  expect(next.aborted).toBe(false)
})

it('keeps the map handoff alive but stops work on leaving progress', () => {
  const signal = beginJob()
  useApp.getState().setScreen('progress')
  expect(signal.aborted).toBe(false)
  useApp.getState().setScreen('upload')
  expect(signal.aborted).toBe(true)
})

it('does not reconnect a closed socket after an error', () => {
  vi.useFakeTimers()
  const connect = vi.fn()
  vi.stubGlobal('WebSocket', class {
    constructor() { connect() }
    close() {}
  })
  const socket = new JobSocket('test')
  socket.ws.onclose()
  expect(vi.getTimerCount()).toBe(1)
  socket.close()
  vi.runAllTimers()
  expect(connect).toHaveBeenCalledTimes(1)
})

it('releases each preview on replacement or returning to the workflow chooser', () => {
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  const { setUploaderFile, setScreen } = useApp.getState()
  setUploaderFile({}, 'blob:first')
  setUploaderFile({}, 'blob:second')
  setScreen('workflow')
  expect(revoke.mock.calls).toEqual([['blob:first'], ['blob:second']])
  expect(useApp.getState().upload.blob).toBeNull()
})
