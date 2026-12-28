import csv
import io
import unittest
from datetime import datetime, timedelta

from analysis_engine import REQUIRED, analyse
from app import assistant_facts
from scenario_lab import simulate


def events(rows):
    f = io.StringIO()
    writer = csv.writer(f)
    writer.writerow(REQUIRED)
    for i, (minute, sender, receiver, amount) in enumerate(rows):
        time = datetime(2026, 1, 1) + timedelta(minutes=minute)
        writer.writerow([f'row{i}',time,sender,receiver,amount,'mobile','Demo',300])
    return f.getvalue()


def fan():
    return [(720+i,'A',via,1000) for i,via in enumerate('BCD')] + [
        (740+i,via,'E',980) for i,via in enumerate('BCD')]


class Patterns(unittest.TestCase):
    def test_independent_branches(self):
        source = events(fan())
        result = analyse(source)
        self.assertEqual(result['stats']['high'],6)
        self.assertEqual(analyse(source, extended=False)['stats']['high'],0)
        case, = result['episodes']
        self.assertEqual(case['kind'],'reunion')
        self.assertEqual(len(case['transactions']),6)
        self.assertEqual(case['roles']['B'],'Посредник')
        self.assertTrue(all(r['signals'][0]['evidence']==case['transactions'] for r in result['rows']))
        facts = assistant_facts(result,'A')
        self.assertTrue(all(x['episode']=='reunion' for x in facts['transactions']))

    def test_two_branches_or_different_recipients(self):
        rows = fan()
        for variant in (rows[:-1], rows[:-1]+[(744,'D','X',980)],
                        rows[:-1]+[(900,'D','E',980)]):
            self.assertFalse(analyse(events(variant))['episodes'])

    def test_pool_needs_new_recipient_and_matching_amount(self):
        batch = [(i*30,str(i),'P',1000) for i in range(6)]
        last = (181,'P','Z',5800)
        result = analyse(events(batch+[last]))
        self.assertEqual(result['stats']['high'],7)
        self.assertEqual(result['episodes'][0]['kind'],'pool')
        for tail in ([(181,'P','1',5800)],[(181,'P','Z',8000)],
                     [(171,'P','X',500),last],[(3500,'P','Z',5800)]):
            self.assertFalse(analyse(events(batch+tail))['episodes'])

    def test_night_requires_distinct_receivers(self):
        def run(start,interval,destinations):
            return analyse(events([(start+i*interval,'A',dest,15000) for i,dest in enumerate(destinations)]))
        self.assertEqual(run(60,5,'BCDE')['stats']['high'],4)
        for args in [(60,5,'BBBB'),(60,10,'BCDE'),(720,4,'BCDEFGHIJKLM'),(60,1,'BCD')]:
            self.assertFalse(run(*args)['episodes'])

    def test_round_threshold_separates_pairs(self):
        for amount in (99000,499500):
            repeated = [(i*45,'A','B',amount) for i in range(4)]
            self.assertEqual(analyse(events(repeated))['stats']['high'],4)
            self.assertEqual(analyse(events(repeated[:-1]+[(135,'A','C',amount)]))['stats']['high'],0)
        self.assertFalse(analyse(events([(i*45,'A','B',100000) for i in range(4)]))['episodes'])

    def test_disjoint_lab_and_stability(self):
        ids,accounts,times=set(),set(),set()
        for prefix in ('train','val','test'):
            raw,labels,tags=simulate(777,prefix,30)
            self.assertEqual((raw,labels,tags),simulate(777,prefix,30))
            records=list(csv.DictReader(io.StringIO(raw)))
            new={r[k] for r in records for k in ('sender_account','receiver_account')}
            years={r['timestamp'][:4] for r in records}
            self.assertFalse(ids.intersection(tags) or accounts & new or times & years)
            ids.update(tags)
            accounts.update(new)
            times.update(years)
            self.assertEqual(len(records),len(tags))
            self.assertEqual(set(tags),{r['transaction_id'] for r in csv.DictReader(io.StringIO(labels))})
