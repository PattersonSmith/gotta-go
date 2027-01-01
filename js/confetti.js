const COLORS = ['#ffffff', '#ff6f91', '#ffd45e', '#0c4044', '#8fd3d0'];

const SHAPES = {
  paper: (c, s) => c.fillRect(-s / 2, -s / 2, s, s),
  bubbles(c, s) { c.beginPath(); c.arc(0, 0, s * 0.7, 0, 7); c.globalAlpha = 0.75; c.fill(); },
  hearts(c, s) { c.beginPath(); c.moveTo(0, s * 0.8); c.bezierCurveTo(-s * 1.5, -s * 0.3, -s * 0.5, -s * 1.1, 0, -s * 0.35); c.bezierCurveTo(s * 0.5, -s * 1.1, s * 1.5, -s * 0.3, 0, s * 0.8); c.fill(); },
  stars(c, s) { c.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? s * 0.42 : s; c.lineTo(r * Math.sin(i * Math.PI / 5), -r * Math.cos(i * Math.PI / 5)); } c.fill(); },
};

/** One burst of confetti and squares of toilet paper. */
export function confetti(canvas, style = 'paper') {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const scale = Math.min(devicePixelRatio || 1, 2);
  const w = (canvas.width = canvas.clientWidth * scale);
  const h = (canvas.height = canvas.clientHeight * scale);
  const ctx = canvas.getContext('2d');
  const bits = Array.from({ length: 150 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      x: side > 0 ? 0 : w, y: h * 0.75,
      vx: side * (0.2 + Math.random() * 0.9) * w * 0.9, vy: -(0.7 + Math.random() * 0.8) * h,
      size: (i % 5 ? 6 + Math.random() * 7 : 20) * scale, color: i % 5 ? COLORS[i % COLORS.length] : '#ffffff',
      spin: Math.random() * 6, rate: (Math.random() - 0.5) * 12,
    };
  });
  let last = performance.now();
  const end = last + 4000;
  requestAnimationFrame(function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.04);
    last = now;
    ctx.clearRect(0, 0, w, h);
    if (now > end) return;
    for (const b of bits) {
      b.vy += h * 1.1 * dt;
      b.vx *= 1 - 0.9 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.spin += b.rate * dt;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.spin);
      ctx.scale(1, Math.cos(b.spin * 1.7));
      ctx.fillStyle = b.color;
      SHAPES[style](ctx, b.size);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  });
}
