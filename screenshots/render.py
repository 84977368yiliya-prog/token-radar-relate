#!/usr/bin/env python3
"""Render the three signature query results as Devpost-ready PNG screenshots.

Reads the --markdown outputs saved in /tmp/q1.md /tmp/q2.md /tmp/q3.md
(produced by the Relate CLI against data/relate-store) and draws clean
tables with PIL. No invented data: every cell comes from the CLI output.
"""
import re
import json
from datetime import date
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# PNGs always land next to this script (screenshots/), no matter where
# the caller runs it from. A fresh clone used to write them to the
# caller's working directory instead, where index.html could not find them.
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

# Footer stamp comes from the live board when it exists, so a re-render
# after a fresh fetch never prints a stale date or row count.
_board = ROOT / "out" / "board.json"
if _board.exists():
    _b = json.loads(_board.read_text(encoding="utf-8"))
    _stamp = f"{str(_b.get('fetched_at', ''))[:10]}  ·  {len(_b.get('rows', []))} protocols ranked"
else:
    _stamp = f"{date.today().isoformat()}  ·  board rows unknown"

MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONO_B = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
CJK = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
CJK_B = "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"

W = 1240
PAD = 48
BG = (255, 255, 255)
INK = (24, 28, 34)
MUTED = (104, 112, 124)
ACCENT = (27, 77, 160)          # deep blue header bar
HDR_BG = (238, 242, 248)
ROW_ALT = (247, 249, 252)
LINE = (214, 220, 228)
GREEN = (18, 122, 62)

f_title = ImageFont.truetype(CJK_B, 34)
f_sub = ImageFont.truetype(CJK, 21)
f_cell = ImageFont.truetype(MONO, 21)
f_cell_b = ImageFont.truetype(MONO_B, 21)
f_head = ImageFont.truetype(MONO_B, 20)
f_foot = ImageFont.truetype(CJK, 18)


def parse_md_table(path):
    """Return (headers, rows) from a relate --markdown table."""
    lines = [ln for ln in open(path).read().splitlines() if ln.startswith("|")]
    headers = [c.strip() for c in lines[0].strip("|").split("|")]
    rows = []
    for ln in lines[2:]:
        cells = [c.strip().strip('"') for c in ln.strip("|").split("|")]
        rows.append(cells)
    return headers, rows


def text_w(draw, text, font):
    return draw.textlength(text, font=font)


def wrap_text(draw, text, font, max_w):
    """Greedy wrap; returns list of lines."""
    words, lines, cur = text.split(" "), [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if text_w(draw, trial, font) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def render_table_shot(path, out, kicker, title, subtitle, footer):
    headers, rows = parse_md_table(path)
    # column widths from content (header + cells), capped
    tmp = Image.new("RGB", (10, 10))
    d = ImageDraw.Draw(tmp)
    widths = []
    for i, h in enumerate(headers):
        w = text_w(d, h, f_head) + 28
        for r in rows:
            w = max(w, text_w(d, r[i], f_cell) + 28)
        widths.append(min(w, 430))
    # shrink to fit if needed
    total = sum(widths)
    avail = W - 2 * PAD
    if total > avail:
        scale = avail / total
        widths = [int(w * scale) for w in widths]
    row_h, head_h = 44, 48
    y = PAD + 144
    content_h = y + head_h + row_h * len(rows) + 30
    foot_h = 56
    img = Image.new("RGB", (W, content_h + foot_h), BG)
    d = ImageDraw.Draw(img)
    # header bar
    d.rectangle([0, 0, W, 86], fill=ACCENT)
    d.text((PAD, 26), kicker, font=ImageFont.truetype(CJK_B, 26), fill=(255, 255, 255))
    d.text((PAD, 100), title, font=f_title, fill=INK)
    d.text((PAD, 148), subtitle, font=f_sub, fill=MUTED)
    # table header
    x = PAD
    d.rectangle([PAD, y, W - PAD, y + head_h], fill=HDR_BG)
    for i, h in enumerate(headers):
        d.text((x + 14, y + 13), h, font=f_head, fill=INK)
        x += widths[i]
    d.line([(PAD, y + head_h), (W - PAD, y + head_h)], fill=LINE, width=2)
    y += head_h
    for ri, row in enumerate(rows):
        if ri % 2 == 1:
            d.rectangle([PAD, y, W - PAD, y + row_h], fill=ROW_ALT)
        x = PAD
        for i, cell in enumerate(row):
            font = f_cell_b if i == 0 else f_cell
            d.text((x + 14, y + 10), cell, font=font, fill=INK)
            x += widths[i]
        d.line([(PAD, y + row_h), (W - PAD, y + row_h)], fill=LINE, width=1)
        y += row_h
    y += 22
    d.text((PAD, y), footer, font=f_foot, fill=MUTED)
    img.save(out)
    print("saved", out, img.size)


def render_why_veda(path, out):
    headers, rows = parse_md_table(path)
    r = rows[0]
    data = dict(zip(headers, r))
    chains = [c.strip().strip('"') for c in data["chains"].strip("[]").split(",")]
    looks = [c.strip().strip('"') for c in data["looks_like"].strip("[]").split(",")]
    tmp = Image.new("RGB", (10, 10))
    d = ImageDraw.Draw(tmp)
    max_w = W - 2 * PAD
    chain_lines = wrap_text(d, ",  ".join(chains), f_cell, max_w - 30)
    looks_lines = wrap_text(d, ",  ".join(looks), f_cell, max_w - 30)
    kv = [
        ("Implied launch value", f"${data['implied_value_usd_m']}M"),
        ("TVL", f"${data['tvl_usd_m']}M"),
        ("7-day change", f"{float(data['change_7d_pct']):+.1f}%"),
        ("Category", data["category"]),
    ]
    # measure
    h = PAD + 118 + 30
    h += 48 + 44 * len(kv)          # header + kv rows
    h += 30 + 26 + 30 * len(chain_lines)   # chains label + lines
    h += 20 + 26 + 30 * len(looks_lines)   # looks label + lines
    h += 30 + 56                     # footer
    img = Image.new("RGB", (W, h), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 86], fill=ACCENT)
    d.text((PAD, 26), "Token Radar Relate  ·  Query 3", font=ImageFont.truetype(CJK_B, 26), fill=(255, 255, 255))
    d.text((PAD, 100), "为什么是 Veda 排第一？", font=f_title, fill=INK)
    d.text((PAD, 148), "Why is Veda #1? — the graph explanation, not a black-box score",
           font=f_sub, fill=MUTED)
    y = PAD + 118 + 30
    d.rectangle([PAD, y, W - PAD, y + 48], fill=HDR_BG)
    d.text((PAD + 14, y + 13), "Veda  —  #1 by implied launch value", font=f_head, fill=INK)
    y += 48
    for i, (k, v) in enumerate(kv):
        if i % 2 == 1:
            d.rectangle([PAD, y, W - PAD, y + 44], fill=ROW_ALT)
        d.text((PAD + 14, y + 10), k, font=f_cell, fill=MUTED)
        d.text((PAD + 330, y + 10), v, font=f_cell_b, fill=GREEN if k == "Implied launch value" else INK)
        d.line([(PAD, y + 44), (W - PAD, y + 44)], fill=LINE, width=1)
        y += 44
    y += 30
    d.text((PAD, y), f"Chains ({len(chains)}) — deployed on", font=f_head, fill=INK)
    y += 34
    for ln in chain_lines:
        d.text((PAD + 14, y), ln, font=f_cell, fill=INK)
        y += 30
    y += 20
    d.text((PAD, y), "Looks like — same category + shared chains", font=f_head, fill=INK)
    y += 34
    for ln in looks_lines:
        d.text((PAD + 14, y), ln, font=f_cell, fill=INK)
        y += 30
    y += 22
    d.text((PAD, y), f"Live DefiLlama data, {_stamp}  ·  relate --database data/relate-store --read-only",
           font=f_foot, fill=MUTED)
    img.save(out)
    print("saved", out, img.size)


FOOT = f"Live DefiLlama data, {_stamp}  ·  relate --database data/relate-store --read-only"

render_table_shot(
    "/tmp/q1.md", str(HERE / "query-1-top10.png"),
    "Token Radar Relate  ·  Query 1",
    "哪些没发币的协议最可能发币？",
    "Top 10 by implied launch value — the flat ranking, read from the graph",
    FOOT,
)
render_table_shot(
    "/tmp/q2.md", str(HERE / "query-2-neighbours.png"),
    "Token Radar Relate  ·  Query 2",
    "谁跟第一名最像？",
    "Who looks like the leader? — same category + shared chains with #1 (Veda)",
    FOOT,
)
render_why_veda("/tmp/q3.md", str(HERE / "query-3-why-veda.png"))
