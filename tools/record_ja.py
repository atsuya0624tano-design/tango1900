# 例文の和訳の録音を作る（VOICEVOX:冥鳴ひまり）。GitHub Actions（.github/workflows/record.yml）から動かす。
#   python tools/record_ja.py <何台目> <全部で何台> <出す場所>
#   xj：notes.js の例文、ej：examples.js の例文、tj：sents.txt の例文。もう録音がある物は作らない
import json, os, re, sys
from multiprocessing import Pool
import vv
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
def jobs():
    out = []
    for l in open(f'{ROOT}/notes.js', encoding='utf8'):
        p = l.rstrip('\n').split('|')
        if len(p) == 5 and re.fullmatch(r"[a-z][a-z'-]*", p[0]) and p[4]: out.append((p[4], f'xj/{p[0]}.mp3'))
    s = open(f'{ROOT}/examples.js', encoding='utf8').read(); s = s[s.index('{', s.index('window.EXAMPLES')):]
    for k, v in json.JSONDecoder().raw_decode(re.sub(r',(\s*[}\]])', r'\1', s))[0].items():
        for i, x in enumerate(v.get('ex') or []): out.append((x['ja'], f'ej/{k}-{i + 1}.mp3'))
    if os.path.exists(f'{ROOT}/sents.txt'):
        for l in open(f'{ROOT}/sents.txt', encoding='utf8'):
            p = l.rstrip('\n').split('|')
            if len(p) == 3: out.append((p[2], f'tj/{p[0]}.mp3'))
    return [j for j in out if not os.path.exists(f'{ROOT}/audio/{j[1]}')]
def make(j):
    text, path, dst = j
    try: d, sec, g = vv.mp3(vv.fix(text))
    except Exception as e: return f'x {path} {e!r}'
    if not 0.5 < sec < 14: return f'x {path} {sec}'
    f = os.path.join(dst, path); os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'wb').write(d); return ''
if __name__ == '__main__':
    i, n, dst = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]; todo = jobs()[i::n]; print('作る数', len(todo), flush=True)
    with Pool(os.cpu_count(), vv.init) as p: bad = [r for r in p.imap_unordered(make, [(*j, dst) for j in todo], chunksize=2) if r]
    print('できた数', len(todo) - len(bad)); print('\n'.join(bad))
