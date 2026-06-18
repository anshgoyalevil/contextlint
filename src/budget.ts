import { getEncoding } from "js-tiktoken";
import path from "path";

// Initialize cl100k_base tokenizer (standard for GPT-4 and Claude 3)
const encoder = getEncoding("cl100k_base");

export interface BudgetedFile {
  filePath: string;
  content: string;
  tokens: number;
  isTruncated: boolean;
  originalTokens: number;
  priority: number;
}

export interface BudgetReport {
  includedFiles: BudgetedFile[];
  excludedFiles: { filePath: string; tokens: number; priority: number }[];
  totalScannedTokens: number;
  totalPackedTokens: number;
  tokenBudget: number;
  isOverBudget: boolean;
}

function getFilePriority(filePath: string): number {
  const lower = filePath.toLowerCase();
  const ext = path.extname(lower);

  // 1. Critical project config & env templates (Priority 100)
  if (
    lower === "package.json" ||
    lower === "tsconfig.json" ||
    lower === "cargo.toml" ||
    lower === "go.mod" ||
    lower === "requirements.txt" ||
    lower === "gemfile" ||
    lower === "composer.json" ||
    lower === ".env.example" ||
    lower.endsWith("config.js") ||
    lower.endsWith("config.ts") ||
    lower.endsWith("config.json")
  ) {
    return 100;
  }

  // 2. Primary entrypoints (Priority 90)
  if (
    lower.endsWith("index.ts") ||
    lower.endsWith("index.js") ||
    lower.endsWith("main.ts") ||
    lower.endsWith("main.js") ||
    lower.endsWith("app.ts") ||
    lower.endsWith("app.js") ||
    lower.endsWith("server.js") ||
    lower.endsWith("server.ts") ||
    lower.endsWith("main.py") ||
    lower.endsWith("app.py") ||
    lower.endsWith("main.go") ||
    lower.endsWith("main.rs") ||
    lower.endsWith("lib.rs") ||
    lower.endsWith("main.java") ||
    lower.endsWith("program.cs") ||
    lower.endsWith("startup.cs") ||
    lower.endsWith("app.vue") ||
    lower.endsWith("app.svelte")
  ) {
    return 90;
  }

  // 3. Documentation (Priority 80)
  if (lower === "readme.md" || lower.endsWith(".md")) {
    return 80;
  }

  // 4. Tests and specs (Priority 30)
  // Check tests BEFORE source code folder matchers so test files in src/ are classified as tests.
  const isTest = 
    lower.includes("test") ||
    lower.includes("spec") ||
    lower.includes("__tests__") ||
    lower.includes("__mocks__");
  
  if (isTest) {
    return 30;
  }

  // 5. Source code files in standard source folders (Priority 70)
  const isSourceFolder = 
    lower.includes("/src/") ||
    lower.includes("/lib/") ||
    lower.includes("/app/") ||
    lower.startsWith("src/") ||
    lower.startsWith("lib/") ||
    lower.startsWith("app/");
  
  const isSourceExt = [
    ".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".rs", ".java", 
    ".cpp", ".h", ".cs", ".rb", ".php", ".swift", ".kt", ".sh"
  ].includes(ext);

  if (isSourceFolder && isSourceExt) {
    return 70;
  }

  // 6. Source code files outside source folders (Priority 60)
  if (isSourceExt) {
    return 60;
  }

  // 7. Styles / CSS (Priority 40)
  if ([".css", ".scss", ".sass", ".less", ".html"].includes(ext)) {
    return 40;
  }

  // 8. Other configuration files / dotfiles (Priority 50)
  if (lower.startsWith(".") || ext === ".yaml" || ext === ".yml" || ext === ".json") {
    return 50;
  }

  // Default priority
  return 55;
}

export function countTokens(content: string): number {
  return encoder.encode(content).length;
}

/**
 * Packs files into a token budget.
 * Files are sorted by Priority (descending) and Size (ascending) so that we maximize file variety.
 */
export function budgetFiles(
  files: { filePath: string; content: string }[],
  tokenBudget: number
): BudgetReport {
  // 1. Calculate tokens and priorities for all files
  const analyzedFiles = files.map(file => {
    const tokens = countTokens(file.content);
    const priority = getFilePriority(file.filePath);
    return {
      filePath: file.filePath,
      content: file.content,
      tokens,
      priority,
    };
  });

  const totalScannedTokens = analyzedFiles.reduce((acc, f) => acc + f.tokens, 0);

  // 2. Sort files: Higher priority first. If same priority, smaller token count first.
  analyzedFiles.sort((a, b) => {
    if (b.priority !== a.priority) {
      return b.priority - a.priority;
    }
    return a.tokens - b.tokens;
  });

  const includedFiles: BudgetedFile[] = [];
  const excludedFiles: { filePath: string; tokens: number; priority: number }[] = [];
  let currentTokens = 0;

  for (const file of analyzedFiles) {
    if (currentTokens >= tokenBudget) {
      // Budget already exhausted
      excludedFiles.push({
        filePath: file.filePath,
        tokens: file.tokens,
        priority: file.priority,
      });
      continue;
    }

    if (currentTokens + file.tokens <= tokenBudget) {
      // File fits completely
      includedFiles.push({
        filePath: file.filePath,
        content: file.content,
        tokens: file.tokens,
        originalTokens: file.tokens,
        isTruncated: false,
        priority: file.priority,
      });
      currentTokens += file.tokens;
    } else {
      // File exceeds budget but we have some budget left. Truncate it!
      const remainingBudget = tokenBudget - currentTokens;
      
      // We only truncate if we can fit at least 20 tokens
      if (remainingBudget >= 20) {
        const fileTokens = encoder.encode(file.content);
        const truncatedTokens = fileTokens.slice(0, remainingBudget - 10); // leave 10 tokens safety margin
        const truncatedContent = encoder.decode(truncatedTokens);
        const actualTruncatedTokens = countTokens(truncatedContent);

        includedFiles.push({
          filePath: file.filePath,
          content: truncatedContent + "\n\n/* [TRUNCATED BY CONTEXTSHIELD TO FIT TOKEN BUDGET] */",
          tokens: actualTruncatedTokens + 5, // Include approximate token overhead of comment
          originalTokens: file.tokens,
          isTruncated: true,
          priority: file.priority,
        });
        currentTokens += actualTruncatedTokens + 5;
      } else {
        excludedFiles.push({
          filePath: file.filePath,
          tokens: file.tokens,
          priority: file.priority,
        });
      }
      
      // Mark budget fully used
      currentTokens = tokenBudget;
    }
  }

  return {
    includedFiles,
    excludedFiles,
    totalScannedTokens,
    totalPackedTokens: includedFiles.reduce((acc, f) => acc + f.tokens, 0),
    tokenBudget,
    isOverBudget: totalScannedTokens > tokenBudget,
  };
}
