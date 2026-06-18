export interface SecretFinding {
  filePath: string;
  lineNumber: number;
  patternName: string;
  matchedText: string;
  maskedText: string;
  lineContent: string;
}

const HIGH_FIDELITY_PATTERNS: { name: string; regex: RegExp }[] = [
  {
    name: "AWS Access Key ID",
    regex: /(?:^|[^a-zA-Z0-9])(AKIA[0-9A-Z]{16})(?:$|[^a-zA-Z0-9])/g,
  },
  {
    name: "GitHub Personal Access Token",
    regex: /\b(ghp_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{82})\b/g,
  },
  {
    name: "OpenAI API Key",
    regex: /\b(sk-[a-zA-Z0-9]{48}|sk-proj-[a-zA-Z0-9_]{40,})\b/g,
  },
  {
    name: "Slack Webhook URL",
    regex: /(https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{8}\/B[A-Z0-9]{8}\/[A-Za-z0-9]{24})/g,
  },
  {
    name: "Stripe API Key",
    regex: /\b((?:sk|rk)_live_[0-9a-zA-Z]{24})\b/g,
  },
  {
    name: "Private Key",
    regex: /(-----BEGIN [A-Z ]*PRIVATE KEY-----)/g,
  },
];

// Keywords in variable names or keys that indicate a secret
const SECRET_KEY_KEYWORDS = [
  "secret",
  "password",
  "passwd",
  "token",
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "auth_token",
  "client_secret",
  "db_url",
  "database_url",
  "credential",
  "passphrase",
  "pass",
];

const PLACEHOLDER_KEYWORDS = [
  "your",
  "placeholder",
  "dummy",
  "replace",
  "todo",
  "example",
  "secret",
  "key",
  "password",
  "token",
  "my-",
  "config",
  "test",
  "<",
  ">",
  "{",
  "}",
];

function isPlaceholder(value: string): boolean {
  const lowercase = value.trim().toLowerCase();
  if (lowercase.length < 8) return true;
  if (PLACEHOLDER_KEYWORDS.some(keyword => lowercase.includes(keyword))) {
    return true;
  }
  if (/^(.)\1+$/.test(lowercase)) return true;
  if ("abcdefghijklmnopqrstuvwxyz1234567890".includes(lowercase)) return true;
  return false;
}

export function maskSecret(secret: string): string {
  if (secret.length <= 8) {
    return "*".repeat(secret.length);
  }
  return secret.slice(0, 4) + "*".repeat(secret.length - 8) + secret.slice(-4);
}

// Check if file is a configuration/env file where secrets might be unquoted
function isConfigFile(filePath: string): boolean {
  const lowercase = filePath.toLowerCase();
  return (
    lowercase.endsWith(".env") ||
    lowercase.includes(".env.") ||
    lowercase.endsWith(".yaml") ||
    lowercase.endsWith(".yml") ||
    lowercase.endsWith(".ini") ||
    lowercase.endsWith(".conf") ||
    lowercase.endsWith(".properties")
  );
}

export function scanContentForSecrets(filePath: string, content: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const lines = content.split(/\r?\n/);
  const isConfig = isConfigFile(filePath);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    // 1. Scan for high-fidelity specific patterns
    for (const pattern of HIGH_FIDELITY_PATTERNS) {
      pattern.regex.lastIndex = 0;
      let match;
      while ((match = pattern.regex.exec(line)) !== null) {
        const secret = match[1] || match[0];
        if (isPlaceholder(secret)) continue;

        const exists = findings.some(
          f => f.lineNumber === lineNumber && f.matchedText === secret
        );
        if (!exists) {
          findings.push({
            filePath,
            lineNumber,
            patternName: pattern.name,
            matchedText: secret,
            maskedText: maskSecret(secret),
            lineContent: line.trim(),
          });
        }
      }
    }

    // 2. Scan for generic key/value secrets
    const assignmentRegex = /([a-zA-Z0-9_\-\.]+)\s*[:=]\s*(['"`]?)(.*?)\2(?:\s*;|,|\s*$)/g;
    let assignmentMatch;
    while ((assignmentMatch = assignmentRegex.exec(line)) !== null) {
      const rawKey = assignmentMatch[1];
      const quoteChar = assignmentMatch[2];
      const rawValue = assignmentMatch[3];

      // Code files require the value to be quoted to reduce false positives (like variable/method assignments)
      if (!isConfig && !quoteChar) {
        continue;
      }

      const cleanKey = rawKey.replace(/['"`]/g, "").toLowerCase();
      const isSecretKey = SECRET_KEY_KEYWORDS.some(keyword => cleanKey.includes(keyword));
      if (!isSecretKey) continue;

      const cleanValue = rawValue.trim();
      if (cleanValue.length < 12) continue;
      if (isPlaceholder(cleanValue)) continue;

      const exists = findings.some(
        f => f.lineNumber === lineNumber && f.matchedText === cleanValue
      );
      if (!exists) {
        findings.push({
          filePath,
          lineNumber,
          patternName: "Generic Secret/Password assignment",
          matchedText: cleanValue,
          maskedText: maskSecret(cleanValue),
          lineContent: line.trim(),
        });
      }
    }
  }

  return findings;
}
