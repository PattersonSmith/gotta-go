// Reads places straight out of the map's vector tiles (OpenFreeMap). Fast, and covers a wide area.
// Only what we need from the format: named point features in the "poi" layer.
const MAP = 'https://tiles.openfreemap.org/planet';
const Z = 14; // the zoom level that carries every place

function* fields(buf, start = 0, end = buf.length) {
  let at = start;
  const varint = () => {
    let value = 0, scale = 1, byte;
    do { byte = buf[at++]; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
    return value;
  };
  while (at < end) {
    const head = varint();
    const wire = head & 7;
    if (wire === 0) yield [head >>> 3, varint()];
    else if (wire === 2) { const size = varint(); at += size; yield [head >>> 3, [at - size, at]]; }
    else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else throw new Error('Unreadable map tile');
  }
}
function numbers(buf, [start, end]) {
  const out = [];
  let value = 0, scale = 1;
  for (let i = start; i < end; i++) {
    value += (buf[i] & 127) * scale;
    if (buf[i] & 128) scale *= 128;
    else { out.push(value); value = 0; scale = 1; }
  }
  return out;
}
const unzigzag = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** [{ id, lat, lon, properties }] for the poi layer of one tile. */
export function decodeTile(buf, x, y) {
  const text = new TextDecoder();
  const read = ([a, b]) => text.decode(buf.subarray(a, b));
  const out = [];
  for (const [field, span] of fields(buf)) {
    if (field !== 3) continue;
    let name = '', extent = 4096;
    const features = [], keys = [], values = [];
    for (const [f, v] of fields(buf, ...span)) {
      if (f === 1) name = read(v);
      else if (f === 2) features.push(v);
      else if (f === 3) keys.push(read(v));
      else if (f === 4) values.push(v);
      else if (f === 5) extent = v;
    }
    if (name !== 'poi') continue;
    const strings = values.map((v) => { for (const [f, s] of fields(buf, ...v)) if (f === 1) return read(s); return undefined; });
    for (const span2 of features) {
      let id = 0, type = 0, tags = [], shape = [];
      for (const [f, v] of fields(buf, ...span2)) {
        if (f === 1) id = v;
        else if (f === 2) tags = numbers(buf, v);
        else if (f === 3) type = v;
        else if (f === 4) shape = numbers(buf, v);
      }
      if (type !== 1 || shape.length < 3) continue;
      const px = unzigzag(shape[1]) / extent, py = unzigzag(shape[2]) / extent;
      if (px < 0 || px >= 1 || py < 0 || py >= 1) continue; // belongs to the neighbouring tile
      const properties = {};
      for (let i = 0; i < tags.length; i += 2) if (strings[tags[i + 1]] !== undefined) properties[keys[tags[i]]] = strings[tags[i + 1]];
      const n = Math.PI * (1 - (2 * (y + py)) / 2 ** Z);
      out.push({ id, lon: ((x + px) / 2 ** Z) * 360 - 180, lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, properties });
    }
  }
  return out;
}

export function tileAt({ lat, lon }) {
  const r = (lat * Math.PI) / 180;
  return [Math.floor(((lon + 180) / 360) * 2 ** Z), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** Z)];
}

/** Places on the map around `pos`. `enough(list)` decides whether to look further out (about 2, 4, then 7 km). */
export async function fetchTilePlaces(pos, enough, fetcher) {
  const signal = AbortSignal.timeout(12000);
  const get = async (url) => {
    const res = await fetcher(url, { signal });
    if (!res.ok) throw new Error(`Map returned ${res.status}`);
    return res;
  };
  const template = (await (await get(MAP)).json()).tiles[0];
  const [cx, cy] = tileAt(pos);
  const size = 2 ** Z;
  let found = [];
  let inner = -1;
  for (const reach of [1, 2, 4]) {
    const jobs = [];
    for (let dx = -reach; dx <= reach; dx++)
      for (let dy = -reach; dy <= reach; dy++) {
        const y = cy + dy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= inner || y < 0 || y >= size) continue;
        const x = (cx + dx + size) % size;
        jobs.push(get(template.replace('{z}', Z).replace('{x}', x).replace('{y}', y))
          .then((res) => res.arrayBuffer()).then((b) => decodeTile(new Uint8Array(b), x, y)));
      }
    const done = await Promise.allSettled(jobs);
    const good = done.filter((d) => d.status === 'fulfilled');
    if (!good.length) { if (found.length) break; throw done[0].reason; }
    found = found.concat(...good.map((d) => d.value));
    inner = reach;
    if (enough(found)) break;
  }
  return found;
}
