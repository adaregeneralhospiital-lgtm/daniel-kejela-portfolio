import DEFAULT_CONTENT from "./default-content.json" with { type: "json" };
import {
  FIELDS,
  hasExactKeys,
  isPlainObject,
  validAccessKey,
  validateContent,
} from "./validation.js";

const SESSION_TTL_SECONDS = 60 * 60;
const MAX_REQUEST_BYTES = 1_000_000;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_R2_BYTES = 9 * 1024 * 1024 * 1024;
const MAX_R2_OBJECTS = 10_000;
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
const DUMMY_SALT = "7f4a8d1c9e2b6f305a7c8d1e4f9b2a6c";

const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": { extension: ".jpg", signature: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
  "image/png": {
    extension: ".png",
    signature: (data) => [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => data[index] === value),
  },
  "image/webp": {
    extension: ".webp",
    signature: (data) => data.length >= 12 && ascii(data, 0, 4) === "RIFF" && ascii(data, 8, 12) === "WEBP",
  },
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function ascii(data, start, end) {
  return String.fromCharCode(...data.slice(start, end));
}

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

function addSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; img-src 'self' https://images.unsplash.com; " +
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; " +
      "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function constantTimeEqual(left, right) {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(String(left));
  const rightBytes = encoder.encode(String(right));
  let difference = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] || 0) ^ (rightBytes[index] || 0);
  }
  return difference === 0;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomHex(byteCount) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  return bytesToHex(bytes);
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function accessKeyHash(salt, key) {
  return sha256Hex(`${salt}:${key}`);
}

function requestOriginAccepted(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readJsonBody(request, maximum = MAX_REQUEST_BYTES) {
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maximum)) {
    throw new HttpError(413, "Request body is missing or too large.");
  }
  if (!request.body) throw new HttpError(400, "Request body is missing or invalid.");

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 1) throw new HttpError(400, "Request body is missing or invalid.");
  if (bytes.length > maximum) throw new HttpError(413, "Request body is missing or too large.");
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
}

function cookieValue(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";
  for (const entry of cookieHeader.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0 || entry.slice(0, separator).trim() !== name) continue;
    return entry.slice(separator + 1).trim();
  }
  return null;
}

function sessionCookie(token) {
  return `portfolio_admin=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}

function expiredSessionCookie() {
  return "portfolio_admin=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict";
}

async function getSession(request, env) {
  const token = cookieValue(request, "portfolio_admin");
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  const session = await env.DB.prepare(
    "SELECT username, csrf_token, expires_at FROM admin_sessions WHERE token_hash = ?",
  ).bind(tokenHash).first();
  if (!session || session.expires_at <= now) {
    if (session) {
      await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").bind(tokenHash).run();
    }
    return null;
  }
  if (session.expires_at <= now + 300) {
    await env.DB.prepare("UPDATE admin_sessions SET expires_at = ? WHERE token_hash = ?")
      .bind(now + SESSION_TTL_SECONDS, tokenHash).run();
  }
  return { username: session.username, csrf: session.csrf_token, tokenHash };
}

async function requireSession(request, env, checkCsrf = false) {
  const session = await getSession(request, env);
  if (!session) throw new HttpError(401, "Please sign in again.");
  if (checkCsrf && !constantTimeEqual(request.headers.get("X-CSRF-Token") || "", session.csrf)) {
    throw new HttpError(403, "Security token is missing or expired.");
  }
  return session;
}

async function adminCount(env) {
  const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM admins").first();
  return Number(row?.count || 0);
}

async function clientKey(request) {
  return sha256Hex(request.headers.get("CF-Connecting-IP") || "unknown");
}

async function checkLoginRateLimit(env, key, now) {
  await env.DB.prepare("DELETE FROM login_failures WHERE failed_at <= ?").bind(now - 900).run();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM login_failures WHERE client_key = ?",
  ).bind(key).first();
  if (Number(row?.count || 0) >= 5) {
    throw new HttpError(429, "Too many sign-in attempts. Try again in 15 minutes.");
  }
}

async function recordLoginFailure(env, key, now) {
  await env.DB.prepare("INSERT INTO login_failures (client_key, failed_at) VALUES (?, ?)")
    .bind(key, now).run();
}

async function clearLoginFailures(env, key) {
  await env.DB.prepare("DELETE FROM login_failures WHERE client_key = ?").bind(key).run();
}

async function readContent(env, section = null) {
  if (section) {
    const row = await env.DB.prepare("SELECT payload FROM site_content WHERE section = ?")
      .bind(section).first();
    if (row) return JSON.parse(row.payload);
    if (!Object.hasOwn(DEFAULT_CONTENT, section)) return null;
    await env.DB.prepare("INSERT OR IGNORE INTO site_content (section, payload) VALUES (?, ?)")
      .bind(section, JSON.stringify(DEFAULT_CONTENT[section])).run();
    const seeded = await env.DB.prepare("SELECT payload FROM site_content WHERE section = ?")
      .bind(section).first();
    return seeded ? JSON.parse(seeded.payload) : DEFAULT_CONTENT[section];
  }

  const rows = (await env.DB.prepare("SELECT section, payload FROM site_content").all()).results || [];
  const content = Object.fromEntries(rows.map((row) => [row.section, JSON.parse(row.payload)]));
  const missing = Object.entries(DEFAULT_CONTENT).filter(([name]) => !Object.hasOwn(content, name));
  if (missing.length) {
    await env.DB.batch(missing.map(([name, value]) => env.DB.prepare(
      "INSERT OR IGNORE INTO site_content (section, payload) VALUES (?, ?)",
    ).bind(name, JSON.stringify(value))));
    for (const [name, value] of missing) content[name] = value;
  }
  return content;
}

async function login(request, env) {
  if (!requestOriginAccepted(request)) throw new HttpError(403, "Request origin was not accepted.");
  const now = Math.floor(Date.now() / 1000);
  const ipKey = await clientKey(request);
  await checkLoginRateLimit(env, ipKey, now);
  const payload = await readJsonBody(request);
  const username = typeof payload?.username === "string" ? payload.username.trim() : null;
  const password = payload?.password;
  if (!username || typeof password !== "string") {
    throw new HttpError(400, "Enter a username and password.");
  }

  const row = await env.DB.prepare(
    "SELECT username, salt, password_hash FROM admins WHERE username = ?",
  ).bind(username).first();
  const salt = row?.salt || DUMMY_SALT;
  const candidate = validAccessKey(password) ? await accessKeyHash(salt, password) : await sha256Hex(password);
  const valid = Boolean(row) && validAccessKey(password) && constantTimeEqual(candidate, row.password_hash);
  if (!valid) {
    await recordLoginFailure(env, ipKey, now);
    throw new HttpError(401, "Username or password is incorrect.");
  }

  await clearLoginFailures(env, ipKey);
  await env.DB.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").bind(now).run();
  const token = randomToken();
  const csrf = randomToken();
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare(
    "INSERT INTO admin_sessions (token_hash, username, csrf_token, expires_at) VALUES (?, ?, ?, ?)",
  ).bind(tokenHash, row.username, csrf, now + SESSION_TTL_SECONDS).run();
  return jsonResponse(
    { authenticated: true, csrf, keyAuthentication: true },
    200,
    { "Set-Cookie": sessionCookie(token) },
  );
}

async function createAdmin(request, env) {
  if (!requestOriginAccepted(request)) throw new HttpError(403, "Request origin was not accepted.");
  if (!env.ADMIN_BOOTSTRAP_KEY) {
    throw new HttpError(503, "Admin setup is not configured. Set ADMIN_BOOTSTRAP_KEY in Cloudflare.");
  }
  if (await adminCount(env)) throw new HttpError(409, "An admin account already exists.");

  const now = Math.floor(Date.now() / 1000);
  const ipKey = await clientKey(request);
  await checkLoginRateLimit(env, ipKey, now);
  const payload = await readJsonBody(request);
  const username = typeof payload?.username === "string" ? payload.username.trim() : "";
  const bootstrapKey = payload?.bootstrapKey;
  const password = payload?.password;
  if (!USERNAME_PATTERN.test(username) || !validAccessKey(password)) {
    throw new HttpError(400, "Enter a valid username and generate a 43-character admin access key.");
  }
  if (typeof bootstrapKey !== "string" || !constantTimeEqual(bootstrapKey, env.ADMIN_BOOTSTRAP_KEY)) {
    await recordLoginFailure(env, ipKey, now);
    throw new HttpError(401, "The Cloudflare bootstrap key is incorrect.");
  }

  const salt = randomHex(16);
  const passwordHash = await accessKeyHash(salt, password);
  const result = await env.DB.prepare(
    "INSERT INTO admins (username, salt, password_hash) " +
      "SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM admins)",
  ).bind(username, salt, passwordHash).run();
  if (Number(result.meta?.changes || 0) !== 1) {
    throw new HttpError(409, "An admin account already exists.");
  }
  await clearLoginFailures(env, ipKey);
  return jsonResponse({ created: true }, 201);
}

async function logout(request, env) {
  if (!requestOriginAccepted(request)) throw new HttpError(403, "Request origin was not accepted.");
  const session = await requireSession(request, env, true);
  await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash = ?")
    .bind(session.tokenHash).run();
  return jsonResponse(
    { authenticated: false },
    200,
    { "Set-Cookie": expiredSessionCookie() },
  );
}

async function changePassword(request, env) {
  if (!requestOriginAccepted(request)) throw new HttpError(403, "Request origin was not accepted.");
  const session = await requireSession(request, env, true);
  const payload = await readJsonBody(request);
  if (
    !isPlainObject(payload) ||
    !hasExactKeys(payload, ["currentPassword", "newPassword"]) ||
    typeof payload.currentPassword !== "string" ||
    typeof payload.newPassword !== "string"
  ) {
    throw new HttpError(400, "Enter your current access key and a new access key.");
  }
  if (!validAccessKey(payload.currentPassword) || !validAccessKey(payload.newPassword)) {
    throw new HttpError(400, "Admin access keys must be generated 43-character keys.");
  }
  if (constantTimeEqual(payload.currentPassword, payload.newPassword)) {
    throw new HttpError(400, "Generate a new access key different from the current one.");
  }

  const row = await env.DB.prepare("SELECT salt, password_hash FROM admins WHERE username = ?")
    .bind(session.username).first();
  if (!row) throw new HttpError(401, "The admin account no longer exists. Sign in again.");
  const currentHash = await accessKeyHash(row.salt, payload.currentPassword);
  if (!constantTimeEqual(currentHash, row.password_hash)) {
    throw new HttpError(400, "Current access key is incorrect.");
  }

  const salt = randomHex(16);
  const passwordHash = await accessKeyHash(salt, payload.newPassword);
  await env.DB.prepare("UPDATE admins SET salt = ?, password_hash = ? WHERE username = ?")
    .bind(salt, passwordHash, session.username).run();
  await env.DB.prepare("DELETE FROM admin_sessions WHERE username = ?").bind(session.username).run();
  return jsonResponse({ changed: true }, 200, { "Set-Cookie": expiredSessionCookie() });
}

async function uploadImage(request, env) {
  if (!requestOriginAccepted(request)) throw new HttpError(403, "Request origin was not accepted.");
  await requireSession(request, env, true);
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > MAX_UPLOAD_BYTES)) {
    throw new HttpError(413, "Images must be 5 MB or smaller.");
  }
  const contentType = (request.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
  const imageType = ALLOWED_IMAGE_TYPES[contentType];
  if (!imageType) throw new HttpError(415, "Upload a PNG, JPEG, or WebP image.");

  const data = new Uint8Array(await request.arrayBuffer());
  if (!data.length) throw new HttpError(400, "Choose an image to upload.");
  if (data.length > MAX_UPLOAD_BYTES) throw new HttpError(413, "Images must be 5 MB or smaller.");
  if (!imageType.signature(data)) {
    throw new HttpError(400, "The image contents do not match the selected image type.");
  }

  const reservation = await env.DB.prepare(
    "UPDATE upload_usage SET bytes_used = bytes_used + ?, objects_used = objects_used + 1 " +
      "WHERE id = 1 AND bytes_used + ? <= ? AND objects_used < ?",
  ).bind(data.length, data.length, MAX_R2_BYTES, MAX_R2_OBJECTS).run();
  if (Number(reservation.meta?.changes || 0) !== 1) {
    throw new HttpError(507, "Cloud image storage has reached its free-tier safety limit.");
  }

  const filename = `${randomHex(16)}${imageType.extension}`;
  try {
    await env.UPLOADS.put(filename, data, { httpMetadata: { contentType } });
  } catch (error) {
    await env.DB.prepare(
      "UPDATE upload_usage SET bytes_used = MAX(0, bytes_used - ?), " +
        "objects_used = MAX(0, objects_used - 1) WHERE id = 1",
    )
      .bind(data.length).run();
    throw error;
  }
  return jsonResponse({ path: `assets/uploads/${filename}` }, 201);
}

async function uploadedAsset(request, env, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET, HEAD" });
  }
  const filename = pathname.slice("/assets/uploads/".length);
  if (!/^[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(filename)) {
    throw new HttpError(404, "Image not found.");
  }
  const object = await env.UPLOADS.get(filename);
  if (!object) throw new HttpError(404, "Image not found.");
  const headers = new Headers({
    "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  return new Response(request.method === "HEAD" ? null : object.body, { headers });
}

async function handleApi(request, env, pathname) {
  const method = request.method;
  if (pathname === "/api/public/content" && method === "GET") {
    return jsonResponse(await readContent(env));
  }
  if (pathname === "/api/admin/session" && method === "GET") {
    const session = await getSession(request, env);
    if (session) {
      return jsonResponse({ authenticated: true, csrf: session.csrf, keyAuthentication: true });
    }
    const setupRequired = !(await adminCount(env));
    return jsonResponse({
      authenticated: false,
      setupRequired,
      setupEnabled: setupRequired && Boolean(env.ADMIN_BOOTSTRAP_KEY),
    });
  }
  if (pathname === "/api/admin/setup" && method === "POST") return createAdmin(request, env);
  if (pathname === "/api/admin/login" && method === "POST") return login(request, env);
  if (pathname === "/api/admin/logout" && method === "POST") return logout(request, env);
  if (pathname === "/api/admin/password" && method === "POST") return changePassword(request, env);
  if (pathname === "/api/admin/upload" && method === "POST") return uploadImage(request, env);

  const contentMatch = pathname.match(/^\/api\/admin\/content\/([^/]+)$/);
  if (contentMatch && (method === "GET" || method === "PUT")) {
    if (method === "GET") {
      await requireSession(request, env);
      const section = contentMatch[1];
      if (!Object.hasOwn(FIELDS, section)) throw new HttpError(404, "Unknown content section.");
      return jsonResponse(await readContent(env, section));
    }
    if (!requestOriginAccepted(request)) throw new HttpError(403, "Request origin was not accepted.");
    await requireSession(request, env, true);
    const section = contentMatch[1];
    if (!Object.hasOwn(FIELDS, section)) throw new HttpError(404, "Unknown content section.");
    const cleaned = validateContent(section, await readJsonBody(request));
    await env.DB.prepare(
      "INSERT INTO site_content (section, payload, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) " +
        "ON CONFLICT(section) DO UPDATE SET payload = excluded.payload, updated_at = CURRENT_TIMESTAMP",
    ).bind(section, JSON.stringify(cleaned)).run();
    return jsonResponse({ saved: true, content: cleaned });
  }
  if (pathname.startsWith("/api/")) {
    if (method !== "GET" && method !== "POST" && method !== "PUT") {
      return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET, POST, PUT" });
    }
    throw new HttpError(404, "Unknown endpoint.");
  }
  return null;
}

async function handleRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) {
    const response = await handleApi(request, env, url.pathname);
    if (response) return response;
  }
  if (url.pathname === "/admin") {
    return new Response(null, { status: 301, headers: { Location: "/admin/" } });
  }
  if (url.pathname.startsWith("/assets/uploads/")) {
    return uploadedAsset(request, env, url.pathname);
  }
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try {
      return addSecurityHeaders(await handleRequest(request, env));
    } catch (error) {
      if (error instanceof HttpError) {
        return addSecurityHeaders(jsonResponse({ error: error.message }, error.status));
      }
      console.error("Portfolio Worker request failed:", error);
      return addSecurityHeaders(jsonResponse({ error: "The service could not complete this request." }, 500));
    }
  },
};
