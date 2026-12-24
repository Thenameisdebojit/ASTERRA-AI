const LEVELS = ['low', 'medium', 'high']

// Adjust pixel density during real use instead of benchmarking on startup.
export function detectQualityTier(device = navigator) {
  const { hardwareConcurrency: cores = 4, deviceMemory: memory } = device
  const level = cores <= 4 || memory <= 4 ? 'low'
    : cores >= 10 && memory >= 8 ? 'high' : 'medium'
  return { level, reason: cores + ' cores' + (memory ? ' · ' + memory + ' GB' : ''), auto: true }
}

export function resolveTier(autoLevel, override) {
  if (override && LEVELS.includes(override)) return override
  return LEVELS.includes(autoLevel) ? autoLevel : 'medium'
}

export const TIER_CAPS = {
  high: {
    shadows: true,
    fog: 'full',
    skyGradient: true,
    reveal: 'full',
    meshSegments: 512,
    contourMode: 'live-full',
    modeTransitionMs: 600,
    idleMotion: true,
    dprCap: 1.75,
  },
  medium: {
    shadows: false,
    fog: 'flat',
    skyGradient: false,
    reveal: 'displacement-only',
    meshSegments: 288,
    contourMode: 'live-halfres',
    modeTransitionMs: 300,
    idleMotion: true,
    dprCap: 1.25,
  },
  low: {
    shadows: false,
    fog: 'none',
    skyGradient: false,
    reveal: 'instant',
    meshSegments: 160,
    contourMode: 'static-frame',
    modeTransitionMs: 0,
    idleMotion: false,
    dprCap: 1,
  },
}
