"""Authenticated, loopback-only Fraudlytics AI gateway. Expose only via private Tailscale Serve.

The gateway receives bounded, pseudonymised context from a trusted Fraudlytics peer.
It does not read local CSV, serve files, provide tools, or proxy arbitrary Ollama requests.
"""
import json
import os
import secrets
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from app import CHAT_INSTRUCTIONS, ollama_model, ollama_request
from remote_ai import API_VERSION, MAX_PAYLOAD, KEY_RE

LIMIT = 8  # accepted generations per rolling minute, in addition to single-flight
SLOTS = threading.BoundedSemaphore(1)
RATE_LOCK = threading.Lock()
RECENT = deque()
MAX_CONNECTIONS = 8

def reserve():
    with RATE_LOCK:
        now = time.monotonic()
        while RECENT and now-RECENT[0]>=60:
            RECENT.popleft()
        if len(RECENT)>=LIMIT:
            return False
        RECENT.append(now)
        return True

def valid_context(payload):
    if not isinstance(payload,dict) or set(payload)!={'current_question','facts','previous_drafts'}:
        return False
    q,f,h = payload['current_question'],payload['facts'],payload['previous_drafts']
    if not isinstance(q,str) or not q.strip() or len(q)>1500 or not isinstance(f,dict) or not isinstance(h,list) or len(h)>2:
        return False
    if any(not isinstance(x,dict) or set(x)!={'question','draft'}
           or not isinstance(x['question'],str) or len(x['question'])>1500
           or not isinstance(x['draft'],str) or len(x['draft'])>6000 for x in h):
        return False
    allowed={'scope','primary_context','max_primary_risk','primary_operation_count','mentioned',
             'accounts','transactions','sample_limit','dataset_summary','investigation','primary_chain_count','sample_cases'}
    required={'scope','primary_context','max_primary_risk','primary_operation_count','mentioned',
              'accounts','transactions','sample_limit','dataset_summary'}
    if not required<=set(f)<=allowed or f['scope'] not in ('account','transaction','investigation','dataset'):
        return False
    def bounded_list(k,n):
        return isinstance(f[k],list) and len(f[k])<=n
    if not all(bounded_list(k,n) for k,n in (('mentioned',4),('accounts',5),('transactions',10))) or not f['transactions']:
        return False
    if not isinstance(f['dataset_summary'],dict) or f['sample_limit']!=10:
        return False
    if 'sample_cases' in f:
        cases=f['sample_cases']
        if f['scope']!='dataset' or not isinstance(cases,list) or len(cases)>3:
            return False
        aliases={r.get('id') for r in f['transactions'] if isinstance(r,dict) and isinstance(r.get('id'),str)}
        for case in cases:
            if not isinstance(case,dict) or set(case)!={'title','operation_count','evidence'}:
                return False
            if not isinstance(case['title'],str) or len(case['title'])>120 or type(case['operation_count']) is not int or not 1<=case['operation_count']<=10000:
                return False
            if not isinstance(case['evidence'],list) or len(case['evidence'])>10 or any(not isinstance(i,str) or i not in aliases for i in case['evidence']):
                return False
    for row in f['transactions']:
        if not isinstance(row,dict) or set(row)!={'id','from','to','amount_kzt','risk_score','seconds_from_first','reasons','signals'}:
            return False
        if type(row['risk_score']) is not int or not 0<=row['risk_score']<=100:
            return False
        if not isinstance(row['reasons'],list) or len(row['reasons'])>3 or not isinstance(row['signals'],list) or len(row['signals'])>6:
            return False
    return True

def model_status():
    model=ollama_model()
    try:
        tags=ollama_request('/api/tags',timeout=2)
        ready=any(m.get('name')==model for m in tags.get('models',[]))
    except (OSError,ValueError,TypeError,AttributeError):
        ready=False
    return {'version':API_VERSION,'ready':ready,'model':model}

def generate(payload):
    """No client-selected model, system prompt, options or tools."""
    model=ollama_model()
    if not model_status()['ready']:
        raise ValueError('Ollama unavailable')
    reply=ollama_request('/api/chat',{'model':model,'messages':[
        {'role':'system','content':CHAT_INSTRUCTIONS},
        {'role':'user','content':json.dumps(payload,ensure_ascii=False,allow_nan=False)}],
        'stream':False,'think':False,'options':{'temperature':0.15,'num_predict':700,'num_ctx':8192}},timeout=120)
    answer=reply.get('message',{}).get('content','')
    if not isinstance(answer,str) or not answer.strip():
        raise ValueError('Empty answer')
    return {'version':API_VERSION,'text':answer.strip()[:6000],
            'model':model,'truncated':reply.get('done_reason')=='length'}

class GatewayHandler(BaseHTTPRequestHandler):
    server_version='FraudlyticsAI'
    sys_version=''
    def setup(self):
        super().setup()
        self.connection.settimeout(5)
    def log_message(self, *args):
        # Do not log questions, headers, request URLs or credentials.
        pass
    def respond(self, status, data):
        body=json.dumps(data,ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Connection','close')
        self.end_headers()
        self.wfile.write(body)
        self.close_connection=True
    def authorized(self):
        values=self.headers.get_all('Authorization') or []
        if self.headers.get('Origin') or self.headers.get('Sec-Fetch-Site'):
            return False
        if len(values)!=1 or not values[0].startswith('Bearer '):
            return False
        token=values[0][7:]
        return KEY_RE.fullmatch(token) is not None and secrets.compare_digest(token,self.server.api_key)
    def do_GET(self):
        if not self.authorized(): return self.respond(401,{'error':'Unauthorized'})
        if self.path!='/v1/status': return self.respond(404,{'error':'Not found'})
        try: self.respond(200,model_status())
        except (ValueError,OSError): self.respond(503,{'error':'Model unavailable'})
    def do_POST(self):
        if not self.authorized(): return self.respond(401,{'error':'Unauthorized'})
        if self.path!='/v1/chat': return self.respond(404,{'error':'Not found'})
        if self.headers.get_content_type()!='application/json' or self.headers.get('Transfer-Encoding'):
            return self.respond(415,{'error':'JSON required'})
        lengths=self.headers.get_all('Content-Length') or []
        if len(lengths)!=1 or not lengths[0].isdigit() or len(lengths[0])>6:
            return self.respond(400,{'error':'Invalid length'})
        length=int(lengths[0])
        if not 0<length<=MAX_PAYLOAD:
            return self.respond(413,{'error':'Payload too large'})
        try:
            raw=self.rfile.read(length)
            if len(raw)!=length: raise ValueError()
            payload=json.loads(raw,parse_constant=lambda x: (_ for _ in ()).throw(ValueError()))
            if not valid_context(payload): raise ValueError()
        except (ValueError,OSError,RecursionError,UnicodeError):
            return self.respond(400,{'error':'Invalid context'})
        if not SLOTS.acquire(blocking=False):
            return self.respond(429,{'error':'Model busy'})
        try:
            if not reserve(): return self.respond(429,{'error':'Rate limit'})
            try: answer=generate(payload)
            except (ValueError,OSError,TypeError,AttributeError,RecursionError):
                return self.respond(502,{'error':'Model unavailable'})
            self.respond(200,answer)
        finally:
            SLOTS.release()

class GatewayServer(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self, addr, handler, api_key):
        self.api_key=api_key
        self.connections=threading.BoundedSemaphore(MAX_CONNECTIONS)
        super().__init__(addr,handler)
    def process_request(self, request, client_address):
        if not self.connections.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try: super().process_request(request,client_address)
        except BaseException:
            self.connections.release()
            raise
    def process_request_thread(self,request,client_address):
        try: super().process_request_thread(request,client_address)
        finally: self.connections.release()
    def handle_error(self,*args):
        # No raw request or credential traceback.
        pass

if __name__=='__main__':
    # Generated afresh at every start. No key written to disk.
    key=secrets.token_urlsafe(32)
    port=int(os.environ.get('TRACE_AI_PORT','8765'))
    if not 1024<=port<=65535: raise SystemExit('Invalid API port')
    server=GatewayServer(('127.0.0.1',port),GatewayHandler,key)
    print('Fraudlytics AI: http://127.0.0.1:'+str(port),flush=True)
    print('Private API key (share only with your teammate): '+key,flush=True)
    print('Run Tailscale Serve for this port, never Funnel. Ctrl+C revokes key.',flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
