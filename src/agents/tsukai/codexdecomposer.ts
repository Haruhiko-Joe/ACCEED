import { RawGraph } from "../schemas/schema.js";
import type { IDecomposer, Language } from "../schemas/schema.js";
import { decomposerInstruction } from "../instructions/decomposer.js";
import { CodexAgent } from "./codexBase.js";
import type { AgentModelConfig } from "./modelConfig.js";

export class codexDecomposer extends CodexAgent<typeof RawGraph> implements IDecomposer {
  constructor(language: Language = "en", options: AgentModelConfig = {}) {
    super(language, {
      ...options,
      profile: "decomposer",
      instruction: decomposerInstruction,
      outputSchema: RawGraph,
      errorPrefix: "codexDecomposer",
    });
  }
}
