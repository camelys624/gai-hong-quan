# -*- coding: utf-8 -*-
"""把 Noto Sans SC 可变字体实例化为 700 字重并子集化为小站包内 TTF。
源字体：默认取 Windows 自带的 C:/Windows/Fonts/NotoSansSC-VF.ttf，
也可用环境变量 NOTO_SANS_SC_VF 指定其他路径（SIL OFL 1.1，见 xiaozhan/fonts/OFL.txt）。
依赖：pip install fonttools。输出：xiaozhan/fonts/NotoSansSC-Subset.ttf。"""
import os
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.join(os.path.dirname(ROOT), 'xiaozhan')
SRC = os.environ.get('NOTO_SANS_SC_VF', r'C:\Windows\Fonts\NotoSansSC-VF.ttf')
TMP = os.path.join(ROOT, 'NotoSansSC-w700.ttf')
OUT = os.path.join(PROJ, 'fonts', 'NotoSansSC-Subset.ttf')

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset


def collect_chars():
    chars = set(chr(c) for c in range(0x20, 0x7F))
    extra = '，。！？：；、·—–…（）「」《》‘’“”％＋－×'
    chars.update(extra)
    files = ['index.html', 'main.js', 'gai-core.js', 'gai-audio.js', 'cloud-progress.js', 'layer-cache.js', 'pointer-coordinates.js', 'safe-layout.js', 'scenes/feed.js', 'scenes/detail.js']
    for rel in files:
        p = os.path.join(PROJ, rel)
        with open(p, 'r', encoding='utf-8') as f:
            chars.update(f.read())
    # 即使以后文案微调也保持齐全的常用汉字兜底
    chars.update('零一二三四五六七八九十百千万亿个次再来一局盖住红圈啦没用人可以全成就条件游戏继续挑战解锁完整模')
    return ''.join(sorted(ch for ch in chars if ch >= ' '))


def rename(font):
    name = font['name']
    for rec in list(name.names):
        if rec.nameID in (1, 16):
            name.setName('GameFont', rec.nameID, rec.platformID, rec.platEncID, rec.langID)
        elif rec.nameID in (2, 17):
            name.setName('Regular', rec.nameID, rec.platformID, rec.platEncID, rec.langID)
        elif rec.nameID == 4:
            name.setName('GameFont', rec.nameID, rec.platformID, rec.platEncID, rec.langID)
        elif rec.nameID == 6:
            name.setName('GameFont-Regular', rec.nameID, rec.platformID, rec.platEncID, rec.langID)
        elif rec.nameID == 3:
            name.setName('GameFont-Regular;1.0', rec.nameID, rec.platformID, rec.platEncID, rec.langID)
    font['OS/2'].usWeightClass = 400
    font['OS/2'].fsSelection = (font['OS/2'].fsSelection & ~0x21) | 0x40
    font['head'].macStyle = 0


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    chars = collect_chars()
    print('chars:', len(chars))
    font = TTFont(SRC)
    font = instantiateVariableFont(font, {'wght': 700})
    font.save(TMP)
    print('instanced size:', os.path.getsize(TMP))

    opts = subset.Options()
    opts.name_IDs = ['*']
    opts.name_legacy = True
    opts.name_languages = ['*']
    opts.layout_features = ['*']
    opts.hinting = True
    opts.notdef_outline = True
    opts.recommended_glyphs = True
    opts.symbol_cmap = True
    opts.legacy_cmap = True
    opts.glyph_names = True
    opts.drop_tables += ['DSIG']

    font = subset.load_font(TMP, opts)
    sub = subset.Subsetter(options=opts)
    sub.populate(text=chars)
    sub.subset(font)
    rename(font)
    font.save(OUT)
    try:
        os.remove(TMP)
    except OSError:
        pass
    print('subset size:', os.path.getsize(OUT))
    chk = TTFont(OUT)
    print('tables:', sorted(t for t in chk.keys() if t in ('glyf', 'cmap', 'name', 'OS/2', 'post')))
    print('glyphs:', chk['maxp'].numGlyphs, 'weight:', chk['OS/2'].usWeightClass)
    for rec in chk['name'].names:
        if rec.nameID in (1, 2, 4, 6) and rec.platformID == 3 and rec.langID == 0x409:
            print(rec.nameID, rec.toUnicode())


if __name__ == '__main__':
    main()
