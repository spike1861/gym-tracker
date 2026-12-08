#!/usr/bin/env python3
"""Genera los íconos PNG de la app (Python puro, sin dependencias).

Uso: python3 tools/make_icons.py
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")

TOP = (34, 36, 40)
BOTTOM = (6, 6, 8)
ACCENT = (48, 209, 88)  # verde iOS
ACCENT_DARK = (30, 160, 64)

# Mancuerna en coordenadas de diseño 512x512: (cx, cy, medio ancho, medio alto, radio, color)
SHAPES = [
    (256, 256, 112, 15, 10, ACCENT_DARK),  # barra
    (256 - 120, 256, 24, 96, 16, ACCENT),  # discos internos
    (256 + 120, 256, 24, 96, 16, ACCENT),
    (256 - 174, 256, 18, 64, 13, ACCENT),  # discos externos
    (256 + 174, 256, 18, 64, 13, ACCENT),
]


def sd_round_rect(px, py, cx, cy, hw, hh, r):
    qx = abs(px - cx) - hw + r
    qy = abs(py - cy) - hh + r
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def render(size, scale=1.0):
    k = size / 512.0
    px_buf = bytearray(size * size * 4)
    shapes = [((256 + (cx - 256) * scale) * k, (256 + (cy - 256) * scale) * k, hw * scale * k, hh * scale * k, r * scale * k, col)
              for cx, cy, hw, hh, r, col in SHAPES]
    for y in range(size):
        t = y / (size - 1)
        bg = tuple(TOP[i] + (BOTTOM[i] - TOP[i]) * t for i in range(3))
        for x in range(size):
            c = list(bg)
            fx, fy = x + 0.5, y + 0.5
            for cx, cy, hw, hh, r, col in shapes:
                if abs(fx - cx) > hw + 1 or abs(fy - cy) > hh + 1:
                    continue
                d = sd_round_rect(fx, fy, cx, cy, hw, hh, r)
                a = min(1.0, max(0.0, 0.5 - d))
                if a > 0:
                    c = [c[i] * (1 - a) + col[i] * a for i in range(3)]
            o = (y * size + x) * 4
            px_buf[o:o + 4] = bytes((int(c[0] + 0.5), int(c[1] + 0.5), int(c[2] + 0.5), 255))
    return px_buf


def write_png(path, size, pixels):
    raw = b"".join(b"\x00" + bytes(pixels[y * size * 4:(y + 1) * size * 4]) for y in range(size))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, size, scale in [
        ("apple-touch-icon.png", 180, 1.0),
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-512.png", 512, 0.78),
    ]:
        write_png(os.path.join(OUT, name), size, render(size, scale))
        print("ok", name)
