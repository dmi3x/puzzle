import { useState, useCallback, useRef, useEffect } from 'react'
import './App.css'
import StoryIntro from './StoryIntro'
import TheatreLayers from './TheatreLayers'
import crane from './assets/crane-helper.webp'
import homeScene from './assets/panda-home.webp'
import { nextSlide, reverseMove, boardKey, STORM_INTERVAL, LIGHTNING_INTERVAL, HELP_LENGTH, STUCK_MOVES, BLOCKED_ATTEMPTS, REPEATED_LAYOUTS, CRANE_COOLDOWN_MOVES, CRANE_COOLDOWN_MS, stormRewindCount } from './adventure'
import type { GridPoint } from './solver'
import { H, V, HV, PANDA_ID, initialPieces } from './solver'
import type { GridPiece, Move, PieceConfig, SolverResponse } from './solver'

const SIZE = 80
const BORDER = 2
const MARGIN = 2
const GRID_SIZE = SIZE + BORDER * 2 + MARGIN
const GRID_OFFSET = MARGIN + BORDER * 2 // First valid grid position (6px)
const RECTANGLE = SIZE * 2 + BORDER * 2 + MARGIN

type AdventureEvent = 'crane' | 'lightning' | 'gust' | 'storm'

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

function PandaMark({ mood = 'calm' }: { mood?: 'calm' | 'happy' | 'worried' }) {
  return (
    <span className={`panda-mark panda-${mood}`} aria-hidden="true">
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
  clue?: string
  mood?: 'calm' | 'happy' | 'worried'
}

function Piece({ config, position, onDragStart, zIndex, highlighted, clue, mood }: PieceProps) {
  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    onDragStart(config.id, e)
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    onDragStart(config.id, e)
  }

  return (
    <div
      className={`item figure-${config.type}${highlighted ? ' highlight' : ''}${clue ? ' lightning-marked' : ''}`}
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
      {config.id === PANDA_ID && <PandaMark mood={mood} />}
      {clue && <span className="tile-clue" aria-hidden="true">{clue}</span>}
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
  const [finalDismissed, setFinalDismissed] = useState(false)
  const [showFinal, setShowFinal] = useState(false)
  const finishIntro = useCallback(() => setShowIntro(false), [])
  const [mode, setMode] = useState<'classic' | 'adventure'>('classic')
  const adventure = mode === 'adventure'
  const [moveCount, setMoveCount] = useState(0)
  const [adviceLeft, setAdviceLeft] = useState(0)
  const [offer, setOffer] = useState(false)
  const [helpPending, setHelpPending] = useState(false)
  const [craneLeaving, setCraneLeaving] = useState(false)
  const craneWasActive = useRef(false)
  const nextOfferTurn = useRef(0)
  const nextOfferAt = useRef(0)
  const [mood, setMood] = useState<'calm' | 'happy' | 'worried'>('calm')
  const dragMoodRef = useRef(mood)
  const [distance, setDistance] = useState<number | null>(null)
  const [ambientGust, setAmbientGust] = useState(false)
  const [activeEvent, setActiveEvent] = useState<AdventureEvent | null>(null)
  const activeEventRef = useRef<AdventureEvent | null>(null)
  const lightningStartedAt = useRef(0)
  const [lightningConsumed, setLightningConsumed] = useState(false)
  // Synchronous ownership prevents callbacks in the same render (worker, timer,
  // drag-end) from starting two events before React commits state.
  const claimEvent = useCallback((kind: AdventureEvent) => {
    if (activeEventRef.current !== null) return false
    activeEventRef.current = kind
    setActiveEvent(kind)
    return true
  }, [])
  const releaseEvent = useCallback((kind: AdventureEvent) => {
    if (activeEventRef.current !== kind) return
    activeEventRef.current = null
    setActiveEvent(null)
  }, [])
  const [event, setEvent] = useState<'lightning' | 'wind' | 'rewind' | 'afterwind' | null>(null)
  const [clues, setClues] = useState<Map<number, string>>(new Map())
  const [rewind, setRewind] = useState<Move[]>([])
  const [rewindCount, setRewindCount] = useState(0)
  const [rewindStep, setRewindStep] = useState(0)
  const historyRef = useRef<Move[]>([])
  const turnRef = useRef(0)
  const blockedRef = useRef(0)
  const visitsRef = useRef(new Map<string, number>())
  const progressRef = useRef({ previous: Infinity, stagnant: 0, observedTurn: -1 })
  const lightningRef = useRef(false)
  const lightningMoveRef = useRef<Move | null>(null)
  const helpfulTurnRef = useRef(-1)
  const weatherBusy = event === 'wind' || event === 'rewind'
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

  const dragStartRef = useRef<{ x: number; y: number; startPos: PiecePosition; currentPos: PiecePosition; path: GridPoint[]; attempted: boolean } | null>(null)
  const gameRef = useRef<HTMLDivElement>(null)
  const maxZIndexRef = useRef(initialPieces.length)

  const panda = positions.get(PANDA_ID)!
  const won = draggingId === null && panda.top === GRID_OFFSET + 3 * GRID_SIZE &&
    panda.left === GRID_OFFSET + GRID_SIZE
  useEffect(() => {
    if (!adventure || !won || draggingId !== null || autoSolving || finalDismissed) return
    const timer = window.setTimeout(() => setShowFinal(true), 650)
    return () => window.clearTimeout(timer)
  }, [adventure, won, draggingId, autoSolving, finalDismissed])
  const hint = !autoSolving && !weatherBusy && (!adventure || adviceLeft > 0) ? solution[0] : undefined
  const craneActive = adventure && !won && (offer || helpPending || Boolean(hint))
  const offerCrane = useCallback(() => {
    if ((turnRef.current < nextOfferTurn.current && Date.now() < nextOfferAt.current) || craneWasActive.current || !claimEvent('crane')) return
    nextOfferTurn.current = turnRef.current + CRANE_COOLDOWN_MOVES
    nextOfferAt.current = Date.now() + CRANE_COOLDOWN_MS
    setOffer(true)
  }, [claimEvent])
  const dismissCrane = () => { setOffer(false); blockedRef.current = 0 }
  useEffect(() => {
    if (craneActive) { craneWasActive.current = true; setCraneLeaving(false); return }
    if (!craneWasActive.current) return
    craneWasActive.current = false
    setCraneLeaving(true)
    const timer = window.setTimeout(() => { setCraneLeaving(false); releaseEvent('crane') }, 480)
    return () => window.clearTimeout(timer)
  }, [craneActive, releaseEvent])

  const stopSolution = useCallback(() => {
    workerRef.current?.terminate()
    workerRef.current = null
    setPending(false)
    setAutoSolving(false)
    setAutoStep(0)
    setSolution([])
    setAdviceLeft(0)
    setHelpPending(false)
    setMessage('')
  }, [])

  useEffect(() => () => workerRef.current?.terminate(), [])

  const clearAdventure = () => {
    historyRef.current = []
    turnRef.current = 0
    blockedRef.current = 0
    nextOfferTurn.current = 0
    nextOfferAt.current = 0
    setCraneLeaving(false)
    craneWasActive.current = false
    setHelpPending(false)
    visitsRef.current = new Map()
    progressRef.current = { previous: Infinity, stagnant: 0, observedTurn: -1 }
    lightningRef.current = false
    lightningMoveRef.current = null
    helpfulTurnRef.current = -1
    setFinalDismissed(false)
    setShowFinal(false)
    setOffer(false)
    setAmbientGust(false)
    activeEventRef.current = null
    setActiveEvent(null)
    setLightningConsumed(false)
    setMood('calm')
    setDistance(null)
    setEvent(null)
    setClues(new Map())
    setRewind([])
    setRewindCount(0)
    setRewindStep(0)
  }

  const changeMode = (next: 'classic' | 'adventure') => {
    if (next === mode || weatherBusy || draggingId !== null || autoSolving || pending) return
    stopSolution()
    clearAdventure()
    setMode(next)
  }

  const resetGame = () => {
    clearAdventure()
    stopSolution()
    dragStartRef.current = null
    setDraggingId(null)
    setMoveCount(0)
    setPositions(new Map(initialPieces.map(piece => [
      piece.id, calculatePosition(piece.row, piece.col, piece.type),
    ])))
  }

  const requestSolution = (auto: boolean) => {
    if (pending || autoSolving || draggingId !== null || won || weatherBusy) return
    setOffer(false)
    setHelpPending(adventure && !auto)
    setClues(new Map())
    if (auto) {
      setEvent(null); setAdviceLeft(0); historyRef.current = []; lightningRef.current = false; lightningMoveRef.current = null
      setAmbientGust(false); releaseEvent('lightning'); releaseEvent('gust'); releaseEvent('storm')
    }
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
        setHelpPending(false)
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
          setAdviceLeft(auto ? 0 : HELP_LENGTH)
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
      const end = nextSlide(move, autoStep)
      const point = move.path[end]
      const config = initialPieces.find(p => p.id === move.id)!
      setPositions(prev => new Map(prev).set(move.id,
        calculatePosition(point.row, point.col, config.type)))
      // One continuous gesture, including any turns, counts as one move.
      // If Stop interrupts the gesture midway, the partial move still counts.
      if (autoStep === 0) setMoveCount(prev => prev + 1)
      if (end + 1 === move.path.length) {
        setAutoStep(0)
        setSolution(prev => prev.slice(1))
      } else {
        setAutoStep(end + 1)
      }
    }, autoStep === 0 ? 165 : 140)
    return () => window.clearTimeout(timer)
  }, [autoSolving, solution, autoStep])

  // Background analysis is independent of the requested hint, and only uses settled boards.
  useEffect(() => {
    if (!adventure || showIntro || draggingId !== null || weatherBusy || autoSolving) return
    if (won) { setDistance(0); setMood('happy'); setOffer(false); setClues(new Map()); setEvent(null); setAmbientGust(false); releaseEvent('lightning'); releaseEvent('gust'); releaseEvent('storm'); return }
    const board = initialPieces.map(piece => {
      const position = positions.get(piece.id)!
      return { id: piece.id, type: piece.type, row: 1 + (position.top - GRID_OFFSET) / GRID_SIZE,
        col: 1 + (position.left - GRID_OFFSET) / GRID_SIZE }
    })
    const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' })
    let active = true
    worker.onmessage = (reply: MessageEvent<SolverResponse>) => {
      if (!active || dragStartRef.current !== null) return
      worker.terminate()
      if (!('moves' in reply.data) || !reply.data.moves) return
      const route = reply.data.moves
      const count = route.length
      setDistance(count)
      const progress = progressRef.current
      if (progress.observedTurn !== turnRef.current) {
        const first = progress.previous === Infinity
        if (count < progress.previous || helpfulTurnRef.current === turnRef.current) {
          progress.stagnant = 0
          if (!first || helpfulTurnRef.current === turnRef.current) setMood('happy')
        } else {
          progress.stagnant++
          if (progress.stagnant >= STUCK_MOVES) { setMood('worried'); offerCrane() }
          else setMood('calm')
        }
        progress.observedTurn = turnRef.current
      }
      // Establish the latest settled distance even after rewinds or interrupted auto-solve.
      progress.previous = count
      if (activeEventRef.current === 'lightning' && lightningRef.current && route.length) {
        lightningRef.current = false
        const firstMove = route[0]
        lightningMoveRef.current = firstMove
        const p = firstMove.path[0]
        const direction = p.row < firstMove.fromRow ? '↑' : p.row > firstMove.fromRow ? '↓'
          : p.col < firstMove.fromCol ? '←' : '→'
        const marked = new Map<number, string>([[firstMove.id, direction]])
        const nextPiece = route.slice(1, 5).find(move => move.id !== firstMove.id)
        if (nextPiece) marked.set(nextPiece.id, '✧')
        setClues(marked)
      }
    }
    worker.onerror = () => worker.terminate()
    worker.postMessage(board)
    return () => { active = false; worker.terminate() }
  }, [adventure, showIntro, positions, draggingId, weatherBusy, autoSolving, won, offerCrane, releaseEvent])

  // The storm replays the last two completed manual gestures backwards.
  // Every anchor was already visited legally, so no tile can teleport or overlap.
  useEffect(() => {
    if (event === 'wind') {
      const timer = window.setTimeout(() => setEvent('rewind'), 950)
      return () => window.clearTimeout(timer)
    }
    if (event !== 'rewind') return
    const move = rewind[0]
    if (!move) {
      setEvent('afterwind')
      setMood('worried')
      return
    }
    const timer = window.setTimeout(() => {
      const end = nextSlide(move, rewindStep)
      const point = move.path[end]
      const config = initialPieces.find(p => p.id === move.id)!
      setPositions(prev => new Map(prev).set(move.id, calculatePosition(point.row, point.col, config.type)))
      if (end + 1 === move.path.length) { setRewindStep(0); setRewind(prev => prev.slice(1)) }
      else setRewindStep(end + 1)
    }, rewindStep === 0 ? 200 : 180)
    return () => window.clearTimeout(timer)
  }, [event, rewind, rewindStep])

  useEffect(() => {
    if (event === 'afterwind') {
      const timer = window.setTimeout(() => { setEvent(null); releaseEvent('storm') }, 4200)
      return () => window.clearTimeout(timer)
    }
    if (event !== 'lightning') return
    // A clue lasts until a successful gesture, or at most 12 seconds.
    // Even if consumed immediately, finish the local lightning animation.
    const duration = Math.max(0, (lightningConsumed ? 1000 : 12000) - (Date.now() - lightningStartedAt.current))
    const timer = window.setTimeout(() => {
      lightningRef.current = false
      lightningMoveRef.current = null
      setClues(new Map())
      setEvent(null)
      releaseEvent('lightning')
    }, duration)
    return () => window.clearTimeout(timer)
  }, [event, lightningConsumed, releaseEvent])

  // Brief ambient gusts after a quiet interval never change the puzzle.
  useEffect(() => {
    if (!adventure || showIntro || won || pending || autoSolving || activeEvent !== null || (distance ?? 81) <= 30) return
    const timer = window.setTimeout(() => { if (claimEvent('gust')) setAmbientGust(true) }, 26000)
    return () => window.clearTimeout(timer)
  }, [adventure, showIntro, won, pending, autoSolving, activeEvent, distance, claimEvent])
  useEffect(() => {
    if (!ambientGust) return
    const timer = window.setTimeout(() => { setAmbientGust(false); releaseEvent('gust') }, 3500)
    return () => window.clearTimeout(timer)
  }, [ambientGust, releaseEvent])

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
      if (autoSolving || pending || draggingId !== null || weatherBusy || won) return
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
        path: [],
        attempted: false,
      }

      dragMoodRef.current = mood
      setDraggingId(id)
      maxZIndexRef.current += 1
      setZIndices((prev) => {
        const newMap = new Map(prev)
        newMap.set(id, maxZIndexRef.current)
        return newMap
      })
    },
    [positions, autoSolving, pending, draggingId, weatherBusy, won, mood]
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
      if (targetLeft !== drag.startPos.left || targetTop !== drag.startPos.top) drag.attempted = true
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
        drag.path.push({ row: 1 + (next.top - GRID_OFFSET) / GRID_SIZE, col: 1 + (next.left - GRID_OFFSET) / GRID_SIZE })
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
      const drag = dragStartRef.current
      const current = drag.currentPos
      const start = drag.startPos
      if (current.top !== start.top || current.left !== start.left) {
        setMoveCount(prev => prev + 1)
        const nextMove = solution[0]
        const helpfulMove = (candidate?: Move | null) => candidate?.id === draggingId &&
          current.top === GRID_OFFSET + (candidate.row - 1) * GRID_SIZE &&
          current.left === GRID_OFFSET + (candidate.col - 1) * GRID_SIZE
        const followedClue = adventure && (helpfulMove(lightningMoveRef.current) || (adviceLeft > 0 && helpfulMove(nextMove)))
        if (followedClue) { setMood('happy'); progressRef.current.stagnant = 0 }
        if (nextMove?.id === draggingId &&
          current.top === GRID_OFFSET + (nextMove.row - 1) * GRID_SIZE &&
          current.left === GRID_OFFSET + (nextMove.col - 1) * GRID_SIZE) {
          setSolution(prev => prev.slice(1))
          if (adventure) setAdviceLeft(prev => Math.max(0, prev - 1))
        } else {
          setSolution([])
          setAdviceLeft(0)
        }
        if (adventure) {
          setClues(new Map())
          if (activeEventRef.current === 'lightning') setLightningConsumed(true)
          lightningRef.current = false
          lightningMoveRef.current = null
          blockedRef.current = 0
          turnRef.current++
          const turn = turnRef.current
          if (followedClue) helpfulTurnRef.current = turn
          const move: Move = { id: draggingId, fromRow: 1 + (start.top - GRID_OFFSET) / GRID_SIZE,
            fromCol: 1 + (start.left - GRID_OFFSET) / GRID_SIZE,
            row: 1 + (current.top - GRID_OFFSET) / GRID_SIZE, col: 1 + (current.left - GRID_OFFSET) / GRID_SIZE,
            path: drag.path }
          historyRef.current.push(move)
          const board = initialPieces.map(piece => {
            const p = piece.id === draggingId ? current : positions.get(piece.id)!
            return { id: piece.id, type: piece.type, row: 1 + (p.top - GRID_OFFSET) / GRID_SIZE, col: 1 + (p.left - GRID_OFFSET) / GRID_SIZE }
          })
          const key = boardKey(board)
          const repeated = (visitsRef.current.get(key) ?? 0) + 1
          visitsRef.current.set(key, repeated)
          if (repeated >= REPEATED_LAYOUTS && !followedClue) { offerCrane(); setMood('worried') }
          const winning = draggingId === PANDA_ID && move.row === 4 && move.col === 2
          if (!winning && turn % STORM_INTERVAL === 0 && historyRef.current.length >= 2 &&
            progressRef.current.stagnant < 5 && repeated < 2 && (distance ?? 81) > 30 && claimEvent('storm')) {
            setOffer(false)
            setSolution([])
            setAdviceLeft(0)
            const count = stormRewindCount(historyRef.current.length)
            setRewindCount(count)
            setRewind(historyRef.current.splice(-count).reverse().map(reverseMove))
            setRewindStep(0)
            setEvent('wind')
          } else if (!winning && turn % LIGHTNING_INTERVAL === 0 && (distance ?? 81) > 30 && claimEvent('lightning')) {
            lightningStartedAt.current = Date.now()
            setLightningConsumed(false)
            lightningRef.current = true
            setEvent('lightning')
          }
        }
      } else if (adventure && drag.attempted && drag.path.length === 0) {
        blockedRef.current++
        if (blockedRef.current >= BLOCKED_ATTEMPTS) { offerCrane(); setMood('worried') }
      }
    }
    setDraggingId(null)
    dragStartRef.current = null
  }, [draggingId, solution, adventure, positions, distance, offerCrane, adviceLeft, claimEvent])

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
  if (adventure && won && showFinal) return (
    <main className="story-shell finale-shell">
      <header className="story-header">
        <h1>Panda’s Way Home</h1>
        <button className="story-skip" type="button" onClick={() => { setShowFinal(false); setFinalDismissed(true) }}>Back to board</button>
      </header>
      <div className="story-frame finale-frame">
        <img className="story-image visible" src={homeScene} alt="Panda reunites with family at home in the sunshine." />
        <TheatreLayers mode="story" />
      </div>
      <div className="story-caption finale-caption">
        <p>Home at last!</p>
        <button type="button" className="solution-button primary-button" onClick={resetGame} autoFocus>Play again <span aria-hidden="true">↻</span></button>
      </div>
    </main>
  )
  const skyDistance = autoSolving ? solution.length : distance
  const severity = won ? 0 : Math.min(1, Math.max(0, (skyDistance ?? 81) / 81))
  const sky = severity > .68 ? 'cloudy' : severity > .18 ? 'clearing' : 'sunny'
  const skyLabel = weatherBusy ? 'Strong wind' : severity > .68 ? 'Storm clouds' : severity > .18 ? 'Clearing skies' : 'Clear skies'
  const windVisible = adventure && (weatherBusy || ambientGust)
  const eventText = event === 'wind' ? 'A powerful gust! Hold on…' : event === 'rewind' ? 'The wind is pushing ' + rewindCount + ' moves back.' : event === 'afterwind' ? 'The gust has passed. ' + rewindCount + ' moves lost.' : event === 'lightning' && !lightningConsumed ? 'Lightning! Arrow: next move. Star: later.' : ambientGust ? 'Whoosh! A gust of wind!' : ''

  return (
    <>
    <div className={'forest-background' + (adventure ? ' sky-' + sky : '')} aria-hidden="true">
      {adventure && <div className="weather-backdrop" style={{ opacity: Math.pow(Math.max(0, (severity - .18) / .82), .72) }} />}
      <TheatreLayers mode="game" weather={adventure ? severity : undefined}
        gust={adventure && (weatherBusy || ambientGust)} />
    </div>
    <main className="puzzle-page game-reveal" data-adventure-event={adventure ? activeEvent ?? undefined : undefined} data-rewind-count={activeEvent === 'storm' ? rewindCount : undefined}>
      <header className="page-heading">
        <h1>Panda’s <span>Way Home</span></h1>
        <p>Clear the bamboo. Help Panda get home.</p>
        <div className="mode-switch" role="group" aria-label="Game mode">
          <button type="button" aria-pressed={!adventure} onClick={() => changeMode('classic')} disabled={weatherBusy || autoSolving || pending}>Classic</button>
          <button type="button" aria-pressed={adventure} onClick={() => changeMode('adventure')} disabled={weatherBusy || autoSolving || pending}>Adventure</button>
        </div>
      </header>

      <div className="play-layout">
        <div className={`toy${won ? ' is-won' : ''}${event === 'wind' ? ' wind-shake' : ''}${event === 'lightning' ? ' lightning-strike' : ''}`} aria-label="Sliding puzzle board">
          {event === 'lightning' && <div className="board-lightning" aria-hidden="true"><i /><b /></div>}
          {windVisible && <div className={'board-wind' + (weatherBusy ? ' board-wind-strong' : '')} aria-hidden="true">
            <span className="wind-caption">{weatherBusy ? 'A powerful gust!' : 'Whoosh! A gust of wind!'}</span>
            {[0, 1, 2, 3].map(i => <i className={'wind-ribbon wind-ribbon-' + i} key={'r' + i} />)}
            {[0, 1, 2, 3, 4].map(i => <b className={'wind-leaf wind-leaf-' + i} key={'l' + i} />)}
          </div>}
          <div id="game" ref={gameRef} className={draggingId !== null ? 'is-dragging' : autoSolving || event === 'rewind' ? 'is-sliding' : ''}>
            {initialPieces.map((piece) => (
              <Piece
                key={piece.id}
                config={piece}
                position={positions.get(piece.id)!}
                onDragStart={handleDragStart}
                zIndex={zIndices.get(piece.id) || 0}
                highlighted={hint?.id === piece.id}
                clue={adventure ? clues.get(piece.id) : undefined}
                mood={adventure ? (draggingId !== null ? dragMoodRef.current : won ? 'happy' : mood) : 'calm'}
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
              disabled={weatherBusy} aria-label="Restart game">↻ Restart</button>
          </div>

          <div className="solution-actions">
            {adventure && (craneActive || craneLeaving || activeEvent === 'crane') && (
              <div className={'crane-card' + (!craneActive ? ' crane-departure' : ' crane-arrival')}>
                <img src={crane} alt="" draggable={false} />
                <div>
                  <strong>{offer ? 'Need a hand?' : helpPending ? 'Finding a path…' : 'Follow me!'}</strong>
                  {craneActive && <button type="button" className="crane-button" onClick={hint ? stopSolution : () => requestSolution(false)}
                    aria-pressed={Boolean(hint)} disabled={won || pending || autoSolving || weatherBusy}>
                    {hint ? 'Hide help (' + adviceLeft + ')' : 'Show 4 moves'}
                  </button>}
                  {offer && !hint && <button className="crane-dismiss" type="button" onClick={dismissCrane}>Not now</button>}
                </div>
              </div>
            )}
            {!adventure && <button type="button" className="solution-button primary-button"
              onClick={hint ? stopSolution : () => requestSolution(false)}
              aria-pressed={Boolean(hint)}
              disabled={won || pending || autoSolving}>
              {hint ? 'Hide hint' : 'Hint'} <span aria-hidden="true">{hint ? '×' : '→'}</span>
            </button>}
            {pending || autoSolving ? (
              <button type="button" className="solution-button stop-button"
                onClick={stopSolution}>Stop <span aria-hidden="true">■</span></button>
            ) : (
              <button type="button" className="solution-button"
                onClick={() => requestSolution(true)}
                disabled={won || weatherBusy}>
                Auto-solve <span aria-hidden="true">▶</span>
              </button>
            )}
          </div>

          {adventure && won && <button className="solution-button finale-replay" type="button" onClick={() => setShowFinal(true)}>View ending <span aria-hidden="true">▶</span></button>}
          {adventure && eventText && <p className="adventure-event" role="status">{eventText}</p>}
          {adventure && <div className="sky-status" aria-label="Forest weather"><span aria-hidden="true">{weatherBusy ? '〰' : sky === 'sunny' ? '☀' : sky === 'clearing' ? '◑' : '☁'}</span> {skyLabel}</div>}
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
              : <p className="play-instruction">{adventure ? 'Clear the path. Watch the weather!' : 'Drag one block at a time. Need a hand? Try a hint.'}</p>}
          </div>
        </section>
      </div>
    </main>
    </>
  )
}

export default App
