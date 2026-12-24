import { JwtService } from "@nestjs/jwt";

import { PrismaService } from "../src/common/prisma.service.js";
import { config } from "../src/config.js";
import { redis } from "../src/common/redis.js";
import {
  Client,
  createTestApp,
  fakeCaptcha,
  fakeMail,
  HUMAN,
  lastCode,
  newUser,
  resetData,
  sentMail,
  signUp,
} from "./helpers.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

let app: NestFastifyApplication;
let prisma: PrismaService;

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
  await resetData(prisma);
});
afterAll(async () => {
  await app.close();
});
// start every test with an empty mailbox
beforeEach(() => {
  sentMail.length = 0;
});

describe("sign up and log in", () => {
  it("registers, then the emailed code logs in with safe cookies, and logging in works again", async () => {
    const client = new Client(app);
    const res = await client.post("/api/auth/register", {
      captcha: HUMAN,
      name: "Asha",
      email: "Asha@Example.com",
      password: "a-good-password",
    });
    expect(res.statusCode).toBe(201);

    // nobody is logged in yet
    expect(res.json()).toEqual({
      email: "asha@example.com",
      needsVerification: true,
    });
    expect(res.headers["set-cookie"]).toBeUndefined();
    const me1 = await client.get("/api/auth/me");
    expect(me1.statusCode).toBe(401);

    // one email with a 6 digit code
    expect(sentMail).toHaveLength(1);
    expect(sentMail[0]).toMatchObject({ to: "asha@example.com", name: "Asha" });
    expect(sentMail[0].code).toMatch(/^\d{6}$/);

    const verified = await client.post("/api/auth/verify-email", {
      email: "ASHA@example.com",
      code: lastCode("asha@example.com"),
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toEqual({
      id: expect.any(String),
      name: "Asha",
      email: "asha@example.com",
      role: "user",
    });
    expect(verified.json()).not.toHaveProperty("passwordHash");

    const cookies = verified.headers["set-cookie"] as string[];
    const access = cookies.find((c) => c.startsWith("access_token="));
    const refresh = cookies.find((c) => c.startsWith("refresh_token="));
    expect(access).toMatch(/HttpOnly/i);
    expect(access).toMatch(/SameSite=Lax/i);
    // the refresh cookie only goes to the auth routes
    expect(refresh).toMatch(/Path=\/api\/auth/i);

    const me2 = await client.get("/api/auth/me");
    expect(me2.json().name).toBe("Asha");

    await client.post("/api/auth/logout");
    const me3 = await client.get("/api/auth/me");
    expect(me3.statusCode).toBe(401);

    const login = await client.post("/api/auth/login", {
      captcha: HUMAN,
      email: "ASHA@example.com",
      password: "a-good-password",
    });
    expect(login.statusCode).toBe(200);
    const me4 = await client.get("/api/auth/me");
    expect(me4.statusCode).toBe(200);
  });

  it("stores only a hash of the password", async () => {
    const { email } = await newUser(app);
    const row = await prisma.user.findUnique({ where: { email: email } });
    expect(row!.passwordHash).not.toContain("a-good-password");
    expect(row!.passwordHash.length).toBeGreaterThan(40);
  });

  it("refuses a duplicate email (any letter case) with 409", async () => {
    const { email } = await newUser(app);
    const res = await new Client(app).post("/api/auth/register", {
      captcha: HUMAN,
      name: "Copy",
      email: email.toUpperCase(),
      password: "another-password",
    });
    expect(res.statusCode).toBe(409);
  });

  it.each([
    [
      { name: "A", email: "a@example.com", password: "a-good-password" },
      "name too short",
    ],
    [
      { name: "Asha", email: "not-an-email", password: "a-good-password" },
      "bad email",
    ],
    [
      { name: "Asha", email: "a@example.com", password: "short" },
      "password too short",
    ],
    [
      { name: "Asha", email: "a@example.com", password: "x".repeat(200) },
      "password too long",
    ],
    [{ name: "Asha", email: "a@example.com" }, "password missing"],
    [
      {
        name: "<script>alert(1)</script>".repeat(10),
        email: "a@example.com",
        password: "a-good-password",
      },
      "name too long",
    ],
  ])("rejects a bad sign up body (%s)", async (body, _reason) => {
    const data: Record<string, string> = { captcha: HUMAN };
    for (const key of Object.keys(body)) {
      data[key] = (body as Record<string, string>)[key];
    }

    const res = await new Client(app).post("/api/auth/register", data);
    expect(res.statusCode).toBe(400);
  });

  it("ignores extra fields like id or role (no mass assignment)", async () => {
    const client = new Client(app);
    const res = await client.post("/api/auth/register", {
      captcha: HUMAN,
      name: "Sneaky",
      email: "sneaky@example.com",
      password: "a-good-password",
      id: "00000000-0000-0000-0000-000000000000",
      role: "admin",
    });
    expect(res.statusCode).toBe(201);

    await client.post("/api/auth/verify-email", {
      email: "sneaky@example.com",
      code: lastCode("sneaky@example.com"),
    });
    const meRes = await client.get("/api/auth/me");
    const me = meRes.json();
    expect(me.id).not.toBe("00000000-0000-0000-0000-000000000000");
    expect(me.role).toBe("user");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const { email } = await newUser(app);
    const wrong = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "wrong-password",
    });
    const unknown = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: "nobody@example.com",
      password: "wrong-password",
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().message).toBe(unknown.json().message);
  });

  it("treats SQL-looking input as plain text", async () => {
    const res = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: "x@example.com' OR '1'='1",
      password: "' OR 1=1 --",
    });
    expect([400, 401]).toContain(res.statusCode);
    // tables are still there
    expect(await prisma.user.count()).toBeGreaterThan(0);
  });
});

describe("email check at sign up (stops scripts making fake accounts)", () => {
  function register(
    client: Client,
    email: string,
    extra?: Record<string, unknown>,
  ) {
    const data: Record<string, unknown> = {
      captcha: HUMAN,
      name: "Asha",
      email: email,
      password: "a-good-password",
    };
    if (extra) {
      for (const key of Object.keys(extra)) {
        data[key] = extra[key];
      }
    }
    return client.post("/api/auth/register", data);
  }

  // makes the "wait a minute for the next code" time pass
  async function letAMinutePass(email: string) {
    await prisma.user.update({
      where: { email: email },
      data: { verifyCodeSentAt: new Date(Date.now() - 61000) },
    });
  }

  it("an account waiting for its code can't log in or use anything", async () => {
    const client = new Client(app);
    await register(client, "waiting@example.com");

    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);
    const videos = await client.get("/api/videos");
    expect(videos.statusCode).toBe(401);
    const refresh = await client.post("/api/auth/refresh");
    expect(refresh.statusCode).toBe(401);

    // right password: told to verify
    const login = await client.post("/api/auth/login", {
      captcha: HUMAN,
      email: "waiting@example.com",
      password: "a-good-password",
    });
    expect(login.statusCode).toBe(403);
    expect(login.json().message).toMatch(/verify your email/i);

    // wrong password: nothing is revealed about the account
    const wrong = await client.post("/api/auth/login", {
      captcha: HUMAN,
      email: "waiting@example.com",
      password: "wrong-password",
    });
    expect(wrong.statusCode).toBe(401);
  });

  it("even a token made by hand for an unverified account is refused", async () => {
    const client = new Client(app);
    await register(client, "nocheat@example.com");
    const row = await prisma.user.findUnique({
      where: { email: "nocheat@example.com" },
    });

    const jwt = new JwtService({ secret: config.JWT_SECRET });
    const token = await jwt.signAsync({ sub: row!.id, type: "access" });
    client.cookies.set("access_token", token);

    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);
  });

  it("stores only a hash of the code, and a wrong code is refused", async () => {
    const client = new Client(app);
    await register(client, "hash@example.com");
    const code = lastCode("hash@example.com");
    const row = await prisma.user.findUnique({
      where: { email: "hash@example.com" },
    });
    expect(row!.verifyCodeHash).not.toContain(code);
    expect(row!.emailVerifiedAt).toBeNull();

    let badCode = "000000";
    if (code === "000000") {
      badCode = "111111";
    }
    const wrong = await client.post("/api/auth/verify-email", {
      email: "hash@example.com",
      code: badCode,
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().message).toMatch(/wrong code/i);

    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);
  });

  it("only 6 digits are accepted, and nothing else in the body", async () => {
    const client = new Client(app);
    const badCodes = ["12345", "1234567", "abcdef", "12 345", ""];
    for (const code of badCodes) {
      const res = await client.post("/api/auth/verify-email", {
        email: "x@example.com",
        code: code,
      });
      expect(res.statusCode).toBe(400);
    }

    const extra = await client.post("/api/auth/verify-email", {
      email: "x@example.com",
      code: "123456",
      role: "admin",
    });
    expect(extra.statusCode).toBe(400);
  });

  it("5 wrong guesses lock the code, even the right one then fails; a new code fixes it", async () => {
    const client = new Client(app);
    await register(client, "guess@example.com");
    const firstCode = lastCode("guess@example.com");
    let wrongCode = "000000";
    if (firstCode === "000000") {
      wrongCode = "111111";
    }

    for (let i = 0; i < 5; i++) {
      const res = await client.post("/api/auth/verify-email", {
        email: "guess@example.com",
        code: wrongCode,
      });
      expect(res.statusCode).toBe(400);
    }

    const locked = await client.post("/api/auth/verify-email", {
      email: "guess@example.com",
      code: firstCode,
    });
    expect(locked.statusCode).toBe(400);
    expect(locked.json().message).toMatch(/too many wrong tries/i);

    await letAMinutePass("guess@example.com");
    await client.post("/api/auth/resend-code", { email: "guess@example.com" });
    expect(sentMail).toHaveLength(2);

    const ok = await client.post("/api/auth/verify-email", {
      email: "guess@example.com",
      code: lastCode("guess@example.com"),
    });
    expect(ok.statusCode).toBe(200);
  });

  it("a code stops working after 15 minutes", async () => {
    const client = new Client(app);
    await register(client, "late@example.com");
    await prisma.user.update({
      where: { email: "late@example.com" },
      data: { verifyCodeExpires: new Date(Date.now() - 1000) },
    });

    const res = await client.post("/api/auth/verify-email", {
      email: "late@example.com",
      code: lastCode("late@example.com"),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/expired/i);
  });

  it("a new code is sent only after a minute, and the old code stops working", async () => {
    const client = new Client(app);
    await register(client, "resend@example.com");
    const oldCode = lastCode("resend@example.com");

    // too soon: answered normally, but no second email
    const soon = await client.post("/api/auth/resend-code", {
      email: "resend@example.com",
    });
    expect(soon.statusCode).toBe(200);
    expect(sentMail).toHaveLength(1);

    await letAMinutePass("resend@example.com");
    await client.post("/api/auth/resend-code", { email: "resend@example.com" });
    expect(sentMail).toHaveLength(2);

    const newCode = lastCode("resend@example.com");
    if (newCode !== oldCode) {
      const old = await client.post("/api/auth/verify-email", {
        email: "resend@example.com",
        code: oldCode,
      });
      expect(old.statusCode).toBe(400);
    }

    const res = await client.post("/api/auth/verify-email", {
      email: "resend@example.com",
      code: newCode,
    });
    expect(res.statusCode).toBe(200);
  });

  it("at most 5 emails an hour for one account", async () => {
    const client = new Client(app);
    await register(client, "hourly@example.com");
    const row = await prisma.user.findUnique({
      where: { email: "hourly@example.com" },
    });
    await redis.set("verify-sends:" + row!.id, "5");
    await letAMinutePass("hourly@example.com");

    await client.post("/api/auth/resend-code", { email: "hourly@example.com" });
    // no sixth email
    expect(sentMail).toHaveLength(1);
  });

  it("resend gives the same answer for an unknown email, a waiting one and a verified one", async () => {
    const { email } = await newUser(app);
    const client = new Client(app);
    await register(client, "pending@example.com");

    const emails = ["nobody@example.com", "pending@example.com", email];
    const unique: string[] = [];
    for (const asked of emails) {
      const res = await client.post("/api/auth/resend-code", { email: asked });
      const text = JSON.stringify([res.statusCode, res.body]);
      if (!unique.includes(text)) {
        unique.push(text);
      }
    }
    expect(unique.length).toBe(1);
  });

  it("temporary email services are refused", async () => {
    const emails = ["x@mailinator.com", "x@YOPMAIL.com", "x@guerrillamail.com"];
    for (const email of emails) {
      const res = await register(new Client(app), email);
      expect(res.statusCode).toBe(400);
      expect(res.json().message).toMatch(/real email address/i);
    }
    expect(sentMail).toHaveLength(0);
  });

  it("+tags and Gmail dots don't make new accounts: one inbox is one account", async () => {
    await signUp(new Client(app), "real.person@gmail.com");

    const aliases = [
      "realperson@gmail.com",
      "r.e.a.l.person+one@gmail.com",
      "realperson+two@googlemail.com",
      "REALPERSON@GMAIL.COM",
    ];
    for (const alias of aliases) {
      const res = await register(new Client(app), alias);
      expect(res.statusCode).toBe(409);
    }

    // for other providers the part after + is a label too
    await signUp(new Client(app), "teacher@school.example");
    const plus = await register(new Client(app), "teacher+x@school.example");
    expect(plus.statusCode).toBe(409);

    // but dots count outside Gmail
    const dots = await register(new Client(app), "tea.cher@school.example");
    expect(dots.statusCode).toBe(201);
  });

  it("someone who never finished signing up can try again, and the new details win", async () => {
    const first = new Client(app);
    await register(first, "again@example.com", {
      name: "Old Name",
      password: "old-password-1",
    });
    await register(new Client(app), "again@example.com", {
      name: "New Name",
      password: "new-password-2",
    });
    const count = await prisma.user.count({
      where: { email: "again@example.com" },
    });
    expect(count).toBe(1);

    // the first code is still valid (no new email within a minute)
    const verified = await first.post("/api/auth/verify-email", {
      email: "again@example.com",
      code: lastCode("again@example.com"),
    });
    expect(verified.json().name).toBe("New Name");

    const oldLogin = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: "again@example.com",
      password: "old-password-1",
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: "again@example.com",
      password: "new-password-2",
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it("accounts that never typed their code are deleted after 24 hours", async () => {
    await register(new Client(app), "forgotten@example.com");
    await prisma.user.update({
      where: { email: "forgotten@example.com" },
      data: { createdAt: new Date(Date.now() - 25 * 3600000) },
    });
    // verified accounts are never touched
    const { email: keep } = await newUser(app);
    // the next sign up cleans up
    await register(new Client(app), "someone-else@example.com");

    const gone = await prisma.user.findUnique({
      where: { email: "forgotten@example.com" },
    });
    expect(gone).toBeNull();
    const kept = await prisma.user.findUnique({ where: { email: keep } });
    expect(kept).not.toBeNull();

    // the email is free again
    const again = await register(new Client(app), "forgotten@example.com");
    expect(again.statusCode).toBe(201);
  });

  it("limits the accounts one address can make in a day", async () => {
    const client = new Client(app);
    const today = new Date().toISOString().slice(0, 10);
    await redis.set(
      "register-ip:" + client.ip + ":" + today,
      String(config.REGISTRATIONS_PER_IP_PER_DAY),
    );

    const res = await register(client, "toomany@example.com");
    expect(res.statusCode).toBe(429);
    expect(res.json().message).toMatch(/tomorrow/i);
    const row = await prisma.user.findUnique({
      where: { email: "toomany@example.com" },
    });
    expect(row).toBeNull();

    // another address is not affected
    const other = await register(new Client(app), "fine@example.com");
    expect(other.statusCode).toBe(201);
  });

  it("the sign up answers at once, even when the mail server is slow", async () => {
    fakeMail.sendVerificationCode.mockImplementationOnce(function () {
      return new Promise(function (resolve) {
        setTimeout(resolve, 1500);
      });
    });

    const start = Date.now();
    const res = await register(new Client(app), "mail-slow@example.com");

    expect(res.statusCode).toBe(201);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("an email that fails is sent again by itself", async () => {
    fakeMail.sendVerificationCode.mockRejectedValueOnce(new Error("SMTP down"));

    const res = await register(new Client(app), "mail-retry@example.com");
    expect(res.statusCode).toBe(201);

    // the second try comes after about 2 seconds
    await vi.waitFor(
      function () {
        expect(
          sentMail.filter((m) => m.to === "mail-retry@example.com"),
        ).toHaveLength(1);
      },
      { timeout: 6000, interval: 200 },
    );
  });

  it("when every try fails, a new code can be asked for at once", async () => {
    fakeMail.sendVerificationCode.mockRejectedValueOnce(new Error("SMTP down"));
    fakeMail.sendVerificationCode.mockRejectedValueOnce(new Error("SMTP down"));
    fakeMail.sendVerificationCode.mockRejectedValueOnce(new Error("SMTP down"));

    const client = new Client(app);
    const res = await register(client, "mail-down@example.com");
    expect(res.statusCode).toBe(201);

    // after the last try the account is free for a new code
    await vi.waitFor(
      async function () {
        const user = await prisma.user.findUnique({
          where: { email: "mail-down@example.com" },
        });
        expect(user!.verifyCodeSentAt).toBe(null);
      },
      { timeout: 10000, interval: 300 },
    );

    const again = await client.post("/api/auth/resend-code", {
      email: "mail-down@example.com",
    });
    expect(again.statusCode).toBe(200);
    expect(
      sentMail.filter((m) => m.to === "mail-down@example.com"),
    ).toHaveLength(1);
  });

  it("blocks more than 10 code tries a minute from one address", async () => {
    const bot = new Client(app);
    const codes = [];
    for (let i = 0; i < 12; i++) {
      const res = await bot.post("/api/auth/verify-email", {
        email: "guess" + i + "@example.com",
        code: "123456",
      });
      codes.push(res.statusCode);
    }
    expect(codes[9]).toBe(400);
    expect(codes[11]).toBe(429);
  });
});

describe('"I\'m not a robot" box at sign up', () => {
  function makeBody(email: string, captcha?: string) {
    const data: Record<string, string> = {
      name: "Asha",
      email: email,
      password: "a-good-password",
    };
    if (captcha !== undefined) {
      data.captcha = captcha;
    }
    return data;
  }

  it("a sign up without the tick is refused, and nothing is created or emailed", async () => {
    const res = await new Client(app).post(
      "/api/auth/register",
      makeBody("nobox@example.com"),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/security check/i);

    const row = await prisma.user.findUnique({
      where: { email: "nobox@example.com" },
    });
    expect(row).toBeNull();
    expect(sentMail).toHaveLength(0);
  });

  it("an answer Google doesn't accept (a made-up token) is refused", async () => {
    const res = await new Client(app).post(
      "/api/auth/register",
      makeBody("fake@example.com", "made-up-token-from-a-script"),
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/security check/i);
    expect(sentMail).toHaveLength(0);
  });

  it("a real tick is checked together with the visitor's address", async () => {
    const client = new Client(app);
    await client.post(
      "/api/auth/register",
      makeBody("tick@example.com", HUMAN),
    );
    expect(fakeCaptcha.verify).toHaveBeenCalledWith(HUMAN, client.ip);
  });

  it("is checked first: a bot's tries don't use up the daily limit of the address", async () => {
    const bot = new Client(app);
    for (let i = 0; i < 3; i++) {
      await bot.post(
        "/api/auth/register",
        makeBody("bot" + i + "@example.com"),
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const count = await redis.get("register-ip:" + bot.ip + ":" + today);
    expect(count).toBeNull();
  });

  it("when Google can't be reached the answer is 503, not a free pass", async () => {
    const { ServiceUnavailableException } = await import("@nestjs/common");
    fakeCaptcha.verify.mockRejectedValueOnce(
      new ServiceUnavailableException("We couldn't check that you are human"),
    );

    const res = await new Client(app).post(
      "/api/auth/register",
      makeBody("down@example.com", HUMAN),
    );
    expect(res.statusCode).toBe(503);

    const row = await prisma.user.findUnique({
      where: { email: "down@example.com" },
    });
    expect(row).toBeNull();
  });

  it("the page can ask for the public key without logging in; the secret key is never sent", async () => {
    const res = await new Client(app).get("/api/auth/captcha");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ siteKey: config.TURNSTILE_SITE_KEY });
    expect(res.body).not.toContain(config.TURNSTILE_SECRET_KEY);
  });

  it("verify and resend don't ask for the tick (they need a code or change nothing)", async () => {
    const { email } = await newUser(app);
    const resend = await new Client(app).post("/api/auth/resend-code", {
      email: email,
    });
    expect(resend.statusCode).toBe(200);
  });

  it("log in needs the tick too: without it the right password is refused", async () => {
    const { email } = await newUser(app);

    const noTick = await new Client(app).post("/api/auth/login", {
      email: email,
      password: "a-good-password",
    });
    expect(noTick.statusCode).toBe(400);
    expect(noTick.json().message).toMatch(/security check/i);

    const madeUp = await new Client(app).post("/api/auth/login", {
      captcha: "made-up-token-from-a-script",
      email: email,
      password: "a-good-password",
    });
    expect(madeUp.statusCode).toBe(400);

    const ok = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "a-good-password",
    });
    expect(ok.statusCode).toBe(200);
  });

  it("a bot's log in tries without the tick don't count as wrong passwords, so they can't lock an account", async () => {
    const { email } = await newUser(app);
    for (let i = 0; i < config.LOGIN_FAILS_BEFORE_LOCK + 2; i++) {
      // no tick here
      await new Client(app).post("/api/auth/login", {
        email: email,
        password: "wrong-password",
      });
    }
    expect(await redis.get("login-fail:" + email)).toBeNull();

    const ok = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "a-good-password",
    });
    // not locked
    expect(ok.statusCode).toBe(200);
  });

  it("a wrong password with a real tick is still 401, and the tick is checked with the visitor's address", async () => {
    const { email } = await newUser(app);
    const client = new Client(app);
    const wrong = await client.post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "wrong-password",
    });
    expect(wrong.statusCode).toBe(401);
    expect(fakeCaptcha.verify).toHaveBeenLastCalledWith(HUMAN, client.ip);
  });
});

describe("who is logged in (the pages ask this, and a visitor must not get a 401)", () => {
  it("a visitor gets a normal answer with nobody in it, and no cookies", async () => {
    const res = await new Client(app).get("/api/auth/session");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: null });
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("a logged in user is named, without the password hash", async () => {
    const { client, id } = await newUser(app, "Named User");
    const res = await client.get("/api/auth/session");
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({
      id: id,
      name: "Named User",
      role: "user",
    });
    expect(res.body).not.toContain("passwordHash");
    // nothing to renew
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("an old access token with a good refresh token renews the login by itself", async () => {
    const { client, id } = await newUser(app);
    const jwt = new JwtService({ secret: config.JWT_SECRET });
    const oldToken = await jwt.signAsync(
      { sub: id, type: "access" },
      { expiresIn: -10 },
    );
    client.cookies.set("access_token", oldToken);

    const res = await client.get("/api/auth/session");
    expect(res.statusCode).toBe(200);
    expect(res.json().user.id).toBe(id);

    const cookies = res.headers["set-cookie"] as string[];
    expect(cookies.some((c) => c.startsWith("access_token="))).toBe(true);
    expect(cookies.some((c) => c.startsWith("refresh_token="))).toBe(true);

    // the new cookie works
    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(200);
  });

  it("bad tokens give { user: null } and still no error, never a way in", async () => {
    const { client, id } = await newUser(app);
    const jwt = new JwtService({ secret: config.JWT_SECRET });
    const otherJwt = new JwtService({
      secret: "some-other-secret-that-is-also-long-enough-123",
    });

    // rubbish
    client.cookies.set("access_token", "not-a-token");
    client.cookies.set("refresh_token", "also-not-a-token");
    const res1 = await client.get("/api/auth/session");
    expect(res1.json()).toEqual({ user: null });

    // signed with another secret
    const fakeAccess = await otherJwt.signAsync({ sub: id, type: "access" });
    const fakeRefresh = await otherJwt.signAsync({ sub: id, type: "refresh" });
    client.cookies.set("access_token", fakeAccess);
    client.cookies.set("refresh_token", fakeRefresh);
    const res2 = await client.get("/api/auth/session");
    expect(res2.json()).toEqual({ user: null });

    // a refresh token can't be used as an access token, and the other way round
    const refresh = await jwt.signAsync({ sub: id, type: "refresh" });
    const access = await jwt.signAsync({ sub: id, type: "access" });
    client.cookies.set("access_token", refresh);
    client.cookies.delete("refresh_token");
    const res3 = await client.get("/api/auth/session");
    expect(res3.json()).toEqual({ user: null });

    client.cookies.delete("access_token");
    client.cookies.set("refresh_token", access);
    const res4 = await client.get("/api/auth/session");
    expect(res4.json()).toEqual({ user: null });
  });

  it("an account that never confirmed its email is nobody here either", async () => {
    const client = new Client(app);
    await client.post("/api/auth/register", {
      captcha: HUMAN,
      name: "Waiting",
      email: "session-waiting@example.com",
      password: "a-good-password",
    });
    const row = await prisma.user.findUnique({
      where: { email: "session-waiting@example.com" },
    });

    const jwt = new JwtService({ secret: config.JWT_SECRET });
    const token = await jwt.signAsync({ sub: row!.id, type: "access" });
    client.cookies.set("access_token", token);

    const res = await client.get("/api/auth/session");
    expect(res.json()).toEqual({ user: null });
  });

  it("says whether the sign up emails only go to the local mail catcher", async () => {
    const res = await new Client(app).get("/api/auth/mail-mode");
    expect(res.statusCode).toBe(200);
    // the tests use the local address, no real mail service
    expect(res.json()).toEqual({ caught: true });
  });
});

describe("tokens", () => {
  it("refresh gives a new access token; no refresh cookie is a 401", async () => {
    const { client } = await newUser(app);
    client.cookies.delete("access_token");
    const me1 = await client.get("/api/auth/me");
    expect(me1.statusCode).toBe(401);

    const refresh = await client.post("/api/auth/refresh");
    expect(refresh.statusCode).toBe(200);
    const me2 = await client.get("/api/auth/me");
    expect(me2.statusCode).toBe(200);

    const guest = new Client(app);
    const guestRefresh = await guest.post("/api/auth/refresh");
    expect(guestRefresh.statusCode).toBe(401);
  });

  it("refuses a changed (forged) token", async () => {
    const { client } = await newUser(app);
    const token = client.cookies.get("access_token");
    const parts = token!.split(".");
    const head = parts[0];
    const body = parts[1];
    const sig = parts[2];

    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    payload.sub = "00000000-0000-0000-0000-000000000000";
    const newBody = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const forged = head + "." + newBody + "." + sig;
    client.cookies.set("access_token", forged);

    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);
  });

  it("refuses an unsigned token (alg none)", async () => {
    const { client, id } = await newUser(app);
    const head = Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" }),
    ).toString("base64url");
    const body = Buffer.from(
      JSON.stringify({ sub: id, type: "access" }),
    ).toString("base64url");
    client.cookies.set("access_token", head + "." + body + ".");

    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);
  });

  it("refuses a token signed with another secret, an expired token, and a refresh token used as access", async () => {
    const { client, id } = await newUser(app);
    const realRefresh = client.cookies.get("refresh_token");

    const otherJwt = new JwtService({
      secret: "some-other-secret-that-is-also-long-enough-123",
    });
    const otherToken = await otherJwt.signAsync({ sub: id, type: "access" });
    client.cookies.set("access_token", otherToken);
    const res1 = await client.get("/api/auth/me");
    expect(res1.statusCode).toBe(401);

    const jwt = new JwtService({ secret: config.JWT_SECRET });
    const oldToken = await jwt.signAsync(
      { sub: id, type: "access" },
      { expiresIn: -10 },
    );
    client.cookies.set("access_token", oldToken);
    const res2 = await client.get("/api/auth/me");
    expect(res2.statusCode).toBe(401);

    client.cookies.set("access_token", realRefresh!);
    const res3 = await client.get("/api/auth/me");
    expect(res3.statusCode).toBe(401);
  });

  it("works with an Authorization: Bearer header too (for mobile apps)", async () => {
    const { client } = await newUser(app);
    const token = client.cookies.get("access_token");

    const bare = new Client(app);
    const res = await bare.get("/api/auth/me", {
      authorization: "Bearer " + token,
    });
    expect(res.statusCode).toBe(200);
  });

  it("a deleted account loses access at once", async () => {
    const { client, id } = await newUser(app);
    await prisma.user.delete({ where: { id: id } });

    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);
    const refresh = await client.post("/api/auth/refresh");
    expect(refresh.statusCode).toBe(401);
  });
});

describe("password guessing", () => {
  it("blocks more than 10 logins a minute from one address", async () => {
    const attacker = new Client(app);
    const codes = [];
    for (let i = 0; i < 12; i++) {
      const res = await attacker.post("/api/auth/login", {
        captcha: HUMAN,
        email: "guess" + i + "@example.com",
        password: "wrong-password",
      });
      codes.push(res.statusCode);
    }

    let firstTenAre401 = true;
    for (let i = 0; i < 10; i++) {
      if (codes[i] !== 401) {
        firstTenAre401 = false;
      }
    }
    expect(firstTenAre401).toBe(true);
    expect(codes[11]).toBe(429);
  });

  it("locks an account after too many wrong passwords, even from many addresses", async () => {
    const { email } = await newUser(app);
    for (let i = 0; i < config.LOGIN_FAILS_BEFORE_LOCK; i++) {
      // a new address each time
      await new Client(app).post("/api/auth/login", {
        captcha: HUMAN,
        email: email,
        password: "wrong-password",
      });
    }

    const right = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "a-good-password",
    });
    // even the right password has to wait 15 minutes
    expect(right.statusCode).toBe(429);
  });

  it("a successful login resets the failure count", async () => {
    const { email } = await newUser(app);
    for (let i = 0; i < config.LOGIN_FAILS_BEFORE_LOCK - 1; i++) {
      await new Client(app).post("/api/auth/login", {
        captcha: HUMAN,
        email: email,
        password: "wrong-password",
      });
    }

    const good = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "a-good-password",
    });
    expect(good.statusCode).toBe(200);

    const wrong = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "wrong-password",
    });
    // not locked
    expect(wrong.statusCode).toBe(401);
  });

  it("blocks more than 5 sign ups a minute from one address", async () => {
    const bot = new Client(app);
    const codes = [];
    for (let i = 0; i < 6; i++) {
      const res = await bot.post("/api/auth/register", {
        captcha: HUMAN,
        name: "Bot",
        email: "bot" + i + "-" + Date.now() + "@example.com",
        password: "a-good-password",
      });
      codes.push(res.statusCode);
    }

    let firstFiveAre201 = true;
    for (let i = 0; i < 5; i++) {
      if (codes[i] !== 201) {
        firstFiveAre201 = false;
      }
    }
    expect(firstFiveAre201).toBe(true);
    expect(codes[5]).toBe(429);
  });
});

describe("several accounts on one device", () => {
  function loginAs(client: Client, email: string) {
    return client.post("/api/auth/login", {
      email: email,
      password: "a-good-password",
      captcha: HUMAN,
    });
  }

  function ids(res: { json(): { accounts: { id: string }[] } }) {
    const list = [];
    for (const account of res.json().accounts) {
      list.push(account.id);
    }
    return list;
  }

  it("a visitor has no accounts, and a made-up cookie gives nothing either", async () => {
    const client = new Client(app);
    const first = await client.get("/api/auth/accounts");
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ accounts: [] });

    client.cookies.set("accounts", "this-is-not-valid");
    const second = await client.get("/api/auth/accounts");
    expect(second.json()).toEqual({ accounts: [] });
  });

  it("logging in to a second account keeps the first one in the list", async () => {
    const first = await newUser(app, "First One");
    const second = await newUser(app, "Second One");

    const login = await loginAs(first.client, second.email);
    expect(login.statusCode).toBe(200);

    // the new account is the one in use
    const me = await first.client.get("/api/auth/me");
    expect(me.json().id).toBe(second.id);

    const list = await first.client.get("/api/auth/accounts");
    expect(ids(list)).toEqual([second.id, first.id]);
    expect(list.body).not.toContain("passwordHash");
  });

  it("switching changes the account in use, and both stay in the list", async () => {
    const first = await newUser(app, "First One");
    const second = await newUser(app, "Second One");
    await loginAs(first.client, second.email);

    const switched = await first.client.post("/api/auth/switch", {
      id: first.id,
    });
    expect(switched.statusCode).toBe(200);
    expect(switched.json().id).toBe(first.id);

    const me = await first.client.get("/api/auth/me");
    expect(me.json().id).toBe(first.id);

    const list = await first.client.get("/api/auth/accounts");
    expect(ids(list)).toEqual([first.id, second.id]);
  });

  it("an account that is not logged in on this device can not be switched to", async () => {
    const mine = await newUser(app, "Mine");
    const stranger = await newUser(app, "Stranger");

    const res = await mine.client.post("/api/auth/switch", { id: stranger.id });
    expect(res.statusCode).toBe(401);

    // still logged in as before
    const me = await mine.client.get("/api/auth/me");
    expect(me.json().id).toBe(mine.id);
  });

  it("a made-up id or extra fields in a switch are refused", async () => {
    const mine = await newUser(app, "Mine");

    const fake = await mine.client.post("/api/auth/switch", { id: "nobody" });
    expect(fake.statusCode).toBe(401);

    const extra = await mine.client.post("/api/auth/switch", {
      id: mine.id,
      role: "admin",
    });
    expect(extra.statusCode).toBe(400);
  });

  it("logging out changes to the other account, and logging out the last one logs out", async () => {
    const first = await newUser(app, "First One");
    const second = await newUser(app, "Second One");
    await loginAs(first.client, second.email);

    const out1 = await first.client.post("/api/auth/logout", {});
    expect(out1.statusCode).toBe(200);
    expect(out1.json().user.id).toBe(first.id);

    const me = await first.client.get("/api/auth/me");
    expect(me.json().id).toBe(first.id);
    const list = await first.client.get("/api/auth/accounts");
    expect(ids(list)).toEqual([first.id]);

    const out2 = await first.client.post("/api/auth/logout", {});
    expect(out2.json().user).toBe(null);
    expect((await first.client.get("/api/auth/me")).statusCode).toBe(401);
    const empty = await first.client.get("/api/auth/accounts");
    expect(empty.json()).toEqual({ accounts: [] });
  });

  it("logging out of everything clears every account on the device at once", async () => {
    const first = await newUser(app, "First One");
    const second = await newUser(app, "Second One");
    await loginAs(first.client, second.email);

    const res = await first.client.post("/api/auth/logout-all", {});
    expect(res.statusCode).toBe(200);

    expect((await first.client.get("/api/auth/me")).statusCode).toBe(401);
    const list = await first.client.get("/api/auth/accounts");
    expect(list.json()).toEqual({ accounts: [] });
  });

  it("logging out of everything also works when the login already ran out", async () => {
    const res = await new Client(app).post("/api/auth/logout-all", {});
    expect(res.statusCode).toBe(200);
  });

  it("keeps at most 5 accounts, the oldest one is dropped", async () => {
    const users = [];
    for (let i = 0; i < 6; i++) {
      users.push(await newUser(app, "User " + i));
    }

    const client = users[0].client;
    for (let i = 1; i < 6; i++) {
      await loginAs(client, users[i].email);
    }

    const list = await client.get("/api/auth/accounts");
    expect(ids(list)).toHaveLength(5);
    expect(ids(list)).not.toContain(users[0].id);
    expect(ids(list)[0]).toBe(users[5].id);
  });

  it("a deleted account disappears from the list and can not be switched to", async () => {
    const first = await newUser(app, "First One");
    const second = await newUser(app, "Second One");
    await loginAs(first.client, second.email);

    await prisma.user.delete({ where: { id: first.id } });

    const list = await first.client.get("/api/auth/accounts");
    expect(ids(list)).toEqual([second.id]);

    const res = await first.client.post("/api/auth/switch", { id: first.id });
    expect(res.statusCode).toBe(401);
  });
});
