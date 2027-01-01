const COLORS = ['#ff3d9a', '#ffe640', '#34e5ff', '#95f94c', '#ff6b35', '#c07bff'];

let rafId = null;
let particles = [];

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isMobileScreen() {
  return (
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
    window.innerWidth <= 640
  );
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
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function launchConfetti(durationMs = 3600) {
  if (prefersReducedMotion()) return;
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  stopConfetti();

  const mobile = isMobileScreen();
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = mobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const count = mobile
    ? Math.min(32, Math.max(22, Math.floor(width / 14)))
    : Math.min(76, Math.max(48, Math.floor(width / 14)));
  particles = Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: -20 - Math.random() * height * 0.55,
    w: 7 + Math.random() * 8,
    h: 5 + Math.random() * 7,
    vx: (Math.random() - 0.5) * 4.2,
    vy: 2.8 + Math.random() * 4.4,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    color: COLORS[Math.floor(Math.random() * COLORS.length)]
  }));

  const start = performance.now();

  const frame = (now) => {
    const elapsed = now - start;
    const fade = elapsed > durationMs - 800 ? Math.max(0, (durationMs - elapsed) / 800) : 1;

    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = fade;

    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.05;
      p.rot += p.vrot;

      if (p.y > height + 30 && elapsed < durationMs - 1000) {
        p.y = -20;
        p.x = Math.random() * width;
        p.vy = 2.8 + Math.random() * 4;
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
