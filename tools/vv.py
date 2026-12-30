# 日本語の声（VOICEVOX:冥鳴ひまり）。record_ja.py と yomi.py から使う。
#   VV_ORT：声を動かす部品（voicevox_onnxruntime）、VV_VVM：声の本体、VV_DIC：読みの辞書
import os
from dataclasses import replace
STYLE=int(os.environ.get('VV_STYLE',14))
S=None
def init():
    global S
    from voicevox_core.blocking import Onnxruntime,OpenJtalk,Synthesizer,VoiceModelFile
    S=Synthesizer(Onnxruntime.load_once(filename=os.environ['VV_ORT']),OpenJtalk(os.environ['VV_DIC']),cpu_num_threads=1)
    with VoiceModelFile.open(os.environ['VV_VVM']) as m: S.load_voice_model(m)
def phrases(t):
    P=S.create_accent_phrases(t,STYLE); out=[]; i=0
    while i<len(P):   # 「を／論証する」→「を論証する」：頭の助詞を次の言葉につなげる
        p=P[i]
        if len(p.moras)==1 and p.moras[0].text in 'オニトガノ' and p.pause_mora is None and (i==0 or P[i-1].pause_mora is not None) and i+1<len(P):
            q=P[i+1]; out.append(replace(q,moras=[*p.moras,*q.moras],accent=q.accent+1)); i+=2
        else: out.append(p); i+=1
    return S.replace_mora_data(out,STYLE)
# 読みまちがえる言葉の直し
FIX=[('朝型','アサガタ'),('来させた','こさせた'),('負の遺産','フのイサン'),('ほとんど人が','ほとんどヒトが'),('30年間国を','30年間、クニを'),('その語の','その、ゴの'),('世論','ヨロン')]
def fix(t):
    for a,b in FIX: t=t.replace(a,b)
    return t
def wav(t,speed=1.0):
    import numpy as np,io,wave
    from voicevox_core import AudioQuery
    q=AudioQuery.from_accent_phrases(phrases(t)); q=replace(q,speed_scale=speed)
    w=wave.open(io.BytesIO(S.synthesis(q,STYLE))); return np.frombuffer(w.readframes(w.getnframes()),dtype=np.int16).astype('float32')/32768,w.getframerate()
def mp3(t,rate=40,speed=1.0):
    import lameenc,numpy as np
    s,sr=wav(t,speed); on=np.flatnonzero(np.abs(s)>0.008); s=s[max(0,on[0]-int(sr*.04)):on[-1]+int(sr*.12)]
    pk=np.abs(s).max(); assert pk>0.05
    v=s[np.abs(s)>0.02]; rms=float(np.sqrt((v**2).mean())); g=min(0.89/pk,0.16/rms); s=s*g      # 大きさをそろえる
    e=lameenc.Encoder(); e.set_bit_rate(rate); e.set_in_sample_rate(sr); e.set_out_sample_rate(24000); e.set_channels(1); e.set_quality(2); e.silence()
    return e.encode((s*32767).astype(np.int16).tobytes())+e.flush(),len(s)/sr,g
