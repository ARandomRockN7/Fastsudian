import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { newId, readJson, writeJson } from "./util.mjs";

const SESSION_MS = 1000 * 60 * 60 * 12;

function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  if (prev.length !== next.length) return false;
  return timingSafeEqual(prev, next);
}

export function createAuth(dataDir) {
  const usersFile = path.join(dataDir, "users.json");
  const sessionsFile = path.join(dataDir, "sessions.json");

  async function users() {
    return (await readJson(usersFile, { users: [] })).users;
  }

  async function saveUsers(list) {
    await writeJson(usersFile, { users: list });
  }

  async function sessions() {
    return (await readJson(sessionsFile, { sessions: [] })).sessions;
  }

  async function saveSessions(list) {
    const now = Date.now();
    await writeJson(sessionsFile, { sessions: list.filter((item) => item.expiresAt > now) });
  }

  return {
    async register(name, password) {
      const clean = String(name || "").trim();
      if (clean.length < 2 || String(password || "").length < 8) {
        const err = new Error("Use a name and a password of at least 8 characters.");
        err.status = 400;
        throw err;
      }
      const list = await users();
      if (list.some((user) => user.name.toLowerCase() === clean.toLowerCase())) {
        const err = new Error("That name is already registered.");
        err.status = 409;
        throw err;
      }
      const user = { id: newId("user"), name: clean, passwordHash: hashPassword(password) };
      list.push(user);
      await saveUsers(list);
      return { id: user.id, name: user.name };
    },

    async login(name, password) {
      const list = await users();
      const user = list.find((item) => item.name.toLowerCase() === String(name || "").trim().toLowerCase());
      if (!user || !verifyPassword(String(password || ""), user.passwordHash)) {
        const err = new Error("Name or password is incorrect.");
        err.status = 401;
        throw err;
      }
      const token = randomBytes(24).toString("hex");
      const listSessions = await sessions();
      listSessions.push({ token, userId: user.id, expiresAt: Date.now() + SESSION_MS });
      await saveSessions(listSessions);
      return { token, user: { id: user.id, name: user.name } };
    },

    async logout(token) {
      const list = await sessions();
      await saveSessions(list.filter((item) => item.token !== token));
    },

    async userForToken(token) {
      if (!token) return null;
      const list = await sessions();
      const session = list.find((item) => item.token === token && item.expiresAt > Date.now());
      if (!session) return null;
      const listUsers = await users();
      const user = listUsers.find((item) => item.id === session.userId);
      return user ? { id: user.id, name: user.name } : null;
    },
  };
}

export function readCookie(header, name) {
  const parts = String(header || "").split(";");
  for (const part of parts) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}
