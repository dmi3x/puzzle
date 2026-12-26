import { solvePuzzle } from './solver'
import type { GridPiece, SolverResponse } from './solver'

self.addEventListener('message', (event: MessageEvent<GridPiece[]>) => {
  let response: SolverResponse
  try {
    response = { moves: solvePuzzle(event.data) }
  } catch (error) {
    response = { error: error instanceof Error ? error.message : 'Unknown solver error' }
  }
  self.postMessage(response)
})
