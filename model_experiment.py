"""Reproducible CPU-only supervised challenger. Never uses the event CSV or hidden labels.

This experiment is deliberately separate from the submission scorer. The
synthetic labels describe scenarios, not proven financial crime.
"""
import csv
import io
import json
import math
import random
from datetime import datetime, timedelta
from pathlib import Path

from analysis_engine import REQUIRED, analyse
from extras import metrics
from scenario_lab import simulate

FEATURES = ('size', 'burst', 'sources', 'age', 'repeat', 'flow', 'model',
            'history', 'novelty', 'route_length', 'account_in', 'account_out')
KINDS = FEATURES[:7]


def synthetic(seed, prefix, groups, shift=False):
    """Distinct accounts, transaction IDs, time windows and random seeds by split."""
    rng = random.Random(seed)
    raw, target = io.StringIO(), io.StringIO()
    writer, labels = csv.writer(raw), csv.writer(target)
    writer.writerow(REQUIRED)
    labels.writerow(('transaction_id', 'label'))
    epoch = datetime(2024 if prefix == 'train' else 2025 if prefix == 'val' else 2026, 1, 1)
    for n in range(groups):
        # Legitimate and suspicious paths deliberately overlap. No deterministic
        # ID/city/age shortcut and no use of the official dataset.
        scenario = rng.randrange(8)
        acc = f'{prefix}_{n}_'
        now = epoch + timedelta(days=n)
        value = rng.randint(20_000, 450_000)
        paths = ('AB', 'ABA', 'ABACAD', 'ABCD', 'ABCDE', 'ABCD', 'AAAA', 'ABABABAB')
        path = paths[scenario]
        label = int(scenario in (4, 5, 7))
        if scenario in (3, 4) and rng.random() < .35:
            label = 1-label  # Identical structure can have different intent.
        for i, (a, b) in enumerate(zip(path, path[1:])):
            key = f'{acc}{i}'
            amt = rng.randint(49000,49999) if scenario == 7 else value
            writer.writerow((key, now.strftime('%Y-%m-%d %H:%M:%S'), acc+a, acc+b,
                             amt, rng.choice(('mobile','web','branch')), 'Synthetic', rng.randint(10,1000)))
            labels.writerow((key,label))
            slow = scenario == 5 or (shift and scenario in (3,4) and rng.random() < .55)
            now += timedelta(minutes=rng.randint(66,120) if slow else rng.randint(4,35))
            if scenario in (3,4,5):
                value = round(value*rng.uniform(.85,1.03 if shift else .99))
    return raw.getvalue(), target.getvalue()


def prepare(seed, prefix, groups, shift=False):
    text, labels = synthetic(seed, prefix, groups, shift)
    return from_csv(text, labels)


def from_csv(text, labels, *, extended=True):
    result = analyse(text, extended=extended)
    route_lengths = {}
    for route in result['routes']:
        for key in route['transactions']:
            route_lengths[key] = max(route_lengths.get(key,0),len(route['transactions']))
    rows = result['rows']
    target = {r['transaction_id']:int(r['label']) for r in csv.DictReader(io.StringIO(labels))}
    features = []
    for row in rows:
        parts = {s['kind']:s['points'] for s in row['signals']}
        account = result['accounts'][row['sender_account']]
        features.append([parts.get(k,0)/100 for k in KINDS]+[
            math.log1p(row['history_count']), row['ml_percentile']/100,
            math.log1p(route_lengths.get(row['transaction_id'],0)),
            math.log1p(account['incoming']), math.log1p(account['outgoing'])])
    return rows, features, [target[r['transaction_id']] for r in rows], labels


def sigmoid(x):
    return 1/(1+math.exp(-max(-40,min(40,x))))


def train(xs, ys, steps=500, rate=.2, l2=.02):
    """Full-batch logistic regression with train-only standardization."""
    n, d = len(xs), len(xs[0])
    mean = [sum(row[j] for row in xs)/n for j in range(d)]
    scale = [max(1e-6, math.sqrt(sum((row[j]-mean[j])**2 for row in xs)/n)) for j in range(d)]
    norm = [[(v-m)/s for v,m,s in zip(row,mean,scale)] for row in xs]
    weights, bias = [0.0]*d, 0.0
    for _ in range(steps):
        gradients, offset = [0.0]*d, 0.0
        for row,y in zip(norm,ys):
            err = sigmoid(bias+sum(a*b for a,b in zip(row,weights)))-y
            offset += err
            for j,v in enumerate(row): gradients[j] += err*v
        weights = [w-rate*(g/n+l2*w) for w,g in zip(weights,gradients)]
        bias -= rate*offset/n
    return dict(features=FEATURES,mean=mean,scale=scale,weights=weights,bias=bias)


def predict(model, row):
    return sigmoid(model['bias']+sum((v-m)/s*w for v,m,s,w in zip(row,model['mean'],model['scale'],model['weights'])))


def score_predictions(split, model=None, threshold=.5):
    rows, xs, _, labels = split
    predictions = rows if model is None else [dict(transaction_id=r['transaction_id'],
        risk_score=70 if predict(model,x)>=threshold else 0) for r,x in zip(rows,xs)]
    return metrics(predictions,labels)


def experiment():
    train_csv, train_labels, _ = simulate(410, 'train', 420)
    val_csv, val_labels, _ = simulate(520, 'val', 160)
    training = from_csv(train_csv, train_labels)
    validation = from_csv(val_csv, val_labels)
    model = train(training[1], training[2])
    threshold = max((i/20 for i in range(2,19)),
                    key=lambda t:(score_predictions(validation,model,t)['f1'] or 0,t))
    model['threshold'] = threshold
    test_csv, test_labels, tags = simulate(630, 'test', 300, shift=True)
    test = from_csv(test_csv, test_labels)
    prior = from_csv(test_csv, test_labels, extended=False)
    breakdown = {}
    for kind in sorted(set(tags.values())):
        keys = {k for k,v in tags.items() if v == kind}
        subset = 'transaction_id,label\n'+''.join(
            f"{r['transaction_id']},{truth}\n" for r,truth in zip(test[0],test[2])
            if r['transaction_id'] in keys)
        breakdown[kind] = {name: metrics(split[0],subset) for name,split in
                           [('v3',prior),('current',test)]}
    report={'data':'Synthetic scenarios only. Labels represent simulated intent.',
            'train_rows':len(training[0]),'validation_rows':len(validation[0]),
            'test_rows':len(test[0]),'test_shift':'longer delays and wider amount ratios',
            'algorithm':'L2 logistic regression, CPU, train-only feature scaling',
            'threshold':threshold, 'test_v3':score_predictions(prior),
            'validation_baseline':score_predictions(validation),
            'validation_challenger':score_predictions(validation,model,threshold),
            'test_baseline':score_predictions(test),
            'test_challenger':score_predictions(test,model,threshold),
            'by_scenario':breakdown,
            'deployment':'research only: intent labels are synthetic'}
    return model,report


if __name__=='__main__':
    model,report=experiment()
    output=Path(__file__).resolve().parent
    (output/'challenger_model.json').write_text(json.dumps(model,indent=2),encoding='utf-8')
    (output/'model_evaluation.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(report,indent=2))
