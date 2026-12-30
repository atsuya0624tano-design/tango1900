# 例文を選ぶ：Tatoeba（https://tatoeba.org・CC BY 2.0 FR）の英文と日本語訳から、tools/words.txt の単語ごとに1つ選んで sents.txt に書く
#   形：単語|英文|和訳。もう例文がある単語（notes.js・examples.js）は選ばない。sents.txt にある単語はそのまま残す
import bz2, collections, csv, io, os, re, sys, urllib.request
import yomi
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
B = 'https://downloads.tatoeba.org/exports/per_language/'
def get(p):
    r = urllib.request.Request(B + p, headers={'User-Agent': 'tango1900-example-picker'})
    return [l.split('\t') for l in bz2.decompress(urllib.request.urlopen(r, timeout=300).read()).decode('utf8').splitlines()]
NG = set('''sex sexy sexual sexually rape raped rapist naked nude porn breast breasts penis vagina fuck fucking shit bitch whore slut bastard damn ass asshole nazi nazis hitler kill killed kills killing killer
 murder murdered suicide hang hanged stab stabbed shoot shot corpse drunk gay lesbian virgin condom prostitute drug drugs cocaine heroin marijuana gun guns bomb die died dies death dead hell stupid idiot fat ugly hate hates hated allah jesus god muslim muslims jews jew'''.split())
NGJ = re.compile('殺|死|自殺|強姦|裸|性交|セックス|売春|麻薬|処女|おっぱい|ちくしょう|くそ|馬鹿|バカ|銃|爆弾|酔っ|太っ|神様|神は')
GOOD, GOODJ = {'CK'}, {'bunbuku', 'tommy_san', 'small_snow', 'mookeee', 'Ninja', 'thyc244', 'wat', 'arnxy20', 'OrangeTart', 'qahwa'}
def forms(w):
    f = [w + 's', w + 'es', w + 'ed', w + 'ing', w + 'd', w + w[-1] + 'ed', w + w[-1] + 'ing', w + "'s"]
    if w.endswith('e'): f.append(w[:-1] + 'ing')
    if w.endswith('y'): f += [w[:-1] + 'ies', w[:-1] + 'ied']
    return f
def main():
    have = set(); out = {}
    for l in open(f'{ROOT}/notes.js', encoding='utf8'):
        p = l.rstrip('\n').split('|')
        if len(p) == 5 and p[3]: have.add(p[0])
    have |= set(re.findall(r'^"([a-z][a-z \'-]*)": \{', open(f'{ROOT}/examples.js', encoding='utf8').read(), re.M))
    if os.path.exists(f'{ROOT}/sents.txt'):
        for l in open(f'{ROOT}/sents.txt', encoding='utf8'):
            if l.count('|') == 2: out[l.split('|')[0]] = l.rstrip('\n')
    en = {r[0]: (r[2], r[3]) for r in get('eng/eng_sentences_detailed.tsv.bz2') if len(r) > 3}; ja = {r[0]: (r[2], r[3]) for r in get('jpn/jpn_sentences_detailed.tsv.bz2') if len(r) > 3}
    print('英文', len(en), '和文', len(ja)); idx = collections.defaultdict(list); seen = set()
    for a, b in ((r[0], r[1]) for r in get('eng/eng-jpn_links.tsv.bz2')):
        if a not in en or b not in ja: continue
        (e, eu), (j, ju) = en[a], ja[b]; e = e.strip().replace('’', "'"); j = j.strip()
        if (e, j) in seen or '|' in e + j or not re.fullmatch(r"[A-Z][A-Za-z0-9 ,'-]*[.?!]", e) or not re.fullmatch(r'[\u3040-\u30ff\u4e00-\u9fff々ー0-9０-９、「」・]+[。？！]', j): continue
        t = [x.strip("'") for x in re.findall(r"[a-z'-]+", e.lower())]
        if not 4 <= len(t) <= 14 or not 6 <= len(j) <= 42 or NGJ.search(j): continue
        seen.add((e, j)); s = abs(len(t) - 8) + (0 if eu in GOOD else 1.5) + (0 if ju in GOODJ else 1) + (1.5 if re.search(r'\b(Tom|Mary|John)\b', e) else 0) + (1 if re.search(r'\d', e) else 0) + (1 if '「' in j else 0) + max(0, len(j) - 28) * .15
        ng = sum(x in NG for x in t)
        for x in set(t): idx[x].append((s, e, j, ng))
    used, ok = collections.Counter(), {}
    for w in open(f'{ROOT}/tools/words.txt', encoding='utf8').read().split():
        if w in have or w in out or len(w) < 2: continue
        c = [(s, e, j) for s, e, j, ng in idx.get(w, []) if ng <= (w in NG)] + [(s + 3, e, j) for f in forms(w) for s, e, j, ng in idx.get(f, []) if ng <= (w in NG)]
        c = [x for x in c if not re.search(r'(?<!^)\b' + re.escape(w.capitalize()), x[1])]      # 人や場所の名前として使われている文は選ばない
        for s, e, j in sorted(c, key=lambda x: (x[0] + used[x[1]] * 3, x[1]))[:12]:
            if used[e] >= 3: continue
            if j not in ok:
                try: ok[j] = yomi.same(j)
                except Exception: ok[j] = False
            if ok[j]: out[w] = f'{w}|{e}|{j}'; used[e] += 1; break
    open(f'{ROOT}/sents.txt', 'w', encoding='utf8').write('\n'.join(out[k] for k in sorted(out)) + '\n'); print('例文が決まった単語', len(out))
main()
