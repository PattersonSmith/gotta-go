const COLORS = ['#ffffff', '#ff6f91', '#ffd45e', '#0c4044', '#8fd3d0'];

/** One burst of confetti and squares of toilet paper. */
export function confetti(canvas) {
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
      ctx.fillRect(-b.size / 2, -b.size / 2, b.size, b.size);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  });
}
