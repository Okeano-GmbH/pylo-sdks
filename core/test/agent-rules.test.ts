import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  agentRulesBlock,
  upsertBlock,
  writeAgentRules,
} from "../src/codegen/agent-rules.js";

const block = agentRulesBlock(".pylo");

describe("upsertBlock", () => {
  it("appends to a file that has no block and keeps what was there", () => {
    expect(upsertBlock("# My app\n", block)).toBe(`# My app\n\n${block}\n`);
  });

  it("replaces an older block in place", () => {
    const old = block.replace("fetch and read", "see");
    const result = upsertBlock(`# My app\n\n${old}\n\n## After\n`, block);

    expect(result).toBe(`# My app\n\n${block}\n\n## After\n`);
  });

  it("changes nothing when the block is current", () => {
    const current = upsertBlock("# My app\n", block);

    expect(upsertBlock(current, block)).toBe(current);
  });
});

describe("writeAgentRules", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "pylo-agent-rules-"));
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  const file = (name: string) => readFileSync(join(root, name), "utf-8");

  it("creates AGENTS.md and names the types directory", () => {
    writeAgentRules(root, join(root, "src/pylo"));

    expect(file("AGENTS.md")).toContain("build-an-app/design-guide");
    expect(file("AGENTS.md")).toContain("`src/pylo/`");
    expect(existsSync(join(root, "CLAUDE.md"))).toBe(false);
  });

  it("also writes to an existing CLAUDE.md", () => {
    writeFileSync(join(root, "CLAUDE.md"), "# Notes\n");

    writeAgentRules(root, join(root, ".pylo"));

    expect(file("CLAUDE.md")).toBe(`# Notes\n\n${block}\n`);
  });

  it("skips a CLAUDE.md that imports AGENTS.md", () => {
    writeFileSync(join(root, "CLAUDE.md"), "@AGENTS.md\n");

    writeAgentRules(root, join(root, ".pylo"));

    expect(file("CLAUDE.md")).toBe("@AGENTS.md\n");
  });
});
