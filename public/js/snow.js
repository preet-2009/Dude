/**
 * snow.js — Smooth ambient snowfall animation matching the Matte Black & Gold theme
 */
(() => {
  const canvas = document.getElementById('snowCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let flakes = [];
  let rafId = null;

  function getFlakeCount() {
    const area = window.innerWidth * window.innerHeight;
    return Math.min(95, Math.max(38, Math.floor(area / 18000)));
  }

  function createFlake(randomY = true) {
    const isWarmGold = Math.random() < 0.25;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -8,
      r: 0.7 + Math.random() * 1.9,
      speedY: 0.28 + Math.random() * 0.65,
      speedX: (Math.random() - 0.5) * 0.22,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.15 + Math.random() * 0.35,
      alpha: 0.22 + Math.random() * 0.58,
      warm: isWarmGold,
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const targetCount = getFlakeCount();
    if (flakes.length === 0) {
      flakes = Array.from({ length: targetCount }, () => createFlake(true));
    } else if (flakes.length < targetCount) {
      while (flakes.length < targetCount) flakes.push(createFlake(true));
    } else if (flakes.length > targetCount) {
      flakes.length = targetCount;
    }
  }

  function draw() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    ctx.clearRect(0, 0, width, height);

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      if (!prefersReducedMotion) {
        f.swayPhase += 0.012;
        f.y += f.speedY;
        f.x += f.speedX + Math.sin(f.swayPhase) * f.swayAmp;

        if (f.y > height + 6) {
          flakes[i] = createFlake(false);
          continue;
        }
        if (f.x > width + 6) f.x = -6;
        else if (f.x < -6) f.x = width + 6;
      }

      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      if (isLight) {
        ctx.fillStyle = f.warm
          ? `rgba(180, 128, 56, ${f.alpha * 0.45})`
          : `rgba(140, 118, 92, ${f.alpha * 0.28})`;
      } else {
        ctx.fillStyle = f.warm
          ? `rgba(235, 209, 151, ${f.alpha * 0.85})`
          : `rgba(244, 240, 234, ${f.alpha * 0.8})`;
      }
      ctx.fill();
    }

    if (!prefersReducedMotion) {
      rafId = requestAnimationFrame(draw);
    }
  }

  resize();
  draw();

  window.addEventListener('resize', () => {
    resize();
    if (prefersReducedMotion) draw();
  });

  document.addEventListener('visibilitychange', () => {
    if (prefersReducedMotion) return;
    if (document.hidden && rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!document.hidden && !rafId) {
      rafId = requestAnimationFrame(draw);
    }
  });
})();
