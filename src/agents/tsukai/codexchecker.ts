import { CheckerOutput } from "../schemas/schema.js";
import type { IChecker, Language } from "../schemas/schema.js";
import { checkerInstruction } from "../instructions/checker.js";
import { CodexAgent } from "./codexBase.js";
import type { AgentModelConfig } from "./modelConfig.js";

export class codexChecker extends CodexAgent<typeof CheckerOutput> implements IChecker {
  constructor(language: Language = "en", options: AgentModelConfig = {}) {
    super(language, {
      ...options,
      profile: "checker",
      instruction: checkerInstruction,
      outputSchema: CheckerOutput,
      errorPrefix: "codexChecker",
    });
  }
}
