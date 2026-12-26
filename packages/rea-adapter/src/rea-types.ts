// The subset of REA 6.4.0 `analyze-javascript-application` JSON that the
// adapter reads. Shapes come from fixtures/samples; see fixtures/README.md.
// Everything is optional/unknown-typed because this is external input.

export type ReaProps = Record<string, unknown>;

export interface ReaLocation {
  available?: boolean;
  value?: {
    kind?: string;
    source?: string;
    path?: string;
    start?: { line?: number; column?: number };
    end?: { line?: number; column?: number };
  } | null;
}

export interface ReaEvidence {
  artifact?: { sha256?: string | null } | null;
  authority?: string;
  state?: string;
  confidence?: string;
  location?: ReaLocation;
  extractor?: { operation?: string } | null;
  limitations?: unknown[];
}

export interface ReaObservation {
  label?: string | null;
  properties?: ReaProps | null;
  evidence?: ReaEvidence | null;
  source_map_reference?: {
    /** Null in REA 6.5.0 when the map names no source; the adapter falls back to the node label. */
    source_name?: string | null;
    map_path?: string;
    resolution?: { kind?: string; path?: string } | null;
  } | null;
}

export interface ReaNode {
  node_id: string;
  kind: string;
  /** How REA keys the node, e.g. namespace `electron-call-path-step` (6.5.0). */
  identity?: { namespace?: string | null; key?: string | null; artifact_sha256?: string | null } | null;
  observations?: ReaObservation[];
}

export interface ReaEdge {
  edge_id: string;
  source_node_id: string;
  target_node_id: string;
  relation: string;
  properties?: ReaProps | null;
  evidence?: ReaEvidence | null;
}

export interface ReaCoverage {
  status?: string;
  truncated?: boolean;
  limits?: { name?: string; value?: number | null; unit?: string }[];
}

export interface ReaGraph {
  schema?: string;
  nodes: ReaNode[];
  edges: ReaEdge[];
  coverage?: ReaCoverage;
}

export interface ReaResult {
  evidence_id: string;
  operation: string;
  subject: {
    name?: string;
    identity?: { sha256?: string; format?: string };
    digest?: { sha256?: string };
    format?: string;
  };
  normalized_result: {
    graph: ReaGraph;
    summary?: { ipc?: Record<string, unknown> };
    statistics?: Record<string, unknown>;
    limitations?: unknown[];
    /** Only read by heuristics; never copied into StudioProject. */
    semantic_graph?: ReaSemanticGraph | null;
  };
}

/** The subset of REA `JavaScriptSemanticRelationGraph` that heuristics read. */
export interface ReaSemanticGraph {
  nodes?: ReaSemanticNode[];
  relations?: ReaSemanticRelation[];
  coverage?: ReaCoverage;
}

export interface ReaSemanticNode {
  node_id: string;
  kind: string;
  label?: string | null;
  identity?: {
    module_path?: string;
    source_range?: { start?: { line?: number; column?: number }; end?: { line?: number; column?: number } } | null;
    /** What the node is, e.g. `callable:callable:function:586:602`, `reference:15:read:app` or `binding:scope:program:0:642:binding:app`. */
    role_key?: string;
  } | null;
  /** The innermost function it is written in; null for functions themselves and for code outside any function. */
  function_node_id?: string | null;
  /** e.g. `{ operation_kind: 'read', property_path: ['notesApi', 'save'] }`. */
  properties?: ReaProps | null;
  evidence?: { location?: ReaLocation } | null;
}

export interface ReaSemanticRelation {
  source_node_id: string;
  target_node_id: string;
  /** e.g. `reads` (a variable and where it's read), `calls` (a call and the function it runs), `aliases` (a call and the variable that keeps its result). */
  relation: string;
}
