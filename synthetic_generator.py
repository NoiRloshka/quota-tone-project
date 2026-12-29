"""Generate fictional training/demo CSVs with separate scenario labels.

A label means the transaction belongs to an intentionally planted review
scenario, not a verified criminal act. The analysis engine never reads labels.
"""
import csv
import random
from datetime import datetime, timedelta
from pathlib import Path
from analysis_engine import REQUIRED

ROOT = Path(__file__).resolve().parent / 'examples' / 'spider'


def make_dataset(name, total, batches, seed, output=ROOT):
    rng = random.Random(seed)
    rows, labels = [], []
    start = datetime(2027, 1, 1, 8)
    prefix = name[:2].upper()
    def tx(a, b, value, stamp, scenario='ordinary', expected=0, age=365):
        id_ = f'{prefix}-T{len(rows)+1:05d}'
        rows.append([id_,stamp.strftime('%Y-%m-%d %H:%M:%S'),a,b,value,
                     rng.choice(['mobile','web','branch']),rng.choice(['Aktobe','Astana','Almaty']),age])
        labels.append((id_,expected,scenario))
    for batch in range(batches):
        # Independent fictional accounts per event, spaced across days.
        d = start + timedelta(days=batch*3)
        key = f'{prefix}-X{batch:03d}'
        chain = [key+'-OUT']+[key+'-R'+str(i) for i in range(1,5)]
        for i in range(4):
            tx(chain[i],chain[i+1],200000-i*4000,d+timedelta(hours=8,minutes=15+12*i),'transit',1)
        cycle = [key+'-C'+str(i) for i in range(3)]
        for i in range(3):
            tx(cycle[i],cycle[(i+1)%3],320000-i*4000,d+timedelta(hours=2,minutes=20*i),'cycle',1)
        for i in range(4):
            tx(key+'-S',key+'-D',49300+i*100,d+timedelta(hours=4,minutes=19*i),'repeat',1)
        incoming = [31000+1900*i for i in range(6)]
        for i, v in enumerate(incoming):
            tx(key+'-P'+str(i),key+'-POOL',v,d+timedelta(hours=5,minutes=19*i),'collection',1)
        tx(key+'-POOL',key+'-OUT',int(sum(incoming)*.96),d+timedelta(hours=8),'collection',1)
        for i in range(4):
            tx(key+'-N',key+'-N'+str(i),18000+i*5000,d.replace(hour=2)+timedelta(minutes=4*i),'night',1)
        # Similar patterns with a known fictional benign explanation.
        for i in range(4):
            tx(key+'-PAYROLL',key+'-EMP'+str(i),45000+i*2000,d+timedelta(hours=3,minutes=5*i),'legitimate_payroll',0)
    # Spread unrelated activity over many accounts and a wider time range.
    population = max(140, total//3)
    for i in range(total-len(rows)):
        a,b = rng.sample(range(population),2)
        moment = start+timedelta(days=rng.randrange(45),minutes=rng.randrange(60,600))
        tx(f'{prefix}-A{a:04d}',f'{prefix}-A{b:04d}',rng.randrange(1500,85000,100),moment,age=rng.randrange(90,1800))
    rows.sort(key=lambda r:(r[1],r[0]))
    output.mkdir(parents=True,exist_ok=True)
    with (output/(name+'.csv')).open('w',newline='',encoding='utf-8') as f:
        w=csv.writer(f);w.writerow(REQUIRED);w.writerows(rows)
    with (output/(name+'_labels.csv')).open('w',newline='',encoding='utf-8') as f:
        w=csv.writer(f);w.writerow(['transaction_id','label','scenario']);w.writerows(labels)


DATASETS = [('clean_demo',500,0,401),('investigation_demo',1500,10,402),('complex_network',5000,28,403)]

def ensure_datasets(output=ROOT, overwrite=False):
    for name,total,batches,seed in DATASETS:
        if overwrite or not (output/(name+'.csv')).is_file() or not (output/(name+'_labels.csv')).is_file():
            make_dataset(name,total,batches,seed,output)

if __name__ == '__main__':
    ensure_datasets(overwrite=True)
