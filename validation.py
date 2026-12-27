"""Shared limits and strict parsing for the local educational prototype."""
import csv
import io
import re
from decimal import Decimal, InvalidOperation

MAX_CSV_BYTES = 4_000_000
MAX_ROWS = 10_000
ID_RE = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}\Z')

def identifier(value, field):
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise ValueError(f'{field}: нужен ID из букв латиницы, цифр, точки, дефиса, двоеточия или подчёркивания (до 96 символов, первый — буква или цифра)')
    return value

def csv_rows(text, required, limit=MAX_ROWS):
    if not isinstance(text, str) or len(text.encode('utf-8')) > MAX_CSV_BYTES:
        raise ValueError('CSV должен быть текстом размером до 4 МБ')
    if '\x00' in text:
        raise ValueError('Файл содержит недопустимые символы')
    try:
        reader = csv.DictReader(io.StringIO(text.lstrip('\ufeff')), strict=True)
        fields = reader.fieldnames or []
        if len(fields) != len(set(fields)):
            raise ValueError('Повтор названия колонки')
        missing = set(required)-set(fields)
        if missing:
            raise ValueError('Отсутствуют обязательные колонки: '+', '.join(sorted(missing)))
        count = 0
        for raw in reader:
            if not any(raw.values()):
                continue
            count += 1
            if count > limit:
                raise ValueError(f'Допускается не более {limit} записей')
            if None in raw or any(raw.get(k) is None for k in required):
                raise ValueError(f'Строка {reader.line_num}: неверное количество полей')
            yield reader.line_num, raw
    except csv.Error:
        raise ValueError('Проверьте разделители, кавычки и длину полей CSV') from None

def amount(value, decimals=2):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{1,12}(?:\.[0-9]{1,'+str(decimals)+r'})?', value):
        raise ValueError('Сумма: укажите положительное число с допустимым числом знаков после точки')
    try:
        d = Decimal(value)
    except InvalidOperation:
        raise ValueError('Некорректная сумма') from None
    if d <= 0 or d > Decimal('100000000000'):
        raise ValueError('Сумма должна быть больше нуля и не превышать 100 млрд')
    return float(d)
