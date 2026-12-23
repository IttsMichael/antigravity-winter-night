// Winter Night Overlay — Step 2: Falling Snow, Slow Accumulation & Subtle Frost
// Self-contained, zero external assets, zero network requests.
(() => {
  'use strict';

  // Clean up any prior instance (supports hot-reload and window refresh)
  if (typeof window.__winterNightCleanup === 'function') {
    try { window.__winterNightCleanup(); } catch (_) {}
  }

  const SETTINGS_KEY = 'winter-night-settings-v1';
  const DEFAULT_SETTINGS = {
    sceneEnabled: true,
    lights: 'warm',       // 'warm' | 'colorful' | 'icy' | 'off'
    lightEffect: 'twinkle', // 'twinkle' | 'running' | 'steady'
    size: 'medium',       // 'small' | 'medium' | 'large'
    side: 'right',        // 'left' | 'right'
    treeSnow: 'normal',   // 'none' | 'light' | 'normal' | 'heavy'
  };

  function loadSettings() {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      return {
        sceneEnabled: typeof parsed.sceneEnabled === 'boolean' ? parsed.sceneEnabled : DEFAULT_SETTINGS.sceneEnabled,
        lights: ['warm', 'colorful', 'icy', 'off'].includes(parsed.lights) ? parsed.lights : DEFAULT_SETTINGS.lights,
        lightEffect: ['twinkle', 'running', 'steady'].includes(parsed.lightEffect) ? parsed.lightEffect : DEFAULT_SETTINGS.lightEffect,
        size: ['small', 'medium', 'large'].includes(parsed.size) ? parsed.size : DEFAULT_SETTINGS.size,
        side: ['left', 'right'].includes(parsed.side) ? parsed.side : DEFAULT_SETTINGS.side,
        treeSnow: ['none', 'light', 'normal', 'heavy'].includes(parsed.treeSnow) ? parsed.treeSnow : DEFAULT_SETTINGS.treeSnow,
      };
    } catch (_) {
      return { ...DEFAULT_SETTINGS };
    }
  }

  let settings = loadSettings();
  function saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (_) {}
  }

  function getSceneScale() {
    if (settings.size === 'small') return 0.78;
    if (settings.size === 'large') return 1.24;
    return 1.0;
  }

  // Interactive click animation states
  let treeShakeUntil = 0;
  let treeShakeStart = 0;
  let lightsFlashUntil = 0;
  let lightsFlashStart = 0;
  const shedParticles = []; // Snowflakes shaken off the tree on click

  const giftHop = {
    left: { active: false, start: 0, duration: 0.62 },
    right: { active: false, start: 0, duration: 0.58 },
  };

  // Last rendered scene transform for exact hit-testing
  let lastSceneTransform = null;

  const TARGET_FPS = 30;
  const FRAME_INTERVAL = 1000 / TARGET_FPS;
  const ACCUM_DURATION_SEC = 150; // ~2.5 minutes to full uneven thin snow layer
  const FLAKE_COUNT = 60;
  const CHAT_BOTTOM_PADDING_PX = 64; // ~2+ empty rows below last message & action bar

  // Respect system reduced-motion preference
  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reducedMotion = reducedMotionQuery ? reducedMotionQuery.matches : false;

  // Create single full-viewport high-DPI canvas
  const canvas = document.createElement('canvas');
  canvas.id = 'winter-night-canvas';
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    pointerEvents: 'none',
    zIndex: '2147483640',
    display: 'block',
  });
  document.documentElement.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 3);

  function resizeCanvas() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resizeCanvas();

  // --- DOM Tracking: Find the chat message box & chat scroll pane ---
  let paddedScrollEl = null;
  let originalPaddingBottom = '';

  function restoreScrollPadding() {
    if (paddedScrollEl && paddedScrollEl.isConnected) {
      paddedScrollEl.style.paddingBottom = originalPaddingBottom;
    }
    paddedScrollEl = null;
    originalPaddingBottom = '';
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 10 && r.height > 10;
  }

  function findComposerAndChat() {
    // 1. Find candidate text inputs in the chat area
    const candidates = Array.from(
      document.querySelectorAll('[contenteditable="true"], textarea, [role="textbox"]')
    ).filter((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('[role="dialog"], [aria-modal="true"]')) return false;
      const r = el.getBoundingClientRect();
      // Exclude tiny search boxes or sidebar inputs
      if (r.width < 160 || r.height > 420) return false;
      if (r.bottom < viewH * 0.25) return false;
      return true;
    });

    if (candidates.length === 0) return null;

    // Prefer the widest / lowest composer input (main chat message box)
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      // Score favors lower on screen and wider
      const sa = ra.bottom * 1.4 + ra.width;
      const sb = rb.bottom * 1.4 + rb.width;
      return sb - sa;
    });

    const inputEl = candidates[0];
    const inputRect = inputEl.getBoundingClientRect();

    // 2. Walk up to find the outer rounded composer box (border or card fill)
    let boxEl = inputEl;
    let cur = inputEl.parentElement;
    for (let depth = 0; depth < 8 && cur && cur !== document.body; depth++) {
      const r = cur.getBoundingClientRect();
      if (r.width > viewW * 0.92 || r.height > viewH * 0.55) break;
      const st = window.getComputedStyle(cur);
      const hasBorder =
        parseFloat(st.borderTopWidth) > 0 &&
        st.borderTopStyle !== 'none' &&
        st.borderTopColor !== 'rgba(0, 0, 0, 0)';
      const bg = st.backgroundColor;
      const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
      const radius = parseFloat(st.borderTopLeftRadius) || 0;

      if (r.width >= inputRect.width && r.width <= 1100 && r.height <= 420) {
        if (hasBorder || (hasBg && radius >= 8)) {
          boxEl = cur;
        }
      }
      cur = cur.parentElement;
    }

    const boxRect = boxEl.getBoundingClientRect();
    const boxStyle = window.getComputedStyle(boxEl);
    const boxRadius = Math.min(
      Math.max(parseFloat(boxStyle.borderTopLeftRadius) || 14, 6),
      28
    );

    // 3. Find the enclosing chat pane (for horizontal snow bounds) and scroll container (for bottom padding)
    let paneEl = boxEl.parentElement;
    let chatRect = { left: 0, top: 0, right: viewW, bottom: viewH, width: viewW, height: viewH };
    let scrollEl = null;

    let p = boxEl.parentElement;
    for (let depth = 0; depth < 12 && p && p !== document.body; depth++) {
      const r = p.getBoundingClientRect();
      // A pane that spans vertically across most of the chat area
      if (r.height > viewH * 0.55 && r.width >= boxRect.width) {
        paneEl = p;
        chatRect = r;
        // Look for a scrollable message list child above the composer
        const scrollCandidates = Array.from(p.querySelectorAll('*')).filter((child) => {
          if (child === boxEl || child.contains(boxEl)) return false;
          const st = window.getComputedStyle(child);
          if (st.overflowY !== 'auto' && st.overflowY !== 'scroll') return false;
          const cr = child.getBoundingClientRect();
          return cr.width >= boxRect.width * 0.7 && cr.height > 120 && cr.top < boxRect.top;
        });
        if (scrollCandidates.length > 0) {
          scrollCandidates.sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height);
          scrollEl = scrollCandidates[0];
        }
        break;
      }
      p = p.parentElement;
    }

    // Apply ~2 empty rows of padding below the last message so snow/scene won't cover it
    if (scrollEl !== paddedScrollEl) {
      restoreScrollPadding();
      if (scrollEl) {
        originalPaddingBottom = scrollEl.style.paddingBottom || '';
        const computedPb = parseFloat(window.getComputedStyle(scrollEl).paddingBottom) || 0;
        if (computedPb < CHAT_BOTTOM_PADDING_PX) {
          scrollEl.style.paddingBottom = `${CHAT_BOTTOM_PADDING_PX}px`;
          paddedScrollEl = scrollEl;
        }
      }
    }

    // 4. Detect any buttons/pills overlapping the top edge of the composer (e.g. scroll-to-bottom, attachments)
    const blockedRanges = [];
    const containerForScan = paneEl || boxEl.parentElement;
    if (containerForScan) {
      const topControls = containerForScan.querySelectorAll('button, [role="button"]');
      for (const btn of topControls) {
        if (boxEl.contains(btn) || !isVisible(btn)) continue;
        const br = btn.getBoundingClientRect();
        // If button sits directly on or just above the composer top edge
        if (br.bottom >= boxRect.top - 14 && br.top <= boxRect.top + 8 && br.width < boxRect.width * 0.6) {
          blockedRanges.push({ left: br.left - 8, right: br.right + 8 });
        }
      }
    }

    return {
      boxEl,
      boxRect,
      boxRadius,
      chatRect,
      blockedRanges,
    };
  }

  let layout = findComposerAndChat();
  let lastLayoutCheck = performance.now();

  // --- Deterministic PRNG for organic snow clumps & corner frost ---
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // --- Natural Sculpted Snow Cover Profile ---
  // Covers the full top edge with billowy, uneven drifts, soft valleys,
  // overlapping 3D snow folds, and a delicate pillowy overhang along the ledge.
  const SNOW_SAMPLES = 200;
  const snowBackProfile = new Float32Array(SNOW_SAMPLES);
  const snowFrontProfile = new Float32Array(SNOW_SAMPLES);
  const snowOverhangProfile = new Float32Array(SNOW_SAMPLES);
  const snowCurrentFront = new Float32Array(SNOW_SAMPLES);
  const snowCurrentBack = new Float32Array(SNOW_SAMPLES);
  const snowCurrentOverhang = new Float32Array(SNOW_SAMPLES);
  const snowFolds = [];
  const snowSparkles = [];

  function buildSnowProfile() {
    const rand = mulberry32(20261229);
    snowFrontProfile.fill(0);
    snowBackProfile.fill(0);
    snowOverhangProfile.fill(0);

    // Asymmetric organic snowdrifts of clearly varied heights and widths
    const drifts = [
      { center: 0.08, width: 0.055, height: 6.5 },
      { center: 0.17, width: 0.042, height: 3.4 },
      { center: 0.28, width: 0.072, height: 9.8 },
      { center: 0.39, width: 0.048, height: 4.2 },
      { center: 0.50, width: 0.068, height: 8.4 },
      { center: 0.62, width: 0.050, height: 5.0 },
      { center: 0.73, width: 0.075, height: 10.6 },
      { center: 0.85, width: 0.052, height: 6.2 },
      { center: 0.93, width: 0.042, height: 4.8 },
    ];
    // Soft wind-carved hollows between drifts
    const hollows = [
      { center: 0.13, width: 0.028, depth: 0.58 },
      { center: 0.36, width: 0.036, depth: 0.64 },
      { center: 0.58, width: 0.034, depth: 0.60 },
      { center: 0.81, width: 0.030, depth: 0.52 },
    ];

    for (let i = 0; i < SNOW_SAMPLES; i++) {
      const u = i / (SNOW_SAMPLES - 1);
      // Smooth taper to 0 well before the left & right rounded edges
      const leftTaper = Math.min(1, u / 0.065);
      const rightTaper = Math.min(1, (1 - u) / 0.065);
      const cornerEnv = Math.sin(leftTaper * Math.PI * 0.5) * Math.sin(rightTaper * Math.PI * 0.5);

      // Base continuous uneven layer + billowy Gaussian drifts
      let h = 1.9 + 0.75 * Math.sin(u * 17.3 + 0.5) + 0.45 * Math.sin(u * 38.7 + 1.8);
      for (const d of drifts) {
        const dist = (u - d.center) / d.width;
        if (Math.abs(dist) < 2.6) {
          // Slight windward asymmetry (gentler left slope, steeper right)
          const asym = dist < 0 ? dist * 0.88 : dist * 1.12;
          h += d.height * Math.exp(-asym * asym * 1.55);
        }
      }
      for (const hl of hollows) {
        const dist = (u - hl.center) / hl.width;
        if (Math.abs(dist) < 2.2) {
          h *= 1 - hl.depth * Math.exp(-dist * dist * 1.9);
        }
      }

      const frontH = Math.max(1.1, Math.min(11.8, h)) * cornerEnv;

      // Secondary background snow ridge peeking behind the valleys/drifts for real depth
      const backBump =
        1.1 +
        1.6 * Math.sin(u * 14.5 + 2.3) +
        0.95 * Math.cos(u * 31.0 + 0.4) +
        0.5 * Math.sin(u * 53.0);
      const backH = Math.max(frontH * 0.82, Math.min(12.6, frontH + Math.max(0.2, backBump))) * cornerEnv;

      // Subtle pillowy overhang draping 0.5-2.6px down over the top border in thicker drifts
      const overhang = Math.max(0.4, (frontH - 1.5) * 0.22 + 0.45 * Math.sin(u * 27.0 + 1.1)) * cornerEnv;

      snowFrontProfile[i] = frontH;
      snowBackProfile[i] = backH;
      snowOverhangProfile[i] = Math.min(2.8, overhang);
    }

    // Smooth curves so there are zero jagged steps
    for (let pass = 0; pass < 2; pass++) {
      const cf = new Float32Array(snowFrontProfile);
      const cb = new Float32Array(snowBackProfile);
      const co = new Float32Array(snowOverhangProfile);
      for (let i = 1; i < SNOW_SAMPLES - 1; i++) {
        snowFrontProfile[i] = cf[i - 1] * 0.25 + cf[i] * 0.5 + cf[i + 1] * 0.25;
        snowBackProfile[i] = cb[i - 1] * 0.25 + cb[i] * 0.5 + cb[i + 1] * 0.25;
        snowOverhangProfile[i] = co[i - 1] * 0.25 + co[i] * 0.5 + co[i + 1] * 0.25;
      }
    }

    // Soft overlapping curved snow fold ribbons on the thicker mounds
    snowFolds.length = 0;
    const foldCenters = [0.09, 0.27, 0.49, 0.72, 0.86];
    for (const fc of foldCenters) {
      snowFolds.push({
        startIdx: Math.max(4, Math.round((fc - 0.055) * (SNOW_SAMPLES - 1))),
        endIdx: Math.min(SNOW_SAMPLES - 5, Math.round((fc + 0.06) * (SNOW_SAMPLES - 1))),
        bias: 0.36 + rand() * 0.16,
      });
    }

    // Subtle snow crest sparkle positions
    snowSparkles.length = 0;
    for (let i = 0; i < 22; i++) {
      const idx = Math.floor(rand() * (SNOW_SAMPLES - 10)) + 5;
      if (snowFrontProfile[idx] > 2.8) {
        snowSparkles.push({
          idx,
          phase: rand() * Math.PI * 2,
          speed: 0.65 + rand() * 1.25,
        });
      }
    }
  }
  buildSnowProfile();

  // --- Subtle Irregular Corner Frost Patterns (minimal, soft fade, no circular halo or rectangle) ---
  function buildFrostSide(seed) {
    const rand = mulberry32(seed);
    const wisps = [];
    // Soft irregular icy wisps clinging tightly along the corner edge
    for (let i = 0; i < 16; i++) {
      const t = Math.pow(rand(), 1.75);
      const onTop = rand() < 0.62;
      const along = onTop ? 2 + t * 38 : 2 + t * 20;
      const depth = (rand() - 0.35) * (onTop ? 3.8 : 3.2) * (1 - t * 0.6);
      wisps.push({
        x: onTop ? along : depth,
        y: onTop ? depth : along,
        rx: (2.2 + rand() * 4.5) * (1 - t * 0.45),
        ry: (1.1 + rand() * 2.2) * (1 - t * 0.45),
        rot: (rand() - 0.5) * 0.6,
        alpha: (0.025 + rand() * 0.055) * (1 - t * 0.85),
      });
    }
    const crystals = [];
    // Fine irregular rime specks right along the corner contour
    for (let i = 0; i < 22; i++) {
      const t = Math.pow(rand(), 1.65);
      const onTop = rand() < 0.64;
      crystals.push({
        x: onTop ? 3 + t * 34 : (rand() - 0.25) * 3.5,
        y: onTop ? (rand() - 0.35) * 3.5 : 3 + t * 18,
        r: 0.45 + rand() * 0.85,
        alpha: (0.07 + rand() * 0.14) * (1 - t * 0.88),
      });
    }
    return { wisps, crystals };
  }
  const frostLeft = buildFrostSide(90125);
  const frostRight = buildFrostSide(77411);

  // --- Snowflakes (~60 soft, round, slow flakes with gentle sway) ---
  const flakes = [];
  function createFlake(initialSpread) {
    const bounds = layout ? layout.chatRect : { left: 0, top: 0, width: viewW, height: viewH };
    const maxY = layout ? layout.boxRect.top : viewH;
    const minY = bounds.top;
    const spanY = Math.max(80, maxY - minY);
    return {
      x: bounds.left + Math.random() * bounds.width,
      y: initialSpread ? minY + Math.random() * spanY : minY - 4 - Math.random() * 28,
      r: 1.05 + Math.random() * 1.75,
      vy: 12 + Math.random() * 21, // slow gentle drift (px/sec)
      swayAmp: 6 + Math.random() * 13,
      swayFreq: 0.45 + Math.random() * 0.65,
      swayPhase: Math.random() * Math.PI * 2,
      baseAlpha: 0.35 + Math.random() * 0.5,
      driftX: (Math.random() - 0.5) * 4,
    };
  }

  for (let i = 0; i < FLAKE_COUNT; i++) {
    flakes.push(createFlake(true));
  }

  // --- Drawing Helpers ---
  function drawCornerFrost(boxRect, boxRadius) {
    const drawSide = (sideData, isRight) => {
      ctx.save();
      const anchorX = isRight ? boxRect.right - 0.5 : boxRect.left + 0.5;
      const anchorY = boxRect.top + 0.5;
      ctx.translate(anchorX, anchorY);
      if (isRight) ctx.scale(-1, 1);

      // Subtle, irregular frosted wisps hugging the corner curve (fades smoothly, no halo)
      for (const w of sideData.wisps) {
        ctx.save();
        ctx.translate(w.x, w.y);
        ctx.rotate(w.rot);
        ctx.scale(w.rx, w.ry);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(210, 232, 252, ${w.alpha.toFixed(3)})`);
        g.addColorStop(0.6, `rgba(155, 198, 238, ${(w.alpha * 0.35).toFixed(3)})`);
        g.addColorStop(1, 'rgba(155, 198, 238, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Tiny crisp crystalline frost flecks (no extra corner stroke outline)
      for (const c of sideData.crystals) {
        ctx.fillStyle = `rgba(226, 240, 255, ${c.alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    drawSide(frostLeft, false);
    drawSide(frostRight, true);
  }

  function isBlockedX(x, blockedRanges) {
    if (!blockedRanges || blockedRanges.length === 0) return false;
    for (const r of blockedRanges) {
      if (x >= r.left && x <= r.right) return true;
    }
    return false;
  }

  function traceSnowPolygon(startX, stepX, baseY, topHeights, bottomDrape) {
    // Upper snow crest (left -> right)
    ctx.moveTo(startX, baseY + (bottomDrape ? bottomDrape[0] : 0.8));
    for (let k = 0; k < SNOW_SAMPLES; k++) {
      const x = startX + k * stepX;
      const y = baseY - topHeights[k];
      if (k === 0) {
        ctx.lineTo(x, y);
      } else {
        const prevX = startX + (k - 1) * stepX;
        const prevY = baseY - topHeights[k - 1];
        ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
      }
    }
    const lastX = startX + (SNOW_SAMPLES - 1) * stepX;
    ctx.lineTo(lastX, baseY - topHeights[SNOW_SAMPLES - 1]);

    // Lower pillowy snow lip draping gently over the bar's top rim (right -> left)
    if (bottomDrape) {
      for (let k = SNOW_SAMPLES - 1; k >= 0; k--) {
        const x = startX + k * stepX;
        const y = baseY + bottomDrape[k];
        if (k === SNOW_SAMPLES - 1) {
          ctx.lineTo(x, y);
        } else {
          const nextX = startX + (k + 1) * stepX;
          const nextY = baseY + bottomDrape[k + 1];
          ctx.quadraticCurveTo(nextX, nextY, (nextX + x) * 0.5, (nextY + y) * 0.5);
        }
      }
    } else {
      ctx.lineTo(lastX, baseY + 0.8);
      ctx.lineTo(startX, baseY + 0.8);
    }
    ctx.closePath();
  }

  function drawSnowAccumulation(boxRect, boxRadius, nowSec, blockedRanges) {
    const edgeInset = Math.max(18, boxRadius * 1.25);
    const startX = boxRect.left + edgeInset;
    const endX = boxRect.right - edgeInset;
    const spanW = endX - startX;
    if (spanW <= 20) return;

    const baseY = boxRect.top + 0.5;
    const stepX = spanW / (SNOW_SAMPLES - 1);

    // Mask gently if an interactive button overlaps the top edge
    const effBack = new Float32Array(SNOW_SAMPLES);
    const effFront = new Float32Array(SNOW_SAMPLES);
    const effOverhang = new Float32Array(SNOW_SAMPLES);
    let maxH = 2;
    for (let idx = 0; idx < SNOW_SAMPLES; idx++) {
      const x = startX + idx * stepX;
      const mask = isBlockedX(x, blockedRanges) ? 0.15 : 1.0;
      effBack[idx] = snowCurrentBack[idx] * mask;
      effFront[idx] = snowCurrentFront[idx] * mask;
      effOverhang[idx] = snowCurrentOverhang[idx] * mask;
      if (effBack[idx] > maxH) maxH = effBack[idx];
    }

    ctx.save();

    // 1. Subtle soft contact shadow cast just beneath the overhanging snow lip onto the dark bar
    ctx.beginPath();
    for (let k = 0; k < SNOW_SAMPLES; k++) {
      const x = startX + k * stepX;
      const y = baseY + effOverhang[k] + 1.4;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(2, 4, 8, 0.55)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 2. Back snow ridge (cool twilight blue-gray peeking behind the front billowy drifts)
    ctx.beginPath();
    traceSnowPolygon(startX, stepX, baseY, effBack, null);
    const backGrad = ctx.createLinearGradient(0, baseY - maxH - 1, 0, baseY + 1.5);
    backGrad.addColorStop(0, 'rgba(186, 210, 236, 0.78)');
    backGrad.addColorStop(0.55, 'rgba(126, 158, 196, 0.65)');
    backGrad.addColorStop(1, 'rgba(72, 102, 140, 0.45)');
    ctx.fillStyle = backGrad;
    ctx.fill();

    // 3. Main sculpted front snow blanket with natural overhanging lip
    ctx.beginPath();
    traceSnowPolygon(startX, stepX, baseY, effFront, effOverhang);
    const frontGrad = ctx.createLinearGradient(0, baseY - maxH, 0, baseY + 3.0);
    frontGrad.addColorStop(0, 'rgba(244, 249, 255, 0.96)');
    frontGrad.addColorStop(0.38, 'rgba(218, 232, 248, 0.93)');
    frontGrad.addColorStop(0.75, 'rgba(154, 184, 218, 0.88)');
    frontGrad.addColorStop(1, 'rgba(98, 130, 170, 0.76)');
    ctx.fillStyle = frontGrad;
    ctx.fill();

    // 4. Sculpted overlapping snow fold creases on the thicker drifts
    for (const fold of snowFolds) {
      ctx.beginPath();
      let started = false;
      for (let k = fold.startIdx; k <= fold.endIdx; k++) {
        const t = (k - fold.startIdx) / Math.max(1, fold.endIdx - fold.startIdx);
        const arch = Math.sin(t * Math.PI);
        const x = startX + k * stepX;
        const y = baseY - effFront[k] * (fold.bias + arch * 0.22) + effOverhang[k] * 0.25;
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = 'rgba(112, 148, 192, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Thin moonlit highlight right above each fold crease
      ctx.beginPath();
      started = false;
      for (let k = fold.startIdx; k <= fold.endIdx; k++) {
        const t = (k - fold.startIdx) / Math.max(1, fold.endIdx - fold.startIdx);
        const arch = Math.sin(t * Math.PI);
        const x = startX + k * stepX;
        const y = baseY - effFront[k] * (fold.bias + arch * 0.22) - 1.1;
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = 'rgba(246, 251, 255, 0.35)';
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    // 5. Crisp moonlit top-crest rim highlight (upper curve only)
    ctx.beginPath();
    for (let k = 0; k < SNOW_SAMPLES; k++) {
      const x = startX + k * stepX;
      const y = baseY - effFront[k];
      if (k === 0) {
        ctx.moveTo(x, y);
      } else {
        const prevX = startX + (k - 1) * stepX;
        const prevY = baseY - effFront[k - 1];
        ctx.quadraticCurveTo(prevX, prevY, (prevX + x) * 0.5, (prevY + y) * 0.5);
      }
    }
    ctx.strokeStyle = 'rgba(252, 254, 255, 0.52)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 6. Gentle snow sparkles along the sunlit/moonlit crests
    for (const sp of snowSparkles) {
      const h = effFront[sp.idx];
      if (h < 2.0) continue;
      const twinkle = reducedMotion
        ? 0.45
        : 0.2 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(nowSec * sp.speed + sp.phase), 3);
      if (twinkle < 0.32) continue;
      const sx = startX + sp.idx * stepX;
      const sy = baseY - h * 0.68;
      ctx.fillStyle = `rgba(255, 255, 255, ${(twinkle * 0.8).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // --- Christmas Scene Geometry (precomputed, deterministic, single-canvas) ---
  // Anchored at (0, 0) = message box top edge under tree center; total height ~160px.
  const TREE_TIERS = [
    { yBot: -28, yTop: -60, halfW: 48, lobes: 7, sag: 5.5 },
    { yBot: -52, yTop: -82, halfW: 40, lobes: 6, sag: 4.8 },
    { yBot: -74, yTop: -102, halfW: 32, lobes: 5, sag: 4.2 },
    { yBot: -94, yTop: -120, halfW: 23, lobes: 4, sag: 3.6 },
    { yBot: -112, yTop: -146, halfW: 15, lobes: 3, sag: 2.8 },
  ];

  // Ornaments: red, gold, blue, silver placed organically across the 5 branch tiers
  const ORNAMENTS = [
    // Tier 0 (bottom)
    { x: -30, y: -37, r: 3.3, color: '#d93b44', hi: '#ff9aa0', rim: '#6e161c' },
    { x: -12, y: -42, r: 3.1, color: '#e6b84c', hi: '#fff0b8', rim: '#7c5b14' },
    { x: 9, y: -36, r: 3.2, color: '#5c9be6', hi: '#c5e2ff', rim: '#204578' },
    { x: 28, y: -40, r: 3.0, color: '#cfd9e6', hi: '#ffffff', rim: '#5f6f82' },
    // Tier 1
    { x: -23, y: -61, r: 3.0, color: '#5c9be6', hi: '#c5e2ff', rim: '#204578' },
    { x: -4, y: -65, r: 3.2, color: '#d93b44', hi: '#ff9aa0', rim: '#6e161c' },
    { x: 18, y: -59, r: 3.0, color: '#e6b84c', hi: '#fff0b8', rim: '#7c5b14' },
    // Tier 2
    { x: -16, y: -82, r: 2.8, color: '#cfd9e6', hi: '#ffffff', rim: '#5f6f82' },
    { x: 5, y: -85, r: 2.9, color: '#d93b44', hi: '#ff9aa0', rim: '#6e161c' },
    { x: 17, y: -79, r: 2.6, color: '#5c9be6', hi: '#c5e2ff', rim: '#204578' },
    // Tier 3
    { x: -9, y: -102, r: 2.6, color: '#e6b84c', hi: '#fff0b8', rim: '#7c5b14' },
    { x: 9, y: -100, r: 2.5, color: '#cfd9e6', hi: '#ffffff', rim: '#5f6f82' },
    // Tier 4
    { x: -2, y: -121, r: 2.3, color: '#d93b44', hi: '#ff9aa0', rim: '#6e161c' },
  ];

  // Draped warm-white light garlands (5 swags curving naturally across the tiers)
  const LIGHT_GARLANDS = (() => {
    const rand = mulberry32(12252026);
    const swags = [
      { x1: -40, y1: -36, x2: 39, y2: -33, dip: 7.5, count: 10 },
      { x1: -32, y1: -58, x2: 31, y2: -55, dip: 6.5, count: 8 },
      { x1: -24, y1: -79, x2: 24, y2: -77, dip: 5.5, count: 7 },
      { x1: -17, y1: -99, x2: 16, y2: -97, dip: 4.5, count: 5 },
      { x1: -10, y1: -119, x2: 10, y2: -117, dip: 3.5, count: 4 },
    ];
    let globalIndex = 0;
    return swags.map((s) => {
      const bulbs = [];
      for (let i = 0; i < s.count; i++) {
        const t = (i + 0.5) / s.count;
        const cx = (s.x1 + s.x2) * 0.5;
        const cy = (s.y1 + s.y2) * 0.5 + s.dip;
        const omt = 1 - t;
        const bx = omt * omt * s.x1 + 2 * omt * t * cx + t * t * s.x2;
        const by = omt * omt * s.y1 + 2 * omt * t * cy + t * t * s.y2;
        bulbs.push({
          x: bx,
          y: by,
          phase: rand() * Math.PI * 2,
          speed: 1.3 + rand() * 1.6,
          idx: globalIndex++,
        });
      }
      return { ...s, bulbs };
    });
  })();

  // Precomputed sparkle dots on the ~17px Christmas snowdrift
  const DRIFT_SPARKLES = (() => {
    const rand = mulberry32(449911);
    const list = [];
    for (let i = 0; i < 14; i++) {
      const x = -98 + rand() * 145;
      // Approximate drift height at x so sparkles sit on the upper slope
      const h = x < 0
        ? 17 * Math.exp(-Math.pow(x / 66, 2) * 1.45)
        : 17 * Math.exp(-Math.pow(x / 36, 2) * 1.55);
      if (h > 3.2) {
        list.push({
          x,
          y: -h * (0.45 + rand() * 0.42),
          phase: rand() * Math.PI * 2,
          speed: 0.9 + rand() * 1.5,
          r: 0.7 + rand() * 0.55,
        });
      }
    }
    return list;
  })();

  // Helper: trace a crisp, modern vector pine branch tier
  function traceTreeTier(tier, swayX) {
    const { yBot, yTop, halfW, lobes, sag } = tier;
    const tipSway = swayX * 1.15;
    const botSway = swayX * 0.55;
    ctx.beginPath();
    ctx.moveTo(tipSway, yTop);
    // Crisp right vector sweep
    ctx.bezierCurveTo(
      tipSway + halfW * 0.34,
      yTop + (yBot - yTop) * 0.36,
      botSway + halfW * 0.78,
      yBot - (yBot - yTop) * 0.22,
      botSway + halfW,
      yBot - 2.0
    );
    // Clean scalloped vector boughs from right to left
    const step = (halfW * 2) / lobes;
    for (let i = 0; i < lobes; i++) {
      const rx = botSway + halfW - i * step;
      const lx = rx - step;
      const midX = (rx + lx) * 0.5;
      const centerWeight = 1 - Math.abs(midX - botSway) / (halfW + 4);
      const drop = sag * (0.62 + 0.52 * centerWeight);
      ctx.quadraticCurveTo(midX, yBot + drop, lx, yBot - (i === lobes - 1 ? 2.0 : 0.6));
    }
    // Crisp left vector sweep back to apex
    ctx.bezierCurveTo(
      botSway - halfW * 0.78,
      yBot - (yBot - yTop) * 0.22,
      tipSway - halfW * 0.34,
      yTop + (yBot - yTop) * 0.36,
      tipSway,
      yTop
    );
    ctx.closePath();
  }

  // Helper: draw a crisp 4-point vector diamond sparkle
  function drawSparkleStar(x, y, size, alpha) {
    if (alpha <= 0.02 || size <= 0.2) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.quadraticCurveTo(0, 0, size, 0);
    ctx.quadraticCurveTo(0, 0, 0, size);
    ctx.quadraticCurveTo(0, 0, -size, 0);
    ctx.quadraticCurveTo(0, 0, 0, -size);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawSnowdrift(nowSec, mirrorX) {
    // Clean, flatter layered vector ~17px snowdrift: uneven crest, long slope running inward,
    // shorter slope toward the edge, soft blue shadow fold, tiny subtle sparkles.
    ctx.save();
    if (mirrorX) ctx.scale(-1, 1);

    // 1. Back snowdrift layer (soft cool winter blue)
    ctx.beginPath();
    ctx.moveTo(-136, 1.0);
    ctx.bezierCurveTo(-96, -2.2, -60, -14.2, -24, -17.0);
    ctx.bezierCurveTo(-6, -18.2, 10, -16.4, 25, -14.8);
    ctx.bezierCurveTo(42, -12.6, 52, -4.4, 64, 1.0);
    ctx.closePath();
    ctx.fillStyle = '#9bbadd';
    ctx.fill();

    // 2. Main flat vector snowdrift body (crisp clean cool-white with gentle top-to-bottom tint)
    ctx.beginPath();
    ctx.moveTo(-138, 1.0);
    ctx.bezierCurveTo(-102, -0.4, -74, -7.2, -44, -13.2);
    ctx.bezierCurveTo(-24, -17.0, -8, -15.6, 4, -17.4);
    ctx.bezierCurveTo(18, -18.8, 32, -13.4, 45, -7.6);
    ctx.bezierCurveTo(53, -3.8, 58, -0.8, 64, 1.0);
    ctx.closePath();
    const mainGrad = ctx.createLinearGradient(0, -18, 0, 1.5);
    mainGrad.addColorStop(0, '#edf5fd');
    mainGrad.addColorStop(1, '#c8dcf0');
    ctx.fillStyle = mainGrad;
    ctx.fill();

    // 3. Clean overlapping foreground fold (soft blue-tinted flat vector layer)
    ctx.beginPath();
    ctx.moveTo(-92, 1.0);
    ctx.bezierCurveTo(-66, -2.2, -44, -9.2, -16, -10.2);
    ctx.bezierCurveTo(6, -10.8, 24, -7.4, 48, 1.0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(150, 184, 222, 0.45)';
    ctx.fill();

    // 4. Tiny understated pinprick sparkles
    for (const sp of DRIFT_SPARKLES) {
      const tw = reducedMotion
        ? 0.45
        : Math.pow(0.5 + 0.5 * Math.sin(nowSec * sp.speed + sp.phase), 3);
      if (tw < 0.35) continue;
      ctx.fillStyle = `rgba(255, 255, 255, ${(tw * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function getHopKinematics(hopState, nowSec) {
    if (!hopState.active) return { dy: 0, sx: 1, sy: 1, rot: 0 };
    const t = (nowSec - hopState.start) / hopState.duration;
    if (t >= 1) {
      hopState.active = false;
      return { dy: 0, sx: 1, sy: 1, rot: 0 };
    }
    if (reducedMotion) {
      hopState.active = false;
      return { dy: 0, sx: 1, sy: 1, rot: 0 };
    }
    // Main hop (0..0.68) + soft landing settle bounce (0.68..1.0)
    if (t < 0.68) {
      const u = t / 0.68;
      const arc = Math.sin(u * Math.PI);
      const dy = -15.5 * arc;
      const sx = 1 - 0.1 * arc;
      const sy = 1 + 0.12 * arc;
      const rot = Math.sin(u * Math.PI * 2) * 0.12;
      return { dy, sx, sy, rot };
    } else {
      const u = (t - 0.68) / 0.32;
      const bounce = Math.sin(u * Math.PI);
      const dy = -4.2 * bounce;
      const squash = u < 0.25 ? (1 - u / 0.25) * 0.14 : 0;
      return { dy, sx: 1 + squash, sy: 1 - squash, rot: 0 };
    }
  }

  function drawGift(x, y, w, h, boxColor, lidColor, ribbonColor, glowRgb, hopState, nowSec) {
    const hop = getHopKinematics(hopState, nowSec);
    ctx.save();
    ctx.translate(x, y);

    // Subtle soft ambient glow behind the gift (follows hop)
    const g = ctx.createRadialGradient(0, -h * 0.5 + hop.dy, 2, 0, -h * 0.5 + hop.dy, Math.max(w, h) * 1.15);
    g.addColorStop(0, `rgba(${glowRgb}, 0.22)`);
    g.addColorStop(1, `rgba(${glowRgb}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -h * 0.5 + hop.dy, Math.max(w, h) * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // Apply hop transform around base center
    ctx.translate(0, hop.dy);
    ctx.rotate(hop.rot);
    ctx.scale(hop.sx, hop.sy);

    // Flat crisp gift body
    const bx = -w * 0.5;
    const by = -h;
    ctx.fillStyle = boxColor;
    ctx.beginPath();
    ctx.roundRect(bx, by, w, h, 1.8);
    ctx.fill();

    // Clean flat lid strip
    ctx.fillStyle = lidColor;
    ctx.beginPath();
    ctx.roundRect(bx - 0.8, by - 0.5, w + 1.6, 3.2, 1.2);
    ctx.fill();

    // Crisp flat cross ribbon
    const rw = Math.max(2.2, w * 0.16);
    ctx.fillStyle = ribbonColor;
    ctx.fillRect(-rw * 0.5, by - 0.5, rw, h + 0.5);
    ctx.fillRect(bx, by + h * 0.46 - rw * 0.45, w, rw * 0.9);

    // Clean flat two-loop bow
    ctx.strokeStyle = ribbonColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(-3.0, by - 2.2, 3.0, 1.7, -0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(3.0, by - 2.2, 3.0, 1.7, 0.3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = ribbonColor;
    ctx.beginPath();
    ctx.arc(0, by - 1.3, 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawStar(cx, cy, outerR, innerR, nowSec, flashBoost) {
    ctx.save();
    const pulse = (reducedMotion ? 1 : 0.92 + 0.1 * Math.sin(nowSec * 2.0)) + flashBoost * 0.45;

    // Slight, cozy warm golden glow (brightens briefly when tree is clicked)
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, outerR * 2.4 * pulse);
    glow.addColorStop(0, `rgba(255, 238, 168, ${Math.min(0.95, 0.48 + flashBoost * 0.45).toFixed(3)})`);
    glow.addColorStop(0.45, `rgba(242, 198, 86, ${Math.min(0.6, 0.16 + flashBoost * 0.28).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(242, 198, 86, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR * 2.4 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Clean flat 5-point gold vector star
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI * 0.5 + (i * Math.PI) / 5;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = flashBoost > 0.2 ? '#fff4b8' : '#f4cd60';
    ctx.fill();
    ctx.restore();
  }

  const COLORFUL_BULBS = [
    { core: [255, 130, 136], glow: [255, 76, 86] },
    { core: [255, 232, 148], glow: [255, 198, 72] },
    { core: [130, 236, 172], glow: [68, 214, 128] },
    { core: [148, 206, 255], glow: [82, 168, 255] },
    { core: [255, 246, 216], glow: [255, 212, 130] },
  ];

  function getBulbPalette(idx) {
    if (settings.lights === 'colorful') {
      return COLORFUL_BULBS[idx % COLORFUL_BULBS.length];
    }
    if (settings.lights === 'icy') {
      return { core: [232, 247, 255], glow: [127, 178, 229] };
    }
    // 'warm'
    return { core: [255, 249, 228], glow: [255, 216, 138] };
  }

  function spawnTreeSnowBurst() {
    if (reducedMotion) return;
    // Shed ~30 crisp snow particles from across the 5 branch tiers
    const count = settings.treeSnow === 'none' ? 10 : settings.treeSnow === 'heavy' ? 42 : 30;
    for (let i = 0; i < count; i++) {
      const tier = TREE_TIERS[Math.floor(Math.random() * TREE_TIERS.length)];
      const rx = (Math.random() * 2 - 1) * tier.halfW * 0.92;
      const ry = tier.yBot + (Math.random() - 0.5) * 6;
      shedParticles.push({
        x: rx,
        y: ry,
        vx: (rx >= 0 ? 1 : -1) * (8 + Math.random() * 22) + (Math.random() - 0.5) * 14,
        vy: -(6 + Math.random() * 14),
        r: 1.0 + Math.random() * 1.7,
        alpha: 0.78 + Math.random() * 0.22,
        life: 0,
        maxLife: 1.1 + Math.random() * 0.9,
      });
    }
  }

  function drawChristmasScene(boxRect, boxRadius, nowSec, dt) {
    if (!settings.sceneEnabled) {
      lastSceneTransform = null;
      return;
    }

    const scale = getSceneScale();
    const isLeft = settings.side === 'left';
    const edgeMargin = Math.max(72, boxRadius + 60) * scale;
    const anchorX = isLeft ? boxRect.left + edgeMargin : boxRect.right - edgeMargin;
    const baseY = boxRect.top + 0.5;

    lastSceneTransform = { anchorX, baseY, scale, isLeft };

    // Brief shake when tree is clicked
    let shakeX = 0;
    if (!reducedMotion && nowSec < treeShakeUntil) {
      const p = (nowSec - treeShakeStart) / Math.max(0.01, treeShakeUntil - treeShakeStart);
      const decay = 1 - p;
      shakeX = Math.sin(p * Math.PI * 7) * 4.2 * decay * decay;
    }

    // Brief light flash pulse when tree is clicked
    let flashBoost = 0;
    if (nowSec < lightsFlashUntil) {
      const p = (nowSec - lightsFlashStart) / Math.max(0.01, lightsFlashUntil - lightsFlashStart);
      flashBoost = Math.sin(p * Math.PI) * (1 - p * 0.25);
    }

    // Gentle, calm winter breeze sway + click shake (progressive from bottom to top)
    const swayAtY = (y) => {
      if (reducedMotion) return 0;
      const heightNorm = Math.max(0, Math.min(1, (-y - 18) / 135));
      const wind =
        Math.sin(nowSec * 1.15) * 0.7 +
        Math.sin(nowSec * 2.05 + 1.1) * 0.3;
      return (wind * 2.2 + shakeX) * heightNorm * heightNorm;
    };

    ctx.save();
    ctx.translate(anchorX, baseY);
    ctx.scale(scale, scale);

    // 1. Clean vector ~17px snowdrift (mirrored when placed on left side so long slope faces inward)
    drawSnowdrift(nowSec, isLeft);

    // 2. Flat vector brown tree trunk
    ctx.fillStyle = '#4e301d';
    ctx.beginPath();
    ctx.moveTo(-4.4, -31);
    ctx.lineTo(4.4, -31);
    ctx.lineTo(5.6, -13.5);
    ctx.quadraticCurveTo(0, -12.4, -5.6, -13.5);
    ctx.closePath();
    ctx.fill();

    // 3. Flat, crisp vector Christmas tree: 5 clean dark-green tiers
    const tierGreens = ['#113521', '#133b25', '#16422a', '#19492e', '#1c5033'];
    for (let ti = 0; ti < TREE_TIERS.length; ti++) {
      const tier = TREE_TIERS[ti];
      const tierSway = swayAtY((tier.yTop + tier.yBot) * 0.5);

      if (ti > 0) {
        ctx.save();
        ctx.translate(0, 2.2);
        traceTreeTier(tier, tierSway);
        ctx.fillStyle = 'rgba(4, 14, 9, 0.28)';
        ctx.fill();
        ctx.restore();
      }

      traceTreeTier(tier, tierSway);
      ctx.fillStyle = tierGreens[ti];
      ctx.fill();

      // Snow on the branch edges (controlled by settings.treeSnow: none | light | normal | heavy)
      if (settings.treeSnow !== 'none') {
        const botSway = tierSway * 0.55;
        const step = (tier.halfW * 2) / tier.lobes;
        const thickMul = settings.treeSnow === 'heavy' ? 1.55 : settings.treeSnow === 'light' ? 0.55 : 1.0;

        for (let i = 0; i < tier.lobes; i++) {
          if (settings.treeSnow === 'light' && i % 2 === 1 && i !== tier.lobes - 1) continue;
          const rx = botSway + tier.halfW - i * step;
          const lx = rx - step;
          const midX = (rx + lx) * 0.5;
          const centerWeight = 1 - Math.abs(midX - botSway) / (tier.halfW + 4);
          const drop = tier.sag * (0.62 + 0.52 * centerWeight);

          ctx.beginPath();
          ctx.moveTo(rx - 1.2, tier.yBot - 1.3);
          ctx.quadraticCurveTo(midX, tier.yBot + drop - 2.3 * thickMul, lx + 1.2, tier.yBot - 1.3);
          ctx.quadraticCurveTo(midX, tier.yBot + drop + 1.2 * thickMul, rx - 1.2, tier.yBot - 1.3);
          ctx.closePath();
          ctx.fillStyle = settings.treeSnow === 'heavy' ? '#eef6ff' : '#e4effa';
          ctx.fill();
        }
      }
    }

    // 4. Draped light strings (respecting settings.lights & settings.lightEffect + click flash)
    const totalBulbs = 34;
    for (const swag of LIGHT_GARLANDS) {
      const s1 = swayAtY(swag.y1);
      const s2 = swayAtY(swag.y2);
      const x1 = swag.x1 + s1;
      const x2 = swag.x2 + s2;
      const cx = (x1 + x2) * 0.5;
      const cy = (swag.y1 + swag.y2) * 0.5 + swag.dip;

      ctx.beginPath();
      ctx.moveTo(x1, swag.y1);
      ctx.quadraticCurveTo(cx, cy, x2, swag.y2);
      ctx.strokeStyle = 'rgba(10, 22, 15, 0.5)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      for (const b of swag.bulbs) {
        const bx = b.x + swayAtY(b.y);
        const by = b.y;

        if (settings.lights === 'off' && flashBoost <= 0.05) {
          ctx.fillStyle = 'rgba(130, 145, 160, 0.35)';
          ctx.beginPath();
          ctx.arc(bx, by, 1.15, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        let tw = 0.86;
        if (!reducedMotion) {
          if (settings.lightEffect === 'twinkle') {
            tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(nowSec * b.speed + b.phase));
          } else if (settings.lightEffect === 'running') {
            const wavePos = ((nowSec * 9.5) % totalBulbs + totalBulbs) % totalBulbs;
            let dist = Math.abs(b.idx - wavePos);
            dist = Math.min(dist, totalBulbs - dist);
            tw = 0.22 + 0.78 * Math.exp(-dist * dist * 0.18);
          } else {
            tw = 0.88; // steady
          }
        }
        // Apply brief flash boost when tree is clicked
        const effTw = Math.min(1.45, tw + flashBoost * 0.85);
        const pal = getBulbPalette(b.idx);

        const glowR = (4.6 + flashBoost * 3.8) * (0.8 + 0.28 * Math.min(1.2, effTw));
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, glowR);
        g.addColorStop(0, `rgba(${pal.glow[0]}, ${pal.glow[1]}, ${pal.glow[2]}, ${Math.min(0.92, 0.55 * effTw).toFixed(3)})`);
        g.addColorStop(1, `rgba(${pal.glow[0]}, ${pal.glow[1]}, ${pal.glow[2]}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(${pal.core[0]}, ${pal.core[1]}, ${pal.core[2]}, ${Math.min(1, 0.72 + 0.28 * effTw).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx, by, 1.3 + flashBoost * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Flat crisp ornaments with a slight soft glow
    for (const o of ORNAMENTS) {
      const ox = o.x + swayAtY(o.y);
      const oy = o.y;

      const og = ctx.createRadialGradient(ox, oy, 0.5, ox, oy, o.r * 2.2);
      og.addColorStop(0, o.color + '44');
      og.addColorStop(1, o.color + '00');
      ctx.fillStyle = og;
      ctx.beginPath();
      ctx.arc(ox, oy, o.r * 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.arc(ox, oy, o.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(ox - o.r * 0.3, oy - o.r * 0.3, o.r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Flat glowing gold star at the top
    drawStar(swayAtY(-151) * 1.1, -151, 8.6, 3.7, nowSec, flashBoost);

    // 7. Two flat vector gifts with a slight ambient glow & independent click-hop
    drawGift(-34, -12.5, 18, 14, '#b82f37', '#cc3e46', '#e6be5e', '217, 70, 79', giftHop.left, nowSec);
    drawGift(26, -11.5, 13.5, 11, '#3b6ea8', '#4e84c2', '#e8f1fa', '94, 153, 219', giftHop.right, nowSec);

    // 8. Falling snow particles shaken off the tree on click
    if (shedParticles.length > 0) {
      for (let i = shedParticles.length - 1; i >= 0; i--) {
        const p = shedParticles[i];
        p.life += dt;
        if (p.life >= p.maxLife || p.y > 2) {
          shedParticles.splice(i, 1);
          continue;
        }
        p.vy += 68 * dt; // gentle gravity
        p.vx *= 1 - 1.2 * dt; // air drag
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const fade = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = `rgba(242, 248, 255, ${(p.alpha * fade).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawSnowflakes(dt, nowSec, boxRect, chatRect) {
    ctx.save();
    // Clip snow to the chat pane so it never spills onto sidebars or side panels
    ctx.beginPath();
    ctx.rect(chatRect.left, chatRect.top, chatRect.width, chatRect.height);
    ctx.clip();

    const startX = boxRect.left + 8;
    const endX = boxRect.right - 8;
    const spanW = Math.max(1, endX - startX);

    for (const f of flakes) {
      if (!reducedMotion && dt > 0) {
        f.y += f.vy * dt;
        f.x += (Math.sin(nowSec * f.swayFreq + f.swayPhase) * f.swayAmp + f.driftX) * dt;

        // Wrap horizontally inside chat pane
        if (f.x < chatRect.left - 8) f.x = chatRect.right + 6;
        if (f.x > chatRect.right + 8) f.x = chatRect.left - 6;

        // Check landing on the message box's top edge
        const overBox = f.x >= startX && f.x <= endX;
        let landY = chatRect.bottom + 8;
        if (overBox) {
          const idx = Math.min(
            SNOW_SAMPLES - 1,
            Math.max(0, Math.round(((f.x - startX) / spanW) * (SNOW_SAMPLES - 1)))
          );
          landY = boxRect.top - snowCurrentFront[idx];
        }

        if (f.y >= landY) {
          // Slightly nudge local drift toward its target when a flake lands there
          if (overBox) {
            const idx = Math.min(
              SNOW_SAMPLES - 1,
              Math.max(0, Math.round(((f.x - startX) / spanW) * (SNOW_SAMPLES - 1)))
            );
            if (snowCurrentFront[idx] < snowFrontProfile[idx]) {
              snowCurrentFront[idx] = Math.min(
                snowFrontProfile[idx],
                snowCurrentFront[idx] + 0.04
              );
            }
          }
          // Respawn flake near top of chat pane
          f.x = chatRect.left + Math.random() * chatRect.width;
          f.y = chatRect.top - 4 - Math.random() * 24;
        }
      }

      // Fade flakes gently near the very top of the pane and right past the box
      let alpha = f.baseAlpha;
      const distFromTop = f.y - chatRect.top;
      if (distFromTop < 24) alpha *= Math.max(0, distFromTop / 24);
      if (f.y > boxRect.top + 6) {
        alpha *= Math.max(0, 1 - (f.y - (boxRect.top + 6)) / 32);
      }
      if (alpha <= 0.01) continue;

      // Soft, round snowflake via radial gradient (crisp on high-DPI, no CSS blur)
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.45);
      grad.addColorStop(0, `rgba(240, 246, 252, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(222, 236, 250, ${(alpha * 0.55).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(200, 224, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * 1.45, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // --- Main Animation Loop (30 fps cap, pauses when hidden) ---
  let accumSeconds = reducedMotion ? ACCUM_DURATION_SEC * 0.75 : 0;
  let lastFrameTime = performance.now();
  let rafId = 0;
  let paused = document.hidden;

  function renderFrame(now) {
    rafId = 0;
    if (paused) return;

    const elapsedMs = now - lastFrameTime;
    if (elapsedMs < FRAME_INTERVAL - 1 && !reducedMotion) {
      rafId = requestAnimationFrame(renderFrame);
      return;
    }
    const dt = Math.min(elapsedMs / 1000, 0.12);
    lastFrameTime = now;

    // Refresh composer & chat bounds smoothly (~6 times/sec or on layout changes)
    if (now - lastLayoutCheck > 150) {
      layout = findComposerAndChat();
      lastLayoutCheck = now;
    } else if (layout && layout.boxEl && layout.boxEl.isConnected) {
      // Exact per-frame top-edge tracking when typing/growing composer
      layout.boxRect = layout.boxEl.getBoundingClientRect();
    }

    ctx.clearRect(0, 0, viewW, viewH);

    if (layout && layout.boxRect.width > 120 && layout.boxRect.top > 40) {
      // Advance smooth accumulation over ~2.5 minutes (150s), starting from a natural sculpted dusting (42%)
      if (!reducedMotion) {
        accumSeconds = Math.min(ACCUM_DURATION_SEC, accumSeconds + dt);
      }
      const progress = Math.min(1, accumSeconds / ACCUM_DURATION_SEC);
      const eased = 0.42 + 0.58 * (1 - Math.pow(1 - progress, 1.3));
      for (let i = 0; i < SNOW_SAMPLES; i++) {
        const targetF = snowFrontProfile[i] * eased;
        const targetB = snowBackProfile[i] * eased;
        const targetO = snowOverhangProfile[i] * eased;
        if (snowCurrentFront[i] < targetF) snowCurrentFront[i] = targetF;
        if (snowCurrentBack[i] < targetB) snowCurrentBack[i] = targetB;
        if (snowCurrentOverhang[i] < targetO) snowCurrentOverhang[i] = targetO;
      }

      const nowSec = now / 1000;
      drawCornerFrost(layout.boxRect, layout.boxRadius);
      drawSnowAccumulation(layout.boxRect, layout.boxRadius, nowSec, layout.blockedRanges);
      drawChristmasScene(layout.boxRect, layout.boxRadius, nowSec, dt);
      drawSnowflakes(dt, nowSec, layout.boxRect, layout.chatRect);
    }

    if (!reducedMotion) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function startLoop() {
    if (paused) return;
    lastFrameTime = performance.now();
    if (!rafId) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const onVisibilityChange = () => {
    paused = document.hidden;
    if (paused) {
      stopLoop();
    } else {
      layout = findComposerAndChat();
      startLoop();
    }
  };

  const onResize = () => {
    resizeCanvas();
    layout = findComposerAndChat();
    if (reducedMotion) {
      renderFrame(performance.now());
    }
  };

  const onReducedMotionChange = (e) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      stopLoop();
      accumSeconds = ACCUM_DURATION_SEC * 0.75;
      renderFrame(performance.now());
    } else {
      startLoop();
    }
  };

  // --- Click Interaction (Tree: shed snow + flash lights; Gifts: hop; everything else passes through) ---
  function hitTestScene(clientX, clientY) {
    if (!settings.sceneEnabled || !lastSceneTransform) return null;
    const { anchorX, baseY, scale } = lastSceneTransform;
    const lx = (clientX - anchorX) / scale;
    const ly = (clientY - baseY) / scale;

    // Check left red gift (-34, -12.5, 18x14)
    if (lx >= -46 && lx <= -22 && ly >= -31 && ly <= -9) {
      return 'gift-left';
    }
    // Check right blue gift (26, -11.5, 13.5x11)
    if (lx >= 16 && lx <= 36 && ly >= -27 && ly <= -8) {
      return 'gift-right';
    }
    // Check Christmas tree cone + star (-48..48, -162..-14)
    if (ly >= -162 && ly <= -14) {
      const progress = Math.max(0, Math.min(1, (-ly - 22) / 132));
      const allowedHalfW = 50 * (1 - progress * 0.78) + 6;
      if (Math.abs(lx) <= allowedHalfW) {
        return 'tree';
      }
    }
    return null;
  }

  let pointerDownPos = null;
  const onPointerDown = (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  const onWindowClick = (e) => {
    // Ignore clicks inside our own settings UI
    if (e.target && e.target.closest && e.target.closest('#winter-night-ui-root')) return;
    // Ignore drags / text selection so chat selection is never interrupted
    if (pointerDownPos) {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (dx * dx + dy * dy > 25) return;
    }
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && sel.toString().length > 0) return;

    // Never hijack clicks on real interactive UI buttons/links/inputs underneath
    if (e.target && e.target.closest && e.target.closest('button, a, input, textarea, [contenteditable="true"], [role="button"]')) {
      return;
    }

    const hit = hitTestScene(e.clientX, e.clientY);
    if (!hit) return;

    const nowSec = performance.now() / 1000;
    if (hit === 'tree') {
      treeShakeStart = nowSec;
      treeShakeUntil = nowSec + 0.55;
      lightsFlashStart = nowSec;
      lightsFlashUntil = nowSec + 0.7;
      spawnTreeSnowBurst();
      if (reducedMotion) renderFrame(performance.now());
    } else if (hit === 'gift-left') {
      giftHop.left.active = true;
      giftHop.left.start = nowSec;
    } else if (hit === 'gift-right') {
      giftHop.right.active = true;
      giftHop.right.start = nowSec;
    }
  };

  // --- Persistent Winter Night Settings UI (subtle snowflake button + popover) ---
  const uiRoot = document.createElement('div');
  uiRoot.id = 'winter-night-ui-root';
  Object.assign(uiRoot.style, {
    position: 'fixed',
    right: '14px',
    bottom: '14px',
    zIndex: '2147483645',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: '12px',
    color: '#eef3f9',
    userSelect: 'none',
  });

  const styleTag = document.createElement('style');
  styleTag.id = 'winter-night-ui-styles';
  styleTag.textContent = `
    #wn-toggle-btn {
      width: 30px;
      height: 30px;
      border-radius: 999px;
      border: 1px solid rgba(238, 243, 249, 0.14);
      background: rgba(23, 23, 28, 0.82);
      color: #7fb2e5;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      line-height: 1;
      opacity: 0.65;
      transition: opacity 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
      backdrop-filter: blur(8px);
      padding: 0;
    }
    #wn-toggle-btn:hover, #wn-toggle-btn[aria-expanded="true"] {
      opacity: 1;
      border-color: rgba(127, 178, 229, 0.55);
      transform: scale(1.04);
    }
    #wn-panel {
      position: absolute;
      right: 0;
      bottom: 38px;
      width: 248px;
      background: #111115;
      border: 1px solid rgba(238, 243, 249, 0.14);
      border-radius: 12px;
      padding: 12px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.62);
      display: none;
      flex-direction: column;
      gap: 10px;
    }
    #wn-panel.open {
      display: flex;
    }
    .wn-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      border-bottom: 1px solid rgba(238, 243, 249, 0.08);
    }
    .wn-title {
      font-weight: 600;
      font-size: 12.5px;
      color: #eef3f9;
      letter-spacing: 0.01em;
    }
    .wn-row {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .wn-row-inline {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .wn-label {
      font-size: 11px;
      color: #8f9aa8;
      font-weight: 500;
    }
    .wn-seg {
      display: flex;
      background: #17171c;
      border-radius: 7px;
      padding: 2px;
      gap: 2px;
      border: 1px solid rgba(238, 243, 249, 0.07);
    }
    .wn-seg button {
      flex: 1;
      border: none;
      background: transparent;
      color: #b9c3cf;
      font-size: 11px;
      padding: 4px 5px;
      border-radius: 5px;
      cursor: pointer;
      transition: background 0.12s ease, color 0.12s ease;
      white-space: nowrap;
    }
    .wn-seg button:hover {
      color: #eef3f9;
    }
    .wn-seg button.active {
      background: rgba(127, 178, 229, 0.22);
      color: #eef3f9;
      font-weight: 600;
    }
    .wn-switch {
      position: relative;
      width: 34px;
      height: 18px;
      border-radius: 999px;
      border: 1px solid rgba(238, 243, 249, 0.16);
      background: #17171c;
      cursor: pointer;
      padding: 0;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    .wn-switch[aria-checked="true"] {
      background: #7fb2e5;
      border-color: #7fb2e5;
    }
    .wn-switch::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #eef3f9;
      transition: transform 0.15s ease, background 0.15s ease;
    }
    .wn-switch[aria-checked="true"]::after {
      transform: translateX(16px);
      background: #030304;
    }
  `;
  document.head.appendChild(styleTag);

  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'wn-toggle-btn';
  toggleBtn.type = 'button';
  toggleBtn.title = 'Winter Night settings';
  toggleBtn.setAttribute('aria-expanded', 'false');
  toggleBtn.textContent = '❄';

  const panel = document.createElement('div');
  panel.id = 'wn-panel';

  function buildSegmentedControl(key, label, options) {
    const row = document.createElement('div');
    row.className = 'wn-row';
    const lbl = document.createElement('div');
    lbl.className = 'wn-label';
    lbl.textContent = label;
    const seg = document.createElement('div');
    seg.className = 'wn-seg';

    const btns = [];
    for (const opt of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = opt.label;
      if (settings[key] === opt.value) b.classList.add('active');
      b.addEventListener('click', () => {
        settings[key] = opt.value;
        saveSettings();
        for (const x of btns) x.classList.toggle('active', x.dataset.val === opt.value);
        if (reducedMotion) renderFrame(performance.now());
      });
      b.dataset.val = opt.value;
      btns.push(b);
      seg.appendChild(b);
    }

    row.appendChild(lbl);
    row.appendChild(seg);
    return row;
  }

  // Header + Master Scene Toggle
  const header = document.createElement('div');
  header.className = 'wn-header';
  const title = document.createElement('span');
  title.className = 'wn-title';
  title.textContent = 'Winter Night';
  header.appendChild(title);
  panel.appendChild(header);

  const sceneRow = document.createElement('div');
  sceneRow.className = 'wn-row-inline';
  const sceneLbl = document.createElement('span');
  sceneLbl.className = 'wn-label';
  sceneLbl.style.color = '#eef3f9';
  sceneLbl.style.fontSize = '12px';
  sceneLbl.textContent = 'Christmas scene';
  const sceneSwitch = document.createElement('button');
  sceneSwitch.type = 'button';
  sceneSwitch.className = 'wn-switch';
  sceneSwitch.setAttribute('role', 'switch');
  sceneSwitch.setAttribute('aria-checked', String(settings.sceneEnabled));
  sceneSwitch.addEventListener('click', () => {
    settings.sceneEnabled = !settings.sceneEnabled;
    sceneSwitch.setAttribute('aria-checked', String(settings.sceneEnabled));
    saveSettings();
    if (reducedMotion) renderFrame(performance.now());
  });
  sceneRow.appendChild(sceneLbl);
  sceneRow.appendChild(sceneSwitch);
  panel.appendChild(sceneRow);

  panel.appendChild(
    buildSegmentedControl('lights', 'Lights', [
      { value: 'warm', label: 'Warm' },
      { value: 'colorful', label: 'Color' },
      { value: 'icy', label: 'Icy' },
      { value: 'off', label: 'Off' },
    ])
  );
  panel.appendChild(
    buildSegmentedControl('lightEffect', 'Light effect', [
      { value: 'twinkle', label: 'Twinkle' },
      { value: 'running', label: 'Running' },
      { value: 'steady', label: 'Steady' },
    ])
  );
  panel.appendChild(
    buildSegmentedControl('size', 'Size', [
      { value: 'small', label: 'Small' },
      { value: 'medium', label: 'Medium' },
      { value: 'large', label: 'Large' },
    ])
  );
  panel.appendChild(
    buildSegmentedControl('side', 'Side', [
      { value: 'left', label: 'Left' },
      { value: 'right', label: 'Right' },
    ])
  );
  panel.appendChild(
    buildSegmentedControl('treeSnow', 'Snow on tree', [
      { value: 'none', label: 'None' },
      { value: 'light', label: 'Light' },
      { value: 'normal', label: 'Normal' },
      { value: 'heavy', label: 'Heavy' },
    ])
  );

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = panel.classList.toggle('open');
    toggleBtn.setAttribute('aria-expanded', String(isOpen));
  });

  const onOutsideSettingsClick = (e) => {
    if (panel.classList.contains('open') && !uiRoot.contains(e.target)) {
      panel.classList.remove('open');
      toggleBtn.setAttribute('aria-expanded', 'false');
    }
  };

  uiRoot.appendChild(panel);
  uiRoot.appendChild(toggleBtn);
  document.documentElement.appendChild(uiRoot);

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('resize', onResize);
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('click', onWindowClick, false);
  document.addEventListener('pointerdown', onOutsideSettingsClick, false);
  if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
    reducedMotionQuery.addEventListener('change', onReducedMotionChange);
  }

  // Kick off immediately
  startLoop();

  // Register cleanup hook for hot-reload / undo
  window.__winterNightCleanup = () => {
    stopLoop();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('click', onWindowClick, false);
    document.removeEventListener('pointerdown', onOutsideSettingsClick, false);
    if (reducedMotionQuery && reducedMotionQuery.removeEventListener) {
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
    }
    restoreScrollPadding();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    if (uiRoot.parentNode) uiRoot.parentNode.removeChild(uiRoot);
    if (styleTag.parentNode) styleTag.parentNode.removeChild(styleTag);
    delete window.__winterNightCleanup;
  };
})();
