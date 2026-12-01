import React, { useEffect, useRef, useState } from 'react';

interface PhaseScopeProps {
  analyserL?: AnalyserNode;
  analyserR?: AnalyserNode;
  isPlaying: boolean;
  staticCorrelation: number;
}

export const PhaseScope: React.FC<PhaseScopeProps> = ({
  analyserL,
  analyserR,
  isPlaying,
  staticCorrelation,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [liveCorrelation, setLiveCorrelation] = useState(staticCorrelation);

  useEffect(() => {
    setLiveCorrelation(staticCorrelation);
  }, [staticCorrelation]);

  useEffect(() => {
    let rafId = 0;
    const bufL = analyserL ? new Float32Array(analyserL.fftSize) : null;
    const bufR = analyserR ? new Float32Array(analyserR.fftSize) : null;
    let frameCounter = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const dpr = window.devicePixelRatio || 1;
      const size = 148;
      if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Phosphor persistence decay
      ctx.fillStyle = 'rgba(11, 14, 21, 0.35)';
      ctx.fillRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const r = size * 0.42;

      // Reticle circle & M/S axes
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy + r);
      ctx.moveTo(cx - r, cy);
      ctx.lineTo(cx + r, cy);
      ctx.stroke();

      // L / R diagonal axes
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.707, cy - r * 0.707);
      ctx.lineTo(cx + r * 0.707, cy + r * 0.707);
      ctx.moveTo(cx + r * 0.707, cy - r * 0.707);
      ctx.lineTo(cx - r * 0.707, cy + r * 0.707);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText('M', cx - 3, 11);
      ctx.fillText('L', 10, 14);
      ctx.fillText('R', size - 16, 14);

      if (analyserL && analyserR && bufL && bufR && isPlaying) {
        analyserL.getFloatTimeDomainData(bufL);
        analyserR.getFloatTimeDomainData(bufR);

        let sumLR = 0;
        let sumL2 = 0;
        let sumR2 = 0;

        ctx.fillStyle = 'rgba(6, 182, 212, 0.78)';
        for (let i = 0; i < bufL.length; i += 2) {
          const l = bufL[i];
          const rVal = bufR[i];
          sumLR += l * rVal;
          sumL2 += l * l;
          sumR2 += rVal * rVal;

          // Rotated 45° goniometer projection: x = (R - L)/sqrt(2), y = -(L + R)/sqrt(2)
          const side = (rVal - l) * 0.7071;
          const mid = (l + rVal) * 0.7071;
          const px = cx + Math.max(-1, Math.min(1, side)) * r;
          const py = cy - Math.max(-1, Math.min(1, mid)) * r;
          ctx.fillRect(px, py, 1.5, 1.5);
        }

        frameCounter++;
        if (frameCounter % 6 === 0) {
          const denom = Math.sqrt(sumL2 * sumR2);
          const corr = denom > 1e-8 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1;
          setLiveCorrelation(corr);
        }
      }

      ctx.restore();
      if (isPlaying) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [analyserL, analyserR, isPlaying]);

  const corrPercent = ((liveCorrelation + 1) / 2) * 100;
  const corrStatus =
    liveCorrelation < 0 ? 'Phase Risk' : liveCorrelation < 0.25 ? 'Wide' : 'Phase Coherent';

  return (
    <div className="flex flex-col items-center gap-2.5">
      <div className="relative rounded border border-slate-800 bg-[#0B0E15] p-1">
        <canvas ref={canvasRef} className="block w-[148px] h-[148px]" />
      </div>

      {/* Correlation Bar */}
      <div className="w-full space-y-1">
        <div className="flex items-center justify-between text-[11px] font-mono">
          <span className="text-slate-400">Corr</span>
          <span
            className={
              liveCorrelation < 0
                ? 'text-rose-400'
                : liveCorrelation < 0.25
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }
          >
            {liveCorrelation >= 0 ? '+' : ''}
            {liveCorrelation.toFixed(2)} · {corrStatus}
          </span>
        </div>
        <div className="relative h-1.5 w-full rounded-sm bg-slate-800 overflow-hidden">
          <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-500/60" />
          <div
            className="absolute top-0 bottom-0 w-2 -ml-1 rounded-sm bg-cyan-400 transition-transform duration-100"
            style={{ left: `${corrPercent}%` }}
          />
        </div>
        <div className="flex justify-between text-[9px] font-mono text-slate-500">
          <span>-1.0</span>
          <span>0</span>
          <span>+1.0</span>
        </div>
      </div>
    </div>
  );
};
