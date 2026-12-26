import { useState, useCallback, useRef, useEffect } from 'react'
import './App.css'
import StoryIntro from './StoryIntro'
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

function describeMove(move: Move): string {
  let prev = { row: move.fromRow, col: move.fromCol }
  const segments: { direction: string; count: number }[] = []
  for (const point of move.path) {
    const direction = point.row < prev.row ? '↑ up' : point.row > prev.row ? '↓ down'
      : point.col < prev.col ? '← left' : '→ right'
    const last = segments[segments.length - 1]
    if (last?.direction === direction) last.count++
    else segments.push({ direction, count: 1 })
    prev = point
  }
  return segments.map(segment => `${segment.direction} ${segment.count}`).join(', then ')
}

function PandaMark() {
  return (
    <span className="panda-mark" aria-hidden="true">
      <span className="panda-ear panda-ear-left" />
      <span className="panda-ear panda-ear-right" />
      <span className="panda-face">
        <span className="panda-eye panda-eye-left" />
        <span className="panda-eye panda-eye-right" />
        <span className="panda-nose" />
        <span className="panda-mouth" />
      </span>
    </span>
  )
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
      data-piece-id={config.id}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
    >
      {config.id === PANDA_ID && <PandaMark />}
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

  const [showIntro, setShowIntro] = useState(true)
  const finishIntro = useCallback(() => setShowIntro(false), [])
  const [moveCount, setMoveCount] = useState(0)
  const [solution, setSolution] = useState<Move[]>([])
  const [pending, setPending] = useState(false)
  const [autoSolving, setAutoSolving] = useState(false)
  const [autoStep, setAutoStep] = useState(0)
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

  const dragStartRef = useRef<{ x: number; y: number; startPos: PiecePosition; currentPos: PiecePosition } | null>(null)
  const gameRef = useRef<HTMLDivElement>(null)
  const forestRef = useRef<HTMLDivElement>(null)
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
    setAutoStep(0)
    setSolution([])
    setMessage('')
  }, [])

  useEffect(() => () => workerRef.current?.terminate(), [])

  const resetGame = () => {
    stopSolution()
    dragStartRef.current = null
    setDraggingId(null)
    setMoveCount(0)
    setPositions(new Map(initialPieces.map(piece => [
      piece.id, calculatePosition(piece.row, piece.col, piece.type),
    ])))
  }

  const requestSolution = (auto: boolean) => {
    if (pending || autoSolving || draggingId !== null || won) return
    setSolution([])
    setAutoStep(0)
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

  useEffect(() => {
    if (!autoSolving) return
    const move = solution[0]
    if (!move) {
      setAutoSolving(false)
      return
    }
    const timer = window.setTimeout(() => {
      const point = move.path[autoStep]
      const config = initialPieces.find(p => p.id === move.id)!
      setPositions(prev => new Map(prev).set(move.id,
        calculatePosition(point.row, point.col, config.type)))
      // One continuous gesture, including any turns, counts as one move.
      // If Stop interrupts the gesture midway, the partial move still counts.
      if (autoStep === 0) setMoveCount(prev => prev + 1)
      if (autoStep + 1 === move.path.length) {
        setAutoStep(0)
        setSolution(prev => prev.slice(1))
      } else {
        setAutoStep(prev => prev + 1)
      }
    }, autoStep === 0 ? 310 : 145)
    return () => window.clearTimeout(timer)
  }, [autoSolving, solution, autoStep])

  useEffect(() => {
    if (showIntro || draggingId !== null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      forestRef.current?.style.setProperty('--forest-x', `${(event.clientX / window.innerWidth - .5) * 12}px`)
      forestRef.current?.style.setProperty('--forest-y', `${(event.clientY / window.innerHeight - .5) * 8}px`)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => window.removeEventListener('pointermove', move)
  }, [showIntro, draggingId])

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
        currentPos: { ...pos },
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

      // Visual zoom on compact screens must not change grid coordinates.
      const game = gameRef.current
      const scale = game.getBoundingClientRect().width / game.offsetWidth
      const deltaX = (clientX - dragStartRef.current.x) / scale
      const deltaY = (clientY - dragStartRef.current.y) / scale

      const drag = dragStartRef.current
      const currentPos = drag.currentPos
      const maxGridIndexX = Math.floor((game.clientWidth - GRID_OFFSET - currentPos.width) / GRID_SIZE)
      const maxGridIndexY = Math.floor((game.clientHeight - GRID_OFFSET - currentPos.height) / GRID_SIZE)
      const maxLeft = GRID_OFFSET + Math.max(0, maxGridIndexX) * GRID_SIZE
      const maxTop = GRID_OFFSET + Math.max(0, maxGridIndexY) * GRID_SIZE
      const targetLeft = Math.min(maxLeft, snapToGrid(drag.startPos.left + deltaX))
      const targetTop = Math.min(maxTop, snapToGrid(drag.startPos.top + deltaY))

      // Move from the piece's latest position instead of locking the entire
      // gesture to its initial axis. Traverse one grid cell at a time,
      // never diagonally or through an occupied rectangle.
      let next = { ...currentPos }
      while (next.left !== targetLeft || next.top !== targetTop) {
        const dx = targetLeft - next.left
        const dy = targetTop - next.top
        const horizontal = dx ? { ...next, left: next.left + Math.sign(dx) * GRID_SIZE } : null
        const vertical = dy ? { ...next, top: next.top + Math.sign(dy) * GRID_SIZE } : null
        const candidates = Math.abs(dx) >= Math.abs(dy) ? [horizontal, vertical] : [vertical, horizontal]
        const legal = candidates.find(candidate => candidate &&
          !checkCollisions(draggingId, candidate, next.width, next.height))
        if (!legal) break
        next = legal
      }
      if (next.left !== currentPos.left || next.top !== currentPos.top) {
        drag.currentPos = next
        setPositions(prev => new Map(prev).set(draggingId, next))
      }
    },
    [draggingId, snapToGrid, checkCollisions]
  )

  const handleDragEnd = useCallback(() => {
    if (draggingId !== null && dragStartRef.current) {
      const current = dragStartRef.current.currentPos
      const start = dragStartRef.current.startPos
      if (current.top !== start.top || current.left !== start.left) {
        setMoveCount(prev => prev + 1)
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
  }, [draggingId, solution])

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

  if (showIntro) return <StoryIntro onFinish={finishIntro} />

  return (
    <>
    <div className="forest-background" ref={forestRef} aria-hidden="true" />
    <main className="puzzle-page game-reveal">
      <header className="page-heading">
        <h1>Panda’s <span>Way Home</span></h1>
        <p>Fallen bamboo blocks the way home. Help the little panda clear a path down the hill.</p>
      </header>

      <div className="play-layout">
        <div className={`toy${won ? ' is-won' : ''}`} aria-label="Sliding puzzle board">
          <div id="game" ref={gameRef} className={draggingId !== null ? 'is-dragging' : ''}>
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
            {hint && hint.path.slice(0, -1).map((point, index) => {
              const previous = index === 0 ? { row: hint.fromRow, col: hint.fromCol } : hint.path[index - 1]
              const following = hint.path[index + 1]
              // Mark actual corners, not every cell on a straight slide.
              if ((point.row === previous.row) === (following.row === point.row)) return null
              const pos = calculatePosition(point.row, point.col, getPieceConfig(hint.id).type)
              return <span key={index} className="hint-waypoint" aria-hidden="true"
                style={{ top: pos.top + pos.height / 2 + BORDER, left: pos.left + pos.width / 2 + BORDER,
                  zIndex: maxZIndexRef.current + 2 }} />
            })}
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
          <div className="exit-marker" aria-label="Goal: bottom center">
            <span className="exit-arrow" aria-hidden="true">↓</span>
            <span>EXIT</span>
          </div>
        </div>

        <section className="solution-container" aria-label="Puzzle controls">
          <div className="scorecard">
            <div>
              <span className="score-label">Moves</span>
              <strong className="move-count" aria-live="polite">{moveCount}</strong>
            </div>
            <button type="button" className="reset-button" onClick={resetGame}
              disabled={draggingId !== null} aria-label="Restart game">↻ Restart</button>
          </div>

          <div className="solution-actions">
            <button type="button" className="solution-button primary-button"
              onClick={hint ? stopSolution : () => requestSolution(false)}
              aria-pressed={Boolean(hint)}
              disabled={won || pending || autoSolving || draggingId !== null}>
              {hint ? 'Hide hint' : 'Hint'} <span aria-hidden="true">{hint ? '×' : '→'}</span>
            </button>
            {pending || autoSolving ? (
              <button type="button" className="solution-button stop-button"
                onClick={stopSolution}>Stop <span aria-hidden="true">■</span></button>
            ) : (
              <button type="button" className="solution-button"
                onClick={() => requestSolution(true)}
                disabled={won || draggingId !== null}>
                Auto-solve <span aria-hidden="true">▶</span>
              </button>
            )}
          </div>

          <div className="status-area" aria-live="polite">
            {won ? <p className="animation-status won-status">Panda is home! <span aria-hidden="true">✓</span></p>
              : pending ? <p className="animation-status">Calculating solution…</p>
              : autoSolving ? <p className="animation-status">{solution.length} moves remaining</p>
              : hint ? (
                <p className="animation-status">
                  Move {hint.id === PANDA_ID ? 'the panda' : 'the marked block'}{' '}
                  {describeMove(hint)}
                  <span className="remaining">{solution.length} moves remaining</span>
                </p>
              ) : message ? <p className="animation-status">{message}</p>
              : <p className="play-instruction">Drag one block at a time. Need a hand? Try a hint.</p>}
          </div>
        </section>
      </div>
    </main>
    </>
  )
}

export default App
