# Code Relationship Visualizer

> "Understand your codebase before reading every file."

A developer tool that analyzes source code and generates interactive dependency graphs, helping developers understand large codebases faster.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![npm version](https://img.shields.io/npm/v/codeviz.svg)](https://www.npmjs.com/package/codeviz)
[![CI](https://github.com/Arhitekton/GitCodeVisualizer/actions/workflows/ci.yml/badge.svg)](https://github.com/Arhitekton/GitCodeVisualizer/actions)

---

## Overview

Instead of manually tracing dependencies like this:

```
UserService → AuthService → TokenManager
```

Developers can explore architecture visually through an interactive graph interface.

The tool scans project files, extracts relationships between modules, services, classes, and functions, and renders them in an explorable web-based visualization.

---

## Features

| Feature | Description |
|---|---|
| **Dependency Visualization** | Analyze imports and module references across your project |
| **Call Graph Generation** | Track function-to-function relationships and execution flow |
| **Circular Dependency Detection** | Detect and report dependency loops before they cause issues |
| **Dead Code Detection** | Identify unused files and modules |
| **Impact Analysis** | Select a node and see all affected components |
| **Architecture Validation** | Define and enforce architectural rules across your team |

---

## Quick Start

```bash
# Run against current directory
npx codeviz

# Run against a specific source directory
npx codeviz src

# Generate an interactive HTML report
npx codeviz --html
```

The HTML report outputs to:

```
report/
├── index.html
├── assets/
└── graph.json
```

Open `report/index.html` directly in a browser — no server needed.

---

## Architecture

The tool follows a linear pipeline from source to visualization:

<!-- Architecture diagram is auto-generated via CI — see .github/workflows/diagram.yml -->
![Architecture Diagram](./docs/architecture.svg)

```
Project Source
     ↓
File Scanner
     ↓
AST Parser
     ↓
Dependency Extractor
     ↓
Graph Builder
     ↓
Visualization Engine
```

> The SVG diagram above is automatically regenerated on every push using GitHub Actions + Mermaid CLI.

---

## Supported Languages

| Version | Languages |
|---|---|
| v1 | JavaScript, TypeScript |
| v2 | Python |
| v3 | Java, Go, Rust |

TypeScript is supported first because the TypeScript Compiler API provides reliable AST parsing out of the box.

---

## Tech Stack

- **Language** — TypeScript
- **Parsing** — TypeScript Compiler API
- **CLI** — Commander.js
- **Build** — tsup
- **Testing** — Vitest
- **Linting** — ESLint
- **Visualization** — React Flow

---

## Roadmap

- [x] **Phase 1 — MVP** · File scanning, AST parsing, dependency extraction, terminal output
- [x] **Phase 2 — Interactive Visualization** · Cytoscape.js integration, search, zoom/pan, node inspection, impact analysis
- [ ] **Phase 3 — Advanced Analysis** · Circular dependency detection, dead code detection, architecture validation
- [ ] **Phase 4 — Ecosystem** · VS Code extension, GitHub Action, CI/CD integration

---

## Who Is This For?

- **Individual developers** — understanding unfamiliar projects, learning architecture, refactoring
- **Development teams** — onboarding new members, code reviews, architecture discussions
- **Open source contributors** — navigating large repositories quickly

---

## Development

Requires [Node.js](https://nodejs.org/) 20 or newer (Corepack is bundled with Node).

```bash
git clone https://github.com/Arhitekton/GitCodeVisualizer.git
cd GitCodeVisualizer
npm install   # Corepack pins npm 10.9.2 automatically
npm run build
npm test
```

The `packageManager` field pins the npm version. On `npm install`, a `preinstall` script enables Corepack and, if your global npm differs, re-runs the install with the pinned release automatically — no manual `npx` needed.

---

## Contributing

Contributions are welcome. Please open an issue first to discuss what you'd like to change.

---

## License

[MIT](./LICENSE)
