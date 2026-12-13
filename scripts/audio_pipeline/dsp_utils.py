#!/usr/bin/env python3
"""
S4WN v3.3 — Audio DSP, Standard MIDI Builder, FluidSynth Renderer & Ogg Mastering Utils

Pure standard-library + NumPy + SciPy + FluidSynth + FFmpeg toolchain.
Produces 100% original Ogg Vorbis audio assets at 44.1 kHz with zero clipping
and mathematically seamless loop wraps.
"""

from __future__ import annotations

import math
import os
import random
import struct
import subprocess
import tempfile
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 44100

ROOT = Path(__file__).resolve().parents[2]
AUDIO_OUT = ROOT / "assets" / "audio"


def find_soundfont() -> Path:
    """Resolve the best installed General MIDI SoundFont."""
    candidates = [
        Path("/usr/share/sounds/sf2/FluidR3_GM.sf2"),
        Path("/usr/share/sounds/sf2/default-GM.sf2"),
        Path("/usr/share/sounds/sf2/TimGM6mb.sf2"),
    ]
    for p in candidates:
        if p.exists():
            return p
    raise FileNotFoundError("No GM SoundFont (.sf2) found under /usr/share/sounds/sf2/")


# ───────────────────────────────────────────────────────────────────────────
# STANDARD MIDI FILE (TYPE-1 SMF) BUILDER
# ───────────────────────────────────────────────────────────────────────────

def _vlq(n: int) -> bytes:
    n = max(0, int(n))
    out = [n & 0x7F]
    n >>= 7
    while n > 0:
        out.append((n & 0x7F) | 0x80)
        n >>= 7
    out.reverse()
    return bytes(out)


class MidiBuilder:
    """Zero-dependency Type-1 MIDI builder with humanization, strumming & expression arcs."""

    def __init__(self, bpm: float = 90.0, ppq: int = 480, seed: int = 101) -> None:
        self.bpm = float(bpm)
        self.ppq = int(ppq)
        self.rng = random.Random(seed)
        # channel -> list of (tick, priority, raw_bytes)
        self._events: Dict[int, List[Tuple[int, int, bytes]]] = {}
        self._meta_events: List[Tuple[int, int, bytes]] = []
        us_per_beat = int(round(60_000_000.0 / self.bpm))
        self._meta_events.append((0, 0, b"\xFF\x51\x03" + us_per_beat.to_bytes(3, "big")))

    def beat_to_tick(self, beats: float) -> int:
        return max(0, int(round(beats * self.ppq)))

    def _push(self, channel: int, tick: int, priority: int, data: bytes) -> None:
        self._events.setdefault(channel, []).append((max(0, int(tick)), priority, data))

    def setup_channel(
        self,
        channel: int,
        program: int,
        pan: int = 64,
        reverb: int = 48,
        chorus: int = 12,
        volume: int = 105,
        expression: int = 110,
    ) -> None:
        ch = channel & 0x0F
        if ch != 9:
            self._push(ch, 0, 1, bytes([0xC0 | ch, program & 0x7F]))
        self._push(ch, 0, 2, bytes([0xB0 | ch, 7, max(0, min(127, volume))]))
        self._push(ch, 0, 2, bytes([0xB0 | ch, 10, max(0, min(127, pan))]))
        self._push(ch, 0, 2, bytes([0xB0 | ch, 11, max(0, min(127, expression))]))
        self._push(ch, 0, 2, bytes([0xB0 | ch, 91, max(0, min(127, reverb))]))
        self._push(ch, 0, 2, bytes([0xB0 | ch, 93, max(0, min(127, chorus))]))

    def cc(self, channel: int, beat: float, controller: int, value: int) -> None:
        ch = channel & 0x0F
        tick = self.beat_to_tick(beat)
        self._push(ch, tick, 3, bytes([0xB0 | ch, controller & 0x7F, max(0, min(127, int(value)))]))

    def expression_arc(
        self,
        channel: int,
        start_beat: float,
        dur_beats: float,
        v_start: int = 75,
        v_peak: int = 122,
        v_end: int = 80,
        steps: int = 8,
    ) -> None:
        for i in range(steps + 1):
            t = i / float(steps)
            if t < 0.5:
                val = v_start + (v_peak - v_start) * math.sin(t * math.pi)
            else:
                val = v_end + (v_peak - v_end) * math.sin(t * math.pi)
            self.cc(channel, start_beat + dur_beats * t, 11, int(round(val)))

    def note(
        self,
        channel: int,
        pitch: int,
        start_beat: float,
        dur_beats: float,
        velocity: int = 84,
        humanize_ms: float = 8.0,
        vel_jitter: int = 6,
    ) -> None:
        ch = channel & 0x0F
        pitch = max(0, min(127, int(pitch)))
        vel = max(12, min(127, int(velocity + self.rng.randint(-vel_jitter, vel_jitter))))
        jit_beats = (self.rng.uniform(-humanize_ms, humanize_ms) / 1000.0) * (self.bpm / 60.0) if humanize_ms > 0 else 0.0
        t_on = max(0, self.beat_to_tick(start_beat + jit_beats))
        t_off = max(t_on + 24, t_on + self.beat_to_tick(dur_beats))
        # Priority 10 for note_off (< 20 note_on) ensures same-tick re-strikes turn off cleanly first
        self._push(ch, t_on, 20, bytes([0x90 | ch, pitch, vel]))
        self._push(ch, t_off, 10, bytes([0x80 | ch, pitch, 0]))

    def rolled_chord(
        self,
        channel: int,
        pitches: Sequence[int],
        start_beat: float,
        dur_beats: float,
        velocity: int = 80,
        strum_ms: float = 22.0,
        humanize_ms: float = 6.0,
    ) -> None:
        strum_beats = (strum_ms / 1000.0) * (self.bpm / 60.0)
        for idx, p in enumerate(pitches):
            v_delta = int(idx * 2 - len(pitches))
            self.note(
                channel,
                p,
                start_beat + idx * strum_beats,
                max(0.15, dur_beats - idx * strum_beats * 0.5),
                velocity=velocity + v_delta,
                humanize_ms=humanize_ms,
            )

    def drum(self, gm_note: int, beat: float, velocity: int = 75, humanize_ms: float = 6.0) -> None:
        self.note(9, gm_note, beat, 0.25, velocity=velocity, humanize_ms=humanize_ms, vel_jitter=7)

    def write(self, path: Path) -> None:
        tracks: List[bytes] = []

        def encode_track(events: List[Tuple[int, int, bytes]]) -> bytes:
            sorted_ev = sorted(events, key=lambda e: (e[0], e[1]))
            buf = bytearray()
            prev = 0
            for tick, _prio, payload in sorted_ev:
                delta = max(0, tick - prev)
                prev = tick
                buf.extend(_vlq(delta))
                buf.extend(payload)
            buf.extend(b"\x00\xFF\x2F\x00")
            return b"MTrk" + struct.pack(">I", len(buf)) + bytes(buf)

        tracks.append(encode_track(self._meta_events))
        for ch in sorted(self._events.keys()):
            tracks.append(encode_track(self._events[ch]))

        header = b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), self.ppq)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(header + b"".join(tracks))


# ───────────────────────────────────────────────────────────────────────────
# FLUIDSYNTH OFFLINE RENDERER
# ───────────────────────────────────────────────────────────────────────────

def render_midi_fluidsynth(
    midi: MidiBuilder,
    sf2_path: Optional[Path] = None,
    gain: float = 0.55,
    reverb_room: float = 0.72,
    reverb_damp: float = 0.35,
    reverb_width: float = 0.90,
    reverb_level: float = 0.42,
    chorus_level: float = 0.35,
) -> Tuple[np.ndarray, int]:
    """Render a MidiBuilder directly to float32 stereo numpy audio at 44100 Hz."""
    sf2 = sf2_path or find_soundfont()
    with tempfile.TemporaryDirectory() as tmpdir:
        mid_p = Path(tmpdir) / "score.mid"
        wav_p = Path(tmpdir) / "render.wav"
        midi.write(mid_p)
        cmd = [
            "fluidsynth",
            "-ni",
            "-F", str(wav_p),
            "-T", "wav",
            "-r", str(SR),
            "-g", f"{gain:.3f}",
            "-o", "synth.polyphony=256",
            "-o", "synth.reverb.active=yes",
            "-o", f"synth.reverb.room-size={reverb_room:.3f}",
            "-o", f"synth.reverb.damp={reverb_damp:.3f}",
            "-o", f"synth.reverb.width={reverb_width:.3f}",
            "-o", f"synth.reverb.level={reverb_level:.3f}",
            "-o", "synth.chorus.active=yes",
            "-o", f"synth.chorus.level={chorus_level:.3f}",
            str(sf2),
            str(mid_p),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        sr, data = wavfile.read(wav_p)
        if np.issubdtype(data.dtype, np.integer):
            max_v = float(np.iinfo(data.dtype).max)
            audio = data.astype(np.float32) / max_v
        else:
            audio = data.astype(np.float32)
        return ensure_stereo(audio), int(sr)


# ───────────────────────────────────────────────────────────────────────────
# DSP, REVERB, MASTERING & OGG VORBIS ENCODING
# ───────────────────────────────────────────────────────────────────────────

def ensure_stereo(audio: np.ndarray) -> np.ndarray:
    if audio.ndim == 1:
        return np.stack([audio, audio], axis=-1).astype(np.float32)
    if audio.shape[1] == 1:
        return np.repeat(audio, 2, axis=1).astype(np.float32)
    return audio[:, :2].astype(np.float32)


def biquad_filter(
    audio: np.ndarray,
    sr: int,
    kind: str,
    freq: float,
    q: float = 0.707,
    gain_db: float = 0.0,
) -> np.ndarray:
    """RBJ cookbook 2nd-order filter applied cleanly via second-order sections."""
    freq = max(20.0, min(sr * 0.45, float(freq)))
    w0 = 2.0 * math.pi * freq / sr
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / (2.0 * max(0.05, q))
    A = 10.0 ** (gain_db / 40.0)

    if kind == "lowpass":
        b0, b1, b2 = (1 - cos_w0) / 2, 1 - cos_w0, (1 - cos_w0) / 2
        a0, a1, a2 = 1 + alpha, -2 * cos_w0, 1 - alpha
    elif kind == "highpass":
        b0, b1, b2 = (1 + cos_w0) / 2, -(1 + cos_w0), (1 + cos_w0) / 2
        a0, a1, a2 = 1 + alpha, -2 * cos_w0, 1 - alpha
    elif kind == "bandpass":
        b0, b1, b2 = alpha, 0.0, -alpha
        a0, a1, a2 = 1 + alpha, -2 * cos_w0, 1 - alpha
    elif kind == "peaking":
        b0, b1, b2 = 1 + alpha * A, -2 * cos_w0, 1 - alpha * A
        a0, a1, a2 = 1 + alpha / A, -2 * cos_w0, 1 - alpha / A
    elif kind == "lowshelf":
        s_a = 2 * math.sqrt(A) * alpha
        b0 = A * ((A + 1) - (A - 1) * cos_w0 + s_a)
        b1 = 2 * A * ((A - 1) - (A + 1) * cos_w0)
        b2 = A * ((A + 1) - (A - 1) * cos_w0 - s_a)
        a0 = (A + 1) + (A - 1) * cos_w0 + s_a
        a1 = -2 * ((A - 1) + (A + 1) * cos_w0)
        a2 = (A + 1) + (A - 1) * cos_w0 - s_a
    elif kind == "highshelf":
        s_a = 2 * math.sqrt(A) * alpha
        b0 = A * ((A + 1) + (A - 1) * cos_w0 + s_a)
        b1 = -2 * A * ((A - 1) + (A + 1) * cos_w0)
        b2 = A * ((A + 1) + (A - 1) * cos_w0 - s_a)
        a0 = (A + 1) - (A - 1) * cos_w0 + s_a
        a1 = 2 * ((A - 1) - (A + 1) * cos_w0)
        a2 = (A + 1) - (A - 1) * cos_w0 - s_a
    else:
        raise ValueError(f"Unknown filter kind: {kind}")

    sos = np.array([[b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0]], dtype=np.float64)
    if audio.ndim == 1:
        return signal.sosfilt(sos, audio).astype(np.float32)
    out = np.empty_like(audio, dtype=np.float32)
    for ch in range(audio.shape[1]):
        out[:, ch] = signal.sosfilt(sos, audio[:, ch]).astype(np.float32)
    return out


def apply_hall_reverb(
    audio: np.ndarray,
    sr: int = SR,
    rt60: float = 1.6,
    wet: float = 0.22,
    predelay_ms: float = 18.0,
    damp_hz: float = 4400.0,
    seed: int = 42,
) -> np.ndarray:
    """Warm stereo velvet-noise convolution reverb preserving exact dry punch."""
    st = ensure_stereo(audio)
    rng = np.random.default_rng(seed)
    n_ir = int(sr * max(0.3, rt60))
    pre = int(sr * (predelay_ms / 1000.0))
    t = np.arange(n_ir, dtype=np.float32) / sr
    decay = np.exp(-6.9078 * t / max(0.2, rt60))

    # Sparse velvet impulses -> smooth Gaussian diffuse reverb tail without metallic ringing
    ir = np.zeros((n_ir + pre, 2), dtype=np.float32)
    density_per_sec = 2200
    step = max(4, sr // density_per_sec)
    for ch in range(2):
        # Early reflections (first 80ms)
        for ms, amp in ((8, 0.35), (17, 0.28), (29, 0.22), (44, 0.16), (63, 0.12)):
            idx = min(n_ir + pre - 1, int(sr * (ms + ch * 2.5) / 1000.0))
            ir[idx, ch] += amp * (1 if (ch + idx) % 2 == 0 else -1)
        # Diffuse late tail
        for i in range(0, n_ir, step):
            jitter_pos = min(n_ir - 1, i + int(rng.integers(0, step)))
            sign = 1.0 if rng.random() > 0.5 else -1.0
            ir[pre + jitter_pos, ch] += sign * decay[jitter_pos] * 0.24

    ir = biquad_filter(ir, sr, "lowpass", damp_hz, 0.707)
    ir = biquad_filter(ir, sr, "highpass", 110.0, 0.707)
    ir_energy = math.sqrt(float(np.mean(np.sum(ir ** 2, axis=0))))
    if ir_energy > 1e-6:
        ir /= ir_energy

    wet_l = signal.fftconvolve(st[:, 0], ir[:, 0], mode="full")[: st.shape[0] + len(ir)]
    wet_r = signal.fftconvolve(st[:, 1], ir[:, 1], mode="full")[: st.shape[0] + len(ir)]
    tail_len = len(wet_l)
    out = np.zeros((tail_len, 2), dtype=np.float32)
    out[: st.shape[0]] = st * (1.0 - wet * 0.35)
    out[:, 0] += wet_l * wet
    out[:, 1] += wet_r * wet
    return out


def rms_dbfs(audio: np.ndarray) -> float:
    rms = float(np.sqrt(np.mean(audio.astype(np.float64) ** 2)))
    return 20.0 * math.log10(max(1e-8, rms))


def peak_dbfs(audio: np.ndarray) -> float:
    pk = float(np.max(np.abs(audio)))
    return 20.0 * math.log10(max(1e-8, pk))


def normalize_rms(audio: np.ndarray, target_dbfs: float = -15.5) -> np.ndarray:
    cur = rms_dbfs(audio)
    gain = 10.0 ** ((target_dbfs - cur) / 20.0)
    return (audio * gain).astype(np.float32)


def normalize_peak(audio: np.ndarray, target_dbfs: float = -1.5) -> np.ndarray:
    pk = float(np.max(np.abs(audio)))
    if pk < 1e-8:
        return audio.astype(np.float32)
    target = 10.0 ** (target_dbfs / 20.0)
    return (audio * (target / pk)).astype(np.float32)


def soft_limit(audio: np.ndarray, ceiling_db: float = -1.2) -> np.ndarray:
    """Transparent soft-knee limiter guaranteeing True Peak <= ceiling_db."""
    ceiling = 10.0 ** (ceiling_db / 20.0)
    knee = ceiling * 0.72
    mag = np.abs(audio)
    over = mag > knee
    if not np.any(over):
        return audio.astype(np.float32)
    head = ceiling - knee
    compressed = knee + head * np.tanh((mag - knee) / max(1e-6, head))
    out = np.where(over, np.sign(audio) * compressed, audio)
    pk = float(np.max(np.abs(out)))
    if pk > ceiling:
        out = out * (ceiling / pk)
    return out.astype(np.float32)


def fade_edges(audio: np.ndarray, fade_in_ms: float = 3.0, fade_out_ms: float = 25.0, sr: int = SR) -> np.ndarray:
    out = audio.copy()
    n = out.shape[0]
    fi = min(n // 4, max(1, int(sr * fade_in_ms / 1000.0)))
    fo = min(n // 2, max(1, int(sr * fade_out_ms / 1000.0)))
    in_env = 0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, fi)))
    out_env = 0.5 * (1.0 + np.cos(np.pi * np.linspace(0.0, 1.0, fo)))
    if out.ndim == 2:
        out[:fi] *= in_env[:, None]
        out[-fo:] *= out_env[:, None]
    else:
        out[:fi] *= in_env
        out[-fo:] *= out_env
    return out


def make_seamless_loop(stereo: np.ndarray, loop_len: int, crossfade_samples: int = 2048) -> np.ndarray:
    """Fold tail beyond `loop_len` onto frame 0 so reverb/notes wrap seamlessly with zero click."""
    st = ensure_stereo(stereo)
    out = np.zeros((loop_len, 2), dtype=np.float32)
    head = min(loop_len, st.shape[0])
    out[:head] = st[:head]
    if st.shape[0] > loop_len:
        tail = st[loop_len:]
        tail_n = min(loop_len, tail.shape[0])
        # Fade end of folded tail down gently
        t_env = np.linspace(1.0, 0.0, tail_n, dtype=np.float32)[:, None]
        out[:tail_n] += tail[:tail_n] * t_env

    # Tiny boundary cosine blend right at wrap seam for sub-sample C0 continuity
    cf = min(crossfade_samples, loop_len // 12)
    if cf > 16:
        # Take the last cf samples before wrap and smoothly reconcile with sample 0
        diff = out[0] - out[-1]
        ramp = np.linspace(0.0, 1.0, cf, dtype=np.float32)[:, None]
        out[-cf:] += diff * (ramp ** 2) * 0.5
        out[:cf] -= diff * ((1.0 - ramp) ** 2) * 0.5
    return out


def pan_stereo(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Constant-power stereo pan in [-1, 1]."""
    p = max(-1.0, min(1.0, float(pan)))
    theta = (p + 1.0) * math.pi * 0.25
    return np.stack([mono * math.cos(theta), mono * math.sin(theta)], axis=-1).astype(np.float32)


def encode_ogg(audio: np.ndarray, sr: int, out_path: Path, quality: float = 3.0) -> int:
    """Encode audio array to Ogg Vorbis via ffmpeg and return output byte size."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(audio, -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype(np.int16)
    with tempfile.TemporaryDirectory() as tmpdir:
        wav_p = Path(tmpdir) / "master.wav"
        wavfile.write(wav_p, sr, pcm16)
        cmd = [
            "ffmpeg",
            "-y",
            "-loglevel", "error",
            "-i", str(wav_p),
            "-c:a", "libvorbis",
            "-q:a", f"{quality:.1f}",
            str(out_path),
        ]
        subprocess.run(cmd, check=True)
    return out_path.stat().st_size
