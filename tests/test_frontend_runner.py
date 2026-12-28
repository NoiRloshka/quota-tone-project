"""Run the JS smoke test on several independently generated datasets when possible."""
import csv
import io
import json
import shutil
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from analysis_engine import REQUIRED, analyse

ROOT = Path(__file__).resolve().parents[1]
SYSTEM_JSC = Path('/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc')


class FrontendSmoke(unittest.TestCase):
    def test_frontend_multiple_datasets(self):
        node = shutil.which('node')
        jsc = shutil.which('jsc') or (str(SYSTEM_JSC) if SYSTEM_JSC.is_file() else None)
        if not node and not jsc:
            self.skipTest('Optional frontend smoke test requires Node or JavaScriptCore')
        raw = io.StringIO()
        writer = csv.writer(raw)
        writer.writerow(REQUIRED)
        for i in range(9):
            for j, (a, b, amount, minute) in enumerate([
                ('A', f'M{i}', 1000, 720+i), (f'M{i}', 'Z', 980, 740+i)
            ]):
                stamp = datetime(2026, 1, 1) + timedelta(minutes=minute)
                writer.writerow([f'wide{i}_{j}', stamp, a, b, amount, 'mobile', 'Demo', 300])
        wide = analyse(raw.getvalue())
        self.assertEqual(wide['episodes'][0]['kind'], 'reunion')
        self.assertEqual(len(wide['episodes'][0]['accounts']), 11)
        datasets = {'wide': wide}
        for file in ('examples/transactions_synthetic.csv', 'examples/linked/operations.csv', 'examples/contrast/operations.csv', 'transactions.csv'):
            path = ROOT / file
            if path.is_file():
                datasets[file] = analyse(path.read_text(encoding='utf-8-sig'))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'data.json'
            for name, dataset in datasets.items():
                with self.subTest(dataset=name):
                    path.write_text(json.dumps(dataset, ensure_ascii=False), encoding='utf-8')
                    cmd = [node, 'tests/test_frontend.js', str(path)] if node else [jsc, 'tests/test_frontend.js', '--', str(path)]
                    result = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=30)
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertIn('Frontend function smoke passed', result.stdout)

    def test_review_thresholds(self):
        node = shutil.which('node')
        jsc = shutil.which('jsc') or (str(SYSTEM_JSC) if SYSTEM_JSC.is_file() else None)
        if not node and not jsc:
            self.skipTest('Optional review test requires Node or JavaScriptCore')
        result = subprocess.run([node or jsc, 'tests/test_review.js'], cwd=ROOT, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('Review checks passed', result.stdout)
