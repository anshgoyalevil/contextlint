import { describe, it, expect } from "vitest";
import { scanContentForSecrets, maskSecret } from "./secrets.js";

describe("Secret Detector", () => {
  it("should detect standard OpenAI API keys", () => {
    const mockOpenAiKey = "sk-proj-" + "12345678901234567890123456789012345678901234567890123456";
    const content = `
      const apiKey = "${mockOpenAiKey}";
      console.log("Using API key:", apiKey);
    `;
    const findings = scanContentForSecrets("index.js", content);
    expect(findings.length).toBe(1);
    expect(findings[0].patternName).toBe("OpenAI API Key");
    expect(findings[0].lineNumber).toBe(2);
    expect(findings[0].matchedText).toBe(mockOpenAiKey);
  });

  it("should detect AWS Access Keys", () => {
    const mockAwsKey = "AKIA" + "1234567890123456";
    const content = `
      AWS_ACCESS_KEY_ID=${mockAwsKey}
    `;
    const findings = scanContentForSecrets(".env", content);
    expect(findings.length).toBe(1);
    expect(findings[0].patternName).toBe("AWS Access Key ID");
    expect(findings[0].matchedText).toBe(mockAwsKey);
  });

  it("should detect generic passwords or secrets with high entropy", () => {
    const mockDbPass = "123456789012" + "345678901234";
    const mockSecret = "987654321098" + "765432109876";
    const content = `
      DATABASE_URL="mongodb+srv://admin:${mockDbPass}@cluster.mongodb.net"
      const apiSecret = '${mockSecret}';
    `;
    const findings = scanContentForSecrets("config.js", content);
    expect(findings.length).toBe(2);
  });

  it("should ignore placeholders", () => {
    const content = `
      const key = "your_api_key_here";
      const db = "mongodb://dummy_user:dummy_password@localhost:27017";
    `;
    const findings = scanContentForSecrets("config.js", content);
    expect(findings.length).toBe(0);
  });

  it("should mask secrets correctly", () => {
    expect(maskSecret("sk-proj-12345")).toBe("sk-p*****2345");
    expect(maskSecret("short")).toBe("*****");
  });
});
