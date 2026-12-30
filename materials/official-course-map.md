# Course map - Semantic Layer and Metrics Store

Internal build record. Not linked from any page. Canon frozen 2026-12-30.

Question: why do three tools give three revenue numbers? Case: Kettle & Co (constructed tea company, UK and Japan).
Rows: seed 20261230, 1 Oct to 31 Dec 2026, a small extract, not the whole company. Yen turned into pounds at a constructed 190.

## Coverage

| # | Title | Parts | Widget | Build-along |
|---|---|---|---|---|
| 1 | Three tools, three answers | three rules; bridges, choice or mistake; the layer | sml-october | three queries, then one definition |
| 2 | What a metric definition holds | 24 readings, 20 numbers; four kinds of metric; the lines | sml-clauses, sml-adds | additivity test |
| 3 | Build one: measures, dimensions, joins | grain and keys; join direction; compiler | sml-build | grow the file, small compiler |
| 4 | dbt, Cube and LookML compared | three dialects; three traps; refuse or count once | sml-bench, sml-three | presets, count once per key |
| 5 | Giving AI the same definitions | tool calls; eight questions; evidence | sml-ask | request gate, instructions |
| 6 | Rolling it out without a rebuild | order; parity; owners and lock-in | sml-roll | parity check |

## Canon

Agreement: 28,974 values equal in JS and Python (tolerance 1e-6). 2,389 compiled queries give equal answers in SQLite 3.51.1 and
DuckDB 1.5.3. `--plant` (one value +0.1 percent, one count +1) reports 2 mismatches and exits 1.

- Rows: orders 489 (delivered 429, refunded 39, cancelled 21), lines 744, customers 210, products 7, regions 4, subscriber weeks 52.
- Revenue 13,606.64. Months 3,291.56 / 4,921.85 / 5,393.23. Orders 429. AOV 31.72: London 23.82, Rest of UK 28.24, Tokyo 34.56,
  Rest of Japan 61.47 (added 148.09, averaged 37.02). Refund rate 8.33%. Customers 157 (months 70/107/96). Subscribers 296
  (month ends 247/273/296; 13 weeks added 3,428). Units 883.
- Joined to lines: 24,581.30. Counted once per category, rows add to 22,391.54. Tins 9,274.34 joined, 7,870.01 once, 4,319.14 at line level.
- October: dashboard 4,382.25 (fees 248.50, refunded and cancelled 842.19), sheet 2,991.52 (+300.04, eight orders), notebook 5,607.39
  (-2,315.83), agreed 3,291.56. Readings/numbers: 24/20, 12/10, 4/4, 2/2, 1/1.
- Sixty questions (right/wrong/refused/overlap): refuse 51/0/9/0; once 51/0/2/7; join 51/6/2/1; no last_over 47/4/9/0; add 40/11/9/0;
  average 10/41/9/0; join+no last_over+add 37/21/2/0.
- Eight questions (right/wrong/refused): SQL 2/6/0; names 4/2/2; descriptions 7/1/0.
- Rollout reader-weeks: most-read 538, all ten 564, quiet 676, rebuild 1,289; best of 5,040 orders 486. Effort doubled: 763 / 951.

## Sources and tiers

Read at source: dbt docs (join logic, semantic models, ratio, latest spec, FAQs, MCP tools); Cube docs (joins, measures); Looker docs
(symmetric aggregates, relationship, measure types); Snowflake docs (semantic views, SQL, querying); Databricks docs (metric views,
joins, YAML); MetricFlow and Cube licence files; Apache Ossie repository and specification; dbt Developer Blog 7 Apr 2026;
arXiv 2604.25149 (PDF); podcast page with Robert Chang.
Abstract only: arXiv 2311.07509, arXiv 2609.22259 (author affiliation not found).
Reported or unread: Airbnb's own Minerva articles (HTTP 403, not read, nothing quoted). The 12,000 metrics come from the podcast page's summary.

Contested or thin: refuse or count once; one metric with two dates or two metrics; layer or knowledge. LLM accuracy tests come from
data.world, dbt Labs and Cube, all vendors. arXiv 2604.25149 is by two Cube employees; the Text-to-SQL b5 page calls it academic.
Apache Ossie: latest release found 0.1.1; secondary articles claim a 1.0 that its version history does not list.
"No word on the page" for semi-additive in Cube and Looker is limited to the measures and measure types pages.

## Seams (one line and a link, never retaught)

Business Intelligence a3, b4; Text-to-SQL b5; AI Infra b6; Data Warehouse a3; Data Modeling b6, b7; Metric Decomposition;
Requirements and Specs; Data Contracts; Data Governance; Data Observability.

## Not covered

Installing dbt, Cube or Looker; caching and performance; access rights; time zones; two metrics from two fact tables in one request
(explained, not built).
