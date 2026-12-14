-- every existing account starts as a normal user
ALTER TABLE "User" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'user';
