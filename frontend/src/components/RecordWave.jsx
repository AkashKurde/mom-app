/**
 * Simple recording indicator: animated bars to suggest live audio level.
 * Purely cosmetic (no AnalyserNode for MVP).
 */
import { useEffect, useRef } from 'react';

export function RecordWave({ active, className = '' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const bars = 12;
    let frame = 0;
    let raf;

    let dpr = 1;
    let w = 0;
    let h = 0;

    const draw = () => {
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (cw !== w || ch !== h) {
        w = cw;
        h = ch;
        dpr = window.devicePixelRatio || 1;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.scale(dpr, dpr);
      }
      ctx.clearRect(0, 0, w, h);

      if (!active) {
        frame = 0;
        raf = requestAnimationFrame(draw);
        return;
      }

      const barW = Math.max(2, (w / bars) * 0.4);
      const gap = w / bars;
      const centerY = h / 2;

      for (let i = 0; i < bars; i++) {
        const t = (frame * 0.05 + i * 0.3) % (Math.PI * 2);
        const height = centerY * (0.3 + 0.7 * Math.abs(Math.sin(t)));
        const x = gap * i + (gap - barW) / 2;
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(x, centerY - height / 2, barW, height);
      }
      frame++;
      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(raf);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{
        width: '100%',
        height: 32,
        maxWidth: 200,
        display: 'block',
      }}
      aria-hidden
    />
  );
}
