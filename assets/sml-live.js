/* learn-semantic-layer-with-phoebe - the engine. Plain JS, no network.
   1. a small SQL engine that runs over the shipped rows
   2. a reader for metric definitions written in a small YAML-like form
   3. a compiler: definition + question in, SQL out
   Nothing here copies code from dbt, Cube or Looker. */
(function (root) {
  "use strict";
  var ROWS = typeof module !== "undefined" && module.exports ? require("./sml-rows.js") : root.SML_ROWS;

  /* ================= 1. SQL ================= */
  var KEYWORDS = /^(select|distinct|from|left|inner|join|on|where|group|by|order|as|and|or|not|is|null|in|case|when|then|else|end)$/i;
  function lex(s) {
    var out = [], re = /\s+|('(?:[^']|'')*')|(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|<>|!=|[-+*\/=<>(),.])/g, i = 0, m;
    while (i < s.length) {
      re.lastIndex = i; m = re.exec(s);
      if (!m || m.index !== i) throw new Error("cannot read \"" + s.slice(i, i + 12) + "\"");
      i = re.lastIndex;
      if (m[1]) out.push({ t: "str", v: m[1].slice(1, -1).replace(/''/g, "'") });
      else if (m[2]) out.push({ t: "num", v: +m[2] });
      else if (m[3]) out.push(KEYWORDS.test(m[3]) ? { t: "kw", v: m[3].toLowerCase() } : { t: "id", v: m[3] });
      else if (m[4]) out.push({ t: "op", v: m[4] });
    }
    return out;
  }
  function Parser(s) { this.k = lex(s); this.i = 0; }
  Parser.prototype = {
    peek: function (v) { var x = this.k[this.i]; return !!x && x.t !== "str" && x.t !== "id" && x.v === v; },
    eat: function (v) { if (this.peek(v)) { this.i++; return true; } return false; },
    need: function (v) { if (!this.eat(v)) throw new Error("expected " + v.toUpperCase() + (this.k[this.i] ? " before " + this.k[this.i].v : " at the end")); },
    ident: function () { var x = this.k[this.i]; if (!x || x.t !== "id") throw new Error("expected a name" + (x ? " before " + x.v : " at the end")); this.i++; return x.v; },
    done: function () { if (this.i < this.k.length) throw new Error("did not expect " + this.k[this.i].v); },
    select: function () {
      var q = { items: [], joins: [], group: [], order: [] };
      this.need("select"); q.distinct = this.eat("distinct");
      do { var e = this.expr(); q.items.push({ e: e, as: this.eat("as") ? this.ident() : e.k === "col" ? e.c : "value" }); } while (this.eat(","));
      this.need("from"); q.from = this.source();
      while (this.peek("left") || this.peek("inner") || this.peek("join")) {
        var left = this.eat("left"); if (!left) this.eat("inner");
        this.need("join"); var src = this.source(); this.need("on"); q.joins.push({ left: left, src: src, on: this.expr() });
      }
      if (this.eat("where")) q.where = this.expr();
      if (this.eat("group")) { this.need("by"); do q.group.push(this.expr()); while (this.eat(",")); }
      if (this.eat("order")) { this.need("by"); do q.order.push(this.ident()); while (this.eat(",")); }
      return q;
    },
    source: function () {
      if (this.eat("(")) { var q = this.select(); this.need(")"); this.need("as"); return { q: q, as: this.ident() }; }
      var n = this.ident(); return { table: n, as: this.eat("as") ? this.ident() : n };
    },
    expr: function () { var a = this.and(); while (this.eat("or")) a = { k: "or", a: a, b: this.and() }; return a; },
    and: function () { var a = this.not(); while (this.eat("and")) a = { k: "and", a: a, b: this.not() }; return a; },
    not: function () { return this.eat("not") ? { k: "not", a: this.not() } : this.cmp(); },
    cmp: function () {
      var a = this.sum(), ops = ["=", "!=", "<>", "<=", ">=", "<", ">"], i;
      if (this.eat("is")) { var n = this.eat("not"); this.need("null"); return { k: "isnull", a: a, n: n }; }
      if (this.eat("in")) { this.need("("); var l = []; do l.push(this.sum()); while (this.eat(",")); this.need(")"); return { k: "in", a: a, l: l }; }
      for (i = 0; i < ops.length; i++) if (this.eat(ops[i])) return { k: "cmp", o: ops[i], a: a, b: this.sum() };
      return a;
    },
    sum: function () { var a = this.mul(); for (;;) { if (this.eat("+")) a = { k: "ar", o: "+", a: a, b: this.mul() }; else if (this.eat("-")) a = { k: "ar", o: "-", a: a, b: this.mul() }; else return a; } },
    mul: function () { var a = this.prim(); for (;;) { if (this.eat("*")) a = { k: "ar", o: "*", a: a, b: this.prim() }; else if (this.eat("/")) a = { k: "ar", o: "/", a: a, b: this.prim() }; else return a; } },
    prim: function () {
      var x = this.k[this.i], e;
      if (!x) throw new Error("the expression stops too early");
      if (x.t === "num" || x.t === "str") { this.i++; return { k: "lit", v: x.v }; }
      if (this.eat("null")) return { k: "lit", v: null };
      if (this.eat("-")) return { k: "ar", o: "-", a: { k: "lit", v: 0 }, b: this.prim() };
      if (this.eat("(")) { e = this.expr(); this.need(")"); return e; }
      if (this.eat("case")) {
        var w = []; while (this.eat("when")) { var c = this.expr(); this.need("then"); w.push([c, this.expr()]); }
        e = { k: "case", w: w, e: this.eat("else") ? this.expr() : { k: "lit", v: null } }; this.need("end"); return e;
      }
      var n = this.ident();
      if (this.eat("(")) {
        var f = n.toUpperCase(), d = false, args = [];
        if (this.eat("*")) args = null; else { d = this.eat("distinct"); do args.push(this.expr()); while (this.eat(",")); }
        this.need(")");
        if (AGG[f]) return { k: "agg", f: f, d: d, a: args && args[0] };
        if (!FN[f]) throw new Error("no function called " + n);
        return { k: "fn", f: f, a: args };
      }
      return this.eat(".") ? { k: "col", t: n, c: this.ident() } : { k: "col", c: n };
    }
  };
  var AGG = { SUM: 1, COUNT: 1, MIN: 1, MAX: 1, AVG: 1 };
  var FN = {
    SUBSTR: function (s, a, n) { return s === null ? null : String(s).substr(a - 1, n); },
    NULLIF: function (a, b) { return a === b ? null : a; },
    COALESCE: function () { for (var i = 0; i < arguments.length; i++) if (arguments[i] !== null) return arguments[i]; return null; },
    ROUND: function (x, n) { var p = Math.pow(10, n || 0); return x === null ? null : Math.round(x * p) / p; }
  };
  function find(scope, e) {
    if (e.t) {
      if (!scope[e.t]) throw new Error("no such table here: " + e.t);
      if (scope[e.t].indexOf(e.c) < 0) throw new Error("no such column: " + e.t + "." + e.c);
      return e.t;
    }
    var hit = Object.keys(scope).filter(function (t) { return scope[t].indexOf(e.c) >= 0; });
    if (!hit.length) throw new Error("no such column: " + e.c);
    if (hit.length > 1) throw new Error("column " + e.c + " is in more than one table");
    return hit[0];
  }
  /* turn an expression into a function of (row, group) */
  function build(e, sc) {
    var a, b, l;
    switch (e.k) {
      case "lit": return function () { return e.v; };
      case "col": var t = find(sc, e), c = e.c; return function (r) { return r[t] ? r[t][c] : null; };
      case "and": a = build(e.a, sc); b = build(e.b, sc); return function (r, g) { var x = a(r, g), y; if (x === false) return false; y = b(r, g); return y === false ? false : x === null || y === null ? null : true; };
      case "or": a = build(e.a, sc); b = build(e.b, sc); return function (r, g) { var x = a(r, g), y; if (x === true) return true; y = b(r, g); return y === true ? true : x === null || y === null ? null : false; };
      case "not": a = build(e.a, sc); return function (r, g) { var x = a(r, g); return x === null ? null : !x; };
      case "isnull": a = build(e.a, sc); return function (r, g) { return (a(r, g) === null) !== e.n; };
      case "in": a = build(e.a, sc); l = e.l.map(function (x) { return build(x, sc); }); return function (r, g) { var x = a(r, g); return x === null ? null : l.some(function (f) { return f(r, g) === x; }); };
      case "cmp": a = build(e.a, sc); b = build(e.b, sc);
        return function (r, g) {
          var x = a(r, g), y = b(r, g); if (x === null || y === null) return null;
          switch (e.o) { case "=": return x === y; case "<": return x < y; case ">": return x > y; case "<=": return x <= y; case ">=": return x >= y; default: return x !== y; }
        };
      case "ar": a = build(e.a, sc); b = build(e.b, sc);
        return function (r, g) { var x = a(r, g), y = b(r, g); if (x === null || y === null) return null; return e.o === "+" ? x + y : e.o === "-" ? x - y : e.o === "*" ? x * y : y === 0 ? null : x / y; };
      case "case": l = e.w.map(function (w) { return [build(w[0], sc), build(w[1], sc)]; }); b = build(e.e, sc);
        return function (r, g) { for (var i = 0; i < l.length; i++) if (l[i][0](r, g) === true) return l[i][1](r, g); return b(r, g); };
      case "fn": l = e.a.map(function (x) { return build(x, sc); }); return function (r, g) { return FN[e.f].apply(null, l.map(function (f) { return f(r, g); })); };
      case "agg": a = e.a ? build(e.a, sc) : null;
        return function (r, g) {
          if (!a) return g.length;
          var v = [], seen = new Set(), i, x;
          for (i = 0; i < g.length; i++) { x = a(g[i], null); if (x === null) continue; if (e.d) { if (seen.has(x)) continue; seen.add(x); } v.push(x); }
          if (e.f === "COUNT") return v.length;
          if (!v.length) return null;
          if (e.f === "MIN") return v.reduce(function (p, q) { return q < p ? q : p; });
          if (e.f === "MAX") return v.reduce(function (p, q) { return q > p ? q : p; });
          var s = v.reduce(function (p, q) { return p + q; }, 0); return e.f === "SUM" ? s : s / v.length;
        };
    }
    throw new Error("cannot run " + e.k);
  }
  function walk(e, f) { if (!e || typeof e !== "object") return; if (e.k) f(e); Object.keys(e).forEach(function (k) { var v = e[k]; if (Array.isArray(v)) v.forEach(function (x) { Array.isArray(x) ? x.forEach(function (y) { walk(y, f); }) : walk(x, f); }); else if (v && typeof v === "object") walk(v, f); }); }
  function hasAgg(e) { var y = false; walk(e, function (x) { if (x.k === "agg") y = true; }); return y; }
  function load(src) {
    if (src.q) { var r = exec(src.q); return { cols: r.cols, rows: r.rows }; }
    var t = ROWS[src.table]; if (!t) throw new Error("no such table: " + src.table);
    return t;
  }
  function objs(t) { return t.rows.map(function (r) { var o = {}; t.cols.forEach(function (c, i) { o[c] = r[i]; }); return o; }); }
  function exec(q) {
    var sc = {}, t = load(q.from), rows; sc[q.from.as] = t.cols;
    rows = objs(t).map(function (o) { var r = {}; r[q.from.as] = o; return r; });
    q.joins.forEach(function (j) {
      var t2 = load(j.src), r2 = objs(t2), as = j.src.as, sc2 = {}, pairs = [], ok = true, out = [];
      Object.keys(sc).forEach(function (k) { sc2[k] = sc[k]; }); sc2[as] = t2.cols;
      (function conj(e) {
        if (e.k === "and") { conj(e.a); conj(e.b); return; }
        if (e.k !== "cmp" || e.o !== "=" || e.a.k !== "col" || e.b.k !== "col") { ok = false; return; }
        var ta = find(sc2, e.a), tb = find(sc2, e.b);
        if (ta === as && tb !== as) pairs.push([e.b, e.a]); else if (tb === as && ta !== as) pairs.push([e.a, e.b]); else ok = false;
      })(j.on);
      var on = build(j.on, sc2), idx = null, L = [];
      if (ok) {
        idx = new Map(); L = pairs.map(function (p) { return build(p[0], sc2); });
        r2.forEach(function (o) { var k = pairs.map(function (p) { return o[p[1].c]; }); if (k.indexOf(null) >= 0) return; k = JSON.stringify(k); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(o); });
      }
      rows.forEach(function (r) {
        var hit = idx ? idx.get(JSON.stringify(L.map(function (f) { return f(r); }))) || [] : r2.filter(function (o) { var x = Object.assign({}, r); x[as] = o; return on(x) === true; });
        hit.forEach(function (o) { var x = Object.assign({}, r); x[as] = o; out.push(x); });
        if (!hit.length && j.left) { var x = Object.assign({}, r); x[as] = null; out.push(x); }
      });
      rows = out; sc = sc2;
    });
    if (q.where) { var w = build(q.where, sc); rows = rows.filter(function (r) { return w(r) === true; }); }
    var joined = rows.length, fs = q.items.map(function (i) { return build(i.e, sc); }), out;
    if (q.group.length || q.items.some(function (i) { return hasAgg(i.e); })) {
      var gs = q.group.map(function (g) { return build(g, sc); }), m = new Map();
      rows.forEach(function (r) { var k = JSON.stringify(gs.map(function (g) { return g(r); })); if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
      if (!q.group.length && !m.size) m.set("", []);
      out = Array.from(m.values()).map(function (g) { return fs.map(function (f) { return f(g[0] || {}, g); }); });
    } else out = rows.map(function (r) { return fs.map(function (f) { return f(r); }); });
    if (q.distinct) { var s = new Set(); out = out.filter(function (r) { var k = JSON.stringify(r); if (s.has(k)) return false; s.add(k); return true; }); }
    var cols = q.items.map(function (i) { return i.as; });
    if (q.order.length) {
      var ix = q.order.map(function (o) { var i = cols.indexOf(o); if (i < 0) throw new Error("cannot sort by " + o); return i; });
      out.sort(function (a, b) { for (var i = 0; i < ix.length; i++) { var x = a[ix[i]], y = b[ix[i]]; if (x !== y) return x === null ? -1 : y === null ? 1 : x < y ? -1 : 1; } return 0; });
    }
    return { cols: cols, rows: out, joined: joined };
  }
  function run(sql) { var p = new Parser(sql), q = p.select(); p.done(); return exec(q); }

  /* ================= 2. the definition file ================= */
  function scalar(s) {
    s = s.trim();
    if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(",").map(function (x) { return x.trim(); }).filter(Boolean);
    if (/^".*"$/.test(s) || /^'[^']*'$/.test(s)) return s.slice(1, -1);
    return /^-?\d+(\.\d+)?$/.test(s) ? +s : s;
  }
  function parseYaml(text) {
    var L = [];
    text.split("\n").forEach(function (raw, i) {
      if (/\t/.test(raw)) throw Object.assign(new Error("use spaces, not tabs"), { line: i + 1 });
      var s = raw.replace(/(^|\s)#.*$/, "").replace(/\s+$/, "");
      if (s) L.push({ n: s.match(/^ */)[0].length, s: s.trim(), line: i + 1 });
    });
    var p = 0;
    function fail(m, l) { throw Object.assign(new Error(m), { line: l.line }); }
    function block(n) { return L[p].s.charAt(0) === "-" ? list(n) : map(n); }
    function list(n) {
      var out = [];
      while (p < L.length && L[p].n === n && /^-( |$)/.test(L[p].s)) {
        var l = L[p], rest = l.s.slice(1).trim();
        if (!rest) { p++; if (p < L.length && L[p].n > n) out.push(block(L[p].n)); else fail("this list item is empty", l); }
        else if (/^[A-Za-z_]\w*:( |$)/.test(rest)) { var off = l.s.length - rest.length; L[p] = { n: n + off, s: rest, line: l.line }; out.push(map(n + off)); }
        else { p++; out.push(scalar(rest)); }
      }
      if (p < L.length && L[p].n > n) fail("the spaces at the start of this line do not line up", L[p]);
      return out;
    }
    function map(n) {
      var out = {};
      while (p < L.length && L[p].n === n) {
        var l = L[p], m = l.s.match(/^([A-Za-z_]\w*):(?: (.*))?$/);
        if (!m) { if (l.s.charAt(0) === "-") break; fail("expected a name, a colon and a space", l); }
        if (Object.prototype.hasOwnProperty.call(out, m[1])) fail(m[1] + " is written twice", l);
        p++;
        if (m[2] !== undefined && m[2].trim()) out[m[1]] = scalar(m[2]);
        else if (p < L.length && (L[p].n > n || (L[p].n === n && /^-( |$)/.test(L[p].s)))) out[m[1]] = block(L[p].n);
        else out[m[1]] = null;
      }
      if (p < L.length && L[p].n > n) fail("the spaces at the start of this line do not line up", L[p]);
      return out;
    }
    if (!L.length) return {};
    var d = block(L[0].n);
    if (p < L.length) fail("the spaces at the start of this line do not line up", L[p]);
    return d;
  }
  function arr(x) { return Array.isArray(x) ? x : x === null || x === undefined ? [] : [x]; }
  function byName(l, n) { return arr(l).filter(function (x) { return x && x.name === n; })[0]; }
  function tableOf(d, n) { return byName(d.tables, n); }
  function metricOf(d, n) { return byName(d.metrics, n); }
  function parseExpr(s) { var p = new Parser(String(s)), e = p.expr(); p.done(); return e; }
  var AGGS = ["sum", "count", "count_distinct", "average", "min", "max"];

  /* every check looks at the real rows, not only at the text */
  function validate(d) {
    var out = [], seen = {};
    function bad(w, m) { out.push({ where: w, msg: m }); }
    if (!d || Array.isArray(d) || typeof d !== "object") return [{ where: "file", msg: "needs tables: and metrics:" }];
    if (!arr(d.tables).length) bad("tables", "is missing or empty");
    if (!arr(d.metrics).length) bad("metrics", "is missing or empty");
    arr(d.tables).forEach(function (t) {
      if (!t || !t.name) return bad("tables", "has an entry with no name");
      var r = ROWS[t.name], w = "table " + t.name;
      if (!r) return bad(w, "is not in the data. Known tables: " + Object.keys(ROWS).join(", "));
      if (t.key) {
        var i = r.cols.indexOf(t.key);
        if (i < 0) bad(w, "has no column called " + t.key);
        else { var n = new Set(r.rows.map(function (x) { return x[i]; })).size; if (n !== r.rows.length) bad(w, "says " + t.key + " is its key, but " + r.rows.length + " rows hold only " + n + " different values"); }
      }
      if (t.time && r.cols.indexOf(t.time) < 0) bad(w, "has no column called " + t.time);
      arr(t.dimensions).forEach(function (c) { if (r.cols.indexOf(c) < 0) bad(w, "has no column called " + c + " to group by"); });
      arr(t.joins).forEach(function (j) {
        if (!j || !j.to || !j.on) return bad(w, "has a join without to: and on:");
        var o = tableOf(d, j.to);
        if (!o) return bad(w, "joins to " + j.to + ", which is not defined in this file");
        if (r.cols.indexOf(j.on) < 0) bad(w, "has no column called " + j.on + " to join on");
        if (o.key !== j.on) bad(w, "joins to " + j.to + " on " + j.on + ", but " + (o.key ? "the key of " + j.to + " is " + o.key : j.to + " has no key") + ". That join could repeat rows");
      });
    });
    arr(d.metrics).forEach(function (m) {
      if (!m || !m.name) return bad("metrics", "has an entry with no name");
      var w = "metric " + m.name;
      if (seen[m.name]) bad(w, "is defined twice"); seen[m.name] = 1;
      if (m.type === "ratio") {
        ["numerator", "denominator"].forEach(function (k) {
          var x = m[k] && metricOf(d, m[k]);
          if (!m[k]) bad(w, "needs a " + k); else if (!x) bad(w, "uses " + m[k] + ", which is not a metric in this file"); else if (x.type === "ratio") bad(w, "cannot use another ratio as its " + k);
        });
        return;
      }
      var t = m.table && tableOf(d, m.table);
      if (!t) return bad(w, m.table ? "uses table " + m.table + ", which is not defined in this file" : "needs a table");
      if (!ROWS[m.table]) return;
      if (AGGS.indexOf(m.agg) < 0) bad(w, "needs an agg. Known: " + AGGS.join(", "));
      if (!m.expr && m.agg !== "count") bad(w, "needs an expr, the column to add up or count");
      if (m.agg === "count" && !m.expr && !t.key) bad(w, "counts rows, so table " + m.table + " needs a key");
      ["expr", "filter"].forEach(function (k) {
        if (!m[k]) return;
        try { walk(parseExpr(m[k]), function (e) { if (e.k === "col") { if (e.t && e.t !== m.table) throw new Error("uses another table, " + e.t); if (ROWS[m.table].cols.indexOf(e.c) < 0) throw new Error("no column called " + e.c + " in " + m.table); } if (e.k === "agg") throw new Error("the adding up belongs in agg, not here"); }); }
        catch (x) { bad(w, "has a problem in " + k + ": " + x.message); }
      });
      if (m.last_over && ROWS[m.table].cols.indexOf(m.last_over) < 0) bad(w, "has no column called " + m.last_over);
    });
    return out;
  }

  /* ================= 3. the compiler ================= */
  function refuse(code, msg) { var e = new Error(msg); e.refused = code; return e; }
  /* follow joins from many to one. Each step keeps the number of rows. */
  function paths(d, from) {
    var out = {}, todo = [from]; out[from] = [];
    while (todo.length) { var n = todo.shift(), t = tableOf(d, n); arr(t && t.joins).forEach(function (j) { if (!out[j.to] && tableOf(d, j.to)) { out[j.to] = out[n].concat([{ from: n, to: j.to, on: j.on }]); todo.push(j.to); } }); }
    return out;
  }
  function dimensions(d) { var o = ["month"]; arr(d.tables).forEach(function (t) { arr(t.dimensions).forEach(function (c) { if (o.indexOf(c) < 0) o.push(c); }); }); return o; }
  function locate(d, base, dim) {
    var p = paths(d, base), best = null;
    Object.keys(p).forEach(function (n) { var t = tableOf(d, n), has = dim === "month" ? !!t.time : arr(t.dimensions).indexOf(dim) >= 0; if (has && (!best || p[n].length < p[best].length)) best = n; });
    return best && { table: best, path: p[best] };
  }
  function dimSql(d, table, dim) { return dim === "month" ? "SUBSTR(" + table + "." + tableOf(d, table).time + ", 1, 7)" : table + "." + dim; }
  function qualify(s, table) {
    return lex(String(s)).map(function (k, i, a) {
      if (k.t === "str") return "'" + k.v.replace(/'/g, "''") + "'";
      if (k.t === "kw") return k.v.toUpperCase();
      if (k.t === "id" && !(a[i + 1] && a[i + 1].v === "(" && a[i + 1].t === "op") && !(a[i - 1] && a[i - 1].v === ".") && !(a[i + 1] && a[i + 1].v === "." && a[i + 1].t === "op")) return table + "." + k.v;
      return String(k.v);
    }).join(" ").replace(/ ?\. ?/g, ".").replace(/\( /g, "(").replace(/ \)/g, ")").replace(/ ,/g, ",").replace(/(\w) \(/g, function (m, c, i, s) { return /(SUBSTR|NULLIF|COALESCE|ROUND) \($/.test(s.slice(0, i + 3)) ? c + "(" : m; });
  }
  function aggSql(d, m, alias) {
    var t = alias || m.table, e = m.expr ? qualify(m.expr, t) : t + "." + tableOf(d, m.table).key;
    if (m.filter) e = "CASE WHEN " + qualify(m.filter, t) + " THEN " + e + " END";
    return m.agg === "count_distinct" ? "COUNT(DISTINCT " + e + ")" : ({ sum: "SUM", count: "COUNT", average: "AVG", min: "MIN", max: "MAX" })[m.agg] + "(" + e + ")";
  }
  function lit(v) { return typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'"; }
  function indent(s, n) { return s.split("\n").map(function (l) { return new Array(n + 1).join(" ") + l; }).join("\n"); }

  /* one select over one base table. ms = metrics on that table; value = how to combine them */
  function single(d, table, ms, valueOf, q, o) {
    var by = q.by, where = q.where, used = by.concat(Object.keys(where).filter(function (k) { return by.indexOf(k) < 0; })), loc = {}, fan = null, joins = [], seen = {};
    function addPath(p) { p.forEach(function (s) { if (!seen[s.to] && s.to !== table) { seen[s.to] = 1; joins.push("LEFT JOIN " + s.to + " ON " + s.from + "." + s.on + " = " + s.to + "." + s.on); } }); }
    used.forEach(function (dim) {
      var l = locate(d, table, dim);
      if (l) { loc[dim] = l; return; }
      var f = arr(d.tables).filter(function (t) { return paths(d, t.name)[table] && locate(d, t.name, dim); })[0];
      if (!f) throw refuse("no-path", ms[0].name + " cannot be split by " + dim + ". No join leads from " + table + " to " + dim + ".");
      if (o.fan === "refuse") throw refuse("fan-out", ms[0].name + " cannot be split by " + dim + ". One row of " + table + " matches many rows of " + f.name + ", so its amount would be counted more than once.");
      fan = f.name; loc[dim] = locate(d, f.name, dim);
    });
    var base = table;
    if (fan) {
      var back = paths(d, fan)[table];
      if (back.length !== 1) throw refuse("fan-out", "that join needs more than one step back.");
      joins.push("LEFT JOIN " + fan + " ON " + table + "." + back[0].on + " = " + fan + "." + back[0].on); seen[fan] = 1;
    }
    used.forEach(function (dim) { addPath(loc[dim].path); });
    var conds = Object.keys(where).map(function (k) { return dimSql(d, loc[k].table, k) + " = " + lit(where[k]); });
    var last = o.last !== false && ms[0].last_over;
    if (last) {
      var g = by.indexOf("month") >= 0, tm = table + "." + last;
      joins.unshift("INNER JOIN (\n  SELECT MAX(" + tm + ") AS last_day\n  FROM " + table + (where.month ? "\n  WHERE " + dimSql(d, table, "month") + " = " + lit(where.month) : "") + (g ? "\n  GROUP BY " + dimSql(d, table, "month") : "") + "\n) AS latest ON " + tm + " = latest.last_day");
    }
    if (fan && o.fan === "once") {
      var need = {}, key = tableOf(d, table).key; need[key] = 1;
      ms.forEach(function (m) { ["expr", "filter"].forEach(function (k) { if (m[k]) walk(parseExpr(m[k]), function (e) { if (e.k === "col") need[e.c] = 1; }); }); });
      var inner = "SELECT DISTINCT " + by.map(function (x) { return dimSql(d, loc[x].table, x) + " AS " + x; }).concat(Object.keys(need).map(function (c) { return table + "." + c + " AS " + c; })).join(", ") +
        "\nFROM " + base + "\n" + joins.join("\n") + (conds.length ? "\nWHERE " + conds.join("\n  AND ") : "");
      return "SELECT " + by.map(function (x) { return "one_each." + x + " AS " + x; }).concat([valueOf("one_each")]).join(",\n       ") + "\nFROM (\n" + indent(inner, 2) + "\n) AS one_each" +
        (by.length ? "\nGROUP BY " + by.map(function (x) { return "one_each." + x; }).join(", ") + "\nORDER BY " + by.join(", ") : "");
    }
    return "SELECT " + by.map(function (x) { return dimSql(d, loc[x].table, x) + " AS " + x; }).concat([valueOf(null)]).join(",\n       ") + "\nFROM " + base +
      (joins.length ? "\n" + joins.join("\n") : "") + (conds.length ? "\nWHERE " + conds.join("\n  AND ") : "") +
      (by.length ? "\nGROUP BY " + by.map(function (x) { return dimSql(d, loc[x].table, x); }).join(", ") + "\nORDER BY " + by.join(", ") : "");
  }
  /* the real values of a dimension, so that a filter on a value nobody has is refused and not answered with nothing */
  function values(d, x) {
    var o = {};
    arr(d.tables).forEach(function (t) {
      var r = ROWS[t.name], c = x === "month" ? t.time : arr(t.dimensions).indexOf(x) >= 0 ? x : null, i = c ? r.cols.indexOf(c) : -1;
      if (i >= 0) r.rows.forEach(function (y) { o[x === "month" ? y[i].slice(0, 7) : y[i]] = 1; });
    });
    return Object.keys(o).sort();
  }
  function compile(d, q, o) {
    o = Object.assign({ fan: "refuse", last: true }, o || {});
    q = { metric: q.metric, by: arr(q.by), where: q.where || {} };
    var m = metricOf(d, q.metric), dims = dimensions(d);
    if (!m) throw refuse("unknown", "there is no metric called " + q.metric + ". Defined here: " + arr(d.metrics).map(function (x) { return x.name; }).join(", ") + ".");
    q.by.concat(Object.keys(q.where)).forEach(function (x) { if (dims.indexOf(x) < 0) throw refuse("unknown", "there is no dimension called " + x + ". Defined here: " + dims.join(", ") + "."); });
    Object.keys(q.where).forEach(function (x) { var v = values(d, x); if (v.indexOf(String(q.where[x])) < 0) throw refuse("value", "no " + x + " is called " + q.where[x] + ". Known values: " + v.join(", ") + "."); });
    if (m.type !== "ratio") return single(d, m.table, [m], function (a) { return aggSql(d, m, a) + " AS " + m.name; }, q, o);
    var n = metricOf(d, m.numerator), e = metricOf(d, m.denominator);
    if (n.table === e.table && !n.last_over && !e.last_over) return single(d, n.table, [n, e], function (a) { return "1.0 * " + aggSql(d, n, a) + "\n         / NULLIF(" + aggSql(d, e, a) + ", 0) AS " + m.name; }, q, o);
    var part = function (x) { return indent(single(d, x.table, [x], function (a) { return aggSql(d, x, a) + " AS " + x.name; }, q, o).replace(/\nORDER BY .*$/, ""), 2); };
    return "SELECT " + q.by.map(function (x) { return "below." + x + " AS " + x; }).concat(["1.0 * above." + n.name + " / NULLIF(below." + e.name + ", 0) AS " + m.name]).join(",\n       ") +
      "\nFROM (\n" + part(e) + "\n) AS below\nLEFT JOIN (\n" + part(n) + "\n) AS above ON " + (q.by.length ? q.by.map(function (x) { return "below." + x + " = above." + x; }).join(" AND ") : "1 = 1") +
      (q.by.length ? "\nORDER BY " + q.by.join(", ") : "");
  }
  function ask(d, q, o) {
    try { var sql = compile(d, q, o), r = run(sql); return { ok: true, sql: sql, cols: r.cols, rows: r.rows, joined: r.joined }; }
    catch (e) { if (e.refused) return { ok: false, refused: e.refused, msg: e.message }; throw e; }
  }

  /* ================= Kettle & Co's file ================= */
  var TABLES = ["tables:",
    "  - name: orders", "    key: order_id", "    time: ordered_on", "    dimensions: [channel]", "    joins:", "      - to: customers", "        on: customer_id",
    "  - name: customers", "    key: customer_id", "    joins:", "      - to: regions", "        on: region",
    "  - name: regions", "    key: region", "    dimensions: [region, storefront]",
    "  - name: order_lines", "    joins:", "      - to: orders", "        on: order_id", "      - to: products", "        on: product_id",
    "  - name: products", "    key: product_id", "    dimensions: [category]",
    "  - name: subscriber_weeks", "    time: snapshot_on", "    joins:", "      - to: regions", "        on: region"].join("\n");
  var FULL = TABLES + "\n\nmetrics:\n" + [
    ["revenue", "Goods value of delivered orders, in pounds, by order date. No delivery fee. Refunds left out.", "Finance", "table: orders", "agg: sum", "expr: goods_value", "filter: status = 'delivered'"],
    ["order_count", "Delivered orders.", "Operations", "table: orders", "agg: count", "filter: status = 'delivered'"],
    ["average_order_value", "Revenue divided by delivered orders.", "Finance", "type: ratio", "numerator: revenue", "denominator: order_count"],
    ["refunded_orders", "Orders paid back in full.", "Operations", "table: orders", "agg: count", "filter: status = 'refunded'"],
    ["shipped_orders", "Orders that left the warehouse, refunded ones included.", "Operations", "table: orders", "agg: count", "filter: status != 'cancelled'"],
    ["refund_rate", "Refunded orders divided by shipped orders.", "Operations", "type: ratio", "numerator: refunded_orders", "denominator: shipped_orders"],
    ["active_customers", "Different customers with a delivered order.", "Marketing", "table: orders", "agg: count_distinct", "expr: customer_id", "filter: status = 'delivered'"],
    ["product_revenue", "Revenue at line level. Use it to split revenue by category.", "Finance", "table: order_lines", "agg: sum", "expr: amount", "filter: delivered = 1"],
    ["units", "Items in delivered orders.", "Operations", "table: order_lines", "agg: sum", "expr: qty", "filter: delivered = 1"],
    ["active_subscribers", "Subscribers on the last Sunday of the period.", "Marketing", "table: subscriber_weeks", "agg: sum", "expr: subscribers", "last_over: snapshot_on"]
  ].map(function (m) { return "  - name: " + m[0] + "\n    description: " + m[1] + "\n    owner: " + m[2] + "\n" + m.slice(3).map(function (x) { return "    " + x; }).join("\n"); }).join("\n");
  var STARTER = ["# Session 3, first draft. One table, one metric.", "tables:", "  - name: orders", "    key: order_id", "    time: ordered_on", "    dimensions: [channel]", "",
    "metrics:", "  - name: revenue", "    description: Goods value of delivered orders, in pounds.", "    owner: Finance", "    table: orders", "    agg: sum", "    expr: goods_value", "    filter: status = 'delivered'"].join("\n");
  var DEF = parseYaml(FULL), DIMS = ["region", "storefront", "month", "channel", "category"], METRICS = DEF.metrics.map(function (m) { return m.name; });
  var FMT = { revenue: "gbp", product_revenue: "gbp", average_order_value: "gbp", refund_rate: "pct" };

  /* ================= what the pages ask ================= */
  function close(a, b) { return a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a))); }
  function sameRows(a, b) { return a.length === b.length && a.every(function (r, i) { return r.every(function (v, k) { return close(v, b[i][k]); }); }); }
  function totalOf(rows, mode) { var v = rows.map(function (r) { return r[r.length - 1]; }).filter(function (x) { return x !== null; }), s = v.reduce(function (p, q) { return p + q; }, 0); return mode === "average" ? s / v.length : s; }
  /* guards: {fan: refuse|once|join, last: bool, total: ask|add|average} */
  function answer(q, g, d) {
    d = d || DEF;
    var r = ask(d, q, g), out = { q: q, r: r, sql: r.sql };
    if (!r.ok) { out.state = "refused"; return out; }
    var truth = ask(d, q, { fan: "once", last: true }), top = ask(d, { metric: q.metric, where: q.where }, { fan: "once", last: true });
    out.truth = truth; out.trueTotal = top.rows[0][0]; out.rowsOk = sameRows(r.rows, truth.rows);
    var grouped = arr(q.by).length > 0;
    out.total = !grouped ? r.rows[0][0] : g.total === "add" || g.total === "average" ? totalOf(r.rows, g.total) : ask(d, { metric: q.metric, where: q.where }, g).rows[0][0];
    out.totalOk = close(out.total, out.trueTotal);
    out.overlap = grouped && !ask(d, q, { fan: "refuse" }).ok;
    out.state = !out.rowsOk || !out.totalOk ? "wrong" : out.overlap ? "overlap" : "right";
    return out;
  }
  function grid(g) {
    var c = { right: 0, wrong: 0, refused: 0, overlap: 0 }, rows = METRICS.map(function (m) {
      return { metric: m, cells: [null].concat(DIMS).map(function (x) { var a = answer({ metric: m, by: x ? [x] : [] }, g); c[a.state]++; return a.state; }) };
    });
    return { rows: rows, count: c };
  }
  /* may the rows be added up? compare the sum of the rows with the total asked for directly */
  function adds() {
    return METRICS.map(function (m) { return { metric: m, cells: DIMS.map(function (x) { var r = ask(DEF, { metric: m, by: [x] }); return r.ok ? (close(totalOf(r.rows), ask(DEF, { metric: m }).rows[0][0]) ? "yes" : "no") : "refused"; }) }; });
  }

  /* sessions 1 and 2: one question, "what was October revenue", and the choices nobody wrote down */
  var CLAUSES = [
    { key: "amount", name: "Which amount", opts: [{ key: "goods_value", label: "goods only" }, { key: "total", label: "goods plus delivery fee" }] },
    { key: "status", name: "Which orders", opts: [{ key: "delivered", label: "delivered only" }, { key: "kept", label: "all except cancelled" }, { key: "all", label: "every order placed" }] },
    { key: "date", name: "Which date", opts: [{ key: "ordered_on", label: "day of the order" }, { key: "delivered_on", label: "day of delivery" }] },
    { key: "join", name: "Which join", opts: [{ key: "none", label: "orders table alone" }, { key: "lines", label: "orders joined to order lines" }] }];
  var AGREED = { amount: "goods_value", status: "delivered", date: "ordered_on", join: "none" };
  var TOOLS = [
    { key: "dashboard", name: "Marketing dashboard", pick: { amount: "total", status: "all", date: "ordered_on", join: "none" } },
    { key: "sheet", name: "Finance sheet", pick: { amount: "goods_value", status: "delivered", date: "delivered_on", join: "none" } },
    { key: "notebook", name: "Analyst notebook", pick: { amount: "goods_value", status: "delivered", date: "ordered_on", join: "lines" } }];
  function octSql(p) {
    return "SELECT SUM(orders." + p.amount + ") AS revenue\nFROM orders" + (p.join === "lines" ? "\nLEFT JOIN order_lines ON orders.order_id = order_lines.order_id" : "") +
      "\nWHERE SUBSTR(orders." + p.date + ", 1, 7) = '2026-10'" + (p.status === "all" ? "" : p.status === "kept" ? "\n  AND orders.status != 'cancelled'" : "\n  AND orders.status = 'delivered'");
  }
  function oct(p) { return run(octSql(p)).rows[0][0]; }
  function possible(fixed) {
    var all = [{}];
    CLAUSES.forEach(function (c) { var n = []; all.forEach(function (p) { c.opts.forEach(function (o) { if (fixed[c.key] && fixed[c.key] !== o.key) return; var x = Object.assign({}, p); x[c.key] = o.key; n.push(x); }); }); all = n; });
    var vals = {}; all.forEach(function (p) { vals[oct(p).toFixed(2)] = 1; });
    var v = Object.keys(vals).map(Number).sort(function (a, b) { return a - b; });
    return { ways: all.length, values: v };
  }
  function bridge(a, b) { var p = Object.assign({}, a), out = [{ label: "start", value: oct(p) }]; CLAUSES.forEach(function (c) { if (p[c.key] !== b[c.key]) { p[c.key] = b[c.key]; out.push({ label: c.key, value: oct(p) }); } }); return out; }

  /* session 5: eight questions, three ways to answer. The drafts and requests are written by hand. */
  var LJ = "\nLEFT JOIN order_lines ON orders.order_id = order_lines.order_id\nLEFT JOIN products ON order_lines.product_id = products.product_id";
  var CU = "\nLEFT JOIN customers ON orders.customer_id = customers.customer_id";
  var QS = [
    { q: "What was revenue in November?", want: { metric: "revenue", where: { month: "2026-11" } }, names: { metric: "sales", where: { month: "2026-11" } },
      sql: "SELECT SUM(orders.total) AS revenue\nFROM orders\nWHERE SUBSTR(orders.ordered_on, 1, 7) = '2026-11'" },
    { q: "What is the average order value in each region?", want: { metric: "average_order_value", by: ["region"] },
      sql: "SELECT customers.region AS region, AVG(orders.total) AS average_order_value\nFROM orders" + CU + "\nGROUP BY customers.region\nORDER BY region" },
    { q: "Which product category brings in the most money?", want: { metric: "product_revenue", by: ["category"] }, names: { metric: "revenue", by: ["category"] },
      sql: "SELECT products.category AS category, SUM(orders.goods_value) AS revenue\nFROM orders" + LJ + "\nWHERE orders.status = 'delivered'\nGROUP BY products.category\nORDER BY category" },
    { q: "How many subscribers do we have now?", want: { metric: "active_subscribers" }, sql: "SELECT SUM(subscriber_weeks.subscribers) AS active_subscribers\nFROM subscriber_weeks" },
    { q: "How many customers bought from us this quarter?", want: { metric: "active_customers" }, sql: "SELECT COUNT(DISTINCT orders.customer_id) AS active_customers\nFROM orders\nWHERE orders.status = 'delivered'" },
    { q: "How many subscribers came through the app?", want: null, names: { metric: "active_subscribers", where: { channel: "app" } }, full: { metric: "active_subscribers", where: { channel: "app" } },
      sql: "SELECT SUM(subscriber_weeks.subscribers) AS active_subscribers\nFROM subscriber_weeks\nLEFT JOIN customers ON subscriber_weeks.region = customers.region\nLEFT JOIN orders ON customers.customer_id = orders.customer_id\nWHERE orders.channel = 'app'" },
    { q: "Which region places the most valuable orders?", want: { metric: "average_order_value", by: ["region"] }, names: { metric: "revenue", by: ["region"] },
      sql: "SELECT customers.region AS region, AVG(orders.goods_value) AS average_order_value\nFROM orders" + CU + "\nWHERE orders.status = 'delivered'\nGROUP BY customers.region\nORDER BY region" },
    { q: "Which was our best month?", want: { metric: "active_customers", by: ["month"] }, names: { metric: "revenue", by: ["month"] }, full: { metric: "revenue", by: ["month"] },
      sql: "SELECT SUBSTR(orders.ordered_on, 1, 7) AS month, SUM(orders.total) AS revenue\nFROM orders\nGROUP BY SUBSTR(orders.ordered_on, 1, 7)\nORDER BY month" }];
  function judge(i, way) {
    var x = QS[i], want = x.want && ask(DEF, x.want), r, req = null;
    if (way === "sql") { var s = run(x.sql); r = { ok: true, sql: x.sql, cols: s.cols, rows: s.rows }; }
    else { req = way === "names" ? x.names || x.want : x.full || x.want; r = ask(DEF, req); }
    var st = !r.ok ? (want ? "refused" : "right") : !want ? "wrong" : sameRows(r.rows, want.rows) ? "right" : "wrong";
    return { q: x.q, req: req, r: r, want: want, state: st, declined: !r.ok };
  }
  function score(way) { var c = { right: 0, wrong: 0, refused: 0 }, l = QS.map(function (_, i) { var j = judge(i, way); c[j.state]++; return j.state; }); return { count: c, list: l }; }

  /* session 6: a plan in hours. All hours and readers are constructed. */
  var PLAN = { week: 12, define: { revenue: 8, order_count: 2, average_order_value: 1, refunded_orders: 1, shipped_orders: 2, refund_rate: 1, active_customers: 5, product_revenue: 4, units: 2, active_subscribers: 6 }, rebuild: 60,
    reports: [["Weekly trading page", ["revenue", "order_count", "average_order_value"], 42, 4], ["Board pack", ["revenue", "active_customers"], 9, 6], ["Marketing dashboard", ["revenue", "active_customers"], 31, 5],
      ["Finance month end", ["revenue"], 6, 8], ["Category review", ["product_revenue", "units"], 14, 5], ["Refund watch", ["refund_rate", "refunded_orders", "shipped_orders"], 8, 2], ["Subscriber tracker", ["active_subscribers"], 17, 3],
      ["Regional scorecard", ["revenue", "average_order_value", "refund_rate"], 12, 5], ["Stock planner", ["units"], 5, 4], ["Old campaign page", ["order_count"], 1, 6]].map(function (r) { return { name: r[0], needs: r[1], readers: r[2], hours: r[3] }; }) };
  function rollout(order, mode, slow) {
    var h = mode === "rebuild" ? PLAN.rebuild : 0, have = {}, left = PLAN.reports.slice(), log = [], exp = 0;
    var needs = function (m) { var x = metricOf(DEF, m); return x.type === "ratio" ? [x.numerator, x.denominator, m] : [m]; };
    function define(m) { needs(m).forEach(function (n) { if (!have[n]) { have[n] = 1; h += PLAN.define[n] * (slow || 1); } }); }
    function move() {
      left.filter(function (r) { return r.needs.every(function (n) { return have[n]; }); }).sort(function (a, b) { return b.readers - a.readers || (a.name < b.name ? -1 : 1); })
        .forEach(function (r) { h += r.hours; exp += r.readers * h / PLAN.week; log.push({ name: r.name, readers: r.readers, hour: h, week: Math.ceil(h / PLAN.week) }); left.splice(left.indexOf(r), 1); });
    }
    order.forEach(function (m) { define(m); if (mode === "stepwise") move(); });
    METRICS.forEach(define); move();
    var all = PLAN.reports.reduce(function (p, r) { return p + r.readers; }, 0);
    return { log: log, hours: h, weeks: Math.ceil(h / PLAN.week), first: log[0].week, readerWeeks: exp, served: function (w) { return log.filter(function (x) { return x.hour <= w * PLAN.week; }).reduce(function (p, r) { return p + r.readers; }, 0); }, readers: all };
  }
  var ORDERS = {
    reader: { label: "Most-read numbers first", mode: "stepwise", order: ["revenue", "average_order_value", "active_customers", "active_subscribers", "product_revenue", "units", "refund_rate"] },
    quiet: { label: "Quiet corners first", mode: "stepwise", order: ["order_count", "units", "refund_rate", "product_revenue", "active_subscribers", "active_customers", "revenue"] },
    all: { label: "Define everything, then move", mode: "after", order: METRICS },
    rebuild: { label: "Rebuild the tables first", mode: "rebuild", order: METRICS } };

  /* ================= the same metric in three products' own words ================= */
  function cond(f) { var m = String(f || "").match(/^(\w+) (=|!=) (?:'([^']*)'|(\d+))$/); return m && { c: m[1], o: m[2], v: m[3] !== undefined ? m[3] : m[4], n: m[4] !== undefined }; }
  function cols(d, ms, t) { var o = arr(t.dimensions).slice(); ms.forEach(function (m) { var c = cond(m.filter); if (c && o.indexOf(c.c) < 0) o.push(c.c); }); return o; }
  function parts(d, name) { var m = metricOf(d, name), ms = m.type === "ratio" ? [metricOf(d, m.numerator), metricOf(d, m.denominator)] : [m]; return { m: m, ms: ms, t: tableOf(d, ms[0].table), ratio: m.type === "ratio" }; }
  function one(n) { return n.replace(/_id$/, "").replace(/s$/, ""); }
  function toDbt(d, name) {
    var p = parts(d, name), t = p.t, o = ["models:", "  - name: " + t.name, "    semantic_model:", "      enabled: true"];
    if (t.time) o.push("    agg_time_dimension: " + t.time);
    if (!t.key) o.push("    primary_entity: " + one(t.name));
    o.push("    columns:");
    if (t.key) o.push("      - name: " + t.key, "        entity:", "          type: primary", "          name: " + one(t.key));
    arr(t.joins).forEach(function (j) { o.push("      - name: " + j.on, "        entity:", "          type: foreign", "          name: " + one(j.on)); });
    if (t.time) o.push("      - name: " + t.time, "        granularity: day", "        dimension:", "          type: time");
    cols(d, p.ms, t).forEach(function (c) { o.push("      - name: " + c, "        dimension:", "          type: categorical"); });
    o.push("    metrics:");
    p.ms.forEach(function (m) {
      var c = cond(m.filter), ent = t.key ? one(t.key) : one(t.name);
      o.push("      - name: " + m.name, "        type: simple", "        agg: " + m.agg, "        expr: " + (m.expr || t.key));
      if (c) o.push("        filter: \"{{ Dimension('" + ent + "__" + c.c + "') }} " + c.o + " " + (c.n ? c.v : "'" + c.v + "'") + "\"");
      if (m.last_over) o.push("        non_additive_dimension:", "          name: " + m.last_over, "          window_agg: max");
    });
    if (p.ratio) o.push("", "metrics:", "  - name: " + name, "    type: ratio", "    numerator: " + p.m.numerator, "    denominator: " + p.m.denominator);
    return o.join("\n");
  }
  function toCube(d, name) {
    var p = parts(d, name), t = p.t, o = ["cubes:", "  - name: " + t.name, "    sql_table: " + t.name];
    if (arr(t.joins).length) o.push("    joins:");
    arr(t.joins).forEach(function (j) { o.push("      - name: " + j.to, "        relationship: many_to_one", "        sql: \"{CUBE}." + j.on + " = {" + j.to + "." + j.on + "}\""); });
    o.push("    dimensions:");
    if (t.key) o.push("      - name: " + t.key, "        sql: " + t.key, "        type: string", "        primary_key: true");
    else { var k = ROWS[t.name].cols.slice(0, 2); o.push("      - name: row_key", "        sql: \"{CUBE}." + k[0] + " || '-' || {CUBE}." + k[1] + "\"", "        type: string", "        primary_key: true"); }
    if (t.time) o.push("      - name: " + t.time, "        sql: " + t.time, "        type: time");
    arr(t.dimensions).forEach(function (c) { o.push("      - name: " + c, "        sql: " + c, "        type: string"); });
    if (p.m.last_over) o.push("    # The Cube measures page, read 30 December 2026, lists no setting", "    # for last_over. Point this cube at a table that keeps only the last", "    # week of each period, or it will add the weeks together.");
    o.push("    measures:");
    p.ms.forEach(function (m) { o.push("      - name: " + m.name, "        sql: " + (m.expr || t.key), "        type: " + ({ average: "avg" }[m.agg] || m.agg)); if (m.filter) o.push("        filters:", "          - sql: \"{CUBE}." + m.filter + "\""); });
    if (p.ratio) o.push("      - name: " + name, "        sql: \"1.0 * {" + p.m.numerator + "} / NULLIF({" + p.m.denominator + "}, 0)\"", "        type: number");
    return o.join("\n");
  }
  function toLook(d, name) {
    var p = parts(d, name), t = p.t, o = ["view: " + t.name + " {", "  sql_table_name: " + t.name + " ;;", ""];
    if (t.key) o.push("  dimension: " + t.key + " {", "    primary_key: yes", "    type: string", "    sql: ${TABLE}." + t.key + " ;;", "  }");
    else { var k = ROWS[t.name].cols.slice(0, 2); o.push("  dimension: row_key {", "    primary_key: yes", "    type: string", "    sql: ${TABLE}." + k[0] + " || '-' || ${TABLE}." + k[1] + " ;;", "  }"); }
    if (t.time) o.push("  dimension_group: " + t.time.replace(/_on$/, "") + " {", "    type: time", "    timeframes: [date, month]", "    sql: ${TABLE}." + t.time + " ;;", "  }");
    arr(t.joins).forEach(function (j) { o.push("  dimension: " + j.on + " {", "    type: string", "    sql: ${TABLE}." + j.on + " ;;", "  }"); });
    cols(d, p.ms, t).forEach(function (c) { var n = p.ms.some(function (m) { var x = cond(m.filter); return x && x.c === c && x.n; }); o.push("  dimension: " + c + " {", "    type: " + (n ? "number" : "string"), "    sql: ${TABLE}." + c + " ;;", "  }"); });
    if (p.m.last_over) o.push("  # The Looker measure types page, read 30 December 2026, lists no type", "  # for last_over. Point this view at a table that keeps only the last", "  # week of each period, or it will add the weeks together.");
    p.ms.forEach(function (m) { var c = cond(m.filter), cnt = m.agg === "count"; o.push("  measure: " + m.name + " {", "    type: " + m.agg); if (!cnt) o.push("    sql: ${TABLE}." + m.expr + " ;;"); if (c) o.push("    filters: [" + c.c + ": \"" + (c.o === "!=" ? "-" : "") + c.v + "\"]"); o.push("  }"); });
    if (p.ratio) o.push("  measure: " + name + " {", "    type: number", "    sql: 1.0 * ${" + p.m.numerator + "} / NULLIF(${" + p.m.denominator + "}, 0) ;;", "  }");
    o.push("}", "", "explore: " + t.name + " {");
    var ps = paths(d, t.name); Object.keys(ps).forEach(function (n) { var s = ps[n][ps[n].length - 1]; if (s) o.push("  join: " + n + " {", "    type: left_outer", "    relationship: many_to_one", "    sql_on: ${" + s.from + "." + s.on + "} = ${" + n + "." + s.on + "} ;;", "  }"); });
    return o.concat(["}"]).join("\n");
  }

  var API = { ROWS: ROWS, run: run, parseYaml: parseYaml, validate: validate, compile: compile, ask: ask, answer: answer, grid: grid, adds: adds, dimensions: dimensions, FULL: FULL, TABLES: TABLES, STARTER: STARTER, DEF: DEF, DIMS: DIMS, METRICS: METRICS, FMT: FMT,
    CLAUSES: CLAUSES, AGREED: AGREED, TOOLS: TOOLS, octSql: octSql, oct: oct, possible: possible, bridge: bridge, QS: QS, judge: judge, score: score, PLAN: PLAN, rollout: rollout, ORDERS: ORDERS, toDbt: toDbt, toCube: toCube, toLook: toLook };

  API.canon = function () {
    var c = { answers: {}, naive: {}, grids: {}, sql: [] }, regs = ROWS.regions.rows.map(function (r) { return r[0]; });
    function put(box, key, q, o) { var r = ask(DEF, q, o); box[key] = r.ok ? r.rows : "refused:" + r.refused; if (r.ok) c.sql.push({ key: key + " " + JSON.stringify(o || {}), sql: r.sql, rows: r.rows }); }
    var bys = [[]].concat(DIMS.map(function (x) { return [x]; })); DIMS.forEach(function (a, i) { DIMS.slice(i + 1).forEach(function (b) { bys.push([a, b]); }); });
    var wheres = [{}, { month: "2026-10" }, { channel: "app" }, { region: "Tokyo" }, { category: "Tins" }, { region: "Rest of Japan", month: "2026-12" }];
    METRICS.forEach(function (m) { bys.forEach(function (by) { wheres.forEach(function (w) {
      var k = m + "|" + by.join(",") + "|" + Object.keys(w).map(function (x) { return x + "=" + w[x]; }).join(","), q = { metric: m, by: by, where: w };
      put(c.answers, k, q); put(c.naive, k + "|join", q, { fan: "join", last: false }); put(c.naive, k + "|once", q, { fan: "once" });
    }); }); });
    [["refuse", true, "ask"], ["once", true, "ask"], ["join", true, "ask"], ["refuse", false, "ask"], ["refuse", true, "add"], ["refuse", true, "average"], ["join", false, "add"]].forEach(function (g) {
      var r = grid({ fan: g[0], last: g[1], total: g[2] }); c.grids[g.join("|")] = { count: r.count, rows: r.rows };
    });
    c.adds = adds();
    c.oct = {}; TOOLS.forEach(function (t) { c.oct[t.key] = oct(t.pick); }); c.oct.agreed = oct(AGREED); c.oct.all = possible({});
    c.shrink = [{}, { amount: "goods_value" }, { amount: "goods_value", status: "delivered" }, { amount: "goods_value", status: "delivered", date: "ordered_on" }, AGREED].map(possible);
    c.bridges = TOOLS.map(function (t) { return bridge(t.pick, AGREED); });
    c.score = { sql: score("sql"), names: score("names"), full: score("full") };
    c.drafts = QS.map(function (_, i) { return judge(i, "sql").r.rows; });
    c.roll = {}; Object.keys(ORDERS).forEach(function (k) { [1, 2, 3].forEach(function (x) { var r = rollout(ORDERS[k].order, ORDERS[k].mode, x); c.roll[k + x] = { log: r.log, hours: r.hours, weeks: r.weeks, first: r.first, readerWeeks: r.readerWeeks, served: [2, 4, 6, 8].map(r.served) }; }); });
    function perms(l) { return l.length < 2 ? [l] : [].concat.apply([], l.map(function (x, i) { return perms(l.slice(0, i).concat(l.slice(i + 1))).map(function (p) { return [x].concat(p); }); })); }
    c.best = [1, 2, 3].map(function (x) { return Math.min.apply(null, perms(ORDERS.reader.order).map(function (o) { return rollout(o, "stepwise", x).readerWeeks; })); });
    return c;
  };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.SML_LIVE = API;
})(this);
