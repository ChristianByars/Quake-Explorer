#!/usr/bin/env python3
"""Serve the site on this computer only, with caching off so an edit always shows on reload.

Usage: python3 tools/serve.py [port]
"""
import functools
import http.server
import pathlib
import sys


class Fresh(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
root = pathlib.Path(__file__).resolve().parent.parent
print(f"Quake Explorer: http://127.0.0.1:{port}")
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Fresh, directory=root)).serve_forever()
