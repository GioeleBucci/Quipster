const COLORS = ['#ff3d9a', '#ffe640', '#34e5ff', '#95f94c', '#ff6b35', '#c07bff'];

let rafId = null;
let particles = [];

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function stopConfetti() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  particles = [];
  const canvas = document.getElementById('confetti-canvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

export function launchConfetti(durationMs = 4200) {
  if (prefersReducedMotion()) return;
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  stopConfetti();

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const count = Math.min(120, Math.max(60, Math.floor(window.innerWidth / 8)));
  particles = Array.from({ length: count }, () => ({
    x: Math.random() * window.innerWidth,
    y: -20 - Math.random() * window.innerHeight * 0.6,
    w: 7 + Math.random() * 8,
    h: 5 + Math.random() * 7,
    vx: (Math.random() - 0.5) * 4.2,
    vy: 2.5 + Math.random() * 4.5,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    color: COLORS[Math.floor(Math.random() * COLORS.length)]
  }));

  const start = performance.now();

  const frame = (now) => {
    const elapsed = now - start;
    const fade = elapsed > durationMs - 900 ? Math.max(0, (durationMs - elapsed) / 900) : 1;

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.globalAlpha = fade;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05;
      p.rot += p.vrot;

      if (p.y > window.innerHeight + 30 && elapsed < durationMs - 1100) {
        p.y = -20;
        p.x = Math.random() * window.innerWidth;
        p.vy = 2.5 + Math.random() * 4;
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }

    ctx.globalAlpha = 1;

    if (elapsed < durationMs) {
      rafId = requestAnimationFrame(frame);
    } else {
      stopConfetti();
    }
  };

  rafId = requestAnimationFrame(frame);
}
