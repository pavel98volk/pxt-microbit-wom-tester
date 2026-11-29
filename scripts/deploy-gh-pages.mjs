import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const distDir = path.join(rootDir, "dist");
const shouldPush = process.argv.includes("--push");

function run(cmd, args, cwd = rootDir) {
  execFileSync(cmd, args, { cwd, stdio: "inherit" });
}

function runCapture(cmd, args, cwd = rootDir) {
  return execFileSync(cmd, args, { cwd, encoding: "utf-8" }).trim();
}

// 1. Build fresh dist/
run("npm", ["run", "build"]);

const builtIndex = path.join(distDir, "index.html");
if (!fs.existsSync(builtIndex)) {
  throw new Error(`Expected built file at ${builtIndex}`);
}

// 2. Prepare temporary git worktree for gh-pages
const tmpWorktree = fs.mkdtempSync(path.join(os.tmpdir(), "wom-tester-gh-pages-"));

try {
  const hasGhPages = runCapture("git", ["branch", "--list", "gh-pages"]).length > 0;

  if (hasGhPages) {
    run("git", ["worktree", "add", tmpWorktree, "gh-pages"]);
  } else {
    run("git", ["worktree", "add", "--orphan", "-b", "gh-pages", tmpWorktree]);
  }

  // Clear existing tracked/untracked files in gh-pages worktree (except .git)
  for (const entry of fs.readdirSync(tmpWorktree)) {
    if (entry === ".git") continue;
    fs.rmSync(path.join(tmpWorktree, entry), { recursive: true, force: true });
  }

  // Copy dist/ contents into gh-pages root
  fs.cpSync(distDir, tmpWorktree, { recursive: true });

  run("git", ["add", "-A"], tmpWorktree);
  const status = runCapture("git", ["status", "--porcelain"], tmpWorktree);
  if (!status) {
    console.log("gh-pages branch is already up to date with dist/.");
  } else {
    run("git", ["commit", "-m", "Deploy built dist/ to gh-pages"], tmpWorktree);
    console.log("Updated local gh-pages branch with built dist/ contents.");
  }

  if (shouldPush) {
    run("git", ["push", "origin", "gh-pages"], tmpWorktree);
    console.log("Pushed gh-pages to origin.");
  } else {
    console.log("Dry-run commit complete. Run `git push origin gh-pages` (or pass --push) to publish.");
  }
} finally {
  try {
    run("git", ["worktree", "remove", "--force", tmpWorktree]);
  } catch {
    fs.rmSync(tmpWorktree, { recursive: true, force: true });
  }
}
