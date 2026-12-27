"""Explainable, exploratory analysis of fictional transaction data."""
import csv, io, math, random
from extras import communities, find_chains
from collections import defaultdict
from datetime import datetime, timedelta

REQUIRED = ['transaction_id','timestamp','sender_account','receiver_account','amount','channel','city','sender_account_age_days']

def parse_csv(text):
    reader = csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    missing = [x for x in REQUIRED if x not in (reader.fieldnames or [])]
    if missing: raise ValueError('Отсутствуют обязательные колонки: ' + ', '.join(missing))
    rows, ids = [], set()
    for i, raw in enumerate(reader, 2):
        if not any(raw.values()): continue
        try:
            row = {key: (raw.get(key) or '').strip() for key in REQUIRED}
            if not all(row[k] for k in ('transaction_id','timestamp','sender_account','receiver_account')): raise ValueError('пустое обязательное поле')
            if row['transaction_id'] in ids: raise ValueError('повтор идентификатора')
            row['amount'] = float(row['amount'])
            if not math.isfinite(row['amount']) or row['amount'] <= 0: raise ValueError('сумма должна быть положительной')
            row['sender_account_age_days'] = int(row['sender_account_age_days'])
            if row['sender_account_age_days'] < 0: raise ValueError('возраст счёта меньше нуля')
            row['_dt'] = datetime.strptime(row['timestamp'], '%Y-%m-%d %H:%M:%S')
            ids.add(row['transaction_id']); rows.append(row)
        except (ValueError, TypeError) as exc: raise ValueError('Строка %s: %s' % (i, exc))
    if not rows: raise ValueError('Файл не содержит операций')
    if len(rows) > 10000: raise ValueError('Для прототипа разрешено не более 10 000 операций')
    return sorted(rows, key=lambda r:r['_dt'])

def c_factor(n):
    if n <= 1: return 0.0
    if n == 2: return 1.0
    return 2 * (math.log(n - 1) + 0.5772156649) - 2 * (n - 1) / n

def isolation_scores(features, seed=42, trees=60, sample=128):
    """Isolation forest trained in memory; scores indicate relative novelty, not fraud probability."""
    rng = random.Random(seed); n = len(features); size = min(sample,n)
    if size < 2: return [0.0] * n
    maxdepth = math.ceil(math.log2(size))
    def build(indices, depth):
        if depth >= maxdepth or len(indices) <= 1: return (len(indices),)
        valid = []
        for j in range(len(features[0])):
            vals = [features[i][j] for i in indices]; lo, hi = min(vals), max(vals)
            if hi > lo: valid.append((j,lo,hi))
        if not valid: return (len(indices),)
        j,lo,hi = rng.choice(valid); split = rng.uniform(lo,hi)
        left = [i for i in indices if features[i][j] < split]; right = [i for i in indices if features[i][j] >= split]
        return (j,split,build(left,depth+1),build(right,depth+1))
    def path(tree, row, depth=0):
        if len(tree)==1: return depth+c_factor(tree[0])
        return path(tree[2] if row[tree[0]] < tree[1] else tree[3], row, depth+1)
    forest=[build(rng.sample(range(n),size),0) for _ in range(trees)]
    return [2 ** (-sum(path(t,row) for t in forest)/trees/c_factor(size)) for row in features]

def analyse(text):
    rows=parse_csv(text); incoming=defaultdict(list); outgoing=defaultdict(list); pair=defaultdict(list)
    for r in rows:
        incoming[r['receiver_account']].append(r); outgoing[r['sender_account']].append(r); pair[(r['sender_account'],r['receiver_account'])].append(r)
    features=[]; reasons=[]; base=[]
    for r in rows:
        a=r['sender_account']; b=r['receiver_account']; t=r['_dt']; amt=r['amount']; why=[]; points=0
        history=[x['amount'] for x in outgoing[a] if x['_dt'] < t]
        history.sort(); median=history[len(history)//2] if history else None
        ratio=amt/median if median else 1
        if len(history)>=3 and ratio>=5: points+=24; why.append(('Сумма в %.1f раза выше предыдущей медианы отправителя'%ratio,24))
        recent=[x for x in outgoing[a] if t-timedelta(minutes=30)<=x['_dt']<=t]
        if len(recent)>=4: points+=22; why.append(('За 30 минут отправлено %d переводов'%len(recent),22))
        previous=[x for x in incoming[a] if timedelta(0)<=t-x['_dt']<=timedelta(hours=1) and x['transaction_id']!=r['transaction_id']]
        matching=[x for x in previous if 0.7*x['amount']<=amt<=1.1*x['amount']]
        if matching: points+=55; why.append(('Перевод сопоставим с поступлением за последний час (%s)'%matching[-1]['transaction_id'],55))
        sources={x['sender_account'] for x in incoming[b] if t-timedelta(hours=24)<=x['_dt']<=t}
        if len(sources)>=4: points+=20; why.append(('Получатель получил переводы от %d счетов за 24 часа'%len(sources),20))
        if r['sender_account_age_days']<30 and amt>=50000: points+=15; why.append(('Счёту отправителя %d дней и сумма не менее 50 000 ₸'%r['sender_account_age_days'],15))
        # Cycle detection requires time-ordered A→B→C→A transfers.
        cycle=None
        for x in outgoing[b]:
            if x['receiver_account'] in (a,b) or a==b or not (t<=x['_dt']<=t+timedelta(hours=24)): continue
            for y in pair.get((x['receiver_account'],a),[]):
                if x['_dt']<=y['_dt']<=t+timedelta(hours=24) and min(amt,x['amount'],y['amount']) >= .7*max(amt,x['amount'],y['amount']): cycle=(x,y); break
            if cycle: break
        if cycle: points+=38; why.append(('Замкнутая цепочка за 24 часа: %s, %s, %s'%(r['transaction_id'],cycle[0]['transaction_id'],cycle[1]['transaction_id']),38))
        features.append([math.log1p(amt),t.hour,math.log1p(ratio),len(recent),len(sources),len(matching),math.log1p(r['sender_account_age_days'])]); base.append(points); reasons.append(why)
    ml=isolation_scores(features)
    # A relative percentile is not a probability. ML is supplementary and never the sole reason for high risk.
    order=sorted(range(len(rows)),key=lambda i:ml[i]); ranks=[0]*len(rows)
    for rank,i in enumerate(order): ranks[i]=rank/max(1,len(rows)-1)
    for i,r in enumerate(rows):
        extra=10 if ranks[i]>=.97 else 5 if ranks[i]>=.90 else 0
        score=min(100,base[i]+extra)
        if not reasons[i]: score=min(score,39)
        why=sorted(reasons[i],key=lambda x:-x[1])
        if extra: why.append(('Модель выделила операцию как необычную относительно других в файле',extra))
        r['risk_score']=score; r['risk_level']='Высокий' if score>=70 else 'Средний' if score>=40 else 'Низкий'
        r['reasons']=[x[0] for x in why[:3]] or ['Выраженные признаки риска по выбранным правилам не обнаружены']
        r['ml_percentile']=round(ranks[i]*100,1)
    accounts={}
    for acc in set(incoming)|set(outgoing):
        related=incoming[acc]+outgoing[acc]; top=max(related,key=lambda x:x['risk_score']); accounts[acc]={'id':acc,'risk_score':top['risk_score'],'reasons':['Максимальный риск связанной операции %s: %s'%(top['transaction_id'],top['reasons'][0])], 'incoming':len(incoming[acc]),'outgoing':len(outgoing[acc])}
    result=[]
    for r in rows: result.append({k:v for k,v in r.items() if k!='_dt'})
    return {'rows':result,'accounts':accounts,'chains':find_chains(result),'communities':communities(result),'stats':{'transactions':len(rows),'accounts':len(accounts),'amount':sum(r['amount'] for r in rows),'high':sum(r['risk_score']>=70 for r in rows)},'model':{'name':'Isolation Forest','trees':60,'sample_size':min(128,len(rows)),'description':'Обучение без разметки на загруженном файле; процентиль необычности не является вероятностью мошенничества.'}}
