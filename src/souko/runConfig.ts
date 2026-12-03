import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ArrangerConfig, ArrangerOptions } from "../workflow/arranger/types.js";
import { assertProjectName, SOUKO_DIR } from "./registry.js";

const roles = ["scaffold", "decomposer", "writer", "checker", "flowAnalyzer"] as const;
const role = z.enum(roles);
const configSchema = z.object({
  maxConcurrency: z.number().int().nonnegative(),
  agentBackends: z.record(role, z.enum(["claude", "codex"])),
  agentModels: z.partialRecord(role, z.string().optional()),
  agentEfforts: z.partialRecord(role, z.string().optional()),
  language: z.enum(["zh", "en"]),
  decompositionReview: z.enum(["off", "all"]),
  checkerEnabled: z.boolean(),
  insightEnabled: z.boolean(),
});
const configDir = path.join(SOUKO_DIR, "run-configs");

function configPath(project?: string): string {
  if (project !== undefined) assertProjectName(project);
  return path.join(configDir, project === undefined ? ".last.json" : `${project}.json`);
}

export async function readRunConfig(project?: string): Promise<ArrangerConfig | undefined> {
  try {
    return configSchema.parse(JSON.parse(await readFile(configPath(project), "utf-8")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

export async function saveRunConfig(project: string, config: ArrangerConfig): Promise<void> {
  const projectPath = configPath(project);
  const content = JSON.stringify(configSchema.parse(config), null, 2);
  await mkdir(configDir, { recursive: true });
  for (const file of [projectPath, configPath()]) {
    await writeFile(`${file}.tmp`, content);
    await rename(`${file}.tmp`, file);
  }
}

export function mergeRunOptions(saved: ArrangerConfig | undefined, options: ArrangerOptions): ArrangerOptions {
  if (!saved) return options;
  const agentBackends = { ...saved.agentBackends };
  const agentModels = { ...(options.agentModels ?? saved.agentModels) };
  const agentEfforts = { ...(options.agentEfforts ?? saved.agentEfforts) };
  for (const key of roles) {
    agentBackends[key] = options.agentBackends?.[key] ?? options.agentBackend ?? saved.agentBackends[key];
    if (agentBackends[key] !== saved.agentBackends[key]) {
      agentModels[key] = options.agentModels?.[key];
      agentEfforts[key] = options.agentEfforts?.[key];
    } else if (agentModels[key] !== saved.agentModels[key]) {
      agentEfforts[key] = options.agentEfforts?.[key];
    }
  }
  return { ...saved, ...options, agentBackends, agentModels, agentEfforts };
}
