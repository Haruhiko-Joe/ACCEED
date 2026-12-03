import type { Thread, ThreadItem, Usage } from "@openai/codex-sdk";
import type { IPrUpdater, Language } from "../schemas/schema.js";
import { prUpdaterInstruction } from "../instructions/prupdater.js";
import { ACCEED_MCP_TOOLS, ACCEED_MCP_URL } from "../../mcp/clientConfig.js";
import { CodexTextAgent } from "./codexBase.js";

export class codexPrUpdater extends CodexTextAgent implements IPrUpdater {
  constructor(language: Language = "en") {
    super(language, {
      profile: "prupdater",
      instruction: prUpdaterInstruction,
      errorPrefix: "codexPrUpdater",
      mcpServers: { acceed: { url: ACCEED_MCP_URL, enabled_tools: ACCEED_MCP_TOOLS } },
    });
  }

  protected override async runTurn(thread: Thread, prompt: string, onDelta?: (text: string) => void) {
    const streamed = await thread.runStreamed(prompt);

    // Track each agent_message item's last-seen text length so we can emit pure deltas
    // (the SDK emits item.updated with the full accumulated text each time).
    const seenLengthById = new Map<string, number>();
    let finalText = "";
    let usage: Usage | null = null;
    const completedItems: ThreadItem[] = [];

    for await (const event of streamed.events) {
      if (event.type === "turn.completed") {
        usage = event.usage;
      }
      if (event.type === "item.completed") {
        completedItems.push(event.item);
      }
      if (event.type === "item.updated" || event.type === "item.completed") {
        const item = event.item;
        if (item.type === "agent_message") {
          const prev = seenLengthById.get(item.id) ?? 0;
          const full = item.text;
          if (full.length > prev) {
            const delta = full.slice(prev);
            seenLengthById.set(item.id, full.length);
            onDelta?.(delta);
            finalText = full; // last completed agent_message is the final response
          }
        }
      } else if (event.type === "turn.failed") {
        throw new Error(`codexPrUpdater failed: ${event.error.message}`);
      } else if (event.type === "error") {
        throw new Error(`codexPrUpdater stream error: ${event.message}`);
      }
    }

    return { finalResponse: finalText, usage, items: completedItems };
  }
}
