import { MasteringParams } from './types';

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(gain, 1e-6));
}

function createSaturationCurve(drivePercent: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const k = Math.max(0.01, (drivePercent / 100) * 4.5);
  const norm = Math.tanh(k);

  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const asym = x + 0.045 * (drivePercent / 100) * (x * x - 0.25);
    curve[i] = Math.tanh(k * asym) / norm;
  }
  return curve;
}

function createBitcrushGritCurve(bitDepth: number, drivePercent: number): Float32Array<ArrayBuffer> {
  const samples = 4096;
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const steps = Math.pow(2, Math.max(2, Math.min(16, bitDepth)) - 1);
  const drive = 1 + (drivePercent / 100) * 5.0;

  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const driven = Math.tanh(x * drive) / Math.tanh(drive);
    const quantized = Math.round(driven * steps) / steps;
    curve[i] = Math.max(-1, Math.min(1, quantized));
  }
  return curve;
}

function createReverbImpulse(
  ctx: BaseAudioContext,
  decaySec: number,
  dampingHz: number
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sr * Math.max(0.2, Math.min(6.0, decaySec))));
  const impulse = ctx.createBuffer(2, length, sr);

  // Simple 1-pole lowpass coeff for high-frequency decay damping
  const dampAlpha = Math.min(0.95, Math.max(0.05, (2 * Math.PI * dampingHz) / sr));

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Smooth early-reflection fade-in over first 8ms
      const attack = Math.min(1, i / (sr * 0.008));
      const env = attack * Math.pow(1 - t, 2.4);
      const white = Math.random() * 2 - 1;
      lp = lp + dampAlpha * (white - lp);
      data[i] = lp * env * 0.65;
    }
  }
  return impulse;
}

function createCeilingClipperCurve(ceilingLinear: number): Float32Array<ArrayBuffer> {
  const samples = 4096;
  const buffer = new ArrayBuffer(samples * Float32Array.BYTES_PER_ELEMENT);
  const curve = new Float32Array(buffer);
  const kneeStart = ceilingLinear * 0.94;

  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    const absX = Math.abs(x);
    const sign = x < 0 ? -1 : 1;

    if (absX <= kneeStart) {
      curve[i] = x;
    } else {
      const over = absX - kneeStart;
      const headroom = ceilingLinear - kneeStart;
      curve[i] = sign * (kneeStart + headroom * Math.tanh(over / Math.max(headroom, 1e-4)));
    }
  }
  return curve;
}

export interface MasteringGraphHandle {
  outputNode: GainNode;
  eqFilters: BiquadFilterNode[];
  hpfFilter: BiquadFilterNode;
  updateParams: (params: MasteringParams, matchGainDb?: number) => void;
  setBypass: (bypassed: boolean, matchGainDb?: number) => void;
  getGainReductionDb: () => number;
  cleanup: () => void;
  preAnalyser?: AnalyserNode;
  postAnalyser?: AnalyserNode;
  postAnalyserL?: AnalyserNode;
  postAnalyserR?: AnalyserNode;
  kWeightedAnalyserL?: AnalyserNode;
  kWeightedAnalyserR?: AnalyserNode;
}

export function buildMasteringGraph(
  ctx: BaseAudioContext,
  sourceNode: AudioNode,
  initialParams: MasteringParams,
  options: { enableAnalyzers?: boolean } = {}
): MasteringGraphHandle {
  const now = ctx.currentTime;
  const isOffline = ctx instanceof OfflineAudioContext;

  // Input trim & Rumble HPF
  const inputGain = ctx.createGain();
  const hpfFilter = ctx.createBiquadFilter();
  hpfFilter.type = 'highpass';
  hpfFilter.Q.value = 0.7071;

  // 5-Band Parametric EQ
  const eqFilters = initialParams.eqBands.map((band) => {
    const f = ctx.createBiquadFilter();
    f.type = band.type;
    f.frequency.value = band.frequency;
    f.Q.value = band.q;
    f.gain.value = band.enabled && initialParams.eqEnabled ? band.gain : 0;
    return f;
  });

  // --- STUDIO FX RACK (Before Saturation/Bus Comp/Limiter) ---

  // FX Stage 1: Grit / Bitcrusher & Sample-Rate Reducer
  const gritDryGain = ctx.createGain();
  const gritWetGain = ctx.createGain();
  const gritShaper = ctx.createWaveShaper();
  gritShaper.oversample = 'none';
  const gritAntiImageLp = ctx.createBiquadFilter();
  gritAntiImageLp.type = 'lowpass';
  gritAntiImageLp.Q.value = 0.707;
  const gritSum = ctx.createGain();

  // FX Stage 2: Vintage 1850 Acoustic Horn / Mechanical Flutter
  const vintDryGain = ctx.createGain();
  const vintWetGain = ctx.createGain();
  const vintHpf = ctx.createBiquadFilter();
  vintHpf.type = 'highpass';
  vintHpf.Q.value = 0.85;
  const vintHornLp = ctx.createBiquadFilter();
  vintHornLp.type = 'lowpass';
  const vintFlutterDelay = ctx.createDelay(0.1);
  vintFlutterDelay.delayTime.value = 0.008;
  const vintLfo = ctx.createOscillator();
  vintLfo.type = 'sine';
  vintLfo.frequency.value = 2.3;
  const vintLfoGain = ctx.createGain();
  vintLfo.connect(vintLfoGain);
  vintLfoGain.connect(vintFlutterDelay.delayTime);
  vintLfo.start(isOffline ? 0 : now);
  const vintSum = ctx.createGain();

  // FX Stage 3: Modulation (Stereo Chorus / Ensemble)
  const modDryGain = ctx.createGain();
  const modWetGain = ctx.createGain();
  const modSplitter = ctx.createChannelSplitter(2);
  const modDelayL = ctx.createDelay(0.1);
  const modDelayR = ctx.createDelay(0.1);
  modDelayL.delayTime.value = 0.012;
  modDelayR.delayTime.value = 0.015;
  const modLfo = ctx.createOscillator();
  modLfo.type = 'sine';
  const modLfoGainL = ctx.createGain();
  const modLfoGainR = ctx.createGain();
  modLfo.connect(modLfoGainL);
  modLfo.connect(modLfoGainR);
  modLfoGainL.connect(modDelayL.delayTime);
  modLfoGainR.connect(modDelayR.delayTime);
  modLfo.start(isOffline ? 0 : now);
  const modMerger = ctx.createChannelMerger(2);
  const modSum = ctx.createGain();

  // FX Stage 4: Stereo Ping-Pong Tape Delay
  const delDryGain = ctx.createGain();
  const delWetGain = ctx.createGain();
  const delSplitter = ctx.createChannelSplitter(2);
  const delNodeL = ctx.createDelay(1.5);
  const delNodeR = ctx.createDelay(1.5);
  const delFbL = ctx.createGain();
  const delFbR = ctx.createGain();
  const delToneL = ctx.createBiquadFilter();
  delToneL.type = 'lowpass';
  const delToneR = ctx.createBiquadFilter();
  delToneR.type = 'lowpass';
  const delMerger = ctx.createChannelMerger(2);
  const delSum = ctx.createGain();

  // FX Stage 5: Algorithmic Studio Reverb (ConvolverNode)
  const revDryGain = ctx.createGain();
  const revWetGain = ctx.createGain();
  const revPreDelay = ctx.createDelay(0.2);
  const revConvolver = ctx.createConvolver();
  const revSum = ctx.createGain();
  let lastDecay = -1;
  let lastDamp = -1;

  // --- MASTERING FINISHING CHAIN ---

  // Harmonic Saturation (parallel dry/wet)
  const satDryGain = ctx.createGain();
  const satWetGain = ctx.createGain();
  const satShaper = ctx.createWaveShaper();
  satShaper.oversample = '4x';
  const satSum = ctx.createGain();

  // Mid/Side Stereo Imager with Mono Bass Crossover
  const msSplitter = ctx.createChannelSplitter(2);
  const midL = ctx.createGain();
  const midR = ctx.createGain();
  midL.gain.value = 0.5;
  midR.gain.value = 0.5;
  const midBus = ctx.createGain();

  const sideL = ctx.createGain();
  const sideR = ctx.createGain();
  sideL.gain.value = 0.5;
  sideR.gain.value = -0.5;
  const sideBus = ctx.createGain();

  const sideDirectGain = ctx.createGain();
  const sideMonoBassHpf = ctx.createBiquadFilter();
  sideMonoBassHpf.type = 'highpass';
  sideMonoBassHpf.Q.value = 0.7071;
  const sideHpfGain = ctx.createGain();

  const sideWidthGain = ctx.createGain();
  const sideInvert = ctx.createGain();
  sideInvert.gain.value = -1;
  const msMerger = ctx.createChannelMerger(2);

  // Bus Compressor (parallel dry/wet)
  const compDryGain = ctx.createGain();
  const compWetGain = ctx.createGain();
  const busComp = ctx.createDynamicsCompressor();
  const compMakeupGain = ctx.createGain();
  const compSum = ctx.createGain();

  // True-Peak Brickwall Limiter (parallel bypassable)
  const limDryGain = ctx.createGain();
  const limWetGain = ctx.createGain();
  const limDriveGain = ctx.createGain();
  const limComp = ctx.createDynamicsCompressor();
  limComp.knee.value = 0;
  limComp.ratio.value = 20;
  limComp.attack.value = 0.001;
  limComp.release.value = 0.065;
  const limClipper = ctx.createWaveShaper();
  limClipper.oversample = '4x';
  const limSum = ctx.createGain();

  // Loudness match & A/B Bypass crossfade
  const loudnessMatchGain = ctx.createGain();
  const bypassPathGain = ctx.createGain();
  const masteredPathGain = ctx.createGain();
  const outputNode = ctx.createGain();

  // Wire Input -> HPF -> 5-Band EQ
  sourceNode.connect(inputGain);
  inputGain.connect(hpfFilter);

  let prevNode: AudioNode = hpfFilter;
  for (const eq of eqFilters) {
    prevNode.connect(eq);
    prevNode = eq;
  }

  // Wire FX 1: Grit / Bitcrush
  prevNode.connect(gritDryGain);
  prevNode.connect(gritShaper);
  gritShaper.connect(gritAntiImageLp);
  gritAntiImageLp.connect(gritWetGain);
  gritDryGain.connect(gritSum);
  gritWetGain.connect(gritSum);

  // Wire FX 2: Vintage 1850 Horn & Flutter
  gritSum.connect(vintDryGain);
  gritSum.connect(vintHpf);
  vintHpf.connect(vintHornLp);
  vintHornLp.connect(vintFlutterDelay);
  vintFlutterDelay.connect(vintWetGain);
  vintDryGain.connect(vintSum);
  vintWetGain.connect(vintSum);

  // Wire FX 3: Stereo Modulation
  vintSum.connect(modDryGain);
  vintSum.connect(modSplitter);
  modSplitter.connect(modDelayL, 0);
  modSplitter.connect(modDelayR, 1);
  modDelayL.connect(modMerger, 0, 0);
  modDelayR.connect(modMerger, 0, 1);
  modMerger.connect(modWetGain);
  modDryGain.connect(modSum);
  modWetGain.connect(modSum);

  // Wire FX 4: Ping-Pong Stereo Delay
  modSum.connect(delDryGain);
  modSum.connect(delSplitter);
  delSplitter.connect(delNodeL, 0);
  delSplitter.connect(delNodeR, 1);
  delNodeL.connect(delToneL);
  delNodeR.connect(delToneR);
  delToneL.connect(delFbL);
  delToneR.connect(delFbR);
  // Ping-pong cross feedback
  delFbL.connect(delNodeR);
  delFbR.connect(delNodeL);
  delToneL.connect(delMerger, 0, 0);
  delToneR.connect(delMerger, 0, 1);
  delMerger.connect(delWetGain);
  delDryGain.connect(delSum);
  delWetGain.connect(delSum);

  // Wire FX 5: Studio Reverb
  delSum.connect(revDryGain);
  delSum.connect(revPreDelay);
  revPreDelay.connect(revConvolver);
  revConvolver.connect(revWetGain);
  revDryGain.connect(revSum);
  revWetGain.connect(revSum);

  // Wire Mastering Saturation stage
  revSum.connect(satDryGain);
  revSum.connect(satShaper);
  satShaper.connect(satWetGain);
  satDryGain.connect(satSum);
  satWetGain.connect(satSum);

  // Wire M/S Imager stage
  satSum.connect(msSplitter);
  msSplitter.connect(midL, 0);
  msSplitter.connect(midR, 1);
  midL.connect(midBus);
  midR.connect(midBus);

  msSplitter.connect(sideL, 0);
  msSplitter.connect(sideR, 1);
  sideL.connect(sideBus);
  sideR.connect(sideBus);

  sideBus.connect(sideDirectGain);
  sideBus.connect(sideMonoBassHpf);
  sideMonoBassHpf.connect(sideHpfGain);

  sideDirectGain.connect(sideWidthGain);
  sideHpfGain.connect(sideWidthGain);

  midBus.connect(msMerger, 0, 0);
  midBus.connect(msMerger, 0, 1);
  sideWidthGain.connect(msMerger, 0, 0);
  sideWidthGain.connect(sideInvert);
  sideInvert.connect(msMerger, 0, 1);

  // Wire Bus Compressor stage
  msMerger.connect(compDryGain);
  msMerger.connect(busComp);
  busComp.connect(compMakeupGain);
  compMakeupGain.connect(compWetGain);
  compDryGain.connect(compSum);
  compWetGain.connect(compSum);

  // Wire Limiter stage
  compSum.connect(limDryGain);
  compSum.connect(limDriveGain);
  limDriveGain.connect(limComp);
  limComp.connect(limClipper);
  limClipper.connect(limWetGain);
  limDryGain.connect(limSum);
  limWetGain.connect(limSum);

  // A/B Routing
  limSum.connect(loudnessMatchGain);
  loudnessMatchGain.connect(masteredPathGain);
  masteredPathGain.connect(outputNode);

  sourceNode.connect(bypassPathGain);
  bypassPathGain.connect(outputNode);

  bypassPathGain.gain.setValueAtTime(0, now);
  masteredPathGain.gain.setValueAtTime(1, now);

  // Optional Real-Time Analyzers
  let preAnalyser: AnalyserNode | undefined;
  let postAnalyser: AnalyserNode | undefined;
  let postAnalyserL: AnalyserNode | undefined;
  let postAnalyserR: AnalyserNode | undefined;
  let kWeightedAnalyserL: AnalyserNode | undefined;
  let kWeightedAnalyserR: AnalyserNode | undefined;

  if (options.enableAnalyzers) {
    preAnalyser = ctx.createAnalyser();
    preAnalyser.fftSize = 2048;
    preAnalyser.smoothingTimeConstant = 0.78;
    sourceNode.connect(preAnalyser);

    postAnalyser = ctx.createAnalyser();
    postAnalyser.fftSize = 2048;
    postAnalyser.smoothingTimeConstant = 0.78;
    outputNode.connect(postAnalyser);

    const outSplitter = ctx.createChannelSplitter(2);
    outputNode.connect(outSplitter);

    postAnalyserL = ctx.createAnalyser();
    postAnalyserL.fftSize = 1024;
    postAnalyserR = ctx.createAnalyser();
    postAnalyserR.fftSize = 1024;
    outSplitter.connect(postAnalyserL, 0);
    outSplitter.connect(postAnalyserR, 1);

    const makeKBranch = (channelIdx: number) => {
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 1681.97;
      shelf.gain.value = 4.0;
      shelf.Q.value = 0.7071;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 38.135;
      hp.Q.value = 0.5003;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;

      outSplitter.connect(shelf, channelIdx);
      shelf.connect(hp);
      hp.connect(analyser);
      return analyser;
    };

    kWeightedAnalyserL = makeKBranch(0);
    kWeightedAnalyserR = makeKBranch(1);
  }

  let isBypassed = false;

  const setParamSmooth = (param: AudioParam, value: number) => {
    const t = ctx.currentTime;
    if (isOffline) {
      param.setValueAtTime(value, 0);
    } else {
      param.setTargetAtTime(value, t, 0.015);
    }
  };

  const applyParams = (params: MasteringParams, matchGainDb = 0) => {
    setParamSmooth(inputGain.gain, dbToGain(params.inputGainDb));
    setParamSmooth(hpfFilter.frequency, params.hpfEnabled ? params.hpfFreq : 5);

    params.eqBands.forEach((band, idx) => {
      const node = eqFilters[idx];
      if (!node) return;
      const targetGain = params.eqEnabled && band.enabled ? band.gain : 0;
      node.type = band.type;
      setParamSmooth(node.frequency, band.frequency);
      setParamSmooth(node.Q, band.q);
      setParamSmooth(node.gain, targetGain);
    });

    // Studio FX Rack updates
    const fx = params.fx;
    const fxOn = fx.enabled;

    // 1. Grit / Bitcrush
    const gritMix = fxOn && fx.gritEnabled ? fx.gritMix / 100 : 0;
    gritShaper.curve = createBitcrushGritCurve(fx.bitDepth, fx.gritDrive);
    const antiImgFreq = Math.max(1100, Math.min(18000, (ctx.sampleRate * 0.44) / Math.max(1, fx.downsample)));
    setParamSmooth(gritAntiImageLp.frequency, antiImgFreq);
    setParamSmooth(gritDryGain.gain, 1 - gritMix);
    setParamSmooth(gritWetGain.gain, gritMix);

    // 2. Vintage 1850 Acoustic Horn & Flutter
    const vintMix = fxOn && fx.vintageEnabled ? fx.vintageMix / 100 : 0;
    setParamSmooth(vintHpf.frequency, fx.vintageWarmthHz);
    setParamSmooth(vintHornLp.frequency, fx.vintageToneHz);
    setParamSmooth(vintHornLp.Q, fx.vintageResonance);
    setParamSmooth(vintLfoGain.gain, (fx.vintageFlutter / 100) * 0.0018);
    setParamSmooth(vintDryGain.gain, 1 - vintMix);
    setParamSmooth(vintWetGain.gain, vintMix);

    // 3. Stereo Modulation
    const modMix = fxOn && fx.modEnabled ? fx.modMix / 100 : 0;
    setParamSmooth(modLfo.frequency, fx.modRateHz);
    const depthSec = (fx.modDepth / 100) * 0.0038;
    setParamSmooth(modLfoGainL.gain, depthSec);
    setParamSmooth(modLfoGainR.gain, -depthSec);
    setParamSmooth(modDryGain.gain, 1 - modMix * 0.5);
    setParamSmooth(modWetGain.gain, modMix);

    // 4. Stereo Ping-Pong Tape Delay
    const delMix = fxOn && fx.delayEnabled ? fx.delayMix / 100 : 0;
    const baseDelaySec = Math.max(0.02, Math.min(1.2, fx.delayTimeMs / 1000));
    setParamSmooth(delNodeL.delayTime, baseDelaySec);
    setParamSmooth(delNodeR.delayTime, Math.min(1.2, baseDelaySec * 1.333));
    const fb = Math.min(0.78, Math.max(0, fx.delayFeedback / 100));
    setParamSmooth(delFbL.gain, delMix > 0 ? fb : 0);
    setParamSmooth(delFbR.gain, delMix > 0 ? fb : 0);
    setParamSmooth(delToneL.frequency, fx.delayToneHz);
    setParamSmooth(delToneR.frequency, fx.delayToneHz);
    setParamSmooth(delDryGain.gain, 1);
    setParamSmooth(delWetGain.gain, delMix * 0.65);

    // 5. Algorithmic Studio Reverb
    const revMix = fxOn && fx.reverbEnabled ? fx.reverbMix / 100 : 0;
    setParamSmooth(revPreDelay.delayTime, fx.reverbPreDelayMs / 1000);
    if (
      revMix > 0 &&
      (Math.abs(fx.reverbDecaySec - lastDecay) > 0.05 ||
        Math.abs(fx.reverbDampingHz - lastDamp) > 100)
    ) {
      revConvolver.buffer = createReverbImpulse(ctx, fx.reverbDecaySec, fx.reverbDampingHz);
      lastDecay = fx.reverbDecaySec;
      lastDamp = fx.reverbDampingHz;
    } else if (!revConvolver.buffer) {
      revConvolver.buffer = createReverbImpulse(ctx, fx.reverbDecaySec, fx.reverbDampingHz);
      lastDecay = fx.reverbDecaySec;
      lastDamp = fx.reverbDampingHz;
    }
    setParamSmooth(revDryGain.gain, 1 - revMix * 0.35);
    setParamSmooth(revWetGain.gain, revMix * 0.85);

    // Warmth saturation
    const drive = params.warmthEnabled ? params.warmthDrive : 0;
    satShaper.curve = createSaturationCurve(Math.max(drive, 1));
    const satMix = params.warmthEnabled ? Math.min(0.65, (drive / 100) * 0.65) : 0;
    setParamSmooth(satDryGain.gain, 1 - satMix);
    setParamSmooth(satWetGain.gain, satMix);

    // M/S Imager
    const width = params.imagerEnabled ? params.stereoWidth : 1.0;
    setParamSmooth(sideWidthGain.gain, width);
    const useMonoBass = params.imagerEnabled && params.monoBassEnabled;
    setParamSmooth(sideMonoBassHpf.frequency, params.monoBassFreq);
    setParamSmooth(sideDirectGain.gain, useMonoBass ? 0 : 1);
    setParamSmooth(sideHpfGain.gain, useMonoBass ? 1 : 0);

    // Bus Compressor
    setParamSmooth(busComp.threshold, params.compThreshold);
    setParamSmooth(busComp.ratio, params.compRatio);
    setParamSmooth(busComp.attack, params.compAttackMs / 1000);
    setParamSmooth(busComp.release, params.compReleaseMs / 1000);
    setParamSmooth(busComp.knee, 6);
    setParamSmooth(compMakeupGain.gain, dbToGain(params.compMakeupDb));
    const cMix = params.compEnabled ? params.compMix / 100 : 0;
    setParamSmooth(compDryGain.gain, 1 - cMix);
    setParamSmooth(compWetGain.gain, cMix);

    // Brickwall Limiter
    setParamSmooth(limDriveGain.gain, dbToGain(params.limiterDriveDb));
    const ceilingLinear = dbToGain(params.limiterCeilingDb);
    limClipper.curve = createCeilingClipperCurve(ceilingLinear);
    const limThresh = Math.max(-24, params.limiterCeilingDb - 0.8);
    setParamSmooth(limComp.threshold, limThresh);
    setParamSmooth(limDryGain.gain, params.limiterEnabled ? 0 : 1);
    setParamSmooth(limWetGain.gain, params.limiterEnabled ? 1 : 0);

    // Loudness match trim
    setParamSmooth(loudnessMatchGain.gain, isBypassed ? 1 : dbToGain(matchGainDb));
  };

  applyParams(initialParams, 0);

  return {
    outputNode,
    eqFilters,
    hpfFilter,
    updateParams: applyParams,
    setBypass: (bypassed: boolean, matchGainDb = 0) => {
      isBypassed = bypassed;
      setParamSmooth(bypassPathGain.gain, bypassed ? 1 : 0);
      setParamSmooth(masteredPathGain.gain, bypassed ? 0 : 1);
      setParamSmooth(loudnessMatchGain.gain, bypassed ? 1 : dbToGain(matchGainDb));
    },
    getGainReductionDb: () => {
      const compGr = busComp.reduction || 0;
      const limGr = limComp.reduction || 0;
      return Math.min(0, compGr + limGr);
    },
    cleanup: () => {
      try {
        vintLfo.stop();
        modLfo.stop();
        vintLfo.disconnect();
        modLfo.disconnect();
      } catch {
        // already stopped
      }
    },
    preAnalyser,
    postAnalyser,
    postAnalyserL,
    postAnalyserR,
    kWeightedAnalyserL,
    kWeightedAnalyserR,
  };
}

/**
 * Renders the full track offline through the exact mastering + Studio FX DSP chain.
 */
export async function renderMasteredAudio(
  sourceBuffer: AudioBuffer,
  params: MasteringParams
): Promise<AudioBuffer> {
  const offline = new OfflineAudioContext(
    sourceBuffer.numberOfChannels,
    sourceBuffer.length,
    sourceBuffer.sampleRate
  );

  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;

  const graph = buildMasteringGraph(offline, src, params, { enableAnalyzers: false });
  graph.outputNode.connect(offline.destination);
  src.start(0);

  return offline.startRendering();
}

/**
 * Encodes an AudioBuffer into a standard 16-bit or 24-bit PCM WAV Blob.
 */
export function encodeWav(buffer: AudioBuffer, bitDepth: 16 | 24 = 24): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numSamples * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let c = 0; c < numChannels; c++) {
      const dither = (Math.random() - Math.random()) / (bitDepth === 24 ? 8388608 : 32768);
      const sample = Math.max(-1, Math.min(1, channels[c][i] + dither));

      if (bitDepth === 16) {
        const intVal = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
        view.setInt16(offset, Math.max(-32768, Math.min(32767, intVal)), true);
        offset += 2;
      } else {
        const intVal = sample < 0 ? Math.round(sample * 8388608) : Math.round(sample * 8388607);
        const clamped = Math.max(-8388608, Math.min(8388607, intVal));
        view.setUint8(offset, clamped & 0xff);
        view.setUint8(offset + 1, (clamped >> 8) & 0xff);
        view.setUint8(offset + 2, (clamped >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}
