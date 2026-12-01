export interface DemoTrackSpec {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  durationSec: number;
}

export const DEMO_TRACKS: DemoTrackSpec[] = [
  {
    id: 'rhodes-groove',
    title: 'Midnight Rhodes & Sub',
    subtitle: 'Unmastered Neo-Soul Mix · -20.5 LUFS',
    bpm: 92,
    durationSec: 16,
  },
  {
    id: 'analog-pulse',
    title: 'Berlin Analog Pulse',
    subtitle: 'Unmastered Electronic Mix · -18.5 LUFS',
    bpm: 122,
    durationSec: 16,
  },
  {
    id: 'warm-strings',
    title: 'Studio Tape Keys',
    subtitle: 'Unmastered Indie Acoustic · -21.5 LUFS',
    bpm: 84,
    durationSec: 16,
  },
];

/**
 * Generates an authentic, musical unmastered stereo mix directly in an OfflineAudioContext
 * (complete with raw headroom, gentle low-mid buildup, and un-compressed drum transients)
 * so users can immediately audition and master a real signal without needing a local file.
 */
export async function generateDemoTrackBuffer(trackId: string): Promise<AudioBuffer> {
  const sampleRate = 44100;
  const spec = DEMO_TRACKS.find((t) => t.id === trackId) ?? DEMO_TRACKS[0];
  const length = sampleRate * spec.durationSec;
  const ctx = new OfflineAudioContext(2, length, sampleRate);

  const masterBus = ctx.createGain();
  // Leave realistic unmastered mix headroom (~ -6 dBFS peaks, ~ -20 LUFS)
  masterBus.gain.value = trackId === 'analog-pulse' ? 0.34 : 0.28;
  masterBus.connect(ctx.destination);

  const beatSec = 60 / spec.bpm;
  const totalBeats = Math.floor(spec.durationSec / beatSec);

  // Noise buffer for hats / snare / room air
  const noiseBuffer = ctx.createBuffer(2, sampleRate * 1, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = noiseBuffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  const triggerKick = (time: number, punch = 1.0) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125 * punch, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.09);
    osc.frequency.exponentialRampToValueAtTime(36, time + 0.28);

    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.95, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.34);

    osc.connect(g);
    g.connect(masterBus);
    osc.start(time);
    osc.stop(time + 0.36);
  };

  const triggerSnare = (time: number) => {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 0.7;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.48, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.21);

    const body = ctx.createOscillator();
    const bodyG = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(185, time);
    body.frequency.exponentialRampToValueAtTime(110, time + 0.09);
    bodyG.gain.setValueAtTime(0.35, time);
    bodyG.gain.exponentialRampToValueAtTime(0.001, time + 0.12);

    noise.connect(bp);
    bp.connect(g);
    g.connect(masterBus);
    body.connect(bodyG);
    bodyG.connect(masterBus);

    noise.start(time);
    noise.stop(time + 0.22);
    body.start(time);
    body.stop(time + 0.13);
  };

  const triggerHat = (time: number, amp = 0.14, pan = 0.25) => {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6800;

    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.065);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    noise.connect(hp);
    hp.connect(g);
    g.connect(panner);
    panner.connect(masterBus);
    noise.start(time);
    noise.stop(time + 0.08);
  };

  const playChord = (freqs: number[], start: number, dur: number, panSpread = 0.35, warm = true) => {
    freqs.forEach((f, idx) => {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = warm ? 'triangle' : 'sawtooth';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(f, start);
      osc2.frequency.setValueAtTime(f * 1.003, start);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(warm ? 1650 : 2800, start);
      lp.frequency.exponentialRampToValueAtTime(warm ? 820 : 1200, start + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.045);
      g.gain.exponentialRampToValueAtTime(0.06, start + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.001, start + dur);

      const panner = ctx.createStereoPanner();
      const panOffset = ((idx / Math.max(1, freqs.length - 1)) * 2 - 1) * panSpread;
      panner.pan.value = panOffset;

      osc1.connect(lp);
      osc2.connect(lp);
      lp.connect(g);
      g.connect(panner);
      panner.connect(masterBus);

      osc1.start(start);
      osc2.start(start);
      osc1.stop(start + dur + 0.02);
      osc2.stop(start + dur + 0.02);
    });
  };

  const playBassNote = (freq: number, start: number, dur: number) => {
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    osc.type = 'sawtooth';
    sub.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    sub.frequency.setValueAtTime(freq, start);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, start);
    lp.frequency.exponentialRampToValueAtTime(160, start + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(0.26, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);

    osc.connect(lp);
    lp.connect(g);
    sub.connect(g);
    g.connect(masterBus);

    osc.start(start);
    sub.start(start);
    osc.stop(start + dur + 0.02);
    sub.stop(start + dur + 0.02);
  };

  if (trackId === 'analog-pulse') {
    const progression = [
      { bass: 55.0, chord: [220, 261.63, 329.63, 392] },
      { bass: 49.0, chord: [196, 246.94, 293.66, 392] },
      { bass: 43.65, chord: [174.61, 220, 261.63, 349.23] },
      { bass: 49.0, chord: [196, 246.94, 329.63, 392] },
    ];

    for (let b = 0; b < totalBeats; b++) {
      const t = b * beatSec;
      triggerKick(t, 1.15);
      if (b % 2 === 1) triggerSnare(t);
      triggerHat(t + beatSec * 0.5, 0.15, b % 2 === 0 ? -0.32 : 0.32);
      triggerHat(t + beatSec * 0.25, 0.06, -0.15);
      triggerHat(t + beatSec * 0.75, 0.08, 0.18);

      const bar = Math.floor(b / 4) % progression.length;
      const p = progression[bar];
      playBassNote(p.bass, t, beatSec * 0.44);
      playBassNote(p.bass * 2, t + beatSec * 0.5, beatSec * 0.38);

      if (b % 4 === 0) {
        playChord(p.chord, t, beatSec * 3.8, 0.42, false);
      }
    }
  } else if (trackId === 'warm-strings') {
    const progression = [
      { bass: 65.41, chord: [261.63, 329.63, 392.0, 493.88] },
      { bass: 55.0, chord: [220.0, 261.63, 329.63, 440.0] },
      { bass: 43.65, chord: [174.61, 220.0, 261.63, 349.23] },
      { bass: 49.0, chord: [196.0, 246.94, 293.66, 392.0] },
    ];

    for (let b = 0; b < totalBeats; b++) {
      const t = b * beatSec;
      if (b % 4 === 0 || b % 4 === 2) triggerKick(t, 0.85);
      if (b % 4 === 1 || b % 4 === 3) triggerHat(t, 0.09, 0.2);

      const bar = Math.floor(b / 4) % progression.length;
      const p = progression[bar];
      if (b % 2 === 0) {
        playBassNote(p.bass, t, beatSec * 1.8);
      }
      if (b % 4 === 0) {
        playChord(p.chord, t, beatSec * 3.9, 0.25, true);
      }
    }
  } else {
    // Midnight Rhodes & Sub Groove
    const progression = [
      { bass: 58.27, chord: [233.08, 277.18, 349.23, 415.3] },
      { bass: 51.91, chord: [207.65, 261.63, 311.13, 392.0] },
      { bass: 46.25, chord: [185.0, 233.08, 277.18, 349.23] },
      { bass: 51.91, chord: [207.65, 246.94, 311.13, 392.0] },
    ];

    for (let b = 0; b < totalBeats; b++) {
      const t = b * beatSec;
      if (b % 4 === 0 || b % 4 === 2) triggerKick(t, 0.98);
      if (b % 4 === 2) triggerKick(t + beatSec * 0.75, 0.72);
      if (b % 4 === 1 || b % 4 === 3) triggerSnare(t);

      triggerHat(t + beatSec * 0.25, 0.08, -0.22);
      triggerHat(t + beatSec * 0.5, 0.13, 0.28);
      triggerHat(t + beatSec * 0.75, 0.07, -0.15);

      const bar = Math.floor(b / 4) % progression.length;
      const p = progression[bar];
      if (b % 4 === 0) {
        playChord(p.chord, t, beatSec * 3.6, 0.35, true);
        playBassNote(p.bass, t, beatSec * 1.8);
      } else if (b % 4 === 2) {
        playBassNote(p.bass * 1.5, t + beatSec * 0.5, beatSec * 1.2);
      }
    }
  }

  return ctx.startRendering();
}
