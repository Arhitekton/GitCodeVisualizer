import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import type { DependencyGraph, ArchitectureViolation } from './graph.js'

export interface HtmlReportOptions {
  outDir?: string
  title?: string
}

export interface HtmlReportResult {
  htmlFile: string
  jsonFile: string
}

// ---------------------------------------------------------------------------
// Serialise graph for the browser
// ---------------------------------------------------------------------------

interface SerializedUnreferencedFile {
  id: string
  label: string
  kind: string          // 'entry' | 'unreferenced' | 'isolated'
  matchedPattern?: string
}

interface SerializedGraph {
  nodes:            Array<{ id: string; label: string; external: boolean }>
  edges:            Array<{ from: string; to: string; specifier: string }>
  unreferencedFiles: SerializedUnreferencedFile[]
  cycles:           string[][]
  violations:       ArchitectureViolation[]
}

export function serializeGraph(graph: DependencyGraph): SerializedGraph {
  return {
    nodes: [...graph.nodes.values()].map((n) => ({
      id: n.id, label: n.label, external: n.external,
    })),
    edges: graph.edges.map((e) => ({
      from: e.from, to: e.to, specifier: e.specifier,
    })),
    unreferencedFiles: graph.unreferencedFiles.map((f) => ({
      id: f.id, label: f.label, kind: f.kind, matchedPattern: f.matchedPattern,
    })),
    cycles: graph.cycles,
    violations: graph.violations,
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
      background: #0f1117; color: #e2e8f0;
      height: 100vh; display: flex; flex-direction: column; overflow: hidden;
    }
    #topbar {
      flex-shrink: 0; display: flex; align-items: center; gap: 12px;
      padding: 10px 16px; background: #1a1d27; border-bottom: 1px solid #2d3148; flex-wrap: wrap;
    }
    #topbar h1 { font-size: 15px; font-weight: 600; color: #7dd3fc; margin-right: auto; white-space: nowrap; }
    #search {
      padding: 5px 10px; border-radius: 6px; border: 1px solid #3a3f5c;
      background: #0f1117; color: #e2e8f0; font-size: 13px; width: 220px;
      outline: none; transition: border-color .15s;
    }
    #search:focus { border-color: #7dd3fc; }
    .badge { font-size: 12px; padding: 3px 8px; border-radius: 99px; white-space: nowrap; cursor: default; }
    .badge-blue   { background: #1e3a5f; color: #7dd3fc; }
    .badge-green  { background: #14532d; color: #86efac; }
    .badge-red    { background: #450a0a; color: #fca5a5; }
    .badge-yellow { background: #422006; color: #fde68a; }
    .badge-purple { background: #2e1065; color: #c4b5fd; }
    #main { flex: 1; display: flex; overflow: hidden; }
    #cy   { flex: 1; height: 100%; background: #0f1117; }
    #panel {
      width: 300px; flex-shrink: 0; background: #1a1d27;
      border-left: 1px solid #2d3148; overflow-y: auto;
      padding: 16px; display: flex; flex-direction: column; gap: 14px;
    }
    #panel h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: #64748b; margin-bottom: 6px; }
    .stat-row {
      display: flex; justify-content: space-between; align-items: center;
      font-size: 13px; padding: 4px 0; border-bottom: 1px solid #2d3148;
    }
    .stat-label { color: #94a3b8; }
    .stat-value { font-weight: 600; }
    /* node detail */
    #node-detail { display: none; }
    #detail-title { font-size: 13px; font-weight: 600; color: #7dd3fc; word-break: break-all; }
    #detail-kind  { font-size: 11px; margin: 3px 0 8px; color: #64748b; }
    /* tabs */
    .tabs { display: flex; border-bottom: 1px solid #2d3148; margin-bottom: 8px; }
    .tab-btn {
      flex: 1; padding: 5px 4px; font-size: 11px; text-align: center;
      background: none; border: none; color: #64748b; cursor: pointer;
      border-bottom: 2px solid transparent; transition: color .15s, border-color .15s;
    }
    .tab-btn:hover  { color: #cbd5e1; }
    .tab-btn.active { color: #7dd3fc; border-bottom-color: #7dd3fc; }
    .tab-pane { display: none; }
    .tab-pane.active { display: block; }
    .tab-hint { font-size: 11px; color: #64748b; margin-bottom: 6px; }
    /* impact list */
    .impact-group { margin-bottom: 8px; }
    .impact-depth { font-size: 10px; color: #475569; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 3px; }
    .impact-item {
      font-size: 12px; padding: 3px 6px; border-radius: 4px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      cursor: pointer; transition: background .1s;
    }
    .impact-item:hover { background: #1e293b; }
    .impact-item.upstream   { color: #fca5a5; }
    .impact-item.downstream { color: #fde68a; }
    .impact-empty { font-size: 12px; color: #4b5563; }
    /* direct deps */
    .dep-item { font-size: 12px; padding: 3px 0; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dep-item span { color: #e2e8f0; }
    .dep-section h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: #64748b; margin: 8px 0 4px; }
    /* list sections (dead code, cycles, entries, violations) */
    .list-section { display: flex; flex-direction: column; gap: 5px; }
    .list-item { font-size: 11px; border-radius: 6px; padding: 5px 8px; line-height: 1.5; word-break: break-all; }
    .list-item-dead-unreferenced { background: #1e0a3d; border: 1px solid #5b21b6; }
    .list-item-dead-isolated     { background: #2d0a0a; border: 1px solid #7f1d1d; }
    .list-item-entry             { background: #0a1f0f; border: 1px solid #166534; color: #86efac; }
    .list-item-cycle             { background: #2d0a0a; border: 1px solid #7f1d1d; }
    .list-item-violation         { background: #2d0a0a; border: 1px solid #7f1d1d; }
    .item-tag { font-size: 10px; opacity: 0.55; margin-left: 6px; }
    #btn-reset {
      padding: 7px 12px; border-radius: 6px; border: 1px solid #3a3f5c;
      background: transparent; color: #94a3b8; font-size: 12px; cursor: pointer;
      transition: background .15s, color .15s; margin-top: auto;
    }
    #btn-reset:hover { background: #2d3148; color: #e2e8f0; }
    .tooltip {
      position: fixed; background: #1a1d27; border: 1px solid #3a3f5c;
      border-radius: 6px; padding: 6px 10px; font-size: 12px; color: #e2e8f0;
      pointer-events: none; display: none; max-width: 340px;
      word-break: break-all; z-index: 9999;
    }
    .legend { display: flex; flex-wrap: wrap; gap: 8px; font-size: 11px; color: #64748b; }
    .legend-dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 4px; vertical-align: middle; }
  </style>
</head>
<body>

  <div id="topbar">
    <h1>${escHtml(title)}</h1>
    <input type="text" id="search" placeholder="Search files..." autocomplete="off" />
    <span class="badge badge-blue"   id="badge-files"></span>
    <span class="badge badge-green"  id="badge-deps"></span>
    <span class="badge badge-yellow" id="badge-entries"></span>
    <span class="badge badge-red"    id="badge-dead"></span>
    <span class="badge badge-red"    id="badge-cycles"></span>
    <span class="badge badge-red"    id="badge-violations"></span>
  </div>

  <div id="main">
    <div id="cy"></div>

    <div id="panel">

      <!-- Summary -->
      <div id="summary">
        <h2>Summary</h2>
        <div class="stat-row"><span class="stat-label">Files scanned</span><span class="stat-value" id="stat-files">—</span></div>
        <div class="stat-row"><span class="stat-label">Internal deps</span><span class="stat-value" id="stat-deps">—</span></div>
        <div class="stat-row"><span class="stat-label">Entry points</span> <span class="stat-value" id="stat-entries">—</span></div>
        <div class="stat-row"><span class="stat-label">Dead code</span>    <span class="stat-value" id="stat-dead">—</span></div>
        <div class="stat-row"><span class="stat-label">Circular deps</span><span class="stat-value" id="stat-cycles">—</span></div>
        <div class="stat-row"><span class="stat-label">Violations</span>   <span class="stat-value" id="stat-violations">—</span></div>
        <div class="legend" style="margin-top:10px">
          <div><span class="legend-dot" style="background:#2563eb"></span>normal</div>
          <div><span class="legend-dot" style="background:#166534;border-radius:2px"></span>entry</div>
          <div><span class="legend-dot" style="background:#7c3aed"></span>unreferenced</div>
          <div><span class="legend-dot" style="background:#d97706"></span>isolated</div>
          <div><span class="legend-dot" style="background:#ef4444"></span>cycle/violation</div>
          <div><span class="legend-dot" style="background:#4b5563;border-radius:2px;transform:rotate(45deg);display:inline-block"></span>npm</div>
        </div>
      </div>

      <!-- Node detail (shown on click) -->
      <div id="node-detail">
        <div id="detail-title">—</div>
        <div id="detail-kind"></div>

        <div class="tabs">
          <button class="tab-btn active" id="tab-btn-upstream"   onclick="switchTab('upstream')">Upstream</button>
          <button class="tab-btn"        id="tab-btn-downstream" onclick="switchTab('downstream')">Downstream</button>
          <button class="tab-btn"        id="tab-btn-direct"     onclick="switchTab('direct')">Direct</button>
        </div>

        <div class="tab-pane active" id="tab-upstream">
          <p class="tab-hint">Files that will break if this one changes</p>
          <div id="detail-upstream"></div>
        </div>
        <div class="tab-pane" id="tab-downstream">
          <p class="tab-hint">Files this transitively imports</p>
          <div id="detail-downstream"></div>
        </div>
        <div class="tab-pane" id="tab-direct">
          <div class="dep-section"><h3>Imports directly</h3><div id="detail-imports"></div></div>
          <div class="dep-section"><h3>Imported directly by</h3><div id="detail-importedby"></div></div>
        </div>
      </div>

      <!-- Dead code -->
      <div id="deadcode-section" style="display:none">
        <h2>&#9888; Dead Code</h2>
        <div class="list-section" id="deadcode-list"></div>
      </div>

      <!-- Entry points -->
      <div id="entries-section" style="display:none">
        <h2>&#10003; Entry Points</h2>
        <div class="list-section" id="entries-list"></div>
      </div>

      <!-- Cycles -->
      <div id="cycles-section" style="display:none">
        <h2>&#8855; Circular Dependencies</h2>
        <div class="list-section" id="cycles-list"></div>
      </div>

      <!-- Violations -->
      <div id="violations-section" style="display:none">
        <h2>&#10006; Arch Violations</h2>
        <div class="list-section" id="violations-list"></div>
      </div>

      <button id="btn-reset">Reset view</button>
    </div>
  </div>

  <div class="tooltip" id="tooltip"></div>

  <script>
  (function () {
    var GRAPH = ${graphJson};

    // ── Index by id ────────────────────────────────────────────────────────
    var nodeById = {};
    for (var ni = 0; ni < GRAPH.nodes.length; ni++) {
      nodeById[GRAPH.nodes[ni].id] = GRAPH.nodes[ni];
    }

    var kindById = {};
    var patternById = {};
    for (var ui = 0; ui < GRAPH.unreferencedFiles.length; ui++) {
      var uf = GRAPH.unreferencedFiles[ui];
      kindById[uf.id] = uf.kind;
      if (uf.matchedPattern) patternById[uf.id] = uf.matchedPattern;
    }

    var cycleIdSet = {};
    for (var ci = 0; ci < GRAPH.cycles.length; ci++) {
      for (var cj = 0; cj < GRAPH.cycles[ci].length; cj++) cycleIdSet[GRAPH.cycles[ci][cj]] = true;
    }

    var violationIdSet = {};
    for (var vi = 0; vi < GRAPH.violations.length; vi++) {
      violationIdSet[GRAPH.violations[vi].from] = true;
      violationIdSet[GRAPH.violations[vi].to] = true;
    }

    // ── Adjacency lists (built once, used for impact BFS) ─────────────────
    var adj  = {};   // forward:  id -> [id, ...]
    var radj = {};   // reverse:  id -> [id, ...]
    for (var ei = 0; ei < GRAPH.edges.length; ei++) {
      var e = GRAPH.edges[ei];
      if (e.to.indexOf('external:') === 0) continue;
      if (!adj[e.from])  adj[e.from]  = [];
      if (!radj[e.to])   radj[e.to]   = [];
      adj[e.from].push(e.to);
      radj[e.to].push(e.from);
    }

    function bfs(startId, adjacency) {
      // returns [{id, label, depth}] sorted by depth then label, excluding start
      var visited = {};
      var queue = [{id: startId, depth: 0}];
      visited[startId] = 0;
      var result = [];
      while (queue.length > 0) {
        var item = queue.shift();
        if (item.id !== startId) {
          result.push({ id: item.id, label: (nodeById[item.id] || {label: item.id}).label, depth: item.depth });
        }
        var neighbours = adjacency[item.id] || [];
        for (var k = 0; k < neighbours.length; k++) {
          var nb = neighbours[k];
          if (!(nb in visited)) {
            visited[nb] = item.depth + 1;
            queue.push({id: nb, depth: item.depth + 1});
          }
        }
      }
      result.sort(function(a,b){ return a.depth - b.depth || a.label.localeCompare(b.label); });
      return result;
    }

    // ── Cytoscape elements ─────────────────────────────────────────────────
    var elements = [];
    for (var ni2 = 0; ni2 < GRAPH.nodes.length; ni2++) {
      var n = GRAPH.nodes[ni2];
      elements.push({ data: {
        id: n.id, label: n.label, external: n.external,
        kind: kindById[n.id] || 'normal',
        inCycle: !!cycleIdSet[n.id],
        isViolation: !!violationIdSet[n.id],
      }});
    }
    for (var ei2 = 0; ei2 < GRAPH.edges.length; ei2++) {
      var eg = GRAPH.edges[ei2];
      elements.push({ data: {
        id: 'e' + ei2, source: eg.from, target: eg.to, specifier: eg.specifier,
        external: eg.to.indexOf('external:') === 0,
      }});
    }

    // ── Cytoscape ──────────────────────────────────────────────────────────
    var cy = cytoscape({
      container: document.getElementById('cy'),
      elements: elements,
      style: [
        { selector: 'node', style: {
          'background-color': '#2563eb', 'label': 'data(label)',
          'color': '#e2e8f0', 'font-size': '10px',
          'text-valign': 'bottom', 'text-margin-y': '4px',
          'text-wrap': 'ellipsis', 'text-max-width': '120px',
          'width': '28px', 'height': '28px',
          'border-width': '2px', 'border-color': '#1d4ed8',
          'transition-property': 'background-color, border-color, width, height',
          'transition-duration': '0.15s',
        }},
        { selector: 'node[?external]', style: {
          'background-color': '#374151', 'border-color': '#4b5563',
          'width': '18px', 'height': '18px', 'font-size': '9px', 'color': '#9ca3af', 'shape': 'diamond',
        }},
        { selector: 'node[kind = "entry"]', style: {
          'background-color': '#14532d', 'border-color': '#16a34a', 'shape': 'round-rectangle',
        }},
        { selector: 'node[kind = "unreferenced"]', style: {
          'background-color': '#4c1d95', 'border-color': '#7c3aed',
        }},
        { selector: 'node[kind = "isolated"]', style: {
          'background-color': '#92400e', 'border-color': '#d97706',
        }},
        { selector: 'node[?inCycle], node[?isViolation]', style: {
          'background-color': '#991b1b', 'border-color': '#ef4444',
        }},
        { selector: 'node.highlighted', style: {
          'background-color': '#0ea5e9', 'border-color': '#38bdf8',
          'width': '36px', 'height': '36px', 'z-index': 10,
        }},
        { selector: 'node.impact-upstream', style: {
          'background-color': '#7f1d1d', 'border-color': '#ef4444',
          'border-width': '3px', 'z-index': 8,
        }},
        { selector: 'node.impact-downstream', style: {
          'background-color': '#78350f', 'border-color': '#f59e0b',
          'border-width': '3px', 'z-index': 8,
        }},
        { selector: 'node.faded', style: { 'opacity': 0.12 }},
        { selector: 'edge', style: {
          'width': 1.5, 'line-color': '#334155', 'target-arrow-color': '#334155',
          'target-arrow-shape': 'triangle', 'curve-style': 'bezier', 'opacity': 0.7,
        }},
        { selector: 'edge[?external]', style: {
          'line-color': '#1e3a5f', 'target-arrow-color': '#1e3a5f',
          'line-style': 'dashed', 'opacity': 0.3,
        }},
        { selector: 'edge.highlighted', style: {
          'line-color': '#38bdf8', 'target-arrow-color': '#38bdf8',
          'width': 2.5, 'opacity': 1, 'z-index': 5,
        }},
        { selector: 'edge.impact-upstream', style: {
          'line-color': '#ef4444', 'target-arrow-color': '#ef4444',
          'width': 2, 'opacity': 0.8, 'z-index': 4,
        }},
        { selector: 'edge.impact-downstream', style: {
          'line-color': '#f59e0b', 'target-arrow-color': '#f59e0b',
          'width': 2, 'opacity': 0.8, 'z-index': 4,
        }},
        { selector: 'edge.faded', style: { 'opacity': 0.04 }},
      ],
      layout: {
        name: 'cose', animate: false,
        nodeRepulsion: function(){ return 8000; },
        idealEdgeLength: function(){ return 80; },
        edgeElasticity: function(){ return 100; },
        gravity: 0.25, numIter: 1000, randomize: false, componentSpacing: 80,
      },
      wheelSensitivity: 0.3, minZoom: 0.05, maxZoom: 4,
    });

    // ── Statistics ─────────────────────────────────────────────────────────
    var nFiles   = GRAPH.nodes.filter(function(n){ return !n.external; }).length;
    var nDeps    = GRAPH.edges.filter(function(e){ return e.to.indexOf('external:') !== 0; }).length;
    var nCycles  = GRAPH.cycles.length;
    var nViol    = GRAPH.violations.length;
    var nEntries = GRAPH.unreferencedFiles.filter(function(f){ return f.kind === 'entry'; }).length;
    var deadFiles= GRAPH.unreferencedFiles.filter(function(f){ return f.kind === 'unreferenced' || f.kind === 'isolated'; });
    var nDead    = deadFiles.length;

    function setText(id, v) { document.getElementById(id).textContent = v; }
    function setColor(id, c) { document.getElementById(id).style.color = c; }

    setText('stat-files',   nFiles);
    setText('stat-deps',    nDeps);
    setText('stat-entries', nEntries);
    setText('stat-dead',    nDead   === 0 ? 'none \u2713' : nDead);  setColor('stat-dead',   nDead   === 0 ? '#86efac' : '#fca5a5');
    setText('stat-cycles',  nCycles === 0 ? 'none \u2713' : nCycles); setColor('stat-cycles', nCycles === 0 ? '#86efac' : '#fca5a5');
    setText('stat-violations', nViol === 0 ? 'none \u2713' : nViol);  setColor('stat-violations', nViol === 0 ? '#86efac' : '#fca5a5');

    setText('badge-files',   nFiles   + ' files');
    setText('badge-deps',    nDeps    + ' deps');
    setText('badge-dead',    nDead    + ' dead');
    setText('badge-entries', nEntries + ' entries');
    setText('badge-cycles',  nCycles  + ' cycles');
    setText('badge-violations', nViol + ' violations');

    // ── Dead code panel ────────────────────────────────────────────────────
    if (nDead > 0) {
      document.getElementById('deadcode-section').style.display = 'block';
      var dcList = document.getElementById('deadcode-list');
      deadFiles.forEach(function(df) {
        var d = document.createElement('div');
        d.className = 'list-item list-item-dead-' + df.kind;
        d.textContent = df.label;
        var t = document.createElement('span'); t.className = 'item-tag';
        t.textContent = df.kind === 'isolated' ? 'isolated' : 'never imported';
        d.appendChild(t);
        d.title = df.kind === 'isolated' ? 'No imports and not imported' : 'Never imported by any other file';
        dcList.appendChild(d);
      });
    }

    // ── Entry points panel ─────────────────────────────────────────────────
    var entryFiles = GRAPH.unreferencedFiles.filter(function(f){ return f.kind === 'entry'; });
    if (entryFiles.length > 0) {
      document.getElementById('entries-section').style.display = 'block';
      var entList = document.getElementById('entries-list');
      entryFiles.forEach(function(ef) {
        var d = document.createElement('div');
        d.className = 'list-item list-item-entry';
        d.textContent = ef.label;
        if (ef.matchedPattern) {
          var t = document.createElement('span'); t.className = 'item-tag';
          t.textContent = ef.matchedPattern; d.appendChild(t);
        }
        d.title = 'Intentional entry point — pattern: ' + (ef.matchedPattern || 'custom');
        entList.appendChild(d);
      });
    }

    // ── Cycles panel ──────────────────────────────────────────────────────
    if (nCycles > 0) {
      document.getElementById('cycles-section').style.display = 'block';
      var cyList = document.getElementById('cycles-list');
      GRAPH.cycles.forEach(function(cycle) {
        var d = document.createElement('div');
        d.className = 'list-item list-item-cycle';
        d.textContent = cycle.map(function(id){ return (nodeById[id] || {label: id}).label; }).join(' \u2192 ');
        cyList.appendChild(d);
      });
    }

    // ── Violations panel ──────────────────────────────────────────────────
    if (nViol > 0) {
      document.getElementById('violations-section').style.display = 'block';
      var vList = document.getElementById('violations-list');
      GRAPH.violations.forEach(function(v) {
        var d = document.createElement('div');
        d.className = 'list-item list-item-violation';
        var desc = v.ruleType === 'disallow' ? 'not allowed to depend on ' : 'only allowed to depend on specific layers, but found ';
        d.innerHTML = '<b>' + escHtml(v.fromLabel) + '</b><br/><span style="opacity:0.6;font-size:10px">' + desc + '</span><b>' + escHtml(v.toLabel) + '</b>';
        vList.appendChild(d);
      });
    }

    // ── Tab switching ──────────────────────────────────────────────────────
    var currentTab = 'upstream';
    function switchTab(name) {
      currentTab = name;
      ['upstream','downstream','direct'].forEach(function(t) {
        document.getElementById('tab-btn-' + t).classList.toggle('active', t === name);
        document.getElementById('tab-' + t).classList.toggle('active', t === name);
      });
    }
    window.switchTab = switchTab;

    // ── Node detail / impact ───────────────────────────────────────────────
    var summary    = document.getElementById('summary');
    var nodeDetail = document.getElementById('node-detail');

    var KIND_LABELS = {
      entry:        'Entry point (intentional root)',
      unreferenced: 'Unreferenced \u2014 never imported',
      isolated:     'Isolated \u2014 no imports and not imported',
    };

    function renderImpactList(containerId, items, cls) {
      var el = document.getElementById(containerId);
      el.innerHTML = '';
      if (items.length === 0) {
        el.innerHTML = '<div class="impact-empty">none</div>'; return;
      }
      var lastDepth = -1;
      items.forEach(function(f) {
        if (f.depth !== lastDepth) {
          var g = document.createElement('div'); g.className = 'impact-group';
          var lbl = document.createElement('div'); lbl.className = 'impact-depth';
          lbl.textContent = f.depth === 1 ? 'direct' : 'depth ' + f.depth;
          g.appendChild(lbl); el.appendChild(g); lastDepth = f.depth;
        }
        var row = document.createElement('div');
        row.className = 'impact-item ' + cls;
        row.textContent = f.label;
        row.title = f.id;
        // clicking an impact item focuses that node
        (function(fid){ row.addEventListener('click', function() {
          var target = cy.getElementById(fid);
          if (target.length) { cy.animate({ fit: { eles: target, padding: 120 }, duration: 300 }); }
        }); })(f.id);
        el.lastChild.appendChild(row);
      });
    }

    function showNodeDetail(node) {
      summary.style.display = 'none';
      nodeDetail.style.display = 'block';

      var data = node.data();
      document.getElementById('detail-title').textContent = data.label;
      document.getElementById('detail-kind').textContent  =
        data.inCycle ? 'Part of a circular dependency' : (KIND_LABELS[data.kind] || '');

      // Impact BFS
      var upstream   = bfs(data.id, radj);
      var downstream = bfs(data.id, adj);

      renderImpactList('detail-upstream',   upstream,   'upstream');
      renderImpactList('detail-downstream', downstream, 'downstream');

      // Direct imports / imported-by
      var importsList = document.getElementById('detail-imports');
      importsList.innerHTML = '';
      node.outgoers('edge').forEach(function(edge) {
        var target = edge.target();
        var d = document.createElement('div'); d.className = 'dep-item';
        d.innerHTML = '<span>' + escHtml(target.data('label')) + '</span>';
        d.title = edge.data('specifier');
        importsList.appendChild(d);
      });

      var importedByList = document.getElementById('detail-importedby');
      importedByList.innerHTML = '';
      node.incomers('edge').forEach(function(edge) {
        var source = edge.source();
        var d = document.createElement('div'); d.className = 'dep-item';
        d.innerHTML = '<span>' + escHtml(source.data('label')) + '</span>';
        importedByList.appendChild(d);
      });

      // Highlight selected node and its transitive impact
      cy.elements().removeClass('impact-upstream impact-downstream faded highlighted');
      node.addClass('highlighted');

      upstream.forEach(function(f) { cy.getElementById(f.id).addClass('impact-upstream'); });
      downstream.forEach(function(f) { cy.getElementById(f.id).addClass('impact-downstream'); });

      // Highlight edges too
      cy.edges().forEach(function(e) {
        if (e.source().hasClass('impact-upstream') && e.target().hasClass('impact-upstream') || e.source().id() === data.id && e.target().hasClass('impact-downstream')) {
          // this is a bit simplified, but highlights the main flow
        }
      });
      // More precise edge highlighting
      cy.elements('.impact-upstream, .impact-downstream, .highlighted').neighborhood('edge').forEach(function(e){
        if (upstream.some(function(u){return u.id === e.source().id()}) && (upstream.some(function(u){return u.id === e.target().id()}) || e.target().id() === data.id)) {
          e.addClass('impact-upstream');
        }
        if ((downstream.some(function(d){return d.id === e.target().id()}) || e.target().id() === data.id) && (downstream.some(function(d){return d.id === e.source().id()}) || e.source().id() === data.id)) {
           if (e.source().id() === data.id || downstream.some(function(d){return d.id === e.source().id()})) {
             e.addClass('impact-downstream');
           }
        }
      });

      cy.elements().not('.highlighted, .impact-upstream, .impact-downstream').addClass('faded');
    }

    function resetView() {
      summary.style.display = 'block';
      nodeDetail.style.display = 'none';
      cy.elements().removeClass('highlighted faded impact-upstream impact-downstream');
      cy.animate({ fit: { padding: 40 }, duration: 400 });
    }
    document.getElementById('btn-reset').addEventListener('click', resetView);

    // ── Search ────────────────────────────────────────────────────────────
    var searchInput = document.getElementById('search');
    searchInput.addEventListener('input', function() {
      var term = searchInput.value.toLowerCase();
      if (!term) { resetView(); return; }
      summary.style.display = 'block';
      nodeDetail.style.display = 'none';
      cy.elements().removeClass('highlighted faded impact-upstream impact-downstream');
      var matches = cy.nodes().filter(function(n) { return n.data('label').toLowerCase().indexOf(term) !== -1; });
      if (matches.length > 0) {
        matches.addClass('highlighted');
        cy.nodes().not(matches).addClass('faded');
        cy.edges().addClass('faded');
      }
    });

    // ── Events ────────────────────────────────────────────────────────────
    cy.on('tap', 'node', function(e) { showNodeDetail(e.target); });
    cy.on('tap', function(e) { if (e.target === cy) resetView(); });

    // ── Tooltip ───────────────────────────────────────────────────────────
    var tooltip = document.getElementById('tooltip');
    cy.on('mouseover', 'node', function(e) {
      var n = e.target;
      tooltip.textContent = n.data('label') + (n.data('external') ? ' (npm)' : '');
      tooltip.style.display = 'block';
    });
    cy.on('mousemove', function(e) {
      tooltip.style.left = (e.renderedPosition.x + 15) + 'px';
      tooltip.style.top  = (e.renderedPosition.y + 15) + 'px';
    });
    cy.on('mouseout', 'node', function() { tooltip.style.display = 'none'; });

    // ── Helpers ───────────────────────────────────────────────────────────
    function escHtml(s) {
      if (!s) return '';
      return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
  })();
  </script>
</body>
</html>`;
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Generates the HTML report and writes it to disk.
 */
export async function generateHtmlReport(
  graph: DependencyGraph,
  options: HtmlReportOptions = {},
): Promise<HtmlReportResult> {
  const outDir = resolve(options.outDir ?? 'report')
  const title = options.title ?? 'codeviz — Dependency Graph'

  await mkdir(outDir, { recursive: true })

  const graphJson = JSON.stringify(serializeGraph(graph))
  const html = buildHtml(title, graphJson)

  const htmlFile = join(outDir, 'index.html')
  const jsonFile = join(outDir, 'graph.json')

  await writeFile(htmlFile, html, 'utf8')
  await writeFile(jsonFile, graphJson, 'utf8')

  return { htmlFile, jsonFile }
}
