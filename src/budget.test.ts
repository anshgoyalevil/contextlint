import { describe, it, expect } from "vitest";
import { budgetFiles, countTokens } from "./budget.js";

describe("Token Budgeter", () => {
  it("should accurately count tokens for string contents", () => {
    const text = "Hello world! This is contextshield.";
    const tokenCount = countTokens(text);
    expect(tokenCount).toBeGreaterThan(0);
    // "Hello" is 1 token, " world" is 1, "!" is 1, " This" is 1, " is" is 1, " context" is 1, "lint" is 1, "." is 1
    // Around 7-10 tokens
    expect(tokenCount).toBeLessThan(12);
  });

  it("should prioritize and sort files correctly", () => {
    const files = [
      { filePath: "src/utils.test.ts", content: "test block here" }, // Test (Priority 30)
      { filePath: "package.json", content: "{}" },                     // Config (Priority 100)
      { filePath: "src/index.ts", content: "console.log('init')" },   // Entrypoint (Priority 90)
      { filePath: "src/helper.ts", content: "export const x = 1;" },   // Source (Priority 70)
    ];

    const report = budgetFiles(files, 10000);

    const includedPaths = report.includedFiles.map(f => f.filePath);
    // Priority order: package.json (100) -> src/index.ts (90) -> src/helper.ts (70) -> src/utils.test.ts (30)
    expect(includedPaths[0]).toBe("package.json");
    expect(includedPaths[1]).toBe("src/index.ts");
    expect(includedPaths[2]).toBe("src/helper.ts");
    expect(includedPaths[3]).toBe("src/utils.test.ts");
  });

  it("should truncate and exclude files to respect the token budget", () => {
    const files = [
      { filePath: "package.json", content: "{}" }, // ~2 tokens
      // Very long text to trigger truncation
      {
        filePath: "src/index.ts",
        content: "console.log('long line'); ".repeat(100), // ~600 tokens
      },
      { filePath: "src/helper.ts", content: "console.log('helper');" }, // ~6 tokens
    ];

    // Budget of 100 tokens:
    // - package.json (Priority 100) fits completely (~2 tokens)
    // - src/index.ts (Priority 90) does not fit completely, gets truncated
    // - src/helper.ts (Priority 70) is excluded because budget is exhausted by the time it gets to it
    const report = budgetFiles(files, 100);

    expect(report.includedFiles.length).toBe(2);
    
    // package.json is fully included
    expect(report.includedFiles[0].filePath).toBe("package.json");
    expect(report.includedFiles[0].isTruncated).toBe(false);

    // src/index.ts is truncated
    expect(report.includedFiles[1].filePath).toBe("src/index.ts");
    expect(report.includedFiles[1].isTruncated).toBe(true);
    expect(report.includedFiles[1].content).toContain("[TRUNCATED BY CONTEXTSHIELD TO FIT TOKEN BUDGET]");
    
    // src/helper.ts is excluded
    expect(report.excludedFiles.length).toBe(1);
    expect(report.excludedFiles[0].filePath).toBe("src/helper.ts");
  });
});
