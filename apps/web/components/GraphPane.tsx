'use client';

import { Background, Controls, MiniMap, ReactFlow, ReactFlowProvider, useNodesInitialized, useReactFlow, type Node } from '@xyflow/react';
import { CONFIDENCE_LEVELS, EVIDENCE_STATES } from '@rea-studio/schema';
import { useEffect, useMemo, useState } from 'react';
import { buildView, type Focus, type KindNodeData } from '../lib/graph-view';
import { KIND_META, KIND_ORDER, displayName, type ProjectIndex } from '../lib/project';
import { KindNode } from './KindNode';

const nodeTypes = { kind: KindNode };

const clear = { kind: '', state: '', confidence: '' };

interface Props {
  back: (() => void) | null;
  forward: (() => void) | null;
  filterOpen: boolean;
  setFilterOpen: (open: boolean) => void;
  ix: ProjectIndex;
  focus: Focus;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onFocus: (focus: Focus) => void;
}

/** Re-fits once React Flow has measured the nodes of a new view. */
function FitOnChange({ token }: { token: string }) {
  const { fitView } = useReactFlow();
  const measured = useNodesInitialized();
  useEffect(() => {
    if (measured) void fitView({ padding: 0.12, maxZoom: 1.2, duration: 200 });
  }, [token, measured, fitView]);
  return null;
}

export function GraphPane({ back, forward, filterOpen, setFilterOpen, ix, focus, selectedId, onSelect, onFocus }: Props) {
  const [filters, setFilters] = useState(clear);
  const count = Object.values(filters).filter(Boolean).length;
  // Layout depends only on what's in view, not on selection; selection is applied below.
  const view = useMemo(() => buildView(ix, focus, filters), [ix, focus, filters]);
  const nodes = useMemo(() => view.nodes.map((n) => ({ ...n, selected: n.id === selectedId })), [view, selectedId]);
  const focusNode = focus.mode === 'node' ? ix.byId.get(focus.id) : undefined;
  const hiddenFocus = count > 0 && focus.mode === 'node' && !nodes.some(node => node.id === focus.id);
  const token = JSON.stringify(filters) + (focus.mode === 'overview' ? 'overview' : focus.mode === 'set' ? `set:${focus.ids.join(',')}` : focus.id);

  return (
    <section className="graph-pane" aria-label="Graph">
      <div>
        <div className="graph-pane__bar">
          <div className="nav-tools">
            <button className="tool" aria-label="Go back" title="Back" disabled={!back} onClick={() => back?.()}>←</button>
            <button className="tool" aria-label="Go forward" title="Forward" disabled={!forward} onClick={() => forward?.()}>→</button>
          </div>
          <button
            type="button"
            className={`crumb ${focus.mode === 'overview' ? 'crumb--here' : ''}`}
            aria-current={focus.mode === 'overview' ? 'page' : undefined}
            onClick={() => onFocus({ mode: 'overview' })}
          >
            Architecture overview
          </button>
          {focus.mode === 'set' && (
            <>
              <span className="crumb-sep">/</span>
              <span className="crumb crumb--here">{focus.label}</span>
            </>
          )}
          {focusNode && (
            <>
              <span className="crumb-sep">/</span>
              <span className="crumb crumb--here">Neighborhood of <code>{displayName(focusNode)}</code></span>
            </>
          )}
          <button className="tool" aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}>
            Filters{count ? ' · ' + count : ''}
          </button>
          {!!count && <button className="link" onClick={() => setFilters(clear)}>Clear filters</button>}
          <span className="graph-pane__meta" aria-live="polite">
            {view.nodes.length} {view.nodes.length === 1 ? 'node' : 'nodes'} · {view.edges.length} {view.edges.length === 1 ? 'link' : 'links'}
            {view.basis && ` · ${view.basis}`}
            {view.hidden > 0 &&
              (focus.mode === 'overview'
                ? ` · ${view.hidden} more parts not drawn (use search or the findings list)`
                : ` · ${view.hidden} more neighbors hidden (see inspector)`)}
          </span>
        </div>
        {filterOpen && <div className="graph-filters" role="group" aria-label="Filter visible nodes">
          <label>Node kind<select value={filters.kind} onChange={e => setFilters({ ...filters, kind: e.target.value })}>
            <option value="">All kinds</option>
            {KIND_ORDER.filter(kind => ix.byKind.has(kind)).map(kind => <option key={kind} value={kind}>{KIND_META[kind].plural}</option>)}
          </select></label>
          <label>Evidence<select value={filters.state} onChange={e => setFilters({ ...filters, state: e.target.value })}>
            <option value="">All states</option>
            {EVIDENCE_STATES.map(state => <option key={state}>{state}</option>)}
          </select></label>
          <label>Confidence<select value={filters.confidence} onChange={e => setFilters({ ...filters, confidence: e.target.value })}>
            <option value="">All levels</option>
            {CONFIDENCE_LEVELS.map(level => <option key={level}>{level}</option>)}
          </select></label>
        </div>}
      </div>
      {view.nodes.length === 0 ? (
        <div className="empty">{count ? 'No nodes match in this view. Clear filters or search the whole project in the sidebar.' : 'Nothing to draw for this view.'}</div>
      ) : (
        <ReactFlowProvider key={token}>
          <ReactFlow
            nodes={nodes}
            edges={view.edges}
            nodeTypes={nodeTypes}
            onNodeClick={(_, n: Node<KindNodeData>) => onSelect(n.id)}
            onNodeDoubleClick={(_, n: Node<KindNodeData>) => onFocus({ mode: 'node', id: n.id })}
            nodesConnectable={false}
            nodesDraggable
            minZoom={0.1}
            proOptions={{ hideAttribution: false }}
            colorMode="system"
            fitView
            fitViewOptions={{ padding: 0.12, maxZoom: 1.2 }}
          >
            <FitOnChange token={token} />
            <Background gap={24} />
            <MiniMap pannable zoomable style={{ width: 150, height: 100 }} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </ReactFlowProvider>
      )}
      <p className="graph-pane__hint" role="status">
        {hiddenFocus ? 'Filters hide the focused node. Clear filters to see its full neighborhood.'
          : count ? 'Filtering nodes in this view. Search and Inspector still show the full project.'
          : 'Click a node to inspect it. Double-click to see its neighborhood.'}
      </p>
    </section>
  );
}
