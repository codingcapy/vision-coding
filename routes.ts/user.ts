import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { users as usersTable } from "../schemas/users";
import { refreshTokens } from "../schemas/refreshTokens";
import { enforceRateLimit } from "./rateLimit";
import { requireUser, verifyPassword } from "./utils";
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  hashToken,
  issueSession,
  revokeFamily,
} from "./session";
import { HTTPException } from "hono/http-exception";

const REUSE_GRACE_MS = 10_000;

export function toSafeUser(user: typeof usersTable.$inferSelect) {
  const { password, ...safeUser } = user;
  return safeUser;
}

const loginSchema = z.object({
  email: z.string(),
  password: z.string().max(128),
});

export const userRouter = new Hono()
  .post("/login", zValidator("json", loginSchema), async (c) => {
    try {
      enforceRateLimit(c, "login", 10, 60_000);
      const loginInfo = c.req.valid("json");
      const queryResult = await db
        .select()
        .from(usersTable)
        .where(eq(usersTable.email, loginInfo.email));
      const user = queryResult[0];
      if (!user || user.status !== "active")
        return c.json({ result: { user: null } });
      const isPasswordValid = await verifyPassword(
        user.password,
        loginInfo.password,
      );
      if (!isPasswordValid) return c.json({ result: { user: null } });
      await issueSession(c, user);
      return c.json({ result: { user: toSafeUser(user) } });
    } catch (error) {
      if (error instanceof HTTPException) throw error;
      console.error(error);
      c.status(500);
      return c.json({ message: "Internal Server Error" });
    }
  })
  .get("/me", async (c) => {
    const decodedUser = requireUser(c);
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.userId, decodedUser.id));
    if (!user || user.status !== "active") {
      return c.json({ message: "Unauthorized" }, 401);
    }
    return c.json({ result: { user: toSafeUser(user) } });
  })
  .post("/refresh", async (c) => {
    const token = getCookie(c, REFRESH_COOKIE);
    if (!token) return c.json({ message: "No refresh token" }, 401);
    const hash = hashToken(token);
    const [row] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hash));
    if (!row || row.revokedAt || row.expiresAt < new Date()) {
      clearAuthCookies(c);
      return c.json({ message: "Invalid refresh token" }, 401);
    }
    if (row.usedAt) {
      // Already rotated. Within the grace window this is probably another tab
      // racing us, so fail without revoking. Otherwise treat it as theft.
      if (Date.now() - row.usedAt.getTime() <= REUSE_GRACE_MS) {
        return c.json({ message: "Invalid refresh token" }, 401);
      }
      await revokeFamily(row.familyId);
      clearAuthCookies(c);
      return c.json({ message: "Invalid refresh token" }, 401);
    }
    const [claimed] = await db
      .update(refreshTokens)
      .set({ usedAt: new Date() })
      .where(
        and(eq(refreshTokens.tokenHash, hash), isNull(refreshTokens.usedAt)),
      )
      .returning({ tokenHash: refreshTokens.tokenHash });
    if (!claimed) return c.json({ message: "Invalid refresh token" }, 401);
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.userId, row.userId));
    if (!user || user.status !== "active") {
      await revokeFamily(row.familyId);
      clearAuthCookies(c);
      return c.json({ message: "Invalid refresh token" }, 401);
    }
    await issueSession(c, user, row.familyId);
    return c.json({ result: { user: toSafeUser(user) } });
  })
  .post("/logout", async (c) => {
    const token = getCookie(c, REFRESH_COOKIE);
    if (token) {
      const [row] = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, hashToken(token)));
      if (row) await revokeFamily(row.familyId);
    }
    clearAuthCookies(c);
    return c.json({ success: true });
  });
