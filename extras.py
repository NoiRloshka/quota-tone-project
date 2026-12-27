"""Optional, transparent tools for an analyst using fictional data only."""
import csv, io, math
from collections import defaultdict
from datetime import datetime

def communities(rows):
    """Deterministic modularity local moving on an undirected weighted transaction graph.

    A community is a graph partition, not evidence of coordination. This is a
    single-level greedy modularity heuristic, not the full Louvain algorithm.
    """
    graph=defaultdict(lambda:defaultdict(int))
    for r in rows:
        a,b=r['sender_account'],r['receiver_account']
        graph[a]; graph[b]
        if a!=b: graph[a][b]+=1; graph[b][a]+=1
    degree={n:sum(neighbors.values()) for n,neighbors in graph.items()}; total=sum(degree.values())
    membership={n:n for n in graph}; totals=dict(degree)
    if total:
        for _ in range(30):
            moved=False
            for n in sorted(graph):
                current=membership[n]; weight=degree[n]; weights=defaultdict(int)
                for neighbor,count in graph[n].items(): weights[membership[neighbor]]+=count
                totals[current]-=weight
                baseline=weights[current] - weight*totals[current]/total
                best=current; bestgain=baseline
                for candidate in sorted(weights):
                    gain=weights[candidate]-weight*totals[candidate]/total
                    if gain>bestgain+1e-12: best,bestgain=candidate,gain
                totals[best]=totals.get(best,0)+weight; membership[n]=best
                if best!=current: moved=True
            if not moved: break
    groups=defaultdict(list)
    for n,group in membership.items(): groups[group].append(n)
    ordered=sorted((sorted(g) for g in groups.values()),key=lambda g:(-len(g),g[0]))
    return [{'id':i+1,'accounts':g,'size':len(g)} for i,g in enumerate(ordered)]

def find_chains(rows):
    """Time-ordered pair of transfers through the same intermediary, comparable amounts."""
    incoming=defaultdict(list); outgoing=defaultdict(list)
    for r in rows: incoming[r['receiver_account']].append(r); outgoing[r['sender_account']].append(r)
    chains=[]
    for account, before in incoming.items():
        for a in before:
            ta=datetime.strptime(a['timestamp'],'%Y-%m-%d %H:%M:%S')
            for b in outgoing[account]:
                seconds=(datetime.strptime(b['timestamp'],'%Y-%m-%d %H:%M:%S')-ta).total_seconds()
                if not 0 <= seconds <= 3600 or b['receiver_account']==a['sender_account']: continue
                if not .7*a['amount']<=b['amount']<=1.1*a['amount']: continue
                chains.append({'account':account,'accounts':[a['sender_account'],account,b['receiver_account']], 'transactions':[a['transaction_id'],b['transaction_id']],'amounts':[a['amount'],b['amount']],'minutes':round(seconds/60,1),'score':max(a['risk_score'],b['risk_score'])})
    return sorted(chains,key=lambda c:(-c['score'],c['minutes'],c['transactions']))[:300]

def parse_crypto(text, accounts):
    required=['timestamp','from_type','from_id','to_type','to_id','amount','asset']
    rd=csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    missing=[k for k in required if k not in (rd.fieldnames or [])]
    if missing: raise ValueError('Не хватает колонок: '+', '.join(missing))
    rows=[]
    for i,raw in enumerate(rd,2):
        if not any(raw.values()):continue
        try:
            r={k:(raw.get(k) or '').strip() for k in required}
            datetime.strptime(r['timestamp'],'%Y-%m-%d %H:%M:%S')
            if r['from_type'] not in ('bank','wallet') or r['to_type'] not in ('bank','wallet'): raise ValueError('тип должен быть bank или wallet')
            if not r['from_id'] or not r['to_id'] or not r['asset']: raise ValueError('пустой идентификатор или актив')
            for side in ('from','to'):
                if r[side+'_type']=='bank' and r[side+'_id'] not in accounts: raise ValueError('банковский счёт отсутствует в загруженном файле')
            r['amount']=float(r['amount'])
            if not math.isfinite(r['amount']) or r['amount']<=0: raise ValueError('сумма должна быть положительной')
            rows.append(r)
        except (ValueError,TypeError) as e: raise ValueError('Строка %d: %s'%(i,e))
    if not rows: raise ValueError('Нет переводов')
    if len(rows)>5000: raise ValueError('Не более 5000 записей')
    return rows

def metrics(rows, text):
    """Labels are supplied independently: transaction_id,label; labels 0 or 1."""
    rd=csv.DictReader(io.StringIO(text.lstrip('\ufeff')))
    if not {'transaction_id','label'}.issubset(rd.fieldnames or []): raise ValueError('Нужны колонки transaction_id,label')
    labels={}
    for i,r in enumerate(rd,2):
        key=(r.get('transaction_id') or '').strip(); value=(r.get('label') or '').strip()
        if not key or value not in ('0','1') or key in labels: raise ValueError('Строка %d: нужен уникальный ID и label 0 или 1'%i)
        labels[key]=int(value)
    predictions={r['transaction_id']:r['risk_score']>=70 for r in rows}
    unknown=set(labels)-set(predictions)
    if unknown: raise ValueError('Метки содержат отсутствующие в операциях ID: '+', '.join(sorted(unknown)[:3]))
    if not labels: raise ValueError('Нет меток')
    tp=sum(labels[k]==1 and predictions[k] for k in labels); fp=sum(labels[k]==0 and predictions[k] for k in labels)
    fn=sum(labels[k]==1 and not predictions[k] for k in labels); tn=sum(labels[k]==0 and not predictions[k] for k in labels)
    return {'tp':tp,'fp':fp,'fn':fn,'tn':tn,'precision':tp/(tp+fp) if tp+fp else None,'recall':tp/(tp+fn) if tp+fn else None,'labeled':len(labels),'total':len(rows)}
