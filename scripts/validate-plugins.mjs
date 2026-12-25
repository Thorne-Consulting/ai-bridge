#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const STRICT_SEMVER = /^\d+\.\d+\.\d+$/;
const SECRET_PATTERNS = [
  /GOCSPX-[A-Za-z0-9_-]{10,}/,
  /AIza[0-9A-Za-z_-]{20,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /gho_[A-Za-z0-9]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exitCode = 1;
}

function readJson(filePath) {
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  console.log(`VALID JSON: ${filePath}`);
  return parsed;
}

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

const marketplacePath = ".claude-plugin/marketplace.json";
const marketplace = readJson(marketplacePath);
const marketplaceMap = new Map(
  (marketplace.plugins ?? []).map((p) => [p.source.replace(/^\.\//, ""), p])
);

for (const entry of fs.readdirSync("connectors", { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;

  const connectorDir = path.join("connectors", entry.name);
  const pluginDir = path.join(connectorDir, "plugin");
  const manifestPath = path.join(pluginDir, ".claude-plugin/plugin.json");
  const mcpPath = path.join(pluginDir, ".mcp.json");

  if (!fs.existsSync(manifestPath)) continue;

  const manifest = readJson(manifestPath);
  if (!STRICT_SEMVER.test(manifest.version ?? "")) {
    fail(`${manifestPath} has invalid semver version "${manifest.version}"`);
  }

  if (fs.existsSync(mcpPath)) {
    const mcp = readJson(mcpPath);
    for (const [serverName, cfg] of Object.entries(mcp.mcpServers ?? {})) {
      if (cfg.type === "http" && !String(cfg.url ?? "").startsWith("https://")) {
        fail(`${mcpPath} server "${serverName}" must use https:// URL`);
      }
    }
  }

  // Verify marketplace.json stays in sync with plugin.json
  const mpEntry = marketplaceMap.get(pluginDir);
  if (!mpEntry) {
    fail(`${marketplacePath} is missing entry for "${pluginDir}"`);
  } else {
    if (mpEntry.name !== manifest.name) {
      fail(`Name mismatch for ${pluginDir}: marketplace="${mpEntry.name}" vs plugin.json="${manifest.name}"`);
    }
    if (mpEntry.version !== manifest.version) {
      fail(`Version mismatch for ${pluginDir}: marketplace="${mpEntry.version}" vs plugin.json="${manifest.version}"`);
    }
  }

  // Verify SKILL.md embedded version stays in sync when declared
  const skillsDir = path.join(pluginDir, "skills");
  if (fs.existsSync(skillsDir)) {
    for (const file of walkFiles(skillsDir)) {
      if (!file.endsWith("SKILL.md")) continue;
      const content = fs.readFileSync(file, "utf8");
      const versionMatch = content.match(/\*\*Loaded plugin version:\*\*\s*`([^`]+)`/);
      if (versionMatch && versionMatch[1] !== manifest.version) {
        fail(`Version mismatch in ${file}: SKILL.md="${versionMatch[1]}" vs plugin.json="${manifest.version}"`);
      }
    }
  }

  // Verify CHANGELOG.md includes the current plugin version when present
  const changelogPath = path.join(connectorDir, "CHANGELOG.md");
  if (fs.existsSync(changelogPath)) {
    const changelog = fs.readFileSync(changelogPath, "utf8");
    const hasHeading = changelog.split(/\r?\n/).some((line) => {
      if (!line.startsWith("## ")) return false;
      const rest = line.slice(3).trim();
      return (
        rest.startsWith(`[${manifest.version}]`) ||
        rest.startsWith(`${manifest.version} `) ||
        rest === manifest.version ||
        rest.startsWith(`v${manifest.version} `) ||
        rest === `v${manifest.version}`
      );
    });
    if (!hasHeading) {
      fail(`${changelogPath} is missing a "## [${manifest.version}]" section matching plugin.json`);
    }
  }

  // Secret scan inside shareable plugin directory
  for (const file of walkFiles(pluginDir)) {
    const content = fs.readFileSync(file, "utf8");
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(content)) {
        fail(`Potential secret matched ${pattern} in ${file}`);
      }
    }
  }
}

if (!process.exitCode) {
  console.log("ALL PLUGIN INTEGRITY CHECKS PASSED");
}
