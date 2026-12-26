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
  await page.getByRole('button', { name: 'Skip', exact: true }).click()
  await page.locator('#game').waitFor()
  await page.locator('.game-reveal').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  assert.equal(await page.locator('.story-shell').count(), 0)

  // A blocked horizontal move, then a legal L-shaped drag, all in one gesture.
  const cornerPiece = page.locator('[data-piece-id="7"]')
  const origin = await cornerPiece.boundingBox()
  assert.ok(origin)
  const cx = origin.x + origin.width / 2
  const cy = origin.y + origin.height / 2
  const controls = page.locator('.mode-switch button, .solution-container button')
  const controlStates = () => controls.evaluateAll(buttons => buttons.map(button => button.disabled))
  const beforeDragControls = await controlStates()
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.locator('#game.is-dragging').waitFor()
  assert.deepEqual(await controlStates(), beforeDragControls, 'drag must not disable controls')
  await page.mouse.move(cx + 86, cy, { steps: 8 })
  assert.equal(await cornerPiece.evaluate(el => el.style.left), '92px', 'must not pass through adjacent block')
  await page.mouse.move(cx, cy, { steps: 8 })
  await page.mouse.move(cx, cy + 86, { steps: 8 })
  await page.mouse.move(cx + 86, cy + 86, { steps: 8 })
  assert.deepEqual(await controlStates(), beforeDragControls, 'controls must stay visually stable during a drag')
  await page.mouse.up()
  assert.equal(await cornerPiece.evaluate(el => el.style.top), '350px')
  assert.equal(await cornerPiece.evaluate(el => el.style.left), '178px')
  assert.equal(await page.locator('.move-count').textContent(), '1', 'one drag around corner = one move')
  await page.getByRole('button', { name: 'Restart game' }).click()
  assert.equal(await page.locator('.move-count').textContent(), '0')
  const hint = page.getByRole('button', { name: 'Hint', exact: true })
  const hideHint = page.getByRole('button', { name: 'Hide hint', exact: true })
  const piece = page.locator('#game .highlight')
  const target = page.locator('#game .hint-target')
  const getPositions = () => page.locator('#game .item').evaluateAll(
    elements => elements.map(el => [el.style.top, el.style.left])
  )
  const initial = await getPositions()
  const drag = async (from, to) => {
    assert.ok(from && to)
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
    await page.mouse.up()
  }

  await hint.click()
  await page.getByText('81 moves remaining', { exact: false }).waitFor()
  assert.equal(await hideHint.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByRole('button', { name: 'Apply hint', exact: true }).count(), 0)
  await hideHint.click()
  await target.waitFor({ state: 'detached' })
  assert.equal(await piece.count(), 0)
  assert.equal(await hint.getAttribute('aria-pressed'), 'false')
  assert.equal(await page.getByText('81 moves remaining', { exact: false }).count(), 0)
  assert.deepEqual(await getPositions(), initial, 'hiding a hint must not move any block')

  await hint.click()
  await page.getByText('81 moves remaining', { exact: false }).waitFor()
  await drag(await piece.boundingBox(), await target.boundingBox())
  await page.getByText('80 moves remaining', { exact: false }).waitFor()
  // Hide the next hint mid-game, then make that same move manually.
  const nextFrom = await piece.boundingBox()
  const nextTo = await target.boundingBox()
  await hideHint.click()
  await target.waitFor({ state: 'detached' })
  await drag(nextFrom, nextTo)
  assert.equal(await page.locator('.move-count').textContent(), '2')
  assert.equal(await piece.count(), 0, 'hints must stay hidden after manual moves')
  assert.equal(await target.count(), 0)
  await hint.click()
  await page.getByText('79 moves remaining', { exact: false }).waitFor()

  // Follow the route until and through a hint with a marked corner.
  let remaining = 79
  let followedCorner = false
  for (let n = 0; n < 20 && !followedCorner; n++) {
    const source = await piece.boundingBox()
    const destination = await target.boundingBox()
    const turns = await page.locator('#game .hint-waypoint').all()
    const points = await Promise.all(turns.map(turn => turn.boundingBox()))
    assert.ok(source && destination)
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2)
    await page.mouse.down()
    for (const point of [...points, destination]) {
      assert.ok(point)
      await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2, { steps: 8 })
    }
    await page.mouse.up()
    remaining--
    await page.getByText(`${remaining} moves remaining`, { exact: false }).waitFor()
    followedCorner = turns.length > 0
  }
  assert.ok(followedCorner, 'expected a hint containing a turn')
  assert.equal(Number(await page.locator('.move-count').textContent()), 81 - remaining)

  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.waitForFunction(startingRemaining => {
    const status = document.querySelector('.animation-status')?.textContent ?? ''
    const match = /^(\d+) moves remaining$/.exec(status)
    return match && Number(match[1]) < startingRemaining && Number(match[1]) > 0
  }, remaining, { timeout: 10000 })
  console.log('Auto-solve advanced; stopping animation.')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  const stopped = await getPositions()
  await delay(750)
  assert.deepEqual(await getPositions(), stopped, 'Stop must stop the animation')

  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.getByText('Panda is home!', { exact: false }).waitFor({ timeout: 60000 })
  assert.equal(await page.locator('#game .figure-3').evaluate(el => el.style.top), '264px')
  assert.equal(await page.locator('#game .figure-3').evaluate(el => el.style.left), '92px')
  assert.ok(Number(await page.locator('.move-count').textContent()) >= 81)
  await page.getByRole('button', { name: 'Restart game' }).click()
  assert.equal(await page.locator('.move-count').textContent(), '0')
  assert.equal(await page.locator('#game .figure-3').evaluate(el => el.style.top), '6px')
  await page.setViewportSize({ width: 360, height: 780 })
  // Let all three intro scenes finish automatically on a fresh page.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByText('Panda climbed the hill for bamboo.', { exact: false }).waitFor()
  await page.getByText('Then a fierce storm swept in!', { exact: true }).waitFor({ timeout: 6500 })
  await page.locator('.story-frame[data-scene="2"] .storm-cloud-near').waitFor()
  assert.equal(await page.locator('.story-frame[data-scene="2"] .rain-drop').count(), 28)
  await page.getByText('The path home is blocked. Help Panda!', { exact: true }).waitFor({ timeout: 6500 })
  await page.locator('.story-frame[data-scene="3"]').waitFor()
  await page.locator('#game').waitFor({ timeout: 7000 })
  await page.locator('.game-reveal').evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile layout must not overflow')
  assert.equal(await page.locator('.theatre-game .theatre-branch img').count(), 2)
  await page.mouse.move(8, 8)
  await page.mouse.move(340, 700)
  assert.equal(await page.locator('.forest-background').getAttribute('style'), null, 'background must not respond to pointer position')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await page.locator('.theatre-game .theatre-branch img').first().evaluate(el => getComputedStyle(el).animationName), 'none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: 'Hint', exact: true }).click()
  await page.getByText('81 moves remaining', { exact: false }).waitFor()
  const mobileFrom = await page.locator('#game .highlight').boundingBox()
  const mobileTo = await page.locator('#game .hint-target').boundingBox()
  assert.ok(mobileFrom && mobileTo)
  await page.mouse.move(mobileFrom.x + mobileFrom.width / 2, mobileFrom.y + mobileFrom.height / 2)
  await page.mouse.down()
  await page.mouse.move(mobileTo.x + mobileTo.width / 2, mobileTo.y + mobileTo.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.getByText('80 moves remaining', { exact: false }).waitFor()
  assert.equal(await page.locator('.move-count').textContent(), '1')
  await hideHint.click()
  await target.waitFor({ state: 'detached' })
  assert.equal(await piece.count(), 0)
  // Adventure begins under genuine storm clouds, the crane is not a permanent control.
  await page.setViewportSize({ width: 1000, height: 900 })
  await page.getByRole('button', { name: 'Restart game' }).click()
  await page.getByRole('button', { name: 'Adventure', exact: true }).click()
  await page.getByText('Storm clouds', { exact: false }).waitFor()
  const weather = page.locator('.weather-backdrop')
  const cloudField = page.locator('.weather-cloud-field')
  assert.equal(await weather.evaluate(el => Number(el.style.opacity)), 1)
  assert.equal(await page.locator('.crane-card').count(), 0)
  assert.equal(await hint.count(), 0)
  // Observe every rendered event combination, including departure animations.
  await page.evaluate(() => {
    window.eventOverlaps = []
    const inspect = () => {
      const shown = [
        document.querySelector('.crane-card') && 'crane',
        document.querySelector('.board-lightning, .lightning-marked') && 'lightning',
        document.querySelector('.board-wind') && 'wind',
      ].filter(Boolean)
      if (shown.length > 1) window.eventOverlaps.push(shown)
    }
    new MutationObserver(inspect).observe(document.body, { childList: true, subtree: true, attributes: true })
  })
  const blockedOnCurrentBoard = async () => {
    const blocked = await page.locator('#game .item').evaluateAll(elements => {
      const tiles = elements.map(el => ({
        id: el.dataset.pieceId, x: (parseInt(el.style.left) - 6) / 86, y: (parseInt(el.style.top) - 6) / 86,
        w: Math.round(parseInt(el.style.width) / 86), h: Math.round(parseInt(el.style.height) / 86),
      }))
      for (const tile of tiles) for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const x = tile.x + dx, y = tile.y + dy
        if (x < 0 || y < 0 || x + tile.w > 4 || y + tile.h > 5) continue
        if (tiles.some(other => other.id !== tile.id && x < other.x + other.w && x + tile.w > other.x &&
          y < other.y + other.h && y + tile.h > other.y)) return { id: tile.id, dx, dy }
      }
      return null
    })
    assert.ok(blocked)
    for (let n = 0; n < 5; n++) {
      const rect = await page.locator('[data-piece-id="' + blocked.id + '"]').boundingBox()
      assert.ok(rect)
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + blocked.dx * 86, y + blocked.dy * 86, { steps: 8 })
      await page.mouse.up()
    }
  }
  const blockedPiece = page.locator('[data-piece-id="7"]')
  const provokeCrane = async () => {
    for (let n = 0; n < 5; n++) {
      const rect = await blockedPiece.boundingBox()
      assert.ok(rect)
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
      await page.mouse.down()
      await page.mouse.move(rect.x + rect.width / 2 + 86, rect.y + rect.height / 2, { steps: 8 })
      await page.mouse.up()
      if (n < 4) assert.equal(await page.locator('.crane-card').count(), 0, 'crane should not arrive too early')
    }
    await page.getByText('Need a hand?', { exact: true }).waitFor()
  }
  await provokeCrane()
  await page.getByRole('button', { name: 'Not now', exact: true }).click()
  await page.locator('.crane-card').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.puzzle-page')?.dataset.adventureEvent)
  await blockedOnCurrentBoard()
  assert.equal(await page.locator('.crane-card').count(), 0, 'crane must respect its longer cooldown')
  await page.getByRole('button', { name: 'Restart game' }).click()
  await provokeCrane()
  await page.getByRole('button', { name: 'Show 4 moves', exact: true }).click()
  await target.waitFor()

  const optimal = solvePuzzle(initialPieces)
  assert.ok(optimal)
  const adventurePositions = [await getPositions()]
  // Exercise the strongest gust deterministically; unit tests cover the other strengths.
  await page.evaluate(() => { window.savedRandom = Math.random; Math.random = () => .99 })
  for (let turn = 1; turn <= 16; turn++) {
    const move = optimal[turn - 1]
    const source = await page.locator('[data-piece-id="' + move.id + '"]').boundingBox()
    assert.ok(source)
    const x = source.x + source.width / 2, y = source.y + source.height / 2
    const controlSnapshot = await controlStates()
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.locator('#game.is-dragging').waitFor()
    const faceClass = await page.locator('.panda-mark').getAttribute('class')
    for (const point of move.path) {
      await page.mouse.move(x + (point.col - move.fromCol) * 86, y + (point.row - move.fromRow) * 86, { steps: 8 })
    }
    assert.equal(await page.locator('.panda-mark').getAttribute('class'), faceClass, 'panda expression stays fixed throughout drag')
    assert.deepEqual(await controlStates(), controlSnapshot, 'controls stay enabled during adventure drag')
    await page.mouse.up()
    assert.equal(Number(await page.locator('.move-count').textContent()), turn)
    adventurePositions.push(await getPositions())
    if (turn === 1) {
      await page.waitForFunction(() => Number(document.querySelector('.weather-backdrop').style.opacity) < 1)
      assert.ok(await weather.evaluate(el => parseFloat(getComputedStyle(el).transitionDuration) > 0))
    }
    if (turn === 4) {
      await target.waitFor({ state: 'detached' })
      await page.locator('.crane-card').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.puzzle-page')?.dataset.adventureEvent)
    }
    if (turn === 8) {
      await page.locator('.panda-happy').waitFor()
      await page.locator('.board-lightning').waitFor({ state: 'detached' })
    }
    if (turn === 14) {
      await page.locator('.lightning-marked').first().waitFor()
      // Repeated blocked attempts cannot start another event during lightning.
      await blockedOnCurrentBoard()
      assert.equal(await page.locator('.crane-card').count(), 0)
      assert.equal(await page.locator('.puzzle-page').getAttribute('data-adventure-event'), 'lightning')
    }
    if (turn === 15) await page.locator('.board-lightning').waitFor({ state: 'detached' })
    if (turn === 7) {
      await page.locator('.board-lightning').waitFor()
      await page.locator('.lightning-marked').first().waitFor()
      assert.equal(await page.locator('.lightning-marked').count(), 2)
      assert.deepEqual(await getPositions(), adventurePositions[turn], 'lightning cannot move blocks')
      const cloudOpacity = await cloudField.evaluate(el => Number(el.style.opacity))
      assert.ok(cloudOpacity > 0 && cloudOpacity < 1, 'lightning must not replace settled weather')
    }
  }
  await page.locator('.board-wind-strong').waitFor()
  assert.equal(await page.locator('.wind-caption').textContent(), 'A powerful gust!')
  assert.equal(await page.locator('.wind-ribbon').count(), 4)
  assert.equal(await page.locator('.crane-card, .board-lightning, .lightning-marked').count(), 0)
  await page.getByText('The gust has passed.', { exact: false }).waitFor({ timeout: 10000 })
  assert.equal(await page.locator('.puzzle-page').getAttribute('data-rewind-count'), '5')
  assert.deepEqual(await getPositions(), adventurePositions[11], 'strongest storm must exactly reverse five moves')
  await page.evaluate(() => { Math.random = window.savedRandom })
  assert.equal(await page.locator('.move-count').textContent(), '16')
  await page.waitForFunction(() => Math.abs(Number(document.querySelector('.weather-backdrop').style.opacity) - Math.pow((70 / 81 - .18) / .82, .72)) < .001)
  // A regained step after a storm is still positive progress, even if the historical best was better.
  const recoveredMove = optimal[11]
  const recoveredPiece = await page.locator('[data-piece-id="' + recoveredMove.id + '"]').boundingBox()
  assert.ok(recoveredPiece)
  const rx = recoveredPiece.x + recoveredPiece.width / 2, ry = recoveredPiece.y + recoveredPiece.height / 2
  await page.mouse.move(rx, ry)
  await page.mouse.down()
  for (const point of recoveredMove.path) await page.mouse.move(rx + (point.col - recoveredMove.fromCol) * 86, ry + (point.row - recoveredMove.fromRow) * 86, { steps: 8 })
  await page.mouse.up()
  await page.locator('.panda-happy').waitFor()
  const recoveredPositions = await getPositions()
  await page.getByRole('button', { name: 'Classic', exact: true }).click()
  assert.deepEqual(await getPositions(), recoveredPositions, 'switching mode preserves board')
  assert.equal(await page.locator('.crane-card').count(), 0)
  await page.getByRole('button', { name: 'Adventure', exact: true }).click()
  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.getByText('Panda is home!', { exact: false }).waitFor({ timeout: 60000 })
  await page.getByText('Home at last!', { exact: true }).waitFor()
  assert.equal(await page.locator('.finale-frame').count(), 1)
  assert.equal(await page.locator('#game').count(), 0)
  await page.getByRole('button', { name: 'Back to board' }).click()
  await page.getByText('Clear skies', { exact: false }).waitFor()
  assert.equal(await weather.evaluate(el => Number(el.style.opacity)), 0)
  assert.equal(await cloudField.evaluate(el => Number(el.style.opacity)), 0)
  // Start fresh and have the crane active when move 7 normally starts lightning.
  await page.clock.install()
  await page.getByRole('button', { name: 'Restart game' }).click()
  const followMove = async move => {
    const source = await page.locator('[data-piece-id="' + move.id + '"]').boundingBox()
    assert.ok(source)
    const x = source.x + source.width / 2, y = source.y + source.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (const point of move.path) await page.mouse.move(x + (point.col - move.fromCol) * 86, y + (point.row - move.fromRow) * 86, { steps: 8 })
    await page.mouse.up()
  }
  for (const move of optimal.slice(0, 6)) await followMove(move)
  await blockedOnCurrentBoard()
  await page.getByText('Need a hand?', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Show 4 moves', exact: true }).click()
  await target.waitFor()
  await followMove(optimal[6])
  assert.equal(await page.locator('.puzzle-page').getAttribute('data-adventure-event'), 'crane')
  assert.equal(await page.locator('.board-lightning, .lightning-marked').count(), 0)
  // A quiet interval cannot start an ambient gust while help is active.
  await page.clock.fastForward(76000)
  assert.equal(await page.locator('.board-wind').count(), 0)
  await page.getByRole('button', { name: /Hide help/ }).click()
  await page.clock.fastForward(500)
  await page.locator('.crane-card').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.puzzle-page')?.dataset.adventureEvent)
  // Once crane departure finishes, ambient gusts can resume.
  await page.clock.fastForward(27000)
  await page.locator('.board-wind').waitFor()
  await blockedOnCurrentBoard()
  assert.equal(await page.locator('.crane-card').count(), 0, 'gust must block arrival of crane')
  assert.deepEqual(await page.evaluate(() => window.eventOverlaps), [], 'adventure events must never overlap')
  assert.deepEqual(errors, [], 'Browser errors')
  console.log('Browser three-scene intro, layered weather, skip and automatic finish, corner drag, turning hints, hidden-hint play, stop, auto-solve and mobile passed.')
} finally {
  await browser?.close()
  server.kill()
}
