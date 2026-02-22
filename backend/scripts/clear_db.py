#!/usr/bin/env python3
"""
Clear the audio recorder database (and optionally storage).
Run from repo root: python backend/scripts/clear_db.py
Or from backend: python scripts/clear_db.py

Usage:
  python scripts/clear_db.py           # clear DB tables only
  python scripts/clear_db.py --storage # also delete all files in storage/
"""

import argparse
import sqlite3
import sys
from pathlib import Path

# Resolve backend root (script is in backend/scripts/)
BACKEND_ROOT = Path(__file__).resolve().parent.parent
DB_PATH = BACKEND_ROOT / "audio_recorder.db"
STORAGE_ROOT = BACKEND_ROOT / "storage"


def clear_db(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM audio_chunks")
    conn.execute("DELETE FROM recording_sessions")
    conn.commit()
    print("Cleared audio_chunks and recording_sessions.")


def clear_storage() -> None:
    if not STORAGE_ROOT.exists():
        print("Storage folder does not exist.")
        return
    removed = 0
    for path in STORAGE_ROOT.iterdir():
        if path.is_dir():
            for f in path.iterdir():
                f.unlink()
                removed += 1
            path.rmdir()
            removed += 1
        else:
            path.unlink()
            removed += 1
    print(f"Removed {removed} storage path(s).")


def main() -> int:
    parser = argparse.ArgumentParser(description="Clear audio recorder DB (and optionally storage).")
    parser.add_argument("--storage", action="store_true", help="Also delete all files under storage/")
    args = parser.parse_args()

    if not DB_PATH.exists():
        print(f"DB not found: {DB_PATH}", file=sys.stderr)
        return 1

    conn = sqlite3.connect(DB_PATH)
    try:
        clear_db(conn)
    finally:
        conn.close()

    if args.storage:
        clear_storage()

    return 0


if __name__ == "__main__":
    sys.exit(main())
