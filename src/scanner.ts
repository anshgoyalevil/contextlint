import fs from "fs";
import path from "path";
import ignore from "ignore";
import mime from "mime-types";
import fg from "fast-glob";

export interface ScanResult {
  filePath: string;
  size: number;
  isIgnored: boolean;
  ignoreReason?: string;
  content?: string;
}

export interface ScannerOptions {
  rootDir: string;
  maxFileSize?: number; // In bytes, default 1MB
  customIgnores?: string[];
}

const DEFAULT_JUNK_PATTERNS = [
  // Version control
  ".git/**",
  ".svn/**",
  ".hg/**",
  
  // Dependency directories
  "node_modules/**",
  "bower_components/**",
  
  // Build and distribution
  "dist/**",
  "build/**",
  "out/**",
  "target/**",
  "bin/**",
  "obj/**",
  
  // IDEs and editors
  ".idea/**",
  ".vscode/**",
  "*.suo",
  "*.ntvs*",
  "*.njsproj",
  "*.sln",
  "*.swp",
  
  // Logs and databases
  "*.log",
  "*.sqlite",
  "*.db",
  
  // Lockfiles and package manager caches
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  ".npm/**",
  ".yarn/**",
  ".pnpm-store/**",
  
  // Coverage and cache directories
  "coverage/**",
  ".nyc_output/**",
  ".cache/**",
  ".parcel-cache/**",
  ".eslintcache/**",
  ".tsbuildinfo",
  
  // Media / binary extensions
  "**/*.png",
  "**/*.jpg",
  "**/*.jpeg",
  "**/*.gif",
  "**/*.ico",
  "**/*.pdf",
  "**/*.zip",
  "**/*.tar.gz",
  "**/*.tgz",
  "**/*.tar",
  "**/*.gz",
  "**/*.zip",
  "**/*.mp3",
  "**/*.mp4",
  "**/*.avi",
  "**/*.mov",
  "**/*.woff",
  "**/*.woff2",
  "**/*.eot",
  "**/*.ttf",
  
  // Source maps
  "**/*.map",

  // Default contextshield output
  "contextshield-prompt.md",
];

// Helper to check if file content contains binary markers (null bytes)
export function isBinaryContent(buffer: Buffer): boolean {
  // Check the first 512 bytes for a null character
  const checkLength = Math.min(buffer.length, 512);
  for (let i = 0; i < checkLength; i++) {
    if (buffer[i] === 0) {
      return true;
    }
  }
  return false;
}

export async function scanRepository(options: ScannerOptions): Promise<ScanResult[]> {
  const rootDir = path.resolve(options.rootDir);
  const maxFileSize = options.maxFileSize ?? 1024 * 1024; // Default 1MB

  // 1. Initialize Ignore Engine
  const ignoreFilter = ignore();
  
  // Add default junk patterns
  ignoreFilter.add(DEFAULT_JUNK_PATTERNS);

  // Add custom ignores from options
  if (options.customIgnores) {
    ignoreFilter.add(options.customIgnores);
  }

  // Load .gitignore if it exists at root
  const gitignorePath = path.join(rootDir, ".gitignore");
  if (fs.existsSync(gitignorePath)) {
    try {
      const gitignoreContent = fs.readFileSync(gitignorePath, "utf-8");
      ignoreFilter.add(gitignoreContent);
    } catch (err) {
      // Ignore reading errors for gitignore
    }
  }

  // 2. Scan directory using fast-glob
  // Exclude node_modules, build output, version control, and IDE config directories at the filesystem walk level for high performance
  const allFiles = await fg("**/*", {
    cwd: rootDir,
    dot: true,
    ignore: [
      "**/.*git/**",
      "**/node_modules/**",
      "**/bower_components/**",
      "**/dist/**",
      "**/build/**",
      "**/out/**",
      "**/target/**",
      "**/bin/**",
      "**/obj/**",
      "**/.idea/**",
      "**/.vscode/**",
      "**/coverage/**",
      "**/.nyc_output/**",
      "**/.cache/**",
      "**/.parcel-cache/**",
      "**/.eslintcache/**",
      "**/examples/**",
      "**/temp-test-scanner/**",
    ],
    onlyFiles: true,
  });

  const results: ScanResult[] = [];

  for (const relativePath of allFiles) {
    const absolutePath = path.join(rootDir, relativePath);
    let stats: fs.Stats;
    
    try {
      stats = fs.statSync(absolutePath);
    } catch {
      continue; // Skip files we can't access
    }

    // Check if the file is ignored by .gitignore or default rules
    if (ignoreFilter.ignores(relativePath)) {
      results.push({
        filePath: relativePath,
        size: stats.size,
        isIgnored: true,
        ignoreReason: "Excludes/.gitignore pattern",
      });
      continue;
    }

    // Check file size
    if (stats.size > maxFileSize) {
      results.push({
        filePath: relativePath,
        size: stats.size,
        isIgnored: true,
        ignoreReason: `File size exceeds limit (${(stats.size / 1024 / 1024).toFixed(2)}MB > ${(maxFileSize / 1024 / 1024).toFixed(2)}MB)`,
      });
      continue;
    }

    // Check if it's binary using mime-types
    const mimeType = mime.lookup(absolutePath);
    if (mimeType && !mimeType.startsWith("text/") && mimeType !== "application/json" && mimeType !== "application/javascript" && mimeType !== "application/xml") {
      // It might be binary, double check by reading the first chunk
      try {
        const fd = fs.openSync(absolutePath, "r");
        const buffer = Buffer.alloc(512);
        const bytesRead = fs.readSync(fd, buffer, 0, 512, 0);
        fs.closeSync(fd);
        if (isBinaryContent(buffer.slice(0, bytesRead))) {
          results.push({
            filePath: relativePath,
            size: stats.size,
            isIgnored: true,
            ignoreReason: "Binary file",
          });
          continue;
        }
      } catch {
        // Fall back to ignoring if read fails
        results.push({
          filePath: relativePath,
          size: stats.size,
          isIgnored: true,
          ignoreReason: "Unreadable or binary file",
        });
        continue;
      }
    }

    // Read file content
    try {
      const buffer = fs.readFileSync(absolutePath);
      
      // Safety check: is it binary based on content check?
      if (isBinaryContent(buffer)) {
        results.push({
          filePath: relativePath,
          size: stats.size,
          isIgnored: true,
          ignoreReason: "Binary file content detected",
        });
        continue;
      }

      const content = buffer.toString("utf-8");
      results.push({
        filePath: relativePath,
        size: stats.size,
        isIgnored: false,
        content,
      });
    } catch {
      results.push({
        filePath: relativePath,
        size: stats.size,
        isIgnored: true,
        ignoreReason: "Read error",
      });
    }
  }

  return results;
}
