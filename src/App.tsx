import { useState, useCallback, useRef, useEffect } from 'react'
import './App.css'
import { H, V, HV, PANDA_ID, initialPieces } from './solver'
import type { GridPiece, Move, PieceConfig, SolverResponse } from './solver'

const SIZE = 80
const BORDER = 2
const MARGIN = 2
const GRID_SIZE = SIZE + BORDER * 2 + MARGIN
const GRID_OFFSET = MARGIN + BORDER * 2 // First valid grid position (6px)
const RECTANGLE = SIZE * 2 + BORDER * 2 + MARGIN

interface PiecePosition {
  top: number
  left: number
  width: number
  height: number
}

function calculatePosition(row: number, col: number, type: number | null): PiecePosition {
  let width = SIZE
  let height = SIZE
  const top = MARGIN * row + (SIZE * (row - 1) + BORDER * 2 * row)
  const left = MARGIN * col + (SIZE * (col - 1) + BORDER * 2 * col)

  switch (type) {
    case H:
      width = RECTANGLE
      break
    case V:
      height = RECTANGLE
      break
    case HV:
      height = RECTANGLE
      width = RECTANGLE
      break
  }

  return { top, left, width, height }
}

function isIntersect(
  pos: { top: number; left: number },
  aWidth: number,
  aHeight: number,
  b: PiecePosition
): boolean {
  const aTop = pos.top
  const aLeft = pos.left
  const aBottom = aTop + aHeight
  const aRight = aLeft + aWidth
  const bTop = b.top
  const bLeft = b.left
  const bBottom = bTop + b.height
  const bRight = bLeft + b.width

  return !(bLeft >= aRight || bRight <= aLeft || bTop >= aBottom || bBottom <= aTop)
}

interface PieceProps {
  config: PieceConfig
  position: PiecePosition
  onDragStart: (id: number, e: React.MouseEvent | React.TouchEvent) => void
  zIndex: number
  highlighted: boolean
}

function Piece({ config, position, onDragStart, zIndex, highlighted }: PieceProps) {
  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    onDragStart(config.id, e)
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    onDragStart(config.id, e)
  }

  return (
    <div
      className={`item figure-${config.type}${highlighted ? ' highlight' : ''}`}
      style={{
        top: position.top,
        left: position.left,
        width: position.width,
        height: position.height,
        zIndex,
      }}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
    >
      <span className="text">{config.text}</span>
    </div>
  )
}

function App() {
  const [positions, setPositions] = useState<Map<number, PiecePosition>>(() => {
    const map = new Map<number, PiecePosition>()
    initialPieces.forEach((piece) => {
      map.set(piece.id, calculatePosition(piece.row, piece.col, piece.type))
    })
    return map
  })

  const [solution, setSolution] = useState<Move[]>([])
  const [pending, setPending] = useState(false)
  const [autoSolving, setAutoSolving] = useState(false)
  const [message, setMessage] = useState('')
  const workerRef = useRef<Worker | null>(null)

  const [draggingId, setDraggingId] = useState<number | null>(null)
  const [zIndices, setZIndices] = useState<Map<number, number>>(() => {
    const map = new Map<number, number>()
    initialPieces.forEach((piece, index) => {
      map.set(piece.id, index)
    })
    return map
  })

  const dragStartRef = useRef<{ x: number; y: number; startPos: PiecePosition } | null>(null)
  const gameRef = useRef<HTMLDivElement>(null)
  const maxZIndexRef = useRef(initialPieces.length)

  const panda = positions.get(PANDA_ID)!
  const won = panda.top === GRID_OFFSET + 3 * GRID_SIZE &&
    panda.left === GRID_OFFSET + GRID_SIZE
  const hint = !autoSolving ? solution[0] : undefined

  const stopSolution = useCallback(() => {
    workerRef.current?.terminate()
    workerRef.current = null
    setPending(false)
    setAutoSolving(false)
    setSolution([])
    setMessage('')
  }, [])

  useEffect(() => () => workerRef.current?.terminate(), [])

  const requestSolution = (auto: boolean) => {
    if (pending || autoSolving || draggingId !== null || won) return
    setSolution([])
    setMessage('')
    const board: GridPiece[] = initialPieces.map(piece => {
      const position = positions.get(piece.id)!
      return {
        id: piece.id,
        type: piece.type,
        row: 1 + (position.top - GRID_OFFSET) / GRID_SIZE,
        col: 1 + (position.left - GRID_OFFSET) / GRID_SIZE,
      }
    })
    setPending(true)
    try {
      const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })
      workerRef.current = worker
      const finish = () => {
        worker.terminate()
        workerRef.current = null
        setPending(false)
      }
      worker.onmessage = (event: MessageEvent<SolverResponse>) => {
        if (workerRef.current !== worker) return
        finish()
        if ('error' in event.data) {
          setMessage('Could not calculate a solution.')
        } else if (event.data.moves === null) {
          setMessage('No solution found for this position.')
        } else {
          setSolution(event.data.moves)
          setAutoSolving(auto && event.data.moves.length > 0)
        }
      }
      worker.onerror = () => {
        if (workerRef.current !== worker) return
        finish()
        setMessage('Could not calculate a solution.')
      }
      worker.postMessage(board)
    } catch {
      stopSolution()
      setMessage('Could not calculate a solution.')
    }
  }

  const applyMove = useCallback((move: Move) => {
    setPositions(prev => {
      const next = new Map(prev)
      const config = initialPieces.find(p => p.id === move.id)!
      next.set(move.id, calculatePosition(move.row, move.col, config.type))
      return next
    })
    setSolution(prev => prev.slice(1))
  }, [])

  useEffect(() => {
    if (!autoSolving) return
    if (solution.length === 0) {
      setAutoSolving(false)
      return
    }
    const timer = window.setTimeout(() => applyMove(solution[0]), 350)
    return () => window.clearTimeout(timer)
  }, [autoSolving, solution, applyMove])

  const getPieceConfig = useCallback((id: number) => {
    return initialPieces.find((p) => p.id === id)!
  }, [])

  const snapToGrid = useCallback((value: number): number => {
    const gridIndex = Math.round((value - GRID_OFFSET) / GRID_SIZE)
    return GRID_OFFSET + Math.max(0, gridIndex) * GRID_SIZE
  }, [])

  const checkCollisions = useCallback(
    (
      draggedId: number,
      newPos: { top: number; left: number },
      width: number,
      height: number
    ): boolean => {
      for (const [id, pos] of positions) {
        if (id === draggedId) continue
        if (isIntersect(newPos, width, height, pos)) {
          return true
        }
      }
      return false
    },
    [positions]
  )

  const isPathClear = useCallback(
    (
      startPos: PiecePosition,
      targetPos: { top: number; left: number },
      width: number,
      height: number,
      pieceId: number
    ) => {
      const deltaX = targetPos.left - startPos.left
      const deltaY = targetPos.top - startPos.top

      const steps = Math.max(Math.abs(deltaX), Math.abs(deltaY)) / GRID_SIZE
      const stepX = deltaX === 0 ? 0 : GRID_SIZE * Math.sign(deltaX)
      const stepY = deltaY === 0 ? 0 : GRID_SIZE * Math.sign(deltaY)

      for (let step = 1; step <= steps; step += 1) {
        const nextPos = {
          left: startPos.left + stepX * step,
          top: startPos.top + stepY * step,
        }
        if (checkCollisions(pieceId, nextPos, width, height)) {
          return false
        }
      }

      return true
    },
    [checkCollisions]
  )

  const handleDragStart = useCallback(
    (id: number, e: React.MouseEvent | React.TouchEvent) => {
      if (autoSolving || pending || draggingId !== null) return
      const pos = positions.get(id)
      if (!pos) return
      setMessage('')

      let clientX: number, clientY: number
      if ('touches' in e) {
        clientX = e.touches[0].clientX
        clientY = e.touches[0].clientY
      } else {
        clientX = e.clientX
        clientY = e.clientY
      }

      dragStartRef.current = {
        x: clientX,
        y: clientY,
        startPos: { ...pos },
      }

      setDraggingId(id)
      maxZIndexRef.current += 1
      setZIndices((prev) => {
        const newMap = new Map(prev)
        newMap.set(id, maxZIndexRef.current)
        return newMap
      })
    },
    [positions, autoSolving, pending, draggingId]
  )

  const handleDragMove = useCallback(
    (e: MouseEvent | TouchEvent) => {
      if (draggingId === null || !dragStartRef.current || !gameRef.current) return

      let clientX: number, clientY: number
      if ('touches' in e) {
        clientX = e.touches[0].clientX
        clientY = e.touches[0].clientY
        e.preventDefault()
      } else {
        clientX = e.clientX
        clientY = e.clientY
      }

      const deltaX = clientX - dragStartRef.current.x
      const deltaY = clientY - dragStartRef.current.y

      const piece = getPieceConfig(draggingId)
      const currentPos = positions.get(draggingId)!

      let newLeft = snapToGrid(dragStartRef.current.startPos.left + deltaX)
      let newTop = snapToGrid(dragStartRef.current.startPos.top + deltaY)

      if (newLeft !== dragStartRef.current.startPos.left && newTop !== dragStartRef.current.startPos.top) {
        if (Math.abs(deltaX) >= Math.abs(deltaY)) {
          newTop = dragStartRef.current.startPos.top
        } else {
          newLeft = dragStartRef.current.startPos.left
        }
      }

      const gameRect = gameRef.current.getBoundingClientRect()
      const gameWidth = gameRect.width - BORDER * 2
      const gameHeight = gameRect.height - BORDER * 2

      const maxGridIndexX = Math.floor((gameWidth - GRID_OFFSET - currentPos.width) / GRID_SIZE)
      const maxGridIndexY = Math.floor((gameHeight - GRID_OFFSET - currentPos.height) / GRID_SIZE)
      const maxLeft = GRID_OFFSET + Math.max(0, maxGridIndexX) * GRID_SIZE
      const maxTop = GRID_OFFSET + Math.max(0, maxGridIndexY) * GRID_SIZE

      newLeft = Math.max(GRID_OFFSET, Math.min(newLeft, maxLeft))
      newTop = Math.max(GRID_OFFSET, Math.min(newTop, maxTop))

      const hasCollision = checkCollisions(
        draggingId,
        { top: newTop, left: newLeft },
        currentPos.width,
        currentPos.height
      )

      const hasClearPath = isPathClear(
        dragStartRef.current.startPos,
        { top: newTop, left: newLeft },
        currentPos.width,
        currentPos.height,
        draggingId
      )

      if (!hasCollision && hasClearPath) {
        setPositions((prev) => {
          const newMap = new Map(prev)
          newMap.set(piece.id, {
            ...currentPos,
            top: newTop,
            left: newLeft,
          })
          return newMap
        })
      }
    },
    [draggingId, positions, getPieceConfig, snapToGrid, checkCollisions, isPathClear]
  )

  const handleDragEnd = useCallback(() => {
    if (draggingId !== null && dragStartRef.current) {
      const current = positions.get(draggingId)!
      const start = dragStartRef.current.startPos
      if (current.top !== start.top || current.left !== start.left) {
        const nextMove = solution[0]
        if (nextMove?.id === draggingId &&
          current.top === GRID_OFFSET + (nextMove.row - 1) * GRID_SIZE &&
          current.left === GRID_OFFSET + (nextMove.col - 1) * GRID_SIZE) {
          setSolution(prev => prev.slice(1))
        } else {
          setSolution([])
        }
      }
    }
    setDraggingId(null)
    dragStartRef.current = null
  }, [draggingId, positions, solution])

  useEffect(() => {
    if (draggingId !== null) {
      window.addEventListener('mousemove', handleDragMove)
      window.addEventListener('mouseup', handleDragEnd)
      window.addEventListener('touchmove', handleDragMove, { passive: false })
      window.addEventListener('touchend', handleDragEnd)
      window.addEventListener('touchcancel', handleDragEnd)

      return () => {
        window.removeEventListener('mousemove', handleDragMove)
        window.removeEventListener('mouseup', handleDragEnd)
        window.removeEventListener('touchmove', handleDragMove)
        window.removeEventListener('touchend', handleDragEnd)
        window.removeEventListener('touchcancel', handleDragEnd)
      }
    }
  }, [draggingId, handleDragMove, handleDragEnd])

  return (
    <>
      <h1>Help the panda get down</h1>
      <div id="game" ref={gameRef}>
        {initialPieces.map((piece) => (
          <Piece
            key={piece.id}
            config={piece}
            position={positions.get(piece.id)!}
            onDragStart={handleDragStart}
            zIndex={zIndices.get(piece.id) || 0}
            highlighted={hint?.id === piece.id}
          />
        ))}
        {hint && (
          <div
            className="hint-target"
            aria-hidden="true"
            style={{
              ...calculatePosition(hint.row, hint.col, getPieceConfig(hint.id).type),
              zIndex: maxZIndexRef.current + 1,
            }}
          />
        )}
      </div>
      <div className="solution-container">
        <div className="solution-actions">
          <button className="solution-button" onClick={() => requestSolution(false)}
            disabled={won || pending || autoSolving || draggingId !== null}>
            💡 Hint
          </button>
          <button className="solution-button" onClick={() => requestSolution(true)}
            disabled={won || pending || autoSolving || draggingId !== null}>
            ▶ Auto-solve
          </button>
          {(pending || autoSolving) && (
            <button className="solution-button stop-button" onClick={stopSolution}>Stop</button>
          )}
          {hint && (
            <button className="solution-button" onClick={() => applyMove(hint)}
              disabled={draggingId !== null}>Apply hint</button>
          )}
        </div>
        <div aria-live="polite">
          {won ? <p className="animation-status">🐼 You did it!</p>
            : pending ? <p className="animation-status">Calculating solution…</p>
            : autoSolving ? <p className="animation-status">{solution.length} moves remaining</p>
            : hint ? (
              <p className="animation-status">
                Move {getPieceConfig(hint.id).text}{' '}
                {hint.row < hint.fromRow ? '↑ up' : hint.row > hint.fromRow ? '↓ down'
                  : hint.col < hint.fromCol ? '← left' : '→ right'}{' '}
                {Math.abs(hint.row - hint.fromRow) + Math.abs(hint.col - hint.fromCol)}
                {' · '}{solution.length} moves remaining
              </p>
            ) : message ? <p className="animation-status">{message}</p> : null}
        </div>
      </div>
    </>
  )
}

export default App
