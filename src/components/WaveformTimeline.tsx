import React, { useEffect, useRef, useState } from 'react';
import { TrackAnalysis } from '../audio/types';

interface WaveformTimelineProps {
  analysis: TrackAnalysis | null;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  isBypassed: boolean;
  estimatedGainRatio: number;
  loopRegion: { start: number; end: number } | null;
  onSeek: (time: number) => void;
  onSetLoopRegion: (region: { start: number; end: number } | null) => void;
}

function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0';
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export const WaveformTimeline: React.FC<WaveformTimelineProps> = ({
  analysis,
  currentTime,
  duration,
  isBypassed,
  estimatedGainRatio,
  loopRegion,
  onSeek,
  onSetLoopRegion,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const isSelectingLoopRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = container.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width));
    const height = Math.max(108, Math.floor(rect.height));

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Background grid
    ctx.fillStyle = '#0B0E15';
    ctx.fillRect(0, 0, width, height);

    const midY = height / 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Vertical time ticks
    if (duration > 0) {
      const tickCount = 8;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.font = '10px "JetBrains Mono", monospace';
      for (let i = 1; i < tickCount; i++) {
        const x = (i / tickCount) * width;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
        ctx.fillText(formatTimecode((i / tickCount) * duration), x + 4, 12);
      }
    }

    // Loop region highlight
    if (loopRegion && duration > 0) {
      const x1 = (loopRegion.start / duration) * width;
      const x2 = (loopRegion.end / duration) * width;
      ctx.fillStyle = 'rgba(6, 182, 212, 0.12)';
      ctx.fillRect(x1, 0, Math.max(2, x2 - x1), height);
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.65)';
      ctx.beginPath();
      ctx.moveTo(x1, 0);
      ctx.lineTo(x1, height);
      ctx.moveTo(x2, 0);
      ctx.lineTo(x2, height);
      ctx.stroke();
    }

    if (analysis) {
      const wfL = analysis.waveformL;
      const wfR = analysis.waveformR;
      const len = wfL.length;
      const barWidth = width / len;
      const halfH = height * 0.42;
      const playRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
      const playX = playRatio * width;

      for (let i = 0; i < len; i++) {
        const x = i * barWidth;
        const rawL = Math.min(1, wfL[i]);
        const rawR = Math.min(1, wfR[i]);

        // Mastered envelope preview (soft-limited visual estimate)
        const mastL = isBypassed ? rawL : Math.min(0.96, Math.tanh(rawL * estimatedGainRatio * 0.85) / Math.tanh(0.85));
        const mastR = isBypassed ? rawR : Math.min(0.96, Math.tanh(rawR * estimatedGainRatio * 0.85) / Math.tanh(0.85));

        const played = x <= playX;

        // Draw mastered outer silhouette
        if (!isBypassed) {
          ctx.fillStyle = played ? 'rgba(245, 158, 11, 0.34)' : 'rgba(245, 158, 11, 0.18)';
          const hTop = Math.max(1, mastL * halfH);
          const hBot = Math.max(1, mastR * halfH);
          ctx.fillRect(x, midY - hTop, Math.max(1, barWidth - 0.5), hTop + hBot);
        }

        // Draw original inner waveform
        ctx.fillStyle = played
          ? isBypassed
            ? 'rgba(6, 182, 212, 0.8)'
            : 'rgba(245, 158, 11, 0.92)'
          : 'rgba(148, 163, 184, 0.45)';
        const rTop = Math.max(1, rawL * halfH);
        const rBot = Math.max(1, rawR * halfH);
        ctx.fillRect(x, midY - rTop, Math.max(1, barWidth - 0.5), rTop + rBot);
      }

      // Playhead
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(playX, 0);
      ctx.lineTo(playX, height);
      ctx.stroke();

      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(playX - 5, 0);
      ctx.lineTo(playX + 5, 0);
      ctx.lineTo(playX, 7);
      ctx.closePath();
      ctx.fill();
    }

    // Hover crosshair
    if (hoverX !== null && duration > 0) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.3)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverX, 0);
      ctx.lineTo(hoverX, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [analysis, currentTime, duration, isBypassed, estimatedGainRatio, loopRegion, hoverX]);

  const xToTime = (clientX: number): number => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || duration <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!analysis || duration <= 0) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    dragStartXRef.current = x;
    isSelectingLoopRef.current = e.shiftKey;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (!e.shiftKey) {
      onSeek(xToTime(e.clientX));
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    setHoverX(x);
    if (duration > 0) {
      setHoverTime((x / rect.width) * duration);
    }

    if (dragStartXRef.current !== null && duration > 0) {
      if (isSelectingLoopRef.current) {
        const t1 = (dragStartXRef.current / rect.width) * duration;
        const t2 = (x / rect.width) * duration;
        const start = Math.min(t1, t2);
        const end = Math.max(t1, t2);
        if (end - start > 0.25) {
          onSetLoopRegion({ start, end });
        }
      } else {
        onSeek((x / rect.width) * duration);
      }
    }
  };

  const handlePointerUp = () => {
    dragStartXRef.current = null;
    isSelectingLoopRef.current = false;
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <div className="flex items-center gap-3 font-mono">
          <span className="text-slate-100 font-semibold">{formatTimecode(currentTime)}</span>
          <span className="text-slate-600">/</span>
          <span>{formatTimecode(duration)}</span>
          {loopRegion && (
            <>
              <span className="text-slate-600">·</span>
              <span className="text-cyan-400">
                Loop {formatTimecode(loopRegion.start)}–{formatTimecode(loopRegion.end)}
              </span>
              <button
                type="button"
                onClick={() => onSetLoopRegion(null)}
                className="text-slate-400 hover:text-slate-200 underline underline-offset-2 cursor-pointer"
              >
                Clear
              </button>
            </>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400">
          <span>Click to seek · Shift+Drag to loop</span>
          {hoverTime !== null && (
            <span className="font-mono text-slate-300 w-16 text-right">{formatTimecode(hoverTime)}</span>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoverX(null);
          setHoverTime(null);
          dragStartXRef.current = null;
        }}
        className="relative h-28 w-full rounded border border-slate-800 bg-[#0B0E15] overflow-hidden cursor-crosshair select-none"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>
    </div>
  );
};
