import { describe, it, expect } from "vitest";
import { generateDirectoryTree, generatePromptPack } from "./packer.js";
import { SecretFinding } from "./secrets.js";

describe("Prompt Packer", () => {
  it("should generate a clean ASCII directory tree", () => {
    const filePaths = [
      "package.json",
      "src/index.ts",
      "src/scanner.ts",
      "src/utils/math.ts",
    ];

    const tree = generateDirectoryTree(filePaths);
    // Expected tree structure:
    // ├── src/
    // │   ├── utils/
    // │   │   └── math.ts
    // │   ├── index.ts
    // │   └── scanner.ts
    // └── package.json
    expect(tree).toContain("├── src/");
    expect(tree).toContain("│   ├── utils/");
    expect(tree).toContain("│   │   └── math.ts");
    expect(tree).toContain("│   ├── index.ts");
    expect(tree).toContain("│   └── scanner.ts");
    expect(tree).toContain("└── package.json");
  });

  it("should generate prompt pack and mask secret keys inside file contents", () => {
    const mockOpenAiKey = "sk-proj-" + "12345678901234567890123456789012345678901234567890123456";
    const includedFiles = [
      {
        filePath: "src/config.ts",
        content: `export const OPENAI_API_KEY = "${mockOpenAiKey}";`,
        tokens: 15,
        isTruncated: false,
        originalTokens: 15,
        priority: 100,
      },
    ];

    const secrets: SecretFinding[] = [
      {
        filePath: "src/config.ts",
        lineNumber: 1,
        patternName: "OpenAI API Key",
        matchedText: mockOpenAiKey,
        maskedText: "sk-p*****def90",
        lineContent: `export const OPENAI_API_KEY = "${mockOpenAiKey}";`,
      },
    ];

    const pack = generatePromptPack({
      includedFiles,
      excludedFiles: [],
      secrets,
      totalScannedTokens: 15,
      totalPackedTokens: 15,
      tokenBudget: 50000,
      repoPath: "/mock/repo",
    });

    // Verify warnings block at the top
    expect(pack).toContain("CRITICAL WARNING");
    expect(pack).toContain("masked: `sk-p*****def90`");
    
    // Verify file content is masked
    expect(pack).toContain('export const OPENAI_API_KEY = "sk-p*****def90";');
    // Verify original key is NOT in file content
    expect(pack).not.toContain(mockOpenAiKey);
  });
});
