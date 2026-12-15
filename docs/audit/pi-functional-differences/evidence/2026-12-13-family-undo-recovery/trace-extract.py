import json
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

for trace in sorted(Path('/tmp/sidebar-overlay').glob('*/trace.zip')):
    print(trace.parent.name)
    with ZipFile(trace) as z:
        events = []
        for name in z.namelist():
            if not name.endswith(('.trace', '.network')):
                continue
            for row in z.read(name).splitlines():
                event = json.loads(row)
                if event.get('type') == 'resource-snapshot':
                    snap = event['snapshot']
                    request = snap['request']
                    if urlsplit(request['url']).path == '/api/sessions/ui-state':
                        events.append((snap['_monotonicTime'], request['method'], snap['response']['status']))
                params = event.get('params', {})
                selector = str(params.get('selector', ''))
                if event.get('type') == 'before' and event.get('method') == 'press' and ('Unarchive' in selector or 'Désarchiver' in selector):
                    events.append((event['startTime'], 'Restore key', params.get('key')))
        origin = min(event[0] for event in events)
        for stamp, kind, value in sorted(events):
            print(f'{stamp - origin:.1f} ms', kind, value)
