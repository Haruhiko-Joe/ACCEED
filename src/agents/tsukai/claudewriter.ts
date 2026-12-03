import type { IWriter, Language } from "../schemas/schema.js";
import { writerInstruction } from "../instructions/writer.js";
import { ClaudeTextAgent } from "./claudeBase.js";
import type { AgentModelConfig } from "./modelConfig.js";

export class claudeWriter extends ClaudeTextAgent implements IWriter {
  constructor(language: Language = "en", options: AgentModelConfig = {}) {
    super(language, { ...options, instruction: writerInstruction, errorPrefix: "claudeWriter" }, "last");
  }
}
