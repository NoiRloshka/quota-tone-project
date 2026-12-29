import csv, io, pathlib, unittest, json
from unittest.mock import patch
from app import Handler
from analysis_engine import analyse, parse_csv
from extras import metrics, parse_crypto
ROOT=pathlib.Path(__file__).resolve().parents[1]
class CoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text=(ROOT/'examples/transactions_synthetic.csv').read_text(); cls.result=analyse(cls.text)
    def test_input_and_stable_output(self):
        a=self.result; b=analyse(self.text)
        self.assertEqual(len(a['rows']),10)
        self.assertEqual([x['risk_score'] for x in a['rows']],[x['risk_score'] for x in b['rows']])
        self.assertTrue(all(0<=x['risk_score']<=100 and x['reasons'] for x in a['rows']))
        with self.assertRaises(ValueError): parse_csv('wrong,columns\n1,2')
    def test_chains_and_communities(self):
        chains=self.result['chains']
        self.assertTrue(any(x['transactions']==['S004','S005'] for x in chains))
        accounts=set(self.result['accounts']); assigned=[x for c in self.result['communities'] for x in c['accounts']]
        self.assertEqual(set(assigned),accounts); self.assertEqual(len(assigned),len(accounts))
    def test_assistant_sends_only_anonymous_computed_fields(self):
        response=io.BytesIO(json.dumps({'output':[{'type':'message','content':[{'type':'output_text','text':'Проверьте E1'}]}]}).encode())
        payload={'account_score':70,'incoming':2,'outgoing':1,'chain_count':1,'transactions':[{'transaction_id':'PRIVATE_ID','risk_score':70,'amount':5000,'ml_percentile':90,'signal_transit':True,'sender_account':'PRIVATE_ACCOUNT'}]}
        with patch.dict('os.environ',{'TRACE_LLM_PROVIDER':'openai','OPENAI_API_KEY':'test','OPENAI_MODEL':'test-model'}), patch('urllib.request.urlopen',return_value=response) as request:
            result=Handler.assistant(None,payload)
            body=request.call_args.args[0].data.decode()
        self.assertNotIn('PRIVATE_ID',body); self.assertNotIn('PRIVATE_ACCOUNT',body)
        self.assertIn('E1',body); self.assertEqual(result['alias_map']['E1'],'PRIVATE_ID')
    def test_metrics_and_crypto(self):
        labels=(ROOT/'examples/labels_synthetic.csv').read_text(); m=metrics(self.result['rows'],labels)
        self.assertEqual(m['tp']+m['fp']+m['fn']+m['tn'],10)
        self.assertEqual(m['tp']+m['fn'],3)
        links=parse_crypto((ROOT/'examples/crypto_synthetic.csv').read_text(),set(self.result['accounts']))
        self.assertEqual(len(links),2)
        with self.assertRaises(ValueError): parse_crypto((ROOT/'examples/crypto_synthetic.csv').read_text(),set())
        with self.assertRaises(ValueError): metrics(self.result['rows'],'transaction_id,label\nUNKNOWN,1\n')
if __name__=='__main__':unittest.main()
