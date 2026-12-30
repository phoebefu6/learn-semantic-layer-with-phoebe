"""Write the constructed Kettle & Co rows: assets/sml-rows.js and materials/sml-rows.json. Fixed seed, no real data.

    python3 materials/sml_build_rows.py
"""
import datetime as dt
import json
import pathlib
import random

R = random.Random(20261230)
HERE = pathlib.Path(__file__).parent
REGIONS = [("London", "UK"), ("Rest of UK", "UK"), ("Tokyo", "Japan"), ("Rest of Japan", "Japan")]
SHARE = {"London": 0.40, "Rest of UK": 0.29, "Tokyo": 0.22, "Rest of Japan": 0.09}
PRODUCTS = [  # id, name, category, UK price, Japan price (yen at 190 to the pound)
    ("P1", "Breakfast tin 100 g", "Tins", 9.50, 9.47), ("P2", "Sencha tin 100 g", "Tins", 9.50, 9.47),
    ("P3", "Breakfast caddy 250 g", "Caddies", 20.50, 20.53), ("P4", "Sencha caddy 250 g", "Caddies", 20.50, 20.53),
    ("P5", "Glass teapot", "Teaware", 24.00, 25.26), ("P6", "Cup", "Teaware", 8.50, 8.42),
    ("P7", "Gift box", "Gifts", 32.00, 33.68)]
WEIGHT = {"London": [9, 6, 3, 2, 1, 2, 1], "Rest of UK": [8, 4, 3, 2, 1, 2, 1], "Tokyo": [3, 7, 2, 3, 2, 2, 2], "Rest of Japan": [1, 3, 2, 4, 3, 1, 4]}
LINES = {"London": [6, 3, 1], "Rest of UK": [5, 4, 1], "Tokyo": [4, 4, 2], "Rest of Japan": [2, 4, 4]}

customers = []
for i in range(210):
    customers.append((f"C{i + 1:03d}", R.choices([r for r, _ in REGIONS], [SHARE[r] for r, _ in REGIONS])[0]))
START, DAYS = dt.date(2026, 10, 1), 92
orders, lines, n = [], [], 0
for d in range(DAYS):
    day = START + dt.timedelta(d)
    k = R.choice([3, 4, 5, 5, 6]) + (1 if day.month == 11 else 0) + (R.choice([1, 2, 3]) if day.month == 12 and day.day < 22 else 0)
    for _ in range(k):
        n += 1
        # a few customers come back often, so months share customers
        c = customers[min(int(R.expovariate(1 / 62)), 209)] if R.random() < 0.75 else R.choice(customers)
        region = c[1]
        oid = f"K{n:04d}"
        picked = []
        for _ in range(R.choices([1, 2, 3], LINES[region])[0]):
            p = R.choices(PRODUCTS, WEIGHT[region])[0]
            if p[0] not in picked:
                picked.append(p[0])
                q = R.choices([1, 2, 3], [7, 2, 1])[0]
                price = p[3] if region in ("London", "Rest of UK") else p[4]
                lines.append((oid, p[0], q, round(q * price, 2)))
        goods = round(sum(x[3] for x in lines if x[0] == oid), 2)
        fee = 0.0 if goods >= 30 else 3.50
        channel = R.choices(["web", "app"], [6, 4] if region != "Tokyo" else [4, 6])[0]
        bad = 0.05 + (0.05 if channel == "app" else 0) + (0.06 if region == "Rest of Japan" else 0)
        x = R.random()
        status = "refunded" if x < bad else "cancelled" if x < bad + 0.06 else "delivered"
        wait = R.choice([1, 2, 2, 3]) if region in ("London", "Rest of UK") else R.choice([3, 4, 5, 7])
        done = None if status == "cancelled" else (day + dt.timedelta(wait)).isoformat()
        orders.append((oid, c[0], day.isoformat(), done, channel, status, goods, fee, round(goods + fee, 2)))
weeks = []
level = {"London": 96, "Rest of UK": 71, "Tokyo": 48, "Rest of Japan": 17}
day = dt.date(2026, 10, 4)
while day <= dt.date(2026, 12, 27):
    for r, _ in REGIONS:
        level[r] += R.choice([0, 1, 1, 2, 3]) if r != "Rest of UK" else R.choice([-2, -1, 0, 0, 1])
        weeks.append((day.isoformat(), r, level[r]))
    day += dt.timedelta(7)

sent = {o[0]: int(o[5] == "delivered") for o in orders}  # a flag copied onto each line, as a nightly job would
T = {
    "regions": {"cols": ["region", "storefront"], "rows": REGIONS},
    "customers": {"cols": ["customer_id", "region"], "rows": customers},
    "products": {"cols": ["product_id", "product_name", "category"], "rows": [p[:3] for p in PRODUCTS]},
    "orders": {"cols": ["order_id", "customer_id", "ordered_on", "delivered_on", "channel", "status", "goods_value", "delivery_fee", "total"], "rows": orders},
    "order_lines": {"cols": ["order_id", "product_id", "qty", "amount", "delivered"], "rows": [x + (sent[x[0]],) for x in lines]},
    "subscriber_weeks": {"cols": ["snapshot_on", "region", "subscribers"], "rows": weeks},
}
out = json.dumps(T, separators=(",", ":"))
(HERE / "sml-rows.json").write_text(out + "\n")
(HERE.parent / "assets" / "sml-rows.js").write_text(
    "/* Constructed Kettle & Co rows, October to December 2026. Amounts in pounds; yen at a constructed 190 to the pound. */\n"
    "(function (r) { if (typeof module !== \"undefined\") module.exports = r; else window.SML_ROWS = r; })(" + out + ");\n")
print({k: len(v["rows"]) for k, v in T.items()}, len(out))
