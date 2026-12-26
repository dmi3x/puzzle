import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chromium } from '../.browser-test/node_modules/playwright/index.mjs'
import { setTimeout as delay } from 'node:timers/promises'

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
  const hint = page.getByRole('button', { name: /Hint/, exact: false }).first()
  await hint.click()
  await page.getByText('90 moves remaining', { exact: false }).waitFor()
  const piece = page.locator('#game .highlight')
  const target = page.locator('#game .hint-target')
  const from = await piece.boundingBox()
  const to = await target.boundingBox()
  assert.ok(from && to)
  // Follow the displayed hint by performing a real mouse drag.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.getByText('89 moves remaining', { exact: false }).waitFor()

  await page.getByRole('button', { name: 'Apply hint' }).click()
  await page.getByText('88 moves remaining', { exact: false }).waitFor()
  assert.equal(await page.locator('.move-count').textContent(), '2')

  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.waitForFunction(() => {
    const status = document.querySelector('.animation-status')?.textContent ?? ''
    const match = /^(\d+) moves remaining$/.exec(status)
    return match && Number(match[1]) < 88 && Number(match[1]) > 0
  }, undefined, { timeout: 10000 })
  console.log('Auto-solve advanced; stopping animation.')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  const getPositions = () => page.locator('#game .item').evaluateAll(
    elements => elements.map(el => [el.style.top, el.style.left])
  )
  const stopped = await getPositions()
  await delay(750)
  assert.deepEqual(await getPositions(), stopped, 'Stop must stop the animation')

  await page.getByRole('button', { name: /Auto-solve/ }).click()
  await page.getByText('You did it!', { exact: false }).waitFor({ timeout: 60000 })
  assert.equal(await page.locator('#game .figure-3').evaluate(el => el.style.top), '264px')
  assert.equal(await page.locator('#game .figure-3').evaluate(el => el.style.left), '92px')
  assert.ok(Number(await page.locator('.move-count').textContent()) >= 90)
  await page.getByRole('button', { name: 'Restart game' }).click()
  assert.equal(await page.locator('.move-count').textContent(), '0')
  assert.equal(await page.locator('#game .figure-3').evaluate(el => el.style.top), '6px')
  await page.setViewportSize({ width: 360, height: 780 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile layout must not overflow')
  await page.getByRole('button', { name: 'Hint', exact: true }).click()
  await page.getByText('90 moves remaining', { exact: false }).waitFor()
  const mobileFrom = await page.locator('#game .highlight').boundingBox()
  const mobileTo = await page.locator('#game .hint-target').boundingBox()
  assert.ok(mobileFrom && mobileTo)
  await page.mouse.move(mobileFrom.x + mobileFrom.width / 2, mobileFrom.y + mobileFrom.height / 2)
  await page.mouse.down()
  await page.mouse.move(mobileTo.x + mobileTo.width / 2, mobileTo.y + mobileTo.height / 2, { steps: 8 })
  await page.mouse.up()
  await page.getByText('89 moves remaining', { exact: false }).waitFor()
  assert.equal(await page.locator('.move-count').textContent(), '1')
  assert.deepEqual(errors, [], 'Browser errors')
  console.log('Browser hint, manual drag, apply hint, stop and auto-solve passed.')
} finally {
  await browser?.close()
  server.kill()
}
