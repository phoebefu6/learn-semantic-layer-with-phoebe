/* learn-semantic-layer-with-phoebe - the widgets. Every number comes from SML_LIVE, computed on this page. */
(function () {
  "use strict";
  var A = window.SML_LIVE;
  if (!A) return;

  function el(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  function commas(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function gbp(v) { var p = v.toFixed(2).split("."); return "\u00a3" + commas(p[0]) + "." + p[1]; }
  function show(v, m) {
    if (v === null || v === undefined) return "no number";
    if (typeof v !== "number") return String(v);
    if (A.FMT[m] === "gbp") return gbp(v);
    if (A.FMT[m] === "pct") return (v * 100).toFixed(1) + "%";
    return Math.abs(v - Math.round(v)) < 1e-9 ? commas(String(Math.round(v))) : v.toFixed(2);
  }
  function cell(v, col) { return /revenue|value|total/.test(col) && typeof v === "number" ? gbp(v) : A.FMT[col] ? show(v, col) : show(v); }
  function head(box, title, rail) { add(box, el("h4", "sml-title", title), el("p", "sml-rail", rail)); }
  function label(t) { return el("p", "sml-label", t); }
  function pills(items, cur, onPick, name) {
    var row = el("div", "sml-pills"); row.setAttribute("role", "group"); row.setAttribute("aria-label", name);
    items.forEach(function (it) {
      var on = it.key === cur, b = el("button", "sml-pill" + (on ? " is-on" : "") + (it.warn ? " is-warn" : ""), it.label);
      b.type = "button"; b.dataset.key = name + ":" + it.key; b.setAttribute("aria-pressed", on ? "true" : "false");
      b.addEventListener("click", function () { onPick(it.key); }); row.appendChild(b);
    });
    return row;
  }
  function select(opts, cur, onPick, name) {
    var l = el("label", "sml-sel"), s = el("select"); s.dataset.key = "sel:" + name; l.appendChild(el("span", null, name));
    opts.forEach(function (o) { var x = el("option", null, o.label); x.value = o.key; if (o.key === cur) x.selected = true; s.appendChild(x); });
    s.addEventListener("change", function () { onPick(s.value); });
    return add(l, s);
  }
  function button(text, key, fn, cls) { var b = el("button", "sml-pill " + (cls || "is-go"), text); b.type = "button"; b.dataset.key = key; b.addEventListener("click", fn); return b; }
  function sql(t) { return el("pre", "sml-sql", t); }
  function fold(title, node) { var d = el("details", "sml-fold"); add(d, el("summary", null, title), node); return d; }
  function table(cols, rows, foot, cls) {
    var t = el("table", "sml-mini " + (cls || "")), h = el("tr");
    cols.forEach(function (c) { h.appendChild(el("th", null, c)); }); t.appendChild(h);
    rows.forEach(function (r) { var tr = el("tr"); r.forEach(function (v) { tr.appendChild(v && v.nodeType ? add(el("td"), v) : el("td", null, v)); }); t.appendChild(tr); });
    if (foot) { var f = el("tr", "sml-foot " + (foot.bad ? "is-bad" : "")); foot.cells.forEach(function (v) { f.appendChild(el("td", null, v)); }); t.appendChild(f); }
    return add(el("div", "tablescroll sml-scroll"), t);
  }
  function verdict(kind, big, small) { var v = el("div", "sml-result is-" + kind); v.setAttribute("aria-live", "polite"); add(v, el("p", "sml-big", big), small ? el("p", "sml-small", small) : null); return v; }
  function mount(id, draw) {
    var box = document.getElementById(id); if (!box) return;
    box.classList.add("sml-box");
    var again = function () {
      var a = document.activeElement, f = a && box.contains(a) ? a.dataset.key : null, open = Array.prototype.map.call(box.querySelectorAll("details.sml-fold"), function (d) { return d.open; });
      box.innerHTML = ""; draw(box, again);
      box.querySelectorAll("details.sml-fold").forEach(function (d, i) { if (open[i]) d.open = true; });
      if (f) box.querySelectorAll("[data-key]").forEach(function (n) { if (n.dataset.key === f) n.focus(); });
    };
    again();
  }
  var N = A.ROWS.orders.rows.length, ROWNOTE = N + " constructed orders from October to December 2026";
  function copy(o) { return Object.assign({}, o); }
  function samePick(a, b) { return Object.keys(b).every(function (k) { return a[k] === b[k]; }); }

  /* ---------- session 1: one month, three tools ---------- */
  var oc = copy(A.TOOLS[0].pick);
  mount("sml-october", function (box, again) {
    head(box, "October revenue, one choice at a time", "Computed here: each number is a query over the same " + ROWNOTE + ". Assumed: the shop, its orders, and the three tools.");
    var hit = A.TOOLS.filter(function (t) { return samePick(oc, t.pick); })[0], agreed = samePick(oc, A.AGREED), cur = hit ? hit.key : agreed ? "agreed" : "own";
    box.appendChild(pills(A.TOOLS.map(function (t) { return { key: t.key, label: t.name }; }).concat([{ key: "agreed", label: "The written definition" }]), cur, function (k) { oc = copy(k === "agreed" ? A.AGREED : A.TOOLS.filter(function (t) { return t.key === k; })[0].pick); again(); }, "Start from"));
    var row = el("div", "sml-row");
    A.CLAUSES.forEach(function (c) { row.appendChild(select(c.opts, oc[c.key], function (v) { oc[c.key] = v; again(); }, c.name)); });
    box.appendChild(row);
    var v = A.oct(oc), b = A.oct(A.AGREED), d = v - b;
    box.appendChild(verdict(Math.abs(d) < 0.005 ? "good" : "mid", "October revenue: " + gbp(v), Math.abs(d) < 0.005 ? "This is the written definition: goods only, delivered orders, by the day of the order, from the orders table alone." : gbp(Math.abs(d)) + (d > 0 ? " above" : " below") + " the written definition, " + gbp(b) + "."));
    var br = A.bridge(oc, A.AGREED), names = {}; A.CLAUSES.forEach(function (c) { names[c.key] = c; });
    if (br.length > 1) {
      box.appendChild(label("Where the gap comes from"));
      box.appendChild(table(["Change one choice", "To", "Effect", "Revenue"], br.map(function (x, i) { if (!i) return ["start here", "", "", gbp(x.value)]; var c = names[x.label], y = x.value - br[i - 1].value; return [c.name.replace("Which ", "the "), c.opts.filter(function (o) { return o.key === A.AGREED[x.label]; })[0].label, (y < 0 ? "- " : "+ ") + gbp(Math.abs(y)), gbp(x.value)]; })));
    }
    box.appendChild(fold("See the query", sql(A.octSql(oc))));
  });

  /* ---------- session 2: how many answers are left ---------- */
  var cl = {};
  mount("sml-clauses", function (box, again) {
    head(box, "How many answers does this definition allow?", "Computed here: every reading that your definition still allows is run as a query over the same " + ROWNOTE + ". Four open choices give 24 readings.");
    A.CLAUSES.forEach(function (c) {
      box.appendChild(label(c.name));
      box.appendChild(pills([{ key: "open", label: "not written down", warn: true }].concat(c.opts), cl[c.key] || "open", function (k) { if (k === "open") delete cl[c.key]; else cl[c.key] = k; again(); }, c.name));
    });
    var p = A.possible(cl), lo = p.values[0], hi = p.values[p.values.length - 1], n = p.values.length;
    box.appendChild(verdict(n === 1 ? "good" : "mid", n === 1 ? "One answer: " + gbp(lo) : n + " different answers, from " + gbp(lo) + " to " + gbp(hi), p.ways + (p.ways === 1 ? " reading is" : " readings are") + " still allowed." + (n === 1 && !samePick(cl, A.AGREED) && Object.keys(cl).length === 4 ? " One answer is not yet the right one. This is not the definition Kettle & Co agreed on." : "")));
    var s = el("div", "sml-strip"); s.setAttribute("aria-hidden", "true");
    p.values.forEach(function (v) { var i = el("i"); i.style.left = (2 + (v - 2900) / 5000 * 96) + "%"; s.appendChild(i); });
    add(box, s, add(el("div", "sml-scale"), el("span", null, "\u00a32,900"), el("span", null, "\u00a37,900")));
  });
  mount("sml-adds", function (box) {
    head(box, "Can I add up the rows?", "Computed here: the metric is asked for once per row and once in total. Yes means the rows add up to the total.");
    var W = { yes: "yes", no: "no", refused: "not offered" };
    box.appendChild(table(["Metric"].concat(A.DIMS.map(function (d) { return "by " + d; })), A.adds().map(function (r) { return [r.metric].concat(r.cells.map(function (c) { return el("span", "sml-tag is-" + c, W[c]); })); }), null, "sml-wide"));
  });

  /* ---------- session 3: write the file ---------- */
  var txt = A.STARTER, bq = { metric: "revenue", by: "none" };
  var GOALS = [
    { t: "Revenue in total", q: { metric: "revenue" } }, { t: "Average order value", q: { metric: "average_order_value" } }, { t: "Revenue by region", q: { metric: "revenue", by: ["region"] } },
    { t: "Product revenue by category", q: { metric: "product_revenue", by: ["category"] } }, { t: "Active customers by month", q: { metric: "active_customers", by: ["month"] } }];
  mount("sml-build", function (box, again) {
    head(box, "Write the file, then ask it questions", "Computed here: your file is read, checked against the real rows, turned into SQL and run. The format is a small teaching format, not the format of any product. Nothing leaves the page.");
    var ta = el("textarea", "sml-ta"); ta.value = txt; ta.spellcheck = false; ta.dataset.key = "ta"; ta.setAttribute("aria-label", "Your definition file"); ta.addEventListener("input", function () { txt = ta.value; });
    add(box, ta, add(el("div", "sml-pills"), button("Check and run", "check", again), button("Load the first draft", "starter", function () { txt = A.STARTER; again(); }, ""), button("Load the finished file", "full", function () { txt = A.FULL; again(); }, "")));
    var d;
    try { d = A.parseYaml(txt); } catch (e) { if (e.line === undefined) throw e; box.appendChild(verdict("bad", "Line " + e.line + ": " + e.message + ".")); return; }
    var probs = A.validate(d);
    if (probs.length) {
      var v = verdict("bad", probs.length + (probs.length === 1 ? " thing to fix" : " things to fix")), u = el("ul", "sml-list");
      probs.forEach(function (p) { u.appendChild(el("li", null, p.where + " " + p.msg + ".")); }); box.appendChild(add(v, u)); return;
    }
    var joins = d.tables.reduce(function (n, t) { return n + (t.joins ? t.joins.length : 0); }, 0), keys = d.tables.filter(function (t) { return t.key; }).length;
    box.appendChild(verdict("good", "The file holds together", d.tables.length + (d.tables.length === 1 ? " table, " : " tables, ") + keys + (keys === 1 ? " key" : " keys") + " tested for repeats, " + joins + (joins === 1 ? " join, " : " joins, ") + d.metrics.length + (d.metrics.length === 1 ? " metric." : " metrics.")));
    var two = el("div", "sml-two"), g = el("div"), a = el("div"), ul = el("ul", "sml-list"), done = 0;
    GOALS.forEach(function (x) { var r = A.ask(d, x.q), w = A.ask(A.DEF, x.q), ok = r.ok && JSON.stringify(r.rows.map(rnd)) === JSON.stringify(w.rows.map(rnd)); if (ok) done++; ul.appendChild(el("li", ok ? "is-yes" : "is-no", x.t + ": " + (ok ? (x.q.by ? "right, " + r.rows.length + " rows" : "right, " + show(r.rows[0][0], x.q.metric)) : r.ok ? "runs, but not the agreed number" : r.refused === "unknown" ? "not in the file yet" : r.msg))); });
    add(g, label(done + " of 5 questions answered"), ul); two.appendChild(g);
    if (!d.metrics.some(function (m) { return m.name === bq.metric; })) bq.metric = d.metrics[0].name;
    var dims = A.dimensions(d); if (dims.indexOf(bq.by) < 0) bq.by = "none";
    a.appendChild(label("Ask your own"));
    a.appendChild(add(el("div", "sml-row"), select(d.metrics.map(function (m) { return { key: m.name, label: m.name }; }), bq.metric, function (x) { bq.metric = x; again(); }, "metric"), select([{ key: "none", label: "nothing" }].concat(dims.map(function (x) { return { key: x, label: x }; })), bq.by, function (x) { bq.by = x; again(); }, "split by")));
    var r = A.ask(d, { metric: bq.metric, by: bq.by === "none" ? [] : [bq.by] });
    if (r.ok) add(a, table(r.cols, r.rows.map(function (x) { return x.map(function (c, i) { return cell(c, r.cols[i]); }); })), fold("See the SQL it wrote", sql(r.sql))); else a.appendChild(verdict("mid", "Refused", r.msg.charAt(0).toUpperCase() + r.msg.slice(1)));
    two.appendChild(a); box.appendChild(two);
  });
  function rnd(r) { return r.map(function (x) { return typeof x === "number" ? Math.round(x * 1e6) / 1e6 : x; }); }

  /* ---------- session 4: the bench ---------- */
  var FANS = [{ key: "refuse", label: "Refuse the question" }, { key: "once", label: "Count each order once" }, { key: "join", label: "Just join", warn: true }];
  var TOT = [{ key: "ask", label: "Ask the layer again" }, { key: "add", label: "Add up the rows", warn: true }, { key: "average", label: "Average the rows", warn: true }];
  var st = { metric: "average_order_value", by: "region", region: "", month: "", channel: "", fan: "refuse", last: true, total: "ask", all: false };
  var PRE = [
    { key: "clean", label: "A question done right", s: { metric: "average_order_value", by: "region", fan: "refuse", last: true, total: "ask" } },
    { key: "ratio", label: "Trap 1: add up a ratio", warn: true, s: { metric: "average_order_value", by: "region", fan: "refuse", last: true, total: "add" } },
    { key: "fan", label: "Trap 2: a join that repeats rows", warn: true, s: { metric: "revenue", by: "category", fan: "join", last: true, total: "ask" } },
    { key: "stock", label: "Trap 3: add up a stock", warn: true, s: { metric: "active_subscribers", by: "region", fan: "refuse", last: false, total: "ask" } }];
  var vals = function (t, c) { var i = A.ROWS[t].cols.indexOf(c), o = {}; A.ROWS[t].rows.forEach(function (r) { o[r[i]] = 1; }); return Object.keys(o).sort(); };
  var MONTHS = [{ key: "", label: "all three" }, { key: "2026-10", label: "October" }, { key: "2026-11", label: "November" }, { key: "2026-12", label: "December" }];
  function any(l) { return [{ key: "", label: "all" }].concat(l.map(function (x) { return { key: x, label: x }; })); }
  mount("sml-bench", function (box, again) {
    head(box, "The metric bench", "Computed here: one definition file, turned into SQL, run over " + ROWNOTE + ", 744 order lines and 13 weekly subscriber counts. Assumed: all of the rows.");
    var pre = PRE.filter(function (p) { return samePick(st, p.s) && !st.region && !st.month && !st.channel; })[0];
    box.appendChild(pills(PRE, pre ? pre.key : "", function (k) { Object.assign(st, PRE.filter(function (p) { return p.key === k; })[0].s, { region: "", month: "", channel: "" }); again(); }, "Start from"));
    box.appendChild(label("1 \u00b7 The question"));
    box.appendChild(add(el("div", "sml-row"),
      select(A.METRICS.map(function (m) { return { key: m, label: m }; }), st.metric, function (v) { st.metric = v; again(); }, "metric"),
      select([{ key: "", label: "nothing" }].concat(A.DIMS.map(function (d) { return { key: d, label: d }; })), st.by, function (v) { st.by = v; again(); }, "split by"),
      select(any(vals("regions", "region")), st.region, function (v) { st.region = v; again(); }, "region"), select(MONTHS, st.month, function (v) { st.month = v; again(); }, "month"), select(any(vals("orders", "channel")), st.channel, function (v) { st.channel = v; again(); }, "channel")));
    box.appendChild(label("2 \u00b7 When a join would repeat rows"));
    box.appendChild(pills(FANS, st.fan, function (k) { st.fan = k; again(); }, "Join rule"));
    box.appendChild(label("3 \u00b7 The total row"));
    box.appendChild(pills(TOT, st.total, function (k) { st.total = k; again(); }, "Total row"));
    var tk = el("label", "sml-tick"), c = el("input"); c.type = "checkbox"; c.checked = st.last; c.dataset.key = "last"; c.addEventListener("change", function () { st.last = c.checked; again(); });
    box.appendChild(add(el("div", "sml-row"), add(tk, c, el("span", null, "Obey last_over: count subscribers on the last Sunday only"))));

    var q = { metric: st.metric, by: st.by ? [st.by] : [], where: {} }; ["region", "month", "channel"].forEach(function (k) { if (st[k]) q.where[k] = st[k]; });
    var a = A.answer(q, { fan: st.fan, last: st.last, total: st.total });
    if (a.state === "refused") box.appendChild(verdict("mid", "Refused. No number.", a.r.msg.charAt(0).toUpperCase() + a.r.msg.slice(1) + (a.r.refused === "fan-out" && /revenue/.test(st.metric) ? " Ask for product_revenue instead: it lives on the order lines." : "")));
    else {
      var t = show(a.total, st.metric), tt = show(a.trueTotal, st.metric), many = a.r.rows.length > 1 || st.by;
      var line = a.state === "wrong" ? (many ? "Total " : "") + t + ". The right number is " + tt + "." : (many ? "Total " : "") + t + ". Right.";
      if (a.state === "overlap") line = "Total " + tt + ", but the rows add up to more than that.";
      if (a.state === "wrong" && a.totalOk) line = "The total is right. The rows are not.";
      if (!a.r.rows.length) line = "No rows match.";
      box.appendChild(verdict(a.state === "wrong" ? "bad" : a.state === "overlap" ? "mid" : "good", line, a.state === "wrong" ? (typeof a.total === "number" && a.trueTotal && !a.totalOk ? "Off by a factor of " + (a.total / a.trueTotal).toFixed(2) + ". The query ran without an error." : "The query ran without an error.") : a.state === "overlap" ? "An order with a tin and a teapot counts in both categories. Each order counts once per row." : null));
      if (a.r.rows.length && many) {
        var cols = a.r.cols.slice(), rows = a.r.rows.map(function (r, i) { var o = r.map(function (v, k) { return cell(v, a.r.cols[k]); }); if (!a.rowsOk) o.push(a.truth.rows[i] ? cell(a.truth.rows[i][1], cols[1]) : ""); return o; });
        if (!a.rowsOk) cols.push("right number");
        box.appendChild(table(cols, rows, { cells: ["total"].concat([t]).concat(a.rowsOk ? [] : [tt]), bad: !a.totalOk }));
      }
      box.appendChild(fold("See the SQL it wrote", sql(a.sql)));
    }
    box.appendChild(add(el("div", "sml-pills"), button(st.all ? "Hide the sixty questions" : "Ask all sixty questions with these settings", "all", function () { st.all = !st.all; again(); })));
    if (st.all) {
      var g = A.grid({ fan: st.fan, last: st.last, total: st.total }), W = { right: "right", wrong: "wrong", refused: "refused", overlap: "overlap" };
      box.appendChild(verdict(g.count.wrong ? "bad" : "good", g.count.right + " right, " + g.count.wrong + " wrong, " + g.count.refused + " refused" + (g.count.overlap ? ", " + g.count.overlap + " with overlapping rows" : ""), "Ten metrics, asked in total and split five ways. The region, month and channel filters above are not used here."));
      box.appendChild(table(["Metric", "total"].concat(A.DIMS), g.rows.map(function (r) { return [r.metric].concat(r.cells.map(function (x) { return el("span", "sml-tag is-" + x, W[x]); })); }), null, "sml-wide"));
    }
  });
  var th = { metric: "average_order_value", tool: "dbt" }, TT = { dbt: ["dbt", A.toDbt], cube: ["Cube", A.toCube], look: ["LookML", A.toLook] };
  mount("sml-three", function (box, again) {
    head(box, "One definition, three ways to write it", "Written here by a small translator that follows each product's documentation. The result was not run inside dbt, Cube or Looker. Check it before you use it.");
    box.appendChild(pills(Object.keys(TT).map(function (k) { return { key: k, label: TT[k][0] }; }), th.tool, function (k) { th.tool = k; again(); }, "Product"));
    box.appendChild(add(el("div", "sml-row"), select(A.METRICS.map(function (m) { return { key: m, label: m }; }), th.metric, function (v) { th.metric = v; again(); }, "metric")));
    box.appendChild(sql(TT[th.tool][1](A.DEF, th.metric)));
  });

  /* ---------- session 5: what an assistant may ask ---------- */
  var WAY = [{ key: "sql", label: "Writes its own SQL", warn: true }, { key: "names", label: "Asks the layer, names only" }, { key: "full", label: "Asks the layer, with descriptions" }];
  var SW = { right: "right", wrong: "wrong, no error", refused: "refused" };
  var ak = { way: "sql", i: 0, own: "{ \"metric\": \"revenue\", \"by\": [\"category\"] }", ran: false };
  function pretty(r) { var o = {}; o.metric = r.metric; if (r.by) o.by = r.by; if (r.where) o.where = r.where; return JSON.stringify(o); }
  function result(r) { return r.ok ? table(r.cols, r.rows.map(function (x) { return x.map(function (c, i) { return cell(c, r.cols[i]); }); })) : el("p", "sml-say", r.msg.charAt(0).toUpperCase() + r.msg.slice(1)); }
  mount("sml-ask", function (box, again) {
    head(box, "Eight questions, three ways to answer", "Computed here: every query and request is run on the same rows. Written by hand: the SQL drafts and the requests. No AI model runs on this page, so the scores say nothing about any model.");
    box.appendChild(pills(WAY, ak.way, function (k) { ak.way = k; again(); }, "The assistant"));
    var s = A.score(ak.way), c = s.count;
    box.appendChild(verdict(c.wrong > 1 ? "bad" : c.wrong ? "mid" : "good", c.right + " right, " + c.wrong + " wrong with no error, " + c.refused + " refused", "A refusal counts as right when no honest answer exists."));
    box.appendChild(table(["Question", "Result"], A.QS.map(function (q, i) { var b = button(q.q, "q" + i, function () { ak.i = i; again(); }, "sml-link" + (ak.i === i ? " is-cur" : "")); return [b, el("span", "sml-tag is-" + s.list[i], SW[s.list[i]])]; }), null, "sml-wide sml-q"));
    var j = A.judge(ak.i, ak.way), two = el("div", "sml-two"), l = el("div"), r = el("div");
    add(l, label(ak.way === "sql" ? "What it ran" : "What it asked"), sql(j.req ? pretty(j.req) : j.r.sql));
    add(l, label("What came back"), result(j.r)); add(r, label("What the question needed"), j.want ? result(j.want) : el("p", "sml-say", "No table links a subscriber to a channel. The honest answer is that nobody knows."));
    add(box, add(two, l, r));
    box.appendChild(label("Send your own request"));
    var ta = el("textarea", "sml-ta sml-short"); ta.value = ak.own; ta.spellcheck = false; ta.dataset.key = "own"; ta.setAttribute("aria-label", "Your request as JSON"); ta.addEventListener("input", function () { ak.own = ta.value; });
    add(box, ta, add(el("div", "sml-pills"), button("Send it", "send", function () { ak.ran = true; again(); })));
    if (ak.ran) {
      var q; try { q = JSON.parse(ak.own); } catch (e) { box.appendChild(verdict("bad", "That is not valid JSON.", "Use double quotes, and a comma between the parts.")); return; }
      if (!q || typeof q !== "object" || typeof q.metric !== "string" || (q.where && typeof q.where !== "object")) { box.appendChild(verdict("bad", "A request needs a metric.", "For example { \"metric\": \"units\", \"by\": [\"month\"] }")); return; }
      var o = A.ask(A.DEF, q); box.appendChild(verdict(o.ok ? "good" : "mid", o.ok ? "Answered" : "Refused", o.ok ? "A valid request. Whether it was the right question is up to you." : null)); box.appendChild(result(o)); if (o.ok) box.appendChild(fold("See the SQL it wrote", sql(o.sql)));
    }
  });

  /* ---------- session 6: which number first ---------- */
  var ro = { plan: "reader", slow: 1, own: [] }, HEADS = ["revenue", "average_order_value", "active_customers", "active_subscribers", "product_revenue", "units", "refund_rate"];
  mount("sml-roll", function (box, again) {
    head(box, "Which number first?", "Computed here: a simple plan in hours. Assumed: ten reports, their readers, the hours for each step, and a team with 12 hours a week for this work. Do the sum with your own reports before you trust an order.");
    box.appendChild(pills(Object.keys(A.ORDERS).map(function (k) { return { key: k, label: A.ORDERS[k].label, warn: k === "rebuild" }; }).concat([{ key: "own", label: "My own order" }]), ro.plan, function (k) { ro.plan = k; again(); }, "Plan"));
    box.appendChild(label("Agreeing on a definition takes"));
    box.appendChild(pills([{ key: 1, label: "the planned hours" }, { key: 2, label: "twice as long" }, { key: 3, label: "three times as long" }], ro.slow, function (k) { ro.slow = k; again(); }, "Effort"));
    var own = ro.plan === "own", o = own ? { order: ro.own, mode: "stepwise" } : A.ORDERS[ro.plan];
    if (own) {
      box.appendChild(label("Click the metrics in the order you want. " + ro.own.length + " of 7 picked"));
      var r1 = el("div", "sml-pills"); HEADS.forEach(function (m) { var i = ro.own.indexOf(m); r1.appendChild(button((i >= 0 ? (i + 1) + " \u00b7 " : "") + m, "h" + m, function () { if (i >= 0) ro.own.splice(i, 1); else ro.own.push(m); again(); }, i >= 0 ? "is-on" : "")); }); box.appendChild(r1);
    }
    var r = A.rollout(o.order, o.mode, ro.slow);
    box.appendChild(verdict(ro.plan === "rebuild" ? "bad" : "good", "First report moved in week " + r.first + ". All ten in week " + r.weeks + ".", commas(String(Math.round(r.readerWeeks))) + " reader-weeks spent on old numbers. After 4 weeks, " + r.served(4) + " of " + r.readers + " readers see the agreed number."));
    box.appendChild(table(["Week", "Report moved", "Readers"], r.log.map(function (x) { return [x.week, x.name, x.readers]; })));
  });
})();
