"""Builds the app icons from one design: a pit board showing P1.

Writes res/icon-src/icon.svg (full square, for iOS and stores) and
res/icon-src/foreground.svg (transparent, inside the Android adaptive icon
safe zone), renders them with headless Chrome and scales them to every size
config.xml lists, plus the web app icons in src/assets/icons.

Usage: python res/icon-src/make-icons.py [path-to-chrome]
"""
import base64
import os
import subprocess
import sys
import tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.dirname(HERE)
ROOT = os.path.dirname(RES)

FONT = os.path.join(ROOT, 'node_modules', '@fontsource', 'saira-condensed', 'files',
                    'saira-condensed-latin-800-normal.woff2')

BG = '#0b0d12'
BG_HI = '#1a2030'
RED = '#e8202a'
RED_DARK = '#b3141c'
WHITE = '#f2f4f8'
POLE = '#3a4253'


def board():
    """The pit board on its pole, centred on (0, 0) in a 1024 unit design."""
    w, h, r = 580, 450, 40
    x, y = -w / 2, -h / 2 - 70
    sq = 41.43  # 14 chequer squares across
    rows = []
    for row in range(2):
        for col in range(14):
            if (row + col) % 2 == 0:
                rows.append(f'<rect x="{x + col * sq:.2f}" y="{y + row * sq:.2f}" width="{sq + 0.5:.2f}" height="{sq + 0.5:.2f}" fill="{BG}"/>')
    chequer = '\n    '.join(rows)
    return f'''
  <clipPath id="board"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/></clipPath>
  <rect x="-30" y="{y + h - 10}" width="60" height="210" rx="10" fill="{POLE}"/>
  <g clip-path="url(#board)">
    <rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{RED}"/>
    <rect x="{x}" y="{y + h - 26}" width="{w}" height="26" fill="{RED_DARK}"/>
    <rect x="{x}" y="{y}" width="{w}" height="{2 * sq:.2f}" fill="{WHITE}"/>
    {chequer}
  </g>
  <text x="0" y="{y + h - 62}" text-anchor="middle" font-family="Saira Condensed" font-weight="800"
        font-size="330" letter-spacing="-6" fill="{WHITE}">P1</text>'''


def svg(full: bool):
    font = base64.b64encode(open(FONT, 'rb').read()).decode('ascii')
    style = f'''<style>@font-face {{ font-family: "Saira Condensed"; font-weight: 800;
      src: url(data:font/woff2;base64,{font}) format("woff2"); }}</style>'''
    if full:
        background = f'''<radialGradient id="bg" cx="50%" cy="30%" r="75%">
      <stop offset="0" stop-color="{BG_HI}"/><stop offset="1" stop-color="{BG}"/></radialGradient>
  <rect width="1024" height="1024" fill="url(#bg)"/>'''
        transform = 'translate(512 482) scale(1.0)'  # board and pole span y -295..355
    else:
        # Android masks the foreground to a circle 66/108 of the canvas wide
        background = ''
        transform = 'translate(512 493) scale(0.64)'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  {style}
  {background}
  <g transform="{transform}">{board()}
  </g>
</svg>
'''


def render(chrome, svg_path, png_path):
    html = os.path.join(tempfile.gettempdir(), 'icon-render.html')
    with open(html, 'w', encoding='utf-8') as f:
        f.write('<!doctype html><html><body style="margin:0;background:transparent">'
                + open(svg_path, encoding='utf-8').read() + '</body></html>')
    subprocess.run([chrome, '--headless=new', '--disable-gpu', '--hide-scrollbars',
                    '--default-background-color=00000000', '--window-size=1024,1024',
                    '--virtual-time-budget=2000', '--screenshot=' + png_path,
                    'file:///' + html.replace('\\', '/')], check=True, capture_output=True)


def main():
    chrome = sys.argv[1] if len(sys.argv) > 1 else r'C:\Program Files\Google\Chrome\Application\chrome.exe'
    sources = {}
    for name, full in (('icon', True), ('foreground', False)):
        path = os.path.join(HERE, name + '.svg')
        with open(path, 'w', encoding='utf-8') as f:
            f.write(svg(full))
        png = os.path.join(tempfile.gettempdir(), name + '-1024.png')
        render(chrome, path, png)
        sources[name] = Image.open(png).convert('RGBA')

    full = sources['icon']
    fg = sources['foreground']

    def save(image, size, path, opaque=False):
        out = image.resize((size, size), Image.LANCZOS)
        if opaque:
            out = out.convert('RGB')  # App Store icons must have no alpha
        out.save(os.path.join(RES, path))

    save(full, 1024, 'icon.png', opaque=True)
    save(full, 512, os.path.join('android', 'icon.png'))  # Play Store listing
    for density, size in (('mdpi', 108), ('hdpi', 162), ('xhdpi', 216), ('xxhdpi', 324), ('xxxhdpi', 432)):
        save(fg, size, os.path.join('android', 'icon', f'mipmap-{density}-icon.png'))
    ios = os.path.join(RES, 'ios', 'icon')
    for file in os.listdir(ios):
        if file.endswith('.png'):
            size = Image.open(os.path.join(ios, file)).size[0]
            save(full, size, os.path.join('ios', 'icon', file), opaque=True)
    web = os.path.join(ROOT, 'src', 'assets', 'icons')  # browser app, About page
    for file in os.listdir(web):
        if file.endswith('.png'):
            size = Image.open(os.path.join(web, file)).size[0]
            full.resize((size, size), Image.LANCZOS).save(os.path.join(web, file))
    full.convert('RGB').save(os.path.join(HERE, 'preview.png'))
    print('icons written')


if __name__ == '__main__':
    main()
