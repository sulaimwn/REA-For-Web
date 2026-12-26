// What every first look at a compiled program shares: who says so, and an empty map to fill.
import { STUDIO_SCHEMA_VERSION, type AboutTarget, type Evidence, type FindingCoverage, type Origin, type Relation, type StudioEdge, type StudioNode, type StudioProject, type TargetInfo } from '@rea-studio/schema';

export const FIRST_LOOK = 'first-look';
export interface LookedAt { name: string; sha256: string }

export const seenBy = (basis: string): Origin => ({ source: 'studio-heuristic', heuristic: FIRST_LOOK, basis });

/** Collects parts and links, each once. */
export class Draft {
  readonly nodes: StudioNode[] = [];
  readonly edges = new Map<string, StudioEdge>();
  readonly seen: Evidence;
  constructor(readonly app: LookedAt) {
    this.seen = { state: 'observed', confidence: 'exact', authority: 'artifact-bytes', extractor: FIRST_LOOK, location: { kind: 'artifact-path', file: app.name }, limitations: [] };
  }
  /** Links that are met again count their places. */
  link(source: string, relation: Relation, target: string, basis: string, details: StudioEdge['details'] = {}, evidence: Evidence = this.seen): void {
    const id = `${source} ${relation} ${target}`;
    const known = this.edges.get(id);
    if (!known) { this.edges.set(id, { id, source, target, relation, evidence, origin: seenBy(basis), details }); return; }
    if (known.details.callSites !== undefined) known.details.callSites = known.details.callSites! + (details.callSites ?? 1);
    if (details.event) known.details.event ??= details.event;
    // Done right away in one place is done right away. Something that was only made there may still have to wait.
    if (known.details.when && !details.when && details.mechanism !== 'new') delete known.details.when;
    else if (details.when && known.details.mechanism === 'new') known.details.when ??= details.when;
    if (details.mechanism && !known.details.mechanism?.split(' / ').includes(details.mechanism)) known.details.mechanism = [known.details.mechanism, details.mechanism].filter(Boolean).join(' / ');
  }
  project({ target, limitations, findings, truncated = false }: {
    target: Pick<TargetInfo, 'name' | 'version' | 'format' | 'appKind'> & { about?: AboutTarget }; limitations: string[]; findings: FindingCoverage[]; truncated?: boolean;
  }): StudioProject {
    const { about, ...rest } = target;
    return {
      schemaVersion: STUDIO_SCHEMA_VERSION, id: this.app.sha256,
      target: { ...rest, sha256: this.app.sha256, ...(about && Object.keys(about).length ? { about } : {}) },
      analysis: {
        engine: { package: 'rea-for-web', version: '1', operation: FIRST_LOOK }, reaEvidenceId: '', coverage: { status: truncated ? 'partial' : 'complete', truncated, limits: [] }, limitations,
        statistics: { relevantFiles: 1, parsedJavascriptFiles: 0, parseFailures: 0, findings: this.nodes.length }, filesWithAnalysisIssues: 0, omitted: [],
      },
      findings, nodes: this.nodes, edges: [...this.edges.values()],
      ipcSummary: { operations: 0, literalChannels: 0, dynamicChannelOperations: 0, rendererTransmissions: 0, rendererListeners: 0, mainHandlers: 0, pairedRendererTransmissions: 0, ambiguousRendererTransmissions: 0, unpairedLiteralRendererTransmissions: 0 },
    };
  }
}

export const found = (category: FindingCoverage['category'], count: number, coverage: FindingCoverage['coverage'], notes: string[] = []): FindingCoverage => ({ category, status: count > 0 ? 'found' : 'not-found', count, unresolvedCount: 0, coverage, notes: count > 0 ? notes : [] });

/** What a program says about itself in its version details, without the words that say nothing. */
export function aboutFrom(said: { product?: string | null | undefined; description?: string | null | undefined; author?: string | null | undefined }, name: string): AboutTarget {
  const line = (v: string | null | undefined) => { const s = (v ?? '').replace(/\s+/gu, ' ').trim(); return s && s.length <= 300 ? s : undefined; };
  const [product, description, author] = [line(said.product), line(said.description), line(said.author)];
  const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();
  return {
    ...(product && !same(product, name) ? { productName: product } : {}),
    ...(description && !same(description, name) && !same(description, product ?? '') ? { description } : {}),
    ...(author && !same(author, name) ? { author } : {}),
  };
}
