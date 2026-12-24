import nodemailer from "nodemailer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { config } from "../config.js";
import { MailService } from "./mail.service.js";

type SentMail = {
  to: string;
  from: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
};

// makes a MailService that does not send real email
function setup() {
  const sendMail = vi.fn<(mail: SentMail) => Promise<object>>(async () => ({}));
  const verify = vi.fn<() => Promise<true>>(async () => true);
  const createTransport = vi
    .spyOn(nodemailer, "createTransport")
    .mockReturnValue({ sendMail: sendMail, verify: verify } as never);
  const service = new MailService();

  return {
    service: service,
    sendMail: sendMail,
    verify: verify,
    createTransport: createTransport,
  };
}

describe("mail service", () => {
  afterEach(() => vi.restoreAllMocks());

  it("sends the code to the person, from our address, with the code in the subject", async () => {
    const test = setup();

    await test.service.sendVerificationCode(
      "asha@example.com",
      "Asha",
      "123456",
    );

    const mail = test.sendMail.mock.calls[0][0];
    expect(mail.to).toBe("asha@example.com");
    expect(mail.from).toBe(config.MAIL_FROM);
    expect(mail.subject).toBe("123456 is your LearnLens verification code");
  });

  it("has the code, the 15 minutes and a way out in both the plain text and the HTML", async () => {
    const test = setup();

    await test.service.sendVerificationCode(
      "asha@example.com",
      "Asha",
      "654321",
    );

    const mail = test.sendMail.mock.calls[0][0];
    const bodies = [mail.text, mail.html];
    for (let i = 0; i < bodies.length; i++) {
      expect(bodies[i]).toContain("654321");
      expect(bodies[i]).toContain("15 minutes");
      expect(bodies[i]).toContain("ignore this email");
    }
    expect(mail.html).toContain("Hi Asha,");
  });

  it("never puts the name into the HTML as it is (it comes from the person who signed up)", async () => {
    const test = setup();

    await test.service.sendVerificationCode(
      "x@example.com",
      '<script>alert("hi")</script> & Co',
      "111111",
    );

    const mail = test.sendMail.mock.calls[0][0];
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain(
      "&lt;script&gt;alert(&quot;hi&quot;)&lt;/script&gt; &amp; Co",
    );
  });

  it("logs in to the mail service only when a user name is set, and encrypts from the start on port 465", () => {
    const test = setup();

    const options = test.createTransport.mock.calls[0][0] as Record<
      string,
      unknown
    >;

    expect(options.host).toBe(config.SMTP_HOST);
    expect(options.port).toBe(config.SMTP_PORT);
    expect(options.secure).toBe(config.SMTP_PORT === 465);
    // the tests have no SMTP_USER, so there is no login
    expect(options.auth).toBeUndefined();
  });

  it("passes on a failing mail service so the caller can answer 503", async () => {
    const test = setup();
    test.sendMail.mockRejectedValueOnce(new Error("connection refused"));

    const promise = test.service.sendVerificationCode(
      "a@example.com",
      "A",
      "000000",
    );

    await expect(promise).rejects.toThrow("connection refused");
  });

  it("keeps its connection open and gives up on a stuck one", () => {
    const test = setup();

    const options = test.createTransport.mock.calls[0][0] as Record<
      string,
      unknown
    >;

    expect(options.pool).toBe(true);
    expect(options.connectionTimeout).toBeGreaterThan(0);
    expect(options.socketTimeout).toBeGreaterThan(0);
  });

  it("opens the connection when the app starts, and a mail server that is down does not stop the app", async () => {
    const test = setup();
    test.service.onModuleInit();
    expect(test.verify).toHaveBeenCalledTimes(1);

    test.verify.mockRejectedValueOnce(new Error("connection refused"));
    test.service.onModuleInit();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  it("can not be answered to, and says it is an automatic message", async () => {
    const test = setup();

    await test.service.sendVerificationCode("a@example.com", "A", "123456");

    const mail = test.sendMail.mock.calls[0][0];
    // a reply goes to an address that does not exist
    expect(mail.replyTo).toBe(config.MAIL_REPLY_TO);
    expect(mail.replyTo).toContain(".invalid");
    expect(mail.replyTo).not.toContain(config.MAIL_FROM);
    expect(mail.text).toContain("replies are not read");
    expect(mail.html).toContain("replies are not read");
    expect(mail.headers["Auto-Submitted"]).toBe("auto-generated");
    expect(mail.html).not.toContain("display:none");
  });
});
