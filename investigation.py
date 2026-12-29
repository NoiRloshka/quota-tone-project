"""Deterministic, bounded evidence for a visual investigation and its assistant."""
from collections import Counter


def investigation_preview(result, limit=10):
    rows = result['rows']
    by_id = {r['transaction_id']: r for r in rows}
    high = [r for r in rows if r['risk_score'] >= 70]
    limit = min(10, max(1, limit))
    selected, accounts, cases = [], set(), []
    def add(r):
        if r['transaction_id'] in selected or len(selected) >= limit:
            return False
        endpoints = {r['sender_account'], r['receiver_account']}
        if len(accounts | endpoints) > 16:
            return False
        selected.append(r['transaction_id'])
        accounts.update(endpoints)
        return True
    candidates = []
    for c in result['routes'] + result.get('episodes', []):
        evidence = [by_id[i] for i in c['transactions'] if i in by_id]
        if evidence and max(r['risk_score'] for r in evidence) >= 70:
            candidates.append((c, evidence))
    candidates.sort(key=lambda item: (-sum(r['risk_score'] >= 70 for r in item[1]) / len(item[1]),
                                      -max(r['risk_score'] for r in item[1]),
                                      -min(6, len(item[1])), item[1][0]['transaction_id']))
    # Prefer complete, distinct connected evidence groups. A large case can
    # contribute a bounded sample only if it is the first group.
    remaining = candidates[:]
    while remaining and len(cases) < 3 and len(selected) < limit:
        remaining.sort(key=lambda item: (
            not any(r['sender_account'] in accounts or r['receiver_account'] in accounts for r in item[1]) if accounts else False,
            item[0]['title'] in {c['title'] for c in cases},
            len([r for r in item[1] if r['transaction_id'] not in selected]) > limit-len(selected)))
        case, evidence = remaining.pop(0)
        ids = [r['transaction_id'] for r in evidence]
        if len(cases) >= 3 or len(selected) >= limit:
            break
        if set(ids).issubset(selected):
            continue
        new = [r for r in evidence if r['transaction_id'] not in selected]
        if selected and len(new) > limit-len(selected) and not any(r['sender_account'] in accounts or r['receiver_account'] in accounts for r in new):
            continue
        # A bounded sample of an actual route. Never synthesize missing edges.
        for r in evidence:
            add(r)
        visible = [i for i in ids if i in selected]
        if len(visible) >= 2:
            cases.append({'title': case['title'], 'transactions': visible,
                          'operation_count': len(ids)})
    ranked = sorted(high or rows, key=lambda r: (not (r['sender_account'] in accounts or r['receiver_account'] in accounts), -r['risk_score'], r['timestamp'], r['transaction_id']))
    # For an ordinary file, do not clutter the graph with unrelated examples.
    target = limit if high else min(limit, 6)
    for r in ranked:
        if len(selected) >= target:
            break
        add(r)
    levels = Counter('high' if r['risk_score'] >= 70 else 'medium' if r['risk_score'] >= 40 else 'low' for r in rows)
    return {'transaction_ids': selected, 'cases': cases,
            'levels': {k: levels[k] for k in ('high','medium','low')},
            'high_amount': round(sum(r['amount'] for r in high), 2)}
