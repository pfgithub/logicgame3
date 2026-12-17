# Serve the workbench without stale caches: browsers revalidate every file,
# so edits to scripts, styles and icons show up on a normal reload.
import http.server
import sys


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
http.server.ThreadingHTTPServer(('0.0.0.0', port), Handler).serve_forever()
