import React, { useEffect, useRef, useState } from 'react';
import { EqBandParams, MasteringParams } from '../audio/types';

interface SpectrumEqCanvasProps {
  params: MasteringParams;
  isBypassed: boolean;
  sampleRate: number;
  preAnalyser?: AnalyserNode;
  postAnalyser?: AnalyserNode;
  isPlaying: boolean;
  selectedBandId: string | null;
  onSelectBand: (bandId: string | null) => void;
  onUpdateBand: (bandId: string, patch: Partial<EqBandParams>) => void;
}

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_DB = -12;
const MAX_DB = 12;

function freqToX(freq: number, width: number): number {
  const clamped = Math.max(MIN_FREQ, Math.min(MAX_FREQ, freq));
  return (Math.log10(clamped / MIN_FREQ) / Math.log10(MAX_FREQ / MIN_FREQ)) * width;
}

function xToFreq(x: number, width: number): number {
  const ratio = Math.max(0, Math.min(1, x / width));
  return MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, ratio);
}

function dbToY(db: number, height: number): number {
  const ratio = (MAX_DB - db) / (MAX_DB - MIN_DB);
  return ratio * height;
}

function yToDb(y: number, height: number): number {
  const ratio = Math.max(0, Math.min(1, y / height));
  return MAX_DB - ratio * (MAX_DB - MIN_DB);
}

/**
 * Evaluate exact biquad magnitude response in dB at frequency f.
 */
function biquadMagDb(
  type: BiquadFilterType,
  fc: number,
  gainDb: number,
  q: number,
  f: number,
  fs: number
): number {
  if (type === 'peaking' && Math.abs(gainDb) < 0.01) return 0;
  if ((type === 'lowshelf' || type === 'highshelf') && Math.abs(gainDb) < 0.01) return 0;

  const w0 = (2 * Math.PI * Math.min(fc, fs * 0.48)) / fs;
  const w = (2 * Math.PI * Math.min(f, fs * 0.49)) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.1, q));
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = -2 * cosW0, a2 = 1 - alpha;

  if (type === 'highpass') {
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
    a0 = 1 + alpha;
  } else if (type === 'peaking') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (type === 'lowshelf') {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + sqA);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - sqA);
    a0 = A + 1 + (A - 1) * cosW0 + sqA;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - sqA;
  } else if (type === 'highshelf') {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + sqA);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - sqA);
    a0 = A + 1 - (A - 1) * cosW0 + sqA;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - sqA;
  }

  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = b0 + b1 * cosW + b2 * cos2W;
  const numIm = -b1 * sinW - b2 * sin2W;
  const denRe = a0 + a1 * cosW + a2 * cos2W;
  const denIm = -a1 * sinW - a2 * sin2W;

  const magSq = (numRe * numRe + numIm * numIm) / Math.max(1e-12, denRe * denRe + denIm * denIm);
  return 10 * Math.log10(Math.max(1e-12, magSq));
}

export const SpectrumEqCanvas: React.FC<SpectrumEqCanvasProps> = ({
  params,
  isBypassed,
  sampleRate,
  preAnalyser,
  postAnalyser,
  isPlaying,
  selectedBandId,
  onSelectBand,
  onUpdateBand,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingBandRef = useRef<string | null>(null);
  const [cursorReadout, setCursorReadout] = useState<{ freq: number; db: number } | null>(null);

  const paramsRef = useRef(params);
  paramsRef.current = params;
  const isBypassedRef = useRef(isBypassed);
  isBypassedRef.current = isBypassed;
  const selectedBandRef = useRef(selectedBandId);
  selectedBandRef.current = selectedBandId;

  useEffect(() => {
    let rafId = 0;
    const preBins = preAnalyser ? new Uint8Array(preAnalyser.frequencyBinCount) : null;
    const postBins = postAnalyser ? new Uint8Array(postAnalyser.frequencyBinCount) : null;

    const draw = () => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const dpr = window.devicePixelRatio || 1;
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(220, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Base surface
      ctx.fillStyle = '#0B0E15';
      ctx.fillRect(0, 0, width, height);

      // Frequency grid lines
      const freqTicks = [30, 60, 100, 200, 500, 1000, 2000, 5000, 10000, 16000];
      ctx.font = '10px "JetBrains Mono", monospace';
      freqTicks.forEach((f) => {
        const x = freqToX(f, width);
        ctx.strokeStyle = f === 100 || f === 1000 || f === 10000 ? 'rgba(148,163,184,0.16)' : 'rgba(148,163,184,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();

        const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
        ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
        ctx.fillText(label, x + 3, height - 6);
      });

      // dB horizontal lines
      [-9, -6, -3, 0, 3, 6, 9].forEach((db) => {
        const y = dbToY(db, height);
        ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        if (db !== 0 && db % 6 === 0) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
          ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 6, y - 3);
        }
      });

      // Live FFT Spectrum Curves (Pre & Post)
      const drawSpectrum = (
        analyser: AnalyserNode,
        bins: Uint8Array,
        strokeColor: string,
        fillColor: string | null
      ) => {
        analyser.getByteFrequencyData(bins as Uint8Array<ArrayBuffer>);
        const binCount = bins.length;
        const nyquist = sampleRate / 2;

        ctx.beginPath();
        const steps = 160;
        for (let i = 0; i <= steps; i++) {
          const x = (i / steps) * width;
          const f = xToFreq(x, width);
          const binIdx = Math.min(binCount - 1, Math.max(1, Math.round((f / nyquist) * binCount)));
          // Average adjacent bins in higher frequencies for smooth visual tilt
          const spread = Math.max(1, Math.floor(binIdx * 0.08));
          let sum = 0;
          let count = 0;
          for (let b = Math.max(0, binIdx - spread); b <= Math.min(binCount - 1, binIdx + spread); b++) {
            sum += bins[b];
            count++;
          }
          const avg = sum / Math.max(1, count);
          const norm = avg / 255;
          const y = height - norm * (height * 0.88);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        if (fillColor) {
          ctx.lineTo(width, height);
          ctx.lineTo(0, height);
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }
      };

      if (preAnalyser && preBins && isPlaying) {
        drawSpectrum(preAnalyser, preBins, 'rgba(148, 163, 184, 0.35)', null);
      }
      if (postAnalyser && postBins && isPlaying) {
        drawSpectrum(
          postAnalyser,
          postBins,
          isBypassedRef.current ? 'rgba(6, 182, 212, 0.7)' : 'rgba(6, 182, 212, 0.85)',
          'rgba(6, 182, 212, 0.11)'
        );
      }

      // Composite EQ Response Curve
      const currentParams = paramsRef.current;
      const bypassed = isBypassedRef.current;
      const curveSamples = 200;

      ctx.beginPath();
      for (let i = 0; i <= curveSamples; i++) {
        const x = (i / curveSamples) * width;
        const f = xToFreq(x, width);
        let totalDb = 0;

        if (!bypassed) {
          if (currentParams.hpfEnabled) {
            totalDb += biquadMagDb('highpass', currentParams.hpfFreq, 0, 0.7071, f, sampleRate);
          }
          if (currentParams.eqEnabled) {
            for (const band of currentParams.eqBands) {
              if (band.enabled) {
                totalDb += biquadMagDb(band.type, band.frequency, band.gain, band.q, f, sampleRate);
              }
            }
          }
        }

        const clampedDb = Math.max(MIN_DB, Math.min(MAX_DB, totalDb));
        const y = dbToY(clampedDb, height);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }

      ctx.strokeStyle = bypassed ? 'rgba(148, 163, 184, 0.4)' : '#F59E0B';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Subtle fill relative to 0 dB center line
      const zeroY = dbToY(0, height);
      ctx.lineTo(width, zeroY);
      ctx.lineTo(0, zeroY);
      ctx.closePath();
      ctx.fillStyle = bypassed ? 'rgba(148, 163, 184, 0.04)' : 'rgba(245, 158, 11, 0.08)';
      ctx.fill();

      // EQ Band Control Handles
      currentParams.eqBands.forEach((band, index) => {
        const bx = freqToX(band.frequency, width);
        const by = dbToY(band.gain, height);
        const isSelected = selectedBandRef.current === band.id;
        const active = currentParams.eqEnabled && band.enabled && !bypassed;

        // Stem line to 0 dB
        ctx.strokeStyle = active ? 'rgba(245, 158, 11, 0.35)' : 'rgba(148, 163, 184, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, zeroY);
        ctx.lineTo(bx, by);
        ctx.stroke();

        // Node circle
        ctx.beginPath();
        ctx.arc(bx, by, isSelected ? 7.5 : 6, 0, Math.PI * 2);
        ctx.fillStyle = active ? (isSelected ? '#FDE68A' : '#F59E0B') : '#334155';
        ctx.fill();
        ctx.lineWidth = isSelected ? 2 : 1.5;
        ctx.strokeStyle = '#080A0F';
        ctx.stroke();

        // Index number inside or beside node
        ctx.fillStyle = active ? '#080A0F' : '#CBD5E1';
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(index + 1), bx, by + 0.5);
      });

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.restore();

      if (isPlaying) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [preAnalyser, postAnalyser, sampleRate, isPlaying, params, isBypassed, selectedBandId]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Find nearest EQ band within 18px
    let nearestId: string | null = null;
    let bestDist = 20;
    for (const band of params.eqBands) {
      const bx = freqToX(band.frequency, rect.width);
      const by = dbToY(band.gain, rect.height);
      const dist = Math.hypot(x - bx, y - by);
      if (dist < bestDist) {
        bestDist = dist;
        nearestId = band.id;
      }
    }

    if (nearestId) {
      draggingBandRef.current = nearestId;
      onSelectBand(nearestId);
      e.currentTarget.setPointerCapture(e.pointerId);
    } else {
      onSelectBand(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    const freq = Math.round(xToFreq(x, rect.width));
    const db = Number(yToDb(y, rect.height).toFixed(1));
    setCursorReadout({ freq, db });

    if (draggingBandRef.current) {
      const bandId = draggingBandRef.current;
      const clampedFreq = Math.max(25, Math.min(18000, freq));
      const clampedDb = Math.max(-12, Math.min(12, db));
      onUpdateBand(bandId, { frequency: clampedFreq, gain: clampedDb, enabled: true });
    }
  };

  const handlePointerUp = () => {
    draggingBandRef.current = null;
  };

  return (
    <div className="relative">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setCursorReadout(null);
          draggingBandRef.current = null;
        }}
        className="relative h-64 w-full rounded border border-slate-800 bg-[#0B0E15] overflow-hidden cursor-crosshair select-none"
      >
        <canvas ref={canvasRef} className="block w-full h-full" />

        {/* Corner HUD legend & probe readout */}
        <div className="pointer-events-none absolute top-2.5 right-3 flex items-center gap-4 text-[11px] font-mono">
          <span className="text-slate-400">
            Pre <span className="inline-block w-3 h-0.5 bg-slate-400/50 align-middle ml-1" />
          </span>
          <span className="text-cyan-400">
            Post <span className="inline-block w-3 h-0.5 bg-cyan-400 align-middle ml-1" />
          </span>
          <span className="text-amber-400">
            EQ Curve <span className="inline-block w-3 h-0.5 bg-amber-400 align-middle ml-1" />
          </span>
          {cursorReadout && (
            <span className="bg-[#080A0F]/90 border border-slate-800 px-2 py-0.5 rounded text-slate-200">
              {cursorReadout.freq >= 1000
                ? `${(cursorReadout.freq / 1000).toFixed(2)} kHz`
                : `${cursorReadout.freq} Hz`}{' '}
              · {cursorReadout.db >= 0 ? '+' : ''}
              {cursorReadout.db.toFixed(1)} dB
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
