-- Email verification at sign up.
ALTER TABLE "User"
  ADD COLUMN "emailKey" TEXT,
  ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "verifyCodeHash" TEXT,
  ADD COLUMN "verifyCodeExpires" TIMESTAMP(3),
  ADD COLUMN "verifyAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "verifyCodeSentAt" TIMESTAMP(3);

-- Everyone who already has an account counts as verified, so nobody is locked out.
UPDATE "User" SET "emailKey" = lower("email"), "emailVerifiedAt" = "createdAt";

ALTER TABLE "User" ALTER COLUMN "emailKey" SET NOT NULL;

CREATE UNIQUE INDEX "User_emailKey_key" ON "User"("emailKey");
CREATE INDEX "User_emailVerifiedAt_createdAt_idx" ON "User"("emailVerifiedAt", "createdAt");
