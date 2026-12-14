"""Static dev server with caching disabled, so edits to ES modules and CSS are never served stale.
Usage: python3 scripts/dev-server.py [port]   (default 8080). Serves the project root."""
import http.server
import os
import socketserver
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080


class NoCache(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, max-age=0')
        super().end_headers()

    def log_message(self, fmt, *args):  # keep the terminal quiet
        pass


# threaded: a page loads dozens of ES modules in parallel, a single-threaded server resets the overflow
class Server(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 128


with Server(('', PORT), NoCache) as httpd:
    print(f'Serving {ROOT} at http://localhost:{PORT} (no cache)')
    httpd.serve_forever()
