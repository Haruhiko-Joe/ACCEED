import type { IPrUpdater, Language } from "../schemas/schema.js";
import { prUpdaterInstruction } from "../instructions/prupdater.js";
import { ACCEED_MCP_TOOLS, ACCEED_MCP_URL } from "../../mcp/clientConfig.js";
import { ClaudeTextAgent } from "./claudeBase.js";

export class claudePrUpdater extends ClaudeTextAgent implements IPrUpdater {
  constructor(language: Language = "en") {
    super(language, {
      instruction: prUpdaterInstruction,
      errorPrefix: "claudePrUpdater",
      allowedTools: ["Read", "Glob", "Grep", ...ACCEED_MCP_TOOLS.map((tool) => `mcp__acceed__${tool}`)],
      mcpServers: { acceed: { type: "http", url: ACCEED_MCP_URL } },
    }, "all");
  }
}
