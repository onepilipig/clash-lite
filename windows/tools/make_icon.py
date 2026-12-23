"""生成应用图标 assets/app.ico（渐变圆角方块 + 白色闪电），托盘与 exe 共用。"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent.parent / 'assets' / 'app.ico'
SS = 4  # 超采样倍数


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def make(size):
    s = size * SS
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    # 垂直渐变
    top = (91, 108, 240)     # #5b6cf0
    bot = (138, 99, 244)     # #8a63f4
    grad = Image.new('RGBA', (s, s))
    gd = ImageDraw.Draw(grad)
    for y in range(s):
        gd.line([(0, y), (s, y)], fill=lerp(top, bot, y / max(1, s - 1)) + (255,))
    # 圆角蒙版
    mask = Image.new('L', (s, s), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.24), fill=255)
    img.paste(grad, (0, 0), mask)
    # 闪电（viewBox 24 坐标系）
    bolt = [(13, 2.5), (4.5, 13.5), (10.5, 13.5), (9, 21.5), (19.5, 10.5), (13.5, 10.5)]
    pts = [(x / 24 * s, y / 24 * s) for x, y in bolt]
    d = ImageDraw.Draw(img)
    d.polygon(pts, fill=(255, 255, 255, 255))
    return img.resize((size, size), Image.LANCZOS)


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
    frames = [make(n) for n in sizes]
    frames[-1].save(OUT, format='ICO', sizes=[(n, n) for n in sizes], append_images=frames[:-1])
    print('written', OUT, OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
