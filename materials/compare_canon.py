"""Compare the Python numbers with the page's numbers BY VALUE.

    python3 materials/compare_canon.py python.json node.json [--plant]

Whole numbers and text must match exactly, other numbers to 1e-6. --plant raises one Python number by 0.1 percent
and one count by 1: the script must then fail.
"""
import json
import sys


def walk(a, b, path, bad, n):
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                bad.append(f"{path}.{k}: only on one side")
            else:
                walk(a[k], b[k], f"{path}.{k}", bad, n)
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            bad.append(f"{path}: length {len(a)} and {len(b)}")
        for i, (x, y) in enumerate(zip(a, b)):
            walk(x, y, f"{path}[{i}]", bad, n)
    else:
        n[0] += 1
        num = all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (a, b))
        if (abs(a - b) > 1e-6) if num else (a != b):
            bad.append(f"{path}: {a} and {b}")


py, js = (json.load(open(p)) for p in sys.argv[1:3])
js.pop("sql")  # the SQL texts are checked in SQLite and DuckDB by sml_reference.py
if "--plant" in sys.argv:
    py["answers"]["revenue||"][0][0] *= 1.001
    py["grids"]["refuse|true|ask"]["count"]["right"] += 1
bad, n = [], [0]
walk(py, js, "", bad, n)
print(f"compared {n[0]} values, {len(bad)} mismatches")
print("\n".join("  " + x for x in bad[:20]))
sys.exit(1 if bad else 0)
