"""Independent scenario stress test. Illustrative labels, never jury truth."""
from analysis_engine import REQUIRED, analyse
from extras import metrics
import csv, io, random
from datetime import datetime, timedelta

def make_cases():
    rng = random.Random(125)
    output, labels = io.StringIO(), io.StringIO()
    w, lab = csv.writer(output), csv.writer(labels)
    w.writerow(REQUIRED)
    lab.writerow(['transaction_id','label'])
    for n in range(60):
        group = 'TEST%03d_'%n
        time = datetime(2026,1,1) + timedelta(days=n)
        amount = rng.randint(100,300)*1000
        # Normal refunds, payments, salary, legitimate relays; illicit relays and slow relays.
        paths = ['ABA','AB','ABACAD','ABCD','ABCDE','ABCD']
        mode = n%6
        path = paths[mode]
        for step,(a,b) in enumerate(zip(path,path[1:])):
            key = group+str(step)
            w.writerow([key,time,group+a,group+b,amount,'mobile','Demo',450])
            lab.writerow([key,int(mode in (4,5))])
            time += timedelta(minutes=rng.randint(68,90) if mode==5 else rng.randint(8,28))
            if mode>=3:
                amount = round(amount*rng.uniform(.93,.99))
    return output.getvalue(),labels.getvalue()

if __name__=='__main__':
    data,labels=make_cases()
    rows=analyse(data)['rows']
    variants={
        'Базовые правила': lambda r: min(100,sum(s['points'] for s in r['signals'] if s['kind'] not in ('model','flow'))),
        'Isolation Forest (верхние 10%)': lambda r: 70 if r['ml_percentile']>=90 else 0,
        'Правила и граф': lambda r: min(100,sum(s['points'] for s in r['signals'] if s['kind']!='model')),
        'Все признаки': lambda r: r['risk_score'],
    }
    for name, score in variants.items():
        result=metrics([dict(transaction_id=r['transaction_id'],risk_score=score(r)) for r in rows],labels)
        print(name, result)
