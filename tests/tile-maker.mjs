// A tiny encoder for the same format.
const varint = (n) => { const out = []; while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); } return [...out, n]; };
const num = (f, n) => [...varint(f * 8), ...varint(n)];
const len = (f, bytes) => [...varint(f * 8 + 2), ...varint(bytes.length), ...bytes];
const str = (f, s) => len(f, [...new TextEncoder().encode(s)]);
const zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
export const feature = (id, x, y) => len(2, [...num(1, id), ...len(2, [0, 0, 1, 1]), ...num(3, 1), ...len(4, [9, ...varint(zig(x)), ...varint(zig(y))])]);
export const tileOf = (kind, ...features) => new Uint8Array(len(3, [...str(1, 'poi'), ...features.flat(), ...str(3, 'subclass'), ...str(3, 'name'), ...len(4, str(1, kind)), ...len(4, str(1, 'Café é')), ...num(5, 4096), ...num(15, 2)]));
export const tile = (...features) => tileOf('toilets', ...features);
