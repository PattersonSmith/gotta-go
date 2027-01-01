import { bearing, compassWord, distance, formatDistance, turn } from './geo.js';
import { confetti } from './confetti.js';

const $ = (id) => document.getElementById(id);
const isApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent);

/** The full-screen "follow the arrow" view. */
export function createGuide({ imperial, demo, onClose, onNext, confettiStyle }) {
  const dialog = $('guide');
  let target = null;
  let pos = null;
  let heading = null;
  let compass = false; // once a real compass reports, GPS direction is ignored
  let angle = 0;
  let shown = 0;
  let speed = 0;
  let allowed = false; // the phone let us read its compass
  let farthest = 0;
  let lock = null;

  function onOrientation(e) {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) h = e.webkitCompassHeading;
    else if ((e.absolute || e.type === 'deviceorientationabsolute') && typeof e.alpha === 'number') h = 360 - e.alpha;
    if (h === null) return;
    compass = true;
    heading = (h + (screen.orientation?.angle ?? 0)) % 360;
    draw();
  }

  const needsTap = () => typeof window.DeviceOrientationEvent?.requestPermission === 'function' && !compass;

  async function startCompass() {
    try {
      // iPhones only show this prompt straight after a tap.
      if (typeof window.DeviceOrientationEvent?.requestPermission === 'function' &&
          (await window.DeviceOrientationEvent.requestPermission()) !== 'granted') return;
    } catch { return; }
    if (!target) return;
    allowed = true;
    addEventListener('deviceorientationabsolute', onOrientation);
    addEventListener('deviceorientation', onOrientation);
  }

  async function keepAwake() {
    if (!target || lock || document.visibilityState !== 'visible') return;
    try {
      const held = await navigator.wakeLock?.request('screen');
      if (!held) return;
      if (!target) return held.release();
      lock = held;
      held.addEventListener('release', () => { lock = null; });
    } catch { /* the screen may dim, nothing else changes */ }
  }
  document.addEventListener('visibilitychange', keepAwake);

  // The arrow swings to its angle like a compass needle, however often readings arrive.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0;
  let frame = 0;
  function swing(now) {
    if (!target) return;
    const dt = Math.min((now - last) / 1000, 0.03);
    last = now;
    if (calm.matches) shown = angle;
    else {
      speed += ((angle - shown) * 90 - speed * 12) * dt;
      shown += speed * dt;
    }
    $('arrow').style.transform = `rotate(${shown.toFixed(2)}deg)`;
    frame = requestAnimationFrame(swing);
  }

  function draw() {
    if (!target || !pos) return;
    const meters = distance(pos, target);
    const to = bearing(pos, target);
    if (meters <= Math.max(15, Math.min(pos.accuracy ?? 0, 30))) return arrive();

    farthest = Math.max(farthest, meters);
    angle += turn(angle, to - (heading ?? 0));
    $('guide-distance').textContent = formatDistance(meters, imperial);
    $('trail').style.setProperty('--p', (1 - meters / farthest).toFixed(3));

    let hint;
    if (heading === null) hint = `Head ${compassWord(to)}. ${needsTap() && !allowed && !demo ? 'Tap the arrow to turn on the compass.' : 'The arrow is right when you face north.'}`;
    else {
      const off = turn(heading, to);
      hint = Math.abs(off) < 25 ? 'Straight ahead' : Math.abs(off) > 140 ? 'Turn around' : off > 0 ? 'Turn right' : 'Turn left';
    }
    if ($('guide-hint').textContent !== hint) $('guide-hint').textContent = hint;
  }

  function release() {
    target = null;
    demo?.stop();
    removeEventListener('deviceorientationabsolute', onOrientation);
    removeEventListener('deviceorientation', onOrientation);
    lock?.release();
  }

  function arrive() {
    const place = target;
    release();
    $('guiding').hidden = true;
    $('arrived').hidden = false;
    $('arrived-text').textContent = `${place.name} should be right here.${place.terms ? ` ${place.terms}.` : ''}`;
    showMine('arrived-mine', place);
    $('done').focus();
    navigator.vibrate?.([60, 60, 120]);
    confetti($('confetti'), confettiStyle());
  }

  function showMine(id, place) {
    $(id).textContent = place.myNote ? `Your note: ${place.myNote}` : place.tip || '';
    $(id).hidden = !(place.myNote || place.tip);
  }

  const link = (text, href) => {
    const a = document.createElement('a');
    Object.assign(a, { textContent: text, href, target: '_blank', rel: 'noopener' });
    return a;
  };

  $('dial').addEventListener('click', () => { if (target && !demo && needsTap()) startCompass().then(draw); });
  $('guide-next').addEventListener('click', () => onNext(target));
  $('guide-close').addEventListener('click', () => dialog.close());
  $('done').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { release(); onClose(); });

  return {
    /** iPhones need a tap to allow the compass, so ask now if results aren't in yet. */
    prepare() { window.DeviceOrientationEvent?.requestPermission?.().catch(() => {}); },
    start(place, from, { emergency = false, hasNext = false } = {}) {
      demo?.stop();
      dialog.classList.toggle('urgent', emergency);
      $('guide-next').hidden = !hasNext;
      showMine('guide-mine', place);
      target = place;
      pos = from;
      heading = null;
      compass = false;
      farthest = 0;
      $('guiding').hidden = false;
      $('arrived').hidden = true;
      $('guide-name').textContent = place.name;
      $('guide-note').textContent = place.terms ?? 'Straight-line direction';
      const at = `${place.lat},${place.lon}`;
      if (demo) {
        const p = document.createElement('p');
        p.textContent = 'Sample walk. With real location, Apple and Google Maps buttons appear here.';
        $('maps').replaceChildren(p);
      } else {
        $('maps').replaceChildren(
          ...(isApple ? [link('Apple Maps', `https://maps.apple.com/?daddr=${at}&dirflg=w`)] : []),
          link('Google Maps', `https://www.google.com/maps/dir/?api=1&destination=${at}&travelmode=walking`));
      }
      const running = dialog.open;
      if (!running) dialog.showModal();
      if (demo) demo.walk(place, (h) => { heading = h; }, bearing(from, place));
      else { startCompass(); keepAwake(); }
      draw();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(swing);
    },
    move(p) {
      pos = p;
      if (!compass && !demo && typeof p.heading === 'number' && !Number.isNaN(p.heading) && p.speed > 0.7) heading = p.heading;
      draw();
    },
    get active() { return dialog.open; },
  };
}
