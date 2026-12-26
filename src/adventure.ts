import type { GridPiece, GridPoint, Move } from './solver'

export const HELP_LENGTH = 4
export const STORM_INTERVAL = 16
export const LIGHTNING_INTERVAL = 7

// Group contiguous straight stretches, but never cut diagonally around corners.
export function nextSlide(move: Move, start: number): number {
  const prior: GridPoint = start === 0 ? { row: move.fromRow, col: move.fromCol } : move.path[start - 1]
  const first = move.path[start]
  const dy = first.row - prior.row
  const dx = first.col - prior.col
  let end = start
  while (end + 1 < move.path.length &&
    move.path[end + 1].row - move.path[end].row === dy &&
    move.path[end + 1].col - move.path[end].col === dx) end++
  return end
}

export function reverseMove(move: Move): Move {
  const path = [{ row: move.fromRow, col: move.fromCol }, ...move.path.slice(0, -1)].reverse()
  return { id: move.id, fromRow: move.row, fromCol: move.col, row: move.fromRow, col: move.fromCol, path }
}

// Same-shaped pieces are interchangeable for the puzzle's goal.
export function boardKey(board: readonly GridPiece[]): string {
  return board.map(p => [p.type ?? 0, p.row, p.col].join(':')).sort().join('|')
}
