#!/usr/bin/env python3
"""Generate the app icons in icons/: a cup drawn with a cream line on cobalt.

No dependencies: the glyph is stroked with analytic anti-aliasing and PNGs are written with zlib.
The cup is deliberately a little uneven (slightly bent lines, open ends) like the in-app drawings.
Run from the repo root:  python3 tools/make_icons.py
"""
import math
import os
import struct
import zlib

COBALT = (0x2B, 0x3F, 0xB0)
CREAM = (0xF4, 0xEF, 0xE6)
STROKE = 1.9  # in the 24-unit icon grid


def cubic(p0, p1, p2, p3, n=20):
    pts = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        pts.append(tuple(u**3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t**3 * d for a, b, c, d in zip(p0, p1, p2, p3)))
    return pts


# Path data as in icon.svg (24-unit grid): cup body, handle, saucer line, two wisps of steam.
BODY = [(4.6, 9.2)] + cubic((4.6, 9.2), (4.5, 12.5), (4.9, 15.6), (6.4, 17.3)) + cubic((6.4, 17.3), (8.2, 19.4), (13.2, 19.5), (15.0, 17.4)) + cubic((15.0, 17.4), (16.3, 15.8), (16.6, 12.4), (16.5, 9.0))
RIM = cubic((3.4, 9.1), (7.8, 8.7), (13.0, 9.4), (17.7, 9.0))
HANDLE = cubic((16.6, 10.4), (19.6, 9.6), (21.0, 12.2), (19.2, 14.4)) + cubic((19.2, 14.4), (18.6, 15.2), (17.6, 15.5), (16.3, 15.7))[1:]
SAUCER = cubic((2.6, 21.0), (7.0, 21.6), (14.0, 21.4), (19.0, 20.9))
STEAM1 = cubic((8.0, 5.8), (7.2, 4.6), (9.0, 3.9), (8.3, 2.4))
STEAM2 = cubic((12.2, 5.8), (11.4, 4.6), (13.2, 3.9), (12.5, 2.4))
POLYLINES = [BODY, RIM, HANDLE, SAUCER, STEAM1, STEAM2]
SEGMENTS = [(a, b) for line in POLYLINES for a, b in zip(line, line[1:])]


def seg_dist(px, py, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0 if l2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
    qx, qy = ax + t * dx - px, ay + t * dy - py
    return math.sqrt(qx * qx + qy * qy)


def render(size, glyph_frac):
    """Square icon: cobalt fill, cream glyph centred at glyph_frac of the size. Opaque (the OS masks it)."""
    scale = size * glyph_frac / 24.0
    off = (size - 24 * scale) / 2
    half = STROKE * scale / 2
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            gx, gy = (x + 0.5 - off) / scale, (y + 0.5 - off) / scale
            g = 0.0
            if -2 < gx < 26 and -2 < gy < 26:
                d = min(seg_dist(gx, gy, a, b) for a, b in SEGMENTS) * scale
                g = max(0.0, min(1.0, half - d + 0.5))
            row += bytes([round(c * (1 - g) + k * g) for c, k in zip(COBALT, CREAM)] + [255])
        rows.append(bytes(row))
    return rows


def write_png(path, rows):
    size = len(rows)
    raw = b"".join(b"\x00" + r for r in rows)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + \
        chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print("wrote", path)


def path_d(pts):
    return "M" + " L".join("%.2f %.2f" % p for p in pts)


def write_svg(path):
    d = " ".join(path_d(line) for line in POLYLINES)
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
           '<rect width="512" height="512" rx="112" fill="#2B3FB0"/>'
           '<g transform="translate(97.5 97.5) scale(13.2)" fill="none" stroke="#F4EFE6" stroke-width="%s" '
           'stroke-linecap="round" stroke-linejoin="round"><path d="%s"/></g></svg>\n' % (STROKE, d))
    with open(path, "w") as f:
        f.write(svg)
    print("wrote", path)


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
    os.makedirs(out, exist_ok=True)
    write_svg(os.path.join(out, "icon.svg"))
    # "any" icons: full square (Android and iOS apply their own mask), glyph at 62% of the size.
    write_png(os.path.join(out, "icon-192.png"), render(192, 0.62))
    write_png(os.path.join(out, "icon-512.png"), render(512, 0.62))
    write_png(os.path.join(out, "apple-touch-icon.png"), render(180, 0.62))
    # maskable: glyph inside the central safe zone (60% circle → glyph at 46% of the size).
    write_png(os.path.join(out, "maskable-512.png"), render(512, 0.46))
