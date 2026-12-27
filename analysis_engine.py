"""Explainable, exploratory analysis of fictional transaction data."""
import csv, io, math, random, statistics
from bisect import bisect_left, bisect_right
from extras import communities
from collections import defaultdict
from datetime import datetime, timedelta

REQUIRED = ['transaction_id','timestamp','sender_account','receiver_account','amount','channel','city','sender_account_age_days']

def parse_csv(text):
    reader = csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    if len(set(reader.fieldnames or [])) != len(reader.fieldnames or []): raise ValueError("Повтор названия колонки")
    missing = [x for x in REQUIRED if x not in (reader.fieldnames or [])]
    if missing: raise ValueError('Отсутствуют обязательные колонки: ' + ', '.join(missing))
    rows, ids = [], set()
    for i, raw in enumerate(reader, 2):
        if not any(raw.values()): continue
        try:
            if None in raw: raise ValueError('лишние поля')
            row = {key: (raw.get(key) or '').strip() for key in REQUIRED}
            if not all(row[k] for k in ('transaction_id','timestamp','sender_account','receiver_account')): raise ValueError('пустое обязательное поле')
            if row['transaction_id'] in ids: raise ValueError('повтор идентификатора')
            row['amount'] = float(row['amount'])
            if not 0.01 <= row['amount'] <= 1e15: raise ValueError('сумма должна быть положительной')
            row['sender_account_age_days'] = int(row['sender_account_age_days'])
            if row['sender_account_age_days'] < 0: raise ValueError('возраст счёта меньше нуля')
            row['_dt'] = datetime.strptime(row['timestamp'], '%Y-%m-%d %H:%M:%S')
            ids.add(row['transaction_id']); rows.append(row)
        except (ValueError, TypeError) as exc: raise ValueError('Строка %s: %s' % (i, exc))
    if not rows: raise ValueError('Файл не содержит операций')
    if len(rows) > 10000: raise ValueError('Для прототипа разрешено не более 10 000 операций')
    return sorted(rows, key=lambda r:(r['_dt'],r['transaction_id']))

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

def level(score):
    return 'Высокий' if score >= 70 else 'Средний' if score >= 40 else 'Низкий'


def routes_for(rows, outgoing):
    """Only merge unambiguous successive pairs. Keep splits as separate leads."""
    after, before = defaultdict(list), defaultdict(list)
    cycles = {}
    for i, r in enumerate(rows):
        a, b = r['sender_account'], r['receiver_account']
        if a == b:
            continue
        for j in outgoing[b]:
            x = rows[j]
            gap = (x['_dt'] - r['_dt']).total_seconds()
            if gap > 86400:
                break
            c = x['receiver_account']
            if gap <= 0 or c in (a, b):
                continue
            if gap <= 3600 and .7 <= x['amount']/r['amount'] <= 1.1:
                after[i].append(j)
                before[j].append(i)
                if len(before[j]) > 300:
                    raise ValueError('Слишком много совпадений. Выберите более короткий период.')
            if not .7 <= x['amount']/r['amount'] <= 1/.7:
                continue
            for k in outgoing[c]:
                y = rows[k]
                if (y['_dt']-r['_dt']).total_seconds() > 86400:
                    break
                if y['_dt'] <= x['_dt'] or y['receiver_account'] != a:
                    continue
                amounts = [u['amount'] for u in (r,x,y)]
                if min(amounts) >= .7*max(amounts):
                    cycles.setdefault(i,[i,j,k])
                    break
    paths = []
    for i, targets in after.items():
        if len(before[i]) == 1 and len(after[before[i][0]]) == 1:
            continue
        for j in targets:
            path = [i,j]
            while len(before[path[-1]]) == 1 and len(after.get(path[-1],[])) == 1:
                path.append(after[path[-1]][0])
            paths.append(path)
    return paths, list(cycles.values())


def analyse(text):
    rows = parse_csv(text)
    incoming, outgoing, pairs = defaultdict(list), defaultdict(list), defaultdict(list)
    signals = [dict() for _ in rows]
    for i,r in enumerate(rows):
        a,b = r['sender_account'],r['receiver_account']
        incoming[b].append(i)
        outgoing[a].append(i)
        pairs[a,b].append(i)

    def add(i, kind, value, reason):
        if value > signals[i].get(kind,{}).get('points',0):
            signals[i][kind] = dict(points=value, reason=reason, kind=kind)

    paths, cycles = routes_for(rows,outgoing)
    paths = [path for path in paths if path not in cycles]
    routes = []
    lengths = [0]*len(rows)
    for title, collection in [('Транзит',paths),('Возврат по кругу',cycles)]:
        for path in collection:
            seq = [rows[i] for i in path]
            ids = [x['transaction_id'] for x in seq]
            amounts = [x['amount'] for x in seq]
            seconds = int((seq[-1]['_dt']-seq[0]['_dt']).total_seconds())
            accounts = [seq[0]['sender_account']] + [x['receiver_account'] for x in seq]
            routes.append(dict(title=title, transactions=ids, amounts=amounts,
                               accounts=accounts, seconds=seconds))
            decreasing = all(.85 <= b/a < 1 for a,b in zip(amounts,amounts[1:]))
            for n,i in enumerate(path):
                lengths[i] = max(lengths[i],len(path))
                if title == 'Возврат по кругу':
                    tight = min(amounts) >= .95*max(amounts)
                    add(i,'flow',74 if tight else 38,
                        'Круг из трёх переводов за %d мин. Вернулось %.1f%% начальной суммы' %
                        (seconds//60,100*amounts[-1]/amounts[0]))
                elif len(path)>=3 and decreasing and len(set(accounts))==len(accounts):
                    add(i,'flow',70+min(10,4*(len(path)-3)),
                        'Сумма снижается на каждом шаге (%d переводов за %d мин)' %
                        (len(path),seconds//60))
                elif n:
                    add(i,'flow',55,'Перевод сопоставим с поступлением за последний час (%s)'%ids[n-1])

    features = []
    for i,r in enumerate(rows):
        a,b,t,amt = r['sender_account'],r['receiver_account'],r['_dt'],r['amount']
        history = [rows[j]['amount'] for j in outgoing[a] if rows[j]['_dt'] < t]
        ratio = amt/statistics.median(history) if len(history)>=3 else 1
        if ratio>=5:
            add(i,'size',24,'В %.1f раза больше медианы предыдущих переводов'%ratio)
        near = [j for j in outgoing[a] if 0 <= (t-rows[j]['_dt']).total_seconds() <= 1800]
        if len(near)>=4:
            add(i,'burst',22,'За 30 минут отправлено %d переводов'%len(near))
        sources = {rows[j]['sender_account'] for j in incoming[b]
                   if 0 <= (t-rows[j]['_dt']).total_seconds() <= 86400}
        if len(sources)>=4:
            add(i,'sources',20,'За сутки поступления от %d отправителей'%len(sources))
        if r['sender_account_age_days']<30 and amt>=50000:
            add(i,'age',8,'Счёту %d дн., сумма от 50 000 ₸'%r['sender_account_age_days'])
        repeat = [j for j in pairs[a,b] if 49000<=rows[j]['amount']<50000
                  and 0 <= (t-rows[j]['_dt']).total_seconds() <= 21600]
        if len(repeat)>=4 and i in repeat:
            for j in repeat:
                add(j,'repeat',min(85,70+3*(len(repeat)-4)),
                    '%d переводов одному получателю за 6 ч в диапазоне 49 000–49 999,99 ₸'%len(repeat))
        hour = 2*math.pi*(t.hour+t.minute/60)/24
        features.append([math.log1p(amt),math.sin(hour),math.cos(hour),math.log1p(ratio),
                         len(near),len(sources),lengths[i],len(repeat),
                         math.log1p(r['sender_account_age_days'])])
    ml = isolation_scores(features)
    ordered = sorted(ml)
    for i,r in enumerate(rows):
        rank = (bisect_left(ordered,ml[i])+bisect_right(ordered,ml[i])-1)/2/max(1,len(rows)-1)
        r['ml_percentile'] = round(rank*100,1)
        bonus = round(10*max(0,rank-.9)/.1) if len(rows)>=30 else 0
        if bonus:
            add(i,'model',bonus,'Isolation Forest, процентиль необычности %.1f'%(rank*100))
        parts = sorted(signals[i].values(),key=lambda x:-x['points'])
        score = min(100,sum(x['points'] for x in parts))
        r.update(risk_score=score,risk_level=level(score),signals=parts,
                 reasons=[x['reason'] for x in parts[:3]] or ['Сигналы риска не выявлены'])
        del r['_dt']
    scores = {r['transaction_id']:r['risk_score'] for r in rows}
    for route in routes:
        route['score'] = max(scores[k] for k in route['transactions'])
    routes.sort(key=lambda x:(-len(x['transactions']),-x['score'],x['seconds']))
    accounts = {}
    for acc in sorted(set(incoming)|set(outgoing)):
        top = max((rows[i] for i in incoming[acc]+outgoing[acc]),key=lambda x:x['risk_score'])
        accounts[acc] = dict(id=acc,risk_score=top['risk_score'],risk_level=top['risk_level'],
            reasons=['Максимум по операции %s. %s'%(top['transaction_id'],top['reasons'][0])],
            incoming=len(incoming[acc]),outgoing=len(outgoing[acc]))
    chains = []
    for path in paths:
        for i,j in zip(path,path[1:]):
            first,last = rows[i],rows[j]
            start,end = [datetime.fromisoformat(x['timestamp']) for x in (first,last)]
            chains.append(dict(account=first['receiver_account'],
                transactions=[first['transaction_id'],last['transaction_id']],
                accounts=[first['sender_account'],first['receiver_account'],last['receiver_account']],
                amounts=[first['amount'],last['amount']],minutes=round((end-start).total_seconds()/60,1),
                score=max(first['risk_score'],last['risk_score'])))
    return dict(rows=rows,accounts=accounts,routes=routes,chains=chains,
                communities=communities(rows),stats=dict(transactions=len(rows),accounts=len(accounts),
                amount=round(math.fsum(r['amount'] for r in rows),2),high=sum(v>=70 for v in scores.values())),
                model=dict(name='Isolation Forest',trees=60,sample_size=min(128,len(rows))))
