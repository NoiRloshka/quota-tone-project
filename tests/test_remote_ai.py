"""Private gateway/remote client contracts; no network or live model needed."""
import io, json, os, unittest
from email.message import Message
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import patch, MagicMock
from app import chat_context, store_result, CHAT_INSTRUCTIONS, LOCK, CHAT_THREADS
from analysis_engine import analyse
from test_security import request
import ai_gateway as gateway
import remote_ai

KEY='K'*43
URL='https://mac.example-tailnet.ts.net'
DEMO=(Path(__file__).resolve().parents[1]/'examples/transactions_synthetic.csv').read_text()

def gateway_request(path, payload=None, key=KEY, origin=None, declared=None):
    h=gateway.GatewayHandler.__new__(gateway.GatewayHandler)
    h.server=SimpleNamespace(api_key=KEY)
    h.path=path; h.headers=Message()
    if key is not None: h.headers['Authorization']='Bearer '+key
    if origin: h.headers['Origin']=origin
    h.headers['Content-Type']='application/json'
    raw=json.dumps(payload).encode()
    h.headers['Content-Length']=str(len(raw) if declared is None else declared)
    h.rfile=io.BytesIO(raw)
    results=[]
    h.respond=lambda code,data:results.append((code,data))
    if payload is None:h.do_GET()
    else:h.do_POST()
    return results[0]

class RemoteAI(unittest.TestCase):
    def setUp(self):
        self.result=analyse(DEMO)
        question,facts,_=chat_context(self.result,{'scope':'transaction','id':'S004','question':'Объясни @S004'})
        self.payload={'current_question':question,'facts':facts,'previous_drafts':[]}
        with gateway.RATE_LOCK: gateway.RECENT.clear()
    def test_only_expected_https_origin(self):
        self.assertEqual(remote_ai.validate_config(URL+'/',KEY),(URL,KEY))
        for url in ['http://mac.example-tailnet.ts.net','https://evil.test','https://mac.example-tailnet.ts.net/path',
                    URL+'?token=x',URL+':444','https://x@mac.example-tailnet.ts.net','https://mac.example-tailnet.ts.net.evil.test']:
            with self.subTest(url=url),self.assertRaises(ValueError): remote_ai.validate_config(url,KEY)
        with self.assertRaises(ValueError):remote_ai.validate_config(URL,'short')
    def test_gateway_auth_routes_and_size(self):
        with patch.object(gateway,'generate') as gen:
            for bad in ('wrong',None):
                self.assertEqual(gateway_request('/v1/chat',self.payload,key=bad)[0],401)
            self.assertEqual(gateway_request('/v1/chat',self.payload,origin='https://evil.test')[0],401)
            self.assertEqual(gateway_request('/api/chat',self.payload)[0],404)
            self.assertEqual(gateway_request('/demo.csv')[0],404)
            self.assertEqual(gateway_request('/v1/chat',self.payload,declared=remote_ai.MAX_PAYLOAD+1)[0],413)
            self.assertEqual(gateway_request('/v1/chat',dict(self.payload,model='other'))[0],400)
            self.assertEqual(gateway_request('/v1/chat',dict(self.payload,messages=[]))[0],400)
            gen.assert_not_called()
    def test_gateway_generation_fixed_model_prompt_limits(self):
        with patch.object(gateway,'ollama_request',side_effect=[
            {'models':[{'name':'qwen3:4b-instruct'}]},
            {'message':{'content':'Ответ E4'}}]) as local, patch.dict(os.environ,{'OLLAMA_MODEL':'qwen3:4b-instruct'}):
            code,reply=gateway_request('/v1/chat',self.payload)
            self.assertEqual(code,200)
            self.assertEqual(reply['text'],'Ответ E4')
            sent=local.call_args.args[1]
            self.assertEqual(sent['model'],'qwen3:4b-instruct')
            self.assertEqual(sent['messages'][0]['content'],CHAT_INSTRUCTIONS)
            self.assertEqual(sent['options']['num_predict'],700)
            self.assertNotIn('S004',json.dumps(sent))
    def test_busy_rate_limit(self):
        with patch.object(gateway,'generate',return_value={'version':1,'text':'E4'}) as gen:
            self.assertTrue(gateway.SLOTS.acquire(blocking=False))
            try:self.assertEqual(gateway_request('/v1/chat',self.payload)[0],429)
            finally:gateway.SLOTS.release()
            for i in range(gateway.LIMIT):
                self.assertEqual(gateway_request('/v1/chat',self.payload)[0],200)
            self.assertEqual(gateway_request('/v1/chat',self.payload)[0],429)
            self.assertEqual(gen.call_count,gateway.LIMIT)
    def test_local_backend_keeps_dataset_and_refs_local(self):
        token=store_result(self.result)
        payload={'session':token,'thread':'remote-test','scope':'transaction','id':'S004',
                 'question':'Объясни @S004','consent':True,'provider':'remote','risk_score':999}
        with patch.dict(os.environ,{'TRACE_LLM_PROVIDER':'remote'}),patch.object(remote_ai,'chat',return_value={
                'text':'Проверь E4','model':'test','truncated':False}) as peer:
            code,result=request('/chat',payload)
            self.assertEqual(code,200)
            self.assertEqual(result['refs']['E4']['id'],'S004')
            sent=peer.call_args.args[0]
            self.assertTrue(gateway.valid_context(sent))
            encoded=json.dumps(sent)
            self.assertNotIn(token,encoded)
            self.assertNotIn('S004',encoded)
            self.assertNotIn('999',encoded)
            self.assertEqual(request('/chat',dict(payload,consent=False))[0],400)
            self.assertEqual(request('/chat',dict(payload,provider='ollama'))[0],400)
            self.assertEqual(request('/chat-clear',{'session':token,'thread':'remote-test'})[0],200)
        with LOCK:self.assertNotIn((token,'remote-test'),CHAT_THREADS)
    def test_remote_request_sends_key_only_in_header(self):
        with patch.dict(os.environ,{'TRACE_REMOTE_AI_URL':URL,'TRACE_REMOTE_AI_KEY':KEY}),patch(
            'urllib.request.build_opener') as build:
            opener=build.return_value
            reply=opener.open.return_value.__enter__.return_value
            reply.read.return_value=b'{"version":1,"text":"ok","model":"test"}'
            result=remote_ai.chat(self.payload)
            self.assertEqual(result['text'],'ok')
            req=opener.open.call_args.args[0]
            self.assertEqual(req.full_url,URL+'/v1/chat')
            self.assertEqual(req.get_header('Authorization'),'Bearer '+KEY)
            self.assertNotIn(KEY,req.data.decode())

if __name__=='__main__':unittest.main()
