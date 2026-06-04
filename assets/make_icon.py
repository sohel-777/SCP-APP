"""Generate assets/icon.png (1024x1024) for the SCP App.

A macOS-style rounded squircle with a vertical blue gradient and a bold white
double-arrow (the universal "transfer between two systems" motif). Rendered at
4x and downscaled with LANCZOS for crisp anti-aliased edges.
"""

import os
from PIL import Image, ImageDraw

S = 4096           # supersampled canvas
OUT = 1024         # final size
K = S // OUT       # scale factor (4)

TOP = (95, 150, 255)     # #5f96ff
BOTTOM = (38, 78, 168)   # #264ea8

here = os.path.dirname(os.path.abspath(__file__))


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


# --- vertical gradient ---
grad = Image.new("RGB", (1, S))
px = grad.load()
for y in range(S):
    px[0, y] = lerp(TOP, BOTTOM, y / (S - 1))
grad = grad.resize((S, S))

# --- squircle mask ---
mask = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(mask)
margin = int(S * 0.085)
radius = int(S * 0.225)
md.rounded_rectangle([margin, margin, S - margin, S - margin], radius=radius, fill=255)

icon = Image.new("RGBA", (S, S), (0, 0, 0, 0))
icon.paste(grad, (0, 0), mask)

# --- subtle top sheen ---
sheen = Image.new("L", (1, S), 0)
sp = sheen.load()
for y in range(S):
    t = y / (S - 1)
    sp[0, y] = int(46 * max(0.0, 1 - t * 2.6))  # fades out by ~38% height
sheen = sheen.resize((S, S))
white = Image.new("RGBA", (S, S), (255, 255, 255, 255))
# combine sheen with squircle so it doesn't bleed past the rounded edge
sheen_mask = Image.new("L", (S, S), 0)
sheen_mask.paste(sheen, (0, 0), mask)
icon = Image.alpha_composite(icon, Image.composite(white, Image.new("RGBA", (S, S), (0, 0, 0, 0)), sheen_mask))

# --- bold double arrow (coords in 1024 space, scaled by K) ---
draw = ImageDraw.Draw(icon)
W = (255, 255, 255, 255)
th = 92 * K  # shaft thickness


def arrow(y, x_start, x_head_base, x_tip, head_half):
    y *= K
    x_start *= K
    x_head_base *= K
    x_tip *= K
    head_half *= K
    draw.line([(x_start, y), (x_head_base, y)], fill=W, width=th)
    draw.ellipse([x_start - th // 2, y - th // 2, x_start + th // 2, y + th // 2], fill=W)
    draw.polygon(
        [(x_head_base, y - head_half), (x_head_base, y + head_half), (x_tip, y)],
        fill=W,
    )


# top arrow -> pointing right
arrow(y=432, x_start=292, x_head_base=596, x_tip=742, head_half=104)
# bottom arrow <- pointing left
arrow(y=592, x_start=732, x_head_base=428, x_tip=282, head_half=104)

icon = icon.resize((OUT, OUT), Image.LANCZOS)
out_path = os.path.join(here, "icon.png")
icon.save(out_path)
print("wrote", out_path)
