import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const BEGIN = "<!-- BEGIN:pylo-agent-rules -->";
const END = "<!-- END:pylo-agent-rules -->";

// Only a pointer: rules copied in here would go stale in every app on an older SDK.
export const agentRulesBlock = (typesDir: string): string =>
  [
    BEGIN,
    "",
    "# Building on Pylo",
    "",
    "This app uses Pylo as its backend. A Pylo app is designed differently from an app on a custom backend: access rules, computed values and automation are declared in Pylo, not written in app code.",
    "",
    "Before you design or change a feature, fetch and read https://docs.pyloapp.com/build-an-app/design-guide.md. Do this in particular before you add a role or ownership check, a stored total, a flow, a webhook or an API route that wraps Pylo. The guide changes with Pylo, so read the live page instead of relying on memory.",
    "",
    `Entity, field and relation names are this project's own. Look them up in \`${typesDir}/\` instead of guessing, and rerun \`pylo generate\` after a schema change.`,
    "",
    "`pylo generate` writes this block. Set `agentRules: false` in `pylo.config.ts` to turn it off.",
    "",
    END,
  ].join("\n");

export const upsertBlock = (content: string, block: string): string => {
  const start = content.indexOf(BEGIN);
  const end = content.indexOf(END);
  if (start !== -1 && end > start) {
    return content.slice(0, start) + block + content.slice(end + END.length);
  }

  const body = content.trimEnd();
  return body === "" ? `${block}\n` : `${body}\n\n${block}\n`;
};

const read = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, "utf-8") : null;

export function writeAgentRules(projectRoot: string, outputDir: string): void {
  const block = agentRulesBlock(relative(projectRoot, outputDir) || ".");
  const agents = resolve(projectRoot, "AGENTS.md");
  const claude = resolve(projectRoot, "CLAUDE.md");
  const claudeContent = read(claude);

  // A CLAUDE.md that imports AGENTS.md would otherwise load the block twice.
  const targets: [string, string][] = [[agents, read(agents) ?? ""]];
  if (claudeContent !== null && !claudeContent.includes("AGENTS.md")) {
    targets.push([claude, claudeContent]);
  }

  for (const [path, current] of targets) {
    const next = upsertBlock(current, block);
    if (next !== current) {
      writeFileSync(path, next, "utf-8");
      console.log(`  wrote agent rules to ${path}`);
    }
  }
}
