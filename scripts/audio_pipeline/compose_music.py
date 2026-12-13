#!/usr/bin/env python3
"""
S4WN v3.3 — Original Settlers-Style Orchestral & Folk Music Composer

Composes 5 multi-section, seamless-looping Ogg Vorbis soundtracks rendered
through FluidSynth + FluidR3_GM.sf2 and mastered with diffuse stereo hall reverb
and soft limiting under assets/audio/music/.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Dict, List, Sequence, Tuple

import numpy as np

from dsp_utils import (
    AUDIO_OUT,
    SR,
    MidiBuilder,
    apply_hall_reverb,
    biquad_filter,
    encode_ogg,
    make_seamless_loop,
    normalize_rms,
    render_midi_fluidsynth,
    soft_limit,
)

MUSIC_DIR = AUDIO_OUT / "music"
MAX_MUSIC_BYTES = 1350 * 1024

# MIDI note constants
C2, D2, E2, F2, G2, A2, B2 = 36, 38, 40, 41, 43, 45, 47
C3, D3, E3, F3, Fs3, G3, Gs3, A3, Bb3, B3 = 48, 50, 52, 53, 54, 55, 56, 57, 58, 59
C4, D4, Eb4, E4, F4, Fs4, G4, Gs4, A4, Bb4, B4 = 60, 62, 63, 64, 65, 54 + 12, 67, 68, 69, 70, 71
C5, Cs5, D5, Eb5, E5, F5, Fs5, G5, Gs5, A5, Bb5, B5 = 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83
C6, D6 = 84, 86


def _emit_phrase(
    m: MidiBuilder,
    ch: int,
    phrase: Sequence[Tuple[int, float, float, int]],
    bar_start_beat: float,
    arc_peak: int = 118,
) -> None:
    """Emit a lyrical wind/string melodic phrase with CC11 expression shaping."""
    if not phrase:
        return
    min_b = min(b for _, b, _, _ in phrase)
    max_b = max(b + d for _, b, d, _ in phrase)
    m.expression_arc(ch, bar_start_beat + min_b, max(0.5, max_b - min_b), v_start=72, v_peak=arc_peak, v_end=76)
    for pitch, beat_off, dur, vel in phrase:
        if pitch > 0:
            m.note(ch, pitch, bar_start_beat + beat_off, dur * 0.96, velocity=vel, humanize_ms=9.0, vel_jitter=5)


def _master_and_save_music(
    midi: MidiBuilder,
    total_beats: float,
    out_path: Path,
    rt60: float = 1.7,
    wet: float = 0.20,
    target_rms_db: float = -15.5,
) -> int:
    raw, sr = render_midi_fluidsynth(
        midi, gain=0.52, reverb_room=0.72, reverb_damp=0.38, reverb_width=0.90, reverb_level=0.36
    )
    loop_samples = int(round(total_beats * (60.0 / midi.bpm) * sr))
    audio = biquad_filter(raw, sr, "highpass", 34.0, 0.707)
    audio = biquad_filter(audio, sr, "lowshelf", 110.0, 0.707, gain_db=1.5)
    audio = biquad_filter(audio, sr, "peaking", 320.0, 1.0, gain_db=-1.5)  # decongest low-mids
    audio = biquad_filter(audio, sr, "highshelf", 7500.0, 0.707, gain_db=1.2)  # gentle air
    audio = apply_hall_reverb(audio, sr=sr, rt60=rt60, wet=wet, predelay_ms=16.0, damp_hz=4500.0)
    seamless = make_seamless_loop(audio, loop_samples, crossfade_samples=2200)
    mastered = normalize_rms(seamless, target_rms_db)
    mastered = soft_limit(mastered, ceiling_db=-1.5)

    for q in (3.2, 2.8, 2.4, 2.0):
        sz = encode_ogg(mastered, sr, out_path, quality=q)
        if sz <= MAX_MUSIC_BYTES:
            print(f"  ♪ {out_path.name}: {loop_samples / sr:.1f}s, q={q:.1f}, {sz / 1024:.1f} KB")
            return sz
    raise RuntimeError(f"{out_path.name} exceeded {MAX_MUSIC_BYTES} bytes even at q=2.0")


# ───────────────────────────────────────────────────────────────────────────
# 1. ROMANS — SUNLIT PASTORAL (92 BPM, D Dorian / F Major, 32 Bars)
# ───────────────────────────────────────────────────────────────────────────

def build_romans_pastoral() -> int:
    m = MidiBuilder(bpm=92.0, seed=101)
    # Channel assignment
    m.setup_channel(0, 46, pan=40, reverb=62, volume=98)   # Orchestral Harp (L)
    m.setup_channel(1, 24, pan=88, reverb=54, volume=94)   # Nylon Acoustic Lute (R)
    m.setup_channel(2, 74, pan=56, reverb=66, volume=102)  # Recorder (lead A)
    m.setup_channel(3, 73, pan=70, reverb=68, volume=98)   # Concert Flute (lead B / harmony)
    m.setup_channel(4, 42, pan=76, reverb=60, volume=92)   # Solo Cello
    m.setup_channel(5, 48, pan=64, reverb=74, volume=86)   # String Ensemble 1
    m.setup_channel(6, 60, pan=46, reverb=68, volume=92)   # French Horn
    m.setup_channel(9, 0, pan=64, reverb=45, volume=78)    # Percussion

    # Chords: (bass, harp_arp[4], lute_voicing)
    prog_intro = [
        (D3, [D4, A4, E5, F5], [D3, A3, F4]),
        (Bb3 - 12, [Bb3, F4, C5, D5], [Bb3, F4, D4]),
        (C3, [C4, G4, D5, E5], [C3, G3, E4]),
        (A2, [A3, E4, B4, C5], [A3, E4, G4]),
    ]
    prog_a = [
        (D3, [D4, A4, F5, E5], [D4, F4, A4]),
        (C3, [C4, G4, E5, D5], [C4, E4, G4]),
        (Bb3 - 12, [Bb3, F4, A4, D5], [D4, F4, Bb4]),
        (A2, [A3, E4, G4, Cs5], [E4, G4, A4]),
        (D3, [D4, A4, F5, D5], [D4, F4, A4]),
        (F3, [F4, C5, G5, A5], [F4, A4, C5]),
        (G2, [G3, D4, Bb4, D5], [G4, Bb4, D5]),
        (A2, [A3, E4, A4, E5], [E4, A4, Cs5]),
    ]
    prog_b = [
        (F3, [F4, C5, A5, G5], [F4, A4, C5]),
        (E3, [C4, G4, E5, C5], [E4, G4, C5]),
        (D3, [D4, A4, F5, C5], [D4, F4, A4]),
        (C3, [C4, G4, E5, C5], [C4, E4, G4]),
        (Bb3 - 12, [Bb3, F4, D5, A4], [D4, F4, Bb4]),
        (A2, [A3, F4, C5, A4], [C4, F4, A4]),
        (G2, [G3, D4, Bb4, F4], [D4, G4, Bb4]),
        (C3, [C4, G4, Bb4, E5], [E4, G4, C5]),
    ]
    prog_c = [
        (Bb3 - 12, [Bb3, F4, D5, F5], [D4, F4, Bb4]),
        (C3, [C4, G4, E5, G5], [E4, G4, C5]),
        (D3, [D4, A4, F5, A5], [F4, A4, D5]),
        (F3, [F4, C5, A5, C6], [F4, A4, C5]),
        (G2, [G3, D4, Bb4, D5], [G4, Bb4, D5]),
        (C3, [C4, G4, E5, C5], [E4, G4, C5]),
        (Bb3 - 12, [Bb3, F4, A4, D5], [D4, F4, Bb4]),
        (A2, [A3, E4, A4, Cs5], [E4, G4, A4]),
    ]
    prog_out = [
        (D3, [D4, A4, F5, D5], [D4, F4, A4]),
        (C3, [C4, G4, E5, C5], [C4, E4, G4]),
        (Bb3 - 12, [Bb3, F4, D5, A4], [D4, F4, Bb4]),
        (A2, [A3, E4, A4, Cs5], [E4, G4, A4]),
    ]

    bars = prog_intro + prog_a + prog_b + prog_c + prog_out
    assert len(bars) == 32

    for bar_idx, (bass, arp, lute) in enumerate(bars):
        b0 = bar_idx * 4.0
        sec = "intro" if bar_idx < 4 else "A" if bar_idx < 12 else "B" if bar_idx < 20 else "C" if bar_idx < 28 else "out"

        # Harp flowing arpeggio + bass foundation
        m.note(0, bass, b0, 2.0, velocity=74 if sec in ("B", "C") else 66)
        m.note(0, bass + 12, b0 + 2.0, 1.8, velocity=64)
        pattern = [0, 1, 2, 3, 2, 1, 2, 3] if sec != "out" else [0, 1, 2, 3]
        step = 0.5 if sec != "out" else 1.0
        for si, pi in enumerate(pattern):
            m.note(0, arp[pi], b0 + si * step, step * 1.4, velocity=62 + (8 if si % 2 == 0 else 0))

        # Nylon Lute warm rhythmic plucks & rolled chords on beat 0 & 2.5
        if sec == "B":
            for beat_pos, v in ((0.0, 74), (1.0, 62), (1.5, 68), (2.5, 70), (3.5, 60)):
                m.rolled_chord(1, lute, b0 + beat_pos, 0.8, velocity=v, strum_ms=18.0)
        else:
            m.rolled_chord(1, lute, b0, 1.9, velocity=68 if sec != "intro" else 60, strum_ms=26.0)
            if bar_idx % 2 == 0 or sec == "C":
                m.rolled_chord(1, lute, b0 + 2.5, 1.3, velocity=60, strum_ms=20.0)

        # Warm Cello counter-line
        if sec in ("intro", "A", "C", "out") and bar_idx >= 1:
            cello_v = 76 if sec == "C" else 62
            m.expression_arc(4, b0, 4.0, 65, 108 if sec == "C" else 90, 68, steps=4)
            m.note(4, bass, b0, 3.85, velocity=cello_v)

        # String Ensemble swell
        if sec in ("B", "C") or (sec == "A" and bar_idx >= 8):
            m.expression_arc(5, b0, 4.0, 60, 102 if sec == "C" else 88, 66, steps=4)
            for p in lute:
                m.note(5, p, b0, 3.9, velocity=56 if sec == "C" else 48)

        # French Horn noble harmony in Section C
        if sec == "C":
            m.expression_arc(6, b0, 4.0, 68, 104, 70, steps=4)
            horn_note = lute[1] if bar_idx % 2 == 0 else lute[2]
            m.note(6, horn_note, b0 + 0.5, 3.2, velocity=70)

        # Gentle percussion in Sections B & C
        if sec == "B":
            m.drum(41, b0, 56)
            m.drum(43, b0 + 2.5, 48)
            m.drum(54, b0 + 1.0, 36)
            m.drum(54, b0 + 3.0, 40)
            if bar_idx % 4 == 0:
                m.drum(81, b0, 42)
        elif sec == "C":
            m.drum(41, b0, 64)
            m.drum(41, b0 + 2.0, 52)
            m.drum(54, b0 + 3.0, 34)

    # Lyrical Singing Melodies (with breathing rests!)
    # Section A (bars 4..11): Recorder solo
    _emit_phrase(m, 2, [
        (A4, 0.0, 1.5, 86), (B4, 1.5, 0.5, 80), (C5, 2.0, 1.0, 88), (D5, 3.0, 1.0, 84),
        (E5, 4.0, 1.5, 92), (D5, 5.5, 0.5, 82), (C5, 6.0, 1.75, 84),
        (D5, 8.5, 0.5, 80), (F5, 9.0, 1.5, 94), (E5, 10.5, 0.5, 86), (D5, 11.0, 1.0, 84),
        (Cs5, 12.0, 2.5, 82),
    ], 4 * 4.0)
    _emit_phrase(m, 2, [
        (D5, 0.0, 1.0, 86), (F5, 1.0, 1.0, 92), (A5, 2.0, 1.5, 96), (G5, 3.5, 0.5, 86),
        (F5, 4.0, 1.5, 90), (E5, 5.5, 0.5, 84), (C5, 6.0, 1.5, 82),
        (Bb4, 8.0, 1.0, 82), (D5, 9.0, 1.0, 88), (C5, 10.0, 1.0, 84), (Bb4, 11.0, 1.0, 80),
        (A4, 12.0, 2.8, 84),
    ], 8 * 4.0)

    # Section B (bars 12..19): Cheerful Flute + Recorder duet
    _emit_phrase(m, 3, [
        (A5, 0.0, 0.5, 90), (G5, 0.5, 0.5, 84), (F5, 1.0, 1.0, 92), (E5, 2.0, 1.0, 86), (C5, 3.0, 1.0, 84),
        (G5, 4.0, 1.5, 94), (E5, 5.5, 0.5, 84), (C5, 6.0, 1.5, 82),
        (F5, 8.0, 1.0, 90), (G5, 9.0, 0.5, 86), (A5, 9.5, 0.5, 92), (F5, 10.0, 1.0, 88), (D5, 11.0, 1.0, 82),
        (E5, 12.0, 2.5, 88),
    ], 12 * 4.0)
    _emit_phrase(m, 2, [  # gentle harmony below
        (F5, 0.0, 1.0, 74), (D5, 1.0, 1.0, 76), (C5, 2.0, 1.5, 74),
        (E5, 4.0, 1.5, 76), (C5, 5.5, 0.5, 70), (G4, 6.0, 1.5, 70),
        (D5, 8.0, 1.0, 74), (E5, 9.0, 1.0, 78), (D5, 10.0, 1.0, 74), (A4, 11.0, 1.0, 70),
        (C5, 12.0, 2.5, 74),
    ], 12 * 4.0, arc_peak=104)
    _emit_phrase(m, 3, [
        (D5, 0.0, 1.0, 86), (E5, 1.0, 1.0, 90), (F5, 2.0, 1.5, 94), (D5, 3.5, 0.5, 84),
        (C5, 4.0, 1.5, 90), (A4, 5.5, 0.5, 82), (F4, 6.0, 1.5, 80),
        (Bb4, 8.0, 1.0, 86), (C5, 9.0, 1.0, 90), (D5, 10.0, 1.0, 92), (F5, 11.0, 1.0, 94),
        (E5, 12.0, 2.8, 88),
    ], 16 * 4.0)

    # Section C (bars 20..27): Recorder & Flute alternating reflection
    _emit_phrase(m, 2, [
        (F5, 0.0, 2.0, 90), (E5, 2.0, 1.0, 86), (D5, 3.0, 1.0, 84),
        (E5, 4.0, 2.0, 92), (G5, 6.0, 1.5, 94),
        (F5, 8.0, 2.0, 92), (A5, 10.0, 1.5, 96), (G5, 11.5, 0.5, 86),
        (F5, 12.0, 2.8, 90),
    ], 20 * 4.0)
    _emit_phrase(m, 3, [
        (G5, 0.5, 1.5, 88), (F5, 2.0, 1.0, 84), (D5, 3.0, 1.0, 80),
        (E5, 4.0, 2.0, 88), (C5, 6.0, 1.5, 82),
        (D5, 8.0, 1.5, 86), (E5, 9.5, 0.5, 84), (F5, 10.0, 1.5, 88), (D5, 11.5, 0.5, 80),
        (Cs5, 12.0, 2.5, 78),
    ], 24 * 4.0)

    # Codetta wind echo (bar 28..30)
    _emit_phrase(m, 2, [(D5, 0.0, 2.0, 74), (A4, 4.0, 3.0, 68)], 28 * 4.0, arc_peak=94)

    return _master_and_save_music(m, 32 * 4.0, MUSIC_DIR / "music_romans_pastoral.ogg", rt60=1.7, wet=0.22)


# ───────────────────────────────────────────────────────────────────────────
# 2. VIKINGS — FJORD FOLK (84 BPM, 3/4 E Dorian, 36 Bars)
# ───────────────────────────────────────────────────────────────────────────

def build_vikings_nordic() -> int:
    m = MidiBuilder(bpm=84.0, seed=202)
    m.setup_channel(0, 25, pan=38, reverb=62, volume=96)   # Steel Acoustic Lute/Cittern
    m.setup_channel(1, 46, pan=88, reverb=66, volume=92)   # Orchestral Harp
    m.setup_channel(2, 68, pan=58, reverb=68, volume=98)   # Oboe (expressive folk lead)
    m.setup_channel(3, 73, pan=68, reverb=70, volume=96)   # Flute
    m.setup_channel(4, 41, pan=48, reverb=64, volume=94)   # Solo Viola
    m.setup_channel(5, 42, pan=76, reverb=62, volume=94)   # Solo Cello
    m.setup_channel(6, 48, pan=64, reverb=76, volume=88)   # String Ensemble
    m.setup_channel(7, 60, pan=42, reverb=70, volume=94)   # French Horn
    m.setup_channel(9, 0, pan=64, reverb=48, volume=80)

    # 3/4 progression blocks (36 bars)
    def chord_spec(root_name: str):
        table = {
            "Em": (E2, [E3, B3, E4, G4, B4]),
            "D": (D2, [D3, A3, D4, Fs4, A4]),
            "Cmaj7": (C3, [C3, G3, B3, E4, G4]),
            "Bm7": (B2, [B2, Fs3, A3, D4, Fs4]),
            "G": (G2, [G3, D4, G4, B4, D5]),
            "Am7": (A2, [A3, E4, G4, C5, E5]),
            "B7": (B2, [B3, Fs4, A4, D5]),
        }
        return table[root_name]

    seq = (
        ["Em", "D", "Cmaj7", "Bm7"]  # 0..3 Intro
        + ["Em", "D", "Cmaj7", "Bm7", "Em", "G", "Am7", "B7"]  # 4..11 Theme A
        + ["G", "D", "Am7", "Em", "Cmaj7", "G", "Am7", "D", "G", "D", "Cmaj7", "B7"]  # 12..23 Fjord Dance
        + ["Em", "Cmaj7", "D", "G", "Am7", "Em", "D", "B7"]  # 24..31 Heroic Mountains
        + ["Em", "D", "Cmaj7", "Em"]  # 32..35 Bridge
    )
    assert len(seq) == 36

    for bi, cname in enumerate(seq):
        b0 = bi * 3.0
        bass, ch_notes = chord_spec(cname)
        sec = "intro" if bi < 4 else "A" if bi < 12 else "B" if bi < 24 else "C" if bi < 32 else "out"

        # 3/4 steel lute fingerpicking: beat 0 bass, 0.5, 1.0, 1.5, 2.0, 2.5
        m.note(0, bass + 12, b0, 1.5, velocity=74 if sec in ("B", "C") else 64)
        for si, idx in enumerate([1, 2, 3, 2, 1], start=1):
            m.note(0, ch_notes[min(idx, len(ch_notes) - 1)], b0 + si * 0.5, 0.85, velocity=62 + (6 if si == 2 else 0))

        # Harp shimmer on downbeats
        if bi % 2 == 0 or sec == "C":
            m.rolled_chord(1, ch_notes[-3:], b0, 2.6, velocity=68 if sec != "intro" else 56, strum_ms=28.0)

        # Deep Cello drone/bass
        if bi >= 2:
            m.expression_arc(5, b0, 3.0, 68, 108 if sec == "C" else 90, 72, steps=3)
            m.note(5, bass + 12, b0, 2.85, velocity=74 if sec == "C" else 62)

        # String Ensemble pad in B & C
        if sec in ("B", "C") and bi >= 16:
            m.expression_arc(6, b0, 3.0, 62, 102 if sec == "C" else 86, 66, steps=3)
            for p in ch_notes[1:4]:
                m.note(6, p, b0, 2.9, velocity=56 if sec == "C" else 48)

        # French Horn in Theme C
        if sec == "C":
            m.expression_arc(7, b0, 3.0, 70, 106, 72, steps=3)
            m.note(7, ch_notes[2], b0, 2.7, velocity=72)

        # Rustic Folk Bodhran / Frame Drum in 3/4 during B & C
        if sec == "B":
            m.drum(41, b0, 62)
            m.drum(43, b0 + 1.5, 44)
            m.drum(43, b0 + 2.5, 40)
            m.drum(54, b0 + 1.0, 32)
        elif sec == "C":
            m.drum(41, b0, 70)
            m.drum(41, b0 + 2.0, 50)

    # Theme A (bars 4..11): Oboe folk ballad
    _emit_phrase(m, 2, [
        (B4, 0.0, 1.5, 84), (D5, 1.5, 0.5, 80), (E5, 2.0, 1.0, 88),
        (Fs5, 3.0, 2.0, 92), (E5, 5.0, 1.0, 84),
        (G5, 6.0, 1.5, 94), (Fs5, 7.5, 0.5, 86), (E5, 8.0, 1.0, 84),
        (D5, 9.0, 2.4, 80),
        (E5, 12.0, 1.5, 88), (G5, 13.5, 0.5, 90), (A5, 14.0, 1.0, 94),
        (G5, 15.0, 1.5, 90), (Fs5, 16.5, 0.5, 84), (D5, 17.0, 1.0, 82),
        (E5, 18.0, 1.5, 88), (D5, 19.5, 0.5, 80), (B4, 20.0, 1.0, 78),
        (B4, 21.0, 2.4, 80),
    ], 4 * 3.0)

    # Theme B (bars 12..23): Lively Flute dance + Viola harmony
    _emit_phrase(m, 3, [
        (G5, 0.0, 1.0, 92), (A5, 1.0, 1.0, 94), (B5, 2.0, 1.0, 96),
        (A5, 3.0, 1.5, 92), (Fs5, 4.5, 0.5, 84), (D5, 5.0, 1.0, 82),
        (E5, 6.0, 1.0, 88), (G5, 7.0, 1.0, 92), (Fs5, 8.0, 1.0, 88),
        (E5, 9.0, 2.2, 86),
        (E5, 12.0, 1.0, 88), (G5, 13.0, 1.0, 92), (B5, 14.0, 1.0, 96),
        (A5, 15.0, 1.0, 90), (G5, 16.0, 1.0, 86), (D5, 17.0, 1.0, 84),
        (C5, 18.0, 1.0, 84), (D5, 19.0, 1.0, 88), (E5, 20.0, 1.0, 90),
        (Fs5, 21.0, 2.5, 92),
    ], 12 * 3.0)
    _emit_phrase(m, 4, [
        (D4, 0.0, 2.5, 74), (A4, 3.0, 2.5, 76), (C5, 6.0, 2.5, 76), (B4, 9.0, 2.5, 74),
        (G4, 12.0, 2.5, 76), (B4, 15.0, 2.5, 78), (A4, 18.0, 2.5, 76), (D4, 21.0, 2.5, 72),
    ], 12 * 3.0, arc_peak=104)

    # Finale of B into C (bars 20..31)
    _emit_phrase(m, 3, [
        (B5, 0.0, 1.5, 96), (A5, 1.5, 0.5, 88), (G5, 2.0, 1.0, 90),
        (Fs5, 3.0, 1.5, 88), (E5, 4.5, 0.5, 82), (D5, 5.0, 1.0, 80),
        (E5, 6.0, 2.0, 88), (G5, 8.0, 1.0, 90),
        (Fs5, 9.0, 2.5, 88),
    ], 20 * 3.0)
    _emit_phrase(m, 2, [
        (E5, 0.0, 2.0, 90), (G5, 2.0, 1.0, 94),
        (Fs5, 3.0, 2.0, 90), (D5, 5.0, 1.0, 84),
        (E5, 6.0, 2.0, 88), (B4, 8.0, 1.0, 82),
        (A4, 9.0, 2.5, 80),
        (G4, 12.0, 1.5, 84), (A4, 13.5, 0.5, 86), (B4, 14.0, 1.0, 88),
        (E5, 15.0, 2.5, 92), (D5, 18.0, 2.5, 86), (B4, 21.0, 2.4, 80),
    ], 24 * 3.0)

    # Gentle bridge echo
    _emit_phrase(m, 3, [(E5, 0.0, 2.5, 70)], 32 * 3.0, arc_peak=88)

    return _master_and_save_music(m, 36 * 3.0, MUSIC_DIR / "music_vikings_nordic.ogg", rt60=1.9, wet=0.24)


# ───────────────────────────────────────────────────────────────────────────
# 3. MAYANS — JUNGLE TEMPLE DAWN (96 BPM, 4/4 A Dorian/Pentatonic, 30 Bars)
# ───────────────────────────────────────────────────────────────────────────

def build_mayans_jungle() -> int:
    m = MidiBuilder(bpm=96.0, seed=303)
    m.setup_channel(0, 12, pan=44, reverb=58, volume=98)   # Wooden Marimba
    m.setup_channel(1, 24, pan=84, reverb=54, volume=92)   # Nylon Guitar
    m.setup_channel(2, 75, pan=64, reverb=72, volume=102)  # Breathy Pan Flute
    m.setup_channel(3, 74, pan=52, reverb=68, volume=92)   # Recorder harmony
    m.setup_channel(4, 46, pan=74, reverb=62, volume=90)   # Harp
    m.setup_channel(5, 49, pan=64, reverb=78, volume=82)   # Slow Strings atmospheric pad
    m.setup_channel(9, 0, pan=64, reverb=45, volume=82)    # Tribal Shakers/Woodblocks/Drums

    chords = {
        "Am": (A2, [A3, C4, E4, G4, A4]),
        "G": (G2, [G3, B3, D4, G4, B4]),
        "Fmaj7": (F2, [F3, A3, C4, E4, A4]),
        "Em7": (E2, [E3, G3, B3, D4, G4]),
        "C": (C3, [C3, G3, C4, E4, G4]),
        "Dm7": (D3, [D3, A3, C4, F4, A4]),
        "E7": (E2, [E3, Gs3, B3, D4, E4]),
    }

    seq = (
        ["Am", "G", "Fmaj7", "Em7"]  # 0..3 Jungle Mist Intro
        + ["Am", "G", "Fmaj7", "Em7", "Am", "C", "Dm7", "Em7"]  # 4..11 Theme A
        + ["Fmaj7", "G", "Am", "C", "Dm7", "G", "C", "Em7", "Am", "G"]  # 12..21 Ceremonial Groove
        + ["Fmaj7", "Em7", "Dm7", "G", "Am", "Em7", "Am", "G"]  # 22..29 Twilight Return
    )
    assert len(seq) == 30

    for bi, cname in enumerate(seq):
        b0 = bi * 4.0
        bass, notes = chords[cname]
        sec = "intro" if bi < 4 else "A" if bi < 12 else "B" if bi < 22 else "out"

        # Syncopated warm Marimba ostinato (3+3+2 clave pattern!)
        marimba_hits = (
            [(0.0, 0, 76), (0.75, 2, 64), (1.5, 1, 74), (2.5, 3, 70), (3.0, 2, 68), (3.5, 4, 72)]
            if sec != "out"
            else [(0.0, 0, 68), (1.5, 1, 62), (3.0, 2, 60)]
        )
        for boff, nidx, vel in marimba_hits:
            m.note(0, notes[min(nidx, len(notes) - 1)], b0 + boff, 0.45, velocity=vel)

        # Nylon Guitar warm bass + gentle chords
        m.note(1, bass + 12, b0, 2.0, velocity=72)
        if sec in ("A", "B"):
            m.rolled_chord(1, notes[1:4], b0 + 1.5, 1.5, velocity=64, strum_ms=20.0)
        if bi % 2 == 0:
            m.rolled_chord(4, notes[2:], b0, 2.8, velocity=62, strum_ms=24.0)

        # Lush Slow Strings atmospheric pad
        m.expression_arc(5, b0, 4.0, 58, 96 if sec == "B" else 84, 62, steps=4)
        for p in notes[1:4]:
            m.note(5, p, b0, 3.85, velocity=48 if sec == "intro" else 56)

        # Jungle shaker, claves, woodblocks & deep hand drums
        if sec in ("A", "B"):
            for sh in (0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5):
                m.drum(70, b0 + sh, 40 if sh % 1.0 == 0 else 28)  # Maracas shaker
            m.drum(41, b0, 58)
            m.drum(43, b0 + 1.5, 48)
            if sec == "B":
                m.drum(75, b0 + 0.75, 42)  # Claves
                m.drum(76, b0 + 2.25, 38)  # Hi Woodblock
                m.drum(63, b0 + 2.5, 56)   # Open Hi Conga
                m.drum(64, b0 + 3.5, 52)   # Low Conga

    # Theme A (bars 4..11): Singing Pan Flute solo
    _emit_phrase(m, 2, [
        (E5, 0.0, 1.5, 90), (G5, 1.5, 0.5, 86), (A5, 2.0, 1.5, 96), (G5, 3.5, 0.5, 86),
        (E5, 4.0, 1.5, 90), (D5, 5.5, 0.5, 82), (C5, 6.0, 1.8, 84),
        (A4, 8.5, 0.5, 82), (C5, 9.0, 1.0, 88), (D5, 10.0, 1.0, 90), (E5, 11.0, 1.0, 92),
        (B4, 12.0, 2.6, 84),
    ], 4 * 4.0)
    _emit_phrase(m, 2, [
        (A4, 0.0, 1.0, 86), (C5, 1.0, 1.0, 90), (E5, 2.0, 2.0, 96),
        (G5, 4.0, 1.5, 96), (E5, 5.5, 0.5, 86), (C5, 6.0, 1.5, 86),
        (D5, 8.0, 1.5, 90), (C5, 9.5, 0.5, 84), (A4, 10.0, 1.0, 84), (G4, 11.0, 1.0, 80),
        (A4, 12.0, 2.8, 86),
    ], 8 * 4.0)

    # Theme B (bars 12..21): Ceremonial Flute + Recorder duet
    _emit_phrase(m, 2, [
        (A5, 0.0, 1.0, 94), (G5, 1.0, 0.5, 88), (E5, 1.5, 0.5, 86), (C5, 2.0, 1.5, 90),
        (D5, 4.0, 1.0, 90), (E5, 5.0, 1.0, 92), (G5, 6.0, 1.5, 96),
        (A5, 8.0, 1.5, 98), (C6, 9.5, 0.5, 94), (A5, 10.0, 1.0, 92), (G5, 11.0, 1.0, 88),
        (E5, 12.0, 2.5, 90),
        (F5, 16.0, 1.5, 92), (E5, 17.5, 0.5, 86), (D5, 18.0, 1.0, 86), (C5, 19.0, 1.0, 84),
        (D5, 20.0, 2.0, 90), (B4, 22.0, 1.5, 82),
        (C5, 24.0, 1.5, 90), (E5, 25.5, 0.5, 88), (G5, 26.0, 2.0, 94),
        (E5, 28.0, 2.5, 88),
        (A5, 32.0, 2.0, 90), (G5, 34.0, 1.5, 84), (E5, 36.0, 2.5, 80),
    ], 12 * 4.0)
    _emit_phrase(m, 3, [
        (E5, 0.0, 1.5, 72), (A4, 2.0, 1.5, 70),
        (B4, 4.0, 1.5, 72), (D5, 6.0, 1.5, 74),
        (E5, 8.0, 2.0, 76), (C5, 10.0, 1.5, 72), (B4, 12.0, 2.5, 70),
    ], 12 * 4.0, arc_peak=98)

    # Twilight gentle outro flute
    _emit_phrase(m, 2, [
        (A5, 0.0, 2.0, 82), (G5, 4.0, 2.0, 78), (E5, 8.0, 2.5, 76), (C5, 12.0, 2.0, 72),
        (A4, 16.0, 3.0, 74),
    ], 22 * 4.0, arc_peak=98)

    return _master_and_save_music(m, 30 * 4.0, MUSIC_DIR / "music_mayans_jungle.ogg", rt60=1.8, wet=0.23)


# ───────────────────────────────────────────────────────────────────────────
# 4. MENU THEME — KINGDOM OVERTURE (82 BPM, 4/4 G Major, 20 Bars)
# ───────────────────────────────────────────────────────────────────────────

def build_menu_theme() -> int:
    m = MidiBuilder(bpm=82.0, seed=404)
    m.setup_channel(0, 46, pan=40, reverb=68, volume=98)   # Harp
    m.setup_channel(1, 24, pan=86, reverb=58, volume=92)   # Nylon Lute
    m.setup_channel(2, 73, pan=62, reverb=72, volume=102)  # Concert Flute
    m.setup_channel(3, 48, pan=64, reverb=78, volume=90)   # String Ensemble
    m.setup_channel(4, 60, pan=46, reverb=72, volume=92)   # French Horn
    m.setup_channel(5, 42, pan=78, reverb=62, volume=90)   # Solo Cello

    prog = [
        (G2, [G3, D4, B4, D5], [G4, B4, D5]),
        (Fs3 - 12, [D3, A3, D4, Fs4], [D4, Fs4, A4]),
        (E2, [E3, B3, G4, B4], [E4, G4, B4]),
        (C3, [C4, G4, E5, G5], [E4, G4, C5]),
        (G2, [G3, D4, B4, G5], [G4, B4, D5]),
        (D3, [D4, A4, Fs5, D5], [D4, Fs4, A4]),
        (A2, [A3, E4, C5, E5], [E4, A4, C5]),
        (D3, [D4, G4, A4, D5], [Fs4, A4, D5]),
        (E2, [E3, B3, G4, E5], [E4, G4, B4]),
        (B2, [B3, Fs4, D5, B4], [D4, Fs4, B4]),
        (C3, [C4, G4, E5, G5], [E4, G4, C5]),
        (D3, [D4, A4, Fs5, D5], [Fs4, A4, D5]),
        (G2, [G3, D4, B4, D5], [G4, B4, D5]),
        (E2, [E3, B3, G4, B4], [E4, G4, B4]),
        (C3, [C4, G4, C5, E5], [E4, G4, C5]),
        (D3, [D4, A4, D5, Fs5], [Fs4, A4, D5]),
        (A2, [A3, E4, C5, E5], [E4, A4, C5]),
        (D3, [D4, A4, D5, Fs5], [Fs4, A4, D5]),
        (G2, [G3, D4, B4, Fs5], [G4, B4, D5]),
        (D3, [D4, A4, D5, Fs5], [Fs4, A4, D5]),
    ]
    assert len(prog) == 20

    for bi, (bass, arp, tri) in enumerate(prog):
        b0 = bi * 4.0
        m.note(0, bass + 12, b0, 2.5, velocity=70)
        for si, pi in enumerate([0, 1, 2, 3, 2, 1, 2, 3]):
            m.note(0, arp[pi], b0 + si * 0.5, 0.75, velocity=64 + (6 if si % 2 == 0 else 0))
        m.rolled_chord(1, tri, b0, 2.0, velocity=66, strum_ms=26.0)
        m.expression_arc(3, b0, 4.0, 62, 102 if 8 <= bi < 16 else 88, 66, steps=4)
        for p in tri:
            m.note(3, p, b0, 3.85, velocity=56)
        m.note(5, bass + 12, b0, 3.85, velocity=66)
        if 8 <= bi < 16:
            m.expression_arc(4, b0, 4.0, 68, 104, 70, steps=4)
            m.note(4, tri[1], b0, 3.6, velocity=68)

    # Singing Concert Flute main melody
    _emit_phrase(m, 2, [
        (D5, 0.0, 1.5, 86), (B4, 1.5, 0.5, 80), (G4, 2.0, 1.5, 82),
        (A4, 4.0, 1.5, 84), (D5, 5.5, 0.5, 86), (Fs5, 6.0, 1.5, 90),
        (G5, 8.0, 1.5, 92), (E5, 9.5, 0.5, 86), (B4, 10.0, 1.5, 82),
        (C5, 12.0, 2.5, 84),
        (D5, 16.0, 1.5, 88), (G5, 17.5, 0.5, 92), (B5, 18.0, 1.5, 96),
        (A5, 20.0, 1.5, 92), (Fs5, 21.5, 0.5, 86), (D5, 22.0, 1.5, 84),
        (E5, 24.0, 1.5, 88), (C5, 25.5, 0.5, 82), (A4, 26.0, 1.5, 80),
        (D5, 28.0, 2.8, 86),
    ], 0.0)
    _emit_phrase(m, 2, [
        (G5, 0.0, 1.5, 94), (E5, 1.5, 0.5, 88), (B4, 2.0, 1.5, 86),
        (Fs5, 4.0, 1.5, 90), (D5, 5.5, 0.5, 84), (B4, 6.0, 1.5, 82),
        (E5, 8.0, 1.5, 90), (G5, 9.5, 0.5, 92), (C6, 10.0, 1.5, 96),
        (A5, 12.0, 2.8, 90),
        (B5, 16.0, 1.5, 94), (G5, 17.5, 0.5, 88), (D5, 18.0, 2.0, 88),
        (E5, 20.0, 2.0, 86), (B4, 22.0, 1.5, 82),
        (C5, 24.0, 2.0, 86), (G4, 26.0, 1.5, 80),
        (A4, 28.0, 2.8, 84),
        (B4, 32.0, 2.0, 82), (C5, 34.0, 1.5, 84), (D5, 36.0, 2.0, 86),
        (G5, 40.0, 3.0, 84), (Fs5, 44.0, 3.0, 78),
    ], 8 * 4.0)

    return _master_and_save_music(m, 20 * 4.0, MUSIC_DIR / "music_menu_theme.ogg", rt60=2.0, wet=0.25)


# ───────────────────────────────────────────────────────────────────────────
# 5. SKIRMISH TENSION — DEFENDING THE REALM (112 BPM, 4/4 D Minor, 24 Bars)
# ───────────────────────────────────────────────────────────────────────────

def build_skirmish_tension() -> int:
    m = MidiBuilder(bpm=112.0, seed=505)
    m.setup_channel(0, 42, pan=74, reverb=58, volume=102)  # Cello ostinato
    m.setup_channel(1, 48, pan=56, reverb=70, volume=96)   # String Ensemble
    m.setup_channel(2, 60, pan=44, reverb=72, volume=104)  # French Horn heroic lead
    m.setup_channel(3, 61, pan=78, reverb=68, volume=94)   # Brass Section accents
    m.setup_channel(4, 47, pan=58, reverb=64, volume=98)   # Timpani
    m.setup_channel(5, 46, pan=36, reverb=60, volume=86)   # Harp dramatic accents
    m.setup_channel(9, 0, pan=64, reverb=50, volume=92)    # Snare + War Drums

    seq = (
        ["Dm", "Dm", "Bb", "A7"]
        + ["Dm", "Bb", "C", "A7", "Dm", "Gm", "Bb", "A7"]
        + ["Gm", "Dm", "Eb", "A7", "Bb", "C", "Gm", "A7"]
        + ["Dm", "Bb", "Gm", "A7"]
    )
    assert len(seq) == 24

    chords = {
        "Dm": (D2, [D3, F3, A3, D4]),
        "Bb": (Bb3 - 24, [Bb3 - 12, D3, F3, Bb3]),
        "C": (C2, [C3, E3, G3, C4]),
        "A7": (A2 - 12, [A2, Cs3 := 49, E3, G3]),
        "Gm": (G2, [G3, Bb3, D4, G4]),
        "Eb": (Eb4 - 24, [Eb4 - 12, G3, Bb3, Eb4]),
    }

    for bi, cname in enumerate(seq):
        b0 = bi * 4.0
        bass, ch_n = chords[cname]
        sec = "intro" if bi < 4 else "A" if bi < 12 else "B" if bi < 20 else "turn"

        # Driving 8th-note cello pulse (1-2-3 1-2-3 1-2 feel)
        ost_pattern = [(0.0, 88), (0.5, 68), (1.0, 72), (1.5, 86), (2.0, 68), (2.5, 72), (3.0, 84), (3.5, 70)]
        for off, vel in ost_pattern:
            n_pick = ch_n[0] if off in (0.0, 1.5, 3.0) else ch_n[2]
            m.note(0, n_pick, b0 + off, 0.4, velocity=vel)

        # Strings dramatic sustain
        if bi >= 4:
            m.expression_arc(1, b0, 4.0, 76, 114, 80, steps=4)
            for p in ch_n[1:]:
                m.note(1, p + 12, b0, 3.8, velocity=68 if sec != "turn" else 74)

        # Timpani + Military Percussion
        m.note(4, bass + 12, b0, 0.8, velocity=92 if bi % 4 == 0 else 78)
        m.note(4, bass + 12, b0 + 3.0, 0.6, velocity=74)
        m.drum(36, b0, 82)
        m.drum(36, b0 + 1.5, 70)
        m.drum(41, b0 + 3.0, 76)
        if sec in ("A", "B", "turn"):
            m.drum(38, b0 + 1.0, 56)
            m.drum(38, b0 + 2.5, 62)
            m.drum(38, b0 + 3.5, 68)
            if bi % 4 == 3:
                for sub in (3.0, 3.25, 3.5, 3.75):
                    m.drum(38, b0 + sub, 64 + int(sub * 4))

        # Harp sweeping minor arpeggios every 2 bars
        if bi % 2 == 0:
            m.rolled_chord(5, [n + 12 for n in ch_n], b0, 1.8, velocity=74, strum_ms=16.0)

    # Heroic French Horn & Brass themes
    _emit_phrase(m, 2, [
        (D4, 0.0, 1.5, 96), (F4, 1.5, 0.5, 90), (A4, 2.0, 2.0, 102),
        (Bb4, 4.0, 1.5, 100), (A4, 5.5, 0.5, 92), (G4, 6.0, 1.8, 94),
        (C5, 8.0, 1.5, 104), (Bb4, 9.5, 0.5, 96), (A4, 10.0, 1.5, 94),
        (E4, 12.0, 2.5, 92),
        (D4, 16.0, 1.0, 96), (F4, 17.0, 1.0, 98), (A4, 18.0, 1.5, 104), (D5, 19.5, 0.5, 106),
        (Bb4, 20.0, 1.5, 100), (G4, 21.5, 0.5, 92), (A4, 22.0, 1.5, 94),
        (F4, 24.0, 2.0, 96), (G4, 26.0, 1.5, 94),
        (A4, 28.0, 2.8, 98),
    ], 4 * 4.0, arc_peak=124)

    _emit_phrase(m, 3, [
        (D5, 0.0, 1.5, 92), (Bb4, 2.0, 1.5, 88),
        (A4, 4.0, 2.0, 94), (F4, 6.0, 1.5, 86),
        (G4, 8.0, 1.5, 90), (Bb4, 9.5, 0.5, 92), (Eb5, 10.0, 1.5, 98),
        (Cs5, 12.0, 2.6, 94),
        (D5, 16.0, 1.5, 96), (C5, 18.0, 1.5, 94),
        (Bb4, 20.0, 2.0, 92), (G4, 22.0, 1.5, 88),
        (A4, 24.0, 2.5, 94),
    ], 12 * 4.0, arc_peak=122)

    return _master_and_save_music(m, 24 * 4.0, MUSIC_DIR / "music_skirmish_tension.ogg", rt60=1.6, wet=0.21, target_rms_db=-14.5)


def main() -> None:
    print("🎼 Composing & rendering S4WN medieval orchestral music tracks...")
    total = 0
    for fn in (
        build_romans_pastoral,
        build_vikings_nordic,
        build_mayans_jungle,
        build_menu_theme,
        build_skirmish_tension,
    ):
        total += fn()
    print(f"✅ Composed 5 seamless Ogg Vorbis music tracks ({total / 1024:.1f} KB total) in {MUSIC_DIR}")


if __name__ == "__main__":
    main()
