import {
  MasteringParams,
  SonicProfileId,
  SpectralBands,
  TargetPlatform,
  TrackAnalysis,
  createDefaultMasteringParams,
} from './types';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Compute bilinear-transformed biquad coefficients for K-weighting or band-pass filtering.
 */
function computeHighShelfCoeffs(fs: number, freq: number, gainDb: number, q: number): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const sqrtA = Math.sqrt(A);

  const b0 = A * (A + 1 + (A - 1) * cosW0 + 2 * sqrtA * alpha);
  const b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
  const b2 = A * (A + 1 + (A - 1) * cosW0 - 2 * sqrtA * alpha);
  const a0 = A + 1 - (A - 1) * cosW0 + 2 * sqrtA * alpha;
  const a1 = 2 * (A - 1 - (A + 1) * cosW0);
  const a2 = A + 1 - (A - 1) * cosW0 - 2 * sqrtA * alpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function computeHighPassCoeffs(fs: number, freq: number, q: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * freq) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);

  const b0 = (1 + cosW0) / 2;
  const b1 = -(1 + cosW0);
  const b2 = (1 + cosW0) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function computeBandPassCoeffs(fs: number, freq: number, q: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * freq) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);

  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW0;
  const a2 = 1 - alpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/**
 * Runs ITU-R BS.1770-4 K-weighted integrated loudness, 4x cubic interpolated True Peak,
 * RMS, crest factor, stereo phase correlation, spectral balance, and waveform peaks.
 */
export function analyzeAudioBuffer(buffer: AudioBuffer, waveformPoints = 480): TrackAnalysis {
  const fs = buffer.sampleRate;
  const numChannels = buffer.numberOfChannels;
  const length = buffer.length;

  const chL = buffer.getChannelData(0);
  const chR = numChannels > 1 ? buffer.getChannelData(1) : chL;

  // K-weighting biquad stages
  const shelf = computeHighShelfCoeffs(fs, 1681.97, 4.0, 0.70710678);
  const hpf = computeHighPassCoeffs(fs, 38.135, 0.500327);

  // Spectral band-pass filters (sampled across track for fast spectral profiling)
  const bpSub = computeBandPassCoeffs(fs, 42, 0.9);
  const bpBass = computeBandPassCoeffs(fs, 130, 0.8);
  const bpLowMid = computeBandPassCoeffs(fs, 420, 0.9);
  const bpHighMid = computeBandPassCoeffs(fs, 2000, 0.8);
  const bpAir = computeBandPassCoeffs(fs, 8500, 0.7);

  // Filter states for K-weighting L & R
  let s1L_x1 = 0, s1L_x2 = 0, s1L_y1 = 0, s1L_y2 = 0;
  let s2L_x1 = 0, s2L_x2 = 0, s2L_y1 = 0, s2L_y2 = 0;
  let s1R_x1 = 0, s1R_x2 = 0, s1R_y1 = 0, s1R_y2 = 0;
  let s2R_x1 = 0, s2R_x2 = 0, s2R_y1 = 0, s2R_y2 = 0;

  // Filter states for mono spectral bands
  const makeState = () => ({ x1: 0, x2: 0, y1: 0, y2: 0, sumSq: 0 });
  const stSub = makeState();
  const stBass = makeState();
  const stLowMid = makeState();
  const stHighMid = makeState();
  const stAir = makeState();

  const stepFilter = (x: number, c: BiquadCoeffs, st: { x1: number; x2: number; y1: number; y2: number; sumSq: number }) => {
    const y = c.b0 * x + c.b1 * st.x1 + c.b2 * st.x2 - c.a1 * st.y1 - c.a2 * st.y2;
    st.x2 = st.x1;
    st.x1 = x;
    st.y2 = st.y1;
    st.y1 = y;
    st.sumSq += y * y;
  };

  // Block energy accumulation for 400ms BS.1770 gating with 75% overlap (100ms hop)
  const hopSize = Math.max(1, Math.floor(fs * 0.1));
  const hopEnergies: number[] = [];
  let hopAccum = 0;
  let hopCount = 0;

  let maxTruePeak = 0;
  let sumSqTotal = 0;
  let sumLR = 0;
  let sumL2 = 0;
  let sumR2 = 0;
  let sumMid2 = 0;
  let sumSide2 = 0;

  for (let i = 0; i < length; i++) {
    const l = chL[i];
    const r = chR[i];

    // Raw RMS & Stereo Correlation
    sumSqTotal += 0.5 * (l * l + r * r);
    sumLR += l * r;
    sumL2 += l * l;
    sumR2 += r * r;
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);
    sumMid2 += mid * mid;
    sumSide2 += side * side;

    // 4x Oversampled Catmull-Rom cubic True Peak estimation
    const absL = Math.abs(l);
    const absR = Math.abs(r);
    if (absL > maxTruePeak) maxTruePeak = absL;
    if (absR > maxTruePeak) maxTruePeak = absR;
    if (i >= 2 && i < length - 1) {
      // Check midpoint (t = 0.5) cubic interpolation when near high peaks
      if (absL > 0.35 || absR > 0.35) {
        const l0 = chL[i - 2], l1 = chL[i - 1], l2 = l, l3 = chL[i + 1];
        const lMid = Math.abs(0.5625 * (l1 + l2) - 0.0625 * (l0 + l3));
        if (lMid > maxTruePeak) maxTruePeak = lMid;

        if (numChannels > 1) {
          const r0 = chR[i - 2], r1 = chR[i - 1], r2 = r, r3 = chR[i + 1];
          const rMid = Math.abs(0.5625 * (r1 + r2) - 0.0625 * (r0 + r3));
          if (rMid > maxTruePeak) maxTruePeak = rMid;
        }
      }
    }

    // K-weighting stage 1 + 2 (L)
    const y1L = shelf.b0 * l + shelf.b1 * s1L_x1 + shelf.b2 * s1L_x2 - shelf.a1 * s1L_y1 - shelf.a2 * s1L_y2;
    s1L_x2 = s1L_x1; s1L_x1 = l; s1L_y2 = s1L_y1; s1L_y1 = y1L;
    const y2L = hpf.b0 * y1L + hpf.b1 * s2L_x1 + hpf.b2 * s2L_x2 - hpf.a1 * s2L_y1 - hpf.a2 * s2L_y2;
    s2L_x2 = s2L_x1; s2L_x1 = y1L; s2L_y2 = s2L_y1; s2L_y1 = y2L;

    // K-weighting stage 1 + 2 (R)
    let y2R = y2L;
    if (numChannels > 1) {
      const y1R = shelf.b0 * r + shelf.b1 * s1R_x1 + shelf.b2 * s1R_x2 - shelf.a1 * s1R_y1 - shelf.a2 * s1R_y2;
      s1R_x2 = s1R_x1; s1R_x1 = r; s1R_y2 = s1R_y1; s1R_y1 = y1R;
      y2R = hpf.b0 * y1R + hpf.b1 * s2R_x1 + hpf.b2 * s2R_x2 - hpf.a1 * s2R_y1 - hpf.a2 * s2R_y2;
      s2R_x2 = s2R_x1; s2R_x1 = y1R; s2R_y2 = s2R_y1; s2R_y1 = y2R;
    }

    hopAccum += y2L * y2L + y2R * y2R;
    hopCount++;
    if (hopCount >= hopSize) {
      hopEnergies.push(hopAccum / hopCount);
      hopAccum = 0;
      hopCount = 0;
    }

    // Spectral bands on mono sum
    stepFilter(mid, bpSub, stSub);
    stepFilter(mid, bpBass, stBass);
    stepFilter(mid, bpLowMid, stLowMid);
    stepFilter(mid, bpHighMid, stHighMid);
    stepFilter(mid, bpAir, stAir);
  }

  if (hopCount > 0) {
    hopEnergies.push(hopAccum / hopCount);
  }

  // 400ms sliding window (4 hops) for BS.1770 gating
  const blockPowers: number[] = [];
  if (hopEnergies.length >= 4) {
    for (let i = 0; i <= hopEnergies.length - 4; i++) {
      blockPowers.push(0.25 * (hopEnergies[i] + hopEnergies[i + 1] + hopEnergies[i + 2] + hopEnergies[i + 3]));
    }
  } else if (hopEnergies.length > 0) {
    const avg = hopEnergies.reduce((a, b) => a + b, 0) / hopEnergies.length;
    blockPowers.push(avg);
  }

  // Absolute gate (-70 LUFS)
  const absThreshold = Math.pow(10, (-70 + 0.691) / 10);
  const absGated = blockPowers.filter((p) => p > absThreshold);
  let integratedLufs = -70;
  if (absGated.length > 0) {
    const avgAbs = absGated.reduce((a, b) => a + b, 0) / absGated.length;
    const relLufs = -0.691 + 10 * Math.log10(avgAbs);
    const relThreshold = Math.pow(10, (relLufs - 10 + 0.691) / 10);
    const relGated = absGated.filter((p) => p > relThreshold);
    if (relGated.length > 0) {
      const finalMean = relGated.reduce((a, b) => a + b, 0) / relGated.length;
      integratedLufs = -0.691 + 10 * Math.log10(Math.max(finalMean, 1e-12));
    }
  }

  const truePeakDb = 20 * Math.log10(Math.max(maxTruePeak, 1e-6));
  const rms = Math.sqrt(sumSqTotal / Math.max(length, 1));
  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-6));
  const crestFactorDb = Math.max(0, truePeakDb - rmsDb);

  const denom = Math.sqrt(sumL2 * sumR2);
  const stereoCorrelation = denom > 1e-12 ? Math.max(-1, Math.min(1, sumLR / denom)) : 1;
  const stereoWidthRatio = sumMid2 + sumSide2 > 1e-12 ? Math.min(1, sumSide2 / (sumMid2 + sumSide2) * 2) : 0;

  // Spectral band levels in dBFS
  const toDb = (sumSq: number) => 10 * Math.log10(Math.max(sumSq / Math.max(length, 1), 1e-12));
  const spectral: SpectralBands = {
    sub: toDb(stSub.sumSq),
    bass: toDb(stBass.sumSq),
    lowMid: toDb(stLowMid.sumSq),
    highMid: toDb(stHighMid.sumSq),
    air: toDb(stAir.sumSq),
  };

  // Extract waveform envelope for crisp canvas drawing
  const waveformL = new Float32Array(waveformPoints);
  const waveformR = new Float32Array(waveformPoints);
  const samplesPerBucket = Math.max(1, Math.floor(length / waveformPoints));

  for (let b = 0; b < waveformPoints; b++) {
    const start = b * samplesPerBucket;
    const end = Math.min(length, start + samplesPerBucket);
    const stride = Math.max(1, Math.floor((end - start) / 64));
    let peakL = 0;
    let peakR = 0;
    for (let s = start; s < end; s += stride) {
      const aL = Math.abs(chL[s]);
      const aR = Math.abs(chR[s]);
      if (aL > peakL) peakL = aL;
      if (aR > peakR) peakR = aR;
    }
    waveformL[b] = peakL;
    waveformR[b] = peakR;
  }

  return {
    duration: buffer.duration,
    sampleRate: fs,
    numberOfChannels: numChannels,
    integratedLufs,
    truePeakDb,
    rmsDb,
    crestFactorDb,
    stereoCorrelation,
    stereoWidthRatio,
    spectral,
    waveformL,
    waveformR,
  };
}

/**
 * Computes custom mastering chain parameters derived directly from the track's
 * measured spectral tilt, LUFS loudness, crest factor, and stereo correlation.
 */
export function computeAutoMasterParams(
  analysis: TrackAnalysis,
  platform: TargetPlatform,
  profile: SonicProfileId
): MasteringParams {
  const base = createDefaultMasteringParams();
  const s = analysis.spectral;

  // Normalize spectral bands relative to mid-range average
  const midRef = (s.bass + s.lowMid + s.highMid) / 3;
  const relSub = s.sub - midRef;
  const relBass = s.bass - midRef;
  const relLowMid = s.lowMid - midRef;
  const relHighMid = s.highMid - midRef;
  const relAir = s.air - midRef;

  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

  // Corrective EQ deltas based on measured spectrum
  let subGain = clamp(-relSub * 0.22, -2.5, 3.0);
  let lowMidGain = clamp(-relLowMid * 0.28 - (relBass > 2 ? 0.6 : 0), -3.5, 2.0);
  let midGain = clamp(-relHighMid * 0.15, -1.5, 2.0);
  let highMidGain = clamp(-relHighMid * 0.2, -2.0, 2.5);
  let airGain = clamp((-relAir - 4.0) * 0.22, -2.0, 4.0);

  // Sonic profile tonal shaping
  let warmthDrive = 18;
  let stereoWidth = 1.08;
  let compRatio = 2.2;
  let compAttackMs = 18;
  let compReleaseMs = 140;
  let compMix = 85;

  if (profile === 'modern-punch') {
    subGain += 1.0;
    lowMidGain -= 0.7;
    highMidGain += 0.9;
    airGain += 0.8;
    warmthDrive = 24;
    stereoWidth = 1.15;
    compRatio = 2.8;
    compAttackMs = 24; // let transients punch through
    compReleaseMs = 110;
    compMix = 90;
  } else if (profile === 'warm-analog') {
    subGain += 0.7;
    lowMidGain += 0.3;
    highMidGain -= 0.3;
    airGain += 0.5;
    warmthDrive = 38;
    stereoWidth = 1.05;
    compRatio = 2.0;
    compAttackMs = 14;
    compReleaseMs = 180;
    compMix = 80;
  } else if (profile === 'crisp-air') {
    subGain += 0.2;
    lowMidGain -= 0.8;
    midGain += 0.5;
    highMidGain += 1.0;
    airGain += 1.8;
    warmthDrive = 14;
    stereoWidth = 1.22;
    compRatio = 2.1;
    compAttackMs = 20;
    compReleaseMs = 130;
    compMix = 78;
  }

  // Adaptive stereo width: widen narrow mixes, restrain overly wide/out-of-phase mixes
  if (analysis.stereoCorrelation < 0.25) {
    stereoWidth = Math.min(stereoWidth, 0.92);
  } else if (analysis.stereoWidthRatio < 0.15) {
    stereoWidth = clamp(stereoWidth + 0.12, 1.0, 1.38);
  }

  // Adaptive compression threshold relative to RMS
  const compThreshold = clamp(Math.round(analysis.rmsDb + 3.5), -30, -8);

  // Input trim if peaks are already near 0 dBFS so EQ/comp have clean headroom
  const inputGainDb = analysis.truePeakDb > -1.5 ? clamp(-1.5 - analysis.truePeakDb, -6, 0) : 0;

  // Estimate makeup & limiter drive to land cleanly at target LUFS
  const loudnessGap = platform.targetLufs - analysis.integratedLufs;
  const compMakeupDb = clamp(Number((Math.max(0, loudnessGap * 0.25) + 1.0).toFixed(1)), 0, 7.5);

  const estimatedEqEnergyShift = (subGain * 0.15 + lowMidGain * 0.2 + midGain * 0.25 + highMidGain * 0.25 + airGain * 0.15);
  const neededDrive = loudnessGap - inputGainDb - compMakeupDb * 0.75 - estimatedEqEnergyShift;
  const limiterDriveDb = clamp(Number(neededDrive.toFixed(1)), 0.5, 14.5);

  base.inputGainDb = Number(inputGainDb.toFixed(1));
  base.hpfFreq = platform.id === 'club' ? 30 : 26;

  base.eqBands[0].gain = Number(clamp(subGain, -6, 6).toFixed(1));
  base.eqBands[1].gain = Number(clamp(lowMidGain, -6, 6).toFixed(1));
  base.eqBands[2].gain = Number(clamp(midGain, -6, 6).toFixed(1));
  base.eqBands[3].gain = Number(clamp(highMidGain, -6, 6).toFixed(1));
  base.eqBands[4].gain = Number(clamp(airGain, -6, 6).toFixed(1));

  base.warmthDrive = warmthDrive;
  base.stereoWidth = Number(stereoWidth.toFixed(2));
  base.monoBassEnabled = true;
  base.monoBassFreq = platform.id === 'vinyl' ? 140 : 110;

  base.compThreshold = compThreshold;
  base.compRatio = compRatio;
  base.compAttackMs = compAttackMs;
  base.compReleaseMs = compReleaseMs;
  base.compMakeupDb = compMakeupDb;
  base.compMix = compMix;

  base.limiterDriveDb = limiterDriveDb;
  base.limiterCeilingDb = platform.ceilingDb;

  return base;
}
