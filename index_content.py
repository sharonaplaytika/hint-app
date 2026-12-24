#!/usr/bin/env python3
"""
Hint Content Indexer
Scans ~/Downloads/monetization content (read-only), generates PNG previews
from both PNG exports and PSD files (via macOS sips), extracts collectible
thumbnails, and writes public/catalog.json.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

SOURCE_DIR = Path.home() / "Downloads" / "monetization content"
APP_DIR = Path.home() / "Downloads" / "hint-app"
PUBLIC_DIR = APP_DIR / "public"
PREVIEWS_DIR = PUBLIC_DIR / "previews"
COLLECTIBLES_DIR = PUBLIC_DIR / "collectibles"
CATALOG_PATH = PUBLIC_DIR / "catalog.json"

CATEGORY_MAP = {
    "feature": "Feature",
    "mini game": "Mini Game",
    "promotions": "Promotion",
    "popup": "Popup",
}

ELEMENT_KEYWORDS = {
    "avatar": "Character / Avatar",
    "character": "Character / Avatar",
    "crown": "Crown",
    "gold": "Gold / Metallic",
    "glow": "Glow Effect",
    "badge": "Badge",
    "sale": "Sale Tag",
    "logo": "Logo",
    "title": "Title Banner",
    "hammer": "Hammer / Tool",
    "island": "Island",
    "collectable": "Collectible Token",
    "milestone": "Milestone / Progress",
    "map": "Map / Path",
    "trail": "Trail / Path",
    "dice": "Dice",
    "popup": "Popup Frame",
    "frame": "Frame / Border",
    "bg": "Background",
    "blur": "Blur Backdrop",
    "tooltip": "Tooltip",
    "tile": "Board Tile",
    "reward": "Reward Box",
    "item": "Offer Item",
    "surprise": "Surprise / Mystery",
    "fortune": "Fortune / Luck",
    "heart": "Hearts",
}

THEME_HINTS = {
    "Dice": ["Board Game", "Classic", "Gold VIP"],
    "Island Rush": ["Tropical", "Adventure", "Island"],
    "Amazing Trail": ["Adventure", "Nature", "Journey"],
    "Fortune Chase": ["Luck & Gold", "Casino", "Adventure"],
    "1 or Both": ["Sale / Offer", "Choice", "Classic"],
    "1,2 Surprise": ["Mystery", "Gift", "Sale / Offer"],
    "Map Journey": ["Adventure", "Quest", "Travel"],
}


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def run_sips_to_png(src_path: Path, dst_path: Path, max_dim: int = 900) -> bool:
    try:
        res = subprocess.run(
            ["sips", "-s", "format", "png", "-Z", str(max_dim), str(src_path), "--out", str(dst_path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=45,
        )
        return res.returncode == 0 and dst_path.exists()
    except Exception:
        return False


def pick_best_preview(png_entries: list[str], psd_entries: list[str]) -> tuple[str | None, str]:
    """Return (entry_name, kind 'png'|'psd') for the best main preview."""
    preferred_pngs = ["review.png", "entry.png", "promotion.png", "bg.png", "info.png", "logo.png"]
    lower_map = {e.lower(): e for e in png_entries if "tinified/" not in e.lower()}
    for pref in preferred_pngs:
        for low, orig in lower_map.items():
            if low.endswith("/" + pref) or low == pref:
                return orig, "png"
    if png_entries:
        return png_entries[0], "png"
    if psd_entries:
        # Prefer smaller or popup/template PSD for faster preview
        preferred_psds = ["popup", "template", "review"]
        for pref in preferred_psds:
            for e in psd_entries:
                if pref in e.lower():
                    return e, "psd"
        return psd_entries[0], "psd"
    return None, "none"


def pick_collectible(png_entries: list[str]) -> str | None:
    """Find the most likely collectible/currency asset PNG inside the zip."""
    candidates = [
        "collectable.png",
        "hammer.png",
        "item_1.png",
        "character.png",
        "icon.png",
        "last_reward.png",
        "badge.png",
        "avatar_crown.png",
    ]
    non_tinified = [e for e in png_entries if "tinified/" not in e.lower()]
    for cand in candidates:
        for e in non_tinified:
            if e.lower().endswith("/" + cand) or e.lower() == cand:
                return e
    return None


def detect_elements(name: str, entries: list[str]) -> list[str]:
    found = set()
    haystack = (name + " " + " ".join(entries)).lower()
    for kw, label in ELEMENT_KEYWORDS.items():
        if kw in haystack:
            found.add(label)
    return sorted(found)


def index_all():
    PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
    COLLECTIBLES_DIR.mkdir(parents=True, exist_ok=True)

    items = []
    if not SOURCE_DIR.exists():
        raise SystemExit(f"Source directory not found: {SOURCE_DIR}")

    with tempfile.TemporaryDirectory(prefix="hint_index_") as tmp:
        tmp_path = Path(tmp)

        for cat_dir in sorted(SOURCE_DIR.iterdir()):
            if not cat_dir.is_dir() or cat_dir.name.startswith("."):
                continue
            category = CATEGORY_MAP.get(cat_dir.name.lower(), cat_dir.name.title())

            for zip_file in sorted(cat_dir.glob("*.zip")):
                item_name = zip_file.stem
                item_id = slugify(f"{category}-{item_name}")

                with zipfile.ZipFile(zip_file, "r") as zf:
                    names = [
                        n for n in zf.namelist()
                        if not n.endswith("/") and "__MACOSX" not in n and not Path(n).name.startswith(".")
                    ]
                    psd_entries = [n for n in names if n.lower().endswith(".psd")]
                    png_entries = [n for n in names if n.lower().endswith(".png")]

                    preview_entry, preview_kind = pick_best_preview(png_entries, psd_entries)
                    preview_rel = None

                    if preview_entry:
                        extracted = Path(zf.extract(preview_entry, tmp_path))
                        out_png = PREVIEWS_DIR / f"{item_id}.png"
                        if run_sips_to_png(extracted, out_png, max_dim=900):
                            preview_rel = f"previews/{item_id}.png"
                        elif preview_kind == "png":
                            shutil.copy2(extracted, out_png)
                            preview_rel = f"previews/{item_id}.png"

                    # Extract collectible thumbnail if present
                    coll_entry = pick_collectible(png_entries)
                    coll_rel = None
                    coll_name = None
                    if coll_entry:
                        extracted_c = Path(zf.extract(coll_entry, tmp_path))
                        out_c = COLLECTIBLES_DIR / f"{item_id}-collectible.png"
                        if run_sips_to_png(extracted_c, out_c, max_dim=256):
                            coll_rel = f"collectibles/{item_id}-collectible.png"
                        else:
                            shutil.copy2(extracted_c, out_c)
                            coll_rel = f"collectibles/{item_id}-collectible.png"
                        coll_name = Path(coll_entry).stem.replace("_", " ").title()

                    elements = detect_elements(item_name, names)
                    themes = THEME_HINTS.get(item_name, ["General"])

                    items.append({
                        "id": item_id,
                        "name": item_name,
                        "category": category,
                        "sourceZip": str(zip_file.relative_to(SOURCE_DIR)),
                        "fileCount": len(names),
                        "psdFiles": [Path(p).name for p in psd_entries],
                        "pngCount": len([p for p in png_entries if "tinified/" not in p.lower()]),
                        "hasPngExport": len(png_entries) > 0,
                        "previewSource": preview_kind,
                        "previewUrl": preview_rel,
                        "collectible": {
                            "name": coll_name or f"{item_name} Token",
                            "imageUrl": coll_rel,
                            "detectedFrom": Path(coll_entry).name if coll_entry else "PSD Only (No PNG export)",
                        },
                        "defaultTitle": item_name,
                        "themes": themes,
                        "designElements": elements,
                    })

    catalog = {
        "sourceFolder": str(SOURCE_DIR),
        "totalItems": len(items),
        "items": items,
    }
    CATALOG_PATH.write_text(json.dumps(catalog, indent=2), encoding="utf-8")
    print(f"Indexed {len(items)} items -> {CATALOG_PATH}")


if __name__ == "__main__":
    index_all()
