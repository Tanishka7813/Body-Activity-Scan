"""Serves the body tracker to this computer only and opens it in the browser."""

import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).parent
NEEDED = ("node_modules/three", "node_modules/@mediapipe/tasks-vision", "models/pose_landmarker_full.task", "models/hand_landmarker.task", "models/face_landmarker.task", "models/skeleton.glb")
PORT = 8765
URL = f"http://localhost:{PORT}/"
# connect-src 'self' also stops MediaPipe sending its usage metrics to Google.
POLICY = (
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; "
    "style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'"
)


class Handler(SimpleHTTPRequestHandler):
    # Windows can report .js as plain text, which browsers refuse to run.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".wasm": "application/wasm",
    }

    def end_headers(self):
        self.send_header("Content-Security-Policy", POLICY)
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_request(self, *_):
        pass


class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # on Windows, reuse would let a second copy share the port
    request_queue_size = 64  # the default of 5 refuses files when several are asked for at once


if __name__ == "__main__":
    if missing := [name for name in NEEDED if not (HERE / name).exists()]:
        sys.exit(f"Missing: {', '.join(missing)}. See \"Set up again\" in README.md.")
    try:
        server = Server(("127.0.0.1", PORT), partial(Handler, directory=HERE))
    except OSError:
        print(f"Port {PORT} is busy, so the body tracker is probably already running. Opening it.")
        webbrowser.open(URL)
        sys.exit()
    print(f"Body tracker: {URL}\nKeep this window open. Close it to stop.")
    if "--no-open" not in sys.argv:
        webbrowser.open(URL)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
