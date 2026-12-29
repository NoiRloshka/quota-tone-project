"""Shared evidence, synthetic files and the local streaming contract."""
import io
import json
import unittest
import tempfile
from synthetic_generator import ensure_datasets
from pathlib import Path
from unittest.mock import patch
from analysis_engine import analyse
from investigation import investigation_preview
from app import Handler, chat_context, local_chat, ollama_chat_stream, store_result
from ai_gateway import valid_context
from test_security import request

ROOT = Path(__file__).resolve().parents[1]
MODEL = 'qwen3:4b-instruct'


class SpiderInvestigationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory=tempfile.TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.samples=Path(directory.name)
        ensure_datasets(cls.samples)
        cls.result = analyse((cls.samples/'investigation_demo.csv').read_text())
        cls.result['investigation_preview'] = investigation_preview(cls.result)

    def test_shared_evidence_and_bounded_graph(self):
        r=self.result
        p=r['investigation_preview']
        ids=p['transaction_ids']
        lookup={x['transaction_id']:x for x in r['rows']}
        self.assertEqual(len(r['rows']),1500)
        self.assertEqual(len(ids),len(set(ids)))
        self.assertLessEqual(len(ids),10)
        self.assertLessEqual(len({lookup[i][k] for i in ids for k in ('sender_account','receiver_account')}),16)
        self.assertEqual(p['levels']['high'],r['stats']['high'])
        self.assertEqual(p['high_amount'],sum(x['amount'] for x in r['rows'] if x['risk_score']>=70))
        self.assertTrue(all(set(case['transactions'])<=set(ids) for case in p['cases']))
        self.assertEqual(investigation_preview(r),p)
        _,facts,refs=chat_context(r,{'scope':'dataset','question':'Обзор файла','mentions':[]})
        self.assertEqual(facts['primary_operation_count'],1500)
        self.assertEqual([refs[e['id']]['id'] for e in facts['transactions']],ids)
        self.assertEqual(facts['dataset_summary']['high'],r['stats']['high'])
        self.assertEqual(facts['dataset_summary']['high_amount_kzt'],p['high_amount'])
        self.assertNotIn(ids[0],json.dumps(facts,ensure_ascii=False))
        self.assertTrue(valid_context({'current_question':'Обзор', 'facts':facts,'previous_drafts':[]}))
        broken=dict(facts,sample_cases=[{'title':'Test','operation_count':1,'evidence':['E999999']}])
        self.assertFalse(valid_context({'current_question':'Обзор','facts':broken,'previous_drafts':[]}))

    def test_clean_and_complex(self):
        for name,size in [('clean_demo',500),('complex_network',5000)]:
            with self.subTest(name=name):
                r=analyse((self.samples/f'{name}.csv').read_text())
                p=investigation_preview(r)
                self.assertEqual(len(r['rows']),size)
                self.assertLessEqual(len(p['transaction_ids']),10)
                if name=='clean_demo':
                    self.assertEqual(p['levels']['high'],0)
                    self.assertEqual(p['high_amount'],0)
                    self.assertEqual(p['cases'],[])
                    self.assertLessEqual(len(p['transaction_ids']),6)

    def test_stream_contract_and_no_remote(self):
        token=store_result(self.result)
        payload={'session':token,'scope':'dataset','thread':'test-spider-stream','question':'Обзор файла','mentions':[],'provider':'ollama','consent':True}
        events=[]
        def stream(body,emit):
            self.assertEqual(body['model'],MODEL)
            emit({'type':'delta','text':'Факты '})
            emit({'type':'delta','text':'E1.'})
            return {'message':{'content':'Факты E1.'},'done_reason':'stop'}
        with patch.dict('os.environ',{'TRACE_LLM_PROVIDER':'ollama','OLLAMA_MODEL':MODEL}), \
             patch('app.ollama_request',return_value={'models':[{'name':MODEL}]}), \
             patch('app.ollama_chat_stream',side_effect=stream):
            answer=local_chat(self.result,payload,emit=events.append)
        self.assertEqual([e['type'] for e in events],['start','delta','delta'])
        self.assertEqual(answer['text'],'Факты E1.')
        self.assertEqual(answer['refs'],events[0]['refs'])
        with patch.dict('os.environ',{'TRACE_LLM_PROVIDER':'remote'}),patch('app.remote_ai.chat') as remote:
            self.assertEqual(request('/chat-stream',dict(payload,provider='remote'))[0],400)
            remote.assert_not_called()

    def test_ndjson_reader(self):
        fake=io.BytesIO(b'{"message":{"content":"one"},"done":false}\n{"message":{"content":" two"},"done":true,"done_reason":"stop"}\n')
        with patch('app.urllib.request.build_opener') as opener:
            opener.return_value.open.return_value=fake
            events=[]
            ans=ollama_chat_stream({'model':MODEL},events.append)
        self.assertEqual(ans['message']['content'],'one two')
        self.assertEqual([e['text'] for e in events],['one',' two'])

    def test_stream_handler_frames(self):
        handler=Handler.__new__(Handler)
        handler.wfile=io.BytesIO()
        handler.send_response=lambda code: self.assertEqual(code,200)
        handler.send_header=lambda *args: None
        handler.end_headers=lambda: None
        def reply(current,request,emit):
            emit({'type':'start','model':MODEL,'refs':{}})
            emit({'type':'delta','text':'Проверено'})
            return {'text':'Проверено','model':MODEL,'refs':{},'truncated':False}
        with patch('app.local_chat',side_effect=reply):
            handler.stream_chat(self.result,{})
        frames=[json.loads(line) for line in handler.wfile.getvalue().splitlines()]
        self.assertEqual([f['type'] for f in frames],['start','delta','done'])
        self.assertEqual(frames[-1]['result']['text'],'Проверено')
