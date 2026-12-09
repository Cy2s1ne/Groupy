#!/usr/bin/env python3
"""生成 Groupy 扩展图标（无外部素材）。"""
from pathlib import Path

from PIL import Image, ImageDraw

SIZE = 128
TOP = (108, 124, 255)
BOTTOM = (62, 82, 235)
OUT = Path(__file__).resolve().parent.parent / "icons"


def gradient(size):
    image = Image.new("RGB", (size, size))
    pixels = image.load()
    for y in range(size):
        ratio = y / (size - 1)
        color = tuple(round(TOP[i] * (1 - ratio) + BOTTOM[i] * ratio) for i in range(3))
        for x in range(size):
            pixels[x, y] = color
    return image


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    base = gradient(SIZE).convert("RGBA")

    mask = Image.new("L", (SIZE, SIZE), 0)
    ImageDraw.Draw(mask).rounded_rectangle((4, 4, SIZE - 4, SIZE - 4), radius=28, fill=255)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(base, (0, 0), mask)

    draw = ImageDraw.Draw(canvas)
    bars = [
        (32, 34, 96, 50, 235),
        (32, 57, 96, 73, 210),
        (32, 80, 76, 96, 165),
    ]
    for left, top, right, bottom, alpha in bars:
        overlay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        ImageDraw.Draw(overlay).rounded_rectangle(
            (left, top, right, bottom), radius=6, fill=(255, 255, 255, alpha)
        )
        canvas = Image.alpha_composite(canvas, overlay)

    for size in (128, 48, 32, 16):
        image = canvas if size == 128 else canvas.resize((size, size), Image.LANCZOS)
        image.save(OUT / f"icon{size}.png")

    print("icons written to", OUT)


if __name__ == "__main__":
    main()
