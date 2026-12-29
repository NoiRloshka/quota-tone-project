"""Defensive regression tests against local handlers and artificial inputs."""
import io, json, unittest, tempfile
from email.message import Message
from types import SimpleNamespace
from unittest.mock import patch
from analysis_engine import analyse, parse_csv
from app import Handler, store_result, get_result, assistant_facts, SESSIONS, LOCK
from extras import metrics, parse_crypto
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DEMO=(ROOT/'examples/transactions_synthetic.csv').read_text()

def request(path,payload,host='127.0.0.1:8000',origin=None,ctype='application/json',declared=None):
    """Exercise Handler methods without binding a socket."""
    handler=Handler.__new__(Handler)
    handler.server=SimpleNamespace(server_address=('127.0.0.1',8000))
    handler.path=path
    handler.headers=Message()
    handler.headers['Host']=host
    if origin: handler.headers['Origin']=origin
    handler.headers['Content-Type']=ctype
    body=json.dumps(payload).encode()
    handler.headers['Content-Length']=str(len(body) if declared is None else declared)
    handler.rfile=io.BytesIO(body)
    results=[]
    handler.respond=lambda code,result: results.append((code,result))
    handler.do_POST()
    return results[0]

class Security(unittest.TestCase):
    def tearDown(self):
        with LOCK: SESSIONS.clear()
    def test_reject_formula_id(self):
        for x in ('=1+1','+1','-1','@SUM(1)','<tag>','＝1'):
            with self.subTest(x=x),self.assertRaises(ValueError):
                parse_csv(DEMO.replace('S001',x,1))
    def test_reject_bad_values(self):
        for x in ('NaN','Infinity','0','-1','1.001','1e20'):
            with self.subTest(x=x),self.assertRaises(ValueError):
                parse_csv(DEMO.replace(',5000,',','+x+',',1))
    def test_invalid_csv(self):
        for data in (None,'\x00',DEMO.replace('city','channel',1),DEMO+'bad,row\n','x'*4_000_001):
            with self.assertRaises(ValueError): parse_csv(data)
    def test_host_origin_type_and_size(self):
        self.assertEqual(request('/analyse',{},host='other.test:8000')[0],403)
        self.assertEqual(request('/analyse',{},origin='https://other.test')[0],403)
        self.assertEqual(request('/analyse',{},ctype='text/plain')[0],415)
        self.assertEqual(request('/analyse',{},declared=8_000_001)[0],413)
        self.assertEqual(request('/analyse',[],declared=2)[0],400)
    def test_session_uses_server_scores(self):
        code, result=request('/analyse',{'csv':DEMO})
        self.assertEqual(code,200)
        token=result['session']
        labels=(ROOT/'examples/labels_synthetic.csv').read_text()
        code, m=request('/metrics',{'session':token,'csv':labels,'rows':[{'transaction_id':'S001','risk_score':100}]})
        self.assertEqual(code,200)
        self.assertEqual(m,metrics(result['rows'],labels))
        code, review=request('/metrics',{'session':token,'csv':labels,'include_review':True,
                                         'rows':[{'transaction_id':'S001','risk_score':100}]})
        self.assertEqual(code,200)
        self.assertEqual(review,metrics(result['rows'],labels,include_review=True))
        self.assertEqual(request('/metrics',{'session':'wrong','csv':labels})[0],400)
        self.assertEqual(request('/assistant',{'session':token,'account':'DEMO_A'})[0],400)
        self.assertEqual(request('/clear',{'session':token})[0],200)
        self.assertEqual(request('/metrics',{'session':token,'csv':labels})[0],400)
    def test_assistant_uses_server_facts(self):
        result=analyse(DEMO);token=store_result(result);account=next(iter(result['accounts']))
        with patch.object(Handler,'assistant',return_value={'text':'mock'}) as assistant:
            code,_=request('/assistant',{'session':token,'account':account,'consent':True,'account_score':999})
        self.assertEqual(code,200)
        self.assertEqual(assistant.call_args.args[0],assistant_facts(result,account))
    def test_crypto_invalid_value(self):
        with self.assertRaises(ValueError):
            parse_crypto('timestamp,from_type,from_id,to_type,to_id,amount,asset\n2026-01-01 12:00:00,bank,A,wallet,W,nan,BTC',{'A'})
    def test_headers(self):
        h=Handler.__new__(Handler); received={}
        h.send_header=lambda name,value: received.update({name:value})
        with patch('http.server.BaseHTTPRequestHandler.end_headers'):
            h.end_headers()
        self.assertEqual(received['Cache-Control'],'no-store')
        self.assertIn("script-src 'self'",received['Content-Security-Policy'])
    def test_case_source_is_not_silently_replaced(self):
        # An absent official dataset must not be mistaken for the tiny example.
        h=Handler.__new__(Handler)
        h.allowed=lambda: True
        h.wfile=io.BytesIO()
        responses=[]
        h.respond=lambda code,result: responses.append((code,result))
        h.send_response=lambda code: responses.append((code,None))
        h.send_header=lambda *args: None
        h.end_headers=lambda: None
        with tempfile.TemporaryDirectory() as folder, patch('app.ROOT',Path(folder)):
            root=Path(folder)
            (root/'examples').mkdir()
            (root/'examples/transactions_synthetic.csv').write_text(DEMO)
            h.path='/source.json';h.do_GET()
            self.assertEqual(responses[-1],(200,{'case_available':False}))
            h.path='/demo.csv';h.do_GET()
            self.assertEqual(responses[-1][0],404)
            h.path='/sample.csv';h.do_GET()
            self.assertEqual(responses[-1][0],200)
            self.assertEqual(h.wfile.getvalue().decode(),DEMO)
            (root/'transactions.csv').write_text(DEMO)
            h.path='/source.json';h.do_GET()
            self.assertEqual(responses[-1],(200,{'case_available':True}))
    def test_browser_query_parameters_keep_allowlist(self):
        h=Handler.__new__(Handler)
        h.allowed=lambda: True
        h.wfile=io.BytesIO()
        responses=[]
        h.respond=lambda code,result: responses.append(code)
        h.send_response=lambda code: responses.append(code)
        h.send_header=lambda *args: None
        h.end_headers=lambda: None
        h.path='/?utm_source=chatgpt.com';h.do_GET()
        self.assertEqual(responses[-1],200)
        self.assertIn(b'Fraudlytics',h.wfile.getvalue())
        h.wfile=io.BytesIO()
        h.path='/fraudlytics-icon.webp';h.do_GET()
        self.assertEqual(responses[-1],200)
        self.assertTrue(h.wfile.getvalue().startswith(b'RIFF'))
        self.assertEqual(h.wfile.getvalue()[8:12],b'WEBP')
        h.path='/unknown?file=transactions.csv';h.do_GET()
        self.assertEqual(responses[-1],404)
    def test_dense_network_budget(self):
        # Repeated artificial transfers cause many competing pairs; reject safely.
        lines=[DEMO.splitlines()[0]]
        for i in range(302):
            lines.append(f'A{i},2026-01-01 12:00:00,TESTA,TESTB,100,web,Demo,100')
        lines.append('B,2026-01-01 12:01:00,TESTB,TESTC,100,web,Demo,100')
        with self.assertRaisesRegex(ValueError,'Слишком много'):
            analyse('\n'.join(lines))
