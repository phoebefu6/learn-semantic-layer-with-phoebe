<!-- learn-with-phoebe hub banner -->
> ### 📚 Part of [**Learn with Phoebe**](https://phoebefu6.github.io/learn-with-phoebe/)
> The shelf of 277 free, hands-on courses on AI, data, and the craft around them. **[Browse every course ↗](https://phoebefu6.github.io/learn-with-phoebe/)**
<!-- /learn-with-phoebe hub banner -->

# learn-semantic-layer-with-phoebe

Six 45-minute sessions on the semantic layer: why three tools give three revenue numbers, what a metric definition holds, how to build a small layer, how dbt, Cube and LookML compare, how to give AI the same definitions, and how to roll it out. By Phoebe Fu.

1. Three tools, three answers
2. What a metric definition holds
3. Build one: measures, dimensions, joins
4. dbt, Cube and LookML compared (the bench)
5. Giving AI the same definitions
6. Rolling it out without a rebuild

## Run it

Static HTML, no build step and no network needed for the widgets. Serve the folder and open `index.html`:

    python3 -m http.server 8000

## Check the numbers

    node materials/sml-canon.js > node.json
    python3 materials/sml_reference.py node.json > python.json          # also runs the SQL in SQLite, and in DuckDB if installed
    python3 materials/compare_canon.py python.json node.json            # must report 0 mismatches
    python3 materials/compare_canon.py python.json node.json --plant    # must fail

`materials/sml_build_rows.py` writes the constructed rows with a fixed seed.

## Licences and data

- Kettle & Co, its orders, reports and readers are constructed. No real company data is used.
- The definition format is a small teaching format. The dbt, Cube and LookML code is written from public documentation and was not run in those products.
- Documentation, papers and interviews are linked and summarised, not copied. Product names belong to their owners.
