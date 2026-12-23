-- Bağlı siteler: her sitenin görünümü, kimlerin girebileceği ve üyeleri.
-- "site" satırı olmayan uygulamalar (ör. monitor) eskisi gibi çalışır.
CREATE TABLE "site" (
  "id" TEXT PRIMARY KEY,
  -- Site dururken bağlantısı silinemez.
  "clientId" TEXT NOT NULL UNIQUE REFERENCES "oauthClient"("clientId"),
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "color" TEXT,
  "logo" BYTEA,
  "logoType" TEXT,
  "open" BOOLEAN NOT NULL DEFAULT true,
  "membership" TEXT NOT NULL CHECK ("membership" IN ('open', 'invite')),
  "publicPaths" TEXT NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);

-- Davetli kişinin henüz hesabı olmayabilir; bu yüzden kişi e-postasıyla tutulur (küçük harf).
CREATE TABLE "siteMember" (
  "siteId" TEXT NOT NULL REFERENCES "site"("id") ON DELETE CASCADE,
  "email" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'user' CHECK ("role" IN ('user', 'admin')),
  "blocked" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "joinedAt" TIMESTAMPTZ(3),
  PRIMARY KEY ("siteId", "email")
);
CREATE INDEX "siteMember_email_idx" ON "siteMember"("email");
