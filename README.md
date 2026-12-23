# auth

auth (eski adıyla GateHub), birden fazla uygulama için merkezi kimlik doğrulama ve SSO altyapısıdır. Kullanıcılar burada oturum açar, bağlı uygulamalar auth üzerinden OAuth 2.1 / OpenID Connect ile giriş yapar. Örnek istemci: [monitor](https://github.com/ahmetkurtbm/monitor).

![Giriş ekranı](docs/screenshots/ekran.png)

## Özellikler

- **Merkezi oturum açma** — tek kullanıcı hesabı, birden fazla uygulamada tek giriş
- **Siteler** — her müşteri sitesinin adı, logosu, rengi, üyeleri ve yöneticisi tek sayfadan yönetilir
- **OAuth istemci yönetimi** — her uygulama için kayıtlı client_id / client_secret (secret veritabanında hash'lenmiş şekilde saklanır)
- **Consent ekranı** — kullanıcıya hangi uygulamanın hangi bilgilere erişeceğini gösteren onay adımı
- **OIDC uyumlu callback akışı** — bağlı uygulamalar standart `/api/auth/callback/<sağlayıcı>` yoluyla oturum bilgisini alır
- **Hesap güvenliği** — iki adımlı doğrulama, son 5 parolanın tekrar kullanılamaması, yeni cihaz uyarısı, oturum yönetimi, hız sınırı
- **Yönetim** — kullanıcı ve uygulama engelleme, aranabilir güvenlik kayıtları (audit log)

## Siteler

Her müşteri sitesi kendi gate'iyle çalışır, hepsi buradaki **Siteler** sayfasından yönetilir (yalnızca auth yöneticisi görür).

- **Yeni site:** Siteler → Yeni site. Çıkan Client ID ve secret o sitenin gate projesine yazılır. Var olan bir uygulama da siteye bağlanabilir.
- **Görünüm:** Giriş sayfası ve e-postalar sitenin adını, logosunu ve rengini kullanır. Giriş sayfasının arka plan resmi de siteye özeldir.
- **Üyelik:** "Herkes üye olabilir" ya da "Yalnızca davet ettiklerim". Yetki siteye özeldir: bir sitenin yöneticisi başka sitede sıradan üyedir. auth yöneticisi her sitede yöneticidir.
- **Girişsiz sayfalar:** `/` yalnızca ana sayfa, `/*` bütün site, `/blog` o adres ve altı. Bu sayfalar yalnızca okunur; form göndermek giriş ister.
- **Kapatma:** Site kapatılınca ziyaretçi "Site şu an kapalı" yazısını görür, veriler silinmez.

Değişiklikler sitede en geç 3 dakikada işler. Aynı e-posta iki sitede de kullanılırsa tek hesaptır.
Sitesi olan yönetici hesabını silemez, önce sitelerini silmesi gerekir.

## Çalışma modları

| Mod | Ne zaman | Veritabanı |
|---|---|---|
| **Demo** | `DATABASE_URL` boşken (Vercel önizlemeleri) | [PGlite](https://pglite.dev): Postgres sunucu sürecinin içinde çalışır, migration'lar ve bir demo yönetici hesabı açılışta yüklenir. Girişte "Demo hesabıyla gir" düğmesi vardır; e-posta doğrulaması kapalıdır. |
| **Yerel** | `DATABASE_URL` tanımlıyken | Docker'daki PostgreSQL 17; veri kalıcıdır, e-posta doğrulaması açıktır |
| **Canlı** | `DATABASE_URL` Vercel production'da tanımlıyken | [Neon](https://neon.com) (PostgreSQL, Frankfurt); veri kalıcıdır, e-posta doğrulaması açıktır |

ORM kullanılmaz: kendi sorgular düz SQL ile `lib/db.ts` üzerinden, better-auth ise aynı veritabanına
doğrudan (`pg` havuzu ya da PGlite için Kysely dialect'i) bağlanır.

## Kurulum

```bash
npm install
docker compose up -d   # PostgreSQL 17, localhost:5437
npm run db:setup       # migration'lar
npm run dev            # http://localhost:3000
```

`.env` içinde `DATABASE_URL=postgres://gatehub:gatehub@localhost:5437/gatehub`, `BETTER_AUTH_SECRET` ve
`BETTER_AUTH_URL` gerekir. Google ve GitHub girişi ile e-posta gönderimi (Gmail SMTP) isteğe bağlıdır.

## Veritabanı

Şema `db/migrations/` altındadır ve sırayla uygulanır (`schema_migrations` tablosunda tutulur).
`npm run db:reset` yerel veritabanını silip baştan kurar; uzak bir sunucuda çalışmayı reddeder.

**Canlı:** Bekleyen migration'lar her production dağıtımında, derleme bittikten sonra kendiliğinden
uygulanır (`vercel-build`). Neon yalnızca production ortamına bağlanır; önizlemeler demo modunda kalır ve
canlı veriye dokunmaz. Fonksiyonlar da veritabanıyla aynı bölgededir (`vercel.json`, Frankfurt).

**İlk yönetici:** Önce siteden normal hesap aç, sonra Neon'un SQL ekranında kendi e-postanla çalıştır:
`update "user" set "role" = 'admin' where "email" = 'sen@ornek.com';`

**Yerel yedek:**
`docker compose exec db pg_dump -U gatehub gatehub > yedek.sql` ile alınır.

## Güvenlik ve sınırlar

- Bot koruması: Vercel'de kayıt, giriş ve mail gönderen uçlar [BotID](https://vercel.com/docs/botid) (ücretsiz seviye) ile korunur. Başka yerde çalıştırılırsa kapalıdır.
- Sızmış parolalar: yeni parola Have I Been Pwned listesinde aranır; parola değil, özetinin ilk 5 karakteri gönderilir. Servis çalışmazsa kontrol atlanır.
- E-posta koduyla giriş: 6 haneli kod 10 dakika geçerlidir, 3 yanlış denemede iptal olur. Bir adrese 15 dakikada en çok 5 kod gider. İki adımlı doğrulama açıksa ayrıca sorulur (Google ve GitHub ile girişte de).
- Giriş: IP başına dakikada 5 deneme. Bir e-posta için 10 başarısız denemeden sonra 15 dakika kilit (doğru parola da reddedilir). Kayıt IP başına saatte 5, doğrulama e-postası saatte 3.
- Parola değiştirmede mevcut parola önce doğrulanır, kullanıcı başına 15 dakikada 10 deneme hakkı vardır; son 5 parola tekrar kullanılamaz.
- Herkese açık demo hesabı yönetici yetkilidir ama yıkıcı işlemlere kapalıdır (parola değiştirme, hesap silme, iki adımlı doğrulama, başkası adına işlem). Yönetici sayfasında diğer kullanıcıların e-postaları maskelenir.
- Kendi sunucunda bir ters vekil arkasındaysan `TRUSTED_PROXIES` ayarla. Demo modunda sayaçlar bellek içi veritabanındadır; sunucusuz ortamda her örnek ayrı sayar.
- **Yük testi:** darboğaz parola hash'idir (scrypt): tek süreçte yaklaşık 28 giriş/sn. 64 eşzamanlı girişte gecikme ortalama 2,2 sn, en yavaş %1'lik dilim 3,6 sn, hata çıkmaz. Sağlık ucu yaklaşık 1700 istek/sn verir. Hız sınırına takılan istekler ucuz reddedilir (yaklaşık 250 istek/sn). 1000 hesap açıldıktan sonra bellek yaklaşık 600 MB'ta sabit kaldı.

Ölçümler yerel bir dizüstü bilgisayarda, tek süreçli üretim derlemesiyle ve demo moduyla `autocannon` kullanılarak alındı; kabaca fikir verir, canlı ortam rakamı değildir.

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Uygulama | Next.js 16 (App Router), TypeScript |
| Arayüz | Ortak bileşenler: `components/ui.tsx` + `app/ui.css` |
| Kimlik | better-auth + OAuth 2.1 / OpenID Connect sağlayıcı eklentisi |
| Veri | PostgreSQL (düz SQL, `pg`) · demo modunda PGlite |

## Canlı Demo

[gatehub-ahmetkurt.vercel.app](https://gatehub-ahmetkurt.vercel.app/)
