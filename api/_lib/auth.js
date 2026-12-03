import jwt from "jsonwebtoken";
import { sql } from "@vercel/postgres";
import { ensureUserStatus } from "./db.js";

function getBearerToken(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7) : null;
}

// Returns the token's payload, or null if the token is missing or invalid.
function readToken(req) {
  const token = getBearerToken(req);
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
}

// Verifies the request is from any logged-in user (no role check). A valid
// token isn't enough: the account is looked up each time, so deleting a user or
// changing their role applies at once instead of when the 7-day token expires.
// On failure it writes the error response itself and returns null; callers must
// `await` this and `return` immediately when it returns null.
export async function requireAuth(req, res) {
  if (!process.env.JWT_SECRET) {
    console.error("JWT_SECRET is not set");
    res.status(500).json({ message: "서버 설정 오류입니다." });
    return null;
  }

  const payload = readToken(req);
  if (!payload) {
    res.status(401).json({ message: "인증이 필요합니다." });
    return null;
  }

  try {
    await ensureUserStatus();
    const result = await sql`SELECT id, email, name, role, status FROM users WHERE id = ${payload.id}`;
    const account = result.rows[0];
    if (!account || account.status !== "active") {
      res.status(401).json({ message: "사용할 수 없는 계정입니다. 다시 로그인해 주세요." });
      return null;
    }
    return { id: account.id, email: account.email, name: account.name, role: account.role };
  } catch (error) {
    console.error("auth account lookup error:", error);
    res.status(500).json({ message: "계정 확인 중 오류가 발생했습니다." });
    return null;
  }
}

// Same as requireAuth, and the account must currently be an admin.
export async function requireAdmin(req, res) {
  const user = await requireAuth(req, res);
  if (!user) return null;
  if (user.role !== "admin") {
    res.status(403).json({ message: "관리자만 수행할 수 있는 작업입니다." });
    return null;
  }
  return user;
}
