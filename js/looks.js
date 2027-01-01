// Members' looks: colors, mascot, arrow and confetti. The first of each is the free one.
const KEY = 'gotta-go:look';
const THEMES = {
  Classic: null,
  Pool: { pink: '#a9dcf5', tile: '#c9eafa', hot: '#ff7a59', teal: '#12305e', butter: '#ffd966', ground: ['#eef8fd', '#0c2140'], sheet: ['#fff', '#132c52'], line: ['#d6ecf7', '#25457a'], hero: ['#12305e', '#1f4684'], public: ['#12305e', '#3d7fd1'], soft: ['#4d658c', '#a9bfe0'], map: [{ ground: '#eef8fd', edge: '#cfe6f2', building: '#dceff8' }, { ground: '#0c2140', edge: '#081830', building: '#122a4e', road: '#25457a', halo: '#0c2140' }] },
  Grape: { pink: '#d9c4f7', tile: '#e6d8fb', hot: '#f0569b', teal: '#3a1c66', butter: '#ffd45e', ground: ['#f8f3fe', '#22103f'], sheet: ['#fff', '#2d1752'], line: ['#e9ddf9', '#4a2d7a'], hero: ['#3a1c66', '#532c8c'], public: ['#3a1c66', '#8f5fd6'], soft: ['#6d5a8c', '#c3b0e3'], map: [{ ground: '#f8f3fe', edge: '#e4d6f6', building: '#eee4fa' }, { ground: '#22103f', edge: '#180a2e', building: '#2b1650', road: '#4a2d7a', halo: '#22103f' }] },
  Sunset: { pink: '#ffc09a', tile: '#ffd3b6', hot: '#e8436e', teal: '#5b1533', butter: '#ffe07a', ground: ['#fff5ee', '#38091d'], sheet: ['#fff', '#4a1029'], line: ['#fadfce', '#74284a'], hero: ['#5b1533', '#7d2149'], public: ['#5b1533', '#cf4d7c'], soft: ['#85566a', '#e2b0c2'], map: [{ ground: '#fff5ee', edge: '#f8d9c5', building: '#fde6d8' }, { ground: '#38091d', edge: '#290615', building: '#430d25', road: '#74284a', halo: '#38091d' }] },
  Mint: { pink: '#b4ecd4', tile: '#cdf4e3', hot: '#ff6f91', teal: '#0d4a3a', butter: '#ffe066', ground: ['#effbf6', '#08332a'], sheet: ['#fff', '#0d4035'], line: ['#d3f0e4', '#1c5d4e'], hero: ['#0d4a3a', '#176655'], public: ['#0d4a3a', '#2f9f83'], soft: ['#4a7768', '#a5d0c2'], map: [{ ground: '#effbf6', edge: '#cfeadd', building: '#dcf3e9' }, { ground: '#08332a', edge: '#052620', building: '#0c3b31', road: '#1c5d4e', halo: '#08332a' }] },
};
const MASCOTS = { Roll: '#mascot', Duck: '#mascot-duck', Plunger: '#mascot-plunger' };
const ARROWS = {
  Classic: 'M100 18 166 168q3 10-7 7l-59-27-59 27q-10 3-7-7z',
  Rocket: 'M100 12C132 44 140 84 136 126l24 30-6 24-32-16H78l-32 16-6-24 24-30C60 84 68 44 100 12z',
  Block: 'M100 16 172 96h-38v84H66V96H28z',
};
const CONFETTI = { Paper: 'paper', Hearts: 'hearts', Stars: 'stars', Bubbles: 'bubbles' };

export const CHOICES = { theme: Object.keys(THEMES), mascot: Object.keys(MASCOTS), arrow: Object.keys(ARROWS), confetti: Object.keys(CONFETTI) };
export const swatch = (name) => (THEMES[name] ? [THEMES[name].pink, THEMES[name].teal, THEMES[name].hot] : ['#ffc2cf', '#0c4044', '#ff6f91']);

export function createLooks(storage, allowed) {
  let picked = {};
  try { picked = JSON.parse(storage.getItem(KEY)) ?? {}; } catch { /* nothing saved */ }
  const get = (kind) => (allowed() && CHOICES[kind].includes(picked[kind]) ? picked[kind] : CHOICES[kind][0]);
  return {
    get,
    set(kind, name) {
      picked = { ...picked, [kind]: name };
      try { storage.setItem(KEY, JSON.stringify(picked)); } catch { /* lasts until the app closes */ }
      this.apply();
    },
    mascot: () => MASCOTS[get('mascot')],
    confetti: () => CONFETTI[get('confetti')],
    map: (dark) => THEMES[get('theme')]?.map[dark ? 1 : 0] ?? {},
    /** Put the chosen look on the page. */
    apply() {
      const theme = THEMES[get('theme')];
      const root = document.documentElement.style;
      for (const name of Object.keys(THEMES.Pool)) {
        if (name === 'map') continue;
        const v = theme?.[name];
        if (!v) root.removeProperty(`--${name}`);
        else root.setProperty(`--${name}`, Array.isArray(v) ? `light-dark(${v[0]}, ${v[1]})` : v);
      }
      for (const use of document.querySelectorAll('.mascot use')) use.setAttribute('href', this.mascot());
      document.querySelector('#arrow path').setAttribute('d', ARROWS[get('arrow')]);
    },
  };
}
