"""NQ M1 parquet -> помесячные бинарные файлы для вкладки Replay.

Формат файла YYYY-MM.bin: подряд записи по 6 x int32 little-endian:
  t (unix-секунды UTC, открытие бара), open, high, low, close (цена x 4 — в тиках NQ 0.25), volume.
Месяц — по дате America/New_York. index.json: список месяцев и границы.

Запуск: uv run --with pyarrow --with pandas python scripts/replay-convert.py <parquet> <out_dir>
"""
import json, os, sys
import numpy as np
import pyarrow.parquet as pq

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
df = pq.read_table(src, columns=["open", "high", "low", "close", "volume", "timestamp"]).to_pandas()
ts = df.index if "timestamp" not in df.columns else df["timestamp"]
ts = ts.tz_convert("America/New_York") if hasattr(ts, "tz_convert") else ts.dt.tz_convert("America/New_York")
ts = __import__("pandas").DatetimeIndex(ts)
t = (ts.tz_convert("UTC").asi8 // 1_000_000_000).astype(np.int64)
order = np.argsort(t, kind="stable")
arr = np.empty((len(df), 6), dtype=np.int32)
arr[:, 0] = t
for i, c in enumerate(["open", "high", "low", "close"], 1):
    arr[:, i] = np.rint(df[c].to_numpy() * 4).astype(np.int32)
arr[:, 5] = np.minimum(df["volume"].to_numpy(), 2**31 - 1).astype(np.int32)
arr = arr[order]
keys = ts[order].strftime("%Y-%m")
months = []
start = 0
keys = np.asarray(keys)
bounds = np.flatnonzero(keys[1:] != keys[:-1]) + 1
for a, b in zip(np.r_[0, bounds], np.r_[bounds, len(keys)]):
    k = str(keys[a])
    arr[a:b].astype("<i4").tofile(os.path.join(out, f"{k}.bin"))
    months.append({"m": k, "from": int(arr[a, 0]), "to": int(arr[b - 1, 0]), "n": int(b - a)})
json.dump({"symbol": "NQ", "tick": 0.25, "months": months}, open(os.path.join(out, "index.json"), "w"))
print(len(months), "months", len(arr), "bars")
