#!/usr/bin/env python3
"""
Procedural Spatial Ambience & Woodland Birdsong Pipeline for S4WN v3.

Synthesizes under assets/audio/ambience/:
- 4 seamless 18-second stereo biome loops (<= 280 KB each):
    amb_meadow.ogg   (sunlit breeze + warm meadow insect shimmer)
    amb_forest.ogg   (rich oak/pine leaf rustle + deep woodland canopy air)
    amb_water.ogg    (gentle shoreline lapping + crystal brook murmur)
    amb_mountain.ogg (cool alpine ridge wind + hollow granite canyon draft)
- 4 soothing syrinx-FM woodland birdsong phrases:
    amb_bird_0.ogg .. amb_bird_3.ogg
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import List, Tuple

import numpy as np
from scipy import signal

from dsp_utils import (
    AUDIO_OUT,
    SR,
    apply_hall_reverb,
    encode_ogg,
    fade_edges,
    make_seamless_loop,
    normalize_peak,
    normalize_rms,
    pan_stereo,
    soft_limit,
)

AMB_OUT = AUDIO_OUT / "ambience"


def _sos(audio: np.ndarray, kind: str, freq, order: int = 2) -> np.ndarray:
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


def _pink_noise(n: int, rng: np.random.Generator) -> np.ndarray:
    """Spectral 1/f pink noise via FFT shaping."""
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    scale = 1.0 / np.maximum(freqs, 18.0) ** 0.52
    scale[0] = 0.0
    pink = np.fft.irfft(spec * scale, n=n)
    pink /= max(1e-6, float(np.std(pink)))
    return pink.astype(np.float32)


def _slow_lfo(n: int, base_hz: float, seed: int) -> np.ndarray:
    """Periodic zero-seam modulation curve over exact buffer length n."""
    rng = np.random.default_rng(seed)
    dur_s = n / SR
    t = np.linspace(0.0, dur_s, n, endpoint=False, dtype=np.float64)
    val = np.zeros(n, dtype=np.float64)
    for harm in (1, 2, 3, 5):
        cycles = max(1, int(round(base_hz * dur_s * harm * 0.5)))
        phase = rng.uniform(0.0, 2.0 * math.pi)
        val += (1.0 / harm) * np.sin(2.0 * math.pi * cycles * (t / dur_s) + phase)
    val -= np.min(val)
    val /= max(1e-6, float(np.max(val)))
    return val.astype(np.float32)


def _stereo_decorrelated_bed(n: int, seed: int) -> np.ndarray:
    rng_l = np.random.default_rng(seed)
    rng_r = np.random.default_rng(seed + 101)
    l = _pink_noise(n, rng_l)
    r = _pink_noise(n, rng_r)
    return np.stack([l, r], axis=1)


# ---------------------------------------------------------------------------
# 4 Seamless 18s Stereo Biome Loops
# ---------------------------------------------------------------------------


def build_meadow_loop() -> np.ndarray:
    loop_dur = 18.0
    xfade = int(1.6 * SR)
    raw_len = int(loop_dur * SR) + xfade
    rng = np.random.default_rng(501)

    bed = _stereo_decorrelated_bed(raw_len, seed=502)
    breeze_low = _sos(bed, "bandpass", (85.0, 480.0), order=2)
    grass_sway = _sos(bed, "bandpass", (1100.0, 3400.0), order=2)

    gust_l = 0.45 + 0.55 * _slow_lfo(raw_len, 0.22, seed=503)[:, None]
    gust_r = 0.45 + 0.55 * _slow_lfo(raw_len, 0.24, seed=504)[:, None]
    gust = np.concatenate([gust_l, gust_r], axis=1)

    mix = breeze_low * 0.42 * (0.65 + 0.35 * gust) + grass_sway * 0.22 * gust

    # Soft distant sunlit meadow crickets (soft bell-shaped 4.1-4.5 kHz pulses)
    for i in range(18):
        pos = rng.uniform(0.8, loop_dur - 0.8)
        f_crk = rng.uniform(3950.0, 4450.0)
        pan = rng.uniform(-0.75, 0.75)
        for pulse in range(3):
            t0 = pos + pulse * 0.042
            pn = int(0.026 * SR)
            t = np.arange(pn, dtype=np.float64) / SR
            env = np.hanning(pn)
            chirp = np.sin(2.0 * math.pi * f_crk * t) * env * 0.032
            st = pan_stereo(chirp.astype(np.float32), pan=pan)
            idx = int(t0 * SR)
            if idx + pn < raw_len:
                mix[idx : idx + pn] += st

    loop = make_seamless_loop(mix, loop_len=int(loop_dur * SR), crossfade_samples=xfade)
    loop = normalize_rms(loop, target_dbfs=-27.0)
    return soft_limit(loop, ceiling_db=-3.0)


def build_forest_loop() -> np.ndarray:
    loop_dur = 18.0
    xfade = int(1.6 * SR)
    raw_len = int(loop_dur * SR) + xfade
    rng = np.random.default_rng(601)

    bed = _stereo_decorrelated_bed(raw_len, seed=602)
    canopy_air = _sos(bed, "bandpass", (110.0, 620.0), order=2)
    leaves = _sos(bed, "bandpass", (1800.0, 6200.0), order=2)

    # Asynchronous canopy swells L/R
    sw_l = (0.30 + 0.70 * _slow_lfo(raw_len, 0.19, seed=603))[:, None]
    sw_r = (0.30 + 0.70 * _slow_lfo(raw_len, 0.17, seed=604))[:, None]
    sw = np.concatenate([sw_l, sw_r], axis=1)

    mix = canopy_air * 0.44 * (0.6 + 0.4 * sw) + leaves * 0.34 * (sw ** 1.3)

    # Occasional soft branch rustle / distant woodpecker-soft knock in forest depth
    for i in range(6):
        pos = rng.uniform(1.2, loop_dur - 1.2)
        pan = rng.uniform(-0.8, 0.8)
        rn = int(0.35 * SR)
        rnoise = _sos(_pink_noise(rn, rng), "bandpass", (1500.0, 4800.0), order=2)
        rnoise *= np.hanning(rn).astype(np.float32) * 0.14
        idx = int(pos * SR)
        if idx + rn < raw_len:
            mix[idx : idx + rn] += pan_stereo(rnoise, pan=pan)

    loop = make_seamless_loop(mix, loop_len=int(loop_dur * SR), crossfade_samples=xfade)
    loop = normalize_rms(loop, target_dbfs=-25.5)
    return soft_limit(loop, ceiling_db=-3.0)


def build_water_loop() -> np.ndarray:
    loop_dur = 18.0
    xfade = int(1.8 * SR)
    raw_len = int(loop_dur * SR) + xfade
    rng = np.random.default_rng(701)

    bed = _stereo_decorrelated_bed(raw_len, seed=702)
    surf_body = _sos(bed, "bandpass", (130.0, 920.0), order=2)
    brook_shimmer = _sos(bed, "bandpass", (1200.0, 4400.0), order=2)

    # Rhythmic shoreline waves ~4.5s period + continuous soft babble
    t_arr = np.arange(raw_len, dtype=np.float64) / SR
    wave_l = 0.42 + 0.58 * (0.5 + 0.5 * np.sin(2.0 * math.pi * (t_arr / 4.5))) ** 1.6
    wave_r = 0.42 + 0.58 * (0.5 + 0.5 * np.sin(2.0 * math.pi * (t_arr / 4.5) + 0.45)) ** 1.6
    wave_env = np.stack([wave_l, wave_r], axis=1).astype(np.float32)

    mix = surf_body * 0.52 * wave_env + brook_shimmer * 0.24 * (0.55 + 0.45 * wave_env)

    # Subtle crystalline brook droplets across stereo field
    for i in range(42):
        t0 = rng.uniform(0.6, loop_dur - 0.6)
        f0 = rng.uniform(480.0, 1380.0)
        bdur = rng.uniform(0.030, 0.068)
        bn = int(bdur * SR)
        t = np.arange(bn, dtype=np.float64) / SR
        f_inst = f0 * (1.0 + 0.34 * (1.0 - np.exp(-t / 0.012)))
        bub = np.sin(2.0 * math.pi * np.cumsum(f_inst) / SR) * np.exp(-t / (bdur * 0.32)) * (1.0 - np.exp(-t / 0.0015))
        bub *= rng.uniform(0.035, 0.075)
        idx = int(t0 * SR)
        if idx + bn < raw_len:
            mix[idx : idx + bn] += pan_stereo(bub.astype(np.float32), pan=rng.uniform(-0.85, 0.85))

    loop = make_seamless_loop(mix, loop_len=int(loop_dur * SR), crossfade_samples=xfade)
    loop = normalize_rms(loop, target_dbfs=-24.5)
    return soft_limit(loop, ceiling_db=-2.8)


def build_mountain_loop() -> np.ndarray:
    loop_dur = 18.0
    xfade = int(1.6 * SR)
    raw_len = int(loop_dur * SR) + xfade

    bed = _stereo_decorrelated_bed(raw_len, seed=801)
    ridge_low = _sos(bed, "bandpass", (70.0, 260.0), order=2)
    ridge_howl = _sos(bed, "bandpass", (320.0, 620.0), order=3)
    ridge_air = _sos(bed, "bandpass", (800.0, 2200.0), order=2)

    sw1 = _slow_lfo(raw_len, 0.14, seed=802)[:, None]
    sw2 = _slow_lfo(raw_len, 0.16, seed=803)[:, None]
    sw = np.concatenate([sw1, sw2], axis=1)

    # Gentle haunting ridge whistle from narrow canyon draft
    howl_mod = (0.15 + 0.85 * sw ** 1.7)
    mix = ridge_low * 0.45 * (0.65 + 0.35 * sw) + ridge_howl * 0.28 * howl_mod + ridge_air * 0.18 * (sw ** 1.4)

    loop = make_seamless_loop(mix, loop_len=int(loop_dur * SR), crossfade_samples=xfade)
    loop = normalize_rms(loop, target_dbfs=-26.0)
    return soft_limit(loop, ceiling_db=-3.0)


# ---------------------------------------------------------------------------
# 4 Soothing Syrinx-FM Woodland Birdsong Phrases
# ---------------------------------------------------------------------------


def _syrinx_note(
    dur: float,
    f_start: float,
    f_mid: float,
    f_end: float,
    vib_hz: float = 0.0,
    vib_depth: float = 0.0,
    fm_ratio: float = 1.8,
    fm_index: float = 0.18,
    seed: int = 1,
) -> np.ndarray:
    n = max(64, int(dur * SR))
    t = np.linspace(0.0, 1.0, n, dtype=np.float64)
    # Smooth quadratic Bezier pitch contour
    f_curve = ((1.0 - t) ** 2) * f_start + 2.0 * (1.0 - t) * t * f_mid + (t ** 2) * f_end
    if vib_hz > 0.0:
        f_curve += vib_depth * np.sin(2.0 * math.pi * vib_hz * np.arange(n) / SR)
    mod_phase = 2.0 * math.pi * np.cumsum(f_curve * fm_ratio) / SR
    car_phase = 2.0 * math.pi * np.cumsum(f_curve) / SR + fm_index * np.sin(mod_phase)
    wave = np.sin(car_phase) + 0.12 * np.sin(2.0 * car_phase)
    # Soft natural avian breath attack & gentle decay
    env = (np.sin(math.pi * t) ** 0.75) * np.exp(-t * 0.8)
    return (wave * env).astype(np.float32)


def build_bird_phrase(variant: int) -> np.ndarray:
    canvas = np.zeros((int(1.65 * SR), 2), dtype=np.float32)
    phrases: List[List[Tuple[float, float, float, float, float, float]]] = [
        # Variant 0: Blackbird warm melodic flute-like cadence
        [
            (0.02, 0.22, 1850.0, 2180.0, 2420.0, 0.65),
            (0.29, 0.20, 2480.0, 2720.0, 2320.0, 0.72),
            (0.55, 0.34, 2120.0, 2650.0, 2890.0, 0.78),
        ],
        # Variant 1: European robin bright crystalline double-chirp
        [
            (0.02, 0.12, 2750.0, 3450.0, 3200.0, 0.70),
            (0.18, 0.10, 3550.0, 3150.0, 3750.0, 0.75),
            (0.36, 0.24, 2900.0, 3600.0, 2850.0, 0.68),
            (0.66, 0.16, 3300.0, 3850.0, 3500.0, 0.58),
        ],
        # Variant 2: Song thrush repeated playful motif
        [
            (0.02, 0.13, 2100.0, 2750.0, 2500.0, 0.68),
            (0.18, 0.13, 2120.0, 2780.0, 2520.0, 0.74),
            (0.38, 0.18, 2850.0, 2400.0, 2200.0, 0.66),
        ],
        # Variant 3: Woodland dove / cuckoo soft serene fifth call
        [
            (0.03, 0.28, 720.0, 745.0, 710.0, 0.60),
            (0.42, 0.42, 540.0, 560.0, 520.0, 0.55),
        ],
    ]
    pan_pos = [-0.25, 0.22, -0.15, 0.18][variant]
    for idx, (t0, dur, fs, fm, fe, gain) in enumerate(phrases[variant]):
        note = _syrinx_note(
            dur,
            fs,
            fm,
            fe,
            vib_hz=26.0 if variant in (0, 2) else 0.0,
            vib_depth=35.0 if variant in (0, 2) else 0.0,
            fm_index=0.14 if variant < 3 else 0.06,
            seed=900 + variant * 10 + idx,
        )
        i0 = int(t0 * SR)
        st = pan_stereo(note * gain * 0.45, pan=pan_pos)
        if i0 + len(st) < len(canvas):
            canvas[i0 : i0 + len(st)] += st

    # Trim active window + woodland hall tail
    active = np.where(np.max(np.abs(canvas), axis=1) > 1e-4)[0]
    end_idx = min(len(canvas), int(active[-1]) + int(0.45 * SR)) if len(active) else len(canvas)
    canvas = canvas[:end_idx]
    canvas = apply_hall_reverb(canvas, sr=SR, rt60=1.25, wet=0.28, predelay_ms=16.0, damp_hz=4500.0, seed=910 + variant)
    canvas = _sos(canvas, "bandpass", (380.0, 5200.0), order=2)
    canvas = fade_edges(canvas, fade_in_ms=4.0, fade_out_ms=60.0, sr=SR)
    canvas = normalize_peak(canvas, target_dbfs=-6.0)
    return soft_limit(canvas, ceiling_db=-3.0)


def build_all_ambience() -> dict[str, int]:
    AMB_OUT.mkdir(parents=True, exist_ok=True)
    sizes: dict[str, int] = {}

    loops = {
        "amb_meadow": build_meadow_loop,
        "amb_forest": build_forest_loop,
        "amb_water": build_water_loop,
        "amb_mountain": build_mountain_loop,
    }
    for name, fn in loops.items():
        audio = fn()
        out_path = AMB_OUT / f"{name}.ogg"
        # Vorbis quality 2.5 keeps 18s stereo loops under 240 KB cleanly
        sz = encode_ogg(audio, SR, out_path, quality=2.5)
        sizes[name] = sz
        print(f"[build_ambience] {out_path.name:20s} -> {len(audio)/SR:5.2f}s, {sz/1024:6.1f} KB")

    for i in range(4):
        audio = build_bird_phrase(i)
        out_path = AMB_OUT / f"amb_bird_{i}.ogg"
        sz = encode_ogg(audio, SR, out_path, quality=3.0)
        sizes[f"amb_bird_{i}"] = sz
        print(f"[build_ambience] {out_path.name:20s} -> {len(audio)/SR:5.2f}s, {sz/1024:6.1f} KB")

    return sizes


if __name__ == "__main__":
    build_all_ambience()
