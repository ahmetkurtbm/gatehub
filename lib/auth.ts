import "server-only";

import { getOAuthProviderState, oauthProvider } from "@better-auth/oauth-provider";
import { waitUntil } from "@vercel/functions";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { betterAuth } from "better-auth";
import { verifyJWT } from "better-auth/crypto";
import { nextCookies } from "better-auth/next-js";
import { admin, emailOTP, jwt, twoFactor } from "better-auth/plugins";
import { DEMO_BLOCKED_MESSAGE, DEMO_BLOCKED_PATHS, assertLoginCodeAllowed, assertLoginNotLocked, isDemoAccount, recordLoginFailure, resetLoginFailures } from "@/lib/account-guard";
import { APP_NAME } from "@/lib/app-name";
import { recordAudit } from "@/lib/audit";
import { assertNotBot } from "@/lib/bot-guard";
import { assertPasswordNotCompromised } from "@/lib/compromised-password";
import { registerLoginDevice } from "@/lib/device-security";
import { sendLoginCode, sendPasswordResetEmail, sendVerificationEmail } from "@/lib/email";
import { archivePassword, assertPasswordNotReused } from "@/lib/password-history";
import { authDatabase, isDemoMode, query } from "@/lib/db";
import { dropUnprovenLogin, findSite, forgetMemberships, ownsSites, recordJoin, siteAccess } from "@/lib/sites";
import { SOCIAL_PROVIDERS } from "@/lib/social";

function socialCredentials(clientId?: string, clientSecret?: string) {
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

const google = socialCredentials(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
const github = socialCredentials(process.env.GITHUB_CLIENT_ID, process.env.GITHUB_CLIENT_SECRET);

/** Anahtarları tanımlı olan giriş servisleri; tanımsızların düğmesi görünmez. */
export const enabledSocialProviders = SOCIAL_PROVIDERS.filter((provider) => ({ google, github })[provider]);

const adminUserIds = (process.env.ADMIN_USER_IDS ?? "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);

const trustedOrigins = (process.env.TRUSTED_ORIGINS ?? "http://localhost:3000,http://localhost:3001")
  .split(",").map((origin) => origin.trim()).filter(Boolean);

// Comma-separated proxy IPs/CIDRs whose X-Forwarded-For entries are skipped when finding the client IP.
const trustedProxies = (process.env.TRUSTED_PROXIES ?? "").split(",").map((proxy) => proxy.trim()).filter(Boolean);

function authSecret() {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (process.env.NODE_ENV === "production" && !secret) throw new Error("BETTER_AUTH_SECRET production ortamında zorunludur.");
  const value = secret ?? "gatehub-development-secret-change-before-production";
  // Demo yöneticisinin parolası herkese açıktır; demoda imzalanan hiçbir şey canlıda geçmemeli.
  return isDemoMode() ? `${value}-demo` : value;
}

function assertStrongPassword(password: unknown): asserts password is string {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  ) {
    throw new APIError("BAD_REQUEST", {
      message:
        "Parola en az 12 karakter olmalı; büyük harf, küçük harf ve rakam içermelidir.",
    });
  }
}

const twoFactorPlugin = twoFactor({ issuer: APP_NAME, allowPasswordless: true, accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 900 } });
// Eklenti ikinci adımı yalnızca parolalı girişte sorar; e-posta kodu, Google ve GitHub ile girişte de sorulsun.
const [twoFactorChallenge] = twoFactorPlugin.hooks.after;
const isPasswordSignIn = twoFactorChallenge.matcher;
const isSocialReturn = (path?: string) => path === "/callback/:id";
twoFactorChallenge.matcher = (context) => isPasswordSignIn(context) || context.path === "/sign-in/email-otp" || isSocialReturn(context.path);
const askSecondStep = twoFactorChallenge.handler as unknown as (context: HookContext) => Promise<{ response?: unknown; headers?: Headers | null }>;
type HookContext = { path?: string; context: { responseHeaders?: Headers } };
twoFactorChallenge.handler = (async (context: HookContext) => {
  const result = await askSecondStep(context);
  if (!isSocialReturn(context.path) || !result.response) return result;
  // Google/GitHub dönüşü sayfa geçişidir: JSON yerine ikinci adım sayfasına gider, girilen sitenin bilgisi adreste kalır.
  const next = context.context.responseHeaders?.get("location");
  const location = `/two-factor${next ? new URL(next, "http://localhost").search : ""}`;
  const headers = new Headers(result.headers ?? undefined);
  headers.set("location", location);
  return { response: new APIError("FOUND", undefined, { location }), headers };
}) as unknown as typeof twoFactorChallenge.handler;

// E-posta kodu yalnızca giriş içindir; eklentinin parola ve e-posta değiştiren uçları kapalıdır.
const unusedEmailOtpPaths = [
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/forget-password/email-otp",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

/** Bu tarayıcıda açılan hesabın kimliği: doğrulama bağlantısı, kaydın yapıldığı tarayıcıda mı açıldı? */
const SIGN_UP_COOKIE = "auth.signed_up";

/** Sitelerin giriş bağlantısı onu ekleyen yöneticinin hesabına bağlıdır; hesap yarım silinmesin diye en başta durdurulur. */
async function assertOwnsNoSites(userId: string) {
  if (await ownsSites(userId)) throw new APIError("BAD_REQUEST", { message: "Bu hesabın eklediği siteler var. Önce onları kapatıp sil." });
}

export const auth = betterAuth({
  appName: APP_NAME,
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  secret: authSecret(),
  trustedOrigins,
  database: authDatabase,
  // Parola yalnızca /api/security/change-password ile değişir; deneme sınırı ve eski parola kontrolü oradadır.
  disabledPaths: ["/token", "/change-password", ...unusedEmailOtpPaths],
  user: {
    deleteUser: { enabled: true, beforeDelete: async (user) => assertOwnsNoSites(user.id) },
  },
  emailAndPassword: {
    enabled: true,
    // The demo has no mail service, so sign-ups there are usable straight away.
    requireEmailVerification: !isDemoMode(),
    minPasswordLength: 12,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendPasswordResetEmail(user.email, user.name, url);
    },
  },
  emailVerification: {
    sendOnSignUp: !isDemoMode(),
    sendOnSignIn: !isDemoMode(),
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60,
    sendVerificationEmail: async ({ user, url }) => {
      await sendVerificationEmail(user.email, user.name, url);
    },
  },
  socialProviders: {
    ...(google && { google: { ...google, prompt: "select_account" as const } }),
    ...(github && { github }),
  },
  account: {
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      // GitHub burada yok: yalnızca GitHub'da doğrulanmış e-posta var olan hesaba bağlanır.
      trustedProviders: ["google"],
      allowDifferentEmails: false,
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // Çerez önbelleği bilerek yok: engellenen ya da yetkisi alınan kişi o anda durur.
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    // Eklenti, bu süreden eski bütün sayaçları siler; en uzun sınırdan (1 saat) kısa olamaz.
    window: 60 * 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/sign-in/email-otp": { window: 60, max: 5 },
      "/email-otp/send-verification-otp": { window: 300, max: 5 },
      "/sign-up/email": { window: 3600, max: 5 },
      "/send-verification-email": { window: 3600, max: 3 },
      "/request-password-reset": { window: 300, max: 3 },
      "/reset-password": { window: 300, max: 5 },
      // Kendi kuralı olmayan adresler: dakikada 100.
      "/**": (_request, rule) => (rule.window === 60 * 60 ? { window: 60, max: 100 } : rule),
    },
  },
  advanced: {
    useSecureCookies: process.env.NODE_ENV === "production",
    cookiePrefix: "auth",
    // E-posta arkada gönderilir; yanıt süresi adresin kayıtlı olup olmadığını belli etmez.
    ...(process.env.VERCEL ? { backgroundTasks: { handler: waitUntil } } : {}),
    ...(trustedProxies.length > 0 ? { ipAddress: { trustedProxies } } : {}),
  },
  databaseHooks: {
    // Doğrulanmamış adresle açılan hesap, o adresin gerçek sahibinin davetlerini silemez.
    user: { delete: { after: async (user) => { if (user.emailVerified || isDemoMode()) await forgetMemberships(user.email); } } },
    session: {
      create: {
        after: async (session) => {
          try { await registerLoginDevice(session); } catch (error) { console.error("Cihaz kaydı oluşturulamadı:", error); }
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      await assertNotBot(ctx.path);
      if (isDemoMode() && DEMO_BLOCKED_PATHS.includes(ctx.path)) {
        const session = await getSessionFromCtx(ctx);
        if (isDemoAccount(session?.user.email)) throw new APIError("FORBIDDEN", { message: DEMO_BLOCKED_MESSAGE });
      }
      if (ctx.path === "/sign-in/email") {
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email === "string") await assertLoginNotLocked(email);
      }
      if (ctx.path === "/admin/remove-user") {
        const userId = (ctx.body as { userId?: unknown } | undefined)?.userId;
        if (typeof userId === "string") await assertOwnsNoSites(userId);
      }
      if (ctx.path === "/verify-email") {
        const token = (ctx.query as { token?: unknown } | undefined)?.token;
        const claims = typeof token === "string" ? await verifyJWT<{ email?: string }>(token, ctx.context.secret) : null;
        const signedUpHere = await ctx.getSignedCookie(SIGN_UP_COOKIE, ctx.context.secret);
        if (claims?.email) await dropUnprovenLogin(claims.email, signedUpHere || null);
      }
      if (ctx.path === "/email-otp/send-verification-otp") {
        const body = ctx.body as { email?: unknown; type?: unknown } | undefined;
        if (body?.type !== "sign-in") throw new APIError("BAD_REQUEST", { message: "Geçersiz kod türü." });
        if (typeof body.email === "string") await assertLoginCodeAllowed(body.email);
      }
      if (["/sign-up/email", "/reset-password", "/change-password"].includes(ctx.path)) {
        const body = ctx.body as Record<string, unknown> | undefined;
        const password = body?.password ?? body?.newPassword;
        assertStrongPassword(password);
        await assertPasswordNotCompromised(password);
      }
      if (ctx.path === "/reset-password") {
        const body = ctx.body as { token?: string; newPassword?: string } | undefined;
        if (body?.token && body.newPassword) {
          const [verification] = await query<{ value: string }>(`select "value" from "verification" where "identifier" = $1 limit 1`, [`reset-password:${body.token}`]);
          if (verification) {
            const previousHash = await assertPasswordNotReused(verification.value, body.newPassword);
            await archivePassword(verification.value, previousHash);
          }
        }
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path === "/sign-in/email") {
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        const failure = ctx.context.returned;
        if (typeof email === "string") {
          // Only wrong credentials count; e.g. an unverified email (403) does not.
          if (failure instanceof APIError) { if (failure.statusCode === 401) await recordLoginFailure(email); }
          else await resetLoginFailures(email);
        }
      }
      if (ctx.path === "/sign-up/email" && !(ctx.context.returned instanceof APIError)) {
        // Adres zaten kayıtlıysa yanıt aynı görünür ama kimlik uydurmadır; o hesap bu tarayıcıda açılmış sayılmaz.
        const { user } = ctx.context.returned as { user: { id: string } };
        await ctx.setSignedCookie(SIGN_UP_COOKIE, user.id, ctx.context.secret, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 24 * 60 * 60 });
      }
      const actionByPath: Record<string, string> = {
        "/sign-in/email": "auth.login.email",
        "/sign-in/email-otp": "auth.login.code",
        "/sign-in/social": "auth.login.social",
        "/sign-up/email": "auth.register",
        "/verify-email": "auth.email.verified",
        "/reset-password": "auth.password.reset",
      };
      const action = actionByPath[ctx.path];
      if (!action) return;
      // Yönlendirmeler de APIError olarak döner (302); yalnızca 400 ve üstü başarısızdır.
      const failed = ctx.context.returned instanceof APIError && ctx.context.returned.statusCode >= 400;
      await recordAudit({
        action: failed ? `${action}.failed` : action,
        userId: ctx.context.newSession?.user.id,
        ipAddress: ctx.request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
        userAgent: ctx.request?.headers.get("user-agent") ?? undefined,
      });
    }),
  },
  plugins: [
    admin({ defaultRole: "user", adminRoles: ["admin"], adminUserIds }),
    twoFactorPlugin,
    emailOTP({
      disableSignUp: true,
      storeOTP: "hashed",
      expiresIn: 10 * 60,
      allowedAttempts: 3,
      sendVerificationOTP: async ({ email, otp }) => {
        const [user] = await query<{ name: string }>(`select "name" from "user" where "email" = $1`, [email]);
        if (user) await sendLoginCode(email, user.name, otp);
      },
    }),
    jwt(),
    oauthProvider({
      loginPage: "/login",
      consentPage: "/consent",
      selectAccount: {
        page: "/login",
        shouldRedirect: () => true,
      },
      // Siteye giremeyecek kişi izin almadan önce nedenini anlatan sayfaya gider.
      postLogin: {
        page: "/access",
        shouldRedirect: async ({ user }) => {
          const clientId = new URLSearchParams((await getOAuthProviderState())?.query).get("client_id");
          const site = clientId ? await findSite("clientId", clientId) : null;
          return site !== null && (await siteAccess(site, user, isOwner(user))).refusal !== undefined;
        },
        consentReferenceId: () => undefined,
      },
      // Giriş bilgisi yalnızca yöneticinin eklediği projelere verilir.
      clientPrivileges: ({ user }) => Boolean(user && isOwner(user)),
      scopes: ["openid", "profile", "email", "offline_access"],
      // Bağlı projelerin oturumu kadar (8 saat): bu anahtarla yalnızca aşağıdaki kontrol yapılabilir.
      accessTokenExpiresIn: 8 * 60 * 60,
      // Bağlı projenin bütün kullanıcıları tek sunucu adresinden sorulur; varsayılan sınır (60) az gelir.
      rateLimit: { token: { window: 60, max: 100 }, userinfo: { window: 60, max: 1000 } },
      customIdTokenClaims: async ({ user, metadata }) => {
        const siteId = metadata?.siteId;
        if (typeof siteId !== "string") return { role: isOwner(user) ? "admin" : "user" };
        const site = await findSite("id", siteId);
        const access = site && await siteAccess(site, user, isOwner(user));
        if (!access?.role) throw new APIError("FORBIDDEN", { error: "access_denied", error_description: "no access to this site" });
        if (!access.isMember && !(await recordJoin(site!, user.email))) throw new APIError("FORBIDDEN", { error: "access_denied", error_description: "no access to this site" });
        return { role: access.role };
      },
      // gate birkaç dakikada bir sorar; oturumu kapanan ya da engellenen kişi burada reddedilir.
      customUserInfoClaims: async ({ user, jwt }) => {
        const ended = () => new APIError("UNAUTHORIZED", { error: "invalid_token", error_description: "session ended" });
        const clientId = jwt.client_id ?? jwt.azp;
        if (!jwt.sid || user.banned || typeof clientId !== "string") throw ended();
        const site = await findSite("clientId", clientId);
        if (!site) return { role: isOwner(user) ? "admin" : "user" };
        const access = await siteAccess(site, user, isOwner(user));
        // Üyelikten çıkarılan kişinin açık oturumu da biter.
        if (!access.role || !access.isMember) throw ended();
        return { role: access.role };
      },
      pairwiseSecret: authSecret(),
      silenceWarnings: { oauthAuthServerConfig: true },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;

function isOwner(user: { id: string; role?: unknown }) {
  return isAdminUser({ id: user.id, role: typeof user.role === "string" ? user.role : null });
}

export function isAdminUser(user: { id: string; role?: string | null }) {
  return user.role === "admin" || adminUserIds.includes(user.id);
}
