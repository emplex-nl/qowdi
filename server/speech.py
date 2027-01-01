# Speaks for Qowdi, in the language of the text. Every voice has a short example in each language, made by the model
# itself, so it sounds like someone who grew up with that language. Started by engine.js; only this computer can reach it.
# python speech.py <model folder> --port <port>
import base64, hmac, io, json, os, queue, re, select, socket, sys, threading, wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import numpy as np
import mlx.core as mx
from mlx_audio.tts.models.omnivoice.duration import RuleDurationEstimator
from mlx_audio.tts.utils import load_model
from num2words import num2words
from py3langid.langid import MODEL_FILE, LanguageIdentifier

folder, port = sys.argv[1], int(sys.argv[3])
KEY = os.environ.get('LLAMA_API_KEY', '')
VOICES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'voices.json'), encoding='utf-8'))
for voice in VOICES.values():
    for one in voice.values(): one['tokens'] = mx.array(np.frombuffer(base64.b64decode(one['tokens']), '<u2').reshape(one['shape']).astype(np.int32))
LANGS = ['en', 'pl', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'cs', 'sk', 'uk', 'ru', 'sv', 'da', 'no', 'fi', 'tr', 'ro', 'hu', 'el', 'zh', 'ja', 'ko', 'ar', 'hi']
guess = LanguageIdentifier.from_model_file(MODEL_FILE, norm_probs=True); guess.set_languages(LANGS)
near = LanguageIdentifier.from_model_file(MODEL_FILE, norm_probs=True); near.set_languages(LANGS[:8]) # a few words say too little to tell Polish from Czech
long = RuleDurationEstimator(); model = load_model(folder); last = 'en'

COMMON = {k: set(v.split()) for k, v in dict(en='the is are you your it i and thanks yes sure sorry hello hi', pl='tak nie jest się już dobrze dzięki cześć hej jasne no to co jak ci mi proszę dziękuję oczywiście super gotowe', nl='ja nee hoor dank je jij het een de ik wel goed prima bedankt hallo even niet en klaar', de='ja nein ich du das ist und nicht danke gut hallo der die klar bitte fertig', fr='oui non je tu le la est et merci bien bonjour pas voilà', es='sí no el la es y gracias bien hola muy claro listo', it='sì no il la è e grazie bene ciao molto certo ecco', pt='sim não o a é e obrigado obrigada bem olá muito claro pronto').items()}
def language(text, hint):
    global last
    found = re.findall(r"[^\W\d_]+", text.lower())
    if 0 < len(found) < 6: # too short to guess from letters, so go by well-known words
        score = {k: sum(w in v for w in found) for k, v in COMMON.items()}; best = max(score.values()); top = [k for k, v in score.items() if v == best]
        if best and (len(top) == 1 or last in top): last = top[0] if len(top) == 1 else last; return last
    for t in (text, f'{text} {hint}'):
        if len(t.strip()) < 4: continue
        lang, sure = (near if len(t) < 40 else guess).classify(t)
        if sure > .9 or (len(t) > 60 and sure > .5): last = lang; return lang
    return last

CLOCK = {'pl': '', 'nl': '{h} uur {m}', 'de': '{h} Uhr {m}', 'fr': '{h} heures {m}', 'es': '{h} y {m}', 'it': '{h} e {m}', 'pt': '{h} e {m}'}
SIGNS = {'€': dict(en='euros', pl='euro', nl='euro', de='Euro', fr='euros', es='euros', it='euro', pt='euros'), '%': dict(en='percent', pl='procent', nl='procent', de='Prozent', fr='pour cent', es='por ciento', it='per cento', pt='por cento'), '°C': dict(en='degrees', pl='stopni', nl='graden', de='Grad', fr='degrés', es='grados', it='gradi', pt='graus')}
MONTHS = {'pl': 'stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia', 'en': 'January|February|March|April|May|June|July|August|September|October|November|December', 'de': 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember'}
# Polish bends every part of an ordinal: dwudziesty pierwszy, dwudziesta pierwsza, o dwudziestej pierwszej, dwudziestego pierwszego
BEND = {'a': ('a', 'a', 'ia'), 'ej': ('ej', 'iej', 'iej'), 'ego': ('ego', 'iego', 'iego'), 'ym': ('ym', 'im', 'im')}
def polish(n, end):
    y, g, c = BEND[end]; return ' '.join(w[:-1] + y if w.endswith('y') else w[:-1] + (g if w.endswith('gi') else c) if w.endswith(('gi', 'ci')) else w for w in num2words(n, lang='pl', to='ordinal').split())
OF = dict(zip([*range(1, 21), 30, 40, 50, 60, 70, 80, 90, 100], 'jednego dwóch trzech czterech pięciu sześciu siedmiu ośmiu dziewięciu dziesięciu jedenastu dwunastu trzynastu czternastu piętnastu szesnastu siedemnastu osiemnastu dziewiętnastu dwudziestu trzydziestu czterdziestu pięćdziesięciu sześćdziesięciu siedemdziesięciu osiemdziesięciu dziewięćdziesięciu stu'.split()))
COUNTED = r'(?:\s(?:do|a|i)\s\d+)?\s?(?:[%€°]|(?:zł|złotych|groszy|euro|procent|stopni|stopnia|os[óo]b|dni|dnia|minut\w*|godzin\w*|sekund\w*|dniach|latach|tygodniach|miesiącach|lat|roku|tygodni|tygodnia|miesięcy|miesiąca|razy|sztuk|km|kilometr\w*|metr\w*|m|cm|kg|kilo\w*|gram\w*|litr\w*|punkt\w*|stron|gości|ludzi)\b)'
def near_word(m): # "do 7 stopni" counts, "o 14 spotkanie" and "od 9 do 17" are times of day
    before, n = m[1], int(m[2]); rest = m.string[m.end():]; at = before.strip().lower() in ('o', 'po')
    if re.match(COUNTED, rest) or re.match(r'(?:\s\w+){0,2}\s(?:więcej|mniej|za|lepiej|dłużej|krócej)\b', rest): return m[0] if before.strip().lower() == 'o' or n < 1 or n > 100 else before + (OF.get(n) or f'{OF[n // 10 * 10]} {OF[n % 10]}')
    return before + polish(n, 'ej') if 0 < n < 25 and (at or before.strip().lower() in ('do', 'od', 'przed')) else m[0]
def words(text, lang):
    def number(n, **k):
        try: return num2words(n, lang=lang, **k)
        except Exception: return str(n)
    def clock(m):
        before, h, mi = m[1] or '', int(m[2]), int(m[3])
        if h > 23 or mi > 59: return m[0]
        hour = polish(h, 'ej' if before else 'a') if lang == 'pl' and h else number(h)
        if lang == 'pl': return before + hour + (f' {number(mi)}' if mi else '')
        if mi == 0: return {'nl': f'{hour} uur', 'de': f'{hour} Uhr', 'fr': f'{hour} heures'}.get(lang, hour)
        return CLOCK.get(lang, '{h} {m}').format(h=hour, m=number(mi))
    text = re.sub(r'(\b(?:o|od|do|po|przed|około) )?\b(\d{1,2}):(\d{2})\b' if lang == 'pl' else r'()\b(\d{1,2}):(\d{2})\b(?: (?:uur|Uhr)\b)?', clock, text, flags=re.I)
    if lang in ('pl', 'fr', 'cs'): text = re.sub(r'(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)', lambda m: re.sub(r'\s', '', m[0]), text)
    if lang == 'pl':
        text = re.sub(rf'(\b(?:o|od|do|po|przed|około|koło|poniżej|powyżej) )(\d{{1,3}})\b(?![.,:/-]?\d| (?:{MONTHS["pl"]})\b)', near_word, text, flags=re.I)
        text = re.sub(rf'\b(\d{{1,2}}) (?=(?:{MONTHS["pl"]})\b)', lambda m: polish(int(m[1]), 'ego') + ' ', text)
        text = re.sub(r'(\b[Ww] )?\b([12]\d{3}) (?:r\.|roku\b)', lambda m: (m[1] or '') + polish(int(m[2]), 'ym' if m[1] else 'ego') + ' roku' + ('.' if re.match(r'\s*($|\s[A-ZĄĆĘŁŃÓŚŹŻ])', m.string[m.end():]) and m[0][-1] == '.' else ''), text); text = re.sub(r'(?<![\d,.])([234]|\d*[02-9][234])(,\d\d)? zł\b', lambda m: f'{m[1]} złote' + (f' {int(m[2][1:])} groszy' if m[2] and int(m[2][1:]) else ''), text); text = re.sub(r'(?<![\d,.])1 zł\b', 'jeden złoty', text); text = re.sub(r'\bzł\b', 'złotych', text)
    if lang == 'en': text = re.sub(r'\b(1[1-9]|20)\d\d\b(?![.,]?\d)(?<![€$£\d.,]\d{4})', lambda m: number(int(m[0]), to='year'), text)
    if lang == 'en': text = re.sub(rf'\b({MONTHS["en"]}) (\d{{1,2}})\b(?![:.,]\d)', lambda m: f'{m[1]} {number(int(m[2]), to="ordinal")}', text)
    if lang == 'de': text = re.sub(rf'\b(\d{{1,2}})\. (?=(?:{MONTHS["de"]})\b)', lambda m: number(int(m[1]), to='ordinal') + 'n ', text)
    text = re.sub(r'€\s?(\d[\d.,]*\d|\d)', r'\1 €', text)
    text = re.sub(r'(?<![\d.,])(\d{1,3}(?:[.,]\d{3})*|\d+)[.,](\d{2}) (€|złotych)', lambda m: f"{m[1]} {m[3]} {int(m[2]) or ''}{' groszy' if m[3] != '€' and int(m[2]) else ''}".strip(), text)
    for sign, names in SIGNS.items():
        if lang in names: text = re.sub(rf'(?<=\d)\s?{sign}', f' {names[lang]}', text)
    def plain(m):
        s = m[0]
        if re.fullmatch(r'0\d+|\d{13,}', s): return ' '.join(number(int(c)) for c in s)
        point = ',' if lang != 'en' else '.'; other = '.' if point == ',' else ','
        if re.fullmatch(rf'\d{{1,3}}(\{other}\d{{3}})+(\{point}\d+)?', s): s = s.replace(other, '')
        s = s.replace(',', '.')
        try: return number(float(s) if '.' in s else int(s))
        except ValueError: return m[0]
    return re.sub(r'\d+(?:[.,]\d+)*', plain, text) if lang in CLOCK or lang == 'en' else text

def pieces(text):
    out = ['']
    for s in re.findall(r'[^.!?…。！？\n]+[.!?…。！？\n]*\s*', text) or [text]:
        while len(s) > 260:
            cut = max(s.rfind(', ', 40, 240), s.rfind(' ', 40, 240)); cut = cut if cut > 0 else 240; out.append(s[:cut + 1]); s = s[cut + 1:]
        if len(out[-1]) + len(s) > 260: out.append('')
        out[-1] += s
    return [x.strip() for x in out if re.search(r'\w', x)]

def speak(text, name, speed, lang, hint):
    lang = str(lang or '')[:2]; lang = lang if lang in LANGS else language(text, hint); voice = VOICES.get(name) or next(iter(VOICES.values())); like = voice.get(lang) or voice['en']
    pace = like['shape'][0] / long.calculate_total_weight(like['text']); parts = pieces(words(text, lang)); rate = model.sample_rate; sound = []
    if not parts: return np.zeros(rate // 10, np.float32), rate, lang
    mx.random.seed(7)
    times = [max(.7, pace * long.calculate_total_weight(p) * 960 / rate / speed + .12) for p in parts]
    for r in model.generate_batch(text=parts, language=lang, ref_text=like['text'], ref_tokens=like['tokens'], duration_s=times, num_steps=16 if len(text) < 160 else 24, max_batch_size=4):
        a = np.array(r.audio, dtype=np.float32).reshape(-1); loud = np.flatnonzero(np.abs(a) > .01)
        if len(loud): a = a[max(0, loud[0] - rate // 25):loud[-1] + rate // 12]
        f = min(len(a) // 2, rate // 100); edge = np.linspace(0, 1, f); a[:f] *= edge; a[len(a) - f:] *= edge[::-1]
        sound += [a, np.zeros(int(rate * .16), np.float32)]
    a = np.concatenate(sound[:-1]); level = np.sqrt(np.mean(a ** 2)) or 1
    mx.clear_cache(); return np.clip(a * min(.09 / level, .95 / (np.abs(a).max() or 1)), -1, 1), rate, lang

# One sentence at a time, on the main thread. What nobody waits for any more, because you interrupted, is skipped.
jobs = queue.Queue()
def work():
    while True:
        job = jobs.get()
        if job['gone']: continue
        try: job['out'] = speak(*job['ask'])
        except Exception as e: job['out'] = e
        job['done'].set()

class Door(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def answer(self, code, body, kind='application/json', lang=''):
        self.send_response(code); self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(body)))
        if lang: self.send_header('X-Language', lang)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self): self.answer(200, b'{"status":"ok"}')
    def do_POST(self):
        b = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if not KEY or not hmac.compare_digest(self.headers.get('Authorization') or '', f'Bearer {KEY}'): return self.answer(401, b'{"error":{"message":"No."}}')
        try:
            q = json.loads(b); job = {'ask': (str(q['input']), q.get('voice'), min(4, max(.25, float(q.get('speed') or 1))), q.get('language'), str(q.get('hint') or '')[:600]), 'done': threading.Event(), 'gone': False, 'out': None}; jobs.put(job)
            while not job['done'].wait(.05):
                if select.select([self.connection], [], [], 0)[0] and not self.connection.recv(1, socket.MSG_PEEK): job['gone'] = self.close_connection = True; return
            if isinstance(job['out'], Exception): raise job['out']
            a, rate, lang = job['out']; f = io.BytesIO()
            with wave.open(f, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes((a * 32767).astype('<i2').tobytes())
            self.answer(200, f.getvalue(), 'audio/wav', lang)
        except (BrokenPipeError, ConnectionResetError): self.close_connection = True
        except Exception as e:
            print(f'{type(e).__name__}: {e}', file=sys.stderr, flush=True); self.answer(500, json.dumps({'error': {'message': f'Speech failed: {e}'}}).encode())

speak('Hello there.', None, 1, 'en', '') # the first sentence is slow, so it happens before anyone waits
threading.Thread(target=ThreadingHTTPServer(('127.0.0.1', port), Door).serve_forever, daemon=True).start()
work()
