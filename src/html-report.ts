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

// kind: 'entry' | 'unreferenced' | 'isolated'
interface SerializedUnreferencedFile {
  id: string
  label: string
  kind: string
  matchedPattern?: string
}

interface SerializedGraph {
  nodes: SerializedNode[]
  edges: SerializedEdge[]
  unreferencedFiles: SerializedUnreferencedFile[]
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
    unreferencedFiles: graph.unreferencedFiles.map((f) => ({
      id: f.id,
      label: f.label,
      kind: f.kind,
      matchedPattern: f.matchedPattern,
    })),
    cycles: graph.cycles,
  }
}

// ---------------------------------------------------------------------------
// HTML template
// ---------------------------------------------------------------------------

export function buildHtml(title: string, graphJson: string): string {
  return `<!DOCTYPE html>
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
    .badge-blue   { background: #1e3a5f; color: #7dd3fc; }
    .badge-green  { background: #14532d; color: #86efac; }
    .badge-red    { background: #450a0a; color: #fca5a5; }
    .badge-yellow { background: #422006; color: #fde68a; }
    .badge-purple { background: #2e1065; color: #c4b5fd; }

    #main { flex: 1; display: flex; overflow: hidden; }

    #cy { flex: 1; height: 100%; background: #0f1117; }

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
    #node-detail h2 { color: #7dd3fc; font-size: 13px; text-transform: none; }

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

    .list-section { display: flex; flex-direction: column; gap: 6px; }
    .list-item {
      font-size: 11px;
      border-radius: 6px;
      padding: 6px 8px;
      line-height: 1.6;
      word-break: break-all;
    }
    .list-item-dead-unreferenced { background: #1e0a3d; border: 1px solid #5b21b6; }
    .list-item-dead-isolated     { background: #2d0a0a; border: 1px solid #7f1d1d; }
    .list-item-entry             { background: #0a1f0f; border: 1px solid #166534; color: #86efac; }
    .list-item-cycle             { background: #2d0a0a; border: 1px solid #7f1d1d; }

    .list-item .item-tag {
      font-size: 10px;
      opacity: 0.6;
      margin-left: 6px;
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

    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11px;
      color: #64748b;
    }
    .legend-dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      margin-right: 4px;
      vertical-align: middle;
    }
  </style>
</head>
<body>

<div id="topbar">
  <h1>codeviz</h1>
  <input id="search" type="text" placeholder="Search files\u2026" autocomplete="off" spellcheck="false" />
  <span class="badge badge-blue"   id="badge-files">0 files</span>
  <span class="badge badge-green"  id="badge-deps">0 deps</span>
  <span class="badge badge-yellow" id="badge-dead">0 dead</span>
  <span class="badge badge-purple" id="badge-entries">0 entries</span>
  <span class="badge badge-red"    id="badge-cycles">0 cycles</span>
</div>

<div id="main">
  <div id="cy"></div>

  <div id="panel">

    <div id="summary">
      <h2>Summary</h2>
      <div class="stat-row"><span class="stat-label">Files scanned</span> <span class="stat-value" id="stat-files">—</span></div>
      <div class="stat-row"><span class="stat-label">Internal deps</span> <span class="stat-value" id="stat-deps">—</span></div>
      <div class="stat-row"><span class="stat-label">Entry points</span>  <span class="stat-value" id="stat-entries">—</span></div>
      <div class="stat-row"><span class="stat-label">Dead code</span>     <span class="stat-value" id="stat-dead">—</span></div>
      <div class="stat-row"><span class="stat-label">Circular deps</span> <span class="stat-value" id="stat-cycles">—</span></div>

      <div class="legend" style="margin-top:12px">
        <div><span class="legend-dot" style="background:#2563eb"></span>normal</div>
        <div><span class="legend-dot" style="background:#166534;border-radius:0"></span>entry point</div>
        <div><span class="legend-dot" style="background:#7c3aed"></span>unreferenced</div>
        <div><span class="legend-dot" style="background:#d97706"></span>isolated</div>
        <div><span class="legend-dot" style="background:#ef4444"></span>cycle</div>
        <div><span class="legend-dot" style="background:#4b5563;transform:rotate(45deg)"></span>npm pkg</div>
      </div>
    </div>

    <div id="node-detail">
      <h2 id="detail-label">—</h2>
      <div id="detail-kind" style="font-size:11px;margin-top:2px;margin-bottom:8px;color:#64748b"></div>
      <div class="detail-section">
        <h3>Imports</h3>
        <div id="detail-imports"></div>
      </div>
      <div class="detail-section">
        <h3>Imported by</h3>
        <div id="detail-importedby"></div>
      </div>
    </div>

    <div id="deadcode-section" style="display:none">
      <h2>&#9888; Dead Code</h2>
      <div class="list-section" id="deadcode-list"></div>
    </div>

    <div id="entries-section" style="display:none">
      <h2>&#10003; Entry Points</h2>
      <div class="list-section" id="entries-list"></div>
    </div>

    <div id="cycles-section" style="display:none">
      <h2>&#8855; Circular Dependencies</h2>
      <div class="list-section" id="cycles-list"></div>
    </div>

    <button id="btn-reset">Reset view</button>
  </div>
</div>

<div class="tooltip" id="tooltip"></div>

<script>
(function () {
  var GRAPH = ${graphJson};

  // ── Index unreferenced files by id for fast lookup ─────────────────────
  var kindById = {};
  var matchedPatternById = {};
  for (var i = 0; i < GRAPH.unreferencedFiles.length; i++) {
    var uf = GRAPH.unreferencedFiles[i];
    kindById[uf.id] = uf.kind;
    if (uf.matchedPattern) matchedPatternById[uf.id] = uf.matchedPattern;
  }

  var cycleIds = {};
  for (var ci = 0; ci < GRAPH.cycles.length; ci++) {
    var cyc = GRAPH.cycles[ci];
    for (var cj = 0; cj < cyc.length; cj++) cycleIds[cyc[cj]] = true;
  }

  // ── Build Cytoscape elements ───────────────────────────────────────────
  var elements = [];

  for (var ni = 0; ni < GRAPH.nodes.length; ni++) {
    var n = GRAPH.nodes[ni];
    var kind = kindById[n.id] || 'normal';
    elements.push({
      data: {
        id: n.id,
        label: n.label,
        external: n.external,
        kind: kind,
        inCycle: !!cycleIds[n.id],
      }
    });
  }

  for (var ei = 0; ei < GRAPH.edges.length; ei++) {
    var e = GRAPH.edges[ei];
    elements.push({
      data: {
        id: 'e' + ei,
        source: e.from,
        target: e.to,
        specifier: e.specifier,
        external: e.to.indexOf('external:') === 0,
      }
    });
  }

  // ── Cytoscape ──────────────────────────────────────────────────────────
  var cy = cytoscape({
    container: document.getElementById('cy'),
    elements: elements,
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
      // external npm package — grey diamond
      {
        selector: 'node[?external]',
        style: {
          'background-color': '#374151',
          'border-color': '#4b5563',
          'width': '18px', 'height': '18px',
          'font-size': '9px', 'color': '#9ca3af',
          'shape': 'diamond',
        }
      },
      // intentional entry point — green square
      {
        selector: 'node[kind = "entry"]',
        style: {
          'background-color': '#14532d',
          'border-color': '#16a34a',
          'shape': 'round-rectangle',
        }
      },
      // unreferenced (suspicious dead code) — purple
      {
        selector: 'node[kind = "unreferenced"]',
        style: {
          'background-color': '#4c1d95',
          'border-color': '#7c3aed',
        }
      },
      // isolated (no edges at all, most suspicious) — amber
      {
        selector: 'node[kind = "isolated"]',
        style: {
          'background-color': '#92400e',
          'border-color': '#d97706',
        }
      },
      // in a cycle — red (overrides other colours, highest priority)
      {
        selector: 'node[?inCycle]',
        style: {
          'background-color': '#991b1b',
          'border-color': '#ef4444',
        }
      },
      {
        selector: 'node.highlighted',
        style: {
          'background-color': '#0ea5e9',
          'border-color': '#38bdf8',
          'width': '36px', 'height': '36px',
          'z-index': 10,
        }
      },
      { selector: 'node.faded', style: { 'opacity': 0.15 } },
      {
        selector: 'edge',
        style: {
          'width': 1.5,
          'line-color': '#334155',
          'target-arrow-color': '#334155',
          'target-arrow-shape': 'triangle',
          'curve-style': 'bezier',
          'opacity': 0.7,
        }
      },
      {
        selector: 'edge[?external]',
        style: {
          'line-color': '#1e3a5f',
          'target-arrow-color': '#1e3a5f',
          'line-style': 'dashed',
          'opacity': 0.35,
        }
      },
      {
        selector: 'edge.highlighted',
        style: {
          'line-color': '#38bdf8',
          'target-arrow-color': '#38bdf8',
          'width': 2.5, 'opacity': 1, 'z-index': 5,
        }
      },
      { selector: 'edge.faded', style: { 'opacity': 0.04 } },
    ],
    layout: {
      name: 'cose',
      animate: false,
      nodeRepulsion: function() { return 8000; },
      idealEdgeLength: function() { return 80; },
      edgeElasticity: function() { return 100; },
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
  var internalNodes = GRAPH.nodes.filter(function(n) { return !n.external; });
  var internalEdges = GRAPH.edges.filter(function(e) { return e.to.indexOf('external:') !== 0; });
  var nFiles   = internalNodes.length;
  var nDeps    = internalEdges.length;
  var nCycles  = GRAPH.cycles.length;
  var nEntries = GRAPH.unreferencedFiles.filter(function(f) { return f.kind === 'entry'; }).length;
  var deadFiles = GRAPH.unreferencedFiles.filter(function(f) { return f.kind === 'unreferenced' || f.kind === 'isolated'; });
  var nDead    = deadFiles.length;

  function setText(id, val) { document.getElementById(id).textContent = val; }
  function setColor(id, col) { document.getElementById(id).style.color = col; }

  setText('stat-files',   nFiles);
  setText('stat-deps',    nDeps);
  setText('stat-entries', nEntries);
  setText('stat-dead',    nDead === 0 ? 'none \u2713' : nDead);
  setColor('stat-dead',   nDead === 0 ? '#86efac' : '#fca5a5');
  setText('stat-cycles',  nCycles === 0 ? 'none \u2713' : nCycles);
  setColor('stat-cycles', nCycles === 0 ? '#86efac' : '#fca5a5');

  setText('badge-files',   nFiles + ' files');
  setText('badge-deps',    nDeps + ' deps');
  setText('badge-dead',    nDead + ' dead');
  setText('badge-entries', nEntries + ' entries');
  setText('badge-cycles',  nCycles + ' cycles');

  // ── Dead code panel ────────────────────────────────────────────────────
  if (nDead > 0) {
    document.getElementById('deadcode-section').style.display = 'block';
    var dcList = document.getElementById('deadcode-list');
    for (var di = 0; di < deadFiles.length; di++) {
      var df = deadFiles[di];
      var div = document.createElement('div');
      div.className = 'list-item list-item-dead-' + df.kind;
      div.textContent = df.label;
      var tag = document.createElement('span');
      tag.className = 'item-tag';
      tag.textContent = df.kind === 'isolated' ? 'isolated' : 'never imported';
      div.appendChild(tag);
      div.title = df.kind === 'isolated'
        ? 'No imports and not imported by any file'
        : 'Imports other files but is never imported itself';
      dcList.appendChild(div);
    }
  }

  // ── Entry points panel ─────────────────────────────────────────────────
  var entryFiles = GRAPH.unreferencedFiles.filter(function(f) { return f.kind === 'entry'; });
  if (entryFiles.length > 0) {
    document.getElementById('entries-section').style.display = 'block';
    var entList = document.getElementById('entries-list');
    for (var eni = 0; eni < entryFiles.length; eni++) {
      var ef = entryFiles[eni];
      var ediv = document.createElement('div');
      ediv.className = 'list-item list-item-entry';
      ediv.textContent = ef.label;
      if (ef.matchedPattern) {
        var etag = document.createElement('span');
        etag.className = 'item-tag';
        etag.textContent = ef.matchedPattern;
        ediv.appendChild(etag);
      }
      ediv.title = 'Intentional entry point — matched pattern: ' + (ef.matchedPattern || 'custom');
      entList.appendChild(ediv);
    }
  }

  // ── Cycles panel ──────────────────────────────────────────────────────
  if (nCycles > 0) {
    document.getElementById('cycles-section').style.display = 'block';
    var cyList = document.getElementById('cycles-list');
    for (var cyi = 0; cyi < GRAPH.cycles.length; cyi++) {
      var cycle = GRAPH.cycles[cyi];
      var cdiv = document.createElement('div');
      cdiv.className = 'list-item list-item-cycle';
      cdiv.textContent = cycle.map(function(id) {
        var found = GRAPH.nodes.find(function(n) { return n.id === id; });
        return found ? found.label : id;
      }).join(' \u2192 ');
      cyList.appendChild(cdiv);
    }
  }

  // ── Node selection ─────────────────────────────────────────────────────
  var summary    = document.getElementById('summary');
  var nodeDetail = document.getElementById('node-detail');

  function showSummary() {
    summary.style.display = 'block';
    nodeDetail.style.display = 'none';
    cy.elements().removeClass('highlighted faded');
  }

  var KIND_LABELS = {
    normal:       '',
    entry:        'Entry point (intentional root)',
    unreferenced: 'Unreferenced \u2014 never imported by any other file',
    isolated:     'Isolated \u2014 no imports and not imported',
  };

  function showNodeDetail(node) {
    summary.style.display = 'none';
    nodeDetail.style.display = 'block';

    var data = node.data();
    document.getElementById('detail-label').textContent = data.label;
    document.getElementById('detail-kind').textContent  = data.inCycle
      ? 'Part of a circular dependency'
      : (KIND_LABELS[data.kind] || '');

    cy.elements().addClass('faded');
    var neighbourhood = node.closedNeighborhood();
    neighbourhood.removeClass('faded').addClass('highlighted');
    node.removeClass('faded highlighted').addClass('highlighted');

    var importsList = document.getElementById('detail-imports');
    importsList.innerHTML = '';
    node.outgoers('edge').forEach(function(edge) {
      var target = edge.target();
      var div = document.createElement('div');
      div.className = 'dep-item';
      div.innerHTML = '<span>' + escHtml(target.data('label')) + '</span>';
      div.title = edge.data('specifier');
      importsList.appendChild(div);
    });
    if (importsList.children.length === 0) {
      importsList.innerHTML = '<div class="dep-item" style="color:#4b5563">none</div>';
    }

    var importedByList = document.getElementById('detail-importedby');
    importedByList.innerHTML = '';
    node.incomers('edge').forEach(function(edge) {
      var source = edge.source();
      var div = document.createElement('div');
      div.className = 'dep-item';
      div.innerHTML = '<span>' + escHtml(source.data('label')) + '</span>';
      importedByList.appendChild(div);
    });
    if (importedByList.children.length === 0) {
      importedByList.innerHTML = '<div class="dep-item" style="color:#4b5563">none</div>';
    }
  }

  cy.on('tap', 'node', function(evt) { showNodeDetail(evt.target); });
  cy.on('tap', function(evt) { if (evt.target === cy) showSummary(); });

  // ── Search ─────────────────────────────────────────────────────────────
  var searchInput = document.getElementById('search');
  searchInput.addEventListener('input', function() {
    var q = this.value.trim().toLowerCase();
    if (!q) { cy.elements().removeClass('highlighted faded'); return; }
    cy.elements().addClass('faded');
    var matched = cy.nodes().filter(function(n) {
      return n.data('label').toLowerCase().indexOf(q) !== -1;
    });
    matched.removeClass('faded').addClass('highlighted');
    if (matched.length > 0) cy.animate({ fit: { eles: matched, padding: 80 }, duration: 300 });
  });

  // ── Reset ──────────────────────────────────────────────────────────────
  document.getElementById('btn-reset').addEventListener('click', function() {
    searchInput.value = '';
    showSummary();
    cy.animate({ fit: { padding: 40 }, duration: 300 });
  });

  // ── Tooltip ────────────────────────────────────────────────────────────
  var tooltip = document.getElementById('tooltip');
  cy.on('mouseover', 'node', function(evt) {
    var d = evt.target.data();
    var lines = [d.id.indexOf('external:') === 0 ? 'npm: ' + d.label : d.id];
    if (d.kind && d.kind !== 'normal' && d.kind !== 'external') lines.push(KIND_LABELS[d.kind] || d.kind);
    if (d.inCycle) lines.push('Part of a circular dependency');
    tooltip.textContent = lines.join(' | ');
    tooltip.style.display = 'block';
  });
  cy.on('mouseout', 'node', function() { tooltip.style.display = 'none'; });
  cy.on('mousemove', function(evt) {
    var e = evt.originalEvent;
    tooltip.style.left = (e.clientX + 14) + 'px';
    tooltip.style.top  = (e.clientY + 14) + 'px';
  });

  cy.ready(function() { cy.fit(undefined, 40); });

  function escHtml(s) {
    return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
})();
</script>
</body>
</html>`;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function generateHtmlReport(
  graph: DependencyGraph,
  options: HtmlReportOptions = {},
): Promise<HtmlReportResult> {
  const outDir = resolve(options.outDir ?? 'report')
  const title  = options.title ?? 'codeviz — Dependency Graph'

  await mkdir(outDir, { recursive: true })

  const graphJson = JSON.stringify(serializeGraph(graph), null, 2)

  const jsonFile = join(outDir, 'graph.json')
  await writeFile(jsonFile, graphJson, 'utf8')

  const htmlFile = join(outDir, 'index.html')
  await writeFile(htmlFile, buildHtml(title, graphJson), 'utf8')

  return { htmlFile, jsonFile }
}
