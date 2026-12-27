"""Generate the jury file from the same deterministic analysis as the web app."""
import csv, sys
from pathlib import Path
from analysis_engine import analyse
source=Path(sys.argv[1] if len(sys.argv)>1 else 'transactions.csv')
destination=Path(sys.argv[2] if len(sys.argv)>2 else 'results.csv')
result=analyse(source.read_text(encoding='utf-8-sig'))
with destination.open('w',encoding='utf-8',newline='') as file:
    writer=csv.writer(file); writer.writerow(['transaction_id','risk_score'])
    writer.writerows((row['transaction_id'],row['risk_score']) for row in result['rows'])
print('Готово: %d операций → %s'%(len(result['rows']),destination))
