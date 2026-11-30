/**
 * S4WN v2 — Procedural Medieval Foley Synthesizer (Web Audio API)
 *
 * Synthesizes warm, tactile Settlers-IV-style animation & production sounds
 * from scratch using layered filtered noise bursts and pitched envelopes.
 * Zero external audio assets; natural pitch/gain jitter on every trigger.
 */

export type FoleySoundId =
  | 'door_creak'
  | 'axe_chop'
  | 'tree_fall'
  | 'sapling_plant'
  | 'pickaxe_clink'
  | 'scythe_swish'
  | 'item_pickup'
  | 'item_drop'
  | 'saw_stroke'
  | 'mill_turn'
  | 'furnace_crackle'
  | 'anvil_clang'
  | 'mine_hoist'
  | 'water_splash'
  | 'bee_buzz'
  | 'hammer_build'
  | 'bow_twang'
  | 'sword_clash'
  | 'war_horn'
  | 'siege_hit';

export const FOLEY_COOLDOWN_MS: Record<FoleySoundId, number> = {
  door_creak: 320,
  axe_chop: 160,
  tree_fall: 700,
  sapling_plant: 350,
  pickaxe_clink: 180,
  scythe_swish: 220,
  item_pickup: 180,
  item_drop: 180,
  saw_stroke: 480,
  mill_turn: 1100,
  furnace_crackle: 650,
  anvil_clang: 950,
  mine_hoist: 1200,
  water_splash: 450,
  bee_buzz: 1400,
  hammer_build: 240,
  bow_twang: 140,
  sword_clash: 140,
  war_horn: 3000,
  siege_hit: 260,
};

let cachedNoiseBuf: AudioBuffer | null = null;
let cachedNoiseCtx: AudioContext | null = null;

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuf && cachedNoiseCtx === ctx) return cachedNoiseBuf;
  const len = Math.floor(ctx.sampleRate * 1.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    ch[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuf = buf;
  cachedNoiseCtx = ctx;
  return buf;
}

function jitter(pct = 0.06): number {
  return 1 + (Math.random() * 2 - 1) * pct;
}

function playFilteredNoise(
  ctx: AudioContext,
  dest: AudioNode,
  startOffset: number,
  duration: number,
  freq: number,
  q: number,
  gainVal: number,
  filterType: BiquadFilterType = 'bandpass',
  freqEnd?: number,
): void {
  const now = ctx.currentTime + startOffset;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);
  src.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, now);
  if (freqEnd !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
  }
  filter.Q.value = q;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(gainVal, now + Math.min(0.015, duration * 0.2));
  env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(env);
  env.connect(dest);

  src.start(now, Math.random() * 0.6);
  src.stop(now + duration + 0.02);
}

function playToneBurst(
  ctx: AudioContext,
  dest: AudioNode,
  startOffset: number,
  duration: number,
  freqStart: number,
  freqEnd: number,
  gainVal: number,
  type: OscillatorType = 'triangle',
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
  }

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(gainVal, now + Math.min(0.01, duration * 0.15));
  env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(env);
  env.connect(dest);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Synthesize and play a spatialized medieval Foley sound into `dest`. */
export function triggerFoleySound(
  ctx: AudioContext,
  dest: AudioNode,
  id: FoleySoundId,
  volume: number,
  pan: number,
): void {
  const v = Math.max(0.01, Math.min(1, volume)) * jitter(0.08);
  const p = jitter(0.06);

  const outGain = ctx.createGain();
  outGain.gain.value = v;

  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    outGain.connect(panner);
    panner.connect(dest);
  } else {
    outGain.connect(dest);
  }

  switch (id) {
    case 'axe_chop':
      // Crisp woody knock + splinter transient
      playToneBurst(ctx, outGain, 0, 0.09, 260 * p, 95 * p, 0.42, 'triangle');
      playFilteredNoise(ctx, outGain, 0, 0.08, 1650 * p, 2.2, 0.28, 'bandpass', 620);
      break;

    case 'tree_fall':
      // 3-stage Settlers tree fall: timber creak -> leafy whoosh -> impact thud at 1.05s
      playToneBurst(ctx, outGain, 0.0, 0.42, 195 * p, 120 * p, 0.18, 'sawtooth');
      playFilteredNoise(ctx, outGain, 0.35, 0.65, 900 * p, 1.0, 0.24, 'bandpass', 320);
      playToneBurst(ctx, outGain, 1.02, 0.24, 115 * p, 42, 0.55, 'sine');
      playFilteredNoise(ctx, outGain, 1.02, 0.32, 420 * p, 0.9, 0.36, 'lowpass', 140);
      break;

    case 'door_creak':
      // Subtle wooden latch click + brief warm creak
      playToneBurst(ctx, outGain, 0, 0.04, 520 * p, 240 * p, 0.16, 'triangle');
      playToneBurst(ctx, outGain, 0.03, 0.18, 310 * p, 410 * p, 0.12, 'sawtooth');
      break;

    case 'sapling_plant':
      playFilteredNoise(ctx, outGain, 0, 0.16, 480 * p, 1.2, 0.24, 'lowpass', 180);
      playToneBurst(ctx, outGain, 0.04, 0.08, 160 * p, 90, 0.18, 'sine');
      break;

    case 'pickaxe_clink':
      // Bright metallic ping + rocky crunch
      playToneBurst(ctx, outGain, 0, 0.14, 2450 * p, 1980 * p, 0.22, 'sine');
      playToneBurst(ctx, outGain, 0, 0.09, 3680 * p, 3100 * p, 0.14, 'triangle');
      playFilteredNoise(ctx, outGain, 0.01, 0.11, 1200 * p, 1.8, 0.26, 'bandpass', 480);
      break;

    case 'scythe_swish':
      playFilteredNoise(ctx, outGain, 0, 0.22, 2600 * p, 1.4, 0.20, 'bandpass', 1100);
      break;

    case 'item_pickup':
      playToneBurst(ctx, outGain, 0, 0.07, 220 * p, 320 * p, 0.20, 'triangle');
      break;

    case 'item_drop':
      playToneBurst(ctx, outGain, 0, 0.09, 180 * p, 85 * p, 0.24, 'triangle');
      playFilteredNoise(ctx, outGain, 0, 0.06, 600 * p, 1.2, 0.14, 'lowpass');
      break;

    case 'saw_stroke':
      // Rhythmic rasping wood saw
      playFilteredNoise(ctx, outGain, 0, 0.24, 1500 * p, 2.6, 0.16, 'bandpass', 1900 * p);
      playFilteredNoise(ctx, outGain, 0.26, 0.20, 1800 * p, 2.6, 0.13, 'bandpass', 1300 * p);
      break;

    case 'mill_turn':
      // Gentle wooden sail whoosh + low stone rumble
      playFilteredNoise(ctx, outGain, 0, 0.55, 340 * p, 0.9, 0.15, 'lowpass', 180);
      playToneBurst(ctx, outGain, 0.05, 0.45, 78 * p, 68 * p, 0.12, 'triangle');
      break;

    case 'furnace_crackle':
      playFilteredNoise(ctx, outGain, 0, 0.18, 2200 * p, 3.0, 0.14, 'bandpass', 900);
      playFilteredNoise(ctx, outGain, 0.07, 0.12, 3100 * p, 4.0, 0.10, 'highpass');
      break;

    case 'anvil_clang':
      // Resonant metallic hammer-on-anvil ring
      playToneBurst(ctx, outGain, 0, 0.36, 1560 * p, 1520 * p, 0.24, 'triangle');
      playToneBurst(ctx, outGain, 0, 0.28, 2340 * p, 2300 * p, 0.16, 'sine');
      playToneBurst(ctx, outGain, 0, 0.07, 420 * p, 160 * p, 0.20, 'square');
      break;

    case 'mine_hoist':
      playToneBurst(ctx, outGain, 0, 0.34, 210 * p, 265 * p, 0.12, 'sawtooth');
      playFilteredNoise(ctx, outGain, 0.10, 0.16, 750 * p, 1.5, 0.12, 'bandpass');
      break;

    case 'water_splash':
      playFilteredNoise(ctx, outGain, 0, 0.28, 1200 * p, 1.2, 0.20, 'bandpass', 420);
      break;

    case 'bee_buzz':
      playToneBurst(ctx, outGain, 0, 0.42, 235 * p, 250 * p, 0.06, 'sawtooth');
      break;

    case 'hammer_build':
      playToneBurst(ctx, outGain, 0, 0.08, 340 * p, 140 * p, 0.26, 'triangle');
      playFilteredNoise(ctx, outGain, 0, 0.05, 1900 * p, 2.0, 0.16, 'bandpass');
      break;

    case 'bow_twang':
      playToneBurst(ctx, outGain, 0, 0.16, 440 * p, 190 * p, 0.20, 'triangle');
      playFilteredNoise(ctx, outGain, 0.02, 0.14, 2400 * p, 1.5, 0.14, 'bandpass', 900);
      break;

    case 'sword_clash':
      playToneBurst(ctx, outGain, 0, 0.20, 1950 * p, 1480 * p, 0.22, 'sawtooth');
      playFilteredNoise(ctx, outGain, 0, 0.14, 3200 * p, 2.2, 0.20, 'highpass');
      break;

    case 'war_horn':
      // Resonant medieval brass war horn (D3 -> A3 fifth call)
      playToneBurst(ctx, outGain, 0, 0.55, 146.8 * p, 146.8 * p, 0.26, 'sawtooth');
      playToneBurst(ctx, outGain, 0, 0.55, 293.6 * p, 293.6 * p, 0.14, 'triangle');
      playToneBurst(ctx, outGain, 0.42, 0.72, 220.0 * p, 216.0 * p, 0.28, 'sawtooth');
      playToneBurst(ctx, outGain, 0.42, 0.72, 440.0 * p, 434.0 * p, 0.14, 'triangle');
      break;

    case 'siege_hit':
      // Heavy boulder/cannonball thud + stone debris crackle
      playToneBurst(ctx, outGain, 0, 0.30, 125 * p, 42 * p, 0.34, 'sine');
      playFilteredNoise(ctx, outGain, 0, 0.26, 650 * p, 1.1, 0.28, 'lowpass', 180);
      playFilteredNoise(ctx, outGain, 0.03, 0.18, 2200 * p, 1.8, 0.16, 'bandpass', 700);
      break;
  }
}
