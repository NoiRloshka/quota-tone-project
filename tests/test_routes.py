import unittest
from analysis_engine import analyse, REQUIRED

def run(events):
    lines=[','.join(REQUIRED)]
    for key,minute,a,b,amount in events:
        lines.append(f'{key},2026-02-01 {minute//60:02d}:{minute%60:02d}:00,{a},{b},{amount},web,Demo,501')
    return analyse('\n'.join(lines))

class Routes(unittest.TestCase):
    def test_path_and_shuffle(self):
        events=[('a',1,'A','B',100000),('b',25,'B','C',97000),('c',70,'C','D',94000)]
        result=run(events)
        self.assertEqual(result,run(reversed(events)))
        self.assertEqual(result['routes'][0]['transactions'],['a','b','c'])
        self.assertTrue(all(x['risk_score']>=70 for x in result['rows']))
    def test_branch(self):
        d=run([('a',1,'A','B',100),('b',3,'B','C',99),('c',5,'B','D',98)])
        self.assertEqual(len(d['routes']),2)
        self.assertEqual(d['stats']['high'],0)
    def test_refund_and_simultaneous(self):
        d=run([('a',1,'A','B',100),('b',1,'B','C',100),('c',5,'B','A',100)])
        self.assertFalse(d['routes'])
        self.assertEqual(d['stats']['high'],0)
    def test_repeat(self):
        self.assertEqual(run([(i,i*65,'A','B',49750) for i in range(4)])['stats']['high'],4)
        self.assertEqual(run([(i,i*65,'A',str(i),49750) for i in range(4)])['stats']['high'],0)
    def test_circle(self):
        d=run([('a',1,'A','B',100),('b',2,'B','C',99),('c',3,'C','A',98)])
        self.assertEqual(len(d['routes']),1)
        self.assertEqual(d['stats']['high'],3)
