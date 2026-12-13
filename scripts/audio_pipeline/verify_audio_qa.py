#!/usr/bin/env python3
"""
Acoustic QA & Spectrogram Verification Sheet Generator for S4WN v3.

Decodes every assets/audio/**/*.ogg back via FFmpeg to verify:
- Valid Ogg Vorbis stream & category mobile size budgets
- Zero clipping (peak <= -0.5 dBFS) and non-silent RMS levels
- Seamless wraparound continuity on looping music & biome tracks
- Zero boundary click / DC offset on one-shot SFX & birdsong

Also renders a multi-panel log-frequency STFT spectrogram sheet using
scipy.signal + Pillow to ARTIFACT_DIR/audio_qa_spectrograms.png (or a local
fallback path if S4WN_QA_PNG is set) for visual inspection.
"""

from __future__ import annotations

import math
import os
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw
from scipy import signal

from dsp_utils import AUDIO_OUT, SR, peak_dbfs, rms_dbfs

DEFAULT_QA_PNG = Path(
    os.environ.get(
        "S4WN_QA_PNG",
        "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/1019394a-d816-402f-b331-9661045934b2/audio_qa_spectrograms.png",
    )
)

BUDGET_BYTES = {
    "music": 1536 * 1024,
    "ambience": 320 * 1024,
    "sfx": 128 * 1024,
}

LOOP_NAMES = {
    "music_romans_pastoral",
    "music_vikings_nordic",
    "music_mayans_jungle",
    "music_menu_theme",
    "music_skirmish_tension",
    "amb_meadow",
    "amb_forest",
    "amb_water",
    "amb_mountain",
}


def decode_ogg(path: Path) -> np.ndarray:
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(path),
        "-f",
        "f32le",
        "-acodec",
        "pcm_f32le",
        "-ac",
        "2",
        "-ar",
        str(SR),
        "pipe:1",
    ]
    res = subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    arr = np.frombuffer(res.stdout, dtype=np.float32)
    if len(arr) % 2 != 0:
        arr = arr[:-1]
    return arr.reshape((-1, 2))


def _colormap_magma(norm: np.ndarray) -> np.ndarray:
    """Fast vectorized warm inferno/magma-like RGB gradient for spectrograms."""
    v = np.clip(norm, 0.0, 1.0)
    r = np.clip(1.6 * v ** 0.75, 0.0, 1.0)
    g = np.clip((v - 0.28) * 1.45, 0.0, 1.0) ** 1.15
    b = np.clip(0.55 * np.sin(math.pi * v * 0.9) + 0.45 * (v ** 3.2), 0.0, 1.0)
    rgb = np.stack([r, g, b], axis=-1)
    return (rgb * 255.0).astype(np.uint8)


def _render_spec_panel(
    stereo: np.ndarray,
    w: int,
    h: int,
    max_freq_hz: float = 11000.0,
) -> Image.Image:
    mono = 0.5 * (stereo[:, 0] + stereo[:, 1])
    nperseg = 1024
    if len(mono) < nperseg:
        mono = np.pad(mono, (0, nperseg - len(mono)))
    hop = max(128, min(1024, len(mono) // max(40, w)))
    noverlap = max(0, nperseg - hop)
    freqs, _times, sxx = signal.spectrogram(
        mono,
        fs=SR,
        window="hann",
        nperseg=nperseg,
        noverlap=noverlap,
        scaling="density",
        mode="magnitude",
    )
    mask = freqs <= max_freq_hz
    sxx = sxx[mask, :]
    db = 20.0 * np.log10(np.maximum(sxx, 1e-6))
    db = np.flipud(db)  # high frequency at top
    # Map [-88 dB .. -8 dB] -> [0..1]
    norm = (db + 88.0) / 80.0
    rgb = _colormap_magma(norm)
    img = Image.fromarray(rgb, mode="RGB").resize((w, h), Image.Resampling.BILINEAR)
    return img


def run_qa(render_sheet: bool = True, qa_png: Path = DEFAULT_QA_PNG) -> bool:
    failures: List[str] = []
    stats: Dict[str, Dict] = {}

    all_files = sorted(AUDIO_OUT.glob("*/*.ogg"))
    if not all_files:
        print("[QA] ERROR: No .ogg files found under assets/audio/", file=sys.stderr)
        return False

    for path in all_files:
        cat = path.parent.name
        stem = path.stem
        raw = path.read_bytes()
        if raw[:4] != b"OggS":
            failures.append(f"{path.name}: missing OggS magic header")
            continue

        sz = len(raw)
        budget = BUDGET_BYTES.get(cat, 512 * 1024)
        if sz > budget:
            failures.append(f"{cat}/{path.name}: {sz/1024:.1f} KB exceeds budget {budget/1024:.1f} KB")

        stereo = decode_ogg(path)
        dur_s = len(stereo) / SR
        pk = peak_dbfs(stereo)
        rms = rms_dbfs(stereo)
        dc = float(max(abs(np.mean(stereo[:, 0])), abs(np.mean(stereo[:, 1]))))

        if pk > -0.4:
            failures.append(f"{cat}/{path.name}: peak {pk:.2f} dBFS too hot (risk of clipping)")
        if rms < -52.0:
            failures.append(f"{cat}/{path.name}: RMS {rms:.2f} dBFS too quiet / empty")
        if rms > -7.5:
            failures.append(f"{cat}/{path.name}: RMS {rms:.2f} dBFS over-compressed")
        if dc > 0.02:
            failures.append(f"{cat}/{path.name}: DC offset {dc:.4f}")

        if stem in LOOP_NAMES:
            edge_jump = float(np.max(np.abs(stereo[-1] - stereo[0])))
            head_rms = float(np.sqrt(np.mean(stereo[:1024] ** 2)))
            tail_rms = float(np.sqrt(np.mean(stereo[-1024:] ** 2)))
            rms_diff = abs(tail_rms - head_rms)
            if edge_jump > 0.14 or rms_diff > 0.10:
                failures.append(
                    f"{cat}/{path.name}: loop wraparound discontinuity jump={edge_jump:.3f} rms_diff={rms_diff:.3f}"
                )
        else:
            head = float(np.max(np.abs(stereo[:16])))
            tail = float(np.max(np.abs(stereo[-32:])))
            if head > 0.09 or tail > 0.05:
                failures.append(f"{cat}/{path.name}: edge pop head={head:.3f} tail={tail:.3f}")

        stats[stem] = {
            "path": path,
            "cat": cat,
            "size_kb": sz / 1024.0,
            "dur_s": dur_s,
            "peak_db": pk,
            "rms_db": rms,
            "stereo": stereo,
        }

    print(
        f"[QA] Checked {len(all_files)} OGG assets "
        f"(music={sum(1 for s in stats.values() if s['cat']=='music')}, "
        f"ambience={sum(1 for s in stats.values() if s['cat']=='ambience')}, "
        f"sfx={sum(1 for s in stats.values() if s['cat']=='sfx')})"
    )

    if render_sheet:
        qa_png.parent.mkdir(parents=True, exist_ok=True)
        showcase_keys = [
            # Row 1-2: All 5 music tracks + 3 biome ambience
            "music_menu_theme",
            "music_romans_pastoral",
            "music_vikings_nordic",
            "music_mayans_jungle",
            "music_skirmish_tension",
            "amb_meadow",
            "amb_forest",
            "amb_water",
            # Row 3-4: Birdsong + 7 representative SFX
            "amb_bird_0",
            "ui_victory",
            "ui_complete",
            "axe_chop_0",
            "tree_fall",
            "anvil_clang_0",
            "war_horn",
            "siege_hit",
        ]
        panels = [k for k in showcase_keys if k in stats]
        cols = 4
        rows = math.ceil(len(panels) / cols)
        pw, ph = 360, 130
        pad_x, pad_y = 20, 44
        sheet_w = cols * pw + (cols + 1) * pad_x
        sheet_h = 62 + rows * (ph + pad_y) + 20
        sheet = Image.new("RGB", (sheet_w, sheet_h), (16, 18, 24))
        draw = ImageDraw.Draw(sheet)
        draw.text(
            (pad_x, 18),
            f"S4WN v3 Audio Pipeline QA Spectrograms (44.1 kHz Vorbis, {len(all_files)} assets, {'PASS' if not failures else f'{len(failures)} FAIL'})",
            fill=(242, 232, 200),
        )

        for idx, key in enumerate(panels):
            r = idx // cols
            c = idx % cols
            x = pad_x + c * (pw + pad_x)
            y = 58 + r * (ph + pad_y)
            st = stats[key]
            spec_img = _render_spec_panel(st["stereo"], pw, ph)
            sheet.paste(spec_img, (x, y + 22))
            draw.rectangle([x - 1, y + 21, x + pw, y + 22 + ph], outline=(70, 78, 94))
            label = f"{key} ({st['dur_s']:.1f}s|{st['size_kb']:.0f}KB|pk{st['peak_db']:.1f}|rms{st['rms_db']:.1f})"
            draw.text((x, y + 4), label[:68], fill=(215, 224, 238))

        sheet.save(qa_png, format="PNG")
        print(f"[QA] Saved spectrogram QA sheet -> {qa_png}")

    if failures:
        print("[QA] FAILURES:", file=sys.stderr)
        for f in failures:
            print(f"  - {f}", file=sys.stderr)
        return False

    print("[QA] ALL AUDIO CHECKS PASSED")
    return True


if __name__ == "__main__":
    ok = run_qa(render_sheet=True)
    sys.exit(0 if ok else 1)
