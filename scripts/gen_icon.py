# -*- coding: utf-8 -*-
"""零依赖生成应用图标（256x256 RGBA PNG），无需 Pillow / 任何第三方库。

用法: python scripts/gen_icon.py
输出: assets/icon.png  —— 同时用作 exe 图标与系统托盘图标
"""
import math
import os
import struct
import zlib

W = H = 256
SS = 2  # 每轴超采样倍数，用于抗锯齿


def rounded_box(x, y):
    """圆角矩形 SDF：外框 40..216，圆角半径 26。<=0 表示在内部。"""
    qx = abs(x - 128.0) - (88.0 - 26.0)
    qy = abs(y - 128.0) - (88.0 - 26.0)
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - 26.0


def background(x, y):
    t = max(0.0, min(1.0, (y - 40.0) / 176.0))
    return (int(49 - 22 * t), int(54 - 24 * t), int(91 - 40 * t))


def book_color(x, y):
    # 左页（左上角略高，右下角略低的梯形）
    if 44.0 <= x <= 124.0:
        k = (x - 44.0) / 80.0
        top, bot = 92.0 - 8.0 * k, 180.0 - 8.0 * k
        if top <= y <= bot:
            if bot - y < 2.5:
                return (203, 193, 170)
            for dy in (22.0, 40.0, 58.0):
                if abs(y - (top + dy)) < 1.4 and 56.0 <= x <= 112.0:
                    return (198, 190, 168)
            return (245, 240, 228)
    # 右页（镜像）
    if 132.0 <= x <= 212.0:
        k = (x - 132.0) / 80.0
        top, bot = 84.0 + 8.0 * k, 172.0 + 8.0 * k
        if top <= y <= bot:
            if bot - y < 2.5:
                return (203, 193, 170)
            for dy in (22.0, 40.0, 58.0):
                if abs(y - (top + dy)) < 1.4 and 144.0 <= x <= 200.0:
                    return (198, 190, 168)
            return (245, 240, 228)
    # 书脊
    if 124.0 < x < 132.0 and 86.0 <= y <= 178.0:
        return (201, 185, 143)
    return None


def is_moon(x, y):
    d1 = math.hypot(x - 196.0, y - 66.0)
    d2 = math.hypot(x - 203.0, y - 60.0)
    return d1 < 15.0 and d2 > 13.0


def sample(x, y):
    d = rounded_box(x, y)
    if d > 0.0:
        return (0, 0, 0, 0)
    a = 255 if d < -1.0 else max(0, min(255, int(255 * (0.5 - d))))
    r, g, b = background(x, y)
    # 书本下方的柔和投影
    if 44.0 <= x <= 212.0 and 178.0 <= y <= 186.0:
        shade = (x - 128.0) / 84.0
        r, g, b = (int(r * 0.72 + 8 * (1 - abs(shade))),
                   int(g * 0.72 + 8 * (1 - abs(shade))),
                   int(b * 0.72 + 8 * (1 - abs(shade))))
    c = book_color(x, y)
    if c is not None:
        r, g, b = c
    if is_moon(x, y):
        r, g, b = (242, 212, 139)
    return (r, g, b, a)


def build_png():
    raw = bytearray()
    for y in range(H):
        raw.append(0)  # filter type: None
        for x in range(W):
            sr = sg = sb = sa = 0
            for sy in range(SS):
                for sx in range(SS):
                    r, g, b, a = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)
                    sr += r * a
                    sg += g * a
                    sb += b * a
                    sa += a
            if sa:
                raw += bytes((sr // sa, sg // sa, sb // sa, sa // (SS * SS)))
            else:
                raw += bytes((0, 0, 0, 0))

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data +
                struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff))

    ihdr = struct.pack('>IIBBBBB', W, H, 8, 6, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) +
            chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b''))


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'assets')
    os.makedirs(out, exist_ok=True)
    target = os.path.join(out, 'icon.png')
    with open(target, 'wb') as f:
        f.write(build_png())
    print('generated', target, os.path.getsize(target), 'bytes')
