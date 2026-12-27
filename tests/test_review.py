"""Check that error review uses only matched labels and never alters predictions."""
import unittest
from pathlib import Path

from analysis_engine import analyse
from extras import metrics


class ReviewTest(unittest.TestCase):
    def test_partial_labels_and_boundary(self):
        rows = [dict(transaction_id=k, risk_score=v)
                for k, v in [('a', 70), ('b', 69), ('c', 95)]]
        labels = 'transaction_id,label\nb,1\na,0\n'
        original = [r.copy() for r in rows]
        simple = metrics(rows, labels)
        self.assertNotIn('review', simple)
        result = metrics(rows, labels, include_review=True)
        self.assertEqual(result.pop('review'), [['a', 70, 0], ['b', 69, 1]])
        self.assertEqual(simple, result)
        self.assertEqual((result['fp'], result['fn'], result['labeled'], result['total']),
                         (1, 1, 2, 3))
        self.assertEqual(rows, original)
        with self.assertRaises(ValueError):
            metrics(rows, 'transaction_id,label\nz,1\n', include_review=True)

    def test_ambiguous_pairs(self):
        folder = Path(__file__).resolve().parents[1] / 'examples' / 'contrast'
        rows = analyse((folder / 'operations.csv').read_text(encoding='utf-8'))['rows']
        report = metrics(rows, (folder / 'labels.csv').read_text(encoding='utf-8'),
                         include_review=True)
        self.assertEqual((report['total'], report['labeled']), (26, 26))
        samples = {k: (risk, label) for k, risk, label in report['review']}
        for first, second, count in [('A', 'B', 3), ('C', 'D', 6), ('E', 'F', 4)]:
            for i in range(1, count + 1):
                risk, label = samples[f'{first}{i:02}']
                self.assertEqual(samples[f'{second}{i:02}'], (risk, 1 - label))
        self.assertGreater(report['fp'], 0)
        self.assertEqual(report['tp'], report['fp'])
        self.assertEqual(report['tn'], report['fn'])
