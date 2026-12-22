import "server-only";
import { randomUUID } from "node:crypto";
import { APIError } from "better-auth/api";
import { DEMO_ACCOUNT, isDemoMode, query } from "@/lib/db";

/**
 * The demo admin account is public (its password is on the login page), so in
 * demo mode it may look around but not change itself or act on other users.
 */
export const DEMO_BLOCKED_PATHS = [
  "/change-password",
  "/delete-user",
  "/two-factor/enable",
  "/two-factor/disable",
  "/admin/impersonate-user",
  "/admin/set-role",
  "/admin/ban-user",
  "/admin/remove-user",
  "/admin/set-user-password",
];

export const DEMO_BLOCKED_MESSAGE = "Bu işlem herkese açık demo hesabında kapalı. Kendi hesabını oluşturarak dene.";

export function isDemoAccount(email: string | null | undefined) {
  return isDemoMode() && email?.toLowerCase() === DEMO_ACCOUNT.email;
}

export function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  return `${local.slice(0, local.length > 2 ? 2 : 1)}***@${domain}`;
}

/**
 * Counters live in the better-auth "rateLimit" table under their own key
 * prefixes. One atomic upsert counts an attempt: the count restarts once the
 * window has passed, and attempts past `max` do not extend the window.
 */
async function countAttempt(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const [row] = await query<{ count: number }>(
    `insert into "rateLimit" ("id", "key", "count", "lastRequest") values ($1, $2, 1, $3)
     on conflict ("key") do update set
       "count" = case when "rateLimit"."lastRequest" < $4 then 1 else "rateLimit"."count" + 1 end,
       "lastRequest" = case when "rateLimit"."lastRequest" < $4 or "rateLimit"."count" < $5 then $3 else "rateLimit"."lastRequest" end
     returning "count"`,
    [randomUUID(), key, now, now - windowMs, max],
  );
  return Number(row.count);
}

const CHANGE_PASSWORD_MAX = 10;
const LOGIN_FAILURE_MAX = 10;
const LOGIN_CODE_MAX = 5;
const WINDOW_MS = 15 * 60 * 1000;

/** True while the user is still under the change-password attempt limit. */
export async function allowPasswordChangeAttempt(userId: string) {
  return (await countAttempt(`change-password:${userId}`, CHANGE_PASSWORD_MAX, WINDOW_MS)) <= CHANGE_PASSWORD_MAX;
}

/**
 * Limits codes per address, whatever IP asks: it stops mail flooding and keeps
 * guessing hopeless (3 tries per code). Unknown addresses count too, so the
 * limit does not reveal which accounts exist.
 */
export async function assertLoginCodeAllowed(email: string) {
  if ((await countAttempt(`login-code:${email.trim().toLowerCase()}`, LOGIN_CODE_MAX, WINDOW_MS)) > LOGIN_CODE_MAX) {
    throw new APIError("TOO_MANY_REQUESTS", { message: "Bu adres için çok fazla kod istendi. 15 dakika sonra tekrar dene." });
  }
}

const loginKey = (email: string) => `login-failures:${email.trim().toLowerCase()}`;
const exemptFromLockout = (email: string) => isDemoAccount(email);

/** Rejects password sign-ins for an email that has too many recent failures. */
export async function assertLoginNotLocked(email: string) {
  if (exemptFromLockout(email)) return;
  const [row] = await query<{ count: number; lastRequest: string }>(
    `select "count", "lastRequest"::text as "lastRequest" from "rateLimit" where "key" = $1`,
    [loginKey(email)],
  );
  if (row && Number(row.count) >= LOGIN_FAILURE_MAX && Number(row.lastRequest) > Date.now() - WINDOW_MS) {
    throw new APIError("TOO_MANY_REQUESTS", { message: "Bu hesap için çok fazla başarısız giriş denemesi yapıldı. 15 dakika sonra tekrar dene." });
  }
}

export async function recordLoginFailure(email: string) {
  if (exemptFromLockout(email)) return;
  await countAttempt(loginKey(email), LOGIN_FAILURE_MAX, WINDOW_MS);
}

export async function resetLoginFailures(email: string) {
  await query(`delete from "rateLimit" where "key" = $1`, [loginKey(email)]);
}
