/* node materials/sml-canon.js > node.json */
process.stdout.write(JSON.stringify(require("../assets/sml-live.js").canon(), null, 1) + "\n");
