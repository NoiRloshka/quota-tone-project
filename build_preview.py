"""Produce a local snapshot without an HTTP service.

Default to the case CSV when available; label a fallback sample explicitly.
Use --sample for a shareable snapshot containing only project-generated data.
"""
import argparse
import base64
import json
from pathlib import Path

from analysis_engine import analyse
from investigation import investigation_preview

BASE = Path(__file__).resolve().parent


def build(output, *, sample=False):
    case = BASE / 'transactions.csv'
    is_sample = sample or not case.is_file()
    source = BASE / 'examples/transactions_synthetic.csv' if is_sample else case
    label = 'Автономный снимок · Учебный пример' if is_sample else 'Автономный снимок · Файл кейса'
    data = analyse(source.read_text(encoding='utf-8-sig'))
    data['investigation_preview'] = investigation_preview(data)
    payload = json.dumps(data, ensure_ascii=False).replace('<', r'\u003c')
    html = (BASE/'static/index.html').read_text()
    icon = base64.b64encode((BASE / "static/fraudlytics-icon.webp").read_bytes()).decode("ascii")
    html = html.replace("/fraudlytics-icon.webp", "data:image/webp;base64," + icon)
    css = (BASE/'static/style.css').read_text()
    js = (BASE/'static/app.js').read_text()
    js = js.replace("localStorage.", "snapshotStorage.")
    js = js[:js.index('async function load(file,source')]
    js = 'const snapshotStorage={getItem(){},setItem(){}};\n'+js+f"""
data = {payload}
$('#filename').textContent={json.dumps(label, ensure_ascii=False)}
document.querySelectorAll('#replace-data,#clear-data,#spider-demo,#spider-demo-start,[data-view="crypto"],[data-view="quality"]').forEach(el=>el.remove())
$('#notice').textContent='Автономный просмотр. Для загрузки других файлов и языковой модели запустите сервер.'
offlineSnapshot=true
paintAssistantStatus()
render()
"""
    html = html.replace('<link rel="stylesheet" href="/style.css">','<style>'+css+'</style>')
    html = html.replace('<script src="/app.js"></script>','<script>'+js+'</script>')
    Path(output).write_text(html,encoding='utf-8')
    print(f'Создан {output}: {label}. Операций: {data["stats"]["transactions"]}.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sample', action='store_true', help='Только независимый учебный пример')
    parser.add_argument('--output', type=Path, default=BASE/'Fraudlytics.html')
    args = parser.parse_args()
    build(args.output, sample=args.sample)
