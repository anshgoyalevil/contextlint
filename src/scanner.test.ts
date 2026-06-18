import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import path from "path";
import { scanRepository, isBinaryContent } from "./scanner.js";

const TEMP_DIR = path.resolve("./temp-test-scanner");

describe("Repository Scanner", () => {
  beforeAll(() => {
    // Setup temporary test directory structure
    if (fs.existsSync(TEMP_DIR)) {
      fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    }
    fs.mkdirSync(TEMP_DIR, { recursive: true });

    // 1. Normal source files
    fs.mkdirSync(path.join(TEMP_DIR, "src"), { recursive: true });
    fs.writeFileSync(path.join(TEMP_DIR, "src/index.js"), "console.log('hello');");
    fs.writeFileSync(path.join(TEMP_DIR, "src/utils.ts"), "export const add = (a, b) => a + b;");

    // 2. Junk files in node_modules
    fs.mkdirSync(path.join(TEMP_DIR, "node_modules/lodash"), { recursive: true });
    fs.writeFileSync(path.join(TEMP_DIR, "node_modules/lodash/index.js"), "module.exports = {};");

    // 3. Lock files
    fs.writeFileSync(path.join(TEMP_DIR, "package-lock.json"), "{}");

    // 4. Custom ignored file via .gitignore
    fs.writeFileSync(path.join(TEMP_DIR, ".gitignore"), "secret.config.json\n*.tmp");
    fs.writeFileSync(path.join(TEMP_DIR, "secret.config.json"), '{"key": "val"}');
    fs.writeFileSync(path.join(TEMP_DIR, "test.tmp"), "temporary file");

    // 5. PNG image file (will be ignored by extension)
    fs.writeFileSync(path.join(TEMP_DIR, "image.png"), Buffer.alloc(10));

    // 6. Unknown extension binary file (will be ignored by content inspection)
    const binaryBuffer = Buffer.alloc(100);
    binaryBuffer[5] = 0; // null byte
    fs.writeFileSync(path.join(TEMP_DIR, "binary.unknown_ext"), binaryBuffer);

    // 7. Giant file (over 10KB for test limits)
    const largeContent = "a".repeat(1024 * 15); // 15KB
    fs.writeFileSync(path.join(TEMP_DIR, "large.txt"), largeContent);
  });

  afterAll(() => {
    if (fs.existsSync(TEMP_DIR)) {
      fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    }
  });

  it("should scan directory and filter files correctly based on defaults, .gitignore, size, and binary type", async () => {
    const results = await scanRepository({
      rootDir: TEMP_DIR,
      maxFileSize: 1024 * 10, // 10KB size limit
    });

    const included = results.filter(r => !r.isIgnored).map(r => r.filePath);
    const ignored = results.filter(r => r.isIgnored);

    expect(included).toContain("src/index.js");
    expect(included).toContain("src/utils.ts");
    expect(included).not.toContain("node_modules/lodash/index.js");
    expect(included).not.toContain("package-lock.json");
    expect(included).not.toContain("secret.config.json");
    expect(included).not.toContain("image.png");
    expect(included).not.toContain("binary.unknown_ext");
    expect(included).not.toContain("large.txt");

    // Verify ignore reasons
    const largeFile = ignored.find(r => r.filePath === "large.txt");
    expect(largeFile).toBeDefined();
    expect(largeFile?.ignoreReason).toContain("File size exceeds limit");

    const lockFile = ignored.find(r => r.filePath === "package-lock.json");
    expect(lockFile).toBeDefined();
    expect(lockFile?.ignoreReason).toBe("Excludes/.gitignore pattern");

    const pngFile = ignored.find(r => r.filePath === "image.png");
    expect(pngFile).toBeDefined();
    expect(pngFile?.ignoreReason).toBe("Excludes/.gitignore pattern");

    const binaryFile = ignored.find(r => r.filePath === "binary.unknown_ext");
    expect(binaryFile).toBeDefined();
    expect(["Binary file", "Binary file content detected"]).toContain(binaryFile?.ignoreReason);
  });

  it("should identify binary content buffers correctly", () => {
    const textBuffer = Buffer.from("hello world this is text");
    const binaryBuffer = Buffer.alloc(10);
    binaryBuffer[2] = 0; // Contains null byte

    expect(isBinaryContent(textBuffer)).toBe(false);
    expect(isBinaryContent(binaryBuffer)).toBe(true);
  });
});
