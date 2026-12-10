"""Shrink the README screenshots with a 256-colour palette (optional; needs Pillow).

    node scripts/browser_check.mjs --screenshots docs/screenshots
    python scripts/shrink_screenshots.py docs/screenshots

Interface screenshots have few distinct colours, so a dithered palette keeps them visually
identical at roughly a third of the size. The application itself never needs Pillow.
"""
from __future__ import annotations

from pathlib import Path
import sys

try:
    from PIL import Image
except ImportError:  # pragma: no cover - optional developer tool
    sys.exit("Pillow is not installed. Run: pip install pillow")


def shrink(folder: Path) -> int:
    paths = sorted(folder.glob("*.png"))
    if not paths:
        print(f"No PNG files in {folder}.", file=sys.stderr)
        return 1
    for path in paths:
        before = path.stat().st_size
        with Image.open(path) as image:
            if image.mode == "P":
                print(f"{path.name}: already uses a palette, skipped")
                continue
            palette = image.convert("RGB").quantize(colors=256, method=Image.Quantize.MEDIANCUT,
                                                    dither=Image.Dither.FLOYDSTEINBERG)
        palette.save(path, optimize=True)
        print(f"{path.name}: {before // 1024} KB -> {path.stat().st_size // 1024} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(shrink(Path(sys.argv[1] if len(sys.argv) > 1 else "docs/screenshots")))
