import type { Codex, Thread, ThreadItem, Usage } from "@openai/codex-sdk";
import { toOutputSchema, resolveInstruction } from "../schemas/schema.js";
import type { AgentResult, AgentRunMetrics, Language } from "../schemas/schema.js";
import type { z } from "zod";
import { createCodexClient } from "./codexProfile.js";
import type { CodexProfileName } from "./codexProfile.js";
import type { AgentModelConfig } from "./modelConfig.js";

export interface CodexSessionConfig extends AgentModelConfig {
  profile: CodexProfileName;
  instruction: string;
  errorPrefix: string;
  mcpServers?: Record<string, { url: string; enabled_tools: string[] }>;
}

export interface CodexAgentConfig<S extends z.ZodType> extends CodexSessionConfig {
  outputSchema: S;
}

interface CodexTurn {
  finalResponse: string;
  usage: Usage | null;
  items: ThreadItem[];
}

/** Thread state and the turn flow shared by every Codex agent; subclasses decide how a turn runs and what it yields. */
export abstract class CodexSession<T> {
  private codex: Codex | null = null;
  private thread: Thread | null = null;
  private threadId: string | undefined;
  private cwd: string | undefined;

  constructor(
    protected readonly language: Language,
    protected readonly session: CodexSessionConfig,
  ) {}

  getSessionId(): string | undefined { return this.threadId; }

  restore(sessionId: string, workpath: string): void {
    this.threadId = sessionId;
    this.cwd = workpath;
  }

  async run(prompt: string, workpath: string, onDelta?: (text: string) => void): Promise<AgentResult<T>> {
    if (this.threadId) {
      throw new Error("Session already active. Use continue() or create a new instance.");
    }
    this.cwd = workpath;
    this.thread = this.client().startThread({
      workingDirectory: workpath,
      skipGitRepoCheck: true,
    });
    return this.execute(this.thread, prompt, onDelta);
  }

  async continue(prompt: string, onDelta?: (text: string) => void): Promise<AgentResult<T>> {
    if (!this.threadId) {
      throw new Error("No active session. Call run() first.");
    }
    this.thread ??= this.client().resumeThread(this.threadId, {
      workingDirectory: this.cwd,
      skipGitRepoCheck: true,
    });
    return this.execute(this.thread, prompt, onDelta);
  }

  protected getInstruction(): string {
    return resolveInstruction(this.session.instruction, this.language);
  }

  protected abstract runTurn(thread: Thread, prompt: string, onDelta?: (text: string) => void): Promise<CodexTurn>;

  protected abstract parse(finalResponse: string): T;

  private client(): Codex {
    this.codex ??= createCodexClient(this.session.profile, {
      developer_instructions: this.getInstruction(),
      ...(this.session.mcpServers ? { mcp_servers: this.session.mcpServers } : {}),
    }, this.session);
    return this.codex;
  }

  private async execute(thread: Thread, prompt: string, onDelta?: (text: string) => void): Promise<AgentResult<T>> {
    const turn = await this.runTurn(thread, prompt, onDelta);
    const threadId = thread.id;
    if (!threadId) throw new Error("Thread has no ID after execution");
    this.threadId = threadId;
    return { sessionId: threadId, result: this.parse(turn.finalResponse), metrics: collectCodexMetrics(turn.usage, turn.items) };
  }
}

/** Agent whose turn yields JSON validated against `outputSchema`. */
export class CodexAgent<S extends z.ZodType> extends CodexSession<z.infer<S>> {
  constructor(language: Language, private readonly config: CodexAgentConfig<S>) {
    super(language, config);
  }

  protected runTurn(thread: Thread, prompt: string): Promise<CodexTurn> {
    return thread.run(prompt, { outputSchema: toOutputSchema(this.config.outputSchema) });
  }

  protected parse(finalResponse: string): z.infer<S> {
    return this.config.outputSchema.parse(JSON.parse(finalResponse));
  }
}

/** Agent whose turn yields free text. */
export class CodexTextAgent extends CodexSession<string> {
  protected runTurn(thread: Thread, prompt: string): Promise<CodexTurn> {
    return thread.run(prompt);
  }

  protected parse(finalResponse: string): string {
    if (!finalResponse.trim()) throw new Error(`${this.session.errorPrefix} returned no text`);
    return finalResponse;
  }
}

export function collectCodexMetrics(usage: Usage | null, items: ThreadItem[]): AgentRunMetrics {
  const byType: Record<string, number> = {};
  for (const item of items) {
    if (item.type === "command_execution") {
      byType.command_execution = (byType.command_execution ?? 0) + 1;
    } else if (item.type === "mcp_tool_call") {
      const key = `mcp:${item.server}/${item.tool}`;
      byType[key] = (byType[key] ?? 0) + 1;
    } else if (item.type === "web_search") {
      byType.web_search = (byType.web_search ?? 0) + 1;
    }
  }

  const total = Object.values(byType).reduce((sum, count) => sum + count, 0);
  return {
    usage: usage ? {
      inputTokens: usage.input_tokens,
      cachedInputTokens: usage.cached_input_tokens,
      outputTokens: usage.output_tokens,
      reasoningOutputTokens: usage.reasoning_output_tokens,
      totalTokens: usage.input_tokens + usage.output_tokens,
    } : undefined,
    toolUse: { total, byType },
  };
}
