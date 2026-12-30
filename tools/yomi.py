# 日本語の読みを3つのプログラムで調べて、そろっているかを見る（読みまちがいのある文を選ばないため）
import os, re
from voicevox_core.blocking import OpenJtalk
import sudachipy, fugashi, unidic_lite
OJ = OpenJtalk(os.environ['VV_DIC']); SU = sudachipy.Dictionary(dict='core').create(); TG = fugashi.Tagger(f'-d {unidic_lite.DICDIR}')
ROW = {'ア': 'アカサタナハマヤラワガザダバパァャヮ', 'イ': 'イキシチニヒミリギジビピィ', 'ウ': 'ウクスツヌフムユルグズブプゥュヴ', 'エ': 'エケセテネヘメレゲゼデベペェ', 'オ': 'オコソトノホモヨロヲゴゾドボポォョ'}
vow = lambda c: next((v for v, r in ROW.items() if c in r), '')
def norm(k):
    k = re.sub(r'[^ァ-ヺー]', '', ''.join(chr(ord(c) + 0x60) if 'ぁ' <= c <= 'ゖ' else c for c in k)).replace('ヅ', 'ズ').replace('ヂ', 'ジ').replace('ヲ', 'オ').replace('ワタクシ', 'ワタシ')
    o, last = '', ''
    for c in k:
        p = last if o.endswith('ー') else vow(o[-1]) if o else ''
        if c == 'ー' or (p and (c == p or (p == 'オ' and c == 'ウ') or (p == 'エ' and c == 'イ'))):
            if not o.endswith('ー'): last = p; o += 'ー'
            continue
        o += c
    return o
def oj(t): return ''.join(m.text for p in OJ.analyze(t) for m in p.moras)
def su(t): return ''.join('ワ' if m.surface() == 'は' and m.part_of_speech()[0] == '助詞' else 'エ' if m.surface() == 'へ' and m.part_of_speech()[0] == '助詞' else m.reading_form() for m in SU.tokenize(t))
def un(t): return ''.join((w.feature.pron or w.surface) for w in TG(t))
def same(t): a = norm(oj(t)); return bool(a) and (a == norm(su(t)) or a == norm(un(t)))
