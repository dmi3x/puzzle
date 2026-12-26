import test from 'node:test'
import assert from 'node:assert/strict'
import { initialPieces, solvePuzzle, isSolved } from '../.solver-test/solver.js'

// Independent rectangle/cell-based oracle. Mirrors the game's 4 x 5
// board, continuous drag and intermediate collision constraints, without
// sharing the solver's bit masks, hashing or neighbor-generation code.
const clone = board => board.map(piece => ({ ...piece }))
const w = p => p.type === 1 || p.type === 3 ? 2 : 1
const h = p => p.type === 2 || p.type === 3 ? 2 : 1
function canPlace(board, p, row, col) {
  if (row < 1 || col < 1 || row + h(p) > 6 || col + w(p) > 5) return false
  return board.every(q => q.id === p.id ||
    row + h(p) <= q.row || q.row + h(q) <= row ||
    col + w(p) <= q.col || q.col + w(q) <= col)
}
function apply(board, move) {
  const piece = board.find(p => p.id === move.id)
  assert.ok(piece, 'unknown piece')
  assert.equal(piece.row, move.fromRow)
  assert.equal(piece.col, move.fromCol)
  assert.ok(move.path.length > 0, 'empty gesture')
  let previous = { row: piece.row, col: piece.col }
  for (const point of move.path) {
    assert.equal(Math.abs(point.row - previous.row) + Math.abs(point.col - previous.col), 1, 'non-adjacent or diagonal step')
    assert.ok(canPlace(board, piece, point.row, point.col), 'collision or out of bounds')
    previous = point
  }
  assert.equal(previous.row, move.row)
  assert.equal(previous.col, move.col)
  assert.ok(piece.row !== move.row || piece.col !== move.col, 'no-op gesture')
  piece.row = move.row
  piece.col = move.col
}
function replay(start, path) {
  assert.ok(path, 'expected a solution')
  const board = clone(start)
  for (const move of path) apply(board, move)
  const panda = board.find(p => p.id === 2)
  assert.equal(panda.row, 4)
  assert.equal(panda.col, 2)
  assert.ok(isSolved(board))
  return board
}
function neighbors(board) {
  const moves = []
  for (const p of board) {
    const queue = [{ row: p.row, col: p.col, path: [] }]
    const seen = new Set([`${p.row},${p.col}`])
    for (const pos of queue) {
      for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const row = pos.row + dy
        const col = pos.col + dx
        const key = `${row},${col}`
        if (seen.has(key) || !canPlace(board, p, row, col)) continue
        seen.add(key)
        const path = [...pos.path, { row, col }]
        queue.push({ row, col, path })
        moves.push({ id: p.id, fromRow: p.row, fromCol: p.col, row, col, path })
      }
    }
  }
  return moves
}

test('initial layout: all 81 continuous drags are legal and reach the exit', () => {
  const board = clone(initialPieces)
  const before = clone(board)
  const started = performance.now()
  const solution = solvePuzzle(board)
  console.log('Initial solve: %d moves in %d ms', solution.length, Math.round(performance.now() - started))
  assert.equal(solution.length, 81)
  assert.ok(solution.some(move => move.fromRow !== move.row && move.fromCol !== move.col), 'solution must exercise a turn')
  replay(board, solution)
  assert.deepEqual(board, before, 'solver must not mutate input')
})

test('solution from intermediate positions, including already solved', () => {
  const board = clone(initialPieces)
  const solution = solvePuzzle(board)
  for (let i = 0; i < solution.length; i++) {
    if (i % 9 === 0 || i === solution.length - 1) {
      const remaining = solvePuzzle(board)
      assert.equal(remaining.length, solution.length - i)
      replay(board, remaining)
    }
    apply(board, solution[i])
  }
  assert.deepEqual(solvePuzzle(board), [])
})

test('arbitrary legal player moves and differently labeled equal-size blocks', () => {
  let seed = 193925
  const random = max => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed % max
  }
  for (let trial = 0; trial < 20; trial++) {
    const board = clone(initialPieces)
    // Swapping the identities, not the geometry, must still produce a
    // path using the correct real piece ID at every step.
    ;[board[0].id, board[2].id] = [board[2].id, board[0].id]
    ;[board[6].id, board[9].id] = [board[9].id, board[6].id]
    for (let step = 0; step < 20 + trial * 3; step++) {
      const moves = neighbors(board)
      apply(board, moves[random(moves.length)])
    }
    replay(board, solvePuzzle(board))
  }
})

test('impossible and invalid layouts are distinguished', () => {
  const blocked = [{ id: 2, row: 1, col: 2, type: 3 }]
  for (let row = 1; row <= 5; row++) {
    for (let col = 1; col <= 4; col++) {
      if (row <= 2 && (col === 2 || col === 3)) continue
      blocked.push({ id: 100 + row * 4 + col, row, col, type: null })
    }
  }
  assert.equal(solvePuzzle(blocked), null)
  const overlapping = clone(initialPieces)
  overlapping[0].col = 2
  assert.throws(() => solvePuzzle(overlapping), /Invalid puzzle layout/)
  const outOfBounds = clone(initialPieces)
  outOfBounds[0].row = 5
  assert.throws(() => solvePuzzle(outOfBounds), /Invalid puzzle layout/)
})
