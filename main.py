"""RYVEX local static preview server.

This Python file only serves the HTML, CSS, and JavaScript files locally.
It contains no SQL and does not connect to Supabase.
GitHub Pages serves the static frontend; it does not execute Python.
"""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)


def main():
    port = int(os.getenv("PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"RYVEX local preview: http://127.0.0.1:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nRYVEX preview stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
