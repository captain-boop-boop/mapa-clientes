"""Monta el vídeo de la demostración a partir de los fotogramas y el guion.

    python3 tests/demo_compose.py movil salida.mp4 [--fotos t1,t2,...]

Con --fotos solo saca esas imágenes (para revisarlas antes de montar todo).
"""
import json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FPS = 30
BG = (11, 20, 28)
INK = (238, 243, 247)
MUTED = (163, 180, 195)
PEACH = (248, 177, 149)
F800 = '/tmp/figtree-800.ttf'
F600 = '/tmp/figtree-600.ttf'
LOGO = '/home/claude/mapa-clientes/img/papa.webp'

LAYOUTS = {
    # lienzo, tamaño del móvil en el vídeo, posición, zona del rótulo
    'movil': {'W': 1080, 'H': 1920, 'src': (824, 1760), 'phone_h': 1500, 'phone_y': 360, 'cap_box': (70, 70, 1010, 320), 'cap_size': 54, 'dpr': 2, 'radius': 48, 'cap_top': True},
    'pc': {'W': 1920, 'H': 1080, 'src': (1912, 1148), 'phone_h': 930, 'phone_y': 26, 'cap_box': (80, 972, 1840, 1068), 'cap_size': 44, 'dpr': 1.4, 'radius': 18, 'cap_top': False},
}


def wrap(draw, text, font, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=font) <= width:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def rounded(im, r):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.size[0] - 1, im.size[1] - 1), r, fill=255)
    out = Image.new('RGBA', im.size)
    out.paste(im, (0, 0), mask)
    return out


def main():
    name, out = sys.argv[1], sys.argv[2]
    stills = None
    if '--fotos' in sys.argv:
        stills = [float(x) for x in sys.argv[sys.argv.index('--fotos') + 1].split(',')]
    L = LAYOUTS[name]
    W, H = L['W'], L['H']
    d = os.path.join('/home/claude/demo-video', name)
    g = json.load(open(os.path.join(d, 'guion.json')))
    frames = g['frames']
    caps = g['captions']
    taps = g['taps']
    end = g['end']
    sw, sh = L['src']
    ph = L['phone_h']
    scale = ph / sh
    pw = round(sw * scale)
    px = (W - pw) // 2
    py = L['phone_y']
    radius = L['radius']
    f_cap = ImageFont.truetype(F800, L['cap_size'])

    # Fondo con el marco del móvil y su sombra (fijo)
    base = Image.new('RGB', (W, H), BG)
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((px - 14, py - 4, px + pw + 14, py + ph + 30), radius + 14, fill=(0, 0, 0, 150))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    base.paste(shadow, (0, 0), shadow)
    ImageDraw.Draw(base).rounded_rectangle((px - 11, py - 11, px + pw + 11, py + ph + 11), radius + 11, fill=(29, 42, 53))

    cap_cache = {}

    def caption_layer(i):
        if i in cap_cache:
            return cap_cache[i]
        layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        if i >= 0:
            dr = ImageDraw.Draw(layer)
            x0, y0, x1, y1 = L['cap_box']
            lines = wrap(dr, caps[i][1], f_cap, x1 - x0)
            lh = int(L['cap_size'] * 1.18)
            total = lh * len(lines)
            y = y0 + max(0, ((y1 - y0) - total) // 2)
            for ln in lines:
                tw = dr.textlength(ln, font=f_cap)
                dr.text(((W - tw) / 2, y), ln, font=f_cap, fill=INK)
                y += lh
        cap_cache[i] = layer
        return layer

    src_cache = {}

    def phone_img(fname):
        if fname not in src_cache:
            if len(src_cache) > 6:
                src_cache.clear()
            im = Image.open(os.path.join(d, fname)).convert('RGB').resize((pw, ph), Image.LANCZOS)
            src_cache[fname] = rounded(im, radius)
        return src_cache[fname]

    end_card_t = end + 0.3
    total = end_card_t + 3.2

    logo = Image.open(LOGO).convert('RGBA')
    lw = 300
    logo = logo.resize((lw, round(logo.height * lw / logo.width)), Image.LANCZOS)
    f_title = ImageFont.truetype(F800, 96)
    f_sub = ImageFont.truetype(F600, 46)

    def end_card(alpha):
        im = Image.new('RGB', (W, H), BG)
        cx = W // 2
        circ = Image.new('RGBA', (420, 420), (0, 0, 0, 0))
        ImageDraw.Draw(circ).ellipse((0, 0, 419, 419), fill=PEACH + (255,))
        top = (H - 820) // 2
        im.paste(circ, (cx - 210, top), circ)
        im.paste(logo, (cx - lw // 2, top + 420 - logo.height), logo)
        dr = ImageDraw.Draw(im)
        t = 'Mis Clientes'
        dr.text((cx - dr.textlength(t, font=f_title) / 2, top + 520), t, font=f_title, fill=INK)
        t2 = 'Hecha para Fernandito'
        dr.text((cx - dr.textlength(t2, font=f_sub) / 2, top + 650), t2, font=f_sub, fill=MUTED)
        if alpha < 1:
            im = Image.blend(Image.new('RGB', (W, H), BG), im, alpha)
        return im

    def frame_at(t):
        if t >= end_card_t:
            return end_card(min(1, (t - end_card_t) / 0.4))
        # fotograma del móvil
        fi = 0
        lo, hi = 0, len(frames) - 1
        while lo <= hi:
            mid = (lo + hi) // 2
            if frames[mid][0] <= t:
                fi = mid
                lo = mid + 1
            else:
                hi = mid - 1
        im = base.copy()
        ph_img = phone_img(frames[fi][1])
        im.paste(ph_img, (px, py), ph_img)
        # rótulo
        ci = -1
        for k, (ct, _) in enumerate(caps):
            if ct <= t:
                ci = k
        layer = caption_layer(ci)
        if ci >= 0 and t - caps[ci][0] < 0.25:
            a = (t - caps[ci][0]) / 0.25
            layer = Image.blend(Image.new('RGBA', layer.size, (0, 0, 0, 0)), layer, a)
        im.paste(layer, (0, 0), layer)
        # toques
        ov = None
        for tt, x, y in taps:
            dt = t - tt
            if 0 <= dt < 0.6:
                if ov is None:
                    ov = Image.new('RGBA', (W, H), (0, 0, 0, 0))
                dr = ImageDraw.Draw(ov)
                cx = px + x * L['dpr'] * scale
                cy = py + y * L['dpr'] * scale
                r = 20 + 30 * (dt / 0.6)
                a = int(200 * (1 - dt / 0.6))
                dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 255, 255, a // 3), outline=(255, 255, 255, a), width=5)
        if ov is not None:
            im.paste(ov, (0, 0), ov)
        # fundido al principio
        if t < 0.3:
            im = Image.blend(Image.new('RGB', (W, H), BG), im, t / 0.3)
        return im

    if stills is not None:
        for t in stills:
            frame_at(t).save(f'/tmp/still-{name}-{t:.1f}.jpg', quality=88)
        print('fotos listas')
        return

    tmp = out[:-4] + '.parcial.mp4'
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
           '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    n = int(total * FPS)
    for k in range(n):
        p.stdin.write(frame_at(k / FPS).tobytes())
    p.stdin.close()
    if p.wait() == 0:
        os.replace(tmp, out)
        print('vídeo listo', out, round(total, 1), 's')
    else:
        print('ffmpeg falló')


if __name__ == '__main__':
    main()
