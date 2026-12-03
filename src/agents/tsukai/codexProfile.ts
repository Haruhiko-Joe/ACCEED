import { Codex } from "@openai/codex-sdk";
import type { CodexOptions } from "@openai/codex-sdk";
import { DEFAULT_OPENAI_MODEL, type AgentModelConfig } from "./modelConfig.js";

type CodexConfig = NonNullable<CodexOptions["config"]>;

export type CodexProfileName =
  | "prupdater"
  | "decomposer"
  | "knowledge"
  | "flowanalyzer"
  | "writer"
  | "scaffold"
  | "checker";

const CODEX_PROFILE_CONFIGS: Record<CodexProfileName, CodexConfig> = {
  prupdater: { ...writableConfig("pragmatic"), model_reasoning_effort: "xhigh" },
  decomposer: readOnlyConfig(),
  knowledge: readOnlyConfig(),
  flowanalyzer: { ...readOnlyConfig(), model_reasoning_effort: "ultra" },
  writer: readOnlyConfig(),
  scaffold: writableConfig("none"),
  checker: readOnlyConfig(),
};

export function createCodexClient(profile: CodexProfileName, config: CodexConfig, options: AgentModelConfig = {}): Codex {
  const profileConfig = { ...CODEX_PROFILE_CONFIGS[profile] };
  if (options.model) {
    profileConfig.model = options.model;
    delete profileConfig.model_reasoning_effort;
  }
  if (options.effort) profileConfig.model_reasoning_effort = options.effort;
  return new Codex({
    config: {
      ...profileConfig,
      ...config,
    },
  });
}

function readOnlyConfig(): CodexConfig {
  return baseConfig("read-only", "pragmatic");
}

function writableConfig(personality: "none" | "pragmatic"): CodexConfig {
  return baseConfig("danger-full-access", personality);
}

function baseConfig(
  sandboxMode: "read-only" | "danger-full-access",
  personality: "none" | "pragmatic",
): CodexConfig {
  return {
    model: DEFAULT_OPENAI_MODEL,
    model_reasoning_effort: "high",
    approval_policy: "never",
    sandbox_mode: sandboxMode,
    personality,
    // Docs must describe the checked-out commit only; web results describe other versions.
    web_search: "disabled",
  };
}
