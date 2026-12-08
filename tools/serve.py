#!/usr/bin/env python3
"""Servidor de desarrollo: sirve la app en la red local, sin caché.

Uso: python3 tools/serve.py [puerto]   (por defecto 8000)
Abrí en el iPhone la dirección "Red local" que imprime (misma Wi-Fi que la Mac).
"""
import http.server
import os
import socket
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".json": "application/json",
        ".webmanifest": "application/manifest+json",
        ".svg": "image/svg+xml",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no envía nada; solo elige la interfaz
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


if __name__ == "__main__":
    print(f"Local:     http://localhost:{PORT}")
    print(f"Red local: http://{lan_ip()}:{PORT}   <- abrí esto en el iPhone")
    print(f"Tests:     http://localhost:{PORT}/tests/")
    http.server.ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
