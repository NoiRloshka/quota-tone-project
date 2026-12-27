"""Produce a local snapshot of the demo without running the HTTP service."""
from pathlib import Path
import json
from analysis_engine import analyse

base = Path(__file__).resolve().parent
source = base / 'transactions.csv'
if not source.exists():
    source = base / 'examples/transactions_synthetic.csv'
data = analyse(source.read_text(encoding='utf-8-sig'))
payload = json.dumps(data,ensure_ascii=False).replace('<',r'\u003c')
html = (base/'static/index.html').read_text()
css = (base/'static/style.css').read_text()
js = (base/'static/app.js').read_text()
js = js.replace("localStorage.", "snapshotStorage.")
js = js[:js.index('async function load(file)')]
js = 'const snapshotStorage={getItem(){},setItem(){}};\n'+js+"""
data = """+payload+"""
$('#filename').textContent='Автономное демо'
$('#demo').remove()
document.querySelectorAll('.upload,#ai-summary,#clear-data,[data-view="crypto"],[data-view="quality"]').forEach(el=>el.remove())
$('#notice').textContent='Автономное демо · Для загрузки файлов и ИИ нужен сервер.'
render()
"""
html = html.replace('<link rel="stylesheet" href="/style.css">','<style>'+css+'</style>')
html = html.replace('<script src="/app.js"></script>','<script>'+js+'</script>')
(base/'Trace.html').write_text(html,encoding='utf-8')
