import { promises as dns } from "node:dns";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  domainCanReceiveMail,
  emailDomain,
  emailKey,
  isDisposable,
} from "./email-rules.js";

describe("email key", () => {
  it("is the email in lower case", () => {
    expect(emailKey("Asha@Example.COM")).toBe("asha@example.com");
  });

  it("ignores everything after a + (it is only a label)", () => {
    expect(emailKey("asha+one@example.com")).toBe("asha@example.com");
    expect(emailKey("asha+a+b@example.com")).toBe("asha@example.com");
  });

  it("ignores dots in Gmail addresses, and treats googlemail.com as gmail.com", () => {
    expect(emailKey("a.s.h.a@gmail.com")).toBe("asha@gmail.com");
    expect(emailKey("a.sha+x@googlemail.com")).toBe("asha@gmail.com");
  });

  it("keeps dots for other providers, where they matter", () => {
    expect(emailKey("a.sha@example.com")).toBe("a.sha@example.com");
  });
});

describe("disposable email services", () => {
  it("are recognised in any letter case", () => {
    expect(isDisposable("x@mailinator.com")).toBe(true);
    expect(isDisposable("x@YopMail.com")).toBe(true);
  });

  it("normal providers are not", () => {
    expect(isDisposable("x@gmail.com")).toBe(false);
    expect(isDisposable("x@school.edu")).toBe(false);
  });

  it("finds the domain", () => {
    expect(emailDomain("Asha@Example.com")).toBe("example.com");
  });
});

describe("can the domain receive email", () => {
  afterEach(() => vi.restoreAllMocks());

  function makeError(code: string) {
    const error = new Error(code);
    (error as { code?: string }).code = code;
    return error;
  }

  it("yes when it has mail servers", async () => {
    vi.spyOn(dns, "resolveMx").mockResolvedValue([
      { exchange: "mail.example.com", priority: 10 },
    ]);

    const result = await domainCanReceiveMail("example.com");

    expect(result).toBe(true);
  });

  it("no when the only mail server is '.', the way a domain says it takes no email", async () => {
    vi.spyOn(dns, "resolveMx").mockResolvedValue([
      { exchange: "", priority: 0 },
    ]);

    const result = await domainCanReceiveMail("example.com");

    expect(result).toBe(false);
  });

  it("no when the domain does not exist", async () => {
    vi.spyOn(dns, "resolveMx").mockRejectedValue(makeError("ENOTFOUND"));

    const result = await domainCanReceiveMail("no-such-domain.example");

    expect(result).toBe(false);
  });

  it("without mail servers, a domain with an address can still get mail", async () => {
    vi.spyOn(dns, "resolveMx").mockRejectedValue(makeError("ENODATA"));
    vi.spyOn(dns, "resolve4").mockResolvedValue(["203.0.113.5"]);

    const result = await domainCanReceiveMail("small.example");

    expect(result).toBe(true);
  });

  it("without mail servers and without an address it can't", async () => {
    vi.spyOn(dns, "resolveMx").mockRejectedValue(makeError("ENODATA"));
    vi.spyOn(dns, "resolve4").mockRejectedValue(makeError("ENODATA"));

    const result = await domainCanReceiveMail("empty.example");

    expect(result).toBe(false);
  });

  it("a DNS problem on our side never blocks a real person", async () => {
    vi.spyOn(dns, "resolveMx").mockRejectedValue(makeError("ETIMEOUT"));

    const result = await domainCanReceiveMail("example.com");

    expect(result).toBe(true);
  });
});
