import type { GraphT, ScaffoldNodeT, TopGraphT } from "../schema.js"
import type { FlowAnalyzerOutput as FlowAnalyzerOutputT } from "../../agents/schemas/schema.js"
import type { DocFileContent, SourceFileContent } from "../docStore.js"

export interface FlatEdge {
  source: string
  target: string
  type: string
  description: string
}

export function flattenEdges(
  nodes: { name: string; edges: { target: string; type: string; description: string }[] }[],
): FlatEdge[] {
  return nodes.flatMap((n) =>
    n.edges.map((e) => ({ source: n.name, target: e.target, type: e.type, description: e.description })),
  )
}

function scope(paths: string[]): string {
  return paths.length ? paths.map((p) => `\`${p}\``).join(", ") : "_(none)_"
}

function edgeHint(call: string, count: number): string {
  return count ? `\n- Edges (${count}): ${call}` : ""
}

export function renderTop(project: string, top: TopGraphT): string {
  const head = [
    `# ${project}`,
    "",
    top.description,
    "",
    `_Edges are listed separately — call \`get_edges("${project}")\` for all top-level edges, or \`get_edges("${project}", "", "<module>")\` for one module._`,
    "",
    `## Modules (${top.nodes.length})`,
  ].join("\n")
  const body = top.nodes
    .map((n: ScaffoldNodeT) =>
      [
        `### ${n.name} _(graph)_`,
        n.description,
        `- Drill in: \`get_graph("${project}", "${n.name}")\``,
        `- Code scope: ${scope(n.codeScope)}${edgeHint(`\`get_edges("${project}", "", "${n.name}")\``, n.edges.length)}`,
      ].join("\n"),
    )
    .join("\n\n")
  return `${head}\n\n${body}`
}

export function renderGraph(project: string, nodeId: string, graph: GraphT): string {
  const head = [
    `# ${nodeId}`,
    graph.description,
    `- Code scope: ${scope(graph.codeScope)}`,
    "",
    `_Edges are listed separately — call \`get_edges("${project}", "${nodeId}")\` for all edges in this subgraph, or \`get_edges("${project}", "${nodeId}", "<child>")\` for one child._`,
    "",
    `## Children (${graph.nodes.length})`,
  ].join("\n")
  const body = graph.nodes
    .map((n) => {
      const childId = `${nodeId}/${n.child.ref}`
      const next =
        n.child.type === "page"
          ? `\`get_page("${project}", "${nodeId}", "${n.child.ref}")\``
          : `\`get_graph("${project}", "${childId}")\``
      return [
        `### ${n.name} _(${n.child.type})_`,
        n.description,
        `- Next: ${next}`,
        `- Code scope: ${scope(n.codeScope)}${edgeHint(`\`get_edges("${project}", "${nodeId}", "${n.name}")\``, n.edges.length)}`,
      ].join("\n")
    })
    .join("\n\n")
  return `${head}\n\n${body}`
}

export function renderGraphEdges(scopeLabel: string, edges: FlatEdge[]): string {
  const head = `# Edges in ${scopeLabel} (${edges.length})`
  if (!edges.length) return `${head}\n\n_No edges._`
  const body = edges
    .map((e) => `- \`${e.source}\` → \`${e.target}\` [${e.type}]: ${e.description}`)
    .join("\n")
  return `${head}\n\n${body}`
}

export function renderNodeEdges(nodeLabel: string, outgoing: FlatEdge[], incoming: FlatEdge[]): string {
  const head = `# Edges for \`${nodeLabel}\` (${outgoing.length + incoming.length})`
  const out = outgoing.length
    ? outgoing.map((e) => `- → \`${e.target}\` [${e.type}]: ${e.description}`).join("\n")
    : "_None._"
  const inc = incoming.length
    ? incoming.map((e) => `- \`${e.source}\` → [${e.type}]: ${e.description}`).join("\n")
    : "_None._"
  return `${head}\n\n## Outgoing (${outgoing.length})\n${out}\n\n## Incoming (${incoming.length})\n${inc}`
}

export function renderFlows(project: string, flows: FlowAnalyzerOutputT): string {
  const head = `# Flows for ${project} (${flows.flows.length})`
  const body = flows.flows
    .map((f) => {
      const participants = f.participants
        .map((p) => `- ${p.name} (\`${p.docPath}\`): ${p.description}`)
        .join("\n")
      const steps = f.steps
        .map(
          (s, i) =>
            `${i + 1}. \`${s.from}\` → \`${s.to}\` [${s.edgeType}] — ${s.action}\n   ${s.detail}\n   code: \`${s.codeRef}\``,
        )
        .join("\n")
      return `## ${f.title}\n${f.description}\n\n**Participants:**\n${participants}\n\n**Steps:**\n${steps}`
    })
    .join("\n\n")
  return `${head}\n\n${body}`
}

export function renderSearch(
  project: string,
  query: string,
  results: { nodeId: string; name: string; description: string; type: "graph" | "page" }[],
): string {
  const head = `# Search "${query}" in ${project} (${results.length})`
  if (!results.length) return `${head}\n\n_No matches._`
  const body = results
    .map((r) => `- \`${r.nodeId}\` _(${r.type})_ — **${r.name}**: ${r.description}`)
    .join("\n")
  return `${head}\n\n${body}`
}

export function renderProjects(projects: { name: string; description: string }[]): string {
  const head = `# Projects (${projects.length})`
  if (!projects.length) return `${head}\n\n_No documented projects._`
  const body = projects.map((p) => `- \`${p.name}\` — ${p.description}`).join("\n")
  return `${head}\n\n${body}`
}

export function renderListing(
  groups: { pattern: string; items: string[] }[],
): string {
  return groups
    .map((g) => {
      const head = `## Pattern \`${g.pattern}\` (${g.items.length})`
      const body = g.items.length ? g.items.map((i) => `- \`${i}\``).join("\n") : "_No matches._"
      return `${head}\n${body}`
    })
    .join("\n\n")
}

export function renderSourceFiles(files: SourceFileContent[]): string {
  if (!files.length) return "_No files read._"
  return files
    .map((f) => `## \`${f.path}\` (lines ${f.start}-${f.end})\n\`\`\`\n${f.content}\n\`\`\``)
    .join("\n\n")
}

export function renderDocs(docs: DocFileContent[]): string {
  if (!docs.length) return "_No docs read._"
  return docs.map((d) => `## \`${d.path}\`\n${d.content}`).join("\n\n")
}
