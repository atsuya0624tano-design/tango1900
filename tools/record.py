# 発音の録音を作る（Kokoro・男性の声 am_michael）。GitHub Actions（.github/workflows/record.yml）から動かす。
#   python tools/record.py <何台目> <全部で何台> <出す場所>
#   もう録音がある物は作らない。単語は tools/words.txt、例文は notes.js と sents.txt から読む。日本語は record_ja.py。
import os, re, sys
from multiprocessing import Pool

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
MODEL, VOICES = os.environ.get('KOKORO_MODEL', 'kokoro.onnx'), os.environ.get('KOKORO_VOICES', 'voices.bin')

def jobs():
    out = []
    for w in open(f'{ROOT}/tools/words.txt', encoding='utf8').read().split():
        out.append((w, f'w/{w}.mp3'))
    for l in open(f'{ROOT}/notes.js', encoding='utf8'):
        p = l.rstrip('\n').split('|')
        if len(p) == 5 and re.fullmatch(r"[a-z][a-z'-]*", p[0]) and p[3]:
            out.append((p[3], f'x/{p[0]}.mp3'))
    if os.path.exists(f'{ROOT}/sents.txt'):      # Tatoeba から選んだ例文（tools/sents.py）
        for l in open(f'{ROOT}/sents.txt', encoding='utf8'):
            p = l.rstrip('\n').split('|')
            if len(p) == 3: out.append((p[1], f't/{p[0]}.mp3'))
    return [j for j in out if not os.path.exists(f'{ROOT}/audio/{j[1]}')]

K = None
def init():
    global K
    import onnxruntime as ort
    from kokoro_onnx import Kokoro
    o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.inter_op_num_threads = 1
    K = Kokoro.from_session(ort.InferenceSession(MODEL, o, providers=['CPUExecutionProvider']), VOICES)

def make(job):
    import lameenc, numpy as np
    text, path, dst = job
    lo, hi = (0.25, 2.6) if path.startswith('w/') else (0.6, 14)
    for i, t in enumerate([text, text + '.' if text[-1].isalpha() else text, text]):
        s, sr = K.create(t, voice='am_michael', speed=(0.9, 0.9, 0.85)[i], lang='en-us')
        s = np.asarray(s, dtype=np.float32).reshape(-1)
        on = np.flatnonzero(np.abs(s) > 0.01)
        if len(on) and lo < (on[-1] - on[0]) / sr < hi and np.abs(s).max() > 0.08: break
    else:
        return 'x ' + path      # 長さや大きさがおかしい物は出さない
    s = s[max(0, on[0] - int(sr * 0.05)):on[-1] + int(sr * 0.15)]     # 前後の無音を切って、すぐ鳴るように
    s = s / np.abs(s).max() * 0.89
    e = lameenc.Encoder(); e.set_bit_rate(40); e.set_in_sample_rate(sr); e.set_out_sample_rate(24000); e.set_channels(1); e.set_quality(2); e.silence()
    d = e.encode((s * 32767).astype(np.int16).tobytes()) + e.flush()
    f = os.path.join(dst, path); os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'wb').write(d)
    return ''

if __name__ == '__main__':
    i, n, dst = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
    todo = jobs()[i::n]; limit = int(os.environ.get('LIMIT', 0)); todo = todo[:limit] if limit else todo
    os.makedirs(dst, exist_ok=True); print('作る数', len(todo), flush=True)
    with Pool(os.cpu_count(), init) as p:
        bad = [r for r in p.imap_unordered(make, [(*j, dst) for j in todo], chunksize=4) if r]
    print('できた数', len(todo) - len(bad)); print('\n'.join(bad))
