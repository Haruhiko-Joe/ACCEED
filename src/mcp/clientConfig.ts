// What an agent needs to connect to the ACCEED MCP server: endpoint and tool allowlist.

export const ACCEED_MCP_URL = process.env.ACCEED_MCP_URL ?? `http://localhost:${process.env.PORT ?? 3100}/mcp`;

export const ACCEED_MCP_TOOLS = [
  "list_projects",
  "get_top",
  "get_flows",
  "get_graph",
  "get_edges",
  "get_page",
  "search_nodes",
  "list_source_files",
  "read_source_files",
  "list_docs",
  "read_docs",
  "patch_page",
  "update_page",
  "update_node",
  "update_graph_meta",
  "create_node",
  "delete_node",
  "update_top",
];
