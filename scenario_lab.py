"""Independent, deterministic scenario simulator for Fraudlytics. Uses no case CSV."""
import csv
import io
import random
from datetime import datetime, timedelta

from analysis_engine import REQUIRED


def simulate(seed, prefix, groups, shift=False):
    rng = random.Random(seed)
    raw, target = io.StringIO(), io.StringIO()
    writer, labels = csv.writer(raw), csv.writer(target)
    writer.writerow(REQUIRED)
    labels.writerow(('transaction_id', 'label'))
    year = {'train': 2023, 'val': 2024, 'test': 2025}.get(prefix, 2026)
    kinds = ('payroll', 'shop', 'refund', 'night', 'repeat', 'reunion', 'pool',
             'relay', 'circle', 'split', 'slow', 'routine')
    tags = {}
    for n in range(groups):
        # All accounts within a scenario stay in one split. The amount scale and
        # delays vary. A minority of structurally identical events are legitimate.
        kind = rng.choice(kinds)
        positive = kind in ('night','repeat','reunion','pool','relay','circle','slow')
        if positive and rng.random() < .15:
            positive = False
        group = f'{prefix}{n}_'
        base = datetime(year, 1, 1, rng.randint(8, 15)) + timedelta(days=n//2)
        if kind == 'night':
            base = base.replace(hour=rng.randint(0, 4))
        value = rng.randrange(40_000, 950_000)
        length = rng.randint(4, 7)
        speed = rng.uniform(.8, 2.3 if shift else 1.3)
        ages = {}

        def send(a, b, amount, minute):
            key = f'{prefix}_{len(tags)}'
            stamp = base+timedelta(seconds=round(minute*60))
            age = ages.setdefault(a, rng.randint(5, 1600))
            writer.writerow([key, stamp, group+str(a), group+str(b), round(amount),
                             rng.choice(('web','mobile','card')), 'Demo', age])
            labels.writerow((key,int(positive)))
            tags[key] = kind

        if kind in ('payroll','night','routine'):
            delay = {'payroll': 2, 'night': 3, 'routine': 170}[kind]
            for i in range(length):
                send('A', i, value*rng.uniform(.4,1.3), i*delay*speed)
        elif kind == 'refund':
            send('A','B',value,0)
            send('B','A',value,40)
        elif kind == 'repeat':
            limit = rng.choice([50000,100000,500000])
            for i in range(length):
                send('A','B',limit*rng.uniform(.976 if shift else .985,.999), i*35*speed)
        elif kind in ('pool','shop'):
            total = 0
            for i in range(length+3):
                part = rng.randint(3000,58000)
                total += part
                send(i,'C',part,i*110*speed)
            share = rng.uniform(.84 if shift else .91,1) if kind == 'pool' else rng.uniform(.2,.85)
            send('C','D',total*share,(length+3)*110*speed)
        elif kind in ('reunion','split'):
            for i in range(length-1):
                part = value*rng.uniform(.3,.9)
                send('A',i,part,i*4*speed)
                send(i,'Z' if kind=='reunion' else 'Z'+str(i),part*rng.uniform(.83,.99),(i*4+19)*speed)
        else:
            path = 'ABCA' if kind == 'circle' else 'ABCDE'
            delay = 82 if kind == 'slow' else 22
            for i,(a,b) in enumerate(zip(path,path[1:])):
                send(a,b,value,i*speed*delay)
                value *= rng.uniform(.971,1) if kind=='circle' else rng.uniform(.87,.99)
    return raw.getvalue(), target.getvalue(), tags


def export_examples(directory, seed=911, groups=40):
    """Create paired demo files in a fresh folder, preserving any existing dataset."""
    from pathlib import Path
    if not 1 <= groups <= 500:
        raise ValueError('Число групп должно быть от 1 до 500')
    directory = Path(directory)
    raw, labels, _ = simulate(seed, 'demo', groups, shift=True)
    directory.mkdir(parents=True, exist_ok=False)
    (directory/'operations.csv').write_bytes(raw.encode('utf-8'))
    (directory/'labels.csv').write_bytes(labels.encode('utf-8'))


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description='Создать вымышленные переводы и метки для проверки Fraudlytics.')
    parser.add_argument('directory', help='Новая папка для обоих CSV')
    parser.add_argument('--seed', type=int, default=911)
    parser.add_argument('--groups', type=int, default=40)
    args = parser.parse_args()
    try:
        export_examples(args.directory, args.seed, args.groups)
    except (OSError, ValueError) as exc:
        parser.exit(1, f'Не удалось создать пример. {exc}\n')
    print(f'Созданы {args.directory}/operations.csv и {args.directory}/labels.csv')
