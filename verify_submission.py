"""Check exact submission scores against the same engine as the web interface."""

import argparse
import csv
from collections import Counter
from pathlib import Path

from analysis_engine import analyse, level


def verify(source: Path, exported: Path, expected_rows: int = 1000):
    """Reject wrong headers, missing/duplicate IDs, out-of-range and stale scores."""
    analysis = analyse(source.read_text(encoding='utf-8-sig'))
    expected = {row['transaction_id']: row['risk_score'] for row in analysis['rows']}
    if len(expected) != expected_rows:
        raise ValueError(f'Ожидалось {expected_rows} операций, в исходном файле {len(expected)}')
    actual = {}
    with exported.open(encoding='utf-8-sig', newline='') as handle:
        reader = csv.DictReader(handle, strict=True)
        if reader.fieldnames != ['transaction_id', 'risk_score']:
            raise ValueError('Требуются ровно две колонки: transaction_id,risk_score')
        for line, row in enumerate(reader, start=2):
            key, score = row['transaction_id'], row['risk_score']
            if None in row or not key or key in actual:
                raise ValueError(f'Строка {line}: отсутствующий или повторный ID, либо лишнее поле')
            if not score or not score.isascii() or not score.isdecimal() or len(score) > 3:
                raise ValueError(f'Строка {line}: риск должен быть целым числом от 0 до 100')
            value = int(score)
            if not 0 <= value <= 100:
                raise ValueError(f'Строка {line}: риск выходит за пределы 0–100')
            actual[key] = value
    if set(actual) != set(expected):
        raise ValueError(f'Неверный набор ID: отсутствует {len(set(expected)-set(actual))}, лишних {len(set(actual)-set(expected))}')
    mismatches = sum(actual[key] != expected[key] for key in expected)
    if mismatches:
        raise ValueError(f'{mismatches} оценок не совпадают с текущим алгоритмом')
    for item in [*analysis['rows'], *analysis['accounts'].values()]:
        score = item['risk_score']
        if not 0 <= score <= 100 or item['risk_level'] != level(score) or not 1 <= len(item['reasons']) <= 3:
            raise ValueError('Нарушен формат оценки, уровня или объяснения в анализе')
    return {
        'transactions': len(actual),
        'accounts': len(analysis['accounts']),
        'risks': dict(Counter(level(score) for score in actual.values())),
        'routes': len(analysis['routes']),
        'communities': len(analysis['communities']),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', nargs='?', type=Path, default=Path('transactions.csv'))
    parser.add_argument('exported', nargs='?', type=Path, default=Path('results.csv'))
    parser.add_argument('--expected-rows', type=int, default=1000)
    args = parser.parse_args()
    try:
        report = verify(args.source, args.exported, args.expected_rows)
    except (ValueError, OSError, csv.Error) as exc:
        parser.exit(1, f'Ошибка проверки: {exc}\n')
    print(f"OK: {report['transactions']} уникальных ID, все оценки совпадают с анализом.")
    print(f"Счета: {report['accounts']}; маршруты: {report['routes']}; сообщества: {report['communities']}")
    print('Риски:', ', '.join(f'{key}: {value}' for key, value in report['risks'].items()))


if __name__ == '__main__':
    main()
