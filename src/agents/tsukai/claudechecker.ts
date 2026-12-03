import { CheckerOutput } from "../schemas/schema.js";
import type { IChecker, Language } from "../schemas/schema.js";
import { checkerInstruction } from "../instructions/checker.js";
import { ClaudeAgent } from "./claudeBase.js";
import type { AgentModelConfig } from "./modelConfig.js";

export class claudeChecker extends ClaudeAgent<typeof CheckerOutput> implements IChecker {
  constructor(language: Language = "en", options: AgentModelConfig = {}) {
    super(language, {
      ...options,
      instruction: checkerInstruction,
      outputSchema: CheckerOutput,
      errorPrefix: "claudeChecker",
    });
  }
}
