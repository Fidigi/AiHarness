import json
from pathlib import Path
from zipfile import ZipFile

for trace in sorted(Path('/tmp/child-standard').glob('*/trace.zip')):
    print(trace.parent.name)
    with ZipFile(trace) as z:
        actions = []
        for name in z.namelist():
            if not name.endswith(('.trace', '.network')):
                continue
            for line in z.read(name).splitlines():
                event = json.loads(line)
                if event.get('type') == 'resource-snapshot':
                    snap = event['snapshot']
                    request = snap['request']
                    path = request['url'].split(':3080', 1)[-1].split('?', 1)[0]
                    if path == '/api/agent/sessions/preview-parent/lease' or path == '/api/sessions/preview-a/messages':
                        actions.append((snap['_monotonicTime'], request['method'], path, snap['response']['status']))
                if event.get('type') == 'before' and event.get('method') == 'press' and '.subagent-toggle' in str(event.get('params', {}).get('selector')):
                    actions.append((event['startTime'], 'Family key'))
        for action in sorted(actions):
            print(*action)
