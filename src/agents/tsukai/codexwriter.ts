import type { IWriter, Language } from "../schemas/schema.js";
import { writerInstruction } from "../instructions/writer.js";
import { CodexTextAgent } from "./codexBase.js";
import type { AgentModelConfig } from "./modelConfig.js";

export class codexWriter extends CodexTextAgent implements IWriter {
  constructor(language: Language = "en", options: AgentModelConfig = {}) {
    super(language, { ...options, profile: "writer", instruction: writerInstruction, errorPrefix: "codexWriter" });
  }
}
