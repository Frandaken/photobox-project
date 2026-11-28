import React, { useEffect, useRef } from "react";

const TARGET_FRAME_MS = 56; // ~18 FPS: smooth slow drift with minimal GPU/CPU load
const BUBBLE_COUNT = 16;

// Single quiet tonal palette close to --booth-canvas (#13151F) / --booth-border (#2D334A)
const BUBBLE_TONE = {
  fill: "rgba(45, 51, 74, 0.2)",
  stroke: "rgba(65, 73, 104, 0.26)",
  glint: "rgba(96, 106, 144, 0.18)",
};

/**
 * Pre-renders the bubble once onto a tiny offscreen canvas so the draw
 * loop only performs fast drawImage blits (zero gradients/shadows per frame).
 */
function createBubbleSprite() {
  const size = 64;
  const half = size / 2;
  const radius = half - 2;

  const offscreen = document.createElement("canvas");
  offscreen.width = size;
  offscreen.height = size;
  const octx = offscreen.getContext("2d");
  if (!octx) return offscreen;

  // Barely-there tonal interior close to the canvas background
  octx.beginPath();
  octx.arc(half, half, radius, 0, Math.PI * 2);
  octx.fillStyle = BUBBLE_TONE.fill;
  octx.fill();

  // Whisper-quiet rim
  octx.lineWidth = 1.25;
  octx.strokeStyle = BUBBLE_TONE.stroke;
  octx.stroke();

  // Soft tonal highlight arc
  octx.beginPath();
  octx.arc(half, half, radius - 5, Math.PI * 1.15, Math.PI * 1.45);
  octx.lineWidth = 1.5;
  octx.lineCap = "round";
  octx.strokeStyle = BUBBLE_TONE.glint;
  octx.stroke();

  return offscreen;
}

function createBubbles(width, height) {
  const safeW = Math.max(width, 320);
  const safeH = Math.max(height, 320);
  const items = [];

  for (let i = 0; i < BUBBLE_COUNT; i++) {
    const r = 10 + ((i * 7) % 24); // 10px..33px radius
    items.push({
      x: ((i + 0.35 + ((i * 19) % 10) * 0.04) / BUBBLE_COUNT) * safeW,
      y: (((i * 37) % 100) / 100) * safeH,
      r,
      vy: 9 + (i % 5) * 3.2, // slow upward drift (px/sec)
      swayAmp: 6 + (i % 4) * 3,
      swayFreq: 0.25 + (i % 5) * 0.08,
      phase: i * 1.37,
    });
  }
  return items;
}

/**
 * Low-frequency Canvas bubble backdrop for the idle screen.
 * - Throttled to ~18 FPS and 1x pixel ratio to keep slow-hardware GPU overhead minimal
 * - Pauses automatically when tab is hidden
 * - Renders a single static frame with zero animation loop when prefers-reduced-motion is enabled
 */
export default function IdleBubblesCanvas() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const sprite = createBubbleSprite();
    const mediaQuery =
      typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    let reducedMotion = Boolean(mediaQuery?.matches);
    let width = 0;
    let height = 0;
    let bubbles = [];
    let rafId = null;
    let lastDrawTime = 0;
    let elapsedSec = 0;
    let resizeTimer = null;

    const drawFrame = () => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const swayX = reducedMotion
          ? 0
          : Math.sin(elapsedSec * b.swayFreq + b.phase) * b.swayAmp;
        const drawX = b.x + swayX - b.r;
        const drawY = b.y - b.r;
        const d = b.r * 2;
        ctx.drawImage(sprite, drawX, drawY, d, d);
      }
    };

    const syncSize = () => {
      const parent = canvas.parentElement;
      const nextW = Math.max(1, Math.floor(parent?.clientWidth || window.innerWidth));
      const nextH = Math.max(1, Math.floor(parent?.clientHeight || window.innerHeight));
      if (nextW === width && nextH === height) return;

      width = nextW;
      height = nextH;
      // Cap at 1x CSS resolution for minimal fill-rate overhead on low-end GPUs
      canvas.width = width;
      canvas.height = height;

      if (bubbles.length === 0) {
        bubbles = createBubbles(width, height);
      } else {
        for (let i = 0; i < bubbles.length; i++) {
          if (bubbles[i].x > width + bubbles[i].r) {
            bubbles[i].x = bubbles[i].x % width;
          }
          if (bubbles[i].y > height + bubbles[i].r) {
            bubbles[i].y = bubbles[i].y % height;
          }
        }
      }

      drawFrame();
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now) => {
      rafId = null;
      if (reducedMotion || document.hidden) return;

      if (!lastDrawTime) {
        lastDrawTime = now;
      }
      const deltaMs = now - lastDrawTime;

      if (deltaMs >= TARGET_FRAME_MS) {
        const dt = Math.min(deltaMs, 250) / 1000;
        lastDrawTime = now;
        elapsedSec += dt;

        for (let i = 0; i < bubbles.length; i++) {
          const b = bubbles[i];
          b.y -= b.vy * dt;
          if (b.y < -b.r - 8) {
            b.y = height + b.r + 8;
            b.x = ((b.x + width * 0.27) % width);
          }
        }
        drawFrame();
      }

      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      stopLoop();
      drawFrame();
      if (reducedMotion || document.hidden) return;
      lastDrawTime = 0;
      rafId = requestAnimationFrame(tick);
    };

    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        syncSize();
      }, 150);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleMotionChange = (e) => {
      reducedMotion = Boolean(e.matches);
      startLoop();
    };

    syncSize();
    startLoop();

    window.addEventListener("resize", handleResize, { passive: true });
    document.addEventListener("visibilitychange", handleVisibility);
    if (mediaQuery) {
      if (mediaQuery.addEventListener) {
        mediaQuery.addEventListener("change", handleMotionChange);
      } else if (mediaQuery.addListener) {
        mediaQuery.addListener(handleMotionChange);
      }
    }

    return () => {
      stopLoop();
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (mediaQuery) {
        if (mediaQuery.removeEventListener) {
          mediaQuery.removeEventListener("change", handleMotionChange);
        } else if (mediaQuery.removeListener) {
          mediaQuery.removeListener(handleMotionChange);
        }
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={canvasStyle}
    />
  );
}

const canvasStyle = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  pointerEvents: "none",
  zIndex: 0,
};
