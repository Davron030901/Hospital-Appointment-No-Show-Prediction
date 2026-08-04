"""Fetch the raw appointments dataset.

Run with:  python scripts/download_data.py

The canonical home of this dataset is Kaggle
(kaggle.com/datasets/joniarroba/noshowappointments), which requires an
authenticated API token. To keep `git clone && make setup` working without
credentials, this script pulls a public mirror of the identical file and
verifies its shape before accepting it.
"""

from __future__ import annotations

import sys
import urllib.request

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1]))

from src import config  # noqa: E402

EXPECTED_COLUMNS = 14
MIN_ROWS = 100_000


def main() -> int:
    config.RAW_DATA_DIR.mkdir(parents=True, exist_ok=True)
    target = config.RAW_DATA_FILE

    if target.exists():
        print(f"Already present: {target}")
        return 0

    print(f"Downloading from {config.DATA_SOURCE_URL}")
    urllib.request.urlretrieve(config.DATA_SOURCE_URL, target)

    with target.open() as handle:
        header = handle.readline().strip().split(",")
        rows = sum(1 for _ in handle)

    if len(header) != EXPECTED_COLUMNS or rows < MIN_ROWS:
        target.unlink(missing_ok=True)
        print(
            f"Rejected download: expected {EXPECTED_COLUMNS} columns and at least "
            f"{MIN_ROWS:,} rows, got {len(header)} columns and {rows:,} rows.",
            file=sys.stderr,
        )
        return 1

    size_mb = target.stat().st_size / 1e6
    print(f"Saved {rows:,} rows ({size_mb:.1f} MB) to {target}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
