import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getNormalizedEmailDomain,
  isEmailOnAllowedDomain,
  parseAllowedEmailDomains,
} from "./allowed-email-domains";

describe("allowed email domains", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("matches the invite parser's trim, lowercase, and empty removal rules", () => {
    expect(parseAllowedEmailDomains(" Example.EDU, ,GMAIL.com ")).toEqual([
      "example.edu",
      "gmail.com",
    ]);
    expect(parseAllowedEmailDomains(undefined)).toEqual([]);
  });

  it("accepts exactly one at-sign with non-empty local and domain parts", () => {
    expect(getNormalizedEmailDomain(" User@Example.EDU ")).toBe("example.edu");
    expect(getNormalizedEmailDomain("userexample.edu")).toBeNull();
    expect(getNormalizedEmailDomain("@example.edu")).toBeNull();
    expect(getNormalizedEmailDomain("user@")).toBeNull();
    expect(getNormalizedEmailDomain("user@other@example.edu")).toBeNull();
  });

  it("checks allowed domains case-insensitively and fails closed when unset or empty", () => {
    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", " CvSU.edu.ph , example.edu ");
    expect(isEmailOnAllowedDomain(" Officer@cvsu.edu.ph ")).toBe(true);
    expect(isEmailOnAllowedDomain("officer@gmail.com")).toBe(false);
    expect(isEmailOnAllowedDomain(null)).toBe(false);
    expect(isEmailOnAllowedDomain(undefined)).toBe(false);
    expect(isEmailOnAllowedDomain("not-an-email")).toBe(false);

    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "");
    expect(isEmailOnAllowedDomain("officer@cvsu.edu.ph")).toBe(false);

    delete process.env.ALLOWED_EMAIL_DOMAINS;
    expect(isEmailOnAllowedDomain("officer@cvsu.edu.ph")).toBe(false);
  });
});
