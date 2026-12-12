/**
 * transitions.js — DotMorph particle-swarm transition engine
 * Dissolves UI elements into snow-white dots that travel in a cohesive bunch
 * and re-assemble into the destination content.
 */
(() => {
  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let canvas = null;
  let ctx = null;
  let dpr = 1;
  let width = 0;
  let height = 0;
  let rafId = null;
  let activeRun = null;

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'morphCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9998;';
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function resize() {
    if (!canvas || !ctx) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function toElements(input) {
    if (!input) return [];
    const list = Array.isArray(input) || input instanceof NodeList ? Array.from(input) : [input];
    return list.filter((el) => {
      if (!el || !el.getBoundingClientRect) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }

  function sampleRects(elements, totalCount) {
    const rects = elements.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) return [];

    // Weight sample allocation slightly by area so larger cards look rich while icons still contribute
    const weights = rects.map((r) => Math.max(1800, Math.sqrt(r.width * r.height) * 40));
    const totalWeight = weights.reduce((a, b) => a + b, 0);

    const points = [];
    rects.forEach((r, idx) => {
      const count = Math.max(8, Math.round((weights[idx] / totalWeight) * totalCount));
      for (let i = 0; i < count; i++) {
        const edgeBias = Math.random() < 0.45;
        let x, y;
        if (edgeBias) {
          const side = Math.floor(Math.random() * 4);
          if (side === 0) { x = r.left + Math.random() * r.width; y = r.top; }
          else if (side === 1) { x = r.right; y = r.top + Math.random() * r.height; }
          else if (side === 2) { x = r.left + Math.random() * r.width; y = r.bottom; }
          else { x = r.left; y = r.top + Math.random() * r.height; }
        } else {
          x = r.left + Math.random() * r.width;
          y = r.top + Math.random() * r.height;
        }
        points.push({ x, y });
      }
    });
    return points;
  }

  function centroid(points) {
    if (!points.length) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    let sx = 0, sy = 0;
    for (const p of points) { sx += p.x; sy += p.y; }
    return { x: sx / points.length, y: sy / points.length };
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function cancelActive() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeRun) {
      if (activeRun.cleanup) activeRun.cleanup();
      activeRun = null;
    }
    if (ctx) ctx.clearRect(0, 0, width, height);
  }

  /**
   * Capture visual dot coordinates from source element(s) BEFORE they are hidden/removed.
   */
  function capture(elements, count = 210) {
    if (prefersReduced) return null;
    const els = toElements(elements);
    if (!els.length) return null;
    return sampleRects(els, count);
  }

  /**
   * Animate captured source dots traveling in a cohesive bunch to target element(s)
   * and materializing the target content as they land.
   */
  function playTo(sourcePoints, targetElements, opts = {}) {
    if (prefersReduced) return;
    ensureCanvas();
    cancelActive();

    const targets = toElements(targetElements);
    if (!targets.length && (!sourcePoints || !sourcePoints.length)) return;

    const duration = opts.duration || 520;
    const count = opts.count || (sourcePoints ? sourcePoints.length : 120);
    const dstPoints = targets.length
      ? sampleRects(targets, count)
      : [{ x: window.innerWidth / 2, y: window.innerHeight / 2 }];

    const srcPoints =
      sourcePoints && sourcePoints.length
        ? sourcePoints
        : [{ x: window.innerWidth / 2, y: window.innerHeight / 2 }];

    const srcCenter = centroid(srcPoints);
    const dstCenter = centroid(dstPoints);
    const dxCenter = dstCenter.x - srcCenter.x;
    const dyCenter = dstCenter.y - srcCenter.y;
    const dist = Math.hypot(dxCenter, dyCenter) || 1;
    // Perpendicular swirl vector so the bunch travels along an organic arc
    const nx = -dyCenter / dist;
    const ny = dxCenter / dist;
    const arcSide = opts.arcSign ?? (Math.random() < 0.5 ? 1 : -1);
    const arcAmp = Math.min(95, Math.max(22, dist * 0.22)) * arcSide;

    // Pair source points with target points
    const total = Math.max(srcPoints.length, dstPoints.length);
    const particles = [];
    for (let i = 0; i < total; i++) {
      const s = srcPoints[i % srcPoints.length];
      const d = dstPoints[i % dstPoints.length];
      particles.push({
        sx: s.x,
        sy: s.y,
        tx: d.x,
        ty: d.y,
        px: s.x,
        py: s.y,
        delay: Math.random() * 0.16,
        r: 1.0 + Math.random() * 1.7,
        alpha: 0.55 + Math.random() * 0.45,
        swirlSeed: (Math.random() - 0.5) * 34,
        bunchPull: 0.35 + Math.random() * 0.45,
      });
    }

    // Prepare target elements to materialize smoothly as dots arrive
    const savedStyles = targets.map((el) => ({
      el,
      transition: el.style.transition,
      opacity: el.style.opacity,
      transform: el.style.transform,
      filter: el.style.filter,
    }));

    targets.forEach((el) => {
      el.style.transition = 'none';
      el.style.opacity = '0';
      el.style.transform = 'scale(0.97)';
      el.style.filter = 'blur(4px)';
    });

    const cleanup = () => {
      savedStyles.forEach(({ el }) => {
        el.style.transition = '';
        el.style.opacity = '';
        el.style.transform = '';
        el.style.filter = '';
      });
    };

    let revealed = false;
    const start = performance.now();
    activeRun = { cleanup };

    function frame(now) {
      const rawT = Math.min(1, (now - start) / duration);
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';

      // Reveal target elements when dots begin converging (~52% of flight)
      if (!revealed && rawT >= 0.5) {
        revealed = true;
        targets.forEach((el) => {
          el.style.transition = 'opacity 240ms cubic-bezier(0.22,1,0.36,1), transform 260ms cubic-bezier(0.22,1,0.36,1), filter 240ms ease-out';
          el.style.opacity = '1';
          el.style.transform = 'scale(1)';
          el.style.filter = 'blur(0px)';
        });
      }

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const localT = Math.max(0, Math.min(1, (rawT - p.delay) / (1 - p.delay)));
        const e = easeInOutCubic(localT);

        // Cohesive bunching: mid-flight, pull dots slightly toward the traveling swarm center
        const bell = Math.sin(localT * Math.PI); // 0 -> 1 -> 0
        const bunchCx = srcCenter.x + dxCenter * e + nx * arcAmp * bell;
        const bunchCy = srcCenter.y + dyCenter * e + ny * arcAmp * bell;

        const linearX = p.sx + (p.tx - p.sx) * e;
        const linearY = p.sy + (p.ty - p.sy) * e;

        const pull = bell * p.bunchPull;
        const x = linearX * (1 - pull) + bunchCx * pull + nx * p.swirlSeed * bell;
        const y = linearY * (1 - pull) + bunchCy * pull + ny * p.swirlSeed * bell;

        // Fade out nicely as dots settle into the materialized UI
        const fadeOut = localT > 0.72 ? 1 - easeOutCubic((localT - 0.72) / 0.28) : 1;
        const alpha = p.alpha * fadeOut;

        if (alpha > 0.01) {
          // Subtle motion streak when traveling fast
          const speed = Math.hypot(x - p.px, y - p.py);
          if (speed > 2) {
            ctx.beginPath();
            ctx.moveTo(p.px, p.py);
            ctx.lineTo(x, y);
            ctx.strokeStyle = isLight
              ? `rgba(9, 9, 11, ${alpha * 0.28})`
              : `rgba(255, 255, 255, ${alpha * 0.35})`;
            ctx.lineWidth = p.r * 0.95;
            ctx.lineCap = 'round';
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(x, y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = isLight
            ? `rgba(9, 9, 11, ${alpha * 0.85})`
            : `rgba(255, 255, 255, ${alpha})`;
          ctx.fill();
        }

        p.px = x;
        p.py = y;
      }

      if (rawT < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        cleanup();
        rafId = null;
        activeRun = null;
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  /**
   * Convenience: morph directly from live source element(s) to live target element(s).
   */
  function morph(fromElements, toTargetElements, opts = {}) {
    const pts = capture(fromElements, opts.count || 160);
    playTo(pts, toTargetElements, opts);
  }

  /**
   * Radial dot wave from an origin element (great for theme toggles & micro bursts).
   */
  function burst(originEl, count = 75) {
    if (prefersReduced) return;
    ensureCanvas();
    cancelActive();

    const els = toElements(originEl);
    const rect = els.length
      ? els[0].getBoundingClientRect()
      : { left: width / 2, top: height / 2, width: 0, height: 0 };
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const particles = Array.from({ length: count }, () => {
      const angle = Math.random() * Math.PI * 2;
      const maxDist = 70 + Math.random() * 240;
      return {
        angle,
        maxDist,
        r: 1 + Math.random() * 1.8,
        alpha: 0.45 + Math.random() * 0.55,
      };
    });

    const start = performance.now();
    const duration = 420;
    activeRun = { cleanup: null };

    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      const e = easeOutCubic(t);
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';

      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        const d = p.maxDist * e;
        const x = cx + Math.cos(p.angle) * d;
        const y = cy + Math.sin(p.angle) * d;
        const alpha = p.alpha * (1 - t);
        if (alpha <= 0.01) continue;
        ctx.beginPath();
        ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? `rgba(9, 9, 11, ${alpha * 0.85})`
          : `rgba(255, 255, 255, ${alpha})`;
        ctx.fill();
      }

      if (t < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        rafId = null;
        activeRun = null;
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  function isActive() {
    return Boolean(activeRun);
  }

  window.DotMorph = { capture, playTo, morph, burst, isActive };
})();
