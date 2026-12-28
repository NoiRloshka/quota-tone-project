"""Loopback-only teaching server. Never expose directly to the Internet."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from collections import OrderedDict
import json, os, urllib.request, urllib.error, secrets, threading, time, math
from analysis_engine import analyse
from extras import parse_crypto, metrics

ROOT = Path(__file__).resolve().parent
SESSIONS = OrderedDict()
LOCK = threading.Lock()
WORK = threading.BoundedSemaphore(2)
AI = threading.BoundedSemaphore(1)
SESSION_TTL = 3600
MAX_REQUEST = 8_000_000

def store_result(result):
    token = secrets.token_urlsafe(32)
    with LOCK:
        now = time.monotonic()
        for key, (created, _) in list(SESSIONS.items()):
            if now-created>SESSION_TTL:
                del SESSIONS[key]
        while len(SESSIONS)>=4:
            SESSIONS.popitem(last=False)
        SESSIONS[token] = (now,result)
    return token

def get_result(token):
    if not isinstance(token,str) or len(token)>100:
        raise ValueError('Сначала загрузите файл')
    with LOCK:
        item = SESSIONS.get(token)
        if not item or time.monotonic()-item[0]>SESSION_TTL:
            SESSIONS.pop(token,None)
            raise ValueError('Сессия истекла. Загрузите файл повторно.')
        return item[1]

def assistant_facts(result, account_id):
    if not isinstance(account_id,str) or account_id not in result['accounts']:
        raise ValueError('Выберите счёт')
    account=result['accounts'][account_id]
    rows=sorted((r for r in result['rows'] if account_id in (r['sender_account'],r['receiver_account'])),key=lambda r:-r['risk_score'])[:10]
    patterns = {key: e['kind'] for e in result.get('episodes', [])
                for key in e['transactions'] if account_id in e['accounts']}
    return dict(account_score=account['risk_score'],incoming=account['incoming'],outgoing=account['outgoing'],
                chain_count=sum(account_id in c['accounts'] for c in result['routes']),
                transactions=[dict(r,episode=patterns.get(r['transaction_id']),signal_transit=r['transaction_id'] not in patterns and any(s['kind']=='flow' and not s['reason'].startswith('Круг') for s in r['signals']),
                     signal_cycle=any(s['kind']=='flow' and s['reason'].startswith('Круг') for s in r['signals']),
                     signal_burst=any(s['kind']=='burst' for s in r['signals'])) for r in rows])

class Handler(BaseHTTPRequestHandler):
    server_version = 'Trace'
    sys_version = ''
    def setup(self):
        super().setup()
        self.connection.settimeout(10)

    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Permissions-Policy','camera=(), microphone=(), geolocation=()')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        super().end_headers()

    def allowed(self):
        port=self.server.server_address[1]
        hosts={f'127.0.0.1:{port}',f'localhost:{port}'}
        host=self.headers.get('Host','')
        origin=self.headers.get('Origin')
        return host in hosts and (not origin or origin=='http://'+host) and self.headers.get('Sec-Fetch-Site')!='cross-site'

    def do_GET(self):
        if not self.allowed():
            self.respond(403,{'error':'Запрос разрешён только с локального адреса Trace'}); return
        if self.path=='/source.json':
            self.respond(200,{'case_available':(ROOT/'transactions.csv').is_file()}); return
        paths={'/model_evaluation.json':('model_evaluation.json','application/json; charset=utf-8'),'/sample.csv':('examples/transactions_synthetic.csv','text/csv; charset=utf-8'),'/':('static/index.html','text/html; charset=utf-8'),'/style.css':('static/style.css','text/css; charset=utf-8'),'/app.js':('static/app.js','text/javascript; charset=utf-8'),'/demo.csv':('transactions.csv','text/csv; charset=utf-8')}
        paths['/contrast.csv']=('examples/contrast/operations.csv','text/csv; charset=utf-8')
        paths['/contrast-labels.csv']=('examples/contrast/labels.csv','text/csv; charset=utf-8')
        if self.path not in paths:
            self.respond(404,{'error':'Страница не найдена'}); return
        name,kind=paths[self.path]; path=ROOT/name
        if not path.is_file():
            self.respond(404,{'error':'Файл не найден'}); return
        data=path.read_bytes()
        self.send_response(200); self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(data))); self.end_headers(); self.wfile.write(data)

    def do_POST(self):
        if not self.allowed():
            self.respond(403,{'error':'Запрос разрешён только с локального адреса Trace'}); return
        if self.path not in ('/analyse','/crypto','/metrics','/assistant','/clear'):
            self.respond(404,{'error':'Команда не найдена'}); return
        if self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding'):
            self.respond(415,{'error':'Ожидается JSON без потоковой передачи'}); return
        if not WORK.acquire(blocking=False):
            self.respond(429,{'error':'Идёт обработка другого запроса. Повторите через несколько секунд.'}); return
        try:
            lengths=self.headers.get_all('Content-Length') or []
            if len(lengths)!=1 or not lengths[0].isdigit() or len(lengths[0])>8:
                raise ValueError('Неверная длина запроса')
            length=int(lengths[0])
            if not 0<length<=MAX_REQUEST:
                self.respond(413,{'error':'Запрос превышает 8 МБ'}); return
            raw=self.rfile.read(length)
            if len(raw)!=length: raise ValueError('Запрос передан не полностью')
            try:
                data=json.loads(raw,parse_constant=lambda x: (_ for _ in ()).throw(ValueError('Неверное число JSON')))
            except (ValueError,RecursionError):
                raise ValueError('Неверный формат JSON') from None
            if not isinstance(data,dict): raise ValueError('Ожидается объект JSON')
            if self.path=='/clear':
                token=data.get('session')
                if isinstance(token,str):
                    with LOCK: SESSIONS.pop(token,None)
                result={'ok':True}
            elif self.path=='/analyse':
                result=analyse(data.get('csv'))
                result=dict(result,session=store_result(result))
            else:
                current=get_result(data.get('session'))
                if self.path=='/crypto':
                    result={'rows':parse_crypto(data.get('csv'),set(current['accounts']))}
                elif self.path=='/metrics':
                    result=metrics(current['rows'],data.get('csv'), include_review=data.get('include_review') is True)
                else:
                    if data.get('consent') is not True:
                        raise ValueError('Подтвердите передачу обезличенных признаков в OpenAI')
                    if not AI.acquire(blocking=False):
                        self.respond(429,{'error':'ИИ уже готовит сводку'}); return
                    try:
                        result=self.assistant(assistant_facts(current,data.get('account')))
                    finally: AI.release()
            self.respond(200,result)
        except ValueError as exc:
            self.respond(400,{'error':str(exc)})
        except (urllib.error.URLError,TimeoutError):
            self.respond(502,{'error':'Не удалось завершить запрос. Проверьте соединение.'})
        except (KeyError,TypeError,OverflowError,UnicodeError,RecursionError):
            self.respond(400,{'error':'Проверьте структуру и значения данных.'})
        finally:
            WORK.release()

    def assistant(self,data):
        key=os.environ.get('OPENAI_API_KEY'); model=os.environ.get('OPENAI_MODEL')
        if not key or not model: raise ValueError('Для ИИ-сводки задайте OPENAI_API_KEY и OPENAI_MODEL на сервере. Доступна локальная сводка без ИИ.')
        transactions=data['transactions'][:10]
        facts={'account_score':max(0,min(100,int(data['account_score']))),'incoming':int(data['incoming']),'outgoing':int(data['outgoing']), 'chain_count':int(data['chain_count']), 'transactions':[{'id':'E'+str(i+1),'risk_score':int(x['risk_score']),'amount':float(x['amount']),'ml_percentile':float(x['ml_percentile']),'linked_event':x.get('episode'),'transit_signal':bool(x.get('signal_transit')),'cycle_signal':bool(x.get('signal_cycle')),'burst_signal':bool(x.get('signal_burst'))} for i,x in enumerate(transactions)]}
        prompt='Составь краткий черновик для банковского аналитика по синтетическим данным. Только предоставленные факты, ссылки на ID E1 и т.д., не обвиняй. Назови возможное законное объяснение и вопрос для проверки. Данные: '+json.dumps(facts,ensure_ascii=False,allow_nan=False)
        payload=json.dumps({'model':model,'input':prompt,'max_output_tokens':500,'store':False}).encode()
        req=urllib.request.Request('https://api.openai.com/v1/responses',data=payload,headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},method='POST')
        with urllib.request.urlopen(req,timeout=30) as response: answer=json.load(response)
        pieces=[c.get('text','') for o in answer.get('output',[]) if o.get('type')=='message' for c in o.get('content',[]) if c.get('type')=='output_text']
        if not pieces: raise ValueError('Модель не вернула текст')
        return {'text':'\n'.join(pieces),'alias_map':{'E'+str(i+1):x['transaction_id'] for i,x in enumerate(transactions)}}

    def respond(self,status,data):
        body=json.dumps(data,ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)

if __name__=='__main__':
    port=int(os.environ.get('PORT','8000'))
    print(f'Откройте http://127.0.0.1:{port}',flush=True)
    ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
