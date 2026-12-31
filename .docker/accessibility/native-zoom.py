"""Read Chromium's native chrome through AT-SPI, never the web document tree."""
import json
import pyatspi

queue = [pyatspi.Registry.getDesktop(0)]
visited = 0
zoom = None
menu = False
incomplete = False
while queue and visited < 1500:
    node = queue.pop(0)
    visited += 1
    if node is None:
        incomplete = True
        continue
    try:
        role, name = node.getRoleName(), node.name or ""
        if role == "document web":
            continue
        if role == "push button" and name == "Zoom: 200%":
            zoom = name
        if role == "menu item" and name == "Zoom" and node.getState().contains(pyatspi.STATE_SHOWING):
            menu = True
        queue.extend(node)
    except RuntimeError:
        incomplete = True
# A disappearing child or truncated traversal cannot prove menu dismissal.
if not menu and (incomplete or queue):
    menu = None
print(json.dumps({"nativeZoom": zoom, "nativeZoomMenu": menu, "visited": visited}))
