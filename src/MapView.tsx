import { useEffect, useRef, useState } from 'react'
import type { ExpressionSpecification } from 'maplibre-gl'
import { AttributionControl, GeolocateControl, Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { mapStyle } from './mapStyle'
import { bounds, distance } from './lib/geo'
import type { Geo, LngLat, Stop, Trail } from './types'

setWorkerUrl(workerUrl)

const DOWNTOWN: LngLat = [-93.7885, 45.0425]
/** The home view on a phone: close in on downtown, where the trails meet. */
const HOME_PHONE = { center: [-93.78875, 45.04186] as LngLat, zoom: 15.2, pitch: 0, bearing: 0 }
const CLEAR = 'rgba(0,0,0,0)'
const INK = '#2b2923'
/** Below this zoom, stops shrink to dots and the trail lines carry the map. */
const FAR_ZOOM = 15.7
/** At or above this zoom, choosing a stop slides the map over without changing its scale. */
const NEAR_ZOOM = 15
/** Taps this close (px) to one of the chosen trail's pins open that pin, and never switch to another trail's line. */
const PIN_GRACE = 30
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface Props {
  trails: Trail[]
  stops: Stop[]
  geo: Geo
  activeTrail: string | null
  activeStop: string | null
  /** The opening card is up: hold the camera high above Minnesota. */
  /** Slowly circle the selected stop (guided tour). */
  editing: boolean
  /** Side-panel layout (desktop) rather than the phone's pull-up sheet. */
  wide: boolean
  /** Pixels at the bottom of the map hidden by the sheet. */
  bottomInset: number
  /** Bumped each time All Trails is pressed, so the home view resets even when already home. */
  homeKey: number
  onMapTap: () => void
  onSelectTrail: (id: string) => void
  onSelectStop: (slug: string) => void
  onLocate: (at: LngLat) => void
  onMoveStop: (slug: string, at: LngLat) => void
}

/** Keep targets clear of the chips on top and, on a phone, the sheet below. */
function paddingFor(wide: boolean, bottomInset: number) {
  return wide ? { top: 100, right: 70, bottom: 70, left: 70 } : { top: 76, right: 34, bottom: bottomInset + 28, left: 34 }
}

export function MapView(props: Props) {
  const intro = false // the opening page is gone; the map starts on the home view
  const { trails, stops, geo, activeTrail, activeStop, editing, wide, bottomInset, homeKey } = props
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markers = useRef(new Map<string, Marker>())
  const handlers = useRef(props)
  handlers.current = props
  const padding = () => paddingFor(handlers.current.wide, handlers.current.bottomInset)
  // The camera move in progress, so a sheet that settles mid-flight can carry it on instead of cutting it short.
  const wasHome = useRef(true)
  const [explored, setExplored] = useState(false)
  const flight = useRef<{ target: object; until: number; curve: number } | null>(null)
  const fly = (target: object, duration: number, curve: number) => {
    flight.current = { target, until: performance.now() + duration, curve }
    mapRef.current?.flyTo({ ...target, padding: padding(), duration, curve, essential: true })
  }
  const [loaded, setLoaded] = useState(false)
  // Pins and trails stay hidden until the opening flight lands.
  const [revealed, setRevealed] = useState(!intro)
  // Zoomed out, the map reads as a transit diagram: bold lines, stops as small dots.
  const [far, setFar] = useState(true)
  const wasIntro = useRef(intro)
  const anims = useRef(new Map<string, number>())

  useEffect(() => {
    const map = new MapLibreMap({
      container: el.current!,
      style: mapStyle,
      center: DOWNTOWN,
      zoom: intro ? 5.2 : 15.2,
      pitch: intro ? 0 : 45,
      bearing: intro ? 0 : -12,
      minZoom: 4,
      maxZoom: 19.5,
      maxPitch: 70,
      attributionControl: false,
    })
    mapRef.current = map
    ;(window as unknown as { __map?: MapLibreMap }).__map = map
    // On a phone the bottom of the map is under the sheet, so controls sit up top.
    const corner = wide ? 'bottom-right' : 'top-right'
    const locate = new GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true })
    locate.on('geolocate', (e) => handlers.current.onLocate([e.coords.longitude, e.coords.latitude]))
    if (wide) map.addControl(new NavigationControl({ visualizePitch: true }), corner)
    map.addControl(locate, corner)
    if (!wide) map.addControl(new NavigationControl({ visualizePitch: true, showZoom: false }), corner)
    map.addControl(new AttributionControl({ compact: true }), wide ? 'bottom-right' : 'top-left')
    map.on('click', (e) => {
      if ((e.originalEvent.target as HTMLElement | null)?.closest?.('.pin-wrap')) return
      // A tap on (or near) a coloured line picks that trail. With a trail already chosen, a
      // ghosted line can still be tapped to switch to it, but not where the tap is on the
      // chosen trail's own line or within a finger's width of one of its pins.
      const r = 12
      const { activeTrail: chosen, stops: all, geo: places } = handlers.current
      const layers = trails.map((t) => `trail-line-${t.id}`).filter((id) => map.getLayer(id))
      const hits = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers })
        .map((f) => f.layer.id.replace('trail-line-', ''))
      // A near miss on one of the chosen trail's pins counts as a tap on the nearest one.
      let nearest: { slug: string; d: number } | null = null
      if (chosen) for (const s of all) {
        const at = s.trail === chosen && places.stops[s.slug]?.lngLat
        if (!at) continue
        const pin = map.project(at)
        const d = Math.hypot(pin.x - e.point.x, pin.y - e.point.y)
        if (d < PIN_GRACE && (!nearest || d < nearest.d)) nearest = { slug: s.slug, d }
      }
      if (nearest) return handlers.current.onSelectStop(nearest.slug)
      const guarded = !!chosen && hits.includes(chosen)
      if (hits[0] && !guarded) handlers.current.onSelectTrail(hits[0])
      else handlers.current.onMapTap()
    })
    const onZoom = () => {
      setFar(map.getZoom() < FAR_ZOOM)
      // Pins stay small while the map is wide and grow to full size as the visitor zooms in.
      const grow = Math.min(1, Math.max(0, (map.getZoom() - 17) / 1.2))
      el.current?.parentElement?.style.setProperty('--pin', (0.72 + 0.28 * grow).toFixed(3))
    }
    map.on('zoom', onZoom)
    // The home view hides the pins until the visitor touches the map.
    const explore = () => setExplored(true)
    for (const type of ['wheel', 'touchstart', 'mousedown', 'dblclick'] as const) map.on(type, explore)
    onZoom()

    map.on('load', () => {
      for (const t of trails) {
        map.addSource(`trail-${t.id}`, {
          type: 'geojson',
          lineMetrics: true, // needed for line-gradient, which is how a trail "draws itself"
          data: {
            type: 'FeatureCollection',
            features: (geo.trails[t.id] ?? []).map((line) => ({
              type: 'Feature' as const,
              properties: {},
              geometry: { type: 'LineString' as const, coordinates: line },
            })),
          },
        })
        // Drawn like lines on a transit map: thick, ink-edged, above the buildings
        // so nothing hides them, with the trail's name running alongside.
        const width = (extra: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 13, 4 + extra, 16, 13 + extra, 19, 38 + extra] as unknown as number
        const hidden: ExpressionSpecification = ['step', ['line-progress'], CLEAR, 0, CLEAR]
        map.addLayer({
          id: `trail-glow-${t.id}`, type: 'line', source: `trail-${t.id}`,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': t.color, 'line-width': width(22), 'line-blur': 16, 'line-opacity': 0 },
        }, 'street-name')
        map.addLayer({
          id: `trail-case-${t.id}`, type: 'line', source: `trail-${t.id}`,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': INK, 'line-width': width(3.5), 'line-gradient': hidden },
        }, 'street-name')
        map.addLayer({
          id: `trail-line-${t.id}`, type: 'line', source: `trail-${t.id}`,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': t.color, 'line-width': width(0), 'line-gradient': hidden },
        }, 'street-name')
      }
      setLoaded(true)
    })

    return () => {
      for (const id of anims.current.values()) cancelAnimationFrame(id)
      markers.current.clear()
      map.remove()
      mapRef.current = null
    }
    // Trails and base geometry are static for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Animate a trail line growing from its start. */
  function draw(trail: Trail, duration: number, delay = 0) {
    const map = mapRef.current
    if (!map) return
    const layer = `trail-line-${trail.id}`
    const paint = (t: number) => {
      for (const [id, color] of [[`trail-case-${trail.id}`, INK], [layer, trail.color]] as const) {
        if (!map.getLayer(id)) continue
        map.setPaintProperty(id, 'line-gradient', t >= 1
          ? ['interpolate', ['linear'], ['line-progress'], 0, color, 1, color]
          : t <= 0.001 ? ['step', ['line-progress'], CLEAR, 0, CLEAR] : ['step', ['line-progress'], color, t, CLEAR])
      }
    }
    cancelAnimationFrame(anims.current.get(layer) ?? 0)
    if (calm() || duration === 0) return void paint(1)
    paint(0)
    const start = performance.now() + delay
    const tick = (now: number) => {
      if (!mapRef.current?.getLayer(layer)) return
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      if (t >= 1) return void paint(1)
      paint(1 - (1 - t) ** 3)
      anims.current.set(layer, requestAnimationFrame(tick))
    }
    anims.current.set(layer, requestAnimationFrame(tick))
  }

  /** Replay the drop-in for a set of pins, staggered. */
  function drop(slugs: string[], step = 55) {
    slugs.forEach((slug, i) => {
      const pin = markers.current.get(slug)?.getElement().firstElementChild as HTMLElement | null
      if (!pin) return
      pin.classList.remove('pin--drop')
      void pin.offsetWidth
      pin.style.animationDelay = `${i * step}ms`
      pin.classList.add('pin--drop')
    })
  }

  // Markers: one numbered pin per stop.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    const color = new Map(trails.map((t) => [t.id, t.color]))
    for (const stop of stops) {
      const at = geo.stops[stop.slug]
      if (!at) continue
      let marker = markers.current.get(stop.slug)
      if (!marker) {
        const wrap = document.createElement('div')
        wrap.className = 'pin-wrap'
        const pin = document.createElement('button')
        pin.type = 'button'
        pin.className = 'pin'
        pin.textContent = String(stop.number)
        pin.style.setProperty('--trail', color.get(stop.trail) ?? '#666')
        pin.setAttribute('aria-label', `${stop.name}, ${stop.trail} trail stop ${stop.number}`)
        pin.title = stop.name
        pin.addEventListener('click', (e) => {
          e.stopPropagation()
          // Tap areas of close pins overlap, so the tap goes to whichever of the chosen
          // trail's pins is actually nearest the finger.
          const box = map.getContainer().getBoundingClientRect()
          const { activeTrail: chosen, stops: all, geo: places } = handlers.current
          let best = stop.slug
          let gap = Infinity
          if (e.clientX || e.clientY) for (const s of all) {
            const where = (!chosen || s.trail === chosen) && places.stops[s.slug]?.lngLat
            if (!where) continue
            const q = map.project(where)
            const d = Math.hypot(q.x - (e.clientX - box.left), q.y - (e.clientY - box.top))
            if (d < gap) { gap = d; best = s.slug }
          }
          handlers.current.onSelectStop(best)
        })
        wrap.append(pin)
        const m = new Marker({ element: wrap, draggable: editing }).setLngLat(at.lngLat).addTo(map)
        m.on('dragend', () => {
          const p = m.getLngLat()
          handlers.current.onMoveStop(stop.slug, [+p.lng.toFixed(6), +p.lat.toFixed(6)])
        })
        markers.current.set(stop.slug, m)
        marker = m
      }
      marker.setLngLat(at.lngLat)
      const wrap = marker.getElement()
      wrap.classList.toggle('pin-wrap--dim', activeTrail !== null && stop.trail !== activeTrail)
      wrap.classList.toggle('pin-wrap--lit', stop.trail === activeTrail)
      wrap.classList.toggle('pin-wrap--active', stop.slug === activeStop)
      wrap.classList.toggle('pin-wrap--approx', editing && at.approx)
    }
  }, [loaded, stops, trails, geo, activeTrail, activeStop, editing])

  // The reveal: every trail draws, pins fall outward from downtown.
  useEffect(() => {
    if (!loaded || !revealed) return
    trails.forEach((t, i) => draw(t, 1600, i * 140))
    const byDistance = stops
      .filter((s) => geo.stops[s.slug])
      .sort((a, b) => distance(DOWNTOWN, geo.stops[a.slug].lngLat) - distance(DOWNTOWN, geo.stops[b.slug].lngLat))
    drop(byDistance.map((s) => s.slug), 22)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, revealed])

  // Choosing a trail: it redraws and glows, its pins drop again, the rest fade back.
  const firstTrailRun = useRef(true)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded) return
    for (const t of trails) {
      const on = activeTrail === t.id
      const fade = activeTrail && !on ? 0.22 : 1
      map.setPaintProperty(`trail-line-${t.id}`, 'line-opacity', fade)
      map.setPaintProperty(`trail-case-${t.id}`, 'line-opacity', fade)
      map.setPaintProperty(`trail-glow-${t.id}`, 'line-opacity', on ? 0.45 : 0)
    }
    if (firstTrailRun.current) {
      firstTrailRun.current = false
      return
    }
    const trail = trails.find((t) => t.id === activeTrail)
    if (trail && revealed && !activeStop) {
      draw(trail, 1300)
      drop(stops.filter((s) => s.trail === trail.id).map((s) => s.slug), 70)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, activeTrail])

  // Replaying the opening: back up into the sky, pins and trails away.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !intro || wasIntro.current) return
    wasIntro.current = true
    setRevealed(false)
    map.stop()
    map.jumpTo({ center: DOWNTOWN, zoom: 5.2, pitch: 0, bearing: 0 })
    for (const t of trails) {
      cancelAnimationFrame(anims.current.get(`trail-line-${t.id}`) ?? 0)
      for (const id of [`trail-line-${t.id}`, `trail-case-${t.id}`]) map.setPaintProperty(id, 'line-gradient', ['step', ['line-progress'], CLEAR, 0, CLEAR])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, intro])

  // Camera follows the selection.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || editing || intro) return
    const opening = wasIntro.current
    wasIntro.current = false
    const still = calm()
    const land = () => setRevealed(true)
    // The home view shows no pins, so a stop reached from it (by search) always comes in close.
    const fromHome = wasHome.current
    wasHome.current = !activeTrail && !activeStop
    setExplored(false)

    const stop = activeStop ? stops.find((s) => s.slug === activeStop) : undefined
    if (stop && geo.stops[stop.slug]) {
      // Come in from the angle the map is already at, so picking a stop reads as
      // a zoom rather than a swing; between neighbouring stops it is a plain glide.
      const at = geo.stops[stop.slug].lngLat
      // Once the visitor is in among the pins the map keeps its size and angle and
      // only slides the chosen stop to the middle; from far out it comes in close.
      const near = !opening && !fromHome && map.getZoom() >= NEAR_ZOOM
      const target = near
        ? { center: at, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), padding: padding() }
        : { center: at, zoom: 17.9, pitch: 62, bearing: opening ? -12 : map.getBearing(), padding: padding() }
      if (still) map.jumpTo(target)
      else if (near) { flight.current = null; map.easeTo({ ...target, duration: 900, essential: true }) }
      else fly(target, opening ? 6000 : 2200, 1.1)
      land()
      return
    }

    const shown = stops.filter((s) => !activeTrail || s.trail === activeTrail)
    const pts = [
      ...shown.map((s) => geo.stops[s.slug]?.lngLat).filter((p): p is LngLat => !!p),
      ...Object.entries(geo.trails).filter(([id]) => !activeTrail || id === activeTrail).flatMap(([, lines]) => lines.flat()),
    ]
    const box = bounds(pts)
    if (!box) return
    // cameraForBounds adds its padding to the map's own, so set the map's padding
    // and ask with none; passing it again would count the sheet twice.
    map.setPadding(padding())
    const cam = map.cameraForBounds(box, { maxZoom: 17.6 })
    if (!cam) return
    const target = !activeTrail && !handlers.current.wide
      ? HOME_PHONE
      : { center: cam.center, zoom: (cam.zoom ?? 15) - 0.25, pitch: activeTrail ? 50 : 0, bearing: activeTrail ? 14 : 0 }
    if (still) {
      map.jumpTo(target)
      land()
    } else if (opening) {
      // The opening shot: fall out of the sky onto downtown.
      fly(target, 6500, 1.6)
      window.setTimeout(land, 4300)
    } else {
      fly(target, 1800, 1.2)
    }
  }, [loaded, activeTrail, activeStop, stops, geo, editing, intro, homeKey])

  useEffect(() => {
    for (const m of markers.current.values()) m.setDraggable(editing)
  }, [editing, loaded])

  // The sheet moved: slide the map's centre of attention to the part still showing.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || intro || wide) return
    const left = (flight.current?.until ?? 0) - performance.now()
    if (flight.current && left > 350) map.flyTo({ ...flight.current.target, padding: padding(), duration: left, curve: flight.current.curve, essential: true })
    else map.easeTo({ padding: padding(), duration: 350 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bottomInset, wide, loaded])

  // MapLibre owns the inner element's class list, so our own classes live on a wrapper.
  // The home view shows only the trail lines: no street names until the visitor starts exploring.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !loaded || !map.getLayer('street-name')) return
    const bare = !activeTrail && !activeStop && !editing && !explored
    map.setLayoutProperty('street-name', 'visibility', bare ? 'none' : 'visible')
    // ...and the lines themselves are bolder there: twice as thick, without the ink edge.
    const w = (k: number) => ['interpolate', ['exponential', 1.6], ['zoom'], 13, 4 * k, 16, 13 * k, 19, 38 * k] as unknown as number
    for (const t of trails) {
      map.setPaintProperty(`trail-line-${t.id}`, 'line-width', w(bare ? 2 : 1))
      // On home the lines are painted by the overlay below (so their colours can multiply
      // where trails overlap); the map's own lines stay, all but invisible, to take taps.
      map.setPaintProperty(`trail-line-${t.id}`, 'line-opacity', bare ? 0.01 : activeTrail && activeTrail !== t.id ? 0.22 : 1)
      map.setLayoutProperty(`trail-case-${t.id}`, 'visibility', bare ? 'none' : 'visible')
    }
  }, [loaded, activeTrail, activeStop, editing, explored, trails])

  // The home view's trail lines, drawn over the map so overlapping colours multiply like inks.
  const inkRef = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const map = mapRef.current
    const svg = inkRef.current
    if (!map || !svg || !loaded) return
    const paint = () => {
      const z = map.getZoom()
      const stops = [[13, 8], [16, 26], [19, 76]]
      const i = z < 16 ? 0 : 1
      const [z0, w0] = stops[i], [z1, w1] = stops[i + 1]
      const k = Math.min(1, Math.max(0, (1.6 ** (z - z0) - 1) / (1.6 ** (z1 - z0) - 1)))
      const width = w0 + (w1 - w0) * k
      // Screen positions of every trail's lines.
      const drawn: Record<string, { x: number; y: number }[][]> = {}
      for (const [id, lines] of Object.entries(geo.trails)) {
        drawn[id] = lines.map((line) => line.map((at) => { const q = map.project(at as [number, number]); return { x: q.x, y: q.y } }))
      }
      const gap = (q: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
        const dx = b.x - a.x, dy = b.y - a.y
        const t = Math.min(1, Math.max(0, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
        return Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy)
      }
      // Does this line end run into another trail? Then its round end is drawn back a little,
      // so several ends meeting at one corner overlap in pairs instead of piling up into black.
      const meets = (id: string, q: { x: number; y: number }) => Object.entries(drawn).some(([other, lines]) =>
        other !== id && lines.some((line) => line.some((a, n) => n > 0 && gap(q, line[n - 1], a) < width * 0.75)))
      const eased = (id: string, line: { x: number; y: number }[]) => {
        const out = line.map((q) => ({ ...q }))
        const pull = (end: number, next: number) => {
          if (out.length < 2 || !meets(id, line[end])) return
          const dx = line[next].x - line[end].x, dy = line[next].y - line[end].y
          const len = Math.hypot(dx, dy)
          const back = Math.min(width * 0.32, len * 0.4)
          if (len > 0) { out[end].x += (dx / len) * back; out[end].y += (dy / len) * back }
        }
        pull(0, 1)
        pull(line.length - 1, line.length - 2)
        return out
      }
      svg.querySelectorAll('path').forEach((path) => {
        const id = path.dataset.trail ?? ''
        path.setAttribute('stroke-width', width.toFixed(1))
        path.setAttribute('d', (drawn[id] ?? []).map((line) => eased(id, line).map((q, n) =>
          `${n ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('')).join(''))
      })
    }
    paint()
    map.on('move', paint)
    map.on('resize', paint)
    return () => { map.off('move', paint); map.off('resize', paint) }
  }, [loaded, geo])

  return (
    <div className={`map ${revealed ? '' : 'map--veiled'} ${far && !editing ? 'map--far' : ''} ${!activeTrail && !activeStop && !editing && !explored ? 'map--home' : ''}`}>
      <div ref={el} className="map__canvas" aria-label="Map of the Spirit of Community Trail" />
      <svg ref={inkRef} className="map__ink" aria-hidden="true">
        {trails.map((t) => (
          <path key={t.id} data-trail={t.id} stroke={t.color} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </div>
  )
}
