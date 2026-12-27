import csv
import tempfile
import unittest
from pathlib import Path

from analysis_engine import analyse
from model_experiment import synthetic
from verify_submission import verify

ROOT = Path(__file__).resolve().parents[1]


class Submission(unittest.TestCase):
    def test_new_files_are_analysed_independently(self):
        # Two new, disjoint sets. No organizer IDs or hidden labels are used.
        first, _ = synthetic(900, 'train', 40)
        second, _ = synthetic(901, 'test', 45, shift=True)
        a, b = analyse(first), analyse(second)
        self.assertEqual(a, analyse(first))
        self.assertEqual(b, analyse(second))
        self.assertFalse(set(a['accounts']) & set(b['accounts']))
        for result in (a, b):
            self.assertTrue(result['routes'])
            self.assertTrue(all(0 <= r['risk_score'] <= 100 and 1 <= len(r['reasons']) <= 3 for r in result['rows']))

    def test_export_check_and_reject_stale_scores(self):
        source = ROOT / 'examples/transactions_synthetic.csv'
        rows = analyse(source.read_text())['rows']
        with tempfile.TemporaryDirectory() as directory:
            exported = Path(directory) / 'results.csv'
            with exported.open('w', newline='', encoding='utf-8') as handle:
                writer = csv.writer(handle)
                writer.writerow(['transaction_id','risk_score'])
                writer.writerows((r['transaction_id'], r['risk_score']) for r in rows)
            result = verify(source, exported, expected_rows=10)
            self.assertEqual(result['transactions'], 10)
            self.assertEqual(result['risks']['Высокий'], 3)
            text = exported.read_text()
            row = rows[0]
            exported.write_text(text.replace(f"{row['transaction_id']},{row['risk_score']}",
                                             f"{row['transaction_id']},{(row['risk_score'] + 1) % 101}", 1))
            with self.assertRaisesRegex(ValueError, 'не совпадают'):
                verify(source, exported, expected_rows=10)
            exported.write_text(text + f"{row['transaction_id']},{row['risk_score']}\n")
            with self.assertRaisesRegex(ValueError, 'повторный ID'):
                verify(source, exported, expected_rows=10)
