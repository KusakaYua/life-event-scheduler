"""アイコンの書き出し。元絵 tools/icon-source.webp（薄い黄色の丸＋ベスト＋蝶ネクタイ＋濃い緑の輪）は手を加えず、
丸の外を透明に切り抜いてサイズ展開だけする。元絵を差し替えたら実行して、書き出した PNG/ICO もコミットする。
必要なもの：Python と Pillow（開発時だけ。アプリ本体は依存パッケージなし）。  実行： python tools/make-icons.py
"""
from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / 'app' / 'icons'

src = Image.open(ROOT / 'tools' / 'icon-source.webp').convert('RGB')
dark = np.asarray(src).astype(int).sum(axis=2) < 200  # 濃い緑の輪を探して丸の範囲を決める
ys, xs = np.nonzero(dark)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
side = max(x1 - x0, y1 - y0) + 4
cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
box = (int(cx - side / 2), int(cy - side / 2), int(cx - side / 2) + side, int(cy - side / 2) + side)
sq = src.crop(box).convert('RGBA')

# 輪の外側ぴったりで切り抜く（4倍で描いて縮め、縁をなめらかに）
S = 4
mask = Image.new('L', (side * S, side * S), 0)
ImageDraw.Draw(mask).ellipse(((x0 - box[0] + 1.5) * S, (y0 - box[1] + 1.5) * S,
                              (x1 - box[0] - 0.5) * S, (y1 - box[1] - 0.5) * S), fill=255)
sq.putalpha(mask.resize((side, side), Image.LANCZOS))

def out(path, n):
    sq.resize((n, n), Image.LANCZOS).save(path, optimize=True)
    print(path.relative_to(ROOT).as_posix())

for n in (16, 32, 48):
    out(ICONS / f'favicon-{n}.png', n)
out(ICONS / 'icon-192.png', 192)   # ホーム画面（Android・PWA）
out(ICONS / 'icon-512.png', 512)
# apple-touch-icon は透明部分を黒く塗られるので白地に置く
bg = Image.new('RGBA', (180, 180), (255, 255, 255, 255))
bg.alpha_composite(sq.resize((172, 172), Image.LANCZOS), (4, 4))
bg.convert('RGB').save(ICONS / 'apple-touch-icon.png', optimize=True)
print('app/icons/apple-touch-icon.png')
sq.resize((48, 48), Image.LANCZOS).save(ROOT / 'app' / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
print('app/favicon.ico')
