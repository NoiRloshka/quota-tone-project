import csv, io, pathlib, unittest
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
    def test_metrics_and_crypto(self):
        labels=(ROOT/'examples/labels_synthetic.csv').read_text(); m=metrics(self.result['rows'],labels)
        self.assertEqual(m['tp']+m['fp']+m['fn']+m['tn'],10)
        self.assertEqual(m['tp']+m['fn'],3)
        links=parse_crypto((ROOT/'examples/crypto_synthetic.csv').read_text(),set(self.result['accounts']))
        self.assertEqual(len(links),2)
        with self.assertRaises(ValueError): parse_crypto((ROOT/'examples/crypto_synthetic.csv').read_text(),set())
        with self.assertRaises(ValueError): metrics(self.result['rows'],'transaction_id,label\nUNKNOWN,1\n')
if __name__=='__main__':unittest.main()
