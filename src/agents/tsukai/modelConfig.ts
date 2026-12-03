import type { EffortLevel } from "@anthropic-ai/claude-agent-sdk";

export const DEFAULT_OPENAI_MODEL = "gpt-6.2-astra";
export const DEFAULT_CLAUDE_MODEL = "claude-fable-5-2";

export interface AgentModelConfig {
  model?: string;
  effort?: string;
}

const CLAUDE_EFFORTS: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];

export function claudeEffort(effort: string | undefined): EffortLevel | undefined {
  if (effort === undefined) return undefined;
  const level = CLAUDE_EFFORTS.find((e) => e === effort);
  if (!level) throw new Error(`Unsupported Claude effort: ${effort}`);
  return level;
}
