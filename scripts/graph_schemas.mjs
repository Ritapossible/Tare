// Writes graphs/<name>.input.schema.json and .output.schema.json from src/graph.js, so the schemas
// pasted into the console are the ones Tare's code expects. Run: node scripts/graph_schemas.mjs
import { writeFileSync } from "node:fs";
import { GRAPH_SCHEMAS } from "../src/graph.js";

for (const [name, { input, output }] of Object.entries(GRAPH_SCHEMAS)) {
  writeFileSync(`graphs/${name}.input.schema.json`, JSON.stringify(input, null, 2) + "\n");
  writeFileSync(`graphs/${name}.output.schema.json`, JSON.stringify(output, null, 2) + "\n");
  console.log(`graphs/${name}.{input,output}.schema.json`);
}
