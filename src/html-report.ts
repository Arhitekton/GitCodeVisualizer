import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import type { DependencyGraph } from './graph.js'

export interface HtmlReportOptions {
  /** Output directory. Defaults to `./report` relative to cwd */
  outDir?: string
  /** Title shown in the HTML page */
  title?: string
}

export interface HtmlReportResult {
  htmlFile: string
  jsonFile: string
}

// ---------------------------------------------------------------------------
// Serialise the graph into a plain JSON structure for the browser
// ---------------------------------------------------------------------------

interface SerializedNode {
  id: string
  label: string
  external: boolean
}

interface SerializedEdge {
  from: string
  to: string
  specifier: string
}

interface SerializedGraph {
  nodes: SerializedNode[]
  edges: SerializedEdge[]
  isolatedNodes: string[]
  cycles: string[][]
}

export function serializeGraph(graph: DependencyGraph): SerializedGraph {
  return {
    nodes: [...graph.nodes.values()].map((n) => ({
      id: n.id,
      label: n.label,
      external: n.external,
    })),
    edges: graph.edges.map((e) => ({
      from: e.from,
      to: e.to,
      specifier: e.specifier,
    })),
    isolatedNodes: graph.isolatedNodes,
    cycles: graph.cycles,
  }
}

// ---------------------------------------------------------------------------
// HTML template
// ---------------------------------------------------------------------------

export function buildHtml(title: string, graphJson: string): string {
  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(title)}</title>
  <script src="https://cdn.jsdelivr.net/npm/cytoscape@3.31.0/dist/cytoscape.min.js"></script>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0f1117;
      color: #e2e8f0;
      height: 100vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    /* ── Top bar ── */
    #topbar {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 16px;
      background: #1a1d27;
      border-bottom: 1px solid #2d3148;
      flex-wrap: wrap;
    }
    #topbar h1 {
      font-size: 15px;
      font-weight: 600;
      color: #7dd3fc;
      margin-right: auto;
      white-space: nowrap;
    }
    #search {
      padding: 5px 10px;
      border-radius: 6px;
      border: 1px solid #3a3f5c;
      background: #0f1117;
      color: #e2e8f0;
      font-size: 13px;
      width: 220px;
      outline: none;
      transition: border-color .15s;
    }
    #search:focus { border-color: #7dd3fc; }

    .badge {
      font-size: 12px;
      padding: 3px 8px;
      border-radius: 99px;
      white-space: nowrap;
    }
    .badge-blue  { background: #1e3a5f; color: #7dd3fc; }
    .badge-green { background: #14532d; color: #86efac; }
    .badge-red   { background: #450a0a; color: #fca5a5; }
    .badge-yellow{ background: #422006; color: #fde68a; }

    /* ── Main layout ── */
    #main {
      flex: 1;
      display: flex;
      overflow: hidden;
    }

    /* ── Graph canvas ── */
    #cy {
      flex: 1;
      height: 100%;
      background: #0f1117;
    }

    /* ── Side panel ── */
    #panel {
      width: 300px;
      flex-shrink: 0;
      background: #1a1d27;
      border-left: 1px solid #2d3148;
      overflow-y: auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    #panel h2 {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: .08em;
      color: #64748b;
      margin-bottom: 6px;
    }

    .stat-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 13px;
      padding: 4px 0;
      border-bottom: 1px solid #2d3148;
    }
    .stat-label { color: #94a3b8; }
    .stat-value { font-weight: 600; }

    #node-detail { display: none; }
    #node-detail h2 { color: #7dd3fc; }

    .detail-section { margin-top: 10px; }
    .detail-section h3 {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: .08em;
      color: #64748b;
      margin-bottom: 6px;
    }
    .dep-item {
      font-size: 12px;
      padding: 3px 0;
      color: #94a3b8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .dep-item span { color: #e2e8f0; }

    #cycles-list { display: flex; flex-direction: column; gap: 6px; }
    .cycle-item {
      font-size: 11px;
      background: #2d0a0a;
      border: 1px solid #7f1d1d;
      border-radius: 6px;
      padding: 6px 8px;
      line-height: 1.6;
      word-break: break-all;
    }

    #btn-reset {
      margin-top: auto;
      padding: 7px 12px;
      border-radius: 6px;
      border: 1px solid #3a3f5c;
      background: transparent;
      color: #94a3b8;
      font-size: 12px;
      cursor: pointer;
      transition: background .15s, color .15s;
    }
    #btn-reset:hover { background: #2d3148; color: #e2e8f0; }

    .tooltip {
      position: fixed;
      background: #1a1d27;
      border: 1px solid #3a3f5c;
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 12px;
      color: #e2e8f0;
      pointer-events: none;
      display: none;
      max-width: 320px;
      word-break: break-all;
      z-index: 9999;
    }
  </style>
</head>
<body>

<!-- Top bar -->
<div id="topbar">
  <h1>codeviz — Dependency Graph</h1>
  <input id="search" type="text" placeholder="Search files…" autocomplete="off" spellcheck="false" />
  <span class="badge badge-blue" id="badge-files">0 files</span>
  <span class="badge badge-green" id="badge-deps">0 deps</span>
  <span class="badge badge-yellow" id="badge-isolated">0 isolated</span>
  <span class="badge badge-red" id="badge-cycles">0 cycles</span>
</div>

<!-- Main -->
<div id="main">
  <div id="cy"></div>

  <div id="panel">
    <!-- Summary (shown when nothing is selected) -->
    <div id="summary">
      <h2>Summary</h2>
      <div class="stat-row"><span class="stat-label">Files scanned</span>  <span class="stat-value" id="stat-files">—</span></div>
      <div class="stat-row"><span class="stat-label">Internal deps</span>  <span class="stat-value" id="stat-deps">—</span></div>
      <div class="stat-row"><span class="stat-label">Isolated files</span> <span class="stat-value" id="stat-isolated">—</span></div>
      <div class="stat-row"><span class="stat-label">Circular deps</span>  <span class="stat-value" id="stat-cycles">—</span></div>
    </div>

    <!-- Node detail (shown on click) -->
    <div id="node-detail">
      <h2 id="detail-label">—</h2>
      <div class="detail-section">
        <h3>Imports</h3>
        <div id="detail-imports"></div>
      </div>
      <div class="detail-section">
        <h3>Imported by</h3>
        <div id="detail-importedby"></div>
      </div>
    </div>

    <!-- Cycles -->
    <div id="cycles-section" style="display:none">
      <h2>⊗ Circular Dependencies</h2>
      <div id="cycles-list"></div>
    </div>

    <button id="btn-reset">Reset view</button>
  </div>
</div>

<div class="tooltip" id="tooltip"></div>

<script>
(function () {
  // ── Embedded graph data ────────────────────────────────────────────────
  const GRAPH = ${graphJson};

  // ── Build Cytoscape elements ───────────────────────────────────────────
  const cycleIds = new Set(GRAPH.cycles.flat());
  const isolatedSet = new Set(GRAPH.isolatedNodes);

  const elements = [];

  for (const n of GRAPH.nodes) {
    elements.push({
      data: {
        id: n.id,
        label: n.label,
        external: n.external,
        isolated: isolatedSet.has(n.id),
        inCycle: cycleIds.has(n.id),
      }
    });
  }

  for (let i = 0; i < GRAPH.edges.length; i++) {
    const e = GRAPH.edges[i];
    elements.push({
      data: {
        id: 'e' + i,
        source: e.from,
        target: e.to,
        specifier: e.specifier,
        external: e.to.startsWith('external:'),
      }
    });
  }

  // ── Init Cytoscape ─────────────────────────────────────────────────────
  const cy = cytoscape({
    container: document.getElementById('cy'),
    elements,
    style: [
      {
        selector: 'node',
        style: {
          'background-color': '#2563eb',
          'label': 'data(label)',
          'color': '#e2e8f0',
          'font-size': '10px',
          'text-valign': 'bottom',
          'text-margin-y': '4px',
          'text-wrap': 'ellipsis',
          'text-max-width': '120px',
          'width': '28px',
          'height': '28px',
          'border-width': '2px',
          'border-color': '#1d4ed8',
          'transition-property': 'background-color, border-color, width, height',
          'transition-duration': '0.15s',
        }
      },
      {
        selector: 'node[?external]',
        style: {
          'background-color': '#374151',
          'border-color': '#4b5563',
          'width': '20px',
          'height': '20px',
          'font-size': '9px',
          'color': '#9ca3af',
          'shape': 'diamond',
        }
      },
      {
        selector: 'node[?isolated]',
        style: {
          'background-color': '#92400e',
          'border-color': '#d97706',
        }
      },
      {
        selector: 'node[?inCycle]',
        style: {
          'background-color': '#991b1b',
          'border-color': '#ef4444',
        }
      },
      {
        selector: 'node:selected, node.highlighted',
        style: {
          'background-color': '#0ea5e9',
          'border-color': '#38bdf8',
          'width': '36px',
          'height': '36px',
          'z-index': 10,
        }
      },
      {
        selector: 'node.faded',
        style: { 'opacity': 0.2 }
      },
      {
        selector: 'edge',
        style: {
          'width': 1.5,
          'line-color': '#334155',
          'target-arrow-color': '#334155',
          'target-arrow-shape': 'triangle',
          'curve-style': 'bezier',
          'opacity': 0.7,
          'transition-property': 'line-color, opacity',
          'transition-duration': '0.15s',
        }
      },
      {
        selector: 'edge[?external]',
        style: {
          'line-color': '#1e3a5f',
          'target-arrow-color': '#1e3a5f',
          'line-style': 'dashed',
          'opacity': 0.4,
        }
      },
      {
        selector: 'edge.highlighted',
        style: {
          'line-color': '#38bdf8',
          'target-arrow-color': '#38bdf8',
          'width': 2.5,
          'opacity': 1,
          'z-index': 5,
        }
      },
      {
        selector: 'edge.faded',
        style: { 'opacity': 0.05 }
      },
    ],
    layout: {
      name: 'cose',
      animate: false,
      nodeRepulsion: () => 8000,
      idealEdgeLength: () => 80,
      edgeElasticity: () => 100,
      gravity: 0.25,
      numIter: 1000,
      randomize: false,
      componentSpacing: 80,
    },
    wheelSensitivity: 0.3,
    minZoom: 0.05,
    maxZoom: 4,
  });

  // ── Statistics ─────────────────────────────────────────────────────────
  const internalNodes = GRAPH.nodes.filter(n => !n.external);
  const internalEdges = GRAPH.edges.filter(e => !e.to.startsWith('external:'));
  const nFiles    = internalNodes.length;
  const nDeps     = internalEdges.length;
  const nIsolated = GRAPH.isolatedNodes.length;
  const nCycles   = GRAPH.cycles.length;

  document.getElementById('stat-files').textContent    = nFiles;
  document.getElementById('stat-deps').textContent     = nDeps;
  document.getElementById('stat-isolated').textContent = nIsolated;
  document.getElementById('stat-cycles').textContent   = nCycles === 0 ? 'none ✓' : nCycles;
  document.getElementById('stat-cycles').style.color   = nCycles === 0 ? '#86efac' : '#fca5a5';

  document.getElementById('badge-files').textContent    = nFiles + ' files';
  document.getElementById('badge-deps').textContent     = nDeps + ' deps';
  document.getElementById('badge-isolated').textContent = nIsolated + ' isolated';
  document.getElementById('badge-cycles').textContent   = nCycles + ' cycles';

  // ── Cycles panel ──────────────────────────────────────────────────────
  if (nCycles > 0) {
    document.getElementById('cycles-section').style.display = 'block';
    const list = document.getElementById('cycles-list');
    const nodeLabel = (id) => {
      const n = GRAPH.nodes.find(n => n.id === id);
      return n ? n.label : id;
    };
    for (const cycle of GRAPH.cycles) {
      const div = document.createElement('div');
      div.className = 'cycle-item';
      div.textContent = cycle.map(nodeLabel).join(' → ');
      list.appendChild(div);
    }
  }

  // ── Node selection ─────────────────────────────────────────────────────
  const summary    = document.getElementById('summary');
  const nodeDetail = document.getElementById('node-detail');

  function showSummary() {
    summary.style.display = 'block';
    nodeDetail.style.display = 'none';
    cy.elements().removeClass('highlighted faded');
  }

  function showNodeDetail(node) {
    summary.style.display = 'none';
    nodeDetail.style.display = 'block';

    const data = node.data();
    document.getElementById('detail-label').textContent = data.label;

    // Highlight neighbourhood
    cy.elements().addClass('faded');
    const neighbourhood = node.closedNeighborhood();
    neighbourhood.removeClass('faded').addClass('highlighted');
    node.removeClass('faded highlighted').addClass('highlighted');

    // Imports (outgoing edges → targets)
    const importsList = document.getElementById('detail-imports');
    importsList.innerHTML = '';
    node.outgoers('edge').forEach(edge => {
      const target = edge.target();
      const div = document.createElement('div');
      div.className = 'dep-item';
      div.innerHTML = '<span>' + escHtml(target.data('label')) + '</span>';
      div.title = edge.data('specifier');
      importsList.appendChild(div);
    });
    if (importsList.children.length === 0) {
      importsList.innerHTML = '<div class="dep-item" style="color:#4b5563">none</div>';
    }

    // Imported by (incoming edges → sources)
    const importedByList = document.getElementById('detail-importedby');
    importedByList.innerHTML = '';
    node.incomers('edge').forEach(edge => {
      const source = edge.source();
      const div = document.createElement('div');
      div.className = 'dep-item';
      div.innerHTML = '<span>' + escHtml(source.data('label')) + '</span>';
      importedByList.appendChild(div);
    });
    if (importedByList.children.length === 0) {
      importedByList.innerHTML = '<div class="dep-item" style="color:#4b5563">none</div>';
    }
  }

  cy.on('tap', 'node', function (evt) {
    showNodeDetail(evt.target);
  });

  cy.on('tap', function (evt) {
    if (evt.target === cy) showSummary();
  });

  // ── Search ─────────────────────────────────────────────────────────────
  const searchInput = document.getElementById('search');
  searchInput.addEventListener('input', function () {
    const q = this.value.trim().toLowerCase();
    if (!q) {
      cy.elements().removeClass('highlighted faded');
      return;
    }
    cy.elements().addClass('faded');
    const matched = cy.nodes().filter(n => n.data('label').toLowerCase().includes(q));
    matched.removeClass('faded').addClass('highlighted');
    if (matched.length > 0) {
      cy.animate({ fit: { eles: matched, padding: 80 }, duration: 300 });
    }
  });

  // ── Reset ──────────────────────────────────────────────────────────────
  document.getElementById('btn-reset').addEventListener('click', function () {
    searchInput.value = '';
    showSummary();
    cy.animate({ fit: { padding: 40 }, duration: 300 });
  });

  // ── Tooltip on hover ───────────────────────────────────────────────────
  const tooltip = document.getElementById('tooltip');
  cy.on('mouseover', 'node', function (evt) {
    const d = evt.target.data();
    tooltip.textContent = d.id.startsWith('external:') ? 'npm: ' + d.label : d.id;
    tooltip.style.display = 'block';
  });
  cy.on('mouseout', 'node', function () {
    tooltip.style.display = 'none';
  });
  cy.on('mousemove', function (evt) {
    const e = evt.originalEvent;
    tooltip.style.left = (e.clientX + 14) + 'px';
    tooltip.style.top  = (e.clientY + 14) + 'px';
  });

  // ── Fit on load ────────────────────────────────────────────────────────
  cy.ready(function () {
    cy.fit(undefined, 40);
  });

  // ── Helpers ────────────────────────────────────────────────────────────
  function escHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
})();
</script>
</body>
</html>
`;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Generates a self-contained HTML report and a companion `graph.json` file
 * inside `outDir`. Returns the paths of the created files.
 */
export async function generateHtmlReport(
  graph: DependencyGraph,
  options: HtmlReportOptions = {},
): Promise<HtmlReportResult> {
  const outDir = resolve(options.outDir ?? 'report')
  const title = options.title ?? 'codeviz — Dependency Graph'

  await mkdir(outDir, { recursive: true })

  const serialized = serializeGraph(graph)
  const graphJson = JSON.stringify(serialized, null, 2)

  const jsonFile = join(outDir, 'graph.json')
  await writeFile(jsonFile, graphJson, 'utf8')

  const html = buildHtml(title, graphJson)
  const htmlFile = join(outDir, 'index.html')
  await writeFile(htmlFile, html, 'utf8')

  return { htmlFile, jsonFile }
}
