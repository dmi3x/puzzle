import test from 'node:test'
import assert from 'node:assert/strict'
import { nextSlide, reverseMove, boardKey } from '../.solver-test/adventure.js'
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
