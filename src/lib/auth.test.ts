import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

import { getAuthUser } from "./auth";

describe("getAuthUser allowed-domain enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "cvsu.edu.ph");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the user when their email is on an allowed domain", async () => {
    const user = { id: "user-1", email: "officer@cvsu.edu.ph" };
    mocks.createClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      },
    });

    expect(await getAuthUser()).toEqual(user);
  });

  it("returns null when the session email is outside ALLOWED_EMAIL_DOMAINS", async () => {
    mocks.createClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1", email: "officer@gmail.com" } },
          error: null,
        }),
      },
    });

    expect(await getAuthUser()).toBeNull();
  });

  it("fails closed and returns null when ALLOWED_EMAIL_DOMAINS is missing", async () => {
    delete process.env.ALLOWED_EMAIL_DOMAINS;
    mocks.createClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1", email: "officer@cvsu.edu.ph" } },
          error: null,
        }),
      },
    });

    expect(await getAuthUser()).toBeNull();
  });
});
