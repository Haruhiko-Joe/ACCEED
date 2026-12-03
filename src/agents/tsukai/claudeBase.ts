import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import { toOutputSchema, resolveInstruction } from "../schemas/schema.js";
import type { AgentResult, AgentRunMetrics, Language } from "../schemas/schema.js";
import type { z } from "zod";
import { claudeEffort, DEFAULT_CLAUDE_MODEL, type AgentModelConfig } from "./modelConfig.js";

export interface ClaudeSessionConfig extends AgentModelConfig {
  instruction: string;
  errorPrefix: string;
  allowedTools?: string[];
  mcpServers?: Options["mcpServers"];
}

export interface ClaudeAgentConfig<S extends z.ZodType> extends ClaudeSessionConfig {
  outputSchema: S;
}

interface ClaudeTurn {
  structuredOutput: unknown;
  resultText: string;
  /** Concatenated text of each assistant message, in order. */
  texts: string[];
}

/** Session state and the query loop shared by every Claude agent; subclasses decide what a turn yields. */
export abstract class ClaudeSession<T> {
  private sessionId: string | undefined;
  private cwd: string | undefined;

  constructor(
    protected readonly language: Language,
    protected readonly session: ClaudeSessionConfig,
  ) {}

  getSessionId(): string | undefined { return this.sessionId; }

  restore(sessionId: string, workpath: string): void {
    this.sessionId = sessionId;
    this.cwd = workpath;
  }

  async run(prompt: string, workpath: string, onDelta?: (text: string) => void): Promise<AgentResult<T>> {
    if (this.sessionId) {
      throw new Error("Session already active. Use continue() or create a new instance.");
    }
    this.cwd = workpath;
    return this.execute(prompt, undefined, onDelta);
  }

  async continue(prompt: string, onDelta?: (text: string) => void): Promise<AgentResult<T>> {
    if (!this.sessionId) {
      throw new Error("No active session. Call run() first.");
    }
    return this.execute(prompt, this.sessionId, onDelta);
  }

  protected getInstruction(): string {
    return resolveInstruction(this.session.instruction, this.language);
  }

  protected outputFormat(): Options["outputFormat"] {
    return undefined;
  }

  protected abstract parse(turn: ClaudeTurn): T;

  private async execute(
    prompt: string,
    resumeSessionId: string | undefined,
    onDelta: ((text: string) => void) | undefined,
  ): Promise<AgentResult<T>> {
    let sessionId = "";
    let metrics: AgentRunMetrics | undefined;
    const turn: ClaudeTurn = { structuredOutput: undefined, resultText: "", texts: [] };
    const toolUse: Record<string, number> = {};

    for await (const message of query({
      prompt,
      options: {
        model: this.session.model ?? DEFAULT_CLAUDE_MODEL,
        effort: claudeEffort(this.session.effort),
        permissionMode: "bypassPermissions",
        settingSources: [], // isolate from ~/.claude settings (language, effort) and target-repo .claude
        allowDangerouslySkipPermissions: true,
        tools: { type: "preset", preset: "claude_code" },
        allowedTools: this.session.allowedTools ?? ["Read", "Glob", "Grep"],
        mcpServers: this.session.mcpServers,
        cwd: this.cwd,
        outputFormat: this.outputFormat(),
        systemPrompt: {
          type: "preset",
          preset: "claude_code",
          append: this.getInstruction(),
        },
        ...(resumeSessionId ? { resume: resumeSessionId } : {}),
      },
    })) {
      if (message.type === "system" && message.subtype === "init") {
        this.sessionId = message.session_id;
        sessionId = message.session_id;
      } else if (message.type === "assistant") {
        let text = "";
        for (const block of message.message.content) {
          if (block.type === "tool_use") {
            toolUse[block.name] = (toolUse[block.name] ?? 0) + 1;
          } else if (block.type === "text" && block.text.length > 0) {
            text += block.text;
            onDelta?.(block.text);
          }
        }
        if (text) turn.texts.push(text);
      } else if (message.type === "result") {
        this.sessionId = message.session_id;
        sessionId = message.session_id;
        if (message.subtype !== "success") {
          throw new Error(`${this.session.errorPrefix} failed: ${message.subtype}: ${message.errors.join("; ").slice(0, 500)}`);
        }
        turn.structuredOutput = message.structured_output;
        turn.resultText = message.result;
        metrics = {
          usage: {
            inputTokens: message.usage.input_tokens,
            cachedInputTokens: message.usage.cache_read_input_tokens,
            cacheCreationInputTokens: message.usage.cache_creation_input_tokens,
            outputTokens: message.usage.output_tokens,
            reasoningOutputTokens: message.usage.output_tokens_details?.thinking_tokens ?? 0,
            totalTokens: message.usage.input_tokens + message.usage.output_tokens,
            totalCostUsd: message.total_cost_usd,
            durationMs: message.duration_ms,
            turns: message.num_turns,
          },
          toolUse: {
            total: Object.values(toolUse).reduce((sum, count) => sum + count, 0),
            byType: toolUse,
          },
        };
      }
    }

    return { sessionId, result: this.parse(turn), metrics };
  }
}

/** Agent whose turn yields JSON validated against `outputSchema`. */
export class ClaudeAgent<S extends z.ZodType> extends ClaudeSession<z.infer<S>> {
  constructor(language: Language, private readonly config: ClaudeAgentConfig<S>) {
    super(language, config);
  }

  protected override outputFormat(): Options["outputFormat"] {
    return { type: "json_schema", schema: toOutputSchema(this.config.outputSchema) };
  }

  protected parse(turn: ClaudeTurn): z.infer<S> {
    if (!turn.structuredOutput) {
      throw new Error(`${this.config.errorPrefix} returned no result: ${turn.resultText.slice(0, 500)}`);
    }
    return this.config.outputSchema.parse(turn.structuredOutput);
  }
}

/** Agent whose turn yields free text. */
export class ClaudeTextAgent extends ClaudeSession<string> {
  /** "last": only the final assistant message (earlier ones are progress notes between tool calls); "all": every message. */
  constructor(language: Language, config: ClaudeSessionConfig, private readonly keep: "last" | "all") {
    super(language, config);
  }

  protected parse(turn: ClaudeTurn): string {
    const text = this.keep === "all" ? turn.texts.join("") : turn.texts.filter((t) => t.trim()).at(-1) ?? "";
    if (!text.trim()) throw new Error(`${this.session.errorPrefix} returned no text`);
    return text;
  }
}
