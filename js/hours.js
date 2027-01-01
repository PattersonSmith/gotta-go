// Reads the common forms of OpenStreetMap opening_hours. Anything else is
// unknown (null): a wrong "open" sends someone in a hurry to a locked door.
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su)';
const TIME = '\\d{1,2}:\\d{2}';
const SPAN = `${TIME}\\s*-\\s*${TIME}`;
const RULE = new RegExp(
  `^(?:(${DAY}(?:\\s*-\\s*${DAY})?(?:\\s*,\\s*${DAY}(?:\\s*-\\s*${DAY})?)*)\\s*:?\\s*)?` +
    `(${SPAN}(?:\\s*,\\s*${SPAN})*|off|closed|24/7)$`,
);

function parseDays(text) {
  if (!text) return new Set([0, 1, 2, 3, 4, 5, 6]);
  const days = new Set();
  for (const part of text.split(',')) {
    const [from, to = from] = part.split('-').map((d) => DAYS.indexOf(d.trim()));
    for (let d = from; ; d = (d + 1) % 7) {
      days.add(d);
      if (d === to) break;
    }
  }
  return days;
}

function parseSpans(text) {
  if (text === 'off' || text === 'closed') return [];
  if (text === '24/7') return [[0, 1440]];
  return text.split(',').map((span) => {
    const [a, b] = span.split('-').map((t) => {
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    });
    return [a, b <= a ? b + 1440 : b];
  });
}

/** true, false, or null when the hours are missing or not understood. */
export function isOpen(spec, now) {
  if (!spec) return null;
  const week = Array.from({ length: 7 }, () => []);
  for (const raw of spec.split(';')) {
    const text = raw.trim();
    if (!text || /^(PH|SH)\b/.test(text)) continue; // we don't know local holidays
    const match = RULE.exec(text);
    if (!match) return null;
    const spans = parseSpans(match[2]);
    for (const d of parseDays(match[1])) week[d] = spans;
  }
  const day = now.getDay();
  const minute = now.getHours() * 60 + now.getMinutes();
  const within = (spans, t) => spans.some(([a, b]) => t >= a && t < b);
  return within(week[day], minute) || within(week[(day + 6) % 7], minute + 1440);
}
