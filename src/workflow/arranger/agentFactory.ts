import {
  claudeScaffold, claudeDecomposer, claudeChecker, claudeWriter, claudeFlowAnalyzer,
  codexScaffold, codexDecomposer, codexChecker, codexWriter, codexFlowAnalyzer,
} from "../../agents/tsukai/index.js";
import type {
  AgentRunMetrics,
  IChecker,
  IDecomposer,
  IFlowAnalyzer,
  IScaffold,
  IWriter,
  Language,
} from "../../agents/schemas/schema.js";
import type { AgentBackend, AgentBackends, AgentModels, AgentEfforts, AgentRole } from "./types.js";
import { DEFAULT_CLAUDE_MODEL, type AgentModelConfig } from "../../agents/tsukai/modelConfig.js";

export type AgentMetricsListener = (role: AgentRole, metrics: AgentRunMetrics) => void;

/** Wrap an agent so every run/continue reports its AgentResult.metrics to the listener. */
function instrument<T extends object>(agent: T, role: AgentRole, onMetrics: AgentMetricsListener | undefined): T {
  if (!onMetrics) return agent;
  return new Proxy(agent, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop !== "run" && prop !== "continue") return value.bind(target);
      return (...args: unknown[]) => {
        const out = (value as (...a: unknown[]) => unknown).apply(target, args);
        if (!(out instanceof Promise)) return out;
        return out.then((res) => {
          const metrics = (res as { metrics?: AgentRunMetrics } | null | undefined)?.metrics;
          if (metrics) onMetrics(role, metrics);
          return res;
        });
      };
    },
  });
}

export const DEFAULT_AGENT_BACKENDS: AgentBackends = {
  scaffold: "codex",
  decomposer: "codex",
  writer: "claude",
  checker: "claude",
  flowAnalyzer: "codex",
};

// Codex roles take their defaults from the Codex profiles, other Claude roles from claudeBase.
const CLAUDE_WRITER_DEFAULTS: AgentModelConfig = { model: DEFAULT_CLAUDE_MODEL, effort: "high" };

export function resolveAgentBackends(options?: {
  agentBackend?: AgentBackend
  agentBackends?: Partial<AgentBackends>
}): AgentBackends {
  const fallback = options?.agentBackend;
  return {
    scaffold: options?.agentBackends?.scaffold ?? fallback ?? DEFAULT_AGENT_BACKENDS.scaffold,
    decomposer: options?.agentBackends?.decomposer ?? fallback ?? DEFAULT_AGENT_BACKENDS.decomposer,
    writer: options?.agentBackends?.writer ?? fallback ?? DEFAULT_AGENT_BACKENDS.writer,
    checker: options?.agentBackends?.checker ?? fallback ?? DEFAULT_AGENT_BACKENDS.checker,
    flowAnalyzer: options?.agentBackends?.flowAnalyzer ?? fallback ?? DEFAULT_AGENT_BACKENDS.flowAnalyzer,
  };
}

export class AgentFactory {
  constructor(
    private readonly agentBackends: AgentBackends,
    private readonly language: Language,
    private readonly agentModels: AgentModels = {},
    private readonly agentEfforts: AgentEfforts = {},
    private readonly onMetrics?: AgentMetricsListener,
  ) {}

  getBackend(role: AgentRole): AgentBackend {
    return this.agentBackends[role];
  }

  modelConfig(role: AgentRole): AgentModelConfig {
    const defaults = role === "writer" && this.getBackend(role) === "claude" ? CLAUDE_WRITER_DEFAULTS : {};
    return { model: this.agentModels[role] ?? defaults.model, effort: this.agentEfforts[role] ?? defaults.effort };
  }

  makeChecker(): IChecker {
    const config = this.modelConfig("checker");
    const agent = this.getBackend("checker") === "claude" ? new claudeChecker(this.language, config) : new codexChecker(this.language, config);
    return instrument(agent, "checker", this.onMetrics);
  }

  makeScaffold(): IScaffold {
    const config = this.modelConfig("scaffold");
    const agent = this.getBackend("scaffold") === "claude" ? new claudeScaffold(this.language, config) : new codexScaffold(this.language, config);
    return instrument(agent, "scaffold", this.onMetrics);
  }

  makeDecomposer(): IDecomposer {
    const config = this.modelConfig("decomposer");
    const agent = this.getBackend("decomposer") === "claude" ? new claudeDecomposer(this.language, config) : new codexDecomposer(this.language, config);
    return instrument(agent, "decomposer", this.onMetrics);
  }

  makeWriter(): IWriter {
    const config = this.modelConfig("writer");
    const agent = this.getBackend("writer") === "claude" ? new claudeWriter(this.language, config) : new codexWriter(this.language, config);
    return instrument(agent, "writer", this.onMetrics);
  }

  makeFlowAnalyzer(docDir: string, projectName: string): IFlowAnalyzer {
    const config = this.modelConfig("flowAnalyzer");
    const agent = this.getBackend("flowAnalyzer") === "claude"
      ? new claudeFlowAnalyzer(docDir, projectName, this.language, config)
      : new codexFlowAnalyzer(docDir, projectName, this.language, config);
    return instrument(agent, "flowAnalyzer", this.onMetrics);
  }
}
