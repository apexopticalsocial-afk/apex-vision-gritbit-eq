import React, { useEffect, useRef, useState } from 'react';
import { MasteringGraphHandle } from '../audio/dspGraph';

interface LoudnessMeterPanelProps {
  graphRef: React.MutableRefObject<MasteringGraphHandle | null>;
  isPlaying: boolean;
  targetLufs: number;
  ceilingDb: number;
  estimatedMasteredLufs: number;
  inputLufs: number;
  inputTruePeak: number;
  isBypassed: boolean;
}

interface MeterSnapshot {
  momentaryLufs: number;
  shortTermLufs: number;
  peakLDb: number;
  peakRDb: number;
  gainReductionDb: number;
}

function lufsToPercent(lufs: number): number {
  // Map -48 LUFS .. 0 LUFS -> 0% .. 100%
  return Math.max(0, Math.min(100, ((lufs + 48) / 48) * 100));
}

function dbToPercent(db: number): number {
  return Math.max(0, Math.min(100, ((db + 48) / 48) * 100));
}

export const LoudnessMeterPanel: React.FC<LoudnessMeterPanelProps> = ({
  graphRef,
  isPlaying,
  targetLufs,
  ceilingDb,
  estimatedMasteredLufs,
  inputLufs,
  inputTruePeak,
  isBypassed,
}) => {
  const [meters, setMeters] = useState<MeterSnapshot>({
    momentaryLufs: -48,
    shortTermLufs: -48,
    peakLDb: -48,
    peakRDb: -48,
    gainReductionDb: 0,
  });

  const shortTermRingRef = useRef<number[]>([]);
  const peakHoldRef = useRef<{ l: number; r: number }>({ l: -48, r: -48 });

  useEffect(() => {
    if (!isPlaying) {
      setMeters({
        momentaryLufs: -48,
        shortTermLufs: -48,
        peakLDb: -48,
        peakRDb: -48,
        gainReductionDb: 0,
      });
      shortTermRingRef.current = [];
      peakHoldRef.current = { l: -48, r: -48 };
      return;
    }

    let rafId = 0;
    let bufL: Float32Array<ArrayBuffer> | null = null;
    let bufR: Float32Array<ArrayBuffer> | null = null;
    let kBufL: Float32Array<ArrayBuffer> | null = null;
    let kBufR: Float32Array<ArrayBuffer> | null = null;
    let frame = 0;

    const tick = () => {
      const g = graphRef.current;
      if (g && g.postAnalyserL && g.postAnalyserR && g.kWeightedAnalyserL && g.kWeightedAnalyserR) {
        if (!bufL || bufL.length !== g.postAnalyserL.fftSize) {
          bufL = new Float32Array(g.postAnalyserL.fftSize);
          bufR = new Float32Array(g.postAnalyserR.fftSize);
          kBufL = new Float32Array(g.kWeightedAnalyserL.fftSize);
          kBufR = new Float32Array(g.kWeightedAnalyserR.fftSize);
        }

        g.postAnalyserL.getFloatTimeDomainData(bufL);
        g.postAnalyserR.getFloatTimeDomainData(bufR!);
        g.kWeightedAnalyserL.getFloatTimeDomainData(kBufL!);
        g.kWeightedAnalyserR.getFloatTimeDomainData(kBufR!);

        let maxL = 0;
        let maxR = 0;
        let kSumL = 0;
        let kSumR = 0;

        for (let i = 0; i < bufL.length; i++) {
          const al = Math.abs(bufL[i]);
          const ar = Math.abs(bufR![i]);
          if (al > maxL) maxL = al;
          if (ar > maxR) maxR = ar;
          kSumL += kBufL![i] * kBufL![i];
          kSumR += kBufR![i] * kBufR![i];
        }

        const pLDb = 20 * Math.log10(Math.max(maxL, 1e-4));
        const pRDb = 20 * Math.log10(Math.max(maxR, 1e-4));

        // Smooth decay peak hold
        peakHoldRef.current.l = Math.max(pLDb, peakHoldRef.current.l - 0.35);
        peakHoldRef.current.r = Math.max(pRDb, peakHoldRef.current.r - 0.35);

        const meanK = (kSumL + kSumR) / bufL.length;
        const momentaryLufs = Math.max(-48, -0.691 + 10 * Math.log10(Math.max(meanK, 1e-7)));

        shortTermRingRef.current.push(meanK);
        if (shortTermRingRef.current.length > 75) {
          shortTermRingRef.current.shift();
        }
        const stAvg =
          shortTermRingRef.current.reduce((a, b) => a + b, 0) /
          Math.max(1, shortTermRingRef.current.length);
        const shortTermLufs = Math.max(-48, -0.691 + 10 * Math.log10(Math.max(stAvg, 1e-7)));

        const gr = isBypassed ? 0 : g.getGainReductionDb();

        frame++;
        if (frame % 2 === 0) {
          setMeters({
            momentaryLufs,
            shortTermLufs,
            peakLDb: peakHoldRef.current.l,
            peakRDb: peakHoldRef.current.r,
            gainReductionDb: gr,
          });
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [graphRef, isPlaying, isBypassed]);

  const targetPct = lufsToPercent(targetLufs);
  const grPct = Math.min(100, (Math.abs(meters.gainReductionDb) / 14) * 100);

  return (
    <div className="space-y-4">
      {/* Vertical Calibrated Meter Columns */}
      <div className="grid grid-cols-5 gap-2.5 h-44 px-1">
        {/* Momentary LUFS */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="relative w-full flex-1 rounded-sm bg-[#0B0E15] border border-slate-800 overflow-hidden">
            <div
              className="absolute bottom-0 left-0 right-0 bg-cyan-500/80 transition-[height] duration-75"
              style={{ height: `${lufsToPercent(meters.momentaryLufs)}%` }}
            />
            <div
              className="absolute left-0 right-0 h-px bg-amber-400"
              style={{ bottom: `${targetPct}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-slate-400">M-LUFS</span>
        </div>

        {/* Short-Term LUFS */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="relative w-full flex-1 rounded-sm bg-[#0B0E15] border border-slate-800 overflow-hidden">
            <div
              className="absolute bottom-0 left-0 right-0 bg-amber-500/85 transition-[height] duration-100"
              style={{ height: `${lufsToPercent(meters.shortTermLufs)}%` }}
            />
            <div
              className="absolute left-0 right-0 h-px bg-amber-300"
              style={{ bottom: `${targetPct}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-slate-400">S-LUFS</span>
        </div>

        {/* Left True Peak */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="relative w-full flex-1 rounded-sm bg-[#0B0E15] border border-slate-800 overflow-hidden">
            <div
              className={`absolute bottom-0 left-0 right-0 transition-[height] duration-75 ${
                meters.peakLDb > ceilingDb ? 'bg-rose-500' : 'bg-emerald-500/85'
              }`}
              style={{ height: `${dbToPercent(meters.peakLDb)}%` }}
            />
            <div
              className="absolute left-0 right-0 h-px bg-rose-400/70"
              style={{ bottom: `${dbToPercent(ceilingDb)}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-slate-400">PK L</span>
        </div>

        {/* Right True Peak */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="relative w-full flex-1 rounded-sm bg-[#0B0E15] border border-slate-800 overflow-hidden">
            <div
              className={`absolute bottom-0 left-0 right-0 transition-[height] duration-75 ${
                meters.peakRDb > ceilingDb ? 'bg-rose-500' : 'bg-emerald-500/85'
              }`}
              style={{ height: `${dbToPercent(meters.peakRDb)}%` }}
            />
            <div
              className="absolute left-0 right-0 h-px bg-rose-400/70"
              style={{ bottom: `${dbToPercent(ceilingDb)}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-slate-400">PK R</span>
        </div>

        {/* Gain Reduction (top-down) */}
        <div className="flex flex-col items-center gap-1.5">
          <div className="relative w-full flex-1 rounded-sm bg-[#0B0E15] border border-slate-800 overflow-hidden">
            <div
              className="absolute top-0 left-0 right-0 bg-amber-400/90 transition-[height] duration-75"
              style={{ height: `${grPct}%` }}
            />
          </div>
          <span className="text-[10px] font-mono text-slate-400">GR</span>
        </div>
      </div>

      {/* Numeric Precision Telemetry Grid */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-2 border-t border-slate-800/80 text-xs font-mono">
        <div>
          <div className="text-[11px] text-slate-500">Input Integrated</div>
          <div className="text-slate-200 font-semibold">{inputLufs.toFixed(1)} LUFS</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Est. Master</div>
          <div className="text-amber-400 font-semibold">{estimatedMasteredLufs.toFixed(1)} LUFS</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Input True Peak</div>
          <div className="text-slate-200">{inputTruePeak.toFixed(1)} dBTP</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Limiter Ceiling</div>
          <div className="text-cyan-400">{ceilingDb.toFixed(1)} dBTP</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Short-Term</div>
          <div className="text-slate-200">
            {isPlaying ? `${meters.shortTermLufs.toFixed(1)} LUFS` : '—'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Gain Reduction</div>
          <div className="text-amber-300">
            {isPlaying ? `${meters.gainReductionDb.toFixed(1)} dB` : '0.0 dB'}
          </div>
        </div>
      </div>
    </div>
  );
};
