#!/usr/bin/env python3
"""Minimal crop/zoom and hex-grid verification CLI for VLM-assisted map extraction.

Designed to be called by a multimodal agent (e.g. Claude Haiku/Sonnet or Gemini Flash)
to recursively zoom into map scans, visually verify hex-grid alignment, and slice a map
into overlapping hex chunks for structured `.hexmap.yaml` transcription.
"""

from __future__ import annotations

import argparse
import math
import os
from PIL import Image, ImageDraw


def cmd_info(args: argparse.Namespace) -> None:
    im = Image.open(args.image)
    print(f"{im.size[0]}x{im.size[1]} ({im.mode})")


def cmd_crop(args: argparse.Namespace) -> None:
    im = Image.open(args.image)
    w, h = im.size
    if args.norm:
        box = (int(args.x0 * w), int(args.y0 * h), int(args.x1 * w), int(args.y1 * h))
    else:
        box = (int(args.x0), int(args.y0), int(args.x1), int(args.y1))
    cropped = im.crop(box)
    if args.scale != 1.0:
        nw = max(1, int(cropped.size[0] * args.scale))
        nh = max(1, int(cropped.size[1] * args.scale))
        cropped = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    if args.out.lower().endswith((".jpg", ".jpeg")) and cropped.mode != "RGB":
        cropped = cropped.convert("RGB")
    cropped.save(args.out)
    print(f"Saved crop {cropped.size[0]}x{cropped.size[1]} -> {args.out}")


def cmd_tiles(args: argparse.Namespace) -> None:
    im = Image.open(args.image)
    w, h = im.size
    os.makedirs(args.out_dir, exist_ok=True)
    ov_x = int(w * args.overlap)
    ov_y = int(h * args.overlap)
    step_x = w / args.cols
    step_y = h / args.rows
    for r in range(args.rows):
        for c in range(args.cols):
            x0 = max(0, int(c * step_x) - ov_x)
            y0 = max(0, int(r * step_y) - ov_y)
            x1 = min(w, int((c + 1) * step_x) + ov_x)
            y1 = min(h, int((r + 1) * step_y) + ov_y)
            tile = im.crop((x0, y0, x1, y1))
            if tile.mode != "RGB":
                tile = tile.convert("RGB")
            out_path = os.path.join(args.out_dir, f"tile-r{r + 1}-c{c + 1}.jpg")
            tile.save(out_path, quality=92)
            print(f"r{r + 1}c{c + 1}: ({x0},{y0})-({x1},{y1}) {tile.size[0]}x{tile.size[1]} -> {out_path}")


def hex_corners(cx: float, cy: float, radius: float, flat: bool) -> list[tuple[float, float]]:
    offset_deg = 0 if flat else 30
    return [
        (
            cx + radius * math.cos(math.radians(60 * i + offset_deg)),
            cy + radius * math.sin(math.radians(60 * i + offset_deg)),
        )
        for i in range(6)
    ]


def parse_hex_color(value: str) -> tuple[int, int, int]:
    cleaned = value.lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected 6-digit hex color like #dc00b4, got {value!r}")
    return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def cmd_overlay_grid(args: argparse.Namespace) -> None:
    """Draw a trial hex grid over a scan so an agent can visually verify alignment."""
    im = Image.open(args.image).convert("RGBA")
    overlay = Image.new("RGBA", im.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    r, g, b = parse_hex_color(args.color)
    stroke_rgba = (r, g, b, 200)
    fill_rgba = (r, g, b, 235)
    halo_rgba = (255, 255, 255, 220) if (0.299 * r + 0.587 * g + 0.114 * b) < 160 else (0, 0, 0, 220)

    flat = args.orientation in ("flat-up", "flat-down")
    radius = args.radius
    dx = 1.5 * radius if flat else math.sqrt(3) * radius
    dy = math.sqrt(3) * radius if flat else 1.5 * radius

    for col in range(args.cols):
        for row in range(args.rows):
            col_num = args.first_col + col
            row_num = args.first_row + row
            if flat:
                cx = args.x0 + col * dx
                stagger = (dy / 2) if (
                    (args.orientation == "flat-down" and col_num % 2 == 1)
                    or (args.orientation == "flat-up" and col_num % 2 == 0)
                ) else 0.0
                cy = args.y0 + row * dy + stagger
            else:
                cy = args.y0 + row * dy
                stagger = (dx / 2) if (
                    (args.orientation == "pointy-right" and row_num % 2 == 1)
                    or (args.orientation == "pointy-left" and row_num % 2 == 0)
                ) else 0.0
                cx = args.x0 + col * dx + stagger

            pts = hex_corners(cx, cy, radius, flat)
            draw.polygon(pts, outline=stroke_rgba)
            draw.ellipse((cx - 3, cy - 3, cx + 3, cy + 3), fill=stroke_rgba)
            label = f"{col_num:02d}{row_num:02d}"
            lx, ly = cx - 12, cy - 18
            for ox, oy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                draw.text((lx + ox, ly + oy), label, fill=halo_rgba)
            draw.text((lx, ly), label, fill=fill_rgba)

    combined = Image.alpha_composite(im, overlay).convert("RGB")
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    combined.save(args.out, quality=92)
    print(f"Saved grid overlay -> {args.out}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Crop/zoom & hex-grid verification helper.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_info = sub.add_parser("info", help="Print image dimensions")
    p_info.add_argument("image")
    p_info.set_defaults(func=cmd_info)

    p_crop = sub.add_parser("crop", help="Crop a region (pixels or --norm 0..1)")
    p_crop.add_argument("image")
    p_crop.add_argument("x0", type=float)
    p_crop.add_argument("y0", type=float)
    p_crop.add_argument("x1", type=float)
    p_crop.add_argument("y1", type=float)
    p_crop.add_argument("out")
    p_crop.add_argument("--norm", action="store_true", help="Treat coordinates as 0..1 fractions")
    p_crop.add_argument("--scale", type=float, default=1.0, help="Optional upscale factor")
    p_crop.set_defaults(func=cmd_crop)

    p_tiles = sub.add_parser("tiles", help="Slice map into overlapping tiles")
    p_tiles.add_argument("image")
    p_tiles.add_argument("out_dir")
    p_tiles.add_argument("--cols", type=int, default=2)
    p_tiles.add_argument("--rows", type=int, default=2)
    p_tiles.add_argument("--overlap", type=float, default=0.07)
    p_tiles.set_defaults(func=cmd_tiles)

    p_grid = sub.add_parser("overlay-grid", help="Overlay a trial hex grid to verify alignment")
    p_grid.add_argument("image")
    p_grid.add_argument("out")
    p_grid.add_argument("--orientation", choices=["flat-up", "flat-down", "pointy-right", "pointy-left"], required=True)
    p_grid.add_argument("--x0", type=float, required=True, help="Center X of first hex")
    p_grid.add_argument("--y0", type=float, required=True, help="Center Y of first hex")
    p_grid.add_argument("--radius", type=float, required=True, help="Hex circumradius in pixels")
    p_grid.add_argument("--cols", type=int, required=True)
    p_grid.add_argument("--rows", type=int, required=True)
    p_grid.add_argument("--first-col", type=int, default=1)
    p_grid.add_argument("--first-row", type=int, default=1)
    p_grid.add_argument("--color", default="#dc00b4", help="Overlay hex color (default #dc00b4)")
    p_grid.set_defaults(func=cmd_overlay_grid)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
