"""Fraudlytics peer API client. Configuration is server-side, never in HTML."""
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request

MAX_PAYLOAD = 64 * 1024
API_VERSION = 1
KEY_RE = re.compile(r'[A-Za-z0-9_-]{43,128}')

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def validate_config(url, key):
    if not isinstance(url, str) or not isinstance(key, str) or not KEY_RE.fullmatch(key):
        raise ValueError('Нужен URL Fraudlytics AI и действительный API-ключ.')
    address = urllib.parse.urlsplit(url)
    # Only a private Tailscale Serve HTTPS hostname, no credentials, paths,
    # public arbitrary origins or plaintext. TLS validation remains enabled.
    if (address.scheme != 'https' or not address.hostname
            or not re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)+\.ts\.net', address.hostname)
            or address.username or address.password or address.port not in (None, 443)
            or address.path not in ('', '/') or address.query or address.fragment
            or address.netloc.lower() not in (address.hostname, address.hostname + ':443')):
        raise ValueError('Укажите HTTPS-адрес Tailscale Serve вида https://mac.tailnet.ts.net.')
    return 'https://' + address.hostname, key

def config():
    return validate_config(os.environ.get('TRACE_REMOTE_AI_URL',''), os.environ.get('TRACE_REMOTE_AI_KEY',''))

def request(path, payload=None, timeout=5):
    if path not in ('/v1/status','/v1/chat'):
        raise ValueError('Неизвестный метод Fraudlytics AI.')
    url, key = config()
    data = None if payload is None else json.dumps(payload, ensure_ascii=False, allow_nan=False).encode()
    if data is not None and len(data) > MAX_PAYLOAD:
        raise ValueError('Контекст слишком большой для удалённого ИИ.')
    req = urllib.request.Request(url+path, data=data, headers={
        'Authorization':'Bearer '+key, 'Content-Type':'application/json', 'Accept':'application/json'})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    try:
        with opener.open(req, timeout=timeout) as response:
            raw = response.read(MAX_PAYLOAD+1)
            if len(raw)>MAX_PAYLOAD:
                raise ValueError('Слишком большой ответ Fraudlytics AI.')
            answer = json.loads(raw)
    except urllib.error.HTTPError as exc:
        if exc.code in (401,403):
            raise ValueError('Fraudlytics AI отказал в доступе. Проверьте ключ и доступ в Tailscale.') from None
        if exc.code == 429:
            raise ValueError('Удалённый ИИ занят или достиг лимита. Повторите позже.') from None
        raise ValueError('Fraudlytics AI недоступен или вернул ошибку. Проверьте сервер на Mac.') from None
    except (OSError, urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        raise ValueError('Нет ответа от Fraudlytics AI. Проверьте Tailscale и запущенный сервер.') from None
    if not isinstance(answer, dict) or answer.get('version')!=API_VERSION:
        raise ValueError('Несовместимая версия Fraudlytics AI. Обновите код на обоих компьютерах.')
    return answer

def status():
    try:
        url,_ = config()
        result = request('/v1/status')
        return {'provider':'remote','ready':result.get('ready') is True,
                'model':str(result.get('model',''))[:100], 'host':urllib.parse.urlsplit(url).hostname,
                'reason':'ready' if result.get('ready') is True else 'model_missing'}
    except ValueError:
        return {'provider':'remote','ready':False,'reason':'remote_unavailable'}

def chat(payload):
    result = request('/v1/chat', payload, timeout=135)
    if not isinstance(result.get('text'),str) or not result['text'].strip():
        raise ValueError('Удалённая модель не вернула ответ.')
    return {'text':result['text'][:6000], 'model':str(result.get('model','Fraudlytics AI'))[:100],
            'truncated':result.get('truncated') is True}
