import test from 'node:test'
import assert from 'node:assert/strict'
import { nextSlide, reverseMove, boardKey, stormRewindCount } from '../.solver-test/adventure.js'
import { initialPieces, solvePuzzle } from '../.solver-test/solver.js'
test('straight segments are grouped without cutting corners', () => {
  const move = { id: 7, fromRow: 1, fromCol: 1, row: 3, col: 3, path: [{row:1,col:2},{row:1,col:3},{row:2,col:3},{row:3,col:3}] }
  assert.equal(nextSlide(move,0),1)
  assert.equal(nextSlide(move,2),3)
  assert.deepEqual(reverseMove(reverseMove(move)),move)
})
test('reversing two solver gestures restores the exact earlier state', () => {
  const path = solvePuzzle(initialPieces)
  const board = initialPieces.map(p => ({...p}))
  const apply = move => {const p = board.find(p => p.id === move.id);assert.equal(p.row,move.fromRow);assert.equal(p.col,move.fromCol);p.row=move.row;p.col=move.col}
  path.slice(0,14).forEach(apply)
  const before = structuredClone(board)
  path.slice(14,16).forEach(apply)
  path.slice(14,16).reverse().map(reverseMove).forEach(apply)
  assert.deepEqual(board,before)
  assert.equal(boardKey(board),boardKey(before))
})

test('storm strength ranges from two to five moves and respects available history', () => {
  for (const [random, expected] of [[0,2],[.44,2],[.45,3],[.74,3],[.75,4],[.89,4],[.90,5],[.999,5]]) {
    assert.equal(stormRewindCount(16,random),expected)
  }
  assert.equal(stormRewindCount(3,.99),3)
  assert.equal(stormRewindCount(0,.99),0)
})
test('all storm strengths reverse legal gestures and restore exact snapshots', () => {
  const path = solvePuzzle(initialPieces)
  for (let strength=2; strength<=5; strength++) {
    const board = initialPieces.map(p => ({...p}))
    const apply = move => {const p = board.find(p => p.id === move.id);assert.equal(p.row,move.fromRow);assert.equal(p.col,move.fromCol);p.row=move.row;p.col=move.col}
    path.slice(0,16-strength).forEach(apply)
    const before = structuredClone(board)
    path.slice(16-strength,16).forEach(apply)
    path.slice(16-strength,16).reverse().map(reverseMove).forEach(apply)
    assert.deepEqual(board,before)
  }
})
