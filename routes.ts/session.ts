import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import jwt from "jsonwebtoken";
import { createHash, randomBytes, randomUUID } from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { refreshTokens } from "../schemas/refreshTokens";

export const ACCESS_COOKIE = "access_token";
export const REFRESH_COOKIE = "refresh_token";
const ACCESS_PATH = "/api/v0";
const REFRESH_PATH = "/api/v0/user";
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 14 * 24 * 60 * 60;

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function isSecure(c: Context) {
  return c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
}

export function clearAuthCookies(c: Context) {
  const secure = isSecure(c);
  deleteCookie(c, ACCESS_COOKIE, { path: ACCESS_PATH, secure });
  deleteCookie(c, REFRESH_COOKIE, { path: REFRESH_PATH, secure });
}

export async function issueSession(
  c: Context,
  user: { userId: string; role: string },
  familyId: string = randomUUID(),
) {
  const accessToken = jwt.sign(
    { id: user.userId, role: user.role },
    process.env.JWT_SECRET!,
    { expiresIn: ACCESS_TTL_SECONDS },
  );
  const refreshToken = randomBytes(48).toString("base64url");
  await db.insert(refreshTokens).values({
    tokenHash: hashToken(refreshToken),
    userId: user.userId,
    familyId,
    expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
  });
  const secure = isSecure(c);
  setCookie(c, ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite: "Lax",
    path: ACCESS_PATH,
    maxAge: ACCESS_TTL_SECONDS,
  });
  setCookie(c, REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "Lax",
    path: REFRESH_PATH,
    maxAge: REFRESH_TTL_SECONDS,
  });
}

export async function revokeFamily(familyId: string) {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(refreshTokens.familyId, familyId),
        isNull(refreshTokens.revokedAt),
      ),
    );
}

export async function revokeAllUserTokens(userId: string) {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)),
    );
}
