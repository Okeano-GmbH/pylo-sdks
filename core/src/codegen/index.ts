import { resolve } from "node:path";
import { loadConfig } from "./config.js";
import { fetchSchema } from "./fetch-schema.js";
import { fetchDocumentTemplates } from "./fetch-templates.js";
import { fetchSocialBindings } from "./fetch-social.js";
import type { SocialBindings } from "./fetch-social.js";
import { analyzeEntities } from "./analyze.js";
import { analyzeDocumentTemplates } from "./analyze-templates.js";
import {
  generateIndexFile,
  generateEntitiesFile,
} from "./generate.js";
import { writeGeneratedFiles } from "./write.js";
import { writeAgentRules } from "./agent-rules.js";

export { defineConfig } from "./config.js";
export type { PyloConfig } from "./config.js";

export interface GenerateOptions {
  cwd?: string;
  importSource?: string;
}

export async function generate(options?: GenerateOptions): Promise<void> {
  const projectRoot = options?.cwd ?? process.cwd();
  const importSource = options?.importSource ?? "@pylo/core";

  console.log("Loading config...");
  const config = await loadConfig(projectRoot);

  const outputDir = resolve(projectRoot, config.output ?? ".pylo");

  console.log("Fetching schema from Pylo...");
  const rawEntities = await fetchSchema(config);
  console.log(`  found ${rawEntities.length} entities`);

  console.log("Fetching document templates...");
  const rawTemplates = await fetchDocumentTemplates(config);
  console.log(`  found ${rawTemplates.length} document templates`);

  let social: SocialBindings | undefined;
  if (config.appId) {
    console.log("Fetching login providers...");
    social = await fetchSocialBindings({ ...config, appId: config.appId });
    console.log(`  found ${social.providers.length} login providers`);
  }

  console.log("Analyzing entities...");
  const entities = analyzeEntities(rawEntities);
  const templates = analyzeDocumentTemplates(rawTemplates);

  console.log("Generating types...");
  const files: Record<string, string> = {
    "index.ts": generateIndexFile(entities, importSource, templates, social),
    "entities.ts": generateEntitiesFile(entities, importSource),
  };

  console.log(`Writing files to ${outputDir}...`);
  writeGeneratedFiles(outputDir, files);

  if (config.agentRules !== false) {
    writeAgentRules(projectRoot, outputDir);
  }

  console.log(
    `\nDone! Generated types for ${entities.length} entities in ${outputDir}`,
  );
  console.log(
    "\nMake sure your tsconfig.json has path aliases set up:",
  );
  console.log('  "@pylo/types": ["./.pylo"]');
  console.log('  "@pylo/types/*": ["./.pylo/*"]');
}
