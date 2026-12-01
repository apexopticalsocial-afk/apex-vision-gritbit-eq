import React, { useState } from 'react';
import { Download, X, CheckCircle2, Loader2 } from 'lucide-react';
import { analyzeAudioBuffer } from '../audio/analysis';
import { encodeWav, renderMasteredAudio } from '../audio/dspGraph';
import { MasteringParams, TrackAnalysis } from '../audio/types';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  audioBuffer: AudioBuffer;
  trackName: string;
  params: MasteringParams;
  inputAnalysis: TrackAnalysis;
}

interface RenderVerification {
  blobUrl: string;
  fileName: string;
  fileSizeMb: number;
  postAnalysis: TrackAnalysis;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  audioBuffer,
  trackName,
  params,
  inputAnalysis,
}) => {
  const [bitDepth, setBitDepth] = useState<16 | 24>(24);
  const [isRendering, setIsRendering] = useState(false);
  const [result, setResult] = useState<RenderVerification | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const cleanBaseName = trackName.replace(/\.[^/.]+$/, '');

  const handleRender = async () => {
    setIsRendering(true);
    setError(null);
    if (result?.blobUrl) {
      URL.revokeObjectURL(result.blobUrl);
      setResult(null);
    }

    try {
      const renderedBuffer = await renderMasteredAudio(audioBuffer, params);
      const postAnalysis = analyzeAudioBuffer(renderedBuffer, 120);
      const wavBlob = encodeWav(renderedBuffer, bitDepth);
      const blobUrl = URL.createObjectURL(wavBlob);
      const fileName = `${cleanBaseName} (Mastered ${postAnalysis.integratedLufs.toFixed(1)} LUFS).wav`;

      setResult({
        blobUrl,
        fileName,
        fileSizeMb: wavBlob.size / (1024 * 1024),
        postAnalysis,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Offline render failed.');
    } finally {
      setIsRendering(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg rounded-lg border border-slate-800 bg-[#0E121B] text-slate-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h2 className="text-base font-semibold font-display">Export Mastered WAV</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded cursor-pointer"
            aria-label="Close export modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="text-xs text-slate-400 flex items-center gap-2">
            <span className="text-slate-200 font-medium truncate max-w-[260px]">{trackName}</span>
            <span>·</span>
            <span className="font-mono">{(audioBuffer.sampleRate / 1000).toFixed(1)} kHz</span>
            <span>·</span>
            <span className="font-mono">{audioBuffer.duration.toFixed(1)}s</span>
          </div>

          {/* Bit Depth Selection */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">
              PCM Format & Dithering
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setBitDepth(24)}
                className={`p-3 rounded border text-left transition-colors cursor-pointer ${
                  bitDepth === 24
                    ? 'border-amber-500/60 bg-amber-500/10'
                    : 'border-slate-800 bg-[#080A0F] hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold text-slate-100">24-Bit Studio Master</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Streaming & distribution · TPDF dither
                </div>
              </button>
              <button
                type="button"
                onClick={() => setBitDepth(16)}
                className={`p-3 rounded border text-left transition-colors cursor-pointer ${
                  bitDepth === 16
                    ? 'border-amber-500/60 bg-amber-500/10'
                    : 'border-slate-800 bg-[#080A0F] hover:border-slate-700'
                }`}
              >
                <div className="text-xs font-semibold text-slate-100">16-Bit Redbook CD</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Compact file size · TPDF dither
                </div>
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Post-Render Verification Readout */}
          {result && (
            <div className="p-4 rounded border border-emerald-500/30 bg-emerald-500/5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Offline Master Rendered & Verified</span>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-1 font-mono text-xs">
                <div>
                  <div className="text-[11px] text-slate-400">Integrated</div>
                  <div className="text-slate-100 font-semibold">
                    {result.postAnalysis.integratedLufs.toFixed(1)} LUFS
                  </div>
                  <div className="text-[10px] text-emerald-400">
                    {result.postAnalysis.integratedLufs - inputAnalysis.integratedLufs >= 0 ? '+' : ''}
                    {(result.postAnalysis.integratedLufs - inputAnalysis.integratedLufs).toFixed(1)} LU
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">True Peak</div>
                  <div className="text-slate-100 font-semibold">
                    {result.postAnalysis.truePeakDb.toFixed(2)} dBTP
                  </div>
                  <div className="text-[10px] text-slate-400">Ceiling {params.limiterCeilingDb.toFixed(1)}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Dynamic Range</div>
                  <div className="text-slate-100 font-semibold">
                    {result.postAnalysis.crestFactorDb.toFixed(1)} dB
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {result.fileSizeMb.toFixed(1)} MB WAV
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 cursor-pointer"
            >
              Close
            </button>

            {!result ? (
              <button
                type="button"
                onClick={handleRender}
                disabled={isRendering}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold rounded bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isRendering ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Rendering Master...
                  </>
                ) : (
                  'Render & Verify WAV'
                )}
              </button>
            ) : (
              <a
                href={result.blobUrl}
                download={result.fileName}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold rounded bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download WAV
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
