"""Start the local Fraudlytics website with a teammate's private Fraudlytics AI API."""
import getpass
import os
import sys
from pathlib import Path
from remote_ai import validate_config, status

if __name__=='__main__':
    try:
        url,key=validate_config(input('Private Fraudlytics AI HTTPS URL: ').strip(),getpass.getpass('Fraudlytics AI key: ').strip())
    except (ValueError,KeyboardInterrupt,EOFError) as exc:
        raise SystemExit(str(exc) or 'Cancelled') from None
    os.environ.update(TRACE_LLM_PROVIDER='remote',TRACE_REMOTE_AI_URL=url,TRACE_REMOTE_AI_KEY=key)
    result=status()
    print('Remote model: '+result.get('model','unknown') if result['ready'] else
          'Remote AI not ready; local website still works. Check Tailscale, key and host.')
    os.chdir(Path(__file__).resolve().parent)
    os.execv(sys.executable,[sys.executable,'-B','app.py'])
