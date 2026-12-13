#!/usr/bin/env python3
"""
Master Offline Audio Build Script for S4WN v3.

Runs:
1. compose_music.build_all_music()  (FluidSynth orchestral/folk soundtracks)
2. build_ambience.build_all_ambience() (seamless 18s biome loops & birdsong)
3. build_sfx.build_all_sfx()        (physical DSP + FluidSynth UI & world Foley)
4. verify_audio_qa.run_qa()         (FFmpeg round-trip checks & spectrogram QA sheet)
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from build_ambience import build_all_ambience
from build_sfx import build_all_sfx
from compose_music import (
    build_mayans_jungle,
    build_menu_theme,
    build_romans_pastoral,
    build_skirmish_tension,
    build_vikings_nordic,
)
from dsp_utils import find_soundfont
from verify_audio_qa import run_qa


def main() -> int:
    t0 = time.monotonic()
    sf2 = find_soundfont()
    print(f"[build_all] Using GM SoundFont: {sf2}")

    print("\n=== Stage 1: Composing Music Soundtracks ===")
    music_sizes = {
        "music_romans_pastoral": build_romans_pastoral(),
        "music_vikings_nordic": build_vikings_nordic(),
        "music_mayans_jungle": build_mayans_jungle(),
        "music_menu_theme": build_menu_theme(),
        "music_skirmish_tension": build_skirmish_tension(),
    }

    print("\n=== Stage 2: Building Biome Ambience & Birdsong ===")
    amb_sizes = build_all_ambience()

    print("\n=== Stage 3: Synthesizing UI Cues & World Foley ===")
    sfx_sizes = build_all_sfx()

    print("\n=== Stage 4: Acoustic QA & Spectrogram Verification ===")
    ok = run_qa(render_sheet=True)

    total_kb = (sum(music_sizes.values()) + sum(amb_sizes.values()) + sum(sfx_sizes.values())) / 1024.0
    dt = time.monotonic() - t0
    print(
        f"\n[build_all] Done in {dt:.1f}s: "
        f"{len(music_sizes)} music + {len(amb_sizes)} ambience + {len(sfx_sizes)} sfx "
        f"= {total_kb/1024.0:.2f} MB total."
    )
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
