import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Upload,
  Sliders,
  Repeat,
  Volume2,
  Download,
  Sparkles,
  Loader2,
  FolderOpen,
} from 'lucide-react';
import { analyzeAudioBuffer, computeAutoMasterParams } from './audio/analysis';
import { DEMO_TRACKS, generateDemoTrackBuffer } from './audio/demoTracks';
import { buildMasteringGraph, dbToGain, MasteringGraphHandle } from './audio/dspGraph';
import { applyStudioEffect, StudioEffectPreset } from './audio/effectsCatalog';
import {
  createDefaultMasteringParams,
  createDefaultStudioFx,
  EqBandParams,
  MasteringParams,
  SONIC_PROFILES,
  SonicProfileId,
  StudioFxParams,
  TARGET_PLATFORMS,
  TargetPlatformId,
  TrackAnalysis,
} from './audio/types';
import { ExportModal } from './components/ExportModal';
import { LoudnessMeterPanel } from './components/LoudnessMeterPanel';
import { PhaseScope } from './components/PhaseScope';
import { RackModuleControls, SignalChainTab } from './components/RackModuleControls';
import { SpectrumEqCanvas } from './components/SpectrumEqCanvas';
import { StudioEffectsBrowser } from './components/StudioEffectsBrowser';
import { WaveformTimeline } from './components/WaveformTimeline';

export default function App() {
  const [trackName, setTrackName] = useState<string>('');
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [analysis, setAnalysis] = useState<TrackAnalysis | null>(null);
  const [isLoadingTrack, setIsLoadingTrack] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);

  const [targetPlatformId, setTargetPlatformId] = useState<TargetPlatformId>('streaming');
  const [sonicProfileId, setSonicProfileId] = useState<SonicProfileId>('modern-punch');
  const [params, setParams] = useState<MasteringParams>(createDefaultMasteringParams);

  const [activeModuleTab, setActiveModuleTab] = useState<SignalChainTab>('eq');
  const [selectedBandId, setSelectedBandId] = useState<string | null>('lowmid');

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isBypassed, setIsBypassed] = useState<boolean>(false);
  const [loudnessMatch, setLoudnessMatch] = useState<boolean>(false);
  const [loopRegion, setLoopRegion] = useState<{ start: number; end: number } | null>(null);
  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const graphRef = useRef<MasteringGraphHandle | null>(null);
  const playStartCtxTimeRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;

  const activePlatform = useMemo(
    () => TARGET_PLATFORMS.find((p) => p.id === targetPlatformId) ?? TARGET_PLATFORMS[0],
    [targetPlatformId]
  );

  const estimatedMasteredLufs = useMemo(() => {
    if (!analysis) return activePlatform.targetLufs;
    const eqBoost = params.eqEnabled
      ? params.eqBands.reduce((acc, b) => acc + (b.enabled ? b.gain * 0.16 : 0), 0)
      : 0;
    const compGain = params.compEnabled ? params.compMakeupDb * (params.compMix / 100) * 0.75 : 0;
    const limGain = params.limiterEnabled ? params.limiterDriveDb * 0.85 : 0;
    const rawEst = analysis.integratedLufs + params.inputGainDb + eqBoost + compGain + limGain;
    return Math.min(-4.5, rawEst);
  }, [analysis, params, activePlatform.targetLufs]);

  const loudnessMatchTrimDb = useMemo(() => {
    if (!loudnessMatch || !analysis) return 0;
    return Math.max(-18, Math.min(6, analysis.integratedLufs - estimatedMasteredLufs));
  }, [loudnessMatch, analysis, estimatedMasteredLufs]);

  const estimatedGainRatio = useMemo(() => {
    if (!analysis) return 1;
    const deltaDb = estimatedMasteredLufs - analysis.integratedLufs;
    return dbToGain(deltaDb);
  }, [analysis, estimatedMasteredLufs]);

  const ensureAudioContext = useCallback(() => {
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const stopPlayback = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // already stopped
      }
      sourceNodeRef.current = null;
    }
    if (graphRef.current) {
      graphRef.current.cleanup();
    }
    setIsPlaying(false);
  }, []);

  const startPlaybackAt = useCallback(
    (offsetSec: number) => {
      if (!audioBuffer) return;
      const ctx = ensureAudioContext();
      stopPlayback();

      const safeOffset = Math.max(0, Math.min(audioBuffer.duration - 0.05, offsetSec));
      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;

      const graph = buildMasteringGraph(ctx, src, params, { enableAnalyzers: true });
      graph.setBypass(isBypassed, loudnessMatchTrimDb);
      graph.outputNode.connect(ctx.destination);

      graphRef.current = graph;
      sourceNodeRef.current = src;
      playStartCtxTimeRef.current = ctx.currentTime;
      playStartOffsetRef.current = safeOffset;
      setCurrentTime(safeOffset);
      setIsPlaying(true);

      src.onended = () => {
        if (sourceNodeRef.current === src) {
          sourceNodeRef.current = null;
          graph.cleanup();
          setIsPlaying(false);
          setCurrentTime(0);
        }
      };

      src.start(0, safeOffset);
    },
    [audioBuffer, ensureAudioContext, stopPlayback, params, isBypassed, loudnessMatchTrimDb]
  );

  // Sync parameter changes live to the active DSP graph
  useEffect(() => {
    if (graphRef.current) {
      graphRef.current.updateParams(params, loudnessMatchTrimDb);
    }
  }, [params, loudnessMatchTrimDb]);

  // Sync A/B Bypass & Loudness Match live
  useEffect(() => {
    if (graphRef.current) {
      graphRef.current.setBypass(isBypassed, loudnessMatchTrimDb);
    }
  }, [isBypassed, loudnessMatchTrimDb]);

  // Track playback playhead & loop region
  useEffect(() => {
    if (!isPlaying || !audioBuffer) return;
    let rafId = 0;

    const updatePlayhead = () => {
      const ctx = audioCtxRef.current;
      if (ctx) {
        const elapsed = ctx.currentTime - playStartCtxTimeRef.current;
        const pos = playStartOffsetRef.current + elapsed;

        if (loopRegion && pos >= loopRegion.end) {
          startPlaybackAt(loopRegion.start);
          return;
        }
        if (pos >= audioBuffer.duration) {
          stopPlayback();
          setCurrentTime(0);
          return;
        }
        setCurrentTime(pos);
      }
      rafId = requestAnimationFrame(updatePlayhead);
    };

    rafId = requestAnimationFrame(updatePlayhead);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, audioBuffer, loopRegion, startPlaybackAt, stopPlayback]);

  useEffect(() => {
    return () => {
      stopPlayback();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
      }
    };
  }, [stopPlayback]);

  // Keyboard shortcuts: Space for Play/Pause, B for A/B Bypass
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && audioBuffer) {
        e.preventDefault();
        if (isPlaying) {
          stopPlayback();
        } else {
          startPlaybackAt(currentTimeRef.current);
        }
      } else if (e.key.toLowerCase() === 'b' && audioBuffer) {
        setIsBypassed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioBuffer, isPlaying, startPlaybackAt, stopPlayback]);

  const processLoadedBuffer = useCallback(
    (buffer: AudioBuffer, name: string) => {
      stopPlayback();
      setCurrentTime(0);
      setLoopRegion(null);
      setTrackName(name);
      setAudioBuffer(buffer);

      const trackStats = analyzeAudioBuffer(buffer, 520);
      setAnalysis(trackStats);

      const platform = TARGET_PLATFORMS.find((p) => p.id === targetPlatformId) ?? TARGET_PLATFORMS[0];
      const autoParams = computeAutoMasterParams(trackStats, platform, sonicProfileId);
      setParams(autoParams);
      setIsBypassed(false);
    },
    [stopPlayback, targetPlatformId, sonicProfileId]
  );

  const handleFileDecode = async (file: File) => {
    setIsLoadingTrack(true);
    setLoadError(null);
    try {
      const arrayBuf = await file.arrayBuffer();
      const ctx = ensureAudioContext();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      processLoadedBuffer(decoded, file.name);
    } catch {
      setLoadError(
        'Unable to decode this audio file. Please upload a valid WAV, MP3, FLAC, OGG, or M4A track.'
      );
    } finally {
      setIsLoadingTrack(false);
    }
  };

  const handleLoadDemo = async (demoId: string) => {
    setIsLoadingTrack(true);
    setLoadError(null);
    try {
      const spec = DEMO_TRACKS.find((d) => d.id === demoId) ?? DEMO_TRACKS[0];
      const buf = await generateDemoTrackBuffer(demoId);
      processLoadedBuffer(buf, `${spec.title}.wav`);
    } catch {
      setLoadError('Could not synthesize demo mix.');
    } finally {
      setIsLoadingTrack(false);
    }
  };

  const handleRunAutoMaster = (
    nextPlatformId: TargetPlatformId = targetPlatformId,
    nextProfileId: SonicProfileId = sonicProfileId
  ) => {
    if (!analysis) return;
    const platform = TARGET_PLATFORMS.find((p) => p.id === nextPlatformId) ?? TARGET_PLATFORMS[0];
    const autoParams = computeAutoMasterParams(analysis, platform, nextProfileId);
    // Preserve active studio FX if user enabled them
    setParams((prev) => ({ ...autoParams, fx: prev.fx }));
    setIsBypassed(false);
  };

  const handleSeek = (timeSec: number) => {
    setCurrentTime(timeSec);
    if (isPlaying) {
      startPlaybackAt(timeSec);
    }
  };

  const handleTogglePlay = () => {
    if (!audioBuffer) return;
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlaybackAt(currentTime);
    }
  };

  const handleUpdateBand = (bandId: string, patch: Partial<EqBandParams>) => {
    setParams((prev) => ({
      ...prev,
      eqBands: prev.eqBands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)),
    }));
  };

  const handleUpdateParams = (patch: Partial<MasteringParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateFx = (patch: Partial<StudioFxParams>) => {
    setParams((prev) => ({
      ...prev,
      fx: { ...prev.fx, ...patch },
    }));
  };

  const handleApplyStudioEffect = (effect: StudioEffectPreset) => {
    setParams((prev) => applyStudioEffect(prev, effect));
    setIsBypassed(false);
    if (effect.category === 'eq-filter') {
      setActiveModuleTab('eq');
    } else if (effect.category === 'dynamics-punch') {
      setActiveModuleTab('dynamics');
    } else if (effect.category === 'stereo-field') {
      setActiveModuleTab('stereo');
    } else {
      setActiveModuleTab('fx');
    }
  };

  const navigateTab = (tab: SignalChainTab) => {
    setActiveModuleTab(tab);
    if (tab === 'fx') {
      document.getElementById('studio-effects-library')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#080A0F] text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleFileDecode(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFileDecode(file);
          e.target.value = '';
        }}
      />

      {/* Strict 3-Zone Top Bar */}
      <header className="flex items-center justify-between gap-8 px-6 py-3.5 border-b border-slate-800/90 bg-[#0B0E15]">
        <a
          href="#console"
          onClick={(e) => {
            e.preventDefault();
            setActiveModuleTab('eq');
          }}
          className="text-lg font-bold font-display tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          GritBit
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400">
          <button
            type="button"
            onClick={() => navigateTab('eq')}
            className={`hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeModuleTab === 'eq'
                ? 'text-slate-100 underline underline-offset-8 decoration-amber-500'
                : ''
            }`}
          >
            Parametric EQ
          </button>
          <button
            type="button"
            onClick={() => navigateTab('fx')}
            className={`hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeModuleTab === 'fx'
                ? 'text-slate-100 underline underline-offset-8 decoration-amber-500'
                : ''
            }`}
          >
            Studio FX
          </button>
          <button
            type="button"
            onClick={() => navigateTab('stereo')}
            className={`hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeModuleTab === 'stereo'
                ? 'text-slate-100 underline underline-offset-8 decoration-amber-500'
                : ''
            }`}
          >
            Warmth & M/S
          </button>
          <button
            type="button"
            onClick={() => navigateTab('dynamics')}
            className={`hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeModuleTab === 'dynamics'
                ? 'text-slate-100 underline underline-offset-8 decoration-amber-500'
                : ''
            }`}
          >
            Dynamics
          </button>
          <button
            type="button"
            onClick={() => navigateTab('limiter')}
            className={`hover:text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeModuleTab === 'limiter'
                ? 'text-slate-100 underline underline-offset-8 decoration-amber-500'
                : ''
            }`}
          >
            Limiter
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              if (audioBuffer) {
                setIsExportOpen(true);
              } else {
                fileInputRef.current?.click();
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {audioBuffer ? (
              <>
                <Download className="w-3.5 h-3.5" />
                Export Master
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" />
                Load Track
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col">
        {!audioBuffer || !analysis ? (
          /* Empty State: Dropzone & Instant Studio Demo Mixes */
          <div className="flex-1 flex items-center justify-center px-6 py-12">
            <div className="w-full max-w-4xl space-y-8">
              <div className="space-y-3 max-w-2xl">
                <h1 className="text-3xl sm:text-4xl font-semibold font-display tracking-tight text-slate-100 [text-wrap:balance]">
                  Master your track and shape it with 1,850 studio effects.
                </h1>
                <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
                  GritBit measures integrated BS.1770 LUFS, true-peak headroom, and spectral tilt directly in your browser. Calibrate mastering EQ, compression, bitcrush grit, 1850 acoustic horn textures, reverb, and stereo delay, then export a dithered 24-bit WAV.
                </p>
              </div>

              {/* Upload Dropzone */}
              <div
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className={`group rounded-lg border border-dashed p-10 transition-colors cursor-pointer ${
                  isDraggingFile
                    ? 'border-amber-400 bg-amber-500/10'
                    : 'border-slate-700 bg-[#0E121B] hover:border-amber-500/60 hover:bg-[#111622]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                  <div className="flex items-start gap-4">
                    <div className="p-3 rounded border border-slate-700 bg-[#080A0F] text-amber-400">
                      {isLoadingTrack ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                      ) : (
                        <Upload className="w-6 h-6" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="text-base font-semibold text-slate-100">
                        {isLoadingTrack
                          ? 'Decoding and analyzing audio...'
                          : 'Select or drop your audio track'}
                      </div>
                      <div className="text-xs text-slate-400">
                        WAV · MP3 · FLAC · OGG · M4A · Processed locally with zero server upload
                      </div>
                    </div>
                  </div>
                  <span className="px-4 py-2 text-xs font-semibold rounded border border-slate-700 bg-[#080A0F] text-slate-200 group-hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center">
                    Browse Files
                  </span>
                </div>
              </div>

              {loadError && (
                <div className="p-3.5 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
                  {loadError}
                </div>
              )}

              {/* Built-In Unmastered Demo Mixes */}
              <div className="space-y-3 pt-2">
                <div className="text-xs font-medium text-slate-400">
                  Or load an unmastered studio test mix to audition mastering and all 1,850 effects immediately
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {DEMO_TRACKS.map((demo) => (
                    <button
                      key={demo.id}
                      type="button"
                      disabled={isLoadingTrack}
                      onClick={() => void handleLoadDemo(demo.id)}
                      className="p-4 rounded-lg border border-slate-800 bg-[#0E121B] hover:border-amber-500/50 hover:bg-[#121723] text-left transition-colors cursor-pointer disabled:opacity-50 space-y-1.5"
                    >
                      <div className="text-sm font-semibold text-slate-100">{demo.title}</div>
                      <div className="text-xs text-slate-400">{demo.subtitle}</div>
                      <div className="text-[11px] font-mono text-amber-400 pt-1">
                        Load & Auto-Master →
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Active Mastering Workstation */
          <div className="flex-1 flex flex-col">
            {/* Workspace Control Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 border-b border-slate-800/90 bg-[#0B0E15]">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-700 bg-[#080A0F] text-slate-200 hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                  Replace
                </button>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 truncate max-w-[240px]">
                    {trackName}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 flex items-center gap-2">
                    <span>{(analysis.sampleRate / 1000).toFixed(1)} kHz</span>
                    <span>·</span>
                    <span>{analysis.numberOfChannels}ch</span>
                    <span>·</span>
                    <span>In {analysis.integratedLufs.toFixed(1)} LUFS</span>
                  </div>
                </div>
              </div>

              {/* Target Platform + Sonic Character + Auto-Master */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2">
                  <label htmlFor="target-platform" className="text-xs text-slate-400 whitespace-nowrap">
                    Target
                  </label>
                  <select
                    id="target-platform"
                    value={targetPlatformId}
                    onChange={(e) => {
                      const nextId = e.target.value as TargetPlatformId;
                      setTargetPlatformId(nextId);
                      handleRunAutoMaster(nextId, sonicProfileId);
                    }}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-700 bg-[#080A0F] text-slate-100 focus-visible:outline-2 focus-visible:outline-amber-500 cursor-pointer"
                  >
                    {TARGET_PLATFORMS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.targetLufs} LUFS)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="sonic-profile" className="text-xs text-slate-400 whitespace-nowrap">
                    Character
                  </label>
                  <select
                    id="sonic-profile"
                    value={sonicProfileId}
                    onChange={(e) => {
                      const nextProf = e.target.value as SonicProfileId;
                      setSonicProfileId(nextProf);
                      handleRunAutoMaster(targetPlatformId, nextProf);
                    }}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-700 bg-[#080A0F] text-slate-100 focus-visible:outline-2 focus-visible:outline-amber-500 cursor-pointer"
                  >
                    {SONIC_PROFILES.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => handleRunAutoMaster()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border border-amber-500/50 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Recalibrate Auto-Master
                </button>
              </div>
            </div>

            {/* 3-Column Mastering Console Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-[330px_1fr_270px] gap-4 p-4">
              {/* Left Column: Signal Chain Controls */}
              <RackModuleControls
                params={params}
                activeTab={activeModuleTab}
                selectedBandId={selectedBandId}
                onSelectTab={setActiveModuleTab}
                onSelectBand={(id) => setSelectedBandId(id)}
                onUpdateParams={handleUpdateParams}
                onUpdateFx={handleUpdateFx}
                onUpdateBand={handleUpdateBand}
                onResetAll={() => {
                  setParams(createDefaultMasteringParams());
                  setIsBypassed(false);
                }}
              />

              {/* Center Stage: Transport, Waveform, Spectrum/EQ & Spectral Diagnostics */}
              <div className="flex flex-col gap-4 min-w-0">
                <section className="rounded-lg border border-slate-800/90 bg-[#0E121B] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleTogglePlay}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isPlaying ? (
                          <>
                            <Pause className="w-3.5 h-3.5 fill-current" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 fill-current" />
                            Play
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (loopRegion) {
                            setLoopRegion(null);
                          } else {
                            const start = Math.max(0, Math.min(analysis.duration - 4, currentTime));
                            setLoopRegion({ start, end: Math.min(analysis.duration, start + 4) });
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          loopRegion
                            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                            : 'border-slate-700 bg-[#080A0F] text-slate-300 hover:text-slate-100'
                        }`}
                      >
                        <Repeat className="w-3.5 h-3.5" />
                        4s Loop
                      </button>
                    </div>

                    {/* A/B Comparison Controls */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLoudnessMatch((v) => !v)}
                        title="Attenuates mastered output to original LUFS for fair tonal A/B comparison"
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          loudnessMatch
                            ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                            : 'border-slate-700 bg-[#080A0F] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Loudness Match
                      </button>

                      <div className="inline-flex rounded border border-slate-700 bg-[#080A0F] p-0.5">
                        <button
                          type="button"
                          onClick={() => setIsBypassed(true)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            isBypassed
                              ? 'bg-cyan-500 text-slate-950 font-semibold'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Original (B)
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsBypassed(false)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            !isBypassed
                              ? 'bg-amber-500 text-slate-950 font-semibold'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Mastered (A)
                        </button>
                      </div>
                    </div>
                  </div>

                  <WaveformTimeline
                    analysis={analysis}
                    currentTime={currentTime}
                    duration={analysis.duration}
                    isPlaying={isPlaying}
                    isBypassed={isBypassed}
                    estimatedGainRatio={estimatedGainRatio}
                    loopRegion={loopRegion}
                    onSeek={handleSeek}
                    onSetLoopRegion={setLoopRegion}
                  />
                </section>

                {/* Interactive Spectrum Analyzer & Parametric EQ Curve */}
                <section className="rounded-lg border border-slate-800/90 bg-[#0E121B] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                      <Sliders className="w-3.5 h-3.5 text-amber-400" />
                      <span>Spectrum Analyzer & 5-Band EQ Curve</span>
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Drag numbered nodes to shape frequency & gain
                    </span>
                  </div>

                  <SpectrumEqCanvas
                    params={params}
                    isBypassed={isBypassed}
                    sampleRate={analysis.sampleRate}
                    preAnalyser={graphRef.current?.preAnalyser}
                    postAnalyser={graphRef.current?.postAnalyser}
                    isPlaying={isPlaying}
                    selectedBandId={selectedBandId}
                    onSelectBand={(id) => {
                      setSelectedBandId(id);
                      if (id) setActiveModuleTab('eq');
                    }}
                    onUpdateBand={handleUpdateBand}
                  />
                </section>

                {/* Measured Spectral & Dynamic Breakdown Strip */}
                <section className="rounded-lg border border-slate-800/90 bg-[#0E121B] p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold text-slate-200">
                      Input Mix Diagnostics
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      Crest {analysis.crestFactorDb.toFixed(1)} dB · Width{' '}
                      {Math.round(analysis.stereoWidthRatio * 100)}%
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-3 text-xs font-mono">
                    {[
                      { label: 'Sub 20–60', val: analysis.spectral.sub },
                      { label: 'Bass 60–250', val: analysis.spectral.bass },
                      { label: 'Low-Mid', val: analysis.spectral.lowMid },
                      { label: 'High-Mid', val: analysis.spectral.highMid },
                      { label: 'Air 4k–18k', val: analysis.spectral.air },
                    ].map((band) => {
                      const pct = Math.max(8, Math.min(100, ((band.val + 54) / 48) * 100));
                      return (
                        <div key={band.label} className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-400 font-sans truncate">{band.label}</span>
                            <span className="text-slate-200">{band.val.toFixed(1)}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-sm bg-[#080A0F] overflow-hidden">
                            <div
                              className="h-full bg-cyan-500/80"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Right Column: Calibrated Loudness & Stereo Phase Meters */}
              <div className="flex flex-col gap-4">
                <section className="rounded-lg border border-slate-800/90 bg-[#0E121B] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">Loudness & Peaks</span>
                    <span className="text-[11px] font-mono text-amber-400">
                      Target {activePlatform.targetLufs}
                    </span>
                  </div>
                  <LoudnessMeterPanel
                    graphRef={graphRef}
                    isPlaying={isPlaying}
                    targetLufs={activePlatform.targetLufs}
                    ceilingDb={params.limiterCeilingDb}
                    estimatedMasteredLufs={estimatedMasteredLufs}
                    inputLufs={analysis.integratedLufs}
                    inputTruePeak={analysis.truePeakDb}
                    isBypassed={isBypassed}
                  />
                </section>

                <section className="rounded-lg border border-slate-800/90 bg-[#0E121B] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">Stereo Goniometer</span>
                    <span className="text-[11px] font-mono text-slate-400">M/S Phase</span>
                  </div>
                  <PhaseScope
                    analyserL={graphRef.current?.postAnalyserL}
                    analyserR={graphRef.current?.postAnalyserR}
                    isPlaying={isPlaying}
                    staticCorrelation={analysis.stereoCorrelation}
                  />
                </section>
              </div>
            </div>

            {/* Full-Width 1,850 Studio Effects Library */}
            <div className="px-4 pb-6">
              <StudioEffectsBrowser
                activeEffectId={params.fx.activeEffectId}
                fxEnabled={params.fx.enabled}
                onApplyEffect={handleApplyStudioEffect}
                onClearFx={() =>
                  setParams((prev) => ({
                    ...prev,
                    fx: createDefaultStudioFx(),
                  }))
                }
                onToggleFxEnabled={() =>
                  handleUpdateFx({ enabled: !params.fx.enabled })
                }
              />
            </div>
          </div>
        )}
      </main>

      {audioBuffer && analysis && (
        <ExportModal
          isOpen={isExportOpen}
          onClose={() => setIsExportOpen(false)}
          audioBuffer={audioBuffer}
          trackName={trackName}
          params={params}
          inputAnalysis={analysis}
        />
      )}
    </div>
  );
}
