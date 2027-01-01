// Everything that touches MapLibre. The app keeps working as a list if the map can't start.
const LIGHT = { ground: '#fff1f2', road: '#ffffff', edge: '#f7d9de', water: '#b5dfe6', park: '#cfe8d3', building: '#fbe3e6', text: '#4b6e71', halo: '#fff7f8' };
const DARK = { ground: '#0a2f33', road: '#1d5158', edge: '#082529', water: '#061f26', park: '#0f4038', building: '#0e383d', text: '#a9c6c6', halo: '#0a2f33' };
const FONT = ['Noto Sans Regular'];

function buildStyle(c, geojson) {
  const source = geojson ? { type: 'geojson', data: geojson } : { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };
  const layer = (id, type, sourceLayer, filter, paint, extra = {}) => ({
    id, type, source: 'base', paint, ...extra,
    // The sample neighborhood keeps its layer name in a property instead.
    ...(geojson
      ? { filter: ['all', ['==', ['get', 'layer'], sourceLayer], ...(filter ? [filter] : [])] }
      : { 'source-layer': sourceLayer, ...(filter ? { filter } : {}) }),
  });
  const cls = (...v) => ['match', ['get', 'class'], v, true, false];
  const big = cls('motorway', 'trunk', 'primary', 'secondary');
  const small = cls('tertiary', 'minor', 'service');
  const path = cls('path', 'pedestrian', 'track');
  const width = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], 12, a, 18, b];
  const round = { layout: { 'line-cap': 'round', 'line-join': 'round' } };
  const text = { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 };
  const name = ['coalesce', ['get', 'name:latin'], ['get', 'name']];
  return {
    version: 8,
    ...(geojson ? {} : { glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf' }),
    sources: { base: source },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      layer('green', 'fill', 'landcover', cls('grass', 'wood'), { 'fill-color': c.park }),
      layer('park', 'fill', 'park', null, { 'fill-color': c.park }),
      layer('water', 'fill', 'water', null, { 'fill-color': c.water }),
      layer('building', 'fill', 'building', null, { 'fill-color': c.building }, { minzoom: 14 }),
      layer('path', 'line', 'transportation', path, { 'line-color': c.edge, 'line-width': width(0.5, 4), 'line-dasharray': [2, 1.5] }, { minzoom: 14 }),
      layer('small-edge', 'line', 'transportation', small, { 'line-color': c.edge, 'line-width': width(1, 17) }, round),
      layer('big-edge', 'line', 'transportation', big, { 'line-color': c.edge, 'line-width': width(3, 29) }, round),
      layer('small', 'line', 'transportation', small, { 'line-color': c.road, 'line-width': width(0.5, 14) }, round),
      layer('big', 'line', 'transportation', big, { 'line-color': c.road, 'line-width': width(2, 25) }, round),
      ...(geojson ? [] : [
        layer('road-name', 'symbol', 'transportation_name', null, text, { minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': FONT, 'text-size': 13 } }),
        layer('place', 'symbol', 'place', cls('city', 'town', 'village', 'suburb', 'neighbourhood'), text, { maxzoom: 15, layout: { 'text-field': name, 'text-font': FONT, 'text-size': 15 } }),
      ]),
    ],
  };
}

const SHARED = { department_store: 'mall', wholesale: 'supermarket', doityourself: 'tool', theatre: 'cinema', rest_area: 'other', services: 'fuel',
  convenience: 'supermarket', bakery: 'cafe', ice_cream: 'fast_food', nightclub: 'bar', food_court: 'restaurant', marketplace: 'mall',
  hardware: 'tool', garden_centre: 'mall', townhall: 'museum', courthouse: 'museum', community_centre: 'museum', arts_centre: 'cinema',
  college: 'library', university: 'library', sports_centre: 'other', stadium: 'other', bowling_alley: 'other', bus_station: 'other', station: 'other',
  motel: 'hotel', camp_site: 'other', zoo: 'cinema', aquarium: 'cinema', theme_park: 'cinema' };

export const icon = (id) => {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#i-${SHARED[id] ?? id}`);
  svg.append(use);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
};

export function createMap(pos, { geojson, onPick, tint = () => ({}) }) {
  const lib = window.maplibregl;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const wide = matchMedia('(min-width: 760px)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const style = () => {
    const night = (document.documentElement.dataset.theme ?? (dark.matches ? 'dark' : 'light')) === 'dark';
    return buildStyle({ ...(night ? DARK : LIGHT), ...tint(night) }, geojson);
  };
  const map = new lib.Map({
    container: 'map', style: style(), center: [pos.lon, pos.lat], zoom: 15, maxZoom: 19,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, fadeDuration: 0,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new lib.AttributionControl({
    compact: true,
    customAttribution: geojson ? 'Sample neighborhood' : undefined, // the live map supplies its own credits
  }), 'top-right');
  dark.addEventListener('change', () => map.setStyle(style()));

  const peekHeight = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--peek'));
  const padding = () => {
    if (wide.matches) return { left: 480, right: 64, top: 80, bottom: 64 };
    const peek = peekHeight();
    const free = innerHeight - peek; // small phones leave little map above the sheet
    return { left: 56, right: 72, top: Math.min(110, free * 0.4), bottom: peek + Math.min(40, free * 0.15) };
  };
  const center = () => {
    return wide.matches ? { left: 416, right: 0, top: 0, bottom: 0 } : { left: 0, right: 0, top: 0, bottom: peekHeight() };
  };
  const duration = calm ? 0 : 700;

  const meEl = document.createElement('div');
  meEl.className = 'me';
  const me = new lib.Marker({ element: meEl }).setLngLat([pos.lon, pos.lat]).addTo(map);
  map.jumpTo({ padding: center() });

  const pins = new Map();
  return {
    /** The location under a point on the screen. */
    under: (x, y) => { const { lng, lat } = map.unproject([x, y]); return { lat, lon: lng }; },
    restyle: () => map.setStyle(style()),
    /** Zoomed out, for picking somewhere further away. */
    wide: (p) => map.easeTo({ center: [p.lon, p.lat], zoom: 10, padding: center(), duration }),
    move: (p) => me.setLngLat([p.lon, p.lat]),
    recenter: (p) => map.easeTo({ center: [p.lon, p.lat], zoom: 16, padding: center(), duration }),
    /** Bring you and the given places into view. */
    frame(p, places) {
      const b = new lib.LngLatBounds([p.lon, p.lat], [p.lon, p.lat]);
      for (const q of places) b.extend([q.lon, q.lat]);
      map.setPadding({ left: 0, right: 0, top: 0, bottom: 0 });
      map.fitBounds(b, { padding: padding(), maxZoom: 17, duration });
    },
    /** Show these places; pins no longer listed shrink away and come back if relisted. */
    show(places, chosenId) {
      const keep = new Set(places.map((p) => p.id));
      for (const [id, el] of pins) el.classList.toggle('off', !keep.has(id));
      places.forEach((p, i) => {
        let el = pins.get(p.id);
        if (!el) {
          el = document.createElement('div');
          el.classList.add('pin', p.kind);
          const body = document.createElement('span');
          body.style.setProperty('--d', `${Math.min(i * 45, 900)}ms`);
          body.append(icon(p.type));
          el.append(body);
          el.addEventListener('click', (e) => { e.stopPropagation(); onPick(p.id); });
          new lib.Marker({ element: el, anchor: p.kind === 'public' ? 'bottom' : 'center' }).setLngLat([p.lon, p.lat]).addTo(map);
          el.setAttribute('aria-label', p.name);
          pins.set(p.id, el);
        }
        el.classList.toggle('favorite', Boolean(p.favorite));
        el.classList.toggle('closed', p.open === false);
        el.classList.toggle('chosen', p.id === chosenId);
      });
    },
  };
}
