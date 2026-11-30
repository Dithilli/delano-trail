import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Lightbox, type Photo } from './Lightbox'
import { sized } from './lib/image'
import type { Route } from './lib/route'
import { excerpt, plain } from './lib/text'
import type { Block, Stop, Trail } from './types'

type Go = (r: Route) => void

const SITE = 'https://www.delanomnhistory.org'
const trailVar = (t: Trail) => ({ '--trail': t.color }) as CSSProperties

/** Fade each `.reveal` element up as it scrolls into view. */
function useReveal(key: string) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const items = root.current?.querySelectorAll('.reveal')
    if (!items?.length) return
    if (!('IntersectionObserver' in window)) {
      items.forEach((n) => n.classList.add('is-in'))
      return
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-in')
          io.unobserve(e.target)
        }
      }),
      { rootMargin: '0px 0px -6% 0px' },
    )
    items.forEach((n) => io.observe(n))
    return () => io.disconnect()
  }, [key])
  return root
}

/** The trails in the order their colour tabs appear in the home artwork, top to bottom. */
const HOME_CIRCLES = ['green', 'red', 'blue', 'lime', 'orange', 'purple', 'yellow']

export function HomePanel({ trails, go }: { trails: Trail[]; go: Go }) {
  return (
    <div className="view home">
      <header className="masthead">
        <h1>
          <img className="banner" src="./delano-trail-home.png" width={1188} height={912}
            alt="Explore Delano. Over 70 bronze plaques bring history to life. Choose a trail: Green, Red, Blue, Lime Green, Orange, Purple, Yellow." />
        </h1>
        {/* The seven colour tabs down the right edge of the artwork each open their trail. */}
        {HOME_CIRCLES.map((id, i) => {
          const t = trails.find((x) => x.id === id)
          return t && (
            <button key={id} className="home-dot" style={{ top: `${((149 + i * 105.4 - 52.7) / 912) * 100}%` }}
              onClick={() => go({ view: 'trail', trail: t.id })} aria-label={t.name} title={t.name} />
          )
        })}
      </header>

      <section className="how">
        <h2 className="section-title">How the trail works</h2>
        <p>
          The trail features 50+ historic sites, along with sites recognizing the nonprofit organizations that
          contribute to the community. At each location, look for a bronze commemorative plaque and QR code.
        </p>
        <p className="callout">
          Seven color-coded trails break the route into bite-sized walks. Pick a color and explore one part of town at
          a time, joining wherever you are.
        </p>
        <p>
          This guide also brings every plaque together in one place, so you can browse all the stops and their history
          before your walk, along the way or from home.
        </p>
      </section>

      <img className="medallion" src="./delano-150-medallion.png" width={560} height={560} loading="lazy"
        alt="Delano 150 · Delano Franklin Township Area Historical Society" />

      <p className="lede">
        Delano’s story is one of <strong>creativity, resilience and community investment.</strong>{' '}
        <span>
          Follow the bronze plaques through downtown and Central Park to discover the people and places behind it.
        </span>
      </p>

      <footer className="credits">
        Stories, photographs and research by the Spirit of Community Trail Committee of the{' '}
        <a href={`${SITE}/adventure-starts`} target="_blank" rel="noreferrer">
          Delano Franklin Township Area Historical Society
        </a>
        , in honor of Delano’s 150th anniversary.
      </footer>
    </div>
  )
}

export function TrailPanel({
  trail,
  stops,
  go,
  completed,
  nextTrail,
}: {
  trail: Trail
  stops: Stop[]
  go: Go
  /** The visitor has just finished this trail's guided tour. */
  completed?: boolean
  nextTrail?: Trail
}) {
  return (
    <div className="view trail" style={trailVar(trail)}>
      <header className={`trail-head${trail.id === 'yellow' ? ' trail-head--ink' : ''}`}>
        <button className="trail-head__back" onClick={() => go({ view: 'home' })}>
          <svg viewBox="0 0 22 18" width="22" height="18" aria-hidden="true"><path d="M9 2 L2 9 L9 16 M2 9 H20" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          All trails
        </button>
        <h1>{trail.name}</h1>
        <p>{trail.area} · {stops.length} stops</p>
      </header>
      {completed && (
        <div className="complete">
          <strong>{trail.name} complete!</strong>
          <span>You visited all {stops.length} plaques.</span>
          {nextTrail && (
            <button onClick={() => go({ view: 'trail', trail: nextTrail.id })} style={trailVar(nextTrail)}>
              Next: {nextTrail.name} →
            </button>
          )}
        </div>
      )}
      <ol className="stop-list">
        {stops.map((s, i) => (
          <li key={s.slug} style={{ '--n': i } as CSSProperties}>
            <button className="stop-row" onClick={() => go({ view: 'stop', slug: s.slug })}>
              <span className="num">{s.number}</span>
              <span className="stop-row__text">
                <strong>{s.name}</strong>
                <span>{[s.address, s.subtitle].filter(Boolean).join(' · ') || (s.nonprofit ? 'Community nonprofit' : '')}</span>
              </span>
              {s.hero && <img src={sized(s.hero, 100)} alt="" loading="lazy" />}
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** A short text block straight after a photo is its caption on the original site. */
function captionFor(body: Block[], i: number): string | undefined {
  const next = body[i + 1]
  if (next?.type !== 'text') return undefined
  const text = plain(next.html)
  return text.length > 0 && text.length < 280 ? text : undefined
}

/** Let a title break after a slash, which is punctuation, but never inside a word. */
const breakable = (text: string) => text.replace(/\//g, '/\u200b')

// Short display names for the player. The plaque heading keeps the full title.
const audioNames: Record<string, string> = {
  dcdc: 'DCDC',
  dftahs: 'Historical Society',
  'delano-united-way': 'United Way',
  'leiters-livery-and-auto': 'Leiter Livery',
  'brick-block-on-bridge': 'Brick Block',
  'east-brick-block-on-bridge': 'East Brick Block',
  'west-brick-block-on-bridge': 'West Brick Block',
  'hollywood-in-delano-and-local-talent': 'Local Hollywood',
  'state-bank-of-delano-bldg': 'State Bank',
  bwgc: 'Garden Club',
  dcc: 'Chamber',
  'delano-granite-works': 'Granite Works',
  dudtf: 'Diversity Task Force',
  '1st-national-bank': 'First National',
  'gp-schaffer-building': 'Schaffer Building',
  'floods-bridge': 'Wagon Bridge',
  'ziebarth-lebovsky': 'Ziebarth/Lebovsky',
  'delano-boy-scouts-troop-273': 'Troop 273',
  'delano-loretto-girl-scouts': 'Girl Scouts',
  dacac: 'Arts Council',
  'original-commercial-district': 'Commercial District',
  'great-northern-hotel': 'Great Northern',
  ioof: 'Odd Fellows',
  'delano-american-legion': 'American Legion',
  'delano-municipal-utilities': 'Municipal Utilities',
  'hildebrandt-bldg': 'Hildebrandt Bldg.',
  'plotniks-blacksmith': 'Plotnik’s Shop',
  'rieder-homestead': 'Rieder Barn',
  'general-federated-womens-club-delano': 'Women’s Club',
  'delano-american-legion-war-memorials': 'Legion Memorial',
  'light-the-night': 'Light the Night',
  'delano-municipal-baseball-park': 'Baseball Park',
  snowstormers: 'Snowstormers',
  'delano-sportsmans-club': 'Sportsman’s Club',
  'lsi-big-rock-park': 'Big Rock Park',
}

function AudioDial({
  name,
  playing,
  progress,
  speed = 1,
  onToggle,
  onBack,
  onSpeed,
  onResetSpeed,
  onForward,
  onEndNarrative,
}: {
  /** The story this plays. */
  name: string
  playing: boolean
  /** 0..1 through a recording. */
  progress: number
  speed?: number
  onToggle: () => void
  /** Step back a little in the story; absent when there is nothing to go back in. */
  onBack?: () => void
  onSpeed: (rate: number) => void
  onResetSpeed?: () => void
  onEndNarrative?: () => void
  onForward: () => void
}) {
  const speedPicker = useRef<HTMLDialogElement>(null)
  const [selectedSpeed, setSelectedSpeed] = useState(speed)
  const label = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const el = label.current
    if (!el) return
    const fit = () => {
      el.style.fontSize = ''
      if (el.clientWidth && el.scrollWidth > el.clientWidth) {
        const size = parseFloat(getComputedStyle(el).fontSize)
        el.style.fontSize = `${Math.floor(size * el.clientWidth / el.scrollWidth)}px`
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el.parentElement!)
    document.fonts.addEventListener('loadingdone', fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [name])
  const chevrons = (d: string) => (
    <svg viewBox="0 0 22 20" width="22" height="20" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
  )
  return (
    <div className="player-column">
      <div className="dial">
        <div className="dial__buttons">
          <button className="dial__step" onClick={onBack} disabled={!onBack} aria-label="Go back 5 seconds" title="Go back 5 seconds">{chevrons('M10 2 L3 10 L10 18 M19 2 L12 10 L19 18')}</button>
          <button className="tour__play dial__play" onClick={onToggle} aria-label={playing ? 'Pause the story' : 'Play the story'}>
            {playing ? <span className="pause" aria-hidden="true" /> : <span className="play" aria-hidden="true" />}
          </button>
          <button className="dial__step" onClick={onForward} aria-label="Go forward 10 seconds" title="Go forward 10 seconds">{chevrons('M3 2 L10 10 L3 18 M12 2 L19 10 L12 18')}</button>
        </div>
        <div className="dial__bar" role="progressbar" aria-label="Story progress" aria-valuenow={Math.round(progress * 100)}>
          <i className="dial__progress" style={{ transform: `scaleX(${progress})` }} />
        </div>
        <p className="dial__status">{playing ? 'Now playing' : 'Listen'}</p>
        <p ref={label} className="dial__name">{name}</p>
      </div>
      <button className="narrative-action" aria-haspopup="dialog" onClick={() => {
        setSelectedSpeed(speed)
        speedPicker.current?.showModal()
      }}>
        <span aria-hidden="true">⏩︎</span> Faster narrative
      </button>
      <dialog className="speed-picker" ref={speedPicker} aria-label="Narration speed">
        <form method="dialog" onSubmit={() => onSpeed(selectedSpeed)}>
          <div className="speed-picker__head">
            <label htmlFor="narration-speed">Narration speed</label>
            <output htmlFor="narration-speed">{selectedSpeed.toFixed(1)}×</output>
          </div>
          <input id="narration-speed" type="range" min="0.5" max="2.5" step="0.1" value={selectedSpeed}
            aria-valuetext={`${selectedSpeed} times normal speed`}
            onChange={(event) => setSelectedSpeed(event.currentTarget.valueAsNumber)} />
          <div className="speed-picker__limits" aria-hidden="true"><span>0.5×</span><span>2.5×</span></div>
          <button className="speed-picker__reset" type="button" onClick={() => {
            setSelectedSpeed(1)
            onResetSpeed?.()
            speedPicker.current?.close()
          }}>Reset to normal (1×)</button>
          <div className="speed-picker__actions">
            <button type="button" onClick={() => speedPicker.current?.close()}>Cancel</button>
            <button type="submit">Apply speed</button>
          </div>
        </form>
      </dialog>
      <button className="narrative-action" onClick={onEndNarrative} disabled={!onEndNarrative}><span aria-hidden="true">×</span> End narrative</button>
    </div>
  )
}

function NarrativeHeading({ stop, trail, count, onTrail }: {
  stop: Stop
  trail: Trail
  count: number
  onTrail?: () => void
}) {
  return (
    <header className="tour__details">
      <p className="tour__label">Guided tour ·<span>{onTrail ? <button onClick={onTrail}>{trail.name}</button> : trail.name}</span></p>
      <p className="badge">
        <span className="num">{stop.number}</span>
        Stop {stop.number} of {count}
        {stop.nonprofit && <span className="tag">Nonprofit</span>}
      </p>
      <h1>{breakable(stop.title)}</h1>
      {(stop.address || stop.subtitle) && <p className="facts">{[stop.address, stop.subtitle].filter(Boolean).join(' · ')}</p>}
    </header>
  )
}

export function StopPanel({
  stop,
  trail,
  siblings,
  body,
  go,
  onTour,
}: {
  stop: Stop
  trail: Trail
  siblings: Stop[]
  /** Start this stop's story, at the faster speed if asked. */
  onTour: (speed?: number, startAt?: number) => void
  /** undefined while the trail's stories are loading, null if they failed to load. */
  body: Block[] | null | undefined
  go: Go
}) {
  const root = useReveal(`${stop.slug}:${body ? 'ready' : 'waiting'}`)
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => setOpen(null), [stop.slug])

  const blocks = body ?? []
  const photos = useMemo<Photo[]>(() => {
    const fromBody = blocks.flatMap((b, i) => (b.type === 'image' ? [{ src: b.src, alt: b.alt, caption: captionFor(blocks, i) }] : []))
    return fromBody.length || !stop.hero ? fromBody : [{ src: stop.hero }]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop, body])
  const heroIndex = blocks.findIndex((b) => b.type === 'image')
  const i = siblings.findIndex((s) => s.slug === stop.slug)
  const prev = siblings[i - 1]
  const next = siblings[i + 1]
  let photoN = -1

  return (
    <article className="view stop" style={trailVar(trail)} ref={root}>
      <div className="tour__head">
        <AudioDial
          name={audioNames[stop.slug] ?? stop.name}
          playing={false}
          progress={0}
          onToggle={() => onTour()}
          onForward={() => onTour(1, 10)}
          onSpeed={(rate) => onTour(rate)}
        />
        <NarrativeHeading stop={stop} trail={trail} count={siblings.length} onTrail={() => go({ view: 'trail', trail: trail.id })} />
      </div>
      {stop.hero && (
        <button className="hero" onClick={() => setOpen(0)} aria-label="View photograph">
          <img key={stop.hero} src={sized(stop.hero, 1000)} alt="" />
          {stop.photos > 1 && <span className="hero__count">{stop.photos} photos</span>}
        </button>
      )}

      <div className="stop-body">
        {!body && (
          <>
            <div className="prose"><p>{stop.summary}</p></div>
            {body === undefined ? (
              <div className="loading" role="status">Loading the full story…</div>
            ) : (
              <p className="loading loading--failed">
                The rest of this story couldn’t be loaded. Check your signal, or{' '}
                <a href={stop.sourceUrl} target="_blank" rel="noreferrer">read it on the Historical Society’s site</a>.
              </p>
            )}
          </>
        )}
        {blocks.map((b, n) => {
          if (b.type === 'image') {
            const mine = ++photoN
            if (n === heroIndex) return null // already shown as the hero
            return (
              <figure key={n} className="photo reveal">
                <button onClick={() => setOpen(mine)} aria-label="Enlarge photograph">
                  <img src={sized(b.src, 750)} alt={b.alt ?? ''} loading="lazy" width={b.w} height={b.h} />
                </button>
              </figure>
            )
          }
          if (b.type === 'text') {
            const isCaption = n > 0 && blocks[n - 1].type === 'image' && captionFor(blocks, n - 1) !== undefined
            return <div key={n} className={`prose reveal ${isCaption ? 'prose--caption' : ''}`} dangerouslySetInnerHTML={{ __html: b.html }} />
          }
          if (b.type === 'link') {
            return (
              <a key={n} className="more reveal" href={b.href} target="_blank" rel="noreferrer">
                {b.label} →
              </a>
            )
          }
          return (
            <div key={n} className="video reveal">
              <iframe src={b.src} title="Video" allowFullScreen loading="lazy" />
            </div>
          )
        })}
      </div>

      <nav className="pager">
        {prev ? (
          <button onClick={() => go({ view: 'stop', slug: prev.slug })}>
            <span>← Stop {prev.number}</span>
            <strong>{prev.name}</strong>
          </button>
        ) : <span />}
        {next ? (
          <button className="pager__next" onClick={() => go({ view: 'stop', slug: next.slug })}>
            <span>Stop {next.number} →</span>
            <strong>{next.name}</strong>
          </button>
        ) : <span />}
      </nav>
      <p className="source">
        From the Historical Society’s page for this plaque:{' '}
        <a href={stop.sourceUrl} target="_blank" rel="noreferrer">view the original</a>
      </p>

      {/* Portalled: the sheet is CSS-transformed, which would trap a fixed-position child inside it. */}
      {open !== null && createPortal(<Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />, document.body)}
    </article>
  )
}

export const TOUR_SECONDS = 16
/** How long each photograph holds during a story. */
const SLIDE_SECONDS = 3

/** Stops with a recording at public/narration/<slug>.mp3; the rest use the timed tour. */
const NARRATED_STOPS = new Set([
  'city-hall',
  'dcdc',
  'dftahs',
  'delano-united-way',
  'delano-schools',
  'funeral-services',
  'fire-department',
  'leiters-livery-and-auto',
  'sesquicentennial',
  'village-hall',
])

/** A stop's story being played: one plaque at a time; the visitor moves on when ready. */
export function TourCard({
  stop,
  trail,
  stops,
  body,
  playing,
  startSpeed = 1,
  startAt = 0,
  onPlaying,
  onDone,
  onRead,
}: {
  stop: Stop
  trail: Trail
  /** Every stop on this trail, in order. */
  stops: Stop[]
  /** The stop's story, once loaded: its photographs become the slide show. */
  body?: Block[] | null
  playing: boolean
  /** Begin at the faster speed. */
  startSpeed?: number
  startAt?: number
  onPlaying: (p: boolean) => void
  /** The story has finished: playback stops here and waits for the visitor. */
  onDone: () => void
  onRead: () => void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [progress, setProgress] = useState(0)
  const [failed, setFailed] = useState(false)
  const narrated = NARRATED_STOPS.has(stop.slug) && !failed
  const [finished, setFinished] = useState(false)
  const [speed, setSpeed] = useState(startSpeed)
  const elapsed = useRef(startAt)
  const initialSeek = useRef(startAt)
  const endNarrative = (completed: boolean) => {
    initialSeek.current = 0
    elapsed.current = 0
    if (audio.current) {
      audio.current.pause()
      audio.current.currentTime = 0
    }
    setSpeed(1)
    setFinished(completed)
    setProgress(0)
    onDone()
  }
  const seek = (seconds: number) => {
    const player = audio.current
    const duration = narrated ? player?.duration : TOUR_SECONDS
    if (!duration || !Number.isFinite(duration)) return
    const current = narrated && player ? player.currentTime : elapsed.current
    const next = Math.max(0, Math.min(duration, current + seconds))
    if (next === duration) return endNarrative(true)
    if (player) player.currentTime = next
    elapsed.current = next
    setProgress(next / duration)
  }
  const tick = useEffectEvent((seconds: number) => {
    elapsed.current += seconds
    if (elapsed.current >= TOUR_SECONDS) endNarrative(true)
    else setProgress(elapsed.current / TOUR_SECONDS)
  })
  useEffect(() => {
    if (narrated || !playing) return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      tick((now - last) / 1000 * speed)
      last = now
    }, 100)
    return () => window.clearInterval(timer)
  }, [narrated, playing, speed])

  // While the story plays, its photographs take turns.
  const slides = useMemo(() => {
    const fromStory = (body ?? []).flatMap((b) => (b.type === 'image' ? [b.src] : []))
    return fromStory.length ? fromStory : stop.hero ? [stop.hero] : []
  }, [body, stop.hero])
  const [slide, setSlide] = useState({ now: 0, before: -1 })
  useEffect(() => {
    if (!playing || slides.length < 2) return
    const timer = window.setInterval(() => setSlide((s) => ({ now: (s.now + 1) % slides.length, before: s.now })), SLIDE_SECONDS * 1000)
    return () => window.clearInterval(timer)
  }, [playing, slides.length])
  const shown = slide.now < slides.length ? slide.now : 0
  /** The viewer turns to another photograph by hand; allowed at any time. */
  const turn = (d: 1 | -1) => setSlide({ now: (shown + d + slides.length) % slides.length, before: shown })
  // Fetch the next photograph ahead of its turn, so the fade has something to fade to.
  useEffect(() => {
    const next = slides[(shown + 1) % slides.length]
    if (next && slides.length > 1) new Image().src = sized(next, 1000)
  }, [slides, shown])
  useEffect(() => {
    setProgress(0)
    setFailed(false)
  }, [stop.slug])
  useEffect(() => {
    const player = audio.current
    if (!player || !narrated) return
    let active = true
    if (playing) {
      player.play().catch(() => { if (active) onPlaying(false) })
    } else {
      player.pause()
    }
    return () => { active = false; player.pause() }
  }, [playing, narrated, onPlaying, stop.slug])
  useEffect(() => {
    const player = audio.current
    if (!player) return
    // Set both: starting playback resets the rate to the default.
    player.defaultPlaybackRate = speed
    player.playbackRate = speed
  }, [speed, narrated])

  return (
    <article className="view tour" style={trailVar(trail)}>
      {narrated && <audio key={stop.slug} ref={audio} src={`./narration/${stop.slug}.mp3`} onEnded={() => endNarrative(true)}
        onLoadedMetadata={({ currentTarget }) => {
          if (initialSeek.current) currentTarget.currentTime = Math.min(initialSeek.current, currentTarget.duration)
          initialSeek.current = 0
        }}
        onError={() => setFailed(true)}
        onTimeUpdate={(event) => {
          const player = event.currentTarget
          if (player.duration > 0) setProgress(player.currentTime / player.duration)
        }} />}
      <div className="tour__head">
        <AudioDial
          name={audioNames[stop.slug] ?? stop.name}
          playing={playing}
          progress={progress}
          speed={speed}
          onResetSpeed={() => setSpeed(1)}
          onEndNarrative={() => endNarrative(false)}
          onToggle={() => {
            // Stopping a story also puts it back to the usual speed.
            if (playing) setSpeed(1)
            onPlaying(!playing)
          }}
          onBack={() => seek(-5)}
          onForward={() => seek(10)}
          onSpeed={(rate) => {
            setSpeed(rate)
            if (!playing) onPlaying(true)
          }}
        />
        <NarrativeHeading stop={stop} trail={trail} count={stops.length} />
      </div>
      {slides.length > 0 && (
        <div className={playing ? 'tour__photo' : 'tour__photo tour__photo--browse'}>
          {slide.before >= 0 && slide.before < slides.length && <img key={`was-${slide.before}`} src={sized(slides[slide.before], 1000)} alt="" />}
          <img key={shown} className="tour__slide" src={sized(slides[shown], 1000)} alt="" />
          {slides.length > 1 && (
            <>
              <button className="tour__nav tour__nav--prev" onClick={() => turn(-1)} aria-label="Previous photograph">‹</button>
              <button className="tour__nav tour__nav--next" onClick={() => turn(1)} aria-label="Next photograph">›</button>
              <span className="hero__count">{shown + 1} / {slides.length}</span>
            </>
          )}
        </div>
      )}
      {finished && !playing && slides.length > 1 && (
        <p className="tour__more">The story has finished. Use the arrows to see all {slides.length} photographs.</p>
      )}
      <p className="tour__summary">{excerpt(stop.summary, 420)}</p>
      <button className="tour__read" onClick={onRead}>Read the full story →</button>
    </article>
  )
}
