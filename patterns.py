"""Time-bounded evidence for coordinated transfers. All indexes refer to sorted rows."""
from collections import defaultdict
from datetime import timedelta


def detect_patterns(rows, outgoing, incoming, paths, add):
    """Emit one linked episode per event. Never score an operation twice for the same signal."""
    episodes = []
    clock = [r['_dt'] for r in rows]
    ids = [r['transaction_id'] for r in rows]
    used = defaultdict(set)

    def emit(kind, title, reason, indexes, center, points, family, roles):
        keys = sorted(set(indexes))
        if used[kind].intersection(keys):
            return
        used[kind].update(keys)
        evidence = [ids[i] for i in keys]
        episodes.append(dict(kind=kind, title=title, reason=reason, center=center,
                             transactions=evidence, roles=roles, accounts=list(roles)))
        for i in keys:
            add(i, family, points, reason, evidence)

    # Split and reunion. Only unambiguous paths with two legs, three independent
    # intermediaries and one hour for the whole episode. No overlapping legs.
    candidates = defaultdict(list)
    for path in paths:
        if len(path) != 2:
            continue
        i, j = path
        a, b = rows[i], rows[j]
        if .85 <= b['amount']/a['amount'] <= 1.0:
            candidates[a['sender_account'], b['receiver_account']].append((i, j))
    for (source, sink), pairs in candidates.items():
        if source == sink:
            continue
        for start, (first, _) in enumerate(pairs):
            if first in used['reunion']:
                continue
            branches = {}
            for i, j in pairs[start:start+32]:
                if clock[i]-clock[first] > timedelta(hours=1):
                    break
                via = rows[i]['receiver_account']
                if clock[j]-clock[first] <= timedelta(hours=1) and via not in (source, sink):
                    branches.setdefault(via, (i, j))
            if len(branches) >= 3:
                legs = [p for pair in branches.values() for p in pair]
                reason = (f'За час переводы прошли через {len(branches)} разных посредников '
                          'от одного отправителя к одному получателю. На каждом пути сохранилось 85–100% суммы.')
                emit('reunion', 'Расхождение и сбор', reason, legs, source, 84, 'flow',
                     {source:'Отправитель', **dict.fromkeys(branches,'Посредник'), sink:'Получатель'})

    # The next outgoing transfer must match the entire preceding collection.
    # Reset after each outgoing transfer so the same deposits cannot be reused.
    for center, sent in outgoing.items():
        received = incoming.get(center, [])
        cursor = 0
        for j in sent:
            end = clock[j]
            batch = []
            while cursor < len(received) and clock[received[cursor]] < end:
                i = received[cursor]
                cursor += 1
                if end-clock[i] <= timedelta(hours=48) and rows[i]['sender_account'] != center:
                    batch.append(i)
            if not 6 <= len(batch) <= 64:
                continue
            sources = {rows[i]['sender_account'] for i in batch}
            dest = rows[j]['receiver_account']
            if len(sources) < 6 or dest in sources or dest == center:
                continue
            total = sum(round(rows[i]['amount']*100) for i in batch)
            value = round(rows[j]['amount']*100)
            if 90*total <= 100*value <= 102*total:
                reason = (f'За 48 ч на счёт поступили переводы от {len(sources)} отправителей. '
                          f'Следующий перевод другому получателю составил {100*value/total:.1f}% поступлений.')
                emit('pool', 'Сбор и перевод почти всей суммы', reason, batch+[j], center, 74, 'flow',
                     {center:'Сбор поступлений', dest:'Получатель', **dict.fromkeys(sorted(sources),'Отправитель')})

    # Require a burst with distinct recipients. A single night payment is insufficient.
    for source, sent in outgoing.items():
        nights = [i for i in sent if clock[i].hour < 6 and rows[i]['receiver_account'] != source]
        for start, i in enumerate(nights):
            if i in used['night']:
                continue
            batch = [k for k in nights[start:start+32] if clock[k]-clock[i] <= timedelta(minutes=20)]
            recipients = {rows[k]['receiver_account'] for k in batch}
            if len(recipients) >= 4 and len(batch) == len(recipients):
                reason = f'Ночью за 20 минут отправлено {len(batch)} переводов разным получателям.'
                emit('night', 'Ночная серия', reason, batch, source, 72, 'burst',
                     {source:'Отправитель', **dict.fromkeys(sorted(recipients),'Получатель')})

        # Extend the original 50k rule to larger round amounts, keeping the
        # same sender AND recipient constraint and a bounded window.
        buckets = defaultdict(list)
        for i in sent:
            r = rows[i]
            if r['receiver_account'] == source:
                continue
            for limit in (100000, 500000):
                if limit*.98 <= r['amount'] < limit:
                    buckets[limit, r['receiver_account']].append(i)
        for (limit, dest), indexes in buckets.items():
            for start, i in enumerate(indexes):
                if i in used['repeat']:
                    continue
                batch = [k for k in indexes[start:start+32] if clock[k]-clock[i] <= timedelta(hours=6)]
                if len(batch) >= 4:
                    reason = (f'{len(batch)} переводов одной паре за 6 ч. '
                              f'Каждая сумма в пределах 2% ниже {limit:,} ₸.').replace(',', ' ')
                    emit('repeat', 'Повтор близких сумм', reason, batch, source,
                         min(85, 70+3*(len(batch)-4)), 'repeat', {source:'Отправитель',dest:'Получатель'})
    return sorted(episodes, key=lambda e: (e['kind'], e['transactions'][0]))
