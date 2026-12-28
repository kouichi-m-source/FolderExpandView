"""アイコン(icon.ico と assets/icon.png)を描き直すときに実行する。Pillowが必要"""
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 4  # 4倍で描いて縮小し、輪郭をなめらかにする


def folder(d, left, top, right, bottom, color, tab, r=36):
    """左上に耳のあるフォルダを1枚描く(座標は1024四方)"""
    p = lambda *v: [x * S for x in v]
    d.rounded_rectangle(p(left, top, left + tab, top + 140), r * S, fill=color)
    d.polygon(p(left + tab - r, top, left + tab + 60, top + 60, left + tab - r, top + 60), fill=color)
    d.rounded_rectangle(p(left, top + 60, right, bottom), r * S, fill=color)


def draw():
    im = Image.new("RGBA", (1024 * S, 1024 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([16 * S, 16 * S, 1008 * S, 1008 * S], 220 * S, fill="#EAF2F8")
    # 奥から順に。色は展開の囲いに合わせて、紫・緑・青
    folder(d, 262, 150, 762, 600, "#8567CB", 210)
    folder(d, 214, 270, 810, 700, "#2FA184", 240)
    folder(d, 166, 390, 858, 800, "#4380D0", 270)
    folder(d, 118, 510, 906, 880, "#F9C755", 330, r=44)
    return im


if __name__ == "__main__":
    big = draw()
    big.resize((512, 512), Image.LANCZOS).save(os.path.join(ROOT, "assets", "icon.png"))
    sizes = [(n, n) for n in (16, 24, 32, 48, 64, 128, 256)]
    big.resize((256, 256), Image.LANCZOS).save(os.path.join(ROOT, "icon.ico"), sizes=sizes)
