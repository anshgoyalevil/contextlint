import fs from "fs";
import path from "path";

const EXAMPLES_DIR = path.resolve("./examples");

const examples = [
  {
    name: "01-secrets-leak",
    files: {
      "index.js": `// Main entry point for secret leak example
const apiKey = "${"sk-proj-" + "12345678901234567890123456789012345678901234567890123456"}";
console.log("Initializing client...");
`,
      ".env": `PORT=8080
DATABASE_URL=mongodb+srv://admin:${"123456789012" + "345678901234"}@cluster.mongodb.net
AWS_ACCESS_KEY_ID=${"AKIA" + "1234567890123456"}
`,
    },
  },
  {
    name: "02-token-bloat-lockfiles",
    files: {
      "package.json": `{
  "name": "mock-bloat-app",
  "dependencies": {
    "lodash": "^4.17.21"
  }
}`,
      "package-lock.json": JSON.stringify({
        name: "mock-bloat-app",
        version: "1.0.0",
        lockfileVersion: 2,
        requires: true,
        dependencies: Array.from({ length: 500 }).reduce((acc, _, i) => {
          acc[`dep-${i}`] = {
            version: `${i % 10}.0.0`,
            resolved: `https://registry.npmjs.org/dep-${i}`,
            integrity: "sha512-mock",
            requires: { [`sub-dep-${i}`]: "1.0.0" }
          };
          return acc;
        }, {}),
      }, null, 2),
      "index.js": `import lodash from 'lodash';
console.log("Lockfile should be ignored, reducing token usage by 99%!");
`,
    },
  },
  {
    name: "03-token-bloat-build-folder",
    files: {
      "src/index.ts": `export const run = () => console.log("Source code is clean and small!");`,
      "dist/bundle.js": `var run=function(){console.log("Source code is clean and small!")};` + "//".repeat(10000) + "minified_noise",
      "dist/bundle.js.map": `{"version":3,"file":"bundle.js","sources":["../src/index.ts"],"mappings":"AAAA"}` + "x".repeat(20000),
    },
  },
  {
    name: "04-broken-context-order-tests",
    files: {
      "src/core.ts": `export function compute(x: number): number {
  return x * 42;
}`,
      "src/core.test.ts": `import { compute } from "./core.js";
describe("compute tests", () => {
` + Array.from({ length: 200 }).map((_, i) => `  it("should check case ${i}", () => {
    expect(compute(${i})).toBe(${i * 42});
  });`).join("\n") + "\n});",
    },
  },
  {
    name: "05-binary-bloat",
    files: {
      "src/main.js": `console.log("Binaries like PNGs are automatically skipped!");`,
      "assets/logo.png": Buffer.alloc(1000), // empty binary buffer
      "assets/banner.jpg": Buffer.alloc(5000),
    },
  },
  {
    name: "06-custom-gitignore",
    files: {
      ".gitignore": `temp/
*.log
secret.config.json
`,
      "temp/cache.json": `{"cached": true}`,
      "debug.log": `Error: database connection timeout at line 45`,
      "secret.config.json": `{"API_SECRET_KEY": "xyz123abc456d987f654"}`,
      "src/app.js": `console.log("Running app, ignored files from .gitignore are skipped!");`,
    },
  },
  {
    name: "07-deep-nesting-tree",
    files: {
      "package.json": `{}`,
      "src/components/buttons/primary/PrimaryButton.tsx": `export const Button = () => null;`,
      "src/components/buttons/secondary/SecondaryButton.tsx": `export const SecButton = () => null;`,
      "src/utils/math/geometry/vector/VectorCalculation.ts": `export class Vector {}`,
    },
  },
  {
    name: "08-truncate-critical",
    files: {
      "src/index.ts": `console.log("Starting...");\n` + Array.from({ length: 800 }).map((_, i) => `// Line ${i}: Heavy computation code...`).join("\n"),
    },
  },
  {
    name: "09-clean-prompt-pack",
    files: {
      "package.json": `{"name": "clean-app"}`,
      "index.js": `console.log("Ready for production upload!");`,
    },
  },
  {
    name: "10-multi-language",
    files: {
      "app.py": `def hello():
    print("Python support")`,
      "main.go": `package main
import "fmt"
func main() {
    fmt.Println("Go support")
}`,
      "main.rs": `fn main() {
    println!("Rust support");
}`,
      "index.html": `<!DOCTYPE html><html><body><h1>HTML support</h1></body></html>`,
      "styles.css": `body { background-color: #f0f0f0; }`,
    },
  },
];

function setup() {
  console.log("Setting up contextshield examples...");
  
  if (fs.existsSync(EXAMPLES_DIR)) {
    fs.rmSync(EXAMPLES_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(EXAMPLES_DIR, { recursive: true });

  for (const example of examples) {
    const examplePath = path.join(EXAMPLES_DIR, example.name);
    fs.mkdirSync(examplePath, { recursive: true });
    
    for (const [filename, content] of Object.entries(example.files)) {
      const filePath = path.join(examplePath, filename);
      const fileDir = path.dirname(filePath);
      
      if (!fs.existsSync(fileDir)) {
        fs.mkdirSync(fileDir, { recursive: true });
      }

      if (Buffer.isBuffer(content)) {
        fs.writeFileSync(filePath, content);
      } else {
        fs.writeFileSync(filePath, content, "utf-8");
      }
    }
    console.log(`  • Created example: ${example.name}`);
  }
  
  console.log("\nAll examples set up successfully! Try running contextshield on them:");
  console.log("  node dist/index.js examples/01-secrets-leak");
  console.log("  node dist/index.js examples/02-token-bloat-lockfiles");
}

setup();
