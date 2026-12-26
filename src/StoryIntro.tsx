import { useEffect, useState } from 'react'
import sceneOne from './assets/panda-scene1.webp'
import sceneTwo from './assets/panda-scene2.webp'

const scenes = [
  { image: sceneOne, alt: 'A little panda with a backpack eats bamboo on a sunny hill.',
    caption: 'One day, a little panda climbed high into the hills for a bamboo snack.', duration: 3000 },
  { image: sceneTwo, alt: 'Fallen bamboo stalks block the panda’s narrow trail home.',
    caption: 'A gust of wind knocked bamboo across the path. Can you help the panda get home?', duration: 3500 },
]

export default function StoryIntro({ onFinish }: { onFinish: () => void }) {
  const [scene, setScene] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [loaded, setLoaded] = useState<boolean[]>([false, false])

  useEffect(() => {
    const duration = leaving ? 250 : scenes[scene].duration + (loaded[scene] ? 0 : 1500)
    const timer = window.setTimeout(() => {
      if (leaving) onFinish()
      else if (scene + 1 < scenes.length) setScene(scene + 1)
      else setLeaving(true)
    }, duration)
    return () => window.clearTimeout(timer)
  }, [scene, leaving, loaded, onFinish])

  return (
    <main className={`story-shell${leaving ? ' story-leaving' : ''}`}>
      <header className="story-header">
        <h1>Panda’s Way Home</h1>
        <button className="story-skip" type="button" onClick={() => setLeaving(true)}
          disabled={leaving} autoFocus>Skip <span aria-hidden="true">→</span></button>
      </header>
      <div className="story-frame">
        {scenes.map((item, index) => (
          <img key={item.image} src={item.image} alt={index === scene ? item.alt : ''}
            aria-hidden={index !== scene} className={`story-image${index === scene ? ' visible' : ''}`}
            onLoad={() => setLoaded(previous => previous.map((ready, i) => ready || i === index))}
            draggable={false} />
        ))}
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
