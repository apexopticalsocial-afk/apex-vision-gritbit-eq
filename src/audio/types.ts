export type TargetPlatformId = 'streaming' | 'apple' | 'club' | 'vinyl' | 'custom';

export type SonicProfileId = 'balanced' | 'modern-punch' | 'warm-analog' | 'crisp-air';

export type EffectCategoryId =
  | 'all'
  | 'grit-bitcrush'
  | 'vintage-1850'
  | 'tape-tube'
  | 'reverb-space'
  | 'delay-echo'
  | 'modulation'
  | 'eq-filter'
  | 'dynamics-punch'
  | 'stereo-field';

export interface StudioFxParams {
  enabled: boolean;
  activeEffectId: string | null;
  activeEffectName: string | null;

  // Bitcrush & Grit Stage
  gritEnabled: boolean;
  bitDepth: number; // 3 to 16 bits
  downsample: number; // 1 to 16x sample-hold factor
  gritDrive: number; // 0 to 100%
  gritMix: number; // 0 to 100%

  // Vintage 1850 / Acoustic Horn / Tape Character
  vintageEnabled: boolean;
  vintageToneHz: number; // 900 to 14000 Hz lowpass horn/wax rolloff
  vintageResonance: number; // 0.5 to 6.0 Q
  vintageWarmthHz: number; // 60 to 600 Hz highpass body
  vintageFlutter: number; // 0 to 100% pitch/filter wobble
  vintageMix: number; // 0 to 100%

  // Algorithmic Studio Reverb
  reverbEnabled: boolean;
  reverbDecaySec: number; // 0.25 to 5.5 s
  reverbDampingHz: number; // 1200 to 12000 Hz
  reverbPreDelayMs: number; // 0 to 80 ms
  reverbMix: number; // 0 to 100%

  // Stereo Ping-Pong / Tape Delay
  delayEnabled: boolean;
  delayTimeMs: number; // 40 to 650 ms
  delayFeedback: number; // 0 to 78%
  delayToneHz: number; // 1000 to 12000 Hz
  delayMix: number; // 0 to 100%

  // Modulation (Chorus / Vibrato / Tremolo)
  modEnabled: boolean;
  modRateHz: number; // 0.15 to 8.0 Hz
  modDepth: number; // 0 to 100%
  modMix: number; // 0 to 100%
}

export interface EqBandParams {
  id: string;
  label: string;
  type: BiquadFilterType;
  frequency: number;
  gain: number; // dB (-12 to +12)
  q: number;
  enabled: boolean;
}

export interface MasteringParams {
  // Input & Cleanup
  inputGainDb: number;
  hpfEnabled: boolean;
  hpfFreq: number; // Hz (20 - 60)

  // 5-Band Parametric EQ
  eqEnabled: boolean;
  eqBands: EqBandParams[];

  // Harmonic Warmth / Saturation
  warmthEnabled: boolean;
  warmthDrive: number; // 0 to 100%

  // M/S Stereo Imaging
  imagerEnabled: boolean;
  stereoWidth: number; // 0.5 to 1.6 (1.0 = neutral)
  monoBassEnabled: boolean;
  monoBassFreq: number; // 60 to 180 Hz

  // Bus Compressor
  compEnabled: boolean;
  compThreshold: number; // -32 to 0 dB
  compRatio: number; // 1.2 to 8
  compAttackMs: number; // 2 to 60 ms
  compReleaseMs: number; // 40 to 400 ms
  compMakeupDb: number; // 0 to 12 dB
  compMix: number; // 0 to 100% (parallel compression)

  // True-Peak Brickwall Limiter
  limiterEnabled: boolean;
  limiterDriveDb: number; // 0 to +16 dB
  limiterCeilingDb: number; // -2.0 to -0.1 dBTP

  // Studio Effects Rack (1,850 Effects)
  fx: StudioFxParams;
}

export interface SpectralBands {
  sub: number;      // 20 - 60 Hz (dB relative)
  bass: number;     // 60 - 250 Hz
  lowMid: number;   // 250 - 800 Hz
  highMid: number;  // 800 - 4000 Hz
  air: number;      // 4000 - 18000 Hz
}

export interface TrackAnalysis {
  duration: number;
  sampleRate: number;
  numberOfChannels: number;
  integratedLufs: number;
  truePeakDb: number;
  rmsDb: number;
  crestFactorDb: number;
  stereoCorrelation: number; // -1 to +1
  stereoWidthRatio: number;  // 0 to 1
  spectral: SpectralBands;
  waveformL: Float32Array;
  waveformR: Float32Array;
}

export interface TargetPlatform {
  id: TargetPlatformId;
  name: string;
  targetLufs: number;
  ceilingDb: number;
  description: string;
}

export const TARGET_PLATFORMS: TargetPlatform[] = [
  {
    id: 'streaming',
    name: 'Streaming Standard',
    targetLufs: -14.0,
    ceilingDb: -1.0,
    description: 'Spotify, YouTube & Tidal loudness normalization target',
  },
  {
    id: 'apple',
    name: 'Apple Digital',
    targetLufs: -16.0,
    ceilingDb: -1.0,
    description: 'Open headroom for Sound Check & AAC/ALAC encoders',
  },
  {
    id: 'club',
    name: 'Club / Electronic',
    targetLufs: -8.5,
    ceilingDb: -0.3,
    description: 'High-density competitive master for DJ systems',
  },
  {
    id: 'vinyl',
    name: 'Warm Vinyl',
    targetLufs: -15.0,
    ceilingDb: -1.2,
    description: 'Dynamic transient preservation with tight mono bass',
  },
];

export const SONIC_PROFILES: { id: SonicProfileId; name: string; summary: string }[] = [
  {
    id: 'balanced',
    name: 'Transparent Reference',
    summary: 'Corrective spectral balance with clean dynamics',
  },
  {
    id: 'modern-punch',
    name: 'Modern Punch',
    summary: 'Tight sub weight, controlled low-mids, forward transient glue',
  },
  {
    id: 'warm-analog',
    name: 'Warm Analog',
    summary: 'Harmonic saturation, smooth top-end sheen, gentle bus glue',
  },
  {
    id: 'crisp-air',
    name: 'Crisp & Open',
    summary: 'Extended air shelf, wide stereo field, vocal clarity',
  },
];

export function createDefaultStudioFx(): StudioFxParams {
  return {
    enabled: false,
    activeEffectId: null,
    activeEffectName: null,

    gritEnabled: false,
    bitDepth: 12,
    downsample: 2,
    gritDrive: 22,
    gritMix: 35,

    vintageEnabled: false,
    vintageToneHz: 3400,
    vintageResonance: 2.2,
    vintageWarmthHz: 240,
    vintageFlutter: 20,
    vintageMix: 45,

    reverbEnabled: false,
    reverbDecaySec: 1.8,
    reverbDampingHz: 5200,
    reverbPreDelayMs: 18,
    reverbMix: 22,

    delayEnabled: false,
    delayTimeMs: 280,
    delayFeedback: 32,
    delayToneHz: 4200,
    delayMix: 20,

    modEnabled: false,
    modRateHz: 1.4,
    modDepth: 35,
    modMix: 28,
  };
}

export function createDefaultMasteringParams(): MasteringParams {
  return {
    inputGainDb: 0,
    hpfEnabled: true,
    hpfFreq: 28,

    eqEnabled: true,
    eqBands: [
      { id: 'low', label: 'Sub', type: 'lowshelf', frequency: 65, gain: 0, q: 0.7, enabled: true },
      { id: 'lowmid', label: 'Low-Mid', type: 'peaking', frequency: 280, gain: 0, q: 1.1, enabled: true },
      { id: 'mid', label: 'Presence', type: 'peaking', frequency: 1400, gain: 0, q: 0.9, enabled: true },
      { id: 'highmid', label: 'Clarity', type: 'peaking', frequency: 3800, gain: 0, q: 1.0, enabled: true },
      { id: 'air', label: 'Air', type: 'highshelf', frequency: 10500, gain: 0, q: 0.7, enabled: true },
    ],

    warmthEnabled: true,
    warmthDrive: 18,

    imagerEnabled: true,
    stereoWidth: 1.08,
    monoBassEnabled: true,
    monoBassFreq: 110,

    compEnabled: true,
    compThreshold: -18,
    compRatio: 2.2,
    compAttackMs: 18,
    compReleaseMs: 140,
    compMakeupDb: 1.5,
    compMix: 85,

    limiterEnabled: true,
    limiterDriveDb: 3.5,
    limiterCeilingDb: -1.0,

    fx: createDefaultStudioFx(),
  };
}
