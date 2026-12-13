#!/usr/bin/env python3
"""
Procedural + FluidSynth SFX & Foley Synthesis Pipeline for S4WN v3.

Synthesizes 41 high-craft medieval UI cues and spatial world Foley sounds
(physical modeling: modal resonators, Karplus-Strong plucked strings,
Minnaert water bubbles, slip-stick hinge creaks, stochastic ember pops,
and FluidSynth GM instruments for orchestral/brass fanfares).

All output is written under assets/audio/sfx/*.ogg (44.1 kHz, Vorbis -q:a 4,
peak <= -1.2 dBFS, <= 128 KB per asset).
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Iterable, Tuple

import numpy as np
from scipy import signal

from dsp_utils import (
    AUDIO_OUT,
    MidiBuilder,
    SR,
    apply_hall_reverb,
    encode_ogg,
    ensure_stereo,
    fade_edges,
    normalize_peak,
    pan_stereo,
    render_midi_fluidsynth,
    soft_limit,
)

SFX_OUT = AUDIO_OUT / "sfx"


# ---------------------------------------------------------------------------
# Pure DSP Building Blocks (Modal, Karplus-Strong, Filtered Noise, Minnaert)
# ---------------------------------------------------------------------------


def _sos_filter(audio: np.ndarray, kind: str, freq, order: int = 2) -> np.ndarray:
    nyq = SR * 0.5
    if isinstance(freq, (tuple, list)):
        wn = [max(20.0, min(nyq * 0.96, float(f))) / nyq for f in freq]
    else:
        wn = max(20.0, min(nyq * 0.96, float(freq))) / nyq
    sos = signal.butter(order, wn, btype=kind, output="sos")
    if audio.ndim == 1:
        return signal.sosfilt(sos, audio).astype(np.float32)
    out = np.empty_like(audio, dtype=np.float32)
    for ch in range(audio.shape[1]):
        out[:, ch] = signal.sosfilt(sos, audio[:, ch])
    return out


def modal_hit(
    dur: float,
    modes: Iterable[Tuple[float, float, float]],
    exc_dur_ms: float = 4.0,
    noise_mix: float = 0.25,
    seed: int = 1,
) -> np.ndarray:
    """Modal resonator bank excited by a crisp band-limited transient impulse."""
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    out = np.zeros(n, dtype=np.float64)
    for freq, amp, decay_s in modes:
        if freq >= SR * 0.45:
            continue
        phase = rng.uniform(0.0, 2.0 * math.pi)
        env = np.exp(-t / max(0.004, decay_s))
        # Subtle nonlinear attack chirp on strike modes
        pitch_sweep = freq * (1.0 + 0.03 * np.exp(-t / 0.004))
        inst_phase = 2.0 * math.pi * np.cumsum(pitch_sweep) / SR + phase
        out += amp * env * np.sin(inst_phase)

    # Short broadband strike transient shaped in upper-mids
    exc_n = min(n, max(16, int(exc_dur_ms * 0.001 * SR)))
    exc = rng.standard_normal(exc_n) * np.hanning(exc_n * 2)[exc_n:]
    exc_full = np.zeros(n, dtype=np.float64)
    exc_full[:exc_n] = exc
    exc_filt = _sos_filter(exc_full.astype(np.float32), "bandpass", (350.0, 5200.0), order=2)

    combined = out + noise_mix * exc_filt.astype(np.float64)
    return combined.astype(np.float32)


def karplus_strong(
    freq: float,
    dur: float,
    damping: float = 0.992,
    brightness: float = 0.65,
    seed: int = 7,
) -> np.ndarray:
    """Karplus-Strong physical string / wood pluck synthesis."""
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    delay = max(4, int(round(SR / max(30.0, freq))))
    buf = rng.uniform(-1.0, 1.0, delay).astype(np.float64)
    # Pre-soften initial noise burst according to pluck brightness
    if brightness < 0.99:
        b = 1.0 - brightness
        for i in range(1, delay):
            buf[i] = (1.0 - b) * buf[i] + b * buf[i - 1]
    buf -= np.mean(buf)

    out = np.zeros(n, dtype=np.float64)
    idx = 0
    prev = 0.0
    a = 0.5 + 0.35 * brightness
    for i in range(n):
        sample = buf[idx]
        out[i] = sample
        filtered = (a * sample + (1.0 - a) * prev) * damping
        prev = sample
        buf[idx] = filtered
        idx = (idx + 1) % delay
    return out.astype(np.float32)


def water_bubble(freq_start: float, dur: float, amp: float = 0.5, seed: int = 1) -> np.ndarray:
    """Minnaert resonant cavity bubble with upward pitch glide."""
    rng = np.random.default_rng(seed)
    n = max(64, int(dur * SR))
    t = np.arange(n, dtype=np.float64) / SR
    tau = dur * 0.28
    # Minnaert bubble rises in frequency as wall pressure stabilizes
    f_inst = freq_start * (1.0 + 0.38 * (1.0 - np.exp(-t / max(0.004, tau))))
    phase = 2.0 * math.pi * np.cumsum(f_inst) / SR + rng.uniform(0.0, math.pi)
    env = np.exp(-t / max(0.006, tau)) * (1.0 - np.exp(-t / 0.0012))
    return (amp * env * np.sin(phase)).astype(np.float32)


def _trim_silence(stereo: np.ndarray, thresh_db: float = -54.0, tail_ms: float = 35.0) -> np.ndarray:
    thresh = 10.0 ** (thresh_db / 20.0)
    peak_env = np.max(np.abs(stereo), axis=1)
    active = np.where(peak_env > thresh)[0]
    if len(active) == 0:
        return stereo
    start = max(0, int(active[0]) - int(0.004 * SR))
    end = min(len(stereo), int(active[-1]) + int(tail_ms * 0.001 * SR))
    return stereo[start:end]


def _render_cue(
    midi: MidiBuilder,
    reverb_level: float = 0.40,
    peak_db: float = -2.0,
    gain: float = 0.65,
) -> np.ndarray:
    audio, _ = render_midi_fluidsynth(
        midi,
        gain=gain,
        reverb_room=0.68,
        reverb_damp=0.40,
        reverb_width=0.88,
        reverb_level=reverb_level,
        chorus_level=0.25,
    )
    audio = _trim_silence(audio, thresh_db=-52.0, tail_ms=60.0)
    audio = _sos_filter(audio, "highpass", 42.0, order=2)
    audio = fade_edges(audio, fade_in_ms=2.0, fade_out_ms=35.0, sr=SR)
    audio = normalize_peak(audio, target_dbfs=peak_db)
    return soft_limit(audio, ceiling_db=-1.2)


def _finish_sfx(audio: np.ndarray, peak_db: float = -2.2, fade_out_ms: float = 18.0, reverb_wet: float = 0.12) -> np.ndarray:
    st = ensure_stereo(audio)
    if reverb_wet > 0.01:
        st = apply_hall_reverb(st, sr=SR, rt60=0.45, wet=reverb_wet, predelay_ms=8.0, damp_hz=4200.0)
    st = _sos_filter(st, "highpass", 35.0, order=2)
    st = normalize_peak(st, target_dbfs=peak_db)
    st = _trim_silence(st, thresh_db=-56.0, tail_ms=max(20.0, fade_out_ms))
    st = fade_edges(st, fade_in_ms=1.5, fade_out_ms=fade_out_ms, sr=SR)
    return soft_limit(st, ceiling_db=-1.2)


def _place(canvas: np.ndarray, clip: np.ndarray, offset_s: float, gain: float = 1.0, pan: float = 0.0) -> None:
    st = pan_stereo(clip * gain, pan=pan) if clip.ndim == 1 else ensure_stereo(clip * gain)
    idx = max(0, int(offset_s * SR))
    end = min(len(canvas), idx + len(st))
    if end > idx:
        canvas[idx:end] += st[: end - idx]


# ---------------------------------------------------------------------------
# 1. UI & Fanfare Cues (13 files)
# ---------------------------------------------------------------------------


def gen_ui_click(variant: int) -> np.ndarray:
    # Carved walnut parchment button tap (crisp wooden body, zero metallic harshness)
    pitch_scale = 1.0 if variant == 0 else 1.085
    body = modal_hit(
        0.085,
        modes=[
            (310.0 * pitch_scale, 0.75, 0.016),
            (690.0 * pitch_scale, 0.90, 0.012),
            (1340.0 * pitch_scale, 0.50, 0.008),
            (2420.0 * pitch_scale, 0.22, 0.005),
        ],
        exc_dur_ms=2.2,
        noise_mix=0.16,
        seed=10 + variant,
    )
    return _finish_sfx(body, peak_db=-5.0, fade_out_ms=12.0, reverb_wet=0.05)


def gen_ui_select() -> np.ndarray:
    # Warm harp fifth double-pluck (D5 -> A5) layered on soft wood block
    tap = modal_hit(0.14, [(440.0, 0.45, 0.014), (920.0, 0.30, 0.010)], exc_dur_ms=2.0, noise_mix=0.08, seed=21)
    p1 = karplus_strong(587.33, 0.22, damping=0.991, brightness=0.58, seed=22) * 0.55
    p2 = karplus_strong(880.00, 0.22, damping=0.992, brightness=0.62, seed=23) * 0.45
    canvas = np.zeros((int(0.28 * SR), 2), dtype=np.float32)
    _place(canvas, tap, 0.0, gain=0.45, pan=-0.06)
    _place(canvas, p1, 0.0, gain=0.80, pan=-0.10)
    _place(canvas, p2, 0.055, gain=0.85, pan=0.12)
    return _finish_sfx(canvas, peak_db=-4.2, fade_out_ms=22.0, reverb_wet=0.16)


def gen_ui_build(variant: int) -> np.ndarray:
    # Solid oak carpenter mallet placement + timber peg knock
    ps = 1.0 if variant == 0 else 0.92
    canvas = np.zeros((int(0.38 * SR), 2), dtype=np.float32)
    thud = modal_hit(
        0.24,
        [
            (92.0 * ps, 0.95, 0.055),
            (184.0 * ps, 0.65, 0.036),
            (370.0 * ps, 0.35, 0.020),
            (840.0 * ps, 0.18, 0.011),
        ],
        exc_dur_ms=4.5,
        noise_mix=0.22,
        seed=30 + variant,
    )
    knock = modal_hit(
        0.18,
        [(265.0 * ps, 0.70, 0.024), (580.0 * ps, 0.48, 0.015), (1180.0 * ps, 0.25, 0.009)],
        exc_dur_ms=2.5,
        noise_mix=0.18,
        seed=40 + variant,
    )
    _place(canvas, thud, 0.0, gain=0.95, pan=-0.05)
    _place(canvas, knock, 0.095, gain=0.68, pan=0.08)
    return _finish_sfx(canvas, peak_db=-2.5, fade_out_ms=25.0, reverb_wet=0.14)


def gen_ui_complete() -> np.ndarray:
    # Warm celesta + orchestral harp + mellow horn rising triad (D4 -> A4 -> D5 -> F#5)
    midi = MidiBuilder(bpm=128.0, seed=51)
    midi.setup_channel(0, program=46, pan=44, reverb=62, volume=114)  # Harp
    midi.setup_channel(1, program=8, pan=84, reverb=68, volume=96)    # Celesta
    midi.setup_channel(2, program=60, pan=64, reverb=64, volume=86)   # French Horn pad
    notes = [(62, 0.0, 1.4, 88), (69, 0.16, 1.3, 92), (74, 0.32, 1.4, 96), (78, 0.48, 1.8, 102)]
    for p, st, dur, vel in notes:
        midi.note(0, p, st, dur, velocity=vel, humanize_ms=3.0)
        midi.note(1, p + 12, st + 0.02, dur * 0.9, velocity=vel - 14, humanize_ms=3.0)
    midi.note(2, 62, 0.32, 1.7, velocity=76)
    midi.note(2, 69, 0.32, 1.7, velocity=72)
    return _render_cue(midi, reverb_level=0.45, peak_db=-2.5, gain=0.68)


def gen_ui_error() -> np.ndarray:
    # Soft damped hollow wood double-tap (descending pitch: polite, never grating)
    canvas = np.zeros((int(0.32 * SR), 2), dtype=np.float32)
    k1 = modal_hit(0.14, [(210.0, 0.85, 0.024), (360.0, 0.35, 0.014)], exc_dur_ms=2.5, noise_mix=0.14, seed=61)
    k2 = modal_hit(0.16, [(162.0, 0.90, 0.032), (285.0, 0.30, 0.016)], exc_dur_ms=2.5, noise_mix=0.14, seed=62)
    _place(canvas, k1, 0.0, gain=0.80, pan=-0.06)
    _place(canvas, k2, 0.11, gain=0.90, pan=0.06)
    return _finish_sfx(canvas, peak_db=-4.0, fade_out_ms=22.0, reverb_wet=0.09)


def gen_ui_destroy() -> np.ndarray:
    # Demolish building: low timber fracture + stone rubble + dusty rumble
    rng = np.random.default_rng(71)
    n = int(0.68 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    boom = modal_hit(0.45, [(58.0, 1.0, 0.11), (112.0, 0.72, 0.075), (195.0, 0.45, 0.045)], exc_dur_ms=8.0, noise_mix=0.55, seed=72)
    _place(canvas, boom, 0.0, gain=1.0, pan=0.0)
    for i in range(9):
        t_off = 0.04 + i * 0.052 + rng.uniform(-0.015, 0.015)
        f0 = rng.uniform(140.0, 420.0)
        debris = modal_hit(0.16, [(f0, 0.65, 0.028), (f0 * 2.1, 0.38, 0.016)], exc_dur_ms=3.0, noise_mix=0.35, seed=80 + i)
        _place(canvas, debris, max(0.0, t_off), gain=rng.uniform(0.28, 0.62) * (1.0 - i * 0.06), pan=rng.uniform(-0.45, 0.45))
    dust = _sos_filter(rng.standard_normal(n).astype(np.float32), "lowpass", 620.0, order=2)
    t_arr = np.arange(n, dtype=np.float32) / SR
    dust *= np.exp(-t_arr / 0.24) * 0.32
    _place(canvas, dust, 0.0, gain=1.0, pan=0.0)
    return _finish_sfx(canvas, peak_db=-2.0, fade_out_ms=40.0, reverb_wet=0.18)


def gen_ui_alert() -> np.ndarray:
    # Town square bronze watchbell + mellow horn fifth warning
    midi = MidiBuilder(bpm=120.0, seed=91)
    midi.setup_channel(0, program=14, pan=56, reverb=70, volume=108)  # Tubular Bells
    midi.setup_channel(1, program=60, pan=72, reverb=65, volume=92)   # French Horn
    midi.note(0, 69, 0.0, 1.2, velocity=94, humanize_ms=2.0)   # A4
    midi.note(0, 74, 0.28, 1.5, velocity=98, humanize_ms=2.0)  # D5
    midi.note(1, 57, 0.02, 1.4, velocity=80, humanize_ms=2.0)  # A3
    return _render_cue(midi, reverb_level=0.46, peak_db=-2.2, gain=0.66)


def gen_ui_ping() -> np.ndarray:
    # Crisp glockenspiel map signal + warm wooden resonance
    midi = MidiBuilder(bpm=132.0, seed=101)
    midi.setup_channel(0, program=9, pan=64, reverb=62, volume=106)   # Glockenspiel
    midi.setup_channel(1, program=46, pan=58, reverb=60, volume=95)   # Harp harmonic
    midi.note(0, 81, 0.0, 0.7, velocity=92, humanize_ms=1.0)
    midi.note(1, 69, 0.0, 0.8, velocity=86, humanize_ms=1.0)
    return _render_cue(midi, reverb_level=0.40, peak_db=-3.2, gain=0.62)


def gen_ui_recruit() -> np.ndarray:
    # Cheerful barracks recruitment: military snare double + brass fifth salute
    midi = MidiBuilder(bpm=120.0, seed=111)
    midi.setup_channel(0, program=56, pan=56, reverb=60, volume=102)  # Trumpet
    midi.setup_channel(1, program=60, pan=72, reverb=62, volume=98)   # French Horn
    midi.drum(38, 0.0, velocity=76, humanize_ms=2.0)
    midi.drum(38, 0.14, velocity=90, humanize_ms=2.0)
    midi.drum(36, 0.28, velocity=95, humanize_ms=2.0)
    midi.note(0, 62, 0.28, 0.35, velocity=88, humanize_ms=2.0)
    midi.note(0, 69, 0.62, 1.0, velocity=98, humanize_ms=2.0)
    midi.note(1, 50, 0.28, 1.35, velocity=84, humanize_ms=2.0)
    midi.note(1, 57, 0.62, 1.0, velocity=88, humanize_ms=2.0)
    return _render_cue(midi, reverb_level=0.44, peak_db=-2.0, gain=0.65)


def gen_ui_victory() -> np.ndarray:
    # Triumphant Renaissance brass + strings + harp + timpani fanfare in D Major
    midi = MidiBuilder(bpm=112.0, seed=121)
    midi.setup_channel(0, program=61, pan=64, reverb=72, volume=112)  # Brass Section
    midi.setup_channel(1, program=60, pan=42, reverb=70, volume=106)  # French Horn
    midi.setup_channel(2, program=48, pan=84, reverb=76, volume=100)  # Strings
    midi.setup_channel(3, program=47, pan=58, reverb=65, volume=105)  # Timpani
    midi.setup_channel(4, program=46, pan=36, reverb=68, volume=96)   # Harp
    # Fanfare figure: D4-A4-D5  F#5-E5-F#5-A5!!
    mel = [
        (62, 0.0, 0.45, 92),
        (69, 0.48, 0.45, 96),
        (74, 0.96, 0.70, 104),
        (78, 1.72, 0.38, 102),
        (76, 2.12, 0.36, 98),
        (78, 2.50, 0.40, 106),
        (81, 2.94, 2.40, 114),
    ]
    for p, st, dur, vel in mel:
        midi.note(0, p, st, dur, velocity=vel, humanize_ms=3.0)
        midi.note(1, p - 12, st, dur, velocity=max(70, vel - 10), humanize_ms=3.0)
    # Full D Major orchestral bed on final cadence
    for p in (50, 57, 62, 66, 69, 74):
        midi.note(2, p, 2.94, 2.50, velocity=94, humanize_ms=5.0)
    midi.note(3, 38, 0.0, 0.6, velocity=95)
    midi.note(3, 45, 0.96, 0.6, velocity=98)
    midi.note(3, 38, 2.94, 1.4, velocity=110)
    for idx_h, p_h in enumerate((50, 57, 62, 66, 69, 74)):
        midi.note(4, p_h, 2.94 + idx_h * 0.045, 2.20 - idx_h * 0.045, velocity=92)
    return _render_cue(midi, reverb_level=0.52, peak_db=-1.6, gain=0.62)


def gen_ui_defeat() -> np.ndarray:
    # Somber medieval minor descent (low cello + French horn + soft timpani roll)
    midi = MidiBuilder(bpm=76.0, seed=131)
    midi.setup_channel(0, program=42, pan=54, reverb=74, volume=106)  # Cello
    midi.setup_channel(1, program=60, pan=74, reverb=72, volume=96)   # French Horn
    midi.setup_channel(2, program=47, pan=64, reverb=68, volume=92)   # Timpani
    midi.note(0, 50, 0.0, 1.0, velocity=86)   # D3
    midi.note(0, 48, 0.95, 0.9, velocity=82)  # C3
    midi.note(0, 46, 1.85, 0.9, velocity=78)  # Bb2
    midi.note(0, 45, 2.75, 1.9, velocity=74)  # A2
    midi.note(1, 62, 0.0, 1.2, velocity=74)
    midi.note(1, 60, 1.15, 1.1, velocity=70)
    midi.note(1, 57, 2.25, 2.3, velocity=68)
    midi.note(2, 38, 0.0, 1.0, velocity=84)
    midi.note(2, 33, 2.75, 1.6, velocity=76)
    return _render_cue(midi, reverb_level=0.52, peak_db=-2.2, gain=0.64)


# ---------------------------------------------------------------------------
# 2. World Foley Sounds (28 files)
# ---------------------------------------------------------------------------


def gen_axe_chop(variant: int) -> np.ndarray:
    ps = [1.0, 1.07, 0.93][variant]
    canvas = np.zeros((int(0.32 * SR), 2), dtype=np.float32)
    # 1. Sharp wedge bite into green oak
    bite = modal_hit(
        0.16,
        [
            (135.0 * ps, 0.92, 0.032),
            (295.0 * ps, 0.85, 0.022),
            (640.0 * ps, 0.62, 0.013),
            (1420.0 * ps, 0.34, 0.008),
            (2900.0 * ps, 0.16, 0.004),
        ],
        exc_dur_ms=3.2,
        noise_mix=0.32,
        seed=200 + variant,
    )
    # 2. Flying woodchip snap 35ms later
    chip = modal_hit(
        0.11,
        [(520.0 * ps, 0.45, 0.015), (1240.0 * ps, 0.38, 0.009)],
        exc_dur_ms=2.0,
        noise_mix=0.22,
        seed=210 + variant,
    )
    _place(canvas, bite, 0.0, gain=1.0, pan=0.0)
    _place(canvas, chip, 0.038 + variant * 0.006, gain=0.45, pan=0.18 if variant != 1 else -0.18)
    return _finish_sfx(canvas, peak_db=-2.0, fade_out_ms=20.0, reverb_wet=0.14)


def gen_tree_fall() -> np.ndarray:
    rng = np.random.default_rng(220)
    n = int(1.65 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    # Stage 1: Fiber snapping cracks (0.0 .. 0.45s)
    for i, t_c in enumerate([0.02, 0.14, 0.25, 0.34]):
        crack = modal_hit(
            0.14,
            [(340.0 + i * 75, 0.7, 0.018), (980.0 + i * 110, 0.55, 0.012), (2100.0, 0.3, 0.006)],
            exc_dur_ms=3.0,
            noise_mix=0.45,
            seed=221 + i,
        )
        _place(canvas, crack, t_c, gain=0.45 + i * 0.10, pan=-0.12 + i * 0.06)

    # Stage 2: Groaning trunk hinge (0.15 .. 0.85s)
    t_arr = np.arange(int(0.75 * SR), dtype=np.float64) / SR
    f_creak = 115.0 + 38.0 * np.sin(2.0 * math.pi * 2.8 * t_arr)
    creak_wave = np.sin(2.0 * math.pi * np.cumsum(f_creak) / SR) + 0.55 * np.sin(4.0 * math.pi * np.cumsum(f_creak) / SR)
    creak_env = np.sin(math.pi * np.clip(t_arr / 0.72, 0.0, 1.0)) ** 1.4
    _place(canvas, (creak_wave * creak_env * 0.28).astype(np.float32), 0.15, gain=0.75, pan=0.0)

    # Stage 3: Falling pine needle air rush -> heavy earth impact at 0.96s
    rush_n = int(0.85 * SR)
    rush = _sos_filter(rng.standard_normal(rush_n).astype(np.float32), "bandpass", (320.0, 2400.0), order=2)
    t_r = np.linspace(0.0, 1.0, rush_n, dtype=np.float32)
    rush *= (t_r ** 1.8) * np.exp(-np.maximum(0.0, t_r - 0.72) * 8.0) * 0.55
    _place(canvas, rush, 0.26, gain=0.85, pan=0.08)

    impact = modal_hit(
        0.55,
        [(52.0, 1.0, 0.14), (96.0, 0.82, 0.095), (175.0, 0.52, 0.055), (340.0, 0.28, 0.030)],
        exc_dur_ms=10.0,
        noise_mix=0.65,
        seed=230,
    )
    _place(canvas, impact, 0.95, gain=1.15, pan=0.0)
    # Branch bounce at 1.18s
    bounce = modal_hit(0.28, [(110.0, 0.55, 0.045), (260.0, 0.35, 0.024)], exc_dur_ms=5.0, noise_mix=0.45, seed=231)
    _place(canvas, bounce, 1.18, gain=0.55, pan=-0.18)
    return _finish_sfx(canvas, peak_db=-1.5, fade_out_ms=45.0, reverb_wet=0.22)


def gen_sapling_plant() -> np.ndarray:
    rng = np.random.default_rng(240)
    n = int(0.38 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    # Soft soil pat + fresh twig/leaf rustle + tiny hopeful harp note
    pat = modal_hit(0.14, [(115.0, 0.75, 0.025), (220.0, 0.42, 0.016)], exc_dur_ms=6.0, noise_mix=0.45, seed=241)
    rustle_n = int(0.18 * SR)
    rustle = _sos_filter(rng.standard_normal(rustle_n).astype(np.float32), "bandpass", (1400.0, 5800.0), order=2)
    rustle *= np.hanning(rustle_n).astype(np.float32) * 0.42
    chime = karplus_strong(783.99, 0.24, damping=0.990, brightness=0.55, seed=242)
    _place(canvas, pat, 0.0, gain=0.80, pan=-0.05)
    _place(canvas, rustle, 0.04, gain=0.75, pan=0.10)
    _place(canvas, chime, 0.08, gain=0.42, pan=0.05)
    return _finish_sfx(canvas, peak_db=-3.5, fade_out_ms=25.0, reverb_wet=0.12)


def gen_hammer_build(variant: int) -> np.ndarray:
    ps = [1.0, 1.09, 0.94][variant]
    canvas = np.zeros((int(0.28 * SR), 2), dtype=np.float32)
    hit = modal_hit(
        0.22,
        [
            (155.0 * ps, 0.90, 0.032),
            (360.0 * ps, 0.78, 0.020),
            (890.0 * ps, 0.55, 0.012),
            (1980.0 * ps, 0.42, 0.008),
            (3600.0 * ps, 0.24, 0.005),
        ],
        exc_dur_ms=2.8,
        noise_mix=0.24,
        seed=250 + variant,
    )
    _place(canvas, hit, 0.0, gain=1.0, pan=0.0)
    if variant == 2:
        tap2 = modal_hit(
            0.14,
            [(180.0, 0.55, 0.022), (460.0, 0.45, 0.014), (1120.0, 0.30, 0.008)],
            exc_dur_ms=2.2,
            noise_mix=0.18,
            seed=255,
        )
        _place(canvas, tap2, 0.115, gain=0.58, pan=0.12)
    return _finish_sfx(canvas, peak_db=-2.2, fade_out_ms=18.0, reverb_wet=0.13)


def gen_pickaxe_clink(variant: int) -> np.ndarray:
    rng = np.random.default_rng(260 + variant)
    ps = [1.0, 1.11, 0.90][variant]
    canvas = np.zeros((int(0.36 * SR), 2), dtype=np.float32)
    # High-Q steel pick tip ringing against hard mountain granite + pebble scatter
    ring = modal_hit(
        0.30,
        [
            (1480.0 * ps, 0.85, 0.085),
            (2390.0 * ps, 0.92, 0.072),
            (3720.0 * ps, 0.65, 0.048),
            (5150.0 * ps, 0.35, 0.028),
            (240.0 * ps, 0.45, 0.022),
        ],
        exc_dur_ms=2.0,
        noise_mix=0.22,
        seed=265 + variant,
    )
    _place(canvas, ring, 0.0, gain=0.95, pan=0.0)
    for i in range(4):
        f_pebble = rng.uniform(1600.0, 3800.0)
        pebble = modal_hit(0.06, [(f_pebble, 0.6, 0.012), (f_pebble * 1.6, 0.4, 0.008)], exc_dur_ms=1.5, noise_mix=0.3, seed=270 + variant * 10 + i)
        _place(canvas, pebble, 0.055 + i * 0.036 + rng.uniform(0.0, 0.015), gain=0.26, pan=rng.uniform(-0.35, 0.35))
    return _finish_sfx(canvas, peak_db=-2.2, fade_out_ms=24.0, reverb_wet=0.18)


def gen_anvil_clang(variant: int) -> np.ndarray:
    ps = 1.0 if variant == 0 else 1.06
    canvas = np.zeros((int(0.68 * SR), 2), dtype=np.float32)
    # Classic blacksmith forged iron anvil bell modes (non-integer ratios -> bright ringing steel)
    clang = modal_hit(
        0.64,
        [
            (540.0 * ps, 0.65, 0.14),
            (1185.0 * ps, 0.95, 0.22),
            (1760.0 * ps, 0.88, 0.18),
            (2790.0 * ps, 0.58, 0.12),
            (4120.0 * ps, 0.34, 0.08),
            (180.0 * ps, 0.50, 0.025),
        ],
        exc_dur_ms=2.2,
        noise_mix=0.18,
        seed=280 + variant,
    )
    _place(canvas, clang, 0.0, gain=1.0, pan=0.0)
    return _finish_sfx(canvas, peak_db=-2.0, fade_out_ms=35.0, reverb_wet=0.20)


def gen_saw_stroke() -> np.ndarray:
    rng = np.random.default_rng(290)
    n = int(0.54 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    # Two-part forward & pull crosscut saw rasp over resonant pine lumber
    for idx_s, (t0, dur, base_f, pan) in enumerate([(0.0, 0.23, 680.0, -0.10), (0.27, 0.24, 590.0, 0.10)]):
        sn = int(dur * SR)
        t = np.arange(sn, dtype=np.float64) / SR
        raw = rng.standard_normal(sn).astype(np.float32)
        teeth = 0.65 + 0.35 * np.sin(2.0 * math.pi * (42.0 + idx_s * 6.0) * t)
        rasp = _sos_filter(raw, "bandpass", (base_f * 0.7, base_f * 2.8), order=2)
        wood_body = _sos_filter(raw, "bandpass", (190.0, 420.0), order=2)
        env = np.sin(math.pi * (t / dur)) ** 0.85
        stroke = (rasp * teeth * 0.72 + wood_body * 0.45) * env.astype(np.float32)
        _place(canvas, stroke, t0, gain=1.0, pan=pan)
    return _finish_sfx(canvas, peak_db=-2.5, fade_out_ms=22.0, reverb_wet=0.12)


def gen_scythe_swish() -> np.ndarray:
    rng = np.random.default_rng(300)
    n = int(0.42 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    # Smooth rising-then-falling velocity sweep through dry golden grain
    noise = rng.standard_normal(n).astype(np.float32)
    lo = _sos_filter(noise, "bandpass", (600.0, 1800.0), order=2)
    hi = _sos_filter(noise, "bandpass", (2200.0, 5600.0), order=2)
    env = np.exp(-((t - 0.17) ** 2) / (2.0 * 0.065 ** 2))
    straw = _sos_filter(rng.standard_normal(n).astype(np.float32), "bandpass", (3200.0, 7200.0), order=2) * np.exp(-((t - 0.22) ** 2) / (2.0 * 0.045 ** 2))
    sweep = (lo * 0.55 + hi * 0.85) * env.astype(np.float32) + straw * 0.35
    return _finish_sfx(pan_stereo(sweep, 0.0), peak_db=-3.0, fade_out_ms=25.0, reverb_wet=0.11)


def gen_water_splash() -> np.ndarray:
    rng = np.random.default_rng(310)
    n = int(0.56 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    # Initial bucket/oar surface slap + descending chorus of Minnaert bubbles
    slap = _sos_filter(rng.standard_normal(int(0.24 * SR)).astype(np.float32), "bandpass", (260.0, 2200.0), order=2)
    t_s = np.arange(len(slap), dtype=np.float32) / SR
    slap *= np.exp(-t_s / 0.055) * 0.75
    _place(canvas, slap, 0.0, gain=0.95, pan=0.0)
    for i in range(18):
        t0 = 0.025 + i * 0.022 + rng.uniform(-0.008, 0.012)
        f0 = rng.uniform(380.0, 1450.0)
        bdur = rng.uniform(0.035, 0.085)
        bub = water_bubble(f0, bdur, amp=rng.uniform(0.25, 0.55) * (1.0 - i * 0.035), seed=320 + i)
        _place(canvas, bub, max(0.0, t0), gain=0.85, pan=rng.uniform(-0.35, 0.35))
    return _finish_sfx(canvas, peak_db=-2.5, fade_out_ms=30.0, reverb_wet=0.18)


def gen_mill_turn() -> np.ndarray:
    rng = np.random.default_rng(340)
    n = int(0.86 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    # Slow heavy oak gear creak + stone millstone rumble
    rumble = _sos_filter(rng.standard_normal(n).astype(np.float32), "bandpass", (55.0, 220.0), order=2)
    lfo = 0.5 + 0.5 * np.sin(2.0 * math.pi * 1.3 * t)
    env = np.sin(math.pi * t / (n / SR)) ** 0.75
    # Low pitch slip-stick oak axle groan
    f_creak = 82.0 + 18.0 * np.sin(2.0 * math.pi * 2.1 * t)
    creak = (
        np.sin(2.0 * math.pi * np.cumsum(f_creak) / SR) * 0.45
        + np.sin(4.0 * math.pi * np.cumsum(f_creak) / SR) * 0.25
    ) * np.exp(-((t - 0.38) ** 2) / (2.0 * 0.16 ** 2))
    out = rumble * (0.45 + 0.35 * lfo.astype(np.float32)) + creak.astype(np.float32) * 0.42
    out *= env.astype(np.float32)
    return _finish_sfx(pan_stereo(out, 0.0), peak_db=-3.0, fade_out_ms=35.0, reverb_wet=0.16)


def gen_furnace_crackle() -> np.ndarray:
    rng = np.random.default_rng(350)
    n = int(0.75 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    # Warm bellows draught + glowing charcoal roar + crisp ember snaps
    roar = _sos_filter(rng.standard_normal(n).astype(np.float32), "bandpass", (95.0, 520.0), order=2)
    t = np.arange(n, dtype=np.float32) / SR
    roar *= np.sin(math.pi * t / (n / SR)) ** 0.6 * 0.65
    _place(canvas, roar, 0.0, gain=0.95, pan=0.0)
    for i in range(16):
        t0 = rng.uniform(0.03, 0.64)
        snap_f = rng.uniform(1800.0, 5200.0)
        pop = modal_hit(0.045, [(snap_f, 0.75, 0.007), (snap_f * 1.4, 0.45, 0.004)], exc_dur_ms=1.2, noise_mix=0.45, seed=360 + i)
        _place(canvas, pop, t0, gain=rng.uniform(0.25, 0.65), pan=rng.uniform(-0.35, 0.35))
    return _finish_sfx(canvas, peak_db=-2.8, fade_out_ms=35.0, reverb_wet=0.14)


def gen_item_pickup() -> np.ndarray:
    canvas = np.zeros((int(0.24 * SR), 2), dtype=np.float32)
    tap = modal_hit(0.11, [(290.0, 0.6, 0.015), (620.0, 0.45, 0.010)], exc_dur_ms=2.0, noise_mix=0.2, seed=380)
    pluck = karplus_strong(523.25, 0.18, damping=0.988, brightness=0.55, seed=381)
    _place(canvas, tap, 0.0, gain=0.75, pan=-0.06)
    _place(canvas, pluck, 0.025, gain=0.55, pan=0.08)
    return _finish_sfx(canvas, peak_db=-3.5, fade_out_ms=20.0, reverb_wet=0.10)


def gen_item_drop() -> np.ndarray:
    canvas = np.zeros((int(0.26 * SR), 2), dtype=np.float32)
    thud = modal_hit(0.18, [(118.0, 0.90, 0.032), (245.0, 0.62, 0.018), (520.0, 0.25, 0.009)], exc_dur_ms=3.5, noise_mix=0.28, seed=390)
    _place(canvas, thud, 0.0, gain=1.0, pan=0.0)
    return _finish_sfx(canvas, peak_db=-2.8, fade_out_ms=22.0, reverb_wet=0.11)


def gen_door_creak() -> np.ndarray:
    n = int(0.48 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    # Slip-stick iron hinge resonance rising & settling + latch click
    f_slip = 175.0 + 95.0 * np.sin(math.pi * t / 0.40) + 14.0 * np.sin(2.0 * math.pi * 24.0 * t)
    phase = 2.0 * math.pi * np.cumsum(f_slip) / SR
    creak = (
        np.sin(phase) * 0.55
        + np.sin(2.0 * phase) * 0.42
        + np.sin(3.0 * phase) * 0.22
    )
    creak_env = np.sin(math.pi * np.clip(t / 0.40, 0.0, 1.0)) ** 1.1
    canvas = np.zeros((n, 2), dtype=np.float32)
    _place(canvas, (creak * creak_env).astype(np.float32), 0.0, gain=0.65, pan=-0.08)
    latch = modal_hit(0.10, [(420.0, 0.70, 0.015), (1050.0, 0.45, 0.008)], exc_dur_ms=1.8, noise_mix=0.2, seed=400)
    _place(canvas, latch, 0.36, gain=0.55, pan=0.08)
    return _finish_sfx(canvas, peak_db=-3.2, fade_out_ms=25.0, reverb_wet=0.14)


def gen_sword_clash(variant: int) -> np.ndarray:
    rng = np.random.default_rng(410 + variant)
    ps = [1.0, 1.12, 0.91][variant]
    canvas = np.zeros((int(0.42 * SR), 2), dtype=np.float32)
    # Metallic scrape transient + dense high steel partial cluster
    ring = modal_hit(
        0.38,
        [
            (1320.0 * ps, 0.72, 0.085),
            (2180.0 * ps, 0.95, 0.095),
            (3140.0 * ps, 0.80, 0.068),
            (4620.0 * ps, 0.52, 0.042),
            (6100.0 * ps, 0.24, 0.022),
            (190.0 * ps, 0.42, 0.020),
        ],
        exc_dur_ms=3.5,
        noise_mix=0.40,
        seed=415 + variant,
    )
    scrape_n = int(0.08 * SR)
    scrape = _sos_filter(rng.standard_normal(scrape_n).astype(np.float32), "bandpass", (2400.0, 6800.0), order=2)
    scrape *= np.hanning(scrape_n).astype(np.float32) * 0.55
    _place(canvas, scrape, 0.0, gain=0.80, pan=-0.10)
    _place(canvas, ring, 0.015, gain=1.0, pan=0.08)
    return _finish_sfx(canvas, peak_db=-1.8, fade_out_ms=25.0, reverb_wet=0.18)


def gen_bow_twang(variant: int) -> np.ndarray:
    rng = np.random.default_rng(430 + variant)
    ps = 1.0 if variant == 0 else 1.08
    canvas = np.zeros((int(0.38 * SR), 2), dtype=np.float32)
    # Sine-tense gut string release + yew limb thump + brief air zip
    twang = karplus_strong(168.0 * ps, 0.30, damping=0.986, brightness=0.45, seed=431 + variant)
    limb = modal_hit(0.14, [(125.0 * ps, 0.70, 0.028), (280.0 * ps, 0.45, 0.015)], exc_dur_ms=2.5, noise_mix=0.18, seed=432 + variant)
    zip_n = int(0.16 * SR)
    arrow_zip = _sos_filter(rng.standard_normal(zip_n).astype(np.float32), "bandpass", (1900.0, 5200.0), order=2)
    t_z = np.arange(zip_n, dtype=np.float32) / SR
    arrow_zip *= np.exp(-t_z / 0.038) * 0.45
    _place(canvas, twang, 0.0, gain=0.95, pan=-0.05)
    _place(canvas, limb, 0.0, gain=0.65, pan=0.05)
    _place(canvas, arrow_zip, 0.028, gain=0.85, pan=0.15)
    return _finish_sfx(canvas, peak_db=-2.2, fade_out_ms=22.0, reverb_wet=0.14)


def gen_war_horn() -> np.ndarray:
    # FluidSynth deep medieval brass war horn unison -> rising fifth (D3 -> A3)
    midi = MidiBuilder(bpm=96.0, seed=450)
    midi.setup_channel(0, program=60, pan=60, reverb=78, volume=114)  # French Horn
    midi.setup_channel(1, program=58, pan=68, reverb=74, volume=102)  # Tuba / Bass Brass
    midi.note(0, 50, 0.0, 0.75, velocity=98, humanize_ms=2.0)   # D3
    midi.note(0, 57, 0.70, 1.85, velocity=112, humanize_ms=2.0) # A3
    midi.note(1, 38, 0.0, 2.50, velocity=100, humanize_ms=2.0)  # D2
    for beat_cc, val_cc in [(0.70, 104), (1.10, 118), (1.60, 124), (2.20, 100), (2.55, 78)]:
        midi.cc(0, beat_cc, 11, val_cc)
    return _render_cue(midi, reverb_level=0.56, peak_db=-1.6, gain=0.65)


def gen_siege_hit() -> np.ndarray:
    rng = np.random.default_rng(460)
    n = int(0.95 * SR)
    canvas = np.zeros((n, 2), dtype=np.float32)
    # Sub-bass catapult boulder thud + cracking timber + tumbling stones
    sub = modal_hit(0.65, [(42.0, 1.0, 0.16), (78.0, 0.88, 0.11), (145.0, 0.55, 0.06)], exc_dur_ms=10.0, noise_mix=0.70, seed=461)
    _place(canvas, sub, 0.0, gain=1.1, pan=0.0)
    blast = _sos_filter(rng.standard_normal(int(0.55 * SR)).astype(np.float32), "lowpass", 950.0, order=2)
    t_b = np.arange(len(blast), dtype=np.float32) / SR
    blast *= np.exp(-t_b / 0.14) * 0.65
    _place(canvas, blast, 0.0, gain=0.90, pan=0.0)
    for i in range(10):
        t0 = 0.05 + i * 0.068 + rng.uniform(-0.015, 0.02)
        f0 = rng.uniform(160.0, 620.0)
        chunk = modal_hit(0.15, [(f0, 0.7, 0.024), (f0 * 2.2, 0.45, 0.014)], exc_dur_ms=3.0, noise_mix=0.35, seed=470 + i)
        _place(canvas, chunk, max(0.0, t0), gain=rng.uniform(0.30, 0.65) * (1.0 - i * 0.05), pan=rng.uniform(-0.45, 0.45))
    return _finish_sfx(canvas, peak_db=-1.4, fade_out_ms=45.0, reverb_wet=0.22)


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------


def build_all_sfx() -> dict[str, int]:
    SFX_OUT.mkdir(parents=True, exist_ok=True)
    builders = {
        # UI & Fanfare (13)
        "ui_click_0": lambda: gen_ui_click(0),
        "ui_click_1": lambda: gen_ui_click(1),
        "ui_select": gen_ui_select,
        "ui_build_0": lambda: gen_ui_build(0),
        "ui_build_1": lambda: gen_ui_build(1),
        "ui_complete": gen_ui_complete,
        "ui_error": gen_ui_error,
        "ui_destroy": gen_ui_destroy,
        "ui_alert": gen_ui_alert,
        "ui_ping": gen_ui_ping,
        "ui_recruit": gen_ui_recruit,
        "ui_victory": gen_ui_victory,
        "ui_defeat": gen_ui_defeat,
        # World Foley (28)
        "axe_chop_0": lambda: gen_axe_chop(0),
        "axe_chop_1": lambda: gen_axe_chop(1),
        "axe_chop_2": lambda: gen_axe_chop(2),
        "tree_fall": gen_tree_fall,
        "sapling_plant": gen_sapling_plant,
        "hammer_build_0": lambda: gen_hammer_build(0),
        "hammer_build_1": lambda: gen_hammer_build(1),
        "hammer_build_2": lambda: gen_hammer_build(2),
        "pickaxe_clink_0": lambda: gen_pickaxe_clink(0),
        "pickaxe_clink_1": lambda: gen_pickaxe_clink(1),
        "pickaxe_clink_2": lambda: gen_pickaxe_clink(2),
        "anvil_clang_0": lambda: gen_anvil_clang(0),
        "anvil_clang_1": lambda: gen_anvil_clang(1),
        "saw_stroke": gen_saw_stroke,
        "scythe_swish": gen_scythe_swish,
        "water_splash": gen_water_splash,
        "mill_turn": gen_mill_turn,
        "furnace_crackle": gen_furnace_crackle,
        "item_pickup": gen_item_pickup,
        "item_drop": gen_item_drop,
        "door_creak": gen_door_creak,
        "sword_clash_0": lambda: gen_sword_clash(0),
        "sword_clash_1": lambda: gen_sword_clash(1),
        "sword_clash_2": lambda: gen_sword_clash(2),
        "bow_twang_0": lambda: gen_bow_twang(0),
        "bow_twang_1": lambda: gen_bow_twang(1),
        "war_horn": gen_war_horn,
        "siege_hit": gen_siege_hit,
    }

    sizes: dict[str, int] = {}
    for name, fn in builders.items():
        audio = fn()
        out_path = SFX_OUT / f"{name}.ogg"
        size = encode_ogg(audio, SR, out_path, quality=4.0)
        sizes[name] = size
        print(f"[build_sfx] {out_path.name:22s} -> {len(audio)/SR:4.2f}s, {size/1024:6.1f} KB")
    return sizes


if __name__ == "__main__":
    build_all_sfx()
