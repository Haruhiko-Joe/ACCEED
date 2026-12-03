import { z } from "zod"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import type { DocStore } from "../docStore.js"
import {
  flattenEdges,
  renderDocs,
  renderFlows,
  renderGraph,
  renderGraphEdges,
  renderListing,
  renderNodeEdges,
  renderProjects,
  renderSearch,
  renderSourceFiles,
  renderTop,
} from "./render.js"

function md(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  }
}

export function registerQueryTools(mcp: McpServer, store: DocStore): void {
  mcp.registerTool(
    "list_projects",
    {
      description:
        "List all ACCEED projects available on this MCP server. Call this first to discover what's documented.",
      inputSchema: {},
    },
    async () => md(renderProjects(await store.listProjects())),
  )

  mcp.registerTool(
    "list_source_files",
    {
      description:
        "List source files in a project's repo clone by regex patterns. Each pattern in `patterns` is tested (RegExp.test) against every file's POSIX repo-relative path (e.g. 'src/agents/writer.ts'). Returns one result group per input pattern. A file matching multiple patterns appears in multiple groups. `.gitignore` is respected; `.git/` and binary files are skipped. Pass `['.*']` to list everything.",
      inputSchema: {
        project: z.string(),
        patterns: z.array(z.string()),
      },
    },
    async ({ project, patterns }) => {
      const groups = await store.listSourceFiles(project, patterns)
      return md(renderListing(groups.map((g) => ({ pattern: g.pattern, items: g.files }))))
    },
  )

  mcp.registerTool(
    "read_source_files",
    {
      description:
        "Read exact source files from a project's repo clone by repo-relative path, with optional line-range slicing. Each request is `{ path, start, end }` where `start`/`end` are 1-indexed inclusive line numbers. Sentinels: `start=0` means 'from the start of the file' (equivalent to 1); `end=-1` means 'to the end of file'. So `{start:0, end:-1}` returns the whole file. Missing, out-of-repo, binary, and >1MB files are silently skipped.",
      inputSchema: {
        project: z.string(),
        requests: z.array(
          z.object({
            path: z.string(),
            start: z.number().int(),
            end: z.number().int(),
          }),
        ),
      },
    },
    async ({ project, requests }) =>
      md(renderSourceFiles(await store.readSourceFiles(project, requests))),
  )

  mcp.registerTool(
    "list_docs",
    {
      description:
        "List documentation nodeIds in a project by regex patterns. Each pattern in `patterns` is tested against every doc's nodeId — the same slash-separated, extension-less path the frontend uses (e.g. 'FlaskApp/AppFactory'). The project root graph (top.json) has nodeId ''. Returns one group per input pattern. Pass `['.*']` to list everything.",
      inputSchema: {
        project: z.string(),
        patterns: z.array(z.string()),
      },
    },
    async ({ project, patterns }) => {
      const groups = await store.listDocs(project, patterns)
      return md(renderListing(groups.map((g) => ({ pattern: g.pattern, items: g.docs }))))
    },
  )

  mcp.registerTool(
    "read_docs",
    {
      description:
        "Batch-read documentation files by nodeId. Each path is a slash-separated, extension-less id; '' maps to top.json; non-empty ids are resolved to the leaf page `.md` if present, otherwise to the subgraph `.json`. Returns the raw file text (JSON text for graphs, Markdown for pages). Prefer `get_top`/`get_graph`/`get_page` for structured reads. Missing ids are skipped.",
      inputSchema: {
        project: z.string(),
        paths: z.array(z.string()),
      },
    },
    async ({ project, paths }) => md(renderDocs(await store.readDocs(project, paths))),
  )

  // ─── Structured reads ──────────────────────────────────────

  mcp.registerTool(
    "get_top",
    {
      description:
        "Get a project's top-level overview: the project description and its top-level modules with code scope and edges. Always call this first when exploring a project.",
      inputSchema: {
        project: z.string(),
      },
    },
    async ({ project }) => md(renderTop(project, await store.readTop(project))),
  )

  mcp.registerTool(
    "get_flows",
    {
      description:
        "Get the project's typical cross-module interaction flows. Use this for classic end-to-end cases before drilling into graph nodes or pages.",
      inputSchema: {
        project: z.string(),
      },
    },
    async ({ project }) => md(renderFlows(project, await store.readFlows(project))),
  )

  mcp.registerTool(
    "get_graph",
    {
      description:
        "Drill into a module subgraph by nodeId. Returns its description, code scope, and child nodes — each child shows whether it is a deeper subgraph or a leaf page, plus the exact tool call to read it next.",
      inputSchema: {
        project: z.string(),
        nodeId: z.string().describe("Slash-separated path, e.g. 'Core/SessionEngine'"),
      },
    },
    async ({ project, nodeId }) => md(renderGraph(project, nodeId, await store.readGraph(project, nodeId))),
  )

  mcp.registerTool(
    "get_edges",
    {
      description:
        "Get relationship edges on demand, without the node listing. With `nodeId` only (or '' for the top-level graph), returns every edge inside that graph. Add `ref` to get just the edges touching one child node — both outgoing and incoming. Edge types: calls, depends, data-flow, event, extends, composes.",
      inputSchema: {
        project: z.string(),
        nodeId: z.string().default("").describe("Graph nodeId; '' (default) = top-level graph"),
        ref: z.string().optional().describe("A child's ref/name; when set, only edges related to it are returned"),
      },
    },
    async ({ project, nodeId, ref }) => {
      const nodes = nodeId === ""
        ? (await store.readTop(project)).nodes
        : (await store.readGraph(project, nodeId)).nodes
      const flat = flattenEdges(nodes)
      if (ref === undefined) {
        return md(renderGraphEdges(nodeId === "" ? `${project} (top-level)` : nodeId, flat))
      }
      return md(
        renderNodeEdges(
          nodeId === "" ? ref : `${nodeId}/${ref}`,
          flat.filter((e) => e.source === ref),
          flat.filter((e) => e.target === ref),
        ),
      )
    },
  )

  mcp.registerTool(
    "get_page",
    {
      description:
        "Get a leaf markdown page's content. Returns the page Markdown directly.",
      inputSchema: {
        project: z.string(),
        nodeId: z.string().describe("Parent graph's nodeId, e.g. 'Core/SessionEngine'"),
        ref: z.string().describe("The child's ref within the parent graph"),
      },
    },
    async ({ project, nodeId, ref }) => md((await store.readPage(project, nodeId, ref)).content),
  )

  mcp.registerTool(
    "search_nodes",
    {
      description:
        "Search across all nodes (at every nesting level) by keyword. Matches against node names and descriptions (case-insensitive substring). Returns each match's full nodeId path, name, description, and type (graph or page).",
      inputSchema: {
        project: z.string(),
        query: z.string().describe("Search keyword"),
      },
    },
    async ({ project, query }) =>
      md(renderSearch(project, query, await store.searchNodes(project, query))),
  )
}
