import test from 'node:test'
import assert from 'node:assert/strict'
import { nextSlide, HELP_LENGTH, STORK_INTERVAL } from '../.solver-test/adventure.js'
test('straight segments are grouped without cutting corners', () => {
  const move = { id: 7, fromRow: 1, fromCol: 1, row: 3, col: 3, path: [{row:1,col:2},{row:1,col:3},{row:2,col:3},{row:3,col:3}] }
  assert.equal(nextSlide(move,0),1)
  assert.equal(nextSlide(move,2),3)
})
test('companion uses measured visits and limited four-gesture help', () => {
  assert.equal(STORK_INTERVAL,8)
  assert.equal(HELP_LENGTH,4)
})
