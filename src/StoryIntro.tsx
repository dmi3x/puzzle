import { useEffect, useState } from 'react'
import sceneOne from './assets/panda-scene1.webp'
import sceneStorm from './assets/panda-storm.webp'
import sceneThree from './assets/panda-scene2.webp'
import TheatreLayers from './TheatreLayers'

const scenes = [
  { image: sceneOne, alt: 'A little panda enjoys bamboo on a sunny hill.',
    caption: 'Panda climbed the hill for bamboo.', duration: 2800 },
  { image: sceneStorm, alt: 'Thunderclouds, lightning and wind sweep across the hillside.',
    caption: 'Then a fierce storm swept in!', duration: 3200 },
  { image: sceneThree, alt: 'Fallen bamboo stalks block the panda’s narrow trail home.',
    caption: 'The path home is blocked. Help Panda!', duration: 3200 },
]

export default function StoryIntro({ onFinish }: { onFinish: () => void }) {
  const [scene, setScene] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [loaded, setLoaded] = useState<boolean[]>(() => scenes.map(() => false))
  const activeLoaded = loaded[scene]

  useEffect(() => {
    const duration = leaving ? 250 : scenes[scene].duration + (activeLoaded ? 0 : 1500)
    const timer = window.setTimeout(() => {
      if (leaving) onFinish()
      else if (scene + 1 < scenes.length) setScene(scene + 1)
      else setLeaving(true)
    }, duration)
    return () => window.clearTimeout(timer)
  }, [scene, leaving, activeLoaded, onFinish])

  return (
    <main className={`story-shell${leaving ? ' story-leaving' : ''}`}>
      <header className="story-header">
        <h1>Panda’s Way Home</h1>
        <button className="story-skip" type="button" onClick={() => setLeaving(true)}
          disabled={leaving} autoFocus>Start <span aria-hidden="true">→</span></button>
      </header>
      <div className="story-frame" data-scene={scene + 1}>
        {scenes.map((item, index) => (
          <img key={item.image} src={item.image} alt={index === scene ? item.alt : ''}
            aria-hidden={index !== scene} className={`story-image${index === scene ? ' visible' : ''}`}
            onLoad={() => setLoaded(previous => previous.map((ready, i) => ready || i === index))}
            draggable={false} />
        ))}
        <TheatreLayers mode="story" storm={scene === 1} />
      </div>
      <div className="story-caption" aria-live="polite">
        <p key={scene}>{scenes[scene].caption}</p>
        <div className="story-progress" aria-hidden="true">
          {scenes.map((_, i) => <span key={i} className={i <= scene ? 'done' : ''} />)}
        </div>
      </div>
    </main>
  )
}
