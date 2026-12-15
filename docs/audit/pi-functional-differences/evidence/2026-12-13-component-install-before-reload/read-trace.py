import collections
import json
import re
import sys
import urllib.parse
import zipfile

with zipfile.ZipFile(sys.argv[1]) as archive:
    entries = []
    seen = set()
    for name in archive.namelist():
        if not name.endswith('.network'):
            continue
        for line in archive.read(name).splitlines():
            item = json.loads(line).get('snapshot', {})
            request, response = item.get('request', {}), item.get('response', {})
            url = urllib.parse.urlsplit(request.get('url', ''))
            if url.hostname != '127.0.0.1' or not url.path.startswith('/api/'):
                continue
            key = item.get('startedDateTime'), request.get('method'), request['url'], response.get('status')
            if key in seen:
                continue
            seen.add(key)
            route = re.sub(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}', ':id', url.path)
            headers = {h['name'].lower(): h['value'] for h in response.get('headers', [])}
            entries.append((key[0] or '', key[1], route, key[3], headers))
    entries.sort(key=lambda row: row[0])
    groups = collections.Counter((method, status) for _, method, _, status, _ in entries)
    print('Observed distinct loopback API responses:', dict(groups))
    for date, method, route, status, headers in entries:
        if status == 429:
            print(date, method, route, status, {k: v for k, v in headers.items() if k.startswith('ratelimit-') or k == 'retry-after'})
    reads = [(date, route, headers.get('ratelimit-remaining'), headers.get('ratelimit-reset')) for date, method, route, status, headers in entries if method == 'GET' and status == 200 and headers.get('ratelimit-limit') == '300']
    if reads:
        print('First/last successful limit-300 reads:', reads[0], reads[-1])
    for (route, status), count in sorted(collections.Counter((route, status) for _, method, route, status, _ in entries if method == 'GET' and status == 429).items()):
        print('Refused GET count:', route, status, count)
