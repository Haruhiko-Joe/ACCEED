import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { DOC_ROOT } from "./registry.js";
import type { AgentRunMetrics } from "../agents/schemas/schema.js";

export interface UpdateLogEntry {
  ts: string;
  taskId: string;
  sha: string;
  title: string;
  markdown: string;
  impact?: "none" | "minor" | "structural";
  durationMs?: number;
  metrics?: AgentRunMetrics;
}

function logPath(project: string): string {
  return path.join(DOC_ROOT, project, "update-log.jsonl");
}

export async function appendUpdateLog(project: string, entry: UpdateLogEntry): Promise<void> {
  const p = logPath(project);
  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, JSON.stringify(entry) + "\n", { flag: "a" });
}
