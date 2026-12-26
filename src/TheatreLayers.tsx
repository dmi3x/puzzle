import bamboo from './assets/bamboo-foreground.webp'
import clouds from './assets/storm-clouds.webp'

interface TheatreLayersProps {
  mode: 'story' | 'game'
  storm?: boolean
  weather?: number
  gust?: boolean
}

// Independent flat scenery pieces, like a paper theatre: foreground
// branches, midground drifting leaves and storm clouds. No pointer input.
export default function TheatreLayers({ mode, storm = false, weather, gust = false }: TheatreLayersProps) {
  const windy = storm || gust
  const count = windy ? 9 : 4
  return (
    <div className={`theatre-layers theatre-${mode}${windy ? ' theatre-storm' : ''}`} aria-hidden="true">
      {storm && mode === 'story' && (
        <>
          <img className="storm-cloud storm-cloud-far" src={clouds} alt="" draggable={false} />
          <img className="storm-cloud storm-cloud-near" src={clouds} alt="" draggable={false} />
          <div className="lightning-glow" />
          <div className="rain-layer">
            {Array.from({ length: 28 }, (_, index) => (
              <span className={`rain-drop${index % 3 === 0 ? ' rain-near' : ''}`} key={index}
                style={{
                  left: `${(index * 37 + 3) % 100}%`,
                  top: `${(index * 23 + 5) % 100}%`,
                  animationDelay: `-${(index % 9) * .11}s`,
                  animationDuration: `${.55 + (index % 5) * .12}s`,
                }} />
            ))}
          </div>
        </>
      )}
      {mode === 'game' && weather !== undefined && (
        <>
          <div className="weather-cloud-field" style={{ opacity: Math.max(0, Math.min(1, (weather - .18) / .82)) }}>
            <img className="storm-cloud storm-cloud-far" src={clouds} alt="" draggable={false} />
            <img className="storm-cloud storm-cloud-near" src={clouds} alt="" draggable={false} />
          </div>
          <div className="rain-layer weather-rain" style={{ opacity: Math.max(0, (weather - .52) / .48) }}>
            {Array.from({ length: 28 }, (_, index) => (
              <span className={`rain-drop${index % 3 === 0 ? ' rain-near' : ''}`} key={index}
                style={{ left: `${(index * 37 + 3) % 100}%`, top: `${(index * 23 + 5) % 100}%`,
                  animationDelay: `-${(index % 9) * .11}s`, animationDuration: `${.9 + (index % 5) * .14}s` }} />
            ))}
          </div>
        </>
      )}
      <div className="theatre-branch theatre-branch-left"><img src={bamboo} alt="" draggable={false} /></div>
      <div className="theatre-branch theatre-branch-right"><img src={bamboo} alt="" draggable={false} /></div>
      <div className="leaf-layer">
        {Array.from({ length: count }, (_, index) => (
          <span className={`theatre-leaf${index % 2 !== 0 ? ' leaf-gold' : ''}`} key={index}
            style={{
              left: mode === 'game'
                ? `${index % 2 === 0 ? 4 + index * 2 : 93 - index * 2}%`
                : `${(index * 23 + 11) % 100}%`,
              top: `${(index * 17 + 10) % 75}%`,
              animationDelay: `-${index * (windy ? .38 : 2.1)}s`,
              animationDuration: `${windy ? 1.65 + index % 4 * .42 : 9 + index * 2.5}s`,
              width: `${10 + index % 4 * 3}px`,
            }} />
        ))}
      </div>
    </div>
  )
}
