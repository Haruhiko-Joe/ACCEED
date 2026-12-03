import { spawn } from "node:child_process";

function run(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`git ${args[0]} failed (${code}): ${stderr.trim()}`));
    });
  });
}

function runCmd(cmd: string, args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${cmd} failed (${code}): ${stderr.trim()}`));
    });
  });
}

// ─── Types ───

export interface PrInfo {
  id: string;
  number?: number;
  title: string;
  body?: string;
  sha: string;
  mergedAt: string;
}

export interface CommitInfo {
  id: string;
  sha: string;
  title: string;
  mergedAt: string;
}

// ─── Fetch latest ───

export async function fetchLatest(repoDir: string, sinceSha: string): Promise<void> {
  const isShallow = (await run(["rev-parse", "--is-shallow-repository"], repoDir)).trim() === "true";
  if (!isShallow) {
    await run(["fetch", "origin"], repoDir);
    return;
  }
  // A plain fetch into a shallow clone pulls the full ancestry of any merged branch
  // that forked before the shallow boundary; cut at the cursor's date instead.
  await run(["fetch", `--shallow-since=${await commitDate(repoDir, sinceSha)}`, "origin"], repoDir);
}

export async function checkoutRemoteBranch(repoDir: string, branch: string): Promise<void> {
  await run(["checkout", "-B", branch, `origin/${branch}`], repoDir);
  await run(["reset", "--hard", `origin/${branch}`], repoDir);
}

export async function checkoutCommit(repoDir: string, sha: string): Promise<void> {
  await run(["checkout", "--detach", sha], repoDir);
}

// ─── GitHub PR discovery (gh CLI) ───

export async function isGhAvailable(repoDir: string): Promise<boolean> {
  try {
    await runCmd("gh", ["auth", "status"], repoDir);
    await runCmd("gh", ["repo", "view", "--json", "name"], repoDir);
    return true;
  } catch {
    return false;
  }
}

export async function commitDate(repoDir: string, sha: string): Promise<string> {
  return (await run(["show", "-s", "--format=%cI", sha], repoDir)).trim();
}

const dayUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export async function listMergedPrsSince(repoDir: string, sinceSha: string, baseBranch: string, untilDate?: string): Promise<PrInfo[]> {
  const sinceDate = await commitDate(repoDir, sinceSha);
  // With a bounded window, go through GitHub search: the plain list is capped at the
  // most recent 500 merged PRs, which can silently drop the oldest (in-window) ones.
  // GitHub interprets date-only qualifiers as UTC days, so derive them from epochs
  // (git %cI carries a local offset) and give the upper bound a one-day margin.
  const args = untilDate
    ? [
      "pr", "list",
      "--search", `base:${baseBranch} is:merged merged:${dayUtc(Date.parse(sinceDate))}..${dayUtc(Date.parse(untilDate) + 86_400_000)}`,
      "--json", "number,title,body,mergeCommit,mergedAt",
      "--limit", "500",
    ]
    : [
      "pr", "list",
      "--base", baseBranch,
      "--state", "merged",
      "--json", "number,title,body,mergeCommit,mergedAt",
      "--limit", "500",
    ];
  const raw = await runCmd("gh", args, repoDir);
  const prs = JSON.parse(raw) as {
    number: number;
    title: string;
    body: string;
    mergeCommit: { oid: string };
    mergedAt: string;
  }[];
  // Epoch comparison: %cI dates carry the committer's local offset while gh's mergedAt
  // is UTC — lexicographic comparison across the two formats is wrong.
  const sinceMs = Date.parse(sinceDate);
  // gh's mergedAt can trail the git committer date by a few seconds, so the upper bound
  // gets slack — callers that need an exact cutoff slice by SHA afterwards.
  const untilMs = untilDate ? Date.parse(untilDate) + 60_000 : undefined;
  return prs
    // Exclude the cursor's own PR (same gh-vs-git timestamp skew on the lower bound).
    .filter((pr) => pr.mergeCommit.oid !== sinceSha
      && Date.parse(pr.mergedAt) > sinceMs
      && (untilMs === undefined || Date.parse(pr.mergedAt) <= untilMs))
    .sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt))
    .map((pr) => ({
      id: `pr-${pr.number}`,
      number: pr.number,
      title: pr.title,
      body: pr.body,
      sha: pr.mergeCommit.oid,
      mergedAt: pr.mergedAt,
    }));
}

// ─── Git commit discovery (fallback) ───

export async function listCommitsSince(repoDir: string, sinceSha: string): Promise<CommitInfo[]> {
  const log = await run([
    "log", "--first-parent", "--format=%H|%cI|%s",
    `${sinceSha}..HEAD`,
  ], repoDir);
  return log
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, date, ...rest] = line.split("|");
      return {
        id: `commit-${sha!.slice(0, 7)}`,
        sha: sha!,
        title: rest.join("|"),
        mergedAt: date!,
      };
    })
    .reverse();
}

// ─── Diff helpers ───

export async function diffNameOnly(repoDir: string, sha: string): Promise<string[]> {
  // Include both rename paths so the updater can locate ownership in the old tree.
  const out = await run(["diff", "--name-only", "--no-renames", "-z", `${sha}^`, sha], repoDir).catch(() => "");
  return out.split("\0").filter(Boolean);
}

export async function diffPatch(repoDir: string, sha: string, maxBytes = 200_000): Promise<string> {
  const out = await run(["show", "--first-parent", "-p", "--stat", sha], repoDir).catch(() => "");
  return out.length > maxBytes
    ? out.slice(0, maxBytes) + "\n... (truncated)"
    : out;
}

// Range variants for grouped update tasks (N consecutive PRs as one combined diff).
export async function diffNameOnlyRange(repoDir: string, baseSha: string, sha: string): Promise<string[]> {
  const out = await run(["diff", "--name-only", "--no-renames", "-z", baseSha, sha], repoDir).catch(() => "");
  return out.split("\0").filter(Boolean);
}

export async function diffPatchRange(repoDir: string, baseSha: string, sha: string, maxBytes = 300_000): Promise<string> {
  const out = await run(["diff", "--stat", "-p", baseSha, sha], repoDir).catch(() => "");
  return out.length > maxBytes
    ? out.slice(0, maxBytes) + "\n... (truncated)"
    : out;
}
