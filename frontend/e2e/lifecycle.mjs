// Run after npm run build. No backend, model weights or tile network required.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 660 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  const requests = []
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://localhost:5190') return route.abort()
    requests.push(url.pathname)
    const file = url.pathname === '/' ? '/index.html' : url.pathname
    return route.fulfill({ path: fileURLToPath(new URL('../dist' + file, import.meta.url)) })
  })
  await page.addInitScript(() => {
    localStorage.setItem('dw-tier-override', 'low')
    window.canvases = []
    window.draws = 0
    const original = WebGL2RenderingContext.prototype.drawElements
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      window.draws++
      return original.apply(this, args)
    }
  })
  await page.goto('http://localhost:5190/')
  await page.waitForFunction(() => !!document.querySelector('.asterra-hero'))
  assert.equal(requests.some(url => /three-|MapScreen-|ViewerScreen-/.test(url)), false)
  assert.equal(await page.locator('canvas').count(), 0)
  const cdp = await page.context().newCDPSession(page)
  let baseline
  for (let i = 0; i < 7; i++) {
    await page.evaluate(() => document.querySelector('.demo').click())
    await page.waitForFunction(() => !!document.querySelector('canvas.main'))
    await page.evaluate(() => {
      window.canvases.push(new WeakRef(document.querySelector('canvas.main')))
      document.querySelector('[aria-label^=Contours]').click()
    })
    await page.waitForTimeout(800)
    assert.equal(await page.locator('canvas').count(), 1)
    assert.ok(await page.evaluate(() => {
      const bar = document.querySelector('.viewer-root .topbar')
      return bar.scrollWidth <= bar.clientWidth + 1
    }))
    const before = await page.evaluate(() => window.draws)
    assert.ok(before > 0)
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => window.draws), before, 'idle viewer is drawing')
    await page.evaluate(() => document.querySelector('.brand').click())
    await page.waitForFunction(() => !!document.querySelector('.asterra-hero'))
    await page.waitForTimeout(300)
    await cdp.send('HeapProfiler.collectGarbage')
    assert.equal(await page.evaluate(() => window.canvases.filter(ref => ref.deref()).length), 0)
    const counts = await cdp.send('Memory.getDOMCounters')
    console.log('Viewer cycle', i + 1, counts)
    baseline ??= counts
    assert.ok(counts.jsEventListeners <= baseline.jsEventListeners, 'listener count grew')
  }
  // Switching renderer tiers must replace both control groups cleanly.
  await page.locator('.demo').click()
  await page.waitForSelector('canvas.main')
  await page.getByRole('button', { name: /Export · Settings/ }).click()
  await page.getByRole('button', { name: /^medium$/i }).click()
  await page.getByRole('button', { name: /Export · Settings/ }).click()
  assert.equal(await page.locator('.cameradock').count(), 1)
  assert.equal(await page.locator('canvas.main').count(), 1)
  await page.getByRole('button', { name: /Flythrough/ }).click()
  await page.getByRole('button', { name: 'Exit', exact: true }).click()
  await page.locator('.brand').click()
  console.log('Quality switch and flythrough passed')

  // The lazy MapLibre stylesheet must not collapse the map to zero height.
  // Use a single local test tile so drawing does not depend on a tile server.
  const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  await page.route('https://server.arcgisonline.com/**', route => route.fulfill({
    body: tile, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' },
  }))
  await page.locator('.launch').click()
  await page.locator('.wf-teal').click()
  await page.waitForFunction(() => window.__dwMapReady === true)
  const bounds = await page.locator('.map-canvas').boundingBox()
  assert.ok(bounds?.height >= 300)
  await page.getByRole('button', { name: 'Draw AOI' }).click()
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height / 2
  await page.mouse.move(x - 20, y - 20)
  await page.mouse.down()
  await page.mouse.move(x + 20, y + 20, { steps: 3 })
  await page.mouse.up()
  await page.waitForSelector('.aoi-selected')
  await page.evaluate(() => { window.mapRef = new WeakRef(window.__dwMap) })
  await page.locator('.brand').click()
  await page.waitForTimeout(1100)
  await cdp.send('HeapProfiler.collectGarbage')
  assert.ok(await page.evaluate(() => !window.mapRef.deref()), 'map retained on exit')
  console.log('Map selection and disposal passed')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
