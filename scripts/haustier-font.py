#!/usr/bin/env python3
"""Erzeugt die Schriften für das Widget „Haustier“ (Knubbel).

Knubbel ist ein kleines Tamagotchi: Seine Laune hängt nur daran, wann er gefüttert wurde
(Logik in ios/App/AntonOSWidgets/HaustierWidget.swift). Je Laune eine Schrift mit 60 Bildern (eins pro Sekunde, siehe sekundenschrift.py):
  AntonTierNormal  – bummelt hin und her, blinzelt
  AntonTierFroh    – hüpft hin und her, strahlt
  AntonTierParty   – tanzt, Noten fliegen, Sterne funkeln (kurz nach dem Essen)
  AntonTierTraurig – sitzt unter einer Regenwolke, eine Träne kullert (lange nichts bekommen)
  AntonTierSchlaf  – liegt und schnarcht, Zs steigen auf, Mond
  AntonTierEssen   – mampft einen Apfel, Herzchen steigen auf (gleich nach dem Füttern)
  AntonTierHunger  – sitzt vor dem leeren Napf und träumt von einem Apfel
  AntonTierKrank   – liegt mit Fieberthermometer, schwitzt und zittert
  AntonTierTot     – Geist schwebt über einem Grabstein
Dazu je Laune eine Sperrbildschirm-Schrift AntonTierSperr* (fast quadratisch, 1,1 : 1): Knubbel bleibt in der Mitte,
ist rund 1,5-mal so groß, Augen und Beiwerk sind kräftiger und es gibt keinen Boden-Strich – dort ist das Widget
nur 72 pt hoch und einfarbig.
Aufruf: pip install fonttools && python3 scripts/haustier-font.py
Schreibt ios/App/AntonOSWidgets/AntonTier*.otf
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sekundenschrift import build_font, ccw, circle, cw, ellipse  # noqa: E402

WIDTH = 2200
GROUND = 40
OUT_DIR = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "ios", "App", "AntonOSWidgets"))

RX, RY = 260, 220     # Körper
FOOT = 70             # Höhe der Füße
MARGIN = 330          # Abstand der Körpermitte zum Rand


def band(points, w):
    """Ein einziges Vieleck um einen Linienzug (für Löcher, die sich nicht überlappen dürfen)."""
    left, right = [], []
    n = len(points)
    for i, (x, y) in enumerate(points):
        a = points[max(i - 1, 0)]
        b = points[min(i + 1, n - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy) or 1
        nx, ny = -dy / d * w / 2, dx / d * w / 2
        left.append((x + nx, y + ny))
        right.append((x - nx, y - ny))
    return left + right[::-1]


def arc(cx, cy, rx, ry, a0, a1, n=10):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def walk_x(sec):
    """0–29 nach rechts, 30–59 zurück; liefert (x, Blickrichtung)"""
    span = WIDTH - 2 * MARGIN
    if sec < 30:
        return MARGIN + span * sec / 29, 1
    return WIDTH - MARGIN - span * (sec - 30) / 29, -1


def knubbel(x, lift=0, sx=1.0, sy=1.0, rot=0.0, look=0, eyes="open", mouth="smile",
            feet="stand", step=0, arms=None, tear=None, ears=True):
    """Konturen des Haustiers. Körpermitte bei x, Füße auf dem Boden (+ lift)."""
    rx, ry = RX * sx, RY * sy
    cy = GROUND + FOOT * 0.6 + ry + lift
    out = []
    # Füße
    if feet == "stand":
        off = [(-1, 12 * step), (1, -12 * step)]
        for side, dy in off:
            out.append(ccw(ellipse(x + side * rx * 0.45, GROUND + FOOT / 2 + lift + max(dy, 0), 70, FOOT / 2, 16)))
    elif feet == "lie":
        for side in (-1, 1):
            out.append(ccw(ellipse(x + side * rx * 0.85, GROUND + 30, 60, 30, 14)))
    # Körper
    c, s = math.cos(rot), math.sin(rot)

    def P(px, py):
        """Punkt relativ zur Körpermitte, mitgedreht"""
        return (x + px * c - py * s, cy + px * s + py * c)

    out.append(ccw(ellipse(x, cy, rx, ry, 40, rot)))
    # Ohren
    if ears:
        for side in (-1, 1):
            base = [P(side * rx * 0.28, ry * 0.80), P(side * rx * 0.68, ry * 0.55), P(side * rx * 0.62, ry * 1.25)]
            out.append(ccw(base))
    # Arme
    if arms:
        for side, ang in zip((-1, 1), arms):
            sh = P(side * rx * 0.92, ry * 0.05)
            tip = (sh[0] + side * 150 * math.cos(math.radians(ang)), sh[1] + 150 * math.sin(math.radians(ang)))
            out.append(ccw(band([sh, tip], 56)))
            out.append(ccw(circle(tip[0], tip[1], 34, 14)))
    # Gesicht (Löcher)
    ex, ey = rx * 0.34, ry * 0.22
    for side in (-1, 1):
        cx_, cy_ = P(side * ex + look * 22, ey)
        if eyes == "open":
            out.append(cw(ellipse(cx_, cy_, 40, 52, 18)))
            out.append(ccw(circle(cx_ + look * 12, cy_ - 8, 20, 12)))  # Pupille
        elif eyes == "closed":   # schlafend: Bogen nach unten
            out.append(cw(band(arc(cx_, cy_ + 10, 38, 22, 200, 340), 18)))
        elif eyes == "happy":    # ^ ^
            out.append(cw(band(arc(cx_, cy_ - 14, 38, 34, 20, 160), 20)))
        elif eyes == "sad":      # halb geschlossen, hängend
            out.append(cw(ellipse(cx_, cy_ - 12, 36, 26, 16)))
            out.append(ccw(circle(cx_, cy_ - 18, 15, 10)))
            brow = [(cx_ - side * 50, cy_ + 48), (cx_ + side * 40, cy_ + 72)]
            out.append(ccw(band(brow, 18)))
    mx, my = P(look * 18, -ry * 0.22)
    if mouth == "smile":
        out.append(cw(band(arc(mx, my + 30, 70, 50, 205, 335), 20)))
    elif mouth == "big":         # offenes Lachen
        pts = arc(mx, my + 20, 80, 75, 180, 360, 14)
        out.append(cw(pts))
    elif mouth == "frown":
        out.append(cw(band(arc(mx, my - 50, 60, 40, 30, 150), 20)))
    elif mouth == "o":
        out.append(cw(ellipse(mx, my, 22, 26, 12)))
    elif mouth == "snore":
        out.append(cw(ellipse(mx, my + 10, 30, 18, 12)))
    if tear is not None:         # Träne rutscht von 0 (Auge) bis 1 (Kinn)
        tx, ty = P(-ex - 10, ey - 70 - tear * (ry * 0.75))
        out.append(cw(drop(tx, ty, 22)))
    return out


def drop(x, y, r):
    """Tropfen mit Spitze nach oben"""
    bottom = [(x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a))) for a in range(-180, 1, 20)]
    return bottom + [(x + r * 0.7, y + r * 0.9), (x, y + r * 2.5), (x - r * 0.7, y + r * 0.9)]


def ground():
    return [ccw([(0, GROUND - 16), (WIDTH, GROUND - 16), (WIDTH, GROUND), (0, GROUND)])]


def note(x, y, s=1.0):
    head = ccw(ellipse(x, y, 44 * s, 32 * s, 16, 0.4))
    stem = ccw([(x + 34 * s, y + 8 * s), (x + 52 * s, y + 8 * s), (x + 52 * s, y + 170 * s), (x + 34 * s, y + 170 * s)])
    flag = ccw([(x + 52 * s, y + 170 * s), (x + 52 * s, y + 130 * s), (x + 110 * s, y + 90 * s), (x + 100 * s, y + 130 * s)])
    return [head, stem, flag]


def star(x, y, r):
    pts = []
    for i in range(8):
        a = math.pi / 2 + i * math.pi / 4
        rr = r if i % 2 == 0 else r * 0.3
        pts.append((x + rr * math.cos(a), y + rr * math.sin(a)))
    return [ccw(pts)]


def zed(x, y, s):
    w, h, t = 90 * s, 100 * s, 22 * s
    return [ccw([(x, y + h), (x + w, y + h), (x + w, y + h - t), (x + t * 1.4, y + t), (x + w, y + t), (x + w, y), (x, y), (x, y + t), (x + w - t * 1.4, y + h - t), (x, y + h - t)])]


def moon(x, y, r):
    outer = [(x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a))) for a in range(60, 301, 12)]
    inner = [(x + r * 0.45 + r * 0.8 * math.cos(math.radians(a)), y + r * 0.8 * math.sin(math.radians(a))) for a in range(235, 124, -12)]
    return [ccw(outer + inner)]


def cloud(x, y):
    return [ccw(circle(x + dx, y + dy, r, 20)) for dx, dy, r in [(-130, 0, 85), (0, 40, 115), (130, 0, 90), (0, -20, 95)]]


def heart(x, y, r):
    pts = []
    for i in range(24):
        a = 2 * math.pi * i / 24
        hx = 16 * math.sin(a) ** 3
        hy = 13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a)
        pts.append((x + hx * r / 16, y + hy * r / 16))
    return [ccw(pts)]


def apple(x, y, r, hole=False):
    """Apfel mit Stiel und Blatt; hole=True zeichnet ihn als Loch (z. B. in einer Denkblase)"""
    f = cw if hole else ccw
    body = [(x + r * 1.05 * math.cos(a) * (1 - 0.08 * math.sin(a)), y + r * math.sin(a) - (0.18 * r if abs(math.cos(a)) < 0.3 and math.sin(a) > 0 else 0))
            for a in [2 * math.pi * i / 24 for i in range(24)]]
    out = [f(body)]
    out.append(f([(x - 0.06 * r, y + 0.85 * r), (x + 0.06 * r, y + 0.85 * r), (x + 0.12 * r, y + 1.35 * r), (x, y + 1.35 * r)]))
    out.append(f(ellipse(x + 0.38 * r, y + 1.2 * r, 0.3 * r, 0.13 * r, 12, 0.5)))
    return out


def bowl(x, w=200):
    return [ccw([(x - w / 2 - 20, GROUND + 80), (x + w / 2 + 20, GROUND + 80)] + [(x + w / 2 - w * i / 12 * 1.0, GROUND + 80 - 70 * math.sin(math.pi * i / 12)) for i in range(1, 12)])]


# ---------- Launen ----------

def normal(t):
    x, d = walk_x(t)
    blink = t % 10 == 7
    look = 0 if t % 15 in (5, 6) else d
    return ground() + knubbel(x, lift=15 if t % 2 else 0, look=look, eyes="closed" if blink else "open",
                              mouth="o" if t % 15 == 6 else "smile", step=1 if t % 2 else -1)


def froh(t):
    x, d = walk_x(t)
    air = t % 2 == 1
    return ground() + knubbel(x, lift=170 if air else 0, sx=0.94 if air else 1.08, sy=1.08 if air else 0.9,
                              look=d, eyes="happy" if t % 6 < 3 else "open", mouth="big",
                              arms=(60, 60) if air else (-20, -20), feet="stand")


def party(t):
    x = WIDTH / 2
    phase = t % 4
    rot = {0: 0.0, 1: 0.2, 2: 0.0, 3: -0.2}[phase]
    lift = 120 if phase in (0, 2) and t % 8 < 4 else 0
    arms = [(70, 20), (40, 70), (20, 80), (70, 40)][phase]
    out = ground() + knubbel(x + {0: 0, 1: 60, 2: 0, 3: -60}[phase], lift=lift, rot=rot,
                             eyes="happy", mouth="big", arms=arms, step=1 if phase % 2 else -1)
    # Noten steigen links und rechts auf
    for k, side in enumerate((-1, 1, -1, 1)):
        p = ((t + k * 3) % 6) / 6
        nx = x + side * (480 + 160 * p) + (k // 2) * side * 220
        out += note(nx, 260 + 580 * p, 0.9 - 0.3 * p)
    # Sterne funkeln
    spots = [(160, 820), (520, 900), (1680, 880), (2050, 760), (1150, 950), (330, 560), (1900, 520)]
    for i, (sx_, sy_) in enumerate(spots):
        if (t + i) % 3 != 0:
            out += star(sx_, sy_, 46 if (t + i) % 3 == 1 else 30)
    return out


def traurig(t):
    sway = math.sin(2 * math.pi * t / 20) * 40
    x = WIDTH * 0.42 + sway
    tear = (t % 6) / 5
    out = ground() + knubbel(x, sx=1.04, sy=0.92, eyes="sad", mouth="frown", tear=tear if t % 6 != 5 else None)
    # Regenwolke über dem Kopf, Tropfen fallen
    cxl, cyl = x + 30, 860
    out += cloud(cxl, cyl)
    for k in range(5):
        dx = -180 + k * 90
        fall = ((t * 2 + k * 3) % 6) / 6
        y = cyl - 140 - fall * 230
        if y > GROUND + FOOT + RY * 2.0 + 30:
            out.append(ccw(drop(cxl + dx, y, 16)))
    return out


def schlaf(t):
    x = WIDTH * 0.40
    breath = 1.0 if t % 4 < 2 else 1.07
    out = ground() + knubbel(x, sx=1.15, sy=0.72 * breath, eyes="closed", mouth="snore" if t % 4 < 2 else "o",
                             feet="lie", ears=True)
    for k in range(3):
        p = ((t + k * 2) % 6) / 6
        out += zed(x + 260 + p * 420 + k * 20, 430 + p * 400, 0.6 + p * 0.8)
    out += moon(2020, 800, 120)
    if t % 3 == 0:
        out += star(1700, 930, 30)
    if t % 5 == 2:
        out += star(2100, 520, 26)
    return out


def essen(t):
    x = WIDTH * 0.40
    chew = t % 2 == 0
    out = ground() + knubbel(x, sx=1.04 if chew else 1.0, sy=0.96 if chew else 1.0, look=1,
                             eyes="happy" if t % 4 < 2 else "open", mouth="big" if chew else "smile", step=0)
    # Der Apfel wird kleiner, nach einer Minute kommt ein neuer
    r = 120 * (1 - (t % 30) / 36)
    out += apple(x + RX + 170, GROUND + r + 10, r)
    if not chew:
        for k in range(3):
            out.append(ccw(circle(x + RX + 40 + k * 35, GROUND + 60 + (k * 37 + t * 11) % 90, 12, 8)))
    for k in range(3):
        p = ((t + k * 2) % 6) / 6
        out += heart(x - 120 + k * 120 + p * 60, 600 + p * 330, 34 + 26 * p)
    return out


def hunger(t):
    x = WIDTH * 0.36
    out = ground() + knubbel(x, sx=1.02, sy=0.94, look=1, eyes="sad" if t % 8 < 5 else "open",
                             mouth="o" if t % 3 else "frown")
    out += bowl(x + RX + 190)
    # Denkblase mit Apfel, pulsiert
    bx, by = x + RX + 470, 720
    br = 210 if t % 2 else 190
    out.append(ccw(ellipse(bx, by, br * 1.25, br, 28)))
    out += apple(bx, by - 40, 85 if t % 2 else 75, hole=True)
    out.append(ccw(circle(x + RX + 120, 520, 30, 12)))
    out.append(ccw(circle(x + RX + 210, 590, 44, 14)))
    # Magenknurren
    if t % 3 == 0:
        for k in range(2):
            zx = x - RX - 120 - k * 50
            out.append(ccw(band([(zx, 200 + k * 40), (zx - 30, 230 + k * 40), (zx, 260 + k * 40), (zx - 30, 290 + k * 40)], 18)))
    return out


def cross(x, y, r, w):
    """Pluszeichen als ein Vieleck"""
    a, b = w / 2, r
    return [(x - a, y - b), (x + a, y - b), (x + a, y - a), (x + b, y - a), (x + b, y + a), (x + a, y + a),
            (x + a, y + b), (x - a, y + b), (x - a, y + a), (x - b, y + a), (x - b, y - a), (x - a, y - a)]


def krank(t):
    shiver = 14 if t % 2 else -14
    x = WIDTH * 0.40 + shiver
    out = ground() + knubbel(x, sx=1.12, sy=0.8, eyes="sad", mouth="o", feet="lie")
    cy = GROUND + FOOT * 0.6 + RY * 0.8
    # Fieberthermometer aus dem Mund
    mx, my = x + 0, cy - RY * 0.8 * 0.22
    tip = (mx + 430, my + 170)
    out.append(ccw(band([(mx + 30, my + 8), tip], 26)))
    out.append(ccw(circle(tip[0] + 6, tip[1] + 4, 30, 14)))
    # Schweißtropfen fallen neben dem Kopf
    for k, side in enumerate((-1, 1)):
        p = ((t + k * 3) % 6) / 6
        out.append(ccw(drop(x + side * (RX * 1.12 + 40), cy + RY * 0.5 - p * 180, 20)))
    # Rotes Kreuz pulsiert
    r = 95 if t % 2 else 75
    out.append(ccw(cross(x + RX + 520, 720, r, r * 0.65)))
    # Frost-Sterne beim Zittern
    if t % 3 == 0:
        out += star(x - RX - 160, 620, 36)
    return out


def tot(t):
    # Grabstein mit Kreuz
    gx = WIDTH * 0.40
    stone = [(gx - 170, GROUND), (gx + 170, GROUND)] + arc(gx, GROUND + 330, 170, 170, 0, 180, 16)
    out = ground() + [ccw(stone)]
    out.append(cw(cross(gx, GROUND + 300, 110, 46)))
    # Gras
    for k in range(-3, 4):
        bx = gx + k * 70
        out.append(ccw([(bx - 18, GROUND), (bx + 18, GROUND), (bx + 4, GROUND + 60 + (k % 2) * 25)]))
    # Geist schwebt auf und ab, schwankt
    phase = math.sin(2 * math.pi * t / 8)
    hx = gx + 480 + math.sin(2 * math.pi * t / 20) * 120
    hy = 520 + phase * 70
    top = arc(hx, hy, 170, 190, 0, 180, 16)              # rechts über oben nach links
    hem = [(hx - 170 + 340 * i / 12, hy - 200 + (45 if (i + t) % 2 else 0)) for i in range(13)]
    out.append(ccw(top + [(hx - 170, hy - 160)] + hem + [(hx + 170, hy - 160)]))
    for side in (-1, 1):
        out.append(cw(ellipse(hx + side * 60, hy + 50, 28, 40, 14)))
    out.append(cw(ellipse(hx, hy - 60, 30, 36, 12)))
    # Heiligenschein
    out.append(ccw(ellipse(hx, hy + 260, 130, 34, 24)))
    out.append(cw(ellipse(hx, hy + 260, 96, 16, 24)))
    # Sterne
    for i, (sx_, sy_) in enumerate([(200, 820), (1700, 900), (2050, 640), (1250, 950)]):
        if (t + i) % 3:
            out += star(sx_, sy_, 34)
    return out


# ---------- Sperrbildschirm (klein, einfarbig) ----------

MINI_WIDTH = 1100
MID = MINI_WIDTH / 2


def scaled(contours, cx, k, base=GROUND):
    """Konturen um den Punkt (cx, Boden) vergrößern"""
    return [[(cx + (x - cx) * k, base + (y - base) * k) for x, y in c] for c in contours]


def big(x, k=1.35, **kw):
    """Knubbel groß; x ist die Körpermitte im kleinen Bild"""
    return scaled(knubbel(x, **kw), x, k)


def mini_normal(t):
    sway = [0, 30, 0, -30][t % 4]
    blink = t % 10 == 7
    look = [1, 1, 1, 0, -1, -1, -1, 0][(t // 2) % 8]
    return big(MID + sway, lift=18 if t % 2 else 0, look=look, eyes="closed" if blink else "open",
               mouth="o" if t % 15 == 6 else "smile", step=1 if t % 2 else -1)


def mini_froh(t):
    air = t % 2 == 1
    out = big(MID, k=1.25, lift=150 if air else 0, sx=0.94 if air else 1.08, sy=1.08 if air else 0.9,
              eyes="happy" if t % 6 < 3 else "open", mouth="big", arms=(60, 60) if air else None)
    if air:
        out += star(110, 860, 60) + star(990, 820, 44)
    return out


def mini_party(t):
    phase = t % 4
    rot = {0: 0.0, 1: 0.18, 2: 0.0, 3: -0.18}[phase]
    arms = [(70, 20), (40, 70), (20, 80), (70, 40)][phase]
    out = big(MID + {0: 0, 1: 30, 2: 0, 3: -30}[phase], k=1.1, lift=90 if phase in (0, 2) and t % 8 < 4 else 0,
              rot=rot, eyes="happy", mouth="big", arms=arms, step=1 if phase % 2 else -1)
    side = -1 if t % 2 else 1
    out += note(MID + side * 420 - 50, 560 + (t % 3) * 70, 1.25)
    for i, (sx_, sy_) in enumerate([(110, 900), (990, 920), (MID, 960)]):
        if (t + i) % 3 != 0:
            out += star(sx_, sy_, 64 if (t + i) % 3 == 1 else 42)
    return out


def mini_traurig(t):
    x = MID - 40 + math.sin(2 * math.pi * t / 20) * 25
    tear = (t % 6) / 5
    out = big(x, k=1.15, sx=1.04, sy=0.92, eyes="sad", mouth="frown", tear=tear if t % 6 != 5 else None)
    cxl, cyl = MID + 20, 880
    out += [[(cxl + px, cyl + py) for px, py in c] for c in scaled(cloud(0, 0), 0, 0.75, 0)]
    for k in range(3):
        fall = ((t * 2 + k * 2) % 4) / 4
        out.append(ccw(drop(cxl - 110 + k * 110, cyl - 110 - fall * 60, 22)))
    return out


def mini_schlaf(t):
    x = MID - 80
    breath = 1.0 if t % 4 < 2 else 1.07
    out = big(x, k=1.3, sx=1.15, sy=0.72 * breath, eyes="closed", mouth="snore" if t % 4 < 2 else "o", feet="lie")
    for k in range(2):
        p = ((t + k * 3) % 6) / 6
        out += zed(x + 330 + p * 160, 560 + p * 300, 0.9 + p * 0.7)
    out += moon(150, 860, 110)
    return out


def mini_essen(t):
    x = MID - 120
    chew = t % 2 == 0
    out = big(x, k=1.2, sx=1.04 if chew else 1.0, sy=0.96 if chew else 1.0, look=1,
              eyes="happy" if t % 4 < 2 else "open", mouth="big" if chew else "smile", step=0)
    r = 130 * (1 - (t % 30) / 36)
    out += apple(x + RX * 1.2 + 140, GROUND + r + 10, r)
    p = (t % 4) / 4
    out += heart(x - 60 + p * 80, 820 + p * 90, 60 + 20 * p)
    return out


def mini_hunger(t):
    x = MID - 130
    out = big(x, k=1.15, sx=1.02, sy=0.94, look=1, eyes="sad" if t % 8 < 5 else "open",
              mouth="o" if t % 3 else "frown")
    bx, by = 860, 800
    br = 175 if t % 2 else 160
    out.append(ccw(ellipse(bx, by, br * 1.15, br, 28)))
    out += apple(bx, by - 40, 82 if t % 2 else 72, hole=True)
    out.append(ccw(circle(700, 560, 40, 14)))
    return out


def mini_krank(t):
    shiver = 16 if t % 2 else -16
    x = MID - 70 + shiver
    k = 1.3
    out = big(x, k=k, sx=1.12, sy=0.8, eyes="sad", mouth="o", feet="lie")
    cy = GROUND + (FOOT * 0.6 + RY * 0.8) * k
    mx, my = x, cy - RY * 0.8 * 0.22 * k
    tip = (mx + 520, my + 230)
    out.append(ccw(band([(mx + 30, my + 8), tip], 40)))
    out.append(ccw(circle(tip[0] + 6, tip[1] + 4, 46, 14)))
    r = 115 if t % 2 else 90
    out.append(ccw(cross(170, 840, r, r * 0.65)))
    p = (t % 3) / 3
    out.append(ccw(drop(x + 120, cy + RY * 0.8 * k + 60 - p * 120, 28)))
    return out


def mini_tot(t):
    gx = 330
    stone = [(gx - 200, 0), (gx + 200, 0)] + arc(gx, 400, 200, 200, 0, 180, 16)
    out = [ccw(stone), cw(cross(gx, 360, 130, 56))]
    phase = math.sin(2 * math.pi * t / 8)
    hx, hy = 800, 520 + phase * 60
    top = arc(hx, hy, 200, 220, 0, 180, 16)
    hem = [(hx - 200 + 400 * i / 10, hy - 230 + (55 if (i + t) % 2 else 0)) for i in range(11)]
    out.append(ccw(top + [(hx - 200, hy - 190)] + hem + [(hx + 200, hy - 190)]))
    for side in (-1, 1):
        out.append(cw(ellipse(hx + side * 72, hy + 60, 36, 50, 14)))
    out.append(cw(ellipse(hx, hy - 70, 38, 44, 12)))
    out.append(ccw(ellipse(hx, hy + 300, 150, 44, 24)))
    out.append(cw(ellipse(hx, hy + 300, 108, 20, 24)))
    return out


MINI = {"AntonTierSperrNormal": mini_normal, "AntonTierSperrFroh": mini_froh, "AntonTierSperrParty": mini_party,
        "AntonTierSperrTraurig": mini_traurig, "AntonTierSperrSchlaf": mini_schlaf,
        "AntonTierSperrEssen": mini_essen, "AntonTierSperrHunger": mini_hunger,
        "AntonTierSperrKrank": mini_krank, "AntonTierSperrTot": mini_tot}

MOODS = {"AntonTierNormal": normal, "AntonTierFroh": froh, "AntonTierParty": party,
         "AntonTierTraurig": traurig, "AntonTierSchlaf": schlaf,
         "AntonTierEssen": essen, "AntonTierHunger": hunger,
         "AntonTierKrank": krank, "AntonTierTot": tot}

if __name__ == "__main__":
    for family, fn in MOODS.items():
        build_font(family, fn, os.path.join(OUT_DIR, f"{family}.otf"), WIDTH)
    for family, fn in MINI.items():
        build_font(family, fn, os.path.join(OUT_DIR, f"{family}.otf"), MINI_WIDTH)
