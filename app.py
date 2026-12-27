from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, os, urllib.request, urllib.error
from analysis_engine import analyse
from extras import parse_crypto, metrics

ROOT=Path(__file__).resolve().parent
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        paths={'/':('static/index.html','text/html; charset=utf-8'),'/style.css':('static/style.css','text/css; charset=utf-8'),'/app.js':('static/app.js','text/javascript; charset=utf-8'),'/demo.csv':('transactions.csv','text/csv; charset=utf-8')}
        if self.path not in paths: self.send_error(404); return
        name,kind=paths[self.path]; path=ROOT/name
        if self.path=='/demo.csv' and not path.is_file():
            path=ROOT/'examples/transactions_synthetic.csv'
        if not path.is_file(): self.send_error(404, 'Demo file is not available'); return
        data=path.read_bytes(); self.send_response(200); self.send_header('Content-Type',kind); self.send_header('Content-Length',str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_POST(self):
        if self.path not in ('/analyse','/crypto','/metrics','/assistant'): self.send_error(404); return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if length>8_000_000 or length<=0: raise ValueError('Размер запроса должен быть не более 8 МБ')
            data=json.loads(self.rfile.read(length))
            if not isinstance(data,dict) or not isinstance(data.get('csv',''),str):
                raise ValueError('Неверный формат запроса')
            if self.path=='/analyse': result=analyse(data['csv'])
            elif self.path=='/crypto': result={'rows':parse_crypto(data['csv'],set(data['accounts']))}
            elif self.path=='/metrics': result=metrics(data['rows'],data['csv'])
            else: result=self.assistant(data)
            self.respond(200,result)
        except (ValueError,KeyError,TypeError,UnicodeDecodeError,OverflowError) as exc: self.respond(400,{'error':str(exc)})
        except (urllib.error.URLError,TimeoutError): self.respond(502,{'error':'Не удалось связаться с API. Проверьте ключ, модель и доступ к сети.'})
    def assistant(self,data):
        key=os.environ.get('OPENAI_API_KEY'); model=os.environ.get('OPENAI_MODEL')
        if not key or not model: raise ValueError('Для ИИ-сводки задайте OPENAI_API_KEY и OPENAI_MODEL на сервере. Доступна локальная сводка без ИИ.')
        # Only computed numeric features and aliases leave the server. Never send account IDs, raw CSV or free text.
        transactions=data['transactions'][:10]
        facts={'account_score':max(0,min(100,int(data['account_score']))),'incoming':int(data['incoming']),'outgoing':int(data['outgoing']), 'chain_count':int(data['chain_count']), 'transactions':[{'id':'E'+str(i+1),'risk_score':max(0,min(100,int(x['risk_score']))),'amount':float(x['amount']),'ml_percentile':float(x['ml_percentile']),'transit_signal':bool(x.get('signal_transit')),'cycle_signal':bool(x.get('signal_cycle')),'burst_signal':bool(x.get('signal_burst'))} for i,x in enumerate(transactions)]}
        prompt='Составь краткий черновик для банковского аналитика по синтетическим данным. Указывай только предоставленные факты, ссылайся на ID E1 и т.д., не называй вероятность мошенничества, не обвиняй и не предполагай неизвестное. Данные: '+json.dumps(facts,ensure_ascii=False)
        payload=json.dumps({'model':model,'input':prompt,'max_output_tokens':500}).encode()
        req=urllib.request.Request('https://api.openai.com/v1/responses',data=payload,headers={'Authorization':'Bearer '+key,'Content-Type':'application/json'},method='POST')
        with urllib.request.urlopen(req,timeout=30) as response: answer=json.load(response)
        pieces=[c.get('text','') for o in answer.get('output',[]) if o.get('type')=='message' for c in o.get('content',[]) if c.get('type')=='output_text']
        if not pieces: raise ValueError('Модель не вернула текст')
        return {'text':'\n'.join(pieces),'alias_map':{'E'+str(i+1):x['transaction_id'] for i,x in enumerate(transactions)}}
    def respond(self,status,data):
        body=json.dumps(data,ensure_ascii=False,allow_nan=False).encode(); self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
if __name__=='__main__':
    port=int(os.environ.get('PORT','8000')); print('Откройте http://127.0.0.1:%s'%port,flush=True); ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
