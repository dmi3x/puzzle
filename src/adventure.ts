import type { GridPoint, Move } from './solver'

export const HELP_LENGTH = 4
export const STORK_INTERVAL = 8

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

