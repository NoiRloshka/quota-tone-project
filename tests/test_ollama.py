"""Local LLM contract, privacy and explicit provider selection."""
from pathlib import Path
import json, unittest, urllib.error
from unittest.mock import patch
from app import Handler, assistant_status, scoped_assistant_facts, store_result, chat_context, CHAT_THREADS, LOCK
from analysis_engine import analyse
from test_security import request

DEMO = (Path(__file__).resolve().parents[1] / 'examples/transactions_synthetic.csv').read_text()
MODEL = 'qwen3:4b-instruct'

class OllamaTests(unittest.TestCase):
    def setUp(self):
        self.result = analyse(DEMO)
        self.env = patch.dict('os.environ', {'TRACE_LLM_PROVIDER':'ollama',
                              'OLLAMA_MODEL':MODEL, 'OPENAI_API_KEY':'must-not-use',
                              'OPENAI_MODEL':'must-not-use'})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_local_and_no_cloud_fallback(self):
        facts = scoped_assistant_facts(self.result, {'scope':'transaction','id':'S004'})
        with patch('app.ollama_request', side_effect=[
            {'models':[{'name':MODEL}]}, {'message':{'content':'Check E1'}}]) as local, \
            patch('urllib.request.urlopen') as cloud:
            answer = Handler.assistant(None, facts)
        cloud.assert_not_called()
        self.assertEqual(answer['provider'],'ollama')
        self.assertEqual(answer['alias_map'],{'E1':'S004'})
        args = local.call_args.args
        self.assertEqual(args[0],'/api/chat')
        self.assertFalse(args[1]['stream'])
        body = json.dumps(args[1])
        self.assertNotIn('S004',body)
        self.assertNotIn('must-not-use',body)
        self.assertNotIn(facts['transactions'][0]['sender_account'], body)
        self.assertIn('seconds_from_first',body)
        self.assertIn('100 означает максимальный риск', args[1]['messages'][0]['content'])

    def test_unavailable_never_calls_cloud(self):
        facts = scoped_assistant_facts(self.result, {'scope':'transaction','id':'S004'})
        with patch('app.ollama_request', side_effect=urllib.error.URLError('offline')), \
             patch('urllib.request.urlopen') as cloud:
            self.assertFalse(assistant_status()['ready'])
            with self.assertRaises(ValueError):
                Handler.assistant(None, facts)
            cloud.assert_not_called()

    def test_scope_and_provider_validated_on_server(self):
        token = store_result(self.result)
        with patch.object(Handler,'assistant',return_value={'text':'mock'}) as assistant:
            payload = {'session':token,'scope':'investigation','index':0,'consent':True,
                       'provider':'ollama','transactions':[{'risk_score':999}]}
            code,_ = request('/assistant',payload)
            self.assertEqual(code,200)
            self.assertEqual(assistant.call_args.args[0],scoped_assistant_facts(self.result,payload))
            self.assertEqual(request('/assistant',dict(payload,index=999))[0],400)
            self.assertEqual(request('/assistant',dict(payload,provider='openai'))[0],400)
            self.assertEqual(request('/assistant',dict(payload,scope='transaction',id='missing'))[0],400)

    def test_cloud_model_name_rejected(self):
        with patch.dict('os.environ',{'OLLAMA_MODEL':'qwen3:cloud'}), patch('app.ollama_request') as local:
            self.assertFalse(assistant_status()['ready'])
            local.assert_not_called()

    def test_missing_or_installed_model(self):
        with patch('app.ollama_request',return_value={'models':[]}):
            self.assertEqual(assistant_status()['reason'],'model_missing')
        with patch('app.ollama_request',return_value={'models':[{'name':MODEL}]}):
            self.assertTrue(assistant_status()['ready'])

    def test_chat_context_mentions_and_grounding(self):
        account=next(iter(self.result['accounts']))
        payload={'scope':'account','account':account,'question':'Сравни @S004 и S005.',
                 'mentions':[{'kind':'account','id':account}],'risk_score':999}
        question,facts,refs=chat_context(self.result,payload)
        encoded=json.dumps({'question':question,'facts':facts},ensure_ascii=False)
        self.assertNotIn('S004',encoded)
        self.assertNotIn('S005',encoded)
        self.assertNotIn(account,encoded)
        self.assertNotIn('999',question)
        self.assertLessEqual(len(facts['transactions']),10)
        self.assertEqual(facts['dataset_summary']['transactions'],10)
        self.assertIn({'kind':'transaction','id':'S004'},refs.values())
        self.assertIn({'kind':'transaction','id':'S005'},refs.values())
        original={r['transaction_id']:r['risk_score'] for r in self.result['rows']}
        for row in facts['transactions']:
            self.assertEqual(row['risk_score'],original[refs[row['id']]['id']])
        with self.assertRaises(ValueError):
            chat_context(self.result,dict(payload,question='Что означает @MISSING?'))
        with self.assertRaises(ValueError):
            chat_context(self.result,dict(payload,mentions=[{'kind':'transaction','id':'MISSING'}]))

    def test_chat_followup_and_clear(self):
        token=store_result(self.result)
        account=next(iter(self.result['accounts']))
        payload={'session':token,'thread':'thread-example','account':account,
                 'question':'Объясни @S004','mentions':[{'kind':'transaction','id':'S004'}],
                 'consent':True,'provider':'ollama'}
        with patch('app.ollama_request',side_effect=[
            {'models':[{'name':MODEL}]},{'message':{'content':'Черновик E4'}},
            {'models':[{'name':MODEL}]},{'message':{'content':'Уточнение E4'}}]) as local:
            code,answer=request('/chat',payload)
            self.assertEqual(code,200)
            self.assertEqual(answer['refs']['E4']['id'],'S004')
            code,answer=request('/chat',dict(payload,question='А что проверить?'))
            self.assertEqual(code,200)
            model_payload=local.call_args.args[1]
            context=json.loads(model_payload['messages'][1]['content'])
            self.assertEqual(context['previous_drafts'][0]['draft'],'Черновик E4')
            self.assertNotIn('S004',json.dumps(model_payload))
            self.assertIn('dataset_summary',context['facts'])
        self.assertEqual(request('/chat-clear',{'session':token,'thread':payload['thread']})[0],200)
        with LOCK:self.assertNotIn((token,payload['thread']),CHAT_THREADS)
        self.assertEqual(request('/clear',{'session':token})[0],200)

    def test_chat_cloud_refused(self):
        token=store_result(self.result)
        payload={'session':token,'thread':'thread-example','account':next(iter(self.result['accounts'])),
                 'question':'Объясни риск','consent':True,'provider':'openai'}
        with patch.dict('os.environ',{'TRACE_LLM_PROVIDER':'openai'}),patch('urllib.request.urlopen') as cloud:
            self.assertEqual(request('/chat',payload)[0],400)
            cloud.assert_not_called()

if __name__=='__main__': unittest.main()
