"""Run with python -m bluelens; no third-party dependencies."""
import argparse
from pathlib import Path

from .server import create_server


def main():
    parser = argparse.ArgumentParser(description="BlueLens SOC local investigation lab")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: loopback)")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--db", default=str(Path.cwd() / ".bluelens" / "bluelens.sqlite3"))
    args = parser.parse_args()
    server = create_server(host=args.host, port=args.port, db_path=args.db)
    print(f"BlueLens SOC: http://{args.host}:{server.server_port}", flush=True)
    print(f"Database: {Path(args.db).resolve()}", flush=True)
    print("Local single-user lab. Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
