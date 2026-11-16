import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("OAuth startup", () => {
  it("starts in local demo mode without reporting a configuration error", () => {
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", "-e", "import('./server/_core/sdk.ts')"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          ...process.env,
          OAUTH_SERVER_URL: "",
        },
      },
    );

    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain("OAUTH_SERVER_URL is not configured");
    expect(result.stdout).toContain("OAuth disabled; local demo mode is active");
  });
});
