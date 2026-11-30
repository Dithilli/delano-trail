import type { StyleSpecification } from 'maplibre-gl'
import streets from './data/streets.json'

// Our own street-name labels: a point every 18 m along each named street, drawn
// as text lying on the road. The basemap's along-the-line labels (road-label
// below) thin out to almost nothing when zoomed in close, which is exactly when
// someone on foot wants them, so these are the only street names on the map,
// abbreviated and bold so they read at a glance.
const SHORT: Record<string, string> = {
  Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Drive: 'Dr', Road: 'Rd', Lane: 'Ln', Court: 'Ct', Circle: 'Cir',
  Trail: 'Trl', Highway: 'Hwy', Saint: 'St', County: 'Co',
}
const COMPASS: Record<string, string> = {
  North: 'N', South: 'S', East: 'E', West: 'W', Northeast: 'NE', Northwest: 'NW', Southeast: 'SE', Southwest: 'SW',
}

/** "Bridge Avenue West" -> "Bridge Ave W", the way a street sign has it. */
export function shortStreet(name: string): string {
  const words = name.split(' ')
  return words
    .map((w, i) => (words.length > 2 && (i === 0 || i === words.length - 1) && COMPASS[w]) || (words.length > 1 && SHORT[w]) || w)
    .join(' ')
}

const streetLabels = {
  type: 'FeatureCollection' as const,
  features: (streets.points as number[][]).map(([lng, lat, rotation, name]) => ({
    type: 'Feature' as const,
    properties: { name: shortStreet(streets.names[name]), rotation },
    geometry: { type: 'Point' as const, coordinates: [lng, lat] },
  })),
}

// A paper-and-ink basemap in the spirit of the printed trail map: cream ground,
// ink-outlined streets, quiet labels, so the coloured trails are the only colour.
const PAPER = '#f4f0e1'
const INK = '#3b382f'
const INK_SOFT = '#8d8774'
const STREET = '#fdfbf3'

const width = (z14: number, z18: number) =>
  ['interpolate', ['exponential', 1.6], ['zoom'], 12, z14 * 0.35, 14, z14, 18, z18] as unknown as number

const roadWidth = [
  'match', ['get', 'class'],
  ['motorway', 'trunk', 'primary'], 1.6,
  ['secondary', 'tertiary'], 1.25,
  ['minor'], 1,
  ['service', 'track'], 0.5,
  0.4,
]

export const mapStyle: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    streets: { type: 'geojson', data: streetLabels },
  },
  layers: [
    { id: 'paper', type: 'background', paint: { 'background-color': PAPER } },
    {
      id: 'green', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood']]],
      paint: { 'fill-color': '#e7e8cd', 'fill-opacity': 0.7 },
    },
    {
      id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park',
      paint: { 'fill-color': '#dfe5c2', 'fill-opacity': 0.8 },
    },
    {
      id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
      paint: { 'fill-color': '#cfdfdc', 'fill-outline-color': INK_SOFT },
    },
    {
      id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway',
      paint: { 'line-color': '#b9cfcc', 'line-width': width(1.5, 6) },
    },
    {
      id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-color': '#ebe5cf', 'fill-outline-color': INK_SOFT, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, 1] },
    },
    {
      // Buildings stand up once the camera tilts, like a paper model of downtown.
      id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 15,
      paint: {
        'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, '#f2ecd8', 12, '#e2d7b8'],
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.6, ['coalesce', ['get', 'render_height'], 5]],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.92,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    {
      id: 'path', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 14,
      filter: ['==', ['get', 'class'], 'path'],
      paint: { 'line-color': INK_SOFT, 'line-width': 1, 'line-dasharray': [2, 2] },
    },
    {
      id: 'road-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['in', ['get', 'class'], ['literal', ['path', 'rail', 'transit', 'ferry']]]]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': INK,
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['*', 1.2, roadWidth], 14, ['*', 5, roadWidth], 18, ['*', 26, roadWidth]] as unknown as number,
      },
    },
    {
      id: 'road', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['in', ['get', 'class'], ['literal', ['path', 'rail', 'transit', 'ferry']]]]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': STREET,
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, ['*', 0.5, roadWidth], 14, ['*', 3.4, roadWidth], 18, ['*', 23, roadWidth]] as unknown as number,
      },
    },
    {
      id: 'rail', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation',
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': INK, 'line-width': width(1.2, 3) },
    },
    {
      id: 'rail-ties', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 13,
      filter: ['==', ['get', 'class'], 'rail'],
      paint: { 'line-color': INK, 'line-width': width(5, 12), 'line-dasharray': [0.15, 1.2] },
    },
    {
      id: 'street-name', type: 'symbol', source: 'streets', minzoom: 13,
      layout: {
        visibility: 'none',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10.5, 15.5, 13, 17, 15, 19, 18],
        'text-letter-spacing': 0.04,
        'text-rotate': ['get', 'rotation'],
        'text-rotation-alignment': 'map',
        'text-pitch-alignment': 'map',
        // Labels along one street are 18 m apart; this gap decides how many of
        // them survive at each zoom.
        'text-padding': ['interpolate', ['linear'], ['zoom'], 13, 30, 15.5, 16, 19, 10],
      },
      paint: { 'text-color': '#211f1a', 'text-halo-color': STREET, 'text-halo-width': 2 },
    },
    {
      id: 'water-label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'waterway', minzoom: 13,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Italic'],
        'text-size': 13,
        'text-letter-spacing': 0.12,
      },
      paint: { 'text-color': '#5f8580', 'text-halo-color': PAPER, 'text-halo-width': 1.4 },
    },
    {
      id: 'place-label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', maxzoom: 13.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 14,
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.14,
      },
      paint: { 'text-color': INK, 'text-halo-color': PAPER, 'text-halo-width': 1.6 },
    },
  ],
}
