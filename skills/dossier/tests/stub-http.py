"""Loopback HTTP stub for test-archive-source.sh. Test-only; binds 127.0.0.1.

Serves what archive-source.sh must classify:
  /ok    200, a text-rich page (well above the thin-capture threshold)
  /big   200, a body larger than the 5 MB cap
  /*     403, a refusal by the origin
and answers every CONNECT with 403, the way a filtering egress proxy refuses
an https tunnel before any request reaches the origin.

Usage: python3 -I stub-http.py <port-file>   (writes the chosen port, then serves)
"""
import http.server
import sys


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/ok":
            body = ("<html><body><p>" + "A readable sentence. " * 200 + "</p></body></html>").encode()
            code = 200
        elif self.path == "/big":
            body = b"x" * 6_000_000
            code = 200
        else:
            body = b"<html><body>Forbidden</body></html>"
            code = 403
        self.send_response(code)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except BrokenPipeError:
            pass  # the client aborted at its size cap — expected for /big

    def do_CONNECT(self):
        self.send_response(403)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
with open(sys.argv[1], "w") as f:
    f.write(str(server.server_address[1]))
server.serve_forever()
