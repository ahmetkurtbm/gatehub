-- Giriş sayfasının siteye özel arka plan resmi. Resim büyük olduğu için sürümü ayrı tutulur;
-- yoksa site her okunduğunda bütün resim okunurdu.
ALTER TABLE "site" ADD COLUMN "background" BYTEA, ADD COLUMN "backgroundType" TEXT, ADD COLUMN "backgroundVersion" TEXT;
