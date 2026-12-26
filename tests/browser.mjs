import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from '../.browser-test/node_modules/playwright/index.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { initialPieces, solvePuzzle } from '../.solver-test/solver.js'

const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort',
], { stdio: 'inherit' })
let browser
try {
  const url = 'http://127.0.0.1:4173/'
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(url)).ok) break
    } catch { /* Wait for preview server. */ }
    if (attempt === 99) throw new Error('Preview did not start')
    await delay(100)
  }
  browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByText('Panda climbed the hill for bamboo.', { exact: false }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.locator('#game').waitFor()
  await page.locator('.game-reveal').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  assert.equal(await page.locator('.story-shell').count(), 0)

  // One calm game: no mode toggle, no permanent Hint, no events on the board.
  assert.equal(await page.locator('.mode-switch, .stork-card').count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Hint', exact: true }).count(), 0)
  await page.getByText('Storm clouds', { exact: false }).waitFor()
  const pile = page.locator('.bamboo-obstruction img')
  await pile.evaluate(img => img.decode())
  assert.ok(await pile.evaluate(img => img.naturalWidth > 0 && img.naturalHeight > 0))
  assert.equal(await pile.evaluate(img => getComputedStyle(img.parentElement).pointerEvents), 'none')
  const weather = page.locator('.weather-backdrop')
  assert.equal(await weather.evaluate(el => Number(el.style.opacity)), 1)
  const controls = page.locator('.solution-container button')
  const controlStates = () => controls.evaluateAll(buttons => buttons.map(button => button.disabled))
  const initialControlStates = await controlStates()
  const cornerPiece = page.locator('[data-piece-id="7"]')
  const origin = await cornerPiece.boundingBox()
  assert.ok(origin)
  const cx = origin.x + origin.width / 2, cy = origin.y + origin.height / 2
  // Invalid attempts do not count toward the stork visit.
  for (let n = 0; n < 6; n++) {
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 86, cy, { steps: 8 })
    await page.mouse.up()
  }
  assert.equal(await page.locator('.move-count').textContent(), '0')
  assert.equal(await page.locator('.stork-card').count(), 0)
  // Blocked horizontal move, then a legal L-shaped drag in one gesture.
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.locator('#game.is-dragging').waitFor()
  assert.deepEqual(await controlStates(), initialControlStates)
  await page.mouse.move(cx + 86, cy, { steps: 8 })
  assert.equal(await cornerPiece.evaluate(el => el.style.left), '92px')
  await page.mouse.move(cx, cy, { steps: 8 })
  await page.mouse.move(cx, cy + 86, { steps: 8 })
  await page.mouse.move(cx + 86, cy + 86, { steps: 8 })
  assert.deepEqual(await controlStates(), initialControlStates)
  await page.mouse.up()
  assert.equal(await cornerPiece.evaluate(el => el.style.top), '350px')
  assert.equal(await cornerPiece.evaluate(el => el.style.left), '178px')
  assert.equal(await page.locator('.move-count').textContent(), '1')
  await page.getByRole('button', { name: 'Restart game' }).click()

  const getPositions = () => page.locator('#game .item').evaluateAll(elements => elements.map(el => [el.style.top, el.style.left]))
  const routeFromCurrent = async () => {
    const positions = await getPositions()
    return solvePuzzle(initialPieces.map((piece, i) => ({
      ...piece, row: 1 + (parseInt(positions[i][0]) - 6) / 86, col: 1 + (parseInt(positions[i][1]) - 6) / 86,
    })))
  }
  const followMove = async move => {
    const source = await page.locator('[data-piece-id="' + move.id + '"]').boundingBox()
    assert.ok(source)
    const scale = await page.locator('#game').evaluate(el => el.getBoundingClientRect().width / el.offsetWidth)
    const x = source.x + source.width / 2, y = source.y + source.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    const faceClass = await page.locator('.panda-mark').getAttribute('class')
    for (const point of move.path) {
      await page.mouse.move(x + (point.col - move.fromCol) * 86 * scale, y + (point.row - move.fromRow) * 86 * scale, { steps: 8 })
    }
    assert.equal(await page.locator('.panda-mark').getAttribute('class'), faceClass)
    await page.mouse.up()
  }
  const followHint = async () => {
    const source = await page.locator('#game .highlight').boundingBox()
    const target = await page.locator('#game .hint-target').boundingBox()
    const corners = await Promise.all((await page.locator('#game .hint-waypoint').all()).map(el => el.boundingBox()))
    assert.ok(source && target)
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
    await page.mouse.down()
    for (const point of [...corners, target]) {
      assert.ok(point)
      await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2, { steps: 8 })
    }
    await page.mouse.up()
  }
  const stork = page.getByRole('button', { name: 'Ask the stork: show 4 moves' })
  const route = await routeFromCurrent()
  assert.ok(route)
  for (let n = 0; n < 8; n++) {
    await followMove(route[n])
    assert.equal(Number(await page.locator('.move-count').textContent()), n + 1)
    if (n < 7) assert.equal(await stork.count(), 0, 'stork should wait for eight real moves')
  }
  await stork.waitFor()
  assert.ok(await stork.locator('img').evaluate(el => el.complete && el.naturalWidth > 0) || await stork.locator('img').evaluate(el => el.decode().then(() => true)))
  await page.waitForFunction(() => Number(document.querySelector('.weather-backdrop').style.opacity) < 1)
  const beforeHelp = await getPositions()
  await stork.locator('img').click()
  await page.getByText('Stork’s help: 4 moves left').waitFor()
  await page.locator('.stork-card').waitFor({ state: 'detached' })
  assert.deepEqual(await getPositions(), beforeHelp, 'stork cannot move pieces on its own')
  for (let left = 4; left > 0; left--) {
    await followHint()
    assert.equal(await page.locator('.move-count').textContent(), String(13-left))
    if (left > 1) await page.getByText('Stork’s help: ' + (left-1) + (left===2 ? ' move left' : ' moves left')).waitFor()
  }
  await page.locator('.hint-target').waitFor({ state: 'detached' })
  assert.equal(await stork.count(), 0)
  const nextRoute = await routeFromCurrent()
  assert.ok(nextRoute)
  for (let turn = 0; turn < 8; turn++) {
    await followMove(nextRoute[turn])
    assert.equal(await page.locator('.board-lightning, .board-wind, .lightning-marked').count(), 0)
    if (turn < 7) assert.equal(await stork.count(), 0, 'cooldown must be eight further manual moves')
  }
  await stork.waitFor()
  assert.equal(await page.locator('.move-count').textContent(), '20', 'no wind may undo progress')
  await stork.click()
  await page.getByText('Stork’s help: 4 moves left').waitFor()
  await page.getByRole('button', { name: /Hide help/ }).click()
  await page.locator('.hint-target').waitFor({ state: 'detached' })
  await page.locator('.stork-card').waitFor({ state: 'detached' })
  assert.equal(await stork.count(), 0)

  // Auto-solve still works and may be interrupted without unexpected further movements.
  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.waitForFunction(() => Number(document.querySelector('.move-count').textContent) > 20)
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  const stopped = await getPositions()
  await delay(700)
  assert.deepEqual(await getPositions(), stopped)
  assert.equal(await stork.count(), 0)
  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.getByText('Home at last!', { exact: true }).waitFor({ timeout: 60000 })
  await page.getByRole('button', { name: 'Back to board' }).click()
  await page.getByText('Clear skies', { exact: false }).waitFor()
  assert.equal(await weather.evaluate(el => Number(el.style.opacity)), 0)
  await page.getByRole('button', { name: 'Restart game' }).click()
  assert.equal(await stork.count(), 0)
  assert.equal(await page.locator('.move-count').textContent(), '0')
  assert.equal(await weather.evaluate(el => Number(el.style.opacity)), 1)
  // No timed gusts or surprise visitors even after idle time.
  await page.clock.install()
  await page.clock.fastForward(90000)
  assert.equal(await page.locator('.board-wind, .board-lightning, .stork-card').count(), 0)

  // Fresh mobile page; the three-scene intro is retained, no game-event overlays.
  const mobile = await browser.newPage({ viewport: { width: 360, height: 780 } })
  mobile.on('pageerror', error => errors.push(error.message))
  await mobile.goto(url, { waitUntil: 'domcontentloaded' })
  await mobile.getByText('Panda climbed the hill for bamboo.', { exact: false }).waitFor()
  await mobile.getByText('Then a fierce storm swept in!', { exact: true }).waitFor({ timeout: 6500 })
  await mobile.getByText('The path home is blocked. Help Panda!', { exact: true }).waitFor({ timeout: 6500 })
  await mobile.locator('#game').waitFor({ timeout: 7000 })
  await mobile.locator('.game-reveal').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await mobile.locator('.stork-card, .mode-switch').count(), 0)
  await mobile.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await mobile.locator('.theatre-game .theatre-branch img').first().evaluate(el => getComputedStyle(el).animationName), 'none')
  assert.deepEqual(errors, [], 'Browser errors')
  console.log('Calm single-mode puzzle: legal drags, weather progress, stork visits and four-gesture help, no forced events, stop, auto-solve, finale and mobile passed.')
} finally {
  await browser?.close()
  server.kill()
}
