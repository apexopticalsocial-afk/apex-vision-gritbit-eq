import {
  createDefaultStudioFx,
  EffectCategoryId,
  MasteringParams,
  StudioFxParams,
} from './types';

export interface StudioEffectPreset {
  id: string;
  index: number;
  name: string;
  category: Exclude<EffectCategoryId, 'all'>;
  categoryLabel: string;
  summary: string;
  fxPatch: Partial<StudioFxParams>;
  eqDelta?: { low?: number; lowMid?: number; mid?: number; highMid?: number; air?: number };
  warmthDrive?: number;
  stereoWidth?: number;
  compPatch?: { threshold?: number; ratio?: number; attackMs?: number; releaseMs?: number; mix?: number };
}

export const EFFECT_CATEGORIES: { id: EffectCategoryId; label: string; count: number }[] = [
  { id: 'all', label: 'All Effects', count: 1850 },
  { id: 'grit-bitcrush', label: 'Grit & Bitcrush', count: 220 },
  { id: 'vintage-1850', label: '1850 Vintage Horn', count: 210 },
  { id: 'tape-tube', label: 'Tape & Tube', count: 210 },
  { id: 'reverb-space', label: 'Reverb & Space', count: 210 },
  { id: 'delay-echo', label: 'Delay & Echo', count: 200 },
  { id: 'modulation', label: 'Modulation', count: 200 },
  { id: 'eq-filter', label: 'Tone & Filter', count: 200 },
  { id: 'dynamics-punch', label: 'Dynamics & Glue', count: 200 },
  { id: 'stereo-field', label: 'Stereo Field', count: 200 },
];

// Deterministic PRNG for consistent 1,850-effect parameter generation
function seeded(idx: number, salt: number): number {
  const x = Math.sin(idx * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function pick<T>(arr: T[], idx: number, salt: number): T {
  return arr[Math.floor(seeded(idx, salt) * arr.length) % arr.length];
}

function buildEffectsCatalog(): StudioEffectPreset[] {
  const list: StudioEffectPreset[] = [];
  let globalIndex = 1;

  const pushEffect = (item: Omit<StudioEffectPreset, 'id' | 'index'>) => {
    const idx = globalIndex++;
    list.push({
      id: `FX-${String(idx).padStart(4, '0')}`,
      index: idx,
      ...item,
    });
  };

  // 1. Grit & Bitcrush (220 effects)
  const gritAdjs = [
    'GritBit', 'Crunch', 'Decimated', 'Lo-Fi', 'Dusty', 'Quantized', '12-Bit', '8-Bit',
    'SP-1200', 'MPC-60', 'S950', 'Silicon', 'Aliased', 'Sandpaper', 'Crispy', 'Gritty',
    'Broken DAC', 'Arcade', 'Raw Clock', 'Sub-Crunch', 'Edge', 'Rasp',
  ];
  const gritNouns = [
    'Sampler', 'Drive', 'Quantizer', 'Reducer', 'Grit Box', 'Drum Bus', 'Converter',
    'Staircase', 'Clipper', 'Texture',
  ];
  for (let i = 0; i < 220; i++) {
    const adj = gritAdjs[i % gritAdjs.length];
    const noun = gritNouns[Math.floor(i / gritAdjs.length) % gritNouns.length];
    const bitDepth = Math.round(4 + seeded(i, 1) * 10);
    const downsample = Math.round(1 + seeded(i, 2) * 11);
    const gritDrive = Math.round(12 + seeded(i, 3) * 78);
    const gritMix = Math.round(18 + seeded(i, 4) * 65);
    const variant = Math.floor(i / (gritAdjs.length * gritNouns.length)) + 1;
    const suffix = variant > 1 ? ` Mk${variant}` : ` ${bitDepth}b`;

    pushEffect({
      name: `${adj} ${noun}${suffix}`,
      category: 'grit-bitcrush',
      categoryLabel: 'Grit & Bitcrush',
      summary: `${bitDepth}-bit quantization · ${downsample}x clock drop · ${gritDrive}% drive`,
      fxPatch: {
        enabled: true,
        gritEnabled: true,
        bitDepth,
        downsample,
        gritDrive,
        gritMix,
      },
    });
  }

  // 2. 1850 Vintage Horn & Acoustic Era (210 effects)
  const v1850Adjs = [
    '1850 Brass', 'Phonautograph', 'Wax Cylinder', 'Victorian', 'Parlor', 'Horn',
    'Edison Bell', 'Clockwork', 'Gramophone', 'Antique Tin', 'Acoustic Cone', '19th-Century',
    'Mellow Horn', 'Early Wire', 'Amberol', 'Pathé', 'Tapered Horn', 'Oak Cabinet',
    'Aged Shellac', 'Gaslight', 'Steam-Era',
  ];
  const v1850Nouns = [
    'Resonator', 'Acoustic Horn', 'Cylinder', 'Archive', 'Reproducer', 'Echo Box',
    'Diaphragm', 'Cabinet', 'Broadcast', 'Tonearm',
  ];
  for (let i = 0; i < 210; i++) {
    const adj = v1850Adjs[i % v1850Adjs.length];
    const noun = v1850Nouns[Math.floor(i / v1850Adjs.length) % v1850Nouns.length];
    const toneHz = Math.round(1300 + seeded(i, 11) * 4200);
    const warmthHz = Math.round(120 + seeded(i, 12) * 340);
    const res = Number((0.9 + seeded(i, 13) * 3.8).toFixed(1));
    const flutter = Math.round(8 + seeded(i, 14) * 58);
    const mix = Math.round(35 + seeded(i, 15) * 60);

    pushEffect({
      name: `${adj} ${noun}`,
      category: 'vintage-1850',
      categoryLabel: '1850 Vintage Horn',
      summary: `${warmthHz}Hz–${(toneHz / 1000).toFixed(1)}kHz horn pass · Q ${res} · ${flutter}% flutter`,
      fxPatch: {
        enabled: true,
        vintageEnabled: true,
        vintageToneHz: toneHz,
        vintageWarmthHz: warmthHz,
        vintageResonance: res,
        vintageFlutter: flutter,
        vintageMix: mix,
      },
    });
  }

  // 3. Tape & Tube Saturation (210 effects)
  const tapeAdjs = [
    'Studer A800', 'Ampex 456', 'Neve 1073', 'Triode', 'Pentode', 'Class-A',
    'Iron Core', '30 IPS', '15 IPS', '7.5 IPS', 'Fairchild', 'Pultec Tube',
    'Silk Warmth', 'Console Bus', 'Oxide', 'Hot Bias', 'Analog Glue', 'SSL Input',
    'API 2520', 'Telefunken', 'Warm Plate',
  ];
  const tapeNouns = [
    'Saturation', 'Reel', 'Preamp', 'Transformer', 'Tube Stage', 'Overbias',
    'Warmth', 'Console', 'Harmonics', 'Fatness',
  ];
  for (let i = 0; i < 210; i++) {
    const adj = tapeAdjs[i % tapeAdjs.length];
    const noun = tapeNouns[Math.floor(i / tapeAdjs.length) % tapeNouns.length];
    const drive = Math.round(18 + seeded(i, 21) * 72);
    const hfRolloff = Math.round(7500 + seeded(i, 22) * 6500);
    const flutter = Math.round(4 + seeded(i, 23) * 18);

    pushEffect({
      name: `${adj} ${noun}`,
      category: 'tape-tube',
      categoryLabel: 'Tape & Tube',
      summary: `${drive}% harmonic saturation · ${(hfRolloff / 1000).toFixed(1)}kHz tape sheen`,
      warmthDrive: drive,
      fxPatch: {
        enabled: true,
        vintageEnabled: true,
        vintageToneHz: hfRolloff,
        vintageWarmthHz: 45,
        vintageResonance: 0.7,
        vintageFlutter: flutter,
        vintageMix: 28,
      },
      eqDelta: { low: Number((0.4 + seeded(i, 24) * 1.4).toFixed(1)), air: Number((-0.8 + seeded(i, 25) * 1.6).toFixed(1)) },
    });
  }

  // 4. Reverb & Space (210 effects)
  const revAdjs = [
    'EMT 140', 'Lexicon 224', 'Abbey Chamber', 'Gold Plate', 'Marble Hall', 'Oak Room',
    'Cathedral', 'Spring Tank', 'Dark Cavern', 'Vocal Booth', 'Sunset Plate', 'Airy Loft',
    'Velvet Hall', 'Tiled Room', 'Concrete', 'Binaural Space', 'Warm Studio', 'Stage Depth',
    'Cloud Tail', 'Vintage Plate', 'Scoring Stage',
  ];
  const revNouns = [
    'Reverb', 'Plate', 'Chamber', 'Hall', 'Room', 'Ambience', 'Tail', 'Space', 'Tank', 'Reflector',
  ];
  for (let i = 0; i < 210; i++) {
    const adj = revAdjs[i % revAdjs.length];
    const noun = revNouns[Math.floor(i / revAdjs.length) % revNouns.length];
    const decay = Number((0.35 + seeded(i, 31) * 4.4).toFixed(2));
    const damp = Math.round(1600 + seeded(i, 32) * 8500);
    const pre = Math.round(seeded(i, 33) * 65);
    const mix = Math.round(10 + seeded(i, 34) * 42);

    pushEffect({
      name: `${adj} ${noun} ${decay.toFixed(1)}s`,
      category: 'reverb-space',
      categoryLabel: 'Reverb & Space',
      summary: `${decay}s decay · ${pre}ms pre-delay · ${(damp / 1000).toFixed(1)}kHz damping`,
      fxPatch: {
        enabled: true,
        reverbEnabled: true,
        reverbDecaySec: decay,
        reverbDampingHz: damp,
        reverbPreDelayMs: pre,
        reverbMix: mix,
      },
    });
  }

  // 5. Delay & Echo (200 effects)
  const delAdjs = [
    'Space Echo', 'Echoplex', 'BBD Analog', 'Ping-Pong', 'Slapback', 'Dub Tape',
    'Dotted Eighth', 'Quarter Sync', 'Stereo Throw', 'Warm Repeat', 'Dark BBD',
    'Haas Doubler', 'Clocked', 'Oil Can', 'Magnetic', 'Wide Bounce', 'Studio Slap',
    'Triplet', 'Subtle Tail', 'Cascade',
  ];
  const delNouns = [
    'Delay', 'Echo', 'Repeater', 'Bounce', 'Throw', 'Doubler', 'Tape Loop', 'Trails', 'Wash', 'Rack',
  ];
  for (let i = 0; i < 200; i++) {
    const adj = delAdjs[i % delAdjs.length];
    const noun = delNouns[Math.floor(i / delAdjs.length) % delNouns.length];
    const timeMs = Math.round(45 + seeded(i, 41) * 560);
    const fb = Math.round(12 + seeded(i, 42) * 58);
    const tone = Math.round(1400 + seeded(i, 43) * 8000);
    const mix = Math.round(12 + seeded(i, 44) * 38);

    pushEffect({
      name: `${adj} ${noun} ${timeMs}ms`,
      category: 'delay-echo',
      categoryLabel: 'Delay & Echo',
      summary: `${timeMs}ms stereo ping-pong · ${fb}% feedback · ${(tone / 1000).toFixed(1)}kHz tone`,
      fxPatch: {
        enabled: true,
        delayEnabled: true,
        delayTimeMs: timeMs,
        delayFeedback: fb,
        delayToneHz: tone,
        delayMix: mix,
      },
    });
  }

  // 6. Modulation (200 effects)
  const modAdjs = [
    'Dimension D', 'Juno Chorus', 'Solina Ensemble', 'Tape Flanger', 'Liquid Vibrato',
    'Rotary Horn', 'Stereo Drift', 'Analog Sweep', 'Lush Motion', 'Subtle Detune',
    'Velvet Chorus', 'Slow Wave', 'Fast Warble', 'Shimmer Mod', 'Dreamy Pitch',
    'Studio Chorus', 'Phase Drift', 'Tri-Chorus', 'Wide Ensemble', 'Silk Motion',
  ];
  const modNouns = [
    'Chorus', 'Ensemble', 'Modulator', 'Vibrato', 'Sweeper', 'Doubler', 'Motion', 'Drift', 'Stage', 'Unit',
  ];
  for (let i = 0; i < 200; i++) {
    const adj = modAdjs[i % modAdjs.length];
    const noun = modNouns[Math.floor(i / modAdjs.length) % modNouns.length];
    const rate = Number((0.2 + seeded(i, 51) * 5.2).toFixed(2));
    const depth = Math.round(15 + seeded(i, 52) * 75);
    const mix = Math.round(16 + seeded(i, 53) * 55);

    pushEffect({
      name: `${adj} ${noun}`,
      category: 'modulation',
      categoryLabel: 'Modulation',
      summary: `${rate} Hz LFO rate · ${depth}% depth · ${mix}% wet`,
      fxPatch: {
        enabled: true,
        modEnabled: true,
        modRateHz: rate,
        modDepth: depth,
        modMix: mix,
      },
    });
  }

  // 7. Tone & Filter (200 effects)
  const eqAdjs = [
    'Pultec Low', 'Air Shelf', 'Smile Curve', 'Mid Sculpt', 'Sub Focus', 'Crisp Vocal',
    'Boxy Cut', 'Radio Polish', 'Silky Top', 'Dark Velvet', 'Modern Scoop', 'Presence Lift',
    'Mastering Tilt', 'Warm Bottom', 'Transparent', 'Bright Sheen', 'Club Sub', 'Acoustic Body',
    'De-Harsh', 'Studio Clarity',
  ];
  const eqNouns = [
    'Curve', 'Contour', 'Filter', 'Shape', 'Sculpt', 'Balance', 'Lift', 'Polish', 'Profile', 'Matrix',
  ];
  for (let i = 0; i < 200; i++) {
    const adj = eqAdjs[i % eqAdjs.length];
    const noun = eqNouns[Math.floor(i / eqAdjs.length) % eqNouns.length];
    const low = Number((-2.5 + seeded(i, 61) * 6.0).toFixed(1));
    const lowMid = Number((-4.0 + seeded(i, 62) * 5.0).toFixed(1));
    const mid = Number((-2.5 + seeded(i, 63) * 5.0).toFixed(1));
    const highMid = Number((-2.0 + seeded(i, 64) * 5.0).toFixed(1));
    const air = Number((-2.0 + seeded(i, 65) * 6.5).toFixed(1));

    pushEffect({
      name: `${adj} ${noun}`,
      category: 'eq-filter',
      categoryLabel: 'Tone & Filter',
      summary: `Sub ${low >= 0 ? '+' : ''}${low}dB · LM ${lowMid >= 0 ? '+' : ''}${lowMid}dB · Air ${air >= 0 ? '+' : ''}${air}dB`,
      fxPatch: { enabled: false },
      eqDelta: { low, lowMid, mid, highMid, air },
    });
  }

  // 8. Dynamics & Glue (200 effects)
  const dynAdjs = [
    'SSL G-Bus', 'Opto LA-2A', '1176 Fet', 'Vari-Mu', 'NY Parallel', 'Drum Smash',
    'Gentle Glue', 'Master Punch', 'Transient Snap', 'Broadcast', 'Leveler', 'Tight Squeeze',
    'Open Dynamic', 'Punchy Bus', 'Smooth Opto', 'Fast Peak', 'Club Pump', 'Mix Consolidator',
    'Warm Limiter', 'Radio Ready',
  ];
  const dynNouns = [
    'Glue', 'Compressor', 'Leveler', 'Punch', 'Bus', 'Limiter', 'Stage', 'Clamp', 'Control', 'Driver',
  ];
  for (let i = 0; i < 200; i++) {
    const adj = dynAdjs[i % dynAdjs.length];
    const noun = dynNouns[Math.floor(i / dynAdjs.length) % dynNouns.length];
    const threshold = Math.round(-28 + seeded(i, 71) * 18);
    const ratio = Number((1.4 + seeded(i, 72) * 5.2).toFixed(1));
    const attackMs = Math.round(3 + seeded(i, 73) * 42);
    const releaseMs = Math.round(50 + seeded(i, 74) * 280);
    const mix = Math.round(35 + seeded(i, 75) * 65);

    pushEffect({
      name: `${adj} ${noun}`,
      category: 'dynamics-punch',
      categoryLabel: 'Dynamics & Glue',
      summary: `${threshold} dB thresh · ${ratio}:1 · ${attackMs}ms/${releaseMs}ms · ${mix}% mix`,
      fxPatch: { enabled: false },
      compPatch: { threshold, ratio, attackMs, releaseMs, mix },
    });
  }

  // 9. Stereo Field & Imaging (200 effects)
  const stAdjs = [
    'Ultra Wide', 'Mono Anchor', 'Mid Focus', 'Side Lift', 'Club Center', 'Widescreen',
    'Subtle Spread', 'Airy Width', 'Safe Narrow', 'Headphone Stage', 'Concert Width',
    'Phase Safe', 'Stereo Bloom', 'Side Sheen', 'Focus Center', 'Expansive', 'Vinyl Safe',
    'Balanced Field', 'Deep Horizon', 'Wrap-Around',
  ];
  const stNouns = [
    'Imager', 'Field', 'Spread', 'Matrix', 'Width', 'Stage', 'Panorama', 'Horizon', 'Focus', 'Dimension',
  ];
  for (let i = 0; i < 200; i++) {
    const adj = stAdjs[i % stAdjs.length];
    const noun = stNouns[Math.floor(i / stAdjs.length) % stNouns.length];
    const width = Number((0.65 + seeded(i, 81) * 0.85).toFixed(2));
    const revMix = seeded(i, 82) > 0.5 ? Math.round(8 + seeded(i, 83) * 14) : 0;

    pushEffect({
      name: `${adj} ${noun} ${Math.round(width * 100)}%`,
      category: 'stereo-field',
      categoryLabel: 'Stereo Field',
      summary: `${Math.round(width * 100)}% stereo width · mono bass lock${revMix > 0 ? ` · ${revMix}% room` : ''}`,
      stereoWidth: width,
      fxPatch: revMix > 0 ? {
        enabled: true,
        reverbEnabled: true,
        reverbDecaySec: 0.75,
        reverbDampingHz: 6500,
        reverbPreDelayMs: 12,
        reverbMix: revMix,
      } : { enabled: false },
    });
  }

  // Ensure deterministic pick helper isn't dead code
  void pick;

  return list;
}

export const STUDIO_EFFECTS_CATALOG: StudioEffectPreset[] = buildEffectsCatalog();

export function applyStudioEffect(
  current: MasteringParams,
  effect: StudioEffectPreset
): MasteringParams {
  const cleanFx = createDefaultStudioFx();
  const nextFx: StudioFxParams = {
    ...cleanFx,
    ...effect.fxPatch,
    activeEffectId: effect.id,
    activeEffectName: effect.name,
  };

  const nextBands = effect.eqDelta
    ? current.eqBands.map((band) => {
        const d = effect.eqDelta!;
        let gain = band.gain;
        if (band.id === 'low' && d.low !== undefined) gain = d.low;
        if (band.id === 'lowmid' && d.lowMid !== undefined) gain = d.lowMid;
        if (band.id === 'mid' && d.mid !== undefined) gain = d.mid;
        if (band.id === 'highmid' && d.highMid !== undefined) gain = d.highMid;
        if (band.id === 'air' && d.air !== undefined) gain = d.air;
        return { ...band, gain };
      })
    : current.eqBands;

  return {
    ...current,
    eqBands: nextBands,
    warmthDrive: effect.warmthDrive !== undefined ? effect.warmthDrive : current.warmthDrive,
    stereoWidth: effect.stereoWidth !== undefined ? effect.stereoWidth : current.stereoWidth,
    compThreshold: effect.compPatch?.threshold ?? current.compThreshold,
    compRatio: effect.compPatch?.ratio ?? current.compRatio,
    compAttackMs: effect.compPatch?.attackMs ?? current.compAttackMs,
    compReleaseMs: effect.compPatch?.releaseMs ?? current.compReleaseMs,
    compMix: effect.compPatch?.mix ?? current.compMix,
    fx: nextFx,
  };
}
