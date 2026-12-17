#!/usr/bin/env python3
"""Dependency-free text worker speaking the starter's JSON-over-stdout protocol."""

import json
import sys
import unicodedata


def normalize(text: str) -> str:
    """Normalize Unicode and collapse all whitespace into single spaces."""
    return " ".join(unicodedata.normalize("NFC", text).split())


def main() -> int:
    text = " ".join(sys.argv[1:])
    print(json.dumps({"ok": True, "worker": "python", "text": normalize(text)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
