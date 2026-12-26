// Makes a test sample from what REA says about an app in this folder. Every node, edge and relation stays; only fields
// the adapter doesn't read are left out, and the local path. REA's hashes no longer match, so REA itself would reject it.
//
//   npx rea analyze-javascript-application packages/rea-adapter/tests/samples/electron-shapes --format json > full.json
//   node packages/rea-adapter/tests/samples/trim.mjs full.json packages/rea-adapter/tests/samples/electron-shapes.trimmed.rea-7.2.0.json
//
// The machine these were made on had an older Node.js than REA's command accepts, so they come from the same analysis
// called from code (`analyzeJavaScriptApplication`). For fixtures/sample-apps/tiny-electron.asar that gives what the
// command wrote into fixtures/samples, apart from the input path, the format option and the evidence id.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inFile, outFile] = process.argv;
const full = JSON.parse(readFileSync(inFile, 'utf8'));
const pick = (from, ...keys) => Object.fromEntries(keys.filter((k) => from[k] !== undefined).map((k) => [k, from[k]]));
const evidence = (e) => pick(e, 'authority', 'state', 'confidence', 'artifact', 'location', 'extractor', 'limitations');
const coverage = (c) => pick(c, 'status', 'truncated', 'omitted_count', 'limits');
const { graph, semantic_graph: semantic, ...rest } = full.normalized_result;

const trimmed = {
  _fixture_trim: { note: 'Recorded with REA from the folder of the same name, then trimmed by packages/rea-adapter/tests/samples/trim.mjs. All nodes, edges and relations are kept; fields the adapter doesn’t read are left out.' },
  ...pick(full, 'evidence_id', 'subject', 'provider', 'predicate_type', 'operation', 'confidence', 'authority', 'limitations'),
  normalized_result: {
    ...pick(rest, 'format', 'summary', 'statistics', 'limitations'),
    graph: {
      ...pick(graph, 'root_node_ids', 'limitations'),
      coverage: coverage(graph.coverage),
      nodes: graph.nodes.map((n) => ({ ...n, observations: n.observations.map((o) => ({ ...pick(o, 'label', 'properties'), evidence: evidence(o.evidence) })) })),
      edges: graph.edges.map((e) => ({ ...pick(e, 'edge_id', 'source_node_id', 'target_node_id', 'relation', 'properties'), evidence: evidence(e.evidence) })),
    },
    semantic_graph: {
      coverage: coverage(semantic.coverage),
      nodes: semantic.nodes.map((n) => ({
        ...pick(n, 'node_id', 'kind', 'label', 'function_node_id', 'properties'), identity: pick(n.identity, 'module_path', 'source_range', 'role_key'), evidence: pick(n.evidence, 'location'),
      })),
      relations: semantic.relations.map((r) => pick(r, 'source_node_id', 'target_node_id', 'relation', 'resolution')),
    },
  },
};
trimmed.subject = { ...trimmed.subject, local_path: '<INPUT_PATH>' };
writeFileSync(outFile, `${JSON.stringify(trimmed)}\n`);
