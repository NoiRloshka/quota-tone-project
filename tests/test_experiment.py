import csv
import io
import unittest
from model_experiment import synthetic, train, predict, prepare, score_predictions

class Experiment(unittest.TestCase):
    def test_disjoint_accounts_and_ids(self):
        sets=[]
        for seed, name in [(1,'train'),(2,'val'),(3,'test')]:
            data, labels=synthetic(seed,name,12)
            rows=list(csv.DictReader(io.StringIO(data)))
            accounts={r[k] for r in rows for k in ('sender_account','receiver_account')}
            ids={r['transaction_id'] for r in rows}
            self.assertEqual(ids,{r['transaction_id'] for r in csv.DictReader(io.StringIO(labels))})
            sets.append(accounts|ids)
        self.assertFalse(sets[0]&sets[1] or sets[0]&sets[2] or sets[1]&sets[2])

    def test_train_separation_and_determinism(self):
        a=prepare(7,'train',18)
        b=prepare(8,'test',18,shift=True)
        model=train(a[1],a[2],steps=30)
        self.assertEqual(model,train(a[1],a[2],steps=30))
        self.assertTrue(all(0<=predict(model,row)<=1 for row in b[1]))
        self.assertEqual(score_predictions(b,model)['labeled'],len(b[0]))
