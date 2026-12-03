# ACCEED: Persistent Structured Context for Code Agents

ACCEED builds and maintains structured knowledge of code repositories so that coding agents can find the modules, relationships, and source files they need. This repository contains the application: the backend, MCP service, and web interface.

## Overview

Code agents must identify the relevant modules of a repository and how they interact before they can modify it. In large repositories this takes extensive exploration, which is repeated across tasks unless the resulting knowledge is preserved. ACCEED preserves it as a documentation artifact organized as a tree over the code, and uses that hierarchy for three operations: construction, access, and maintenance.

The artifact is stored in the **A**gent-oriented **D**ocumentation **I**ntermediate **R**epresentation (**AD-IR**). Every node owns a *source scope*, the set of files it is responsible for; sibling nodes are linked by typed relations; leaves are Markdown pages anchored in the source. The repository provides:

| Component | Code |
|---|---|
| AD-IR schema and storage | [`src/agents/schemas/schema.ts`](src/agents/schemas/schema.ts), [`src/mcp/docStore.ts`](src/mcp/docStore.ts) |
| Recursive construction | [`src/workflow/arranger.ts`](src/workflow/arranger.ts), [`src/workflow/arranger/`](src/workflow/arranger/) |
| Query and mutation tools, doc-drill protocol | [`src/mcp/tools/`](src/mcp/tools/), [`src/skill-template/SKILL.md`](src/skill-template/SKILL.md) |
| Localized maintenance | [`src/workflow/updateOrchestrator.ts`](src/workflow/updateOrchestrator.ts), [`src/git/prDiscovery.ts`](src/git/prDiscovery.ts) |
| Insight (reuse of construction sessions) | [`src/workflow/arranger/insightCollector.ts`](src/workflow/arranger/insightCollector.ts) |
| Agent prompts | [`src/agents/instructions/`](src/agents/instructions/) |

## AD-IR

Each project's AD-IR stores three kinds of information under `src/souko/doc/{project}/`:

| Information | Storage |
|---|---|
| Module hierarchy, descriptions, and relations between sibling modules | `top.json`, `{Module}/{Module}.json`, and Markdown leaf pages |
| The source files that each node owns | The `codeScope` field of each node |
| Interaction flows between modules | `flows.json` |

A child's source scope is contained within its parent's scope. Sibling scopes do not overlap, so a source file has at most one owner at each level. When a file changes, maintenance starts at its deepest owning node and checks the ancestors as needed.

Relations inside a subgraph carry one of six types: `calls`, `depends`, `data-flow`, `event`, `extends`, `composes`. They connect siblings only. Interactions that cross subgraph boundaries are recorded in flows, whose participants are addressed by documentation path at whatever level of detail the scenario needs.

## System

**Construction.** A *Scaffold* agent partitions the repository into top-level modules. Each node then becomes a bounded task for a fresh *Decomposer* session, whose input is the node's description, its source scope, the summaries and relations of the levels above it, and optional human-supplied notes (`knowledge.md`, elicited in a dialogue before the first run). The Decomposer either splits the scope into children with their own scopes and relations, or marks it as a leaf; a separate *Writer* session produces each leaf page. With the *Checker* enabled, every candidate subgraph is parsed against the schema and reviewed for relation targets, source paths, sibling-scope overlap, and description completeness; rejected candidates are repaired in the generating session (at most five retries). A *Flow Analyzer* extracts interaction flows once the tree is complete. Accepted subgraphs and pages are persisted per node, so independent tasks run concurrently (default 8) and interrupted runs resume.

**Access.** The backend serves AD-IR through a Model Context Protocol (MCP) endpoint. The *doc-drill* protocol ([`SKILL.md`](src/skill-template/SKILL.md)) orders the available actions from coarse to fine: read the top-level graph, expand a module, follow a relation or a flow, read a leaf page, return to source. The agent decides at each step whether the evidence gathered so far suffices. Construction ends by installing the skill and the MCP configuration into the target repository (`.claude/skills/doc-drill/`, `.codex/skills/doc-drill/`, `.mcp.json`, `.codex/config.toml`).

**Maintenance.** ACCEED follows the branch's first-parent history from the last processed commit and adds pull request details when available through `gh`. It processes commits oldest first, in groups of up to five by default. One *PrUpdater* session handles the entire run. For each group, it uses the combined diff and the source files that each node owns to find pages, scopes, and relations that need revision. It checks parent nodes until it reaches one that needs no changes. In manual mode you review each group before the next one starts. The edits remain in the documentation working tree for you to commit.

**Insight.** A finished worker session holds what was never written down: the files it read and the suspicions it formed. Insight resumes that session, replaces the writing objective with a validation one, and reports only the issues that survive, each with location, impact, suggested fix, and severity. It is disabled by default.

Each role runs on either the Claude Agent SDK or the Codex SDK:

| Role | Default backend | Default model |
|---|---|---|
| Scaffold, Decomposer | Codex | `gpt-6.2-astra` (`high`) |
| Flow Analyzer | Codex | `gpt-6.2-astra` (`ultra`) |
| Writer | Claude | `claude-fable-5-2` (`high`) |
| Checker | Claude | `claude-fable-5-2` |
| PrUpdater | Codex | `gpt-6.2-astra` (`xhigh`) by default, `claude-fable-5-2` on the Claude backend |

Backend, model, and reasoning effort can be set per role in the run dialog, which lists the models each SDK reports at request time. Codex sandbox and approval settings per role are defined in [`src/agents/tsukai/codexProfile.ts`](src/agents/tsukai/codexProfile.ts); no profiles in `~/.codex/config.toml` are needed. Claude sessions load no user or project settings (`settingSources: []`).

## Installation

The application has been checked with Node.js 24 and pnpm 12.5.1. You also need Git and credentials for the agent backends you select. The default configuration uses both Claude and Codex. To include GitHub pull request details in incremental updates, install the GitHub CLI (`gh`) and sign in.

```bash
git clone https://github.com/Haruhiko-Joe/ACCEED.git
cd ACCEED
pnpm install
pnpm start
```

Open the [web interface](http://localhost:8008). The backend listens on port 3100 by default. Use `pnpm dev` to run the backend alone, or `pnpm typecheck` to check both the backend and the web interface.

To customize the environment, copy [`.env.example`](.env.example) to `.env`. Set `PORT` for the backend, `ACCEED_MCP_URL` for internal agents, and `ACCEED_PUBLIC_MCP_URL` for the MCP endpoint written into target repositories. The optional web chat panel uses `OPENAI_API_KEY`, `OPENAI_BASE_URL`, and `OPENAI_MODEL`.

## Usage

### Building an AD-IR

Submit a Git URL in the web interface, or post the run configuration to the backend:

```bash
curl -X POST http://localhost:3100/api/run -H 'Content-Type: application/json' \
  -d '{"gitUrl": "https://github.com/pallets/flask.git", "language": "en"}'
```

The repository is cloned to `src/souko/repo/{project}`. The run then waits for the knowledge dialogue unless the project was started before; `POST /api/run/continue` proceeds without notes. Output is written to `src/souko/doc/{project}/`, together with `generation-metrics.jsonl` (token usage, cost, and tool calls per agent run). Run options are `maxConcurrency`, `language` (`en` by default, or `zh`), `agentBackends`, `agentModels`, `agentEfforts`, `checkerEnabled`, `decompositionReview` (pause after each decomposition for human editing), and `insightEnabled`.

Run settings are saved in `src/souko/run-configs/` before generation starts. After a restart, the UI restores the selected project's language, agent backends, models, reasoning efforts, concurrency, and review settings. New projects inherit the most recent run's settings. Omitted API options also inherit saved values; explicit options override them.

### Agent access

Any MCP client can connect to the endpoint:

```json
{ "mcpServers": { "acceed": { "type": "http", "url": "http://localhost:3100/mcp" } } }
```

| Query tool | Returns |
|---|---|
| `list_projects` | Available AD-IR instances |
| `get_top`, `get_graph` | The top-level graph or one subgraph: descriptions, source scopes, children |
| `get_edges` | Typed relations of a graph; with `ref`, only those touching one child, incoming and outgoing |
| `get_flows` | Interaction flows |
| `get_page` | One leaf page |
| `search_nodes` | Nodes matching a keyword at any level |
| `list_source_files`, `read_source_files` | Source files of the documented repository |
| `list_docs`, `read_docs` | Raw AD-IR files by node path |

| Mutation tool | Effect |
|---|---|
| `create_node`, `update_node`, `delete_node` | Edit the node list of a parent graph; `parentNodeId: ""` addresses the top level |
| `update_graph_meta`, `update_top` | Edit a graph's own description and scope, or the root description |
| `patch_page`, `update_page` | Replace matched text in a leaf page, or overwrite it |

Mutations are serialized by a per-project lock. The endpoint is unauthenticated; bind it to loopback or place it behind access control before exposing it.

### Incremental update

`POST /api/update/start` with `{"project": "...", "mode": "auto" | "manual"}`, or the *Update* action in the web interface. Per-task reports are appended to `src/souko/doc/{project}/update-log.jsonl`.

## Repository structure

```
src/
├── server.ts                 HTTP API and /mcp on one port
├── http/                     REST routes (run, status, documents, updates, knowledge)
├── agents/
│   ├── tsukai/               agent sessions for both backends (claudeBase.ts, codexBase.ts, one class per role)
│   ├── instructions/         system prompts, one file per role
│   └── schemas/schema.ts     AD-IR and agent output schemas
├── workflow/
│   ├── arranger.ts           construction state machine
│   ├── arranger/             task pipeline, graph store, prompt builder, agent factory, Insight collector
│   └── updateOrchestrator.ts pull-request-driven maintenance
├── mcp/                      MCP server, document store with per-project lock, query / mutation / rendering tools
├── git/                      clone and fetch, pull-request discovery
├── souko/                    project registry; repo/ (clones) and doc/ (AD-IR instances) are excluded from Git
└── skill-template/           doc-drill skill installed into target repositories
web/                          web interface (Vue 3)
plugin/                       memory plugin for coding agents
```

## Web interface

The interface renders an AD-IR instance for inspection and editing: a module's local subgraph with its typed relations, a leaf page, and an interaction flow.
