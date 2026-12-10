"""Run with ``python -m bluelens``; no third-party dependencies."""
from __future__ import annotations

import argparse
import errno
import os
from pathlib import Path
import signal
import sys
import threading
import webbrowser

from . import __version__
from .server import create_server


def _url(host: str, port: int) -> str:
    shown = "127.0.0.1" if host in ("", "0.0.0.0") else ("[::1]" if host == "::" else host)
    if ":" in shown and not shown.startswith("["):
        shown = f"[{shown}]"
    return f"http://{shown}:{port}"


def _stop(signum, frame) -> None:
    """Treat SIGTERM (service managers, containers) like Ctrl+C: finish requests, then exit."""
    raise KeyboardInterrupt


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m bluelens",
        description="BlueLens SOC: a local, offline authentication-log investigation lab.",
        epilog="Windows logs: python -m bluelens.windows_import --help",
    )
    parser.add_argument("--host", default="127.0.0.1", help="bind address (default: 127.0.0.1, loopback only)")
    parser.add_argument("--port", type=int, default=8765, help="TCP port (default: 8765; 0 picks a free port)")
    parser.add_argument("--db", default=str(Path.cwd() / ".bluelens" / "bluelens.sqlite3"),
                        help="SQLite workspace file (default: ./.bluelens/bluelens.sqlite3)")
    parser.add_argument("--open", action="store_true", help="open the interface in the default browser")
    parser.add_argument("--allow-host", action="append", default=[], metavar="NAME",
                        help="extra Host header name to accept, e.g. for a preview proxy (repeatable)")
    parser.add_argument("--access-log", action="store_true", help="print method, path and status for each request")
    parser.add_argument("--version", action="version", version=f"BlueLens SOC {__version__}")
    return parser


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    if not 0 <= args.port <= 65535:
        print("BlueLens: --port must be between 0 and 65535.", file=sys.stderr)
        return 2
    try:
        server = create_server(host=args.host, port=args.port, db_path=args.db,
                               allowed_hosts=args.allow_host, access_log=args.access_log)
    except OSError as exc:
        in_use = exc.errno in (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", -1))
        # Windows answers "access forbidden" (WSAEACCES) for a port another program holds or the system reserves.
        blocked = os.name == "nt" and getattr(exc, "winerror", None) == 10013
        if in_use or blocked:
            reason = "is already in use" if in_use else "is already in use or reserved by Windows"
            print(f"BlueLens: port {args.port} {reason}. Is BlueLens already running? "
                  f"Open {_url(args.host, args.port)} or start with --port {args.port + 1}.", file=sys.stderr)
        else:
            print(f"BlueLens: cannot start on {args.host}:{args.port}: {exc.strerror or exc}", file=sys.stderr)
        return 1
    except RuntimeError as exc:  # For example, a database created by a newer release.
        print(f"BlueLens: {exc}", file=sys.stderr)
        return 1
    url = _url(args.host, server.server_port)
    try:
        # Install the handler before announcing readiness, so a SIGTERM sent as soon as the banner
        # appears still stops cleanly; inside the try, so one that arrives mid-banner does too.
        if threading.current_thread() is threading.main_thread():
            signal.signal(signal.SIGTERM, _stop)
        print(f"BlueLens SOC {__version__}", flush=True)
        print(f"  Interface: {url}", flush=True)
        print(f"  Database:  {Path(args.db).resolve()}", flush=True)
        if args.host not in ("127.0.0.1", "localhost", "::1"):
            print("  Warning: bound beyond loopback. This single-user lab has no login; use trusted networks only.",
                  flush=True)
        print("  Local single-user lab. Press Ctrl+C to stop.", flush=True)
        if args.open:
            threading.Timer(0.4, webbrowser.open, args=(url,)).start()
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nBlueLens stopped. Your workspace is saved.", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
