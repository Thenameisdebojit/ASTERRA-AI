import { afterEach, expect, it, vi } from 'vitest'
import { attachRenderLoop } from './renderLoop'
import { detectQualityTier } from '../quality/detectTier'

afterEach(() => vi.unstubAllGlobals())

function setup(adaptive) {
  vi.stubGlobal('document', new EventTarget())
  let frame
  vi.stubGlobal('requestAnimationFrame', vi.fn(cb => { frame = cb; return 1 }))
  vi.stubGlobal('cancelAnimationFrame', vi.fn(() => { frame = null }))
  const view = {
    draw: vi.fn(), orbit: new EventTarget(),
    renderer: { getPixelRatio: () => 1, setPixelRatio: vi.fn() },
  }
  attachRenderLoop(view, adaptive)
  function step(time) {
    const draw = frame
    frame = null
    draw?.(time)
  }
  return { view, step }
}

it('coalesces input, idles after drawing and drops pending work on disposal', () => {
  const { view, step } = setup(true)
  view.invalidate()
  view.invalidate()
  step(10)
  step(20)
  expect(view.draw).toHaveBeenCalledTimes(1)
  view.orbit.dispatchEvent(new Event('change'))
  step(30)
  expect(view.draw).toHaveBeenCalledTimes(2)
  view.invalidate()
  view.stopRendering()
  view.orbit.dispatchEvent(new Event('change'))
  step(40)
  expect(view.draw).toHaveBeenCalledTimes(2)
})

it('adapts to sustained slow frames only in auto mode', () => {
  for (const adaptive of [true, false]) {
    const { view, step } = setup(adaptive)
    view.tour = { paused: false }
    for (let i = 1; i <= 25; i++) step(i * 50)
    expect(view.renderer.setPixelRatio).toHaveBeenCalledTimes(adaptive ? 1 : 0)
    view.stopRendering()
  }
})

it('chooses a conservative tier from device hints without starting WebGL', () => {
  expect(detectQualityTier({ hardwareConcurrency: 4 }).level).toBe('low')
  expect(detectQualityTier({ hardwareConcurrency: 16, deviceMemory: 4 }).level).toBe('low')
  expect(detectQualityTier({ hardwareConcurrency: 8, deviceMemory: 8 }).level).toBe('medium')
  expect(detectQualityTier({ hardwareConcurrency: 16, deviceMemory: 8 }).level).toBe('high')
})
