// Grid coordinates are one-based, matching the game's PieceConfig.
export const H = 1
export const V = 2
export const HV = 3
export const BOARD_COLS = 4
export const BOARD_ROWS = 5
export const PANDA_ID = 2

export interface GridPiece {
  id: number
  row: number
  col: number
  type: number | null
}

export interface PieceConfig extends GridPiece {
  text: string
}

export const initialPieces: PieceConfig[] = [
  { id: 1, row: 1, col: 1, type: V, text: '\u{1f33f}' },
  { id: 2, row: 1, col: 2, type: HV, text: '\u{1f43c}' },
  { id: 3, row: 1, col: 4, type: V, text: '\u{1f33f}' },
  { id: 4, row: 3, col: 1, type: V, text: '\u{1f33f}' },
  { id: 5, row: 3, col: 4, type: V, text: '\u{1f33f}' },
  { id: 6, row: 3, col: 2, type: H, text: '\u{1f343}' },
  { id: 7, row: 4, col: 2, type: null, text: '\u{1f98b}' },
  { id: 8, row: 4, col: 3, type: null, text: '\u{1f99c}' },
  { id: 9, row: 5, col: 1, type: null, text: '\u{1f98e}' },
  { id: 10, row: 5, col: 4, type: null, text: '\u{1f41b}' },
]

export interface GridPoint {
  row: number
  col: number
}

export interface Move {
  id: number
  fromRow: number
  fromCol: number
  row: number
  col: number
  // Consecutive orthogonal, collision-free anchors (excluding the start).
  path: GridPoint[]
}

export type SolverResponse = { moves: Move[] | null } | { error: string }

const CELL_COUNT = BOARD_ROWS * BOARD_COLS
const GOAL = (BOARD_ROWS - 2) * BOARD_COLS + 1
const directions = [[-1, 0], [1, 0], [0, -1], [0, 1]]

export function pieceSize(type: number | null) {
  return {
    width: type === H || type === HV ? 2 : 1,
    height: type === V || type === HV ? 2 : 1,
  }
}

export function isSolved(pieces: readonly GridPiece[]) {
  return pieces.some(p => p.id === PANDA_ID && p.row === 4 && p.col === 2)
}

// A 20-bit occupancy mask for each possible anchor and shape.
// Zero means the shape would extend beyond the board.
function shapeMasks(type: number | null): number[] {
  const { width, height } = pieceSize(type)
  return Array.from({ length: CELL_COUNT }, (_, anchor) => {
    const row = Math.floor(anchor / BOARD_COLS)
    const col = anchor % BOARD_COLS
    if (row + height > BOARD_ROWS || col + width > BOARD_COLS) return 0
    let mask = 0
    for (let dy = 0; dy < height; dy++) {
      for (let dx = 0; dx < width; dx++) {
        mask |= 1 << (anchor + dy * BOARD_COLS + dx)
      }
    }
    return mask
  })
}

const masks = [shapeMasks(null), shapeMasks(H), shapeMasks(V), shapeMasks(HV)]

interface SearchNode {
  anchors: number[]
  parent: number
  move: Move | null
}

// Breadth-first search on the *unlabeled* state graph: swapping two
// equally shaped blocks does not change legal moves or the goal.
// Each queue entry nevertheless retains its actual piece identities,
// so the reconstructed path never swaps emojis or teleports blocks.
// Each edge is a continuous drag of one piece, including legal turns.
export function solvePuzzle(pieces: readonly GridPiece[]): Move[] | null {
  const panda = pieces.findIndex(piece => piece.id === PANDA_ID && piece.type === HV)
  if (panda === -1 || new Set(pieces.map(p => p.id)).size !== pieces.length) {
    throw new Error('Invalid puzzle pieces')
  }
  const types = pieces.map(piece => piece.type ?? 0)
  const anchors = pieces.map(piece => {
    if (!Number.isInteger(piece.row) || !Number.isInteger(piece.col) ||
      piece.row < 1 || piece.row > BOARD_ROWS || piece.col < 1 || piece.col > BOARD_COLS) {
      throw new Error('Piece outside grid')
    }
    return (piece.row - 1) * BOARD_COLS + piece.col - 1
  })
  let initialMask = 0
  for (let i = 0; i < anchors.length; i++) {
    const mask = masks[types[i]]?.[anchors[i]]
    if (!mask || (initialMask & mask)) throw new Error('Invalid puzzle layout')
    initialMask |= mask
  }

  function key(state: number[]) {
    const groups = [0, 0, 0, 0]
    for (let i = 0; i < state.length; i++) {
      if (i !== panda) groups[types[i]] |= 1 << state[i]
    }
    return state[panda] + ':' + groups.join(',')
  }

  const queue: SearchNode[] = [{ anchors, parent: -1, move: null }]
  const visited = new Set([key(anchors)])
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head]
    if (current.anchors[panda] === GOAL) {
      const path: Move[] = []
      for (let index = head; queue[index].parent !== -1; index = queue[index].parent) {
        path.push(queue[index].move!)
      }
      return path.reverse()
    }

    let occupied = 0
    for (let i = 0; i < current.anchors.length; i++) {
      occupied |= masks[types[i]][current.anchors[i]]
    }
    for (let i = 0; i < current.anchors.length; i++) {
      const anchor = current.anchors[i]
      const row = Math.floor(anchor / BOARD_COLS)
      const col = anchor % BOARD_COLS
      const shape = masks[types[i]]
      const others = occupied ^ shape[anchor]
      // Explore all positions reachable while holding this one piece.
      // Other pieces remain stationary, so a connected path is a legal
      // single gesture even if it turns a corner.
      const parents = new Int8Array(CELL_COUNT).fill(-2)
      parents[anchor] = -1
      const reachable = [anchor]
      for (let cursor = 0; cursor < reachable.length; cursor++) {
        const here = reachable[cursor]
        const y = Math.floor(here / BOARD_COLS)
        const x = here % BOARD_COLS
        for (const [dy, dx] of directions) {
          const ny = y + dy
          const nx = x + dx
          if (ny < 0 || ny >= BOARD_ROWS || nx < 0 || nx >= BOARD_COLS) continue
          const target = ny * BOARD_COLS + nx
          if (parents[target] !== -2 || !shape[target] || (shape[target] & others)) continue
          parents[target] = here
          reachable.push(target)

          const next = current.anchors.slice()
          next[i] = target
          const nextKey = key(next)
          if (visited.has(nextKey)) continue
          visited.add(nextKey)
          const path: GridPoint[] = []
          for (let cell = target; cell !== anchor; cell = parents[cell]) {
            path.push({ row: Math.floor(cell / BOARD_COLS) + 1, col: cell % BOARD_COLS + 1 })
          }
          path.reverse()
          queue.push({
            anchors: next,
            parent: head,
            move: { id: pieces[i].id, fromRow: row + 1, fromCol: col + 1,
              row: ny + 1, col: nx + 1, path },
          })
        }
      }
    }
  }
  return null
}
