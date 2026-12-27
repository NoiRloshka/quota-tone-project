from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json, os
from analysis_engine import analyse

ROOT=Path(__file__).resolve().parent
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        paths={'/':('static/index.html','text/html; charset=utf-8'),'/style.css':('static/style.css','text/css; charset=utf-8'),'/app.js':('static/app.js','text/javascript; charset=utf-8'),'/demo.csv':('transactions.csv','text/csv; charset=utf-8')}
        if self.path not in paths: self.send_error(404); return
        name,kind=paths[self.path]; path=ROOT/name
        if not path.is_file(): self.send_error(404, 'Demo file is not available'); return
        data=path.read_bytes(); self.send_response(200); self.send_header('Content-Type',kind); self.send_header('Content-Length',str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_POST(self):
        if self.path!='/analyse': self.send_error(404); return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if length>4_000_000: raise ValueError('Файл слишком большой: максимум 4 МБ')
            data=json.loads(self.rfile.read(length)); result=analyse(data['csv']); self.respond(200,result)
        except (ValueError,KeyError,UnicodeDecodeError) as exc: self.respond(400,{'error':str(exc)})
    def respond(self,status,data):
        body=json.dumps(data,ensure_ascii=False,allow_nan=False).encode(); self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
if __name__=='__main__':
    port=int(os.environ.get('PORT','8000')); print('Откройте http://127.0.0.1:%s'%port,flush=True); ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
