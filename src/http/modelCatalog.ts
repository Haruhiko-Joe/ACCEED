import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

// Live model catalog for the run dialog: models and effort levels are queried
// from the SDKs at request time (Claude Agent SDK supportedModels(), Codex
// app-server model/list) instead of being hardcoded.

export interface CatalogModel {
  id: string;
  displayName: string;
  description?: string;
  efforts: string[];
  defaultEffort?: string;
  isDefault?: boolean;
}

export interface SdkCatalog {
  sdk: "claude" | "codex";
  models: CatalogModel[];
  error?: string;
}

export interface ModelCatalog {
  fetchedAt: string;
  sdks: SdkCatalog[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;
const require = createRequire(import.meta.url);

let cache: { at: number; catalog: ModelCatalog } | null = null;
let pending: Promise<ModelCatalog> | null = null;

export async function getModelCatalog(refresh = false): Promise<ModelCatalog> {
  if (!refresh && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.catalog;
  pending ??= fetchCatalog().finally(() => { pending = null; });
  const catalog = await pending;
  cache = { at: Date.now(), catalog };
  return catalog;
}

async function fetchCatalog(): Promise<ModelCatalog> {
  const [claude, codex] = await Promise.all([
    fetchClaudeModels().then(
      (models): SdkCatalog => ({ sdk: "claude", models }),
      (error: unknown): SdkCatalog => ({ sdk: "claude", models: [], error: errorMessage(error) }),
    ),
    fetchCodexModels().then(
      (models): SdkCatalog => ({ sdk: "codex", models }),
      (error: unknown): SdkCatalog => ({ sdk: "codex", models: [], error: errorMessage(error) }),
    ),
  ]);
  return { fetchedAt: new Date().toISOString(), sdks: [claude, codex] };
}

// ---------------------------------------------------------------------------
// Claude — supportedModels() control request on an idle session
// ---------------------------------------------------------------------------

// A prompt stream that never yields keeps the session idle while control
// requests (supportedModels) run against it.
async function* idleStream(): AsyncGenerator<SDKUserMessage> {
  await new Promise(() => { /* held open until close() */ });
}

async function fetchClaudeModels(): Promise<CatalogModel[]> {
  const q = query({ prompt: idleStream(), options: { allowedTools: [] } });
  try {
    const models = await withTimeout(q.supportedModels(), "claude supportedModels");
    // Alias rows ("default", "opus[1m]", …) can resolve to the same wire id;
    // keep one entry per canonical model and let the "default" row mark it.
    const defaultId = models.find((m) => m.value === "default")?.resolvedModel;
    const byId = new Map<string, CatalogModel>();
    for (const m of models) {
      if (m.value === "default") continue;
      const id = m.resolvedModel ?? m.value;
      if (byId.has(id)) continue;
      byId.set(id, {
        id,
        displayName: m.displayName,
        description: m.description,
        efforts: m.supportsEffort === false ? [] : (m.supportedEffortLevels ?? []),
        isDefault: id === defaultId,
      });
    }
    return [...byId.values()];
  } finally {
    q.close();
  }
}

// ---------------------------------------------------------------------------
// Codex — `codex app-server` JSON-RPC: initialize → model/list
// ---------------------------------------------------------------------------

async function fetchCodexModels(): Promise<CatalogModel[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [require.resolve("@openai/codex/bin/codex.js"), "app-server"], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    const timer = setTimeout(() => finish(new Error("codex app-server timed out")), FETCH_TIMEOUT_MS);
    let settled = false;
    function finish(error: Error | null, models?: CatalogModel[]): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(models ?? []);
    }
    const send = (msg: Record<string, unknown>) => child.stdin.write(`${JSON.stringify(msg)}\n`);
    child.on("error", (error) => finish(error));
    child.on("exit", () => finish(new Error("codex app-server exited before responding")));

    let buf = "";
    child.stdout.on("data", (chunk: Buffer) => {
      buf += chunk.toString();
      let idx: number;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg: unknown;
        try { msg = JSON.parse(line); } catch { continue; }
        if (!isRecord(msg)) continue;
        if (msg.id === 1) {
          send({ jsonrpc: "2.0", method: "initialized" });
          send({ jsonrpc: "2.0", id: 2, method: "model/list", params: {} });
        } else if (msg.id === 2) {
          if (isRecord(msg.error)) {
            finish(new Error(`model/list failed: ${String(msg.error.message ?? "unknown error")}`));
            return;
          }
          const data = isRecord(msg.result) && Array.isArray(msg.result.data) ? msg.result.data : [];
          finish(null, data.map(toCodexCatalogModel).filter((m): m is CatalogModel => m !== null));
          return;
        }
      }
    });

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "acceed", title: "ACCEED", version: "1.0.0" } },
    });
  });
}

function toCodexCatalogModel(raw: unknown): CatalogModel | null {
  if (!isRecord(raw) || typeof raw.model !== "string") return null;
  const efforts = Array.isArray(raw.supportedReasoningEfforts)
    ? raw.supportedReasoningEfforts
        .map((e) => (isRecord(e) && typeof e.reasoningEffort === "string" ? e.reasoningEffort : null))
        .filter((e): e is string => e !== null)
    : [];
  return {
    id: raw.model,
    displayName: typeof raw.displayName === "string" ? raw.displayName : raw.model,
    description: typeof raw.description === "string" ? raw.description : undefined,
    efforts,
    defaultEffort: typeof raw.defaultReasoningEffort === "string" ? raw.defaultReasoningEffort : undefined,
    isDefault: raw.isDefault === true,
  };
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), FETCH_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
