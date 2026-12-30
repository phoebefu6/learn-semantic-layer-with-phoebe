"""Recompute every number of the bench without the page's engine.

    python3 materials/sml_reference.py node.json > python.json     (needs duckdb for the second SQL check)

Three separate checks:
  1. each metric is worked out in plain Python loops from the rows, never through SQL
  2. every SQL text the page compiled is run in SQLite and in DuckDB and compared with the page's own answer
  3. bridges, grids, scores and the rollout plan are rebuilt from the Python numbers
"""
import collections
import itertools
import json
import pathlib
import sqlite3
import sys

HERE = pathlib.Path(__file__).parent
T = json.loads((HERE / "sml-rows.json").read_text())
R = {t: [dict(zip(v["cols"], r)) for r in v["rows"]] for t, v in T.items()}
FRONT = {r["region"]: r["storefront"] for r in R["regions"]}
CUST = {r["customer_id"]: r["region"] for r in R["customers"]}
CAT = {r["product_id"]: r["category"] for r in R["products"]}
ORD = {r["order_id"]: r for r in R["orders"]}
LINES = collections.defaultdict(list)
for x in R["order_lines"]:
    LINES[x["order_id"]].append(x)
DIMS = ["region", "storefront", "month", "channel", "category"]


def odims(o):
    g = CUST[o["customer_id"]]
    return {"region": g, "storefront": FRONT[g], "month": o["ordered_on"][:7], "channel": o["channel"]}


ok = lambda o: o["status"] == "delivered"
total = lambda f: lambda rows: sum(f(r) for r in rows) if rows else None
count = lambda rows: len(rows)
SIMPLE = {  # table, which rows count, how to combine them
    "revenue": ("orders", ok, total(lambda o: o["goods_value"])),
    "order_count": ("orders", ok, count),
    "refunded_orders": ("orders", lambda o: o["status"] == "refunded", count),
    "shipped_orders": ("orders", lambda o: o["status"] != "cancelled", count),
    "active_customers": ("orders", ok, lambda rows: len({o["customer_id"] for o in rows})),
    "product_revenue": ("lines", lambda x: ORD[x["order_id"]]["status"] == "delivered", total(lambda x: x["amount"])),
    "units": ("lines", lambda x: ORD[x["order_id"]]["status"] == "delivered", total(lambda x: x["qty"])),
    "active_subscribers": ("subs", lambda x: True, total(lambda x: x["subscribers"])),
}
RATIO = {"average_order_value": ("revenue", "order_count"), "refund_rate": ("refunded_orders", "shipped_orders")}
METRICS = ["revenue", "order_count", "average_order_value", "refunded_orders", "shipped_orders", "refund_rate", "active_customers", "product_revenue", "units", "active_subscribers"]


def facts(table, fan):
    """Yield (row, its dimension values). fan: a row of orders appears once for each of its lines."""
    if table == "orders":
        for o in R["orders"]:
            if fan:
                for x in LINES[o["order_id"]]:
                    yield o, {**odims(o), "category": CAT[x["product_id"]]}
            else:
                yield o, odims(o)
    elif table == "lines":
        for x in R["order_lines"]:
            yield x, {**odims(ORD[x["order_id"]]), "category": CAT[x["product_id"]]}
    else:
        for x in R["subscriber_weeks"]:
            yield x, {"region": x["region"], "storefront": FRONT[x["region"]], "month": x["snapshot_on"][:7]}


def simple(m, by, where, fan="refuse", last=True):
    table, keep, combine = SIMPLE[m]
    used = set(by) | set(where)
    if table == "subs" and used & {"channel", "category"}:
        return "refused:no-path"
    many = table == "orders" and "category" in used
    if many and fan == "refuse":
        return "refused:fan-out"
    hit = [(r, d) for r, d in facts(table, many) if all(d[k] == v for k, v in where.items())]
    if table == "subs" and last:
        top = {}
        for r, d in hit:
            k = d["month"] if "month" in by else ""
            top[k] = max(top.get(k, ""), r["snapshot_on"])
        hit = [(r, d) for r, d in hit if r["snapshot_on"] == top[d["month"] if "month" in by else ""]]
    groups = collections.OrderedDict() if by else {(): []}
    seen = set()
    for r, d in hit:
        k = tuple(d[b] for b in by)
        groups.setdefault(k, [])
        if many and fan == "once":
            if (k, r["order_id"]) in seen:
                continue
            seen.add((k, r["order_id"]))
        if keep(r):
            groups[k].append(r)
    return {k: combine(v) for k, v in groups.items()}


def metric(m, by=(), where=None, fan="refuse", last=True):
    where = where or {}
    if m in RATIO:
        a, b = (simple(x, by, where, fan, last) for x in RATIO[m])
        if isinstance(a, str):
            return a
        val = {k: ((a[k] or 0) / b[k] if b[k] and a[k] is not None else None) for k in b}
    else:
        val = simple(m, by, where, fan, last)
        if isinstance(val, str):
            return val
    return [list(k) + [val[k]] for k in sorted(val)]


def near(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) < 1e-6 * max(1, abs(a))
    return a == b


def same(a, b):
    return len(a) == len(b) and all(len(x) == len(y) and all(near(p, q) for p, q in zip(x, y)) for x, y in zip(a, b))


def state(m, dim, fan, last, tot):
    by = [dim] if dim else []
    r = metric(m, by, None, fan, last)
    if isinstance(r, str):
        return "refused"
    truth, top = metric(m, by, None, "once", True), metric(m, [], None, "once", True)[0][0]
    if not by:
        t = r[0][-1]
    elif tot == "ask":
        t = metric(m, [], None, fan, last)[0][0]
    else:
        v = [x[-1] for x in r if x[-1] is not None]
        t = sum(v) / (len(v) if tot == "average" else 1)
    if not same(r, truth) or not near(t, top):
        return "wrong"
    return "overlap" if by and isinstance(metric(m, by), str) else "right"


def october(p):
    s = 0
    for o in R["orders"]:
        if (o[p["date"]] or "")[:7] != "2026-10":
            continue
        if p["status"] == "delivered" and o["status"] != "delivered" or p["status"] == "kept" and o["status"] == "cancelled":
            continue
        s += o[p["amount"]] * (len(LINES[o["order_id"]]) if p["join"] == "lines" else 1)
    return s


OPTS = {"amount": ["goods_value", "total"], "status": ["delivered", "kept", "all"], "date": ["ordered_on", "delivered_on"], "join": ["none", "lines"]}
AGREED = {"amount": "goods_value", "status": "delivered", "date": "ordered_on", "join": "none"}
TOOLS = {"dashboard": {**AGREED, "amount": "total", "status": "all"}, "sheet": {**AGREED, "date": "delivered_on"}, "notebook": {**AGREED, "join": "lines"}}


def possible(fixed):
    ps = [dict(zip(OPTS, c)) for c in itertools.product(*[[fixed[k]] if k in fixed else v for k, v in OPTS.items()])]
    return {"ways": len(ps), "values": sorted({round(october(p), 2) for p in ps})}


def bridge(p):
    p, out = dict(p), [{"label": "start", "value": october(p)}]
    for k in OPTS:
        if p[k] != AGREED[k]:
            p[k] = AGREED[k]
            out.append({"label": k, "value": october(p)})
    return out


# ---- session 5, rebuilt in Python ----
def by_region(f, keep):
    g = collections.defaultdict(list)
    for o in R["orders"]:
        if keep(o):
            g[CUST[o["customer_id"]]].append(f(o))
    return [[k, sum(v) / len(v)] for k, v in sorted(g.items())]


def drafts():
    nov = sum(o["total"] for o in R["orders"] if o["ordered_on"][:7] == "2026-11")
    cat = collections.defaultdict(float)
    for x in R["order_lines"]:
        if ok(ORD[x["order_id"]]):
            cat[CAT[x["product_id"]]] += ORD[x["order_id"]]["goods_value"]
    app = collections.Counter(CUST[o["customer_id"]] for o in R["orders"] if o["channel"] == "app")
    mon = collections.defaultdict(float)
    for o in R["orders"]:
        mon[o["ordered_on"][:7]] += o["total"]
    return [[[nov]], by_region(lambda o: o["total"], lambda o: True), [list(x) for x in sorted(cat.items())],
            [[sum(x["subscribers"] for x in R["subscriber_weeks"])]], [[len({o["customer_id"] for o in R["orders"] if ok(o)})]],
            [[sum(x["subscribers"] * app[x["region"]] for x in R["subscriber_weeks"])]],
            by_region(lambda o: o["goods_value"], ok), [list(x) for x in sorted(mon.items())]]


Q = lambda m, by=(), where=None: metric(m, list(by), where)
WANT = [Q("revenue", (), {"month": "2026-11"}), Q("average_order_value", ["region"]), Q("product_revenue", ["category"]), Q("active_subscribers"), Q("active_customers"), None, Q("average_order_value", ["region"]), Q("active_customers", ["month"])]
NAMES = ["refused", WANT[1], Q("revenue", ["category"]), WANT[3], WANT[4], Q("active_subscribers", (), {"channel": "app"}), Q("revenue", ["region"]), Q("revenue", ["month"])]
FULL = [WANT[0], WANT[1], WANT[2], WANT[3], WANT[4], NAMES[5], WANT[6], NAMES[7]]


def score(got):
    out = []
    for g, w in zip(got, WANT):
        out.append(("refused" if w is not None else "right") if isinstance(g, str) else "wrong" if w is None else "right" if same(g, w) else "wrong")
    return {"count": {k: out.count(k) for k in ("right", "wrong", "refused")}, "list": out}


# ---- session 6 ----
DEFINE = dict(revenue=8, order_count=2, average_order_value=1, refunded_orders=1, shipped_orders=2, refund_rate=1, active_customers=5, product_revenue=4, units=2, active_subscribers=6)
REPORTS = [("Weekly trading page", ["revenue", "order_count", "average_order_value"], 42, 4), ("Board pack", ["revenue", "active_customers"], 9, 6), ("Marketing dashboard", ["revenue", "active_customers"], 31, 5),
           ("Finance month end", ["revenue"], 6, 8), ("Category review", ["product_revenue", "units"], 14, 5), ("Refund watch", ["refund_rate", "refunded_orders", "shipped_orders"], 8, 2), ("Subscriber tracker", ["active_subscribers"], 17, 3),
           ("Regional scorecard", ["revenue", "average_order_value", "refund_rate"], 12, 5), ("Stock planner", ["units"], 5, 4), ("Old campaign page", ["order_count"], 1, 6)]
PLANS = {"reader": ["revenue", "average_order_value", "active_customers", "active_subscribers", "product_revenue", "units", "refund_rate"],
         "quiet": ["order_count", "units", "refund_rate", "product_revenue", "active_subscribers", "active_customers", "revenue"], "all": None, "rebuild": None}


def rollout(name, slow, order=None):
    hour, known, waiting, log = (60 if name == "rebuild" else 0), set(), list(REPORTS), []
    for m in (order or PLANS[name] or []) + [None]:
        for n in ([*RATIO.get(m, ()), m] if m else METRICS):
            if n not in known:
                known.add(n)
                hour += DEFINE[n] * slow
        for r in sorted((r for r in waiting if set(r[1]) <= known), key=lambda r: (-r[2], r[0])):
            hour += r[3]
            waiting.remove(r)
            log.append({"name": r[0], "readers": r[2], "hour": hour, "week": -(-hour // 12)})
    return {"log": log, "hours": hour, "weeks": -(-hour // 12), "first": log[0]["week"], "readerWeeks": sum(x["readers"] * x["hour"] / 12 for x in log),
            "served": [sum(x["readers"] for x in log if x["hour"] <= w * 12) for w in (2, 4, 6, 8)]}


def main():
    node = json.load(open(sys.argv[1]))
    c = {"answers": {}, "naive": {}, "grids": {}}
    bys = [[]] + [[d] for d in DIMS] + [list(p) for p in itertools.combinations(DIMS, 2)]
    wheres = [{}, {"month": "2026-10"}, {"channel": "app"}, {"region": "Tokyo"}, {"category": "Tins"}, {"region": "Rest of Japan", "month": "2026-12"}]
    for m, by, w in itertools.product(METRICS, bys, wheres):
        k = f"{m}|{','.join(by)}|{','.join(f'{a}={b}' for a, b in w.items())}"
        c["answers"][k] = metric(m, by, w)
        c["naive"][k + "|join"] = metric(m, by, w, "join", False)
        c["naive"][k + "|once"] = metric(m, by, w, "once")
    for fan, last, tot in [("refuse", True, "ask"), ("once", True, "ask"), ("join", True, "ask"), ("refuse", False, "ask"), ("refuse", True, "add"), ("refuse", True, "average"), ("join", False, "add")]:
        rows = [{"metric": m, "cells": [state(m, d, fan, last, tot) for d in [None] + DIMS]} for m in METRICS]
        flat = [x for r in rows for x in r["cells"]]
        c["grids"][f"{fan}|{str(last).lower()}|{tot}"] = {"count": {k: flat.count(k) for k in ("right", "wrong", "refused", "overlap")}, "rows": rows}
    c["adds"] = [{"metric": m, "cells": ["refused" if isinstance(metric(m, [d]), str) else "yes" if near(sum(x[-1] for x in metric(m, [d])), metric(m)[0][0]) else "no" for d in DIMS]} for m in METRICS]
    c["oct"] = {**{k: october(p) for k, p in TOOLS.items()}, "agreed": october(AGREED), "all": possible({})}
    keys = list(AGREED)
    c["shrink"] = [possible({k: AGREED[k] for k in keys[:i]}) for i in range(5)]
    c["bridges"] = [bridge(p) for p in TOOLS.values()]
    c["score"] = {"sql": score(drafts()), "names": score(NAMES), "full": score(FULL)}
    c["drafts"] = drafts()
    c["roll"] = {f"{n}{s}": rollout(n, s) for n in PLANS for s in (1, 2, 3)}
    c["best"] = [min(rollout("", s, list(o))["readerWeeks"] for o in itertools.permutations(PLANS["reader"])) for s in (1, 2, 3)]

    lite = sqlite3.connect(":memory:")
    engines = {"sqlite " + sqlite3.sqlite_version: lambda q: lite.execute(q).fetchall()}
    try:
        import duckdb
        duck = duckdb.connect()
        engines["duckdb " + duckdb.__version__] = lambda q: duck.execute(q).fetchall()
    except ImportError:
        duck = None
    for t, v in T.items():
        text = {"order_id", "customer_id", "product_id", "region", "storefront", "category", "product_name", "ordered_on", "delivered_on", "snapshot_on", "channel", "status"}
        ddl = ", ".join(f"{x} {'TEXT' if x in text else 'DOUBLE'}" for x in v["cols"])
        for db in (lite, duck):
            if db:
                db.execute(f"CREATE TABLE {t} ({ddl})")
                db.executemany(f"INSERT INTO {t} VALUES ({','.join('?' * len(v['cols']))})", v["rows"])
    bad = 0
    for name, go in engines.items():
        miss = [x["key"] for x in node["sql"] if not same([list(r) for r in go(x["sql"])], x["rows"])]
        bad += len(miss)
        print(f"{name}: ran {len(node['sql'])} compiled queries, {len(miss)} differ", miss[:5], file=sys.stderr)
    json.dump(c, sys.stdout, indent=1)
    sys.exit(1 if bad else 0)


main()
