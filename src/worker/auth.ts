// Email + password accounts with server-side sessions.
//
// - Passwords: PBKDF2-SHA256 with a random 16-byte salt (100k iterations, the
//   most Workers' WebCrypto allows). The iteration count is stored with each
//   hash so it can be raised later without breaking existing passwords.
// - Sessions: a random token in an HttpOnly, Secure, SameSite=Lax cookie. Only
//   its SHA-256 is stored in D1, so a database leak doesn't leak live sessions.

import { containsLink } from "../shared/content";
import { generateUsername, usernameProblem } from "../shared/username";
import { TERMS_VERSION } from "../shared/legal";
import type { User } from "../shared/types";
import { fromBase64Url, randomToken, sha256, timingSafeEqual, toBase64Url } from "./crypto";
import { passwordResetEmail, sendEmail, verifyEmailEmail } from "./email";
import { verifyTotp } from "./totp";
import type { Env } from "./env";
import { HttpError, json } from "./http";

export const COOKIE = "pr_session";
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type UserFields = {
  id: number;
  email: string;
  display_name: string;
  username: string | null;
  email_verified_at: string | null;
  role?: string | null;
  totp_enabled_at?: string | null;
};
interface UserRow extends UserFields {
  password_hash: string;
}

/** Columns for a UserFields row (prefix with "u." where needed). */
export const USER_COLS = "id, email, display_name, username, email_verified_at, role, totp_enabled_at";

export const toUser = (r: UserFields): User => ({
  id: r.id,
  email: r.email,
  name: r.display_name,
  username: r.username ?? "",
  emailVerified: Boolean(r.email_verified_at),
  role: r.role ?? null,
  twoFactor: Boolean(r.totp_enabled_at),
});

// ---------- usernames ----------

/** Checks a chosen username, or throws a 400/409 explaining why it can't be used. */
export async function cleanUsername(env: Env, v: unknown, exceptUserId: number | null = null): Promise<string> {
  const name = typeof v === "string" ? v.trim().replace(/^@/, "") : "";
  const problem = usernameProblem(name);
  if (problem) throw new HttpError(400, problem);
  const taken = await env.DB.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id IS NOT ?")
    .bind(name, exceptUserId)
    .first();
  if (taken) throw new HttpError(409, "That username is taken. Try another, or leave it blank for one of ours.");
  return name;
}

/** A generated username nobody has yet. */
async function freshUsername(env: Env): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const name = generateUsername();
    const taken = await env.DB.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE").bind(name).first();
    if (!taken) return name;
  }
  return `${generateUsername()}${Math.floor(Math.random() * 9000) + 1000}`;
}

/** Accounts from before usernames existed get one the first time they're seen. */
async function ensureUsername(env: Env, row: UserFields): Promise<UserFields> {
  if (row.username) return row;
  for (let i = 0; i < 3; i++) {
    const name = await freshUsername(env);
    try {
      await env.DB.prepare("UPDATE users SET username = ? WHERE id = ? AND username IS NULL").bind(name, row.id).run();
      const fresh = await env.DB.prepare("SELECT username FROM users WHERE id = ?")
        .bind(row.id)
        .first<{ username: string }>();
      return { ...row, username: fresh?.username ?? name };
    } catch (err) {
      if (!String(err).includes("UNIQUE")) throw err;
    }
  }
  return row;
}

// ---------- passwords ----------

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2-sha256" || !iter || !salt || !hash) return false;
  const actual = await pbkdf2(password, fromBase64Url(salt), Number(iter));
  return timingSafeEqual(actual, fromBase64Url(hash));
}

// Used when the email doesn't exist, so a failed login takes the same time
// either way and doesn't reveal which emails have accounts.
const DUMMY_HASH = "pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

// ---------- input validation ----------

export function cleanEmail(v: unknown): string {
  const email = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) throw new HttpError(400, "Enter a valid email address");
  return email;
}

export function cleanPassword(v: unknown, forNewAccount: boolean): string {
  if (typeof v !== "string" || !v) throw new HttpError(400, "Enter your password");
  if (v.length > 200) throw new HttpError(400, "Password must be 200 characters or fewer");
  if (forNewAccount && v.length < 8) throw new HttpError(400, "Password must be at least 8 characters");
  return v;
}

export function cleanDisplayName(v: unknown): string {
  const name = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new HttpError(400, "Enter your name");
  if (name.length > 40) throw new HttpError(400, "Name must be 40 characters or fewer");
  if (containsLink(name)) throw new HttpError(400, "Names can't contain web links");
  return name;
}

// ---------- rate limiting ----------

export async function rateLimit(request: Request, env: Env, what: string, email: string) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  // A missing binding (e.g. some local setups) just skips that check.
  const results = await Promise.all([
    env.AUTH_IP_LIMITER?.limit({ key: `${what}:${ip}` }) ?? { success: true },
    env.AUTH_EMAIL_LIMITER?.limit({ key: `${what}:${email}` }) ?? { success: true },
  ]);
  if (results.some((r) => !r.success)) {
    throw new HttpError(429, "Too many attempts. Please wait a minute and try again.");
  }
}

// ---------- sessions ----------

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

async function startSession(env: Env, userId: number): Promise<string> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await sha256(token),
      userId,
      expires,
    ),
    // Housekeeping: drop this user's expired sessions.
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?").bind(userId, new Date().toISOString()),
  ]);
  return sessionCookie(token, SESSION_DAYS * 86_400);
}

const userCache = new WeakMap<Request, Promise<User | null>>();

/** The logged-in user for this request, or null. Looked up once per request. */
export function getUser(request: Request, env: Env): Promise<User | null> {
  let pending = userCache.get(request);
  if (!pending) {
    pending = (async () => {
      const token = readCookie(request, COOKIE);
      if (!token) return null;
      const row = await env.DB.prepare(
        `SELECT u.id, u.email, u.display_name, u.username, u.email_verified_at, u.role, u.totp_enabled_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.expires_at > ? AND u.suspended_at IS NULL`,
      )
        .bind(await sha256(token), new Date().toISOString())
        .first<UserFields>();
      return row ? toUser(await ensureUsername(env, row)) : null;
    })();
    userCache.set(request, pending);
  }
  return pending;
}

export async function requireUser(request: Request, env: Env): Promise<User> {
  const user = await getUser(request, env);
  if (!user) throw new HttpError(401, "Please log in");
  return user;
}

// ---------- endpoints ----------

export async function register(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  body: Record<string, unknown>,
): Promise<Response> {
  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password, true);
  const name = cleanDisplayName(body.name);
  const wanted = typeof body.username === "string" && body.username.trim() ? body.username : null;
  if (body.acceptTerms !== true) {
    throw new HttpError(400, "Please confirm you're of legal drinking age and agree to the Terms and Privacy Policy");
  }
  await rateLimit(request, env, "register", email);

  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (existing) throw new HttpError(409, "An account with this email already exists. Try logging in.");
  const username = wanted ? await cleanUsername(env, wanted) : await freshUsername(env);

  const row = await env.DB.prepare(
    `INSERT INTO users (email, display_name, username, password_hash, terms_version, terms_accepted_at)
     VALUES (?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) RETURNING ${USER_COLS}`,
  )
    .bind(email, name, username, await hashPassword(password), TERMS_VERSION)
    .first<UserFields>();
  if (!row) throw new HttpError(500, "Could not create account");

  ctx.waitUntil(sendVerification(env, request, row).catch((err) => console.error("verification email failed", err)));
  return json({ user: toUser(row) }, { status: 201, headers: { "Set-Cookie": await startSession(env, row.id) } });
}

export async function login(request: Request, env: Env, body: Record<string, unknown>): Promise<Response> {
  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password, false);
  await rateLimit(request, env, "login", email);

  const row = await env.DB.prepare(`SELECT ${USER_COLS}, password_hash, suspended_at FROM users WHERE email = ?`)
    .bind(email)
    .first<UserRow & { suspended_at: string | null }>();
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) throw new HttpError(401, "Email or password is incorrect");
  if (row.suspended_at) {
    throw new HttpError(403, "This account has been suspended. Contact legal@pintroute.com if you think that's wrong.");
  }

  // Two-step login: the password was right, now ask for the authenticator code.
  if (row.totp_enabled_at) {
    const challenge = randomToken();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM login_challenges WHERE user_id = ? OR expires_at < ?").bind(
        row.id,
        new Date().toISOString(),
      ),
      env.DB.prepare("INSERT INTO login_challenges (id, user_id, expires_at) VALUES (?, ?, ?)").bind(
        await sha256(challenge),
        row.id,
        new Date(Date.now() + 10 * 60_000).toISOString(),
      ),
    ]);
    return json({ twoFactor: true, challenge });
  }

  return json(
    { user: toUser(await ensureUsername(env, row)) },
    { headers: { "Set-Cookie": await startSession(env, row.id) } },
  );
}

/** POST /api/auth/login/2fa { challenge, code }: the second step, with an app code or a recovery code. */
export async function loginTwoFactor(request: Request, env: Env, body: Record<string, unknown>): Promise<Response> {
  const challenge = typeof body.challenge === "string" && body.challenge.length <= 100 ? body.challenge : "";
  const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
  const expired = new HttpError(401, "That took too long. Please log in again.");
  if (!challenge || !code) throw new HttpError(400, "Enter the code from your authenticator app");
  const id = await sha256(challenge);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.display_name, u.username, u.email_verified_at, u.role, u.totp_enabled_at,
            u.totp_secret, u.recovery_codes
     FROM login_challenges c JOIN users u ON u.id = c.user_id
     WHERE c.id = ? AND c.expires_at > ? AND u.suspended_at IS NULL`,
  )
    .bind(id, new Date().toISOString())
    .first<UserFields & { totp_secret: string | null; recovery_codes: string | null }>();
  if (!row || !row.totp_secret) throw expired;
  await rateLimit(request, env, "2fa", row.email);

  let ok = await verifyTotp(row.totp_secret, code);
  if (!ok && /^[a-z0-9]{4}-?[a-z0-9]{4}$/.test(code)) {
    // A one-time recovery code: remove it once used.
    const hash = await sha256(code.replace("-", "").replace(/^(.{4})/, "$1-"));
    const codes: string[] = JSON.parse(row.recovery_codes ?? "[]");
    if (codes.includes(hash)) {
      ok = true;
      await env.DB.prepare("UPDATE users SET recovery_codes = ? WHERE id = ?")
        .bind(JSON.stringify(codes.filter((c) => c !== hash)), row.id)
        .run();
    }
  }
  if (!ok) throw new HttpError(401, "That code isn't right. Check your authenticator app and try again.");
  await env.DB.prepare("DELETE FROM login_challenges WHERE id = ?").bind(id).run();
  return json({ user: toUser(row) }, { headers: { "Set-Cookie": await startSession(env, row.id) } });
}

export async function logout(request: Request, env: Env): Promise<Response> {
  const token = readCookie(request, COOKIE);
  if (token)
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?")
      .bind(await sha256(token))
      .run();
  return json({ ok: true }, { headers: { "Set-Cookie": sessionCookie("", 0) } });
}

export async function me(request: Request, env: Env): Promise<Response> {
  return json({ user: await getUser(request, env) });
}

// ---------- password reset ----------

const RESET_MINUTES = 60;

/**
 * Emails a one-time reset link if the address has an account. Always answers
 * the same way, and sends in the background, so the response (and its timing)
 * doesn't reveal whether an email is registered.
 */
export async function forgotPassword(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  body: Record<string, unknown>,
): Promise<Response> {
  const email = cleanEmail(body.email);
  await rateLimit(request, env, "forgot", email);

  // Links always use the public domain (APP_URL), even if the request came in
  // on the workers.dev address: mail linking to another domain looks like phishing.
  const origin = env.APP_URL?.replace(/\/+$/, "") || new URL(request.url).origin;
  ctx.waitUntil(
    (async () => {
      const user = await env.DB.prepare(`SELECT ${USER_COLS} FROM users WHERE email = ?`)
        .bind(email)
        .first<UserFields>();
      if (!user) return;
      const token = randomToken();
      const expires = new Date(Date.now() + RESET_MINUTES * 60_000).toISOString();
      await env.DB.batch([
        // Only the newest link works.
        env.DB.prepare("DELETE FROM password_resets WHERE user_id = ?").bind(user.id),
        env.DB.prepare("INSERT INTO password_resets (id, user_id, expires_at) VALUES (?, ?, ?)").bind(
          await sha256(token),
          user.id,
          expires,
        ),
      ]);
      // The token goes in the URL fragment, which browsers never send to servers
      // or put in Referer headers.
      const link = `${origin}/reset-password#token=${token}`;
      await sendEmail(env, { to: user.email, ...passwordResetEmail(user.display_name, link) });
    })().catch((err) => console.error("forgotPassword failed", err)),
  );

  return json({ ok: true });
}

/** Sets a new password from a reset link, signs out everywhere else, and logs in. */
export async function resetPassword(env: Env, body: Record<string, unknown>): Promise<Response> {
  const token = typeof body.token === "string" && body.token.length <= 100 ? body.token : "";
  const password = cleanPassword(body.password, true);
  const invalid = new HttpError(400, "This reset link is invalid or has expired. Please request a new one.");
  if (!token) throw invalid;

  const id = await sha256(token);
  const reset = await env.DB.prepare(
    "SELECT user_id FROM password_resets WHERE id = ? AND used_at IS NULL AND expires_at > ?",
  )
    .bind(id, new Date().toISOString())
    .first<{ user_id: number }>();
  if (!reset) throw invalid;

  // Mark used first; if two requests race, only one gets changes = 1.
  const claimed = await env.DB.prepare(
    "UPDATE password_resets SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND used_at IS NULL",
  )
    .bind(id)
    .run();
  if (!claimed.meta.changes) throw invalid;

  await env.DB.batch([
    // A used reset link also proves they own the inbox.
    env.DB.prepare(
      "UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ?",
    ).bind(await hashPassword(password), reset.user_id),
    // Whoever knew the old password is signed out everywhere.
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(reset.user_id),
    // Reset links aren't needed once used.
    env.DB.prepare("DELETE FROM password_resets WHERE user_id = ?").bind(reset.user_id),
  ]);

  const user = await env.DB.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`)
    .bind(reset.user_id)
    .first<UserFields>();
  if (!user) throw invalid;
  // With two-step login on, a reset link alone mustn't log anyone in: they log in with the new password and a code.
  if (user.totp_enabled_at) return json({ user: null, loginRequired: true });
  return json(
    { user: toUser(await ensureUsername(env, user)) },
    { headers: { "Set-Cookie": await startSession(env, user.id) } },
  );
}

// ---------- email verification ----------

const VERIFY_DAYS = 3;

function appOrigin(env: Env, request: Request): string {
  return env.APP_URL?.replace(/\/+$/, "") || new URL(request.url).origin;
}

/** Emails a verification link (replacing any earlier one). */
export async function sendVerification(env: Env, request: Request, user: UserFields): Promise<void> {
  const token = randomToken();
  const expires = new Date(Date.now() + VERIFY_DAYS * 86_400_000).toISOString();
  await env.DB.batch([
    // Replaces any earlier link, and tidies up everyone's expired ones.
    env.DB.prepare("DELETE FROM email_verifications WHERE user_id = ? OR expires_at < ?").bind(
      user.id,
      new Date().toISOString(),
    ),
    env.DB.prepare("INSERT INTO email_verifications (id, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await sha256(token),
      user.id,
      expires,
    ),
  ]);
  // Token in the URL fragment: never sent to servers or kept in Referer headers.
  const link = `${appOrigin(env, request)}/verify-email#token=${token}`;
  await sendEmail(env, { to: user.email, ...verifyEmailEmail(user.display_name, link) });
}

/** POST /api/auth/verify { token } */
export async function verifyEmail(env: Env, body: Record<string, unknown>): Promise<Response> {
  const token = typeof body.token === "string" && body.token.length <= 100 ? body.token : "";
  const invalid = new HttpError(400, "This link is invalid or has expired. Log in and request a new one.");
  if (!token) throw invalid;
  const row = await env.DB.prepare("SELECT user_id FROM email_verifications WHERE id = ? AND expires_at > ?")
    .bind(await sha256(token), new Date().toISOString())
    .first<{ user_id: number }>();
  if (!row) throw invalid;
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE users SET email_verified_at = COALESCE(email_verified_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ?",
    ).bind(row.user_id),
    env.DB.prepare("DELETE FROM email_verifications WHERE user_id = ?").bind(row.user_id),
  ]);
  return json({ ok: true });
}

/** POST /api/auth/resend-verification (logged in) */
export async function resendVerification(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const user = await requireUser(request, env);
  if (user.emailVerified) return json({ ok: true, alreadyVerified: true });
  await rateLimit(request, env, "verify", user.email);
  const row = await env.DB.prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).bind(user.id).first<UserFields>();
  if (row)
    ctx.waitUntil(sendVerification(env, request, row).catch((err) => console.error("verification email failed", err)));
  return json({ ok: true });
}
