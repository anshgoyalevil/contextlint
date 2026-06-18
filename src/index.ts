#!/usr/bin/env node

import { Command } from "commander";
import pc from "picocolors";
import fs from "fs";
import path from "path";
import { scanRepository } from "./scanner.js";
import { scanContentForSecrets } from "./secrets.js";
import { budgetFiles } from "./budget.js";
import { generatePromptPack } from "./packer.js";

function parseTokenBudget(budgetStr: string): number {
  const clean = budgetStr.toLowerCase().trim();
  if (clean.endsWith("k")) {
    return parseFloat(clean.slice(0, -1)) * 1000;
  }
  if (clean.endsWith("m")) {
    return parseFloat(clean.slice(0, -1)) * 1000000;
  }
  const parsed = parseInt(clean, 10);
  return isNaN(parsed) ? 100000 : parsed;
}

function parseFileSize(sizeStr: string): number {
  const clean = sizeStr.toLowerCase().trim();
  if (clean.endsWith("kb")) {
    return parseFloat(clean.slice(0, -2)) * 1024;
  }
  if (clean.endsWith("mb")) {
    return parseFloat(clean.slice(0, -2)) * 1024 * 1024;
  }
  if (clean.endsWith("b")) {
    return parseFloat(clean.slice(0, -1));
  }
  const parsed = parseInt(clean, 10);
  return isNaN(parsed) ? 1024 * 1024 : parsed;
}

function getProgressBar(percent: number): string {
  const width = 20;
  const progress = Math.min(Math.max(Math.round(percent * width), 0), width);
  const filled = "█".repeat(progress);
  const empty = "░".repeat(width - progress);
  return `[${filled}${empty}]`;
}

async function main() {
  const program = new Command();

  program
    .name("contextshield")
    .description("Before you paste code into an LLM, contextshield finds secrets, huge noise, broken context order, and outputs the optimal prompt pack.")
    .version("1.0.0")
    .argument("[dir]", "directory to scan", ".")
    .option("-b, --budget <tokens>", "token budget (e.g. 8k, 32k, 100k)", "100k")
    .option("-o, --output <file>", "output file name", "contextshield-prompt.md")
    .option("--max-size <size>", "max individual file size limit (e.g. 500kb, 1mb)", "1mb")
    .option("--no-secrets", "skip checking for secrets")
    .option("--secrets-only", "only scan for secrets and print warnings, do not generate prompt pack")
    .parse(process.argv);

  const options = program.opts();
  const targetDir = path.resolve(program.args[0] || ".");
  
  const tokenBudget = parseTokenBudget(options.budget);
  const maxFileSize = parseFileSize(options.maxSize);
  const outputFileName = options.output;

  console.log(pc.cyan(`\n  🛡️  contextshield v1.0.0`));
  console.log(pc.dim(`  ----------------------------------------`));
  console.log(`  Scanning directory: ${pc.bold(targetDir)}`);
  console.log(`  Token budget: ${pc.yellow(tokenBudget.toLocaleString())} tokens`);
  console.log(`  Max file size limit: ${pc.yellow((maxFileSize / 1024 / 1024).toFixed(1) + "MB")}\n`);

  try {
    // 1. Scan Repository
    const scanResults = await scanRepository({
      rootDir: targetDir,
      maxFileSize,
      customIgnores: [outputFileName],
    });

    const activeFiles = scanResults.filter(f => !f.isIgnored);
    const ignoredFiles = scanResults.filter(f => f.isIgnored);

    if (activeFiles.length === 0) {
      console.log(pc.yellow("  ⚠️  No readable code files found. Please check your path or exclusions."));
      return;
    }

    // 2. Secret Scan
    let secretsFound = 0;
    const allFindings = [];
    
    if (!options.noSecrets) {
      for (const file of activeFiles) {
        if (file.content) {
          const findings = scanContentForSecrets(file.filePath, file.content);
          if (findings.length > 0) {
            allFindings.push(...findings);
            secretsFound += findings.length;
          }
        }
      }
    }

    // Print secrets warning if found
    if (secretsFound > 0) {
      console.log(pc.red(`  ❌ CRITICAL: ${secretsFound} potential secret(s) detected!`));
      for (const finding of allFindings) {
        console.log(
          `     • ${pc.bold(finding.patternName)} at ${pc.yellow(finding.filePath + ":" + finding.lineNumber)}`
        );
        console.log(`       Line: ${pc.dim(finding.lineContent)}`);
      }
      console.log(pc.yellow(`  👉 Secrets will be automatically masked with '*****' in the generated prompt pack.`));
      console.log(pc.dim(`  ----------------------------------------\n`));
    } else if (!options.noSecrets) {
      console.log(pc.green(`  ✅ Secret check passed: No credentials detected.`));
    }

    if (options.secretsOnly) {
      return;
    }

    // 3. Token Budgeting
    const budgetReport = budgetFiles(
      activeFiles.map(f => ({ filePath: f.filePath, content: f.content || "" })),
      tokenBudget
    );

    // 4. Print Token budgeting statistics
    const packPercentage = budgetReport.totalPackedTokens / budgetReport.tokenBudget;
    const isBudgetExceeded = budgetReport.isOverBudget;
    
    const percentageColor = isBudgetExceeded ? pc.yellow : pc.green;
    console.log(
      `  📊 Token Budget Usage: ${percentageColor(getProgressBar(packPercentage))} ${Math.round(packPercentage * 100)}%`
    );
    console.log(
      `     • Packed: ${pc.bold(budgetReport.includedFiles.length)} files (${pc.cyan(budgetReport.totalPackedTokens.toLocaleString())} tokens)`
    );

    if (budgetReport.excludedFiles.length > 0) {
      console.log(
        `     • Excluded: ${pc.red(budgetReport.excludedFiles.length)} files (~${pc.red(budgetReport.excludedFiles.map(f => f.tokens).reduce((a, b) => a + b, 0).toLocaleString())} tokens skipped)`
      );
    }

    // Estimate tokens of ignored files (approx 1 token per 4 bytes)
    const estimatedIgnoredTokens = ignoredFiles.reduce((acc, f) => acc + Math.round(f.size / 4), 0);
    const totalScannedTokens = budgetReport.totalScannedTokens + estimatedIgnoredTokens;
    const totalExcludedTokens = (budgetReport.totalScannedTokens - budgetReport.totalPackedTokens) + estimatedIgnoredTokens;

    const savingsPercent = totalScannedTokens > 0
      ? Math.round((totalExcludedTokens / totalScannedTokens) * 100)
      : 0;
    
    console.log(
      `     • Token Savings: ${pc.green(savingsPercent + "%")} tokens saved (${totalExcludedTokens.toLocaleString()} tokens filtered out)`
    );

    const truncatedCount = budgetReport.includedFiles.filter(f => f.isTruncated).length;
    if (truncatedCount > 0) {
      console.log(
        `     • Truncated: ${pc.yellow(truncatedCount)} file(s) partially truncated to fit budget`
      );
    }
    console.log();

    // 5. Generate Prompt Pack content
    const promptPack = generatePromptPack({
      includedFiles: budgetReport.includedFiles,
      excludedFiles: budgetReport.excludedFiles,
      secrets: allFindings,
      totalScannedTokens: totalScannedTokens,
      totalPackedTokens: budgetReport.totalPackedTokens,
      tokenBudget: budgetReport.tokenBudget,
      repoPath: targetDir,
    });

    // Write prompt pack to file
    const outputPath = path.resolve(outputFileName);
    fs.writeFileSync(outputPath, promptPack, "utf-8");

    console.log(pc.green(`  🎉 Success: Prompt pack saved to ${pc.bold(outputPath)}`));
    console.log(
      `  👉 ${pc.cyan("Copy-paste")} the contents of the file directly into Claude, ChatGPT, or your LLM workspace.\n`
    );
  } catch (error) {
    console.error(pc.red(`\n  ❌ Error: ${(error as Error).message}\n`));
    process.exit(1);
  }
}

main();
