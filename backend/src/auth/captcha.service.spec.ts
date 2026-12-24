import { ServiceUnavailableException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { config } from "../config.js";
import { CaptchaService } from "./captcha.service.js";

describe("captcha service", () => {
  afterEach(() => vi.unstubAllGlobals());

  // a fake fetch that always answers with this data
  function fakeFetch(data: unknown) {
    return vi.fn<(url: string, options: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify(data)),
    );
  }

  it("a check Cloudflare accepts passes, and Cloudflare gets our secret, the token and the address", async () => {
    const mockFetch = fakeFetch({ success: true });
    vi.stubGlobal("fetch", mockFetch);
    const service = new CaptchaService();

    const result = await service.verify("a-token", "203.0.113.7");

    expect(result).toBe(true);

    const call = mockFetch.mock.calls[0];
    const url = call[0];
    const body = call[1].body as URLSearchParams;
    expect(url).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(body.get("secret")).toBe(config.TURNSTILE_SECRET_KEY);
    expect(body.get("response")).toBe("a-token");
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });

  it("a token Cloudflare doesn't accept fails", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({ success: false, "error-codes": ["invalid-input-response"] }),
    );
    const service = new CaptchaService();

    const result = await service.verify("bad", "203.0.113.7");

    expect(result).toBe(false);
  });

  it("no token fails without asking Cloudflare", async () => {
    const mockFetch = fakeFetch({ success: true });
    vi.stubGlobal("fetch", mockFetch);
    const service = new CaptchaService();

    const result = await service.verify("", "203.0.113.7");

    expect(result).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("an answer that is not a clear yes fails", async () => {
    const service = new CaptchaService();

    vi.stubGlobal("fetch", fakeFetch({ success: "true" }));
    const first = await service.verify("t", "203.0.113.7");
    expect(first).toBe(false);

    vi.stubGlobal("fetch", fakeFetch({}));
    const second = await service.verify("t", "203.0.113.7");
    expect(second).toBe(false);
  });

  it("when Cloudflare can't be reached it says so (503) instead of letting everyone in", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const service = new CaptchaService();

    await expect(service.verify("t", "203.0.113.7")).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
