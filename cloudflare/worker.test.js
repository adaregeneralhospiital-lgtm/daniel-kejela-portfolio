import assert from "node:assert/strict";
import test from "node:test";
import DEFAULT_CONTENT from "./default-content.json" with { type: "json" };
import worker from "./worker.js";
import {
  ACCESS_KEY_PATTERN,
  validAccessKey,
  validImagePath,
  validUrl,
  validateContent,
} from "./validation.js";

test("Cloudflare defaults satisfy the worker content schema", () => {
  for (const [section, content] of Object.entries(DEFAULT_CONTENT)) {
    assert.doesNotThrow(() => validateContent(section, content), section);
  }
});

test("content validation rejects unsafe links and upload paths", () => {
  const projects = structuredClone(DEFAULT_CONTENT.projects);
  projects[0].url = "javascript:alert(1)";
  assert.throws(() => validateContent("projects", projects), /Project links must use HTTPS/);
  assert.equal(validImagePath("assets/uploads/../../server.py"), false);
  assert.equal(validUrl("assets/../server.py"), false);
});

test("content validation rejects duplicate identifiers and unexpected fields", () => {
  const projects = structuredClone(DEFAULT_CONTENT.projects);
  projects[1].id = projects[0].id;
  assert.throws(() => validateContent("projects", projects), /unique ID/);
  assert.throws(() => validateContent("contact", { ...DEFAULT_CONTENT.contact, role: "admin" }));
});

test("Cloudflare admin keys must be 32-byte base64url values", () => {
  assert.equal(ACCESS_KEY_PATTERN.test("A".repeat(43)), true);
  assert.equal(validAccessKey("A".repeat(43)), true);
  assert.equal(validAccessKey("a".repeat(42)), false);
  assert.equal(validAccessKey(`${"A".repeat(42)}=`), false);
});

test("cross-origin admin sign-in is rejected before database access", async () => {
  const response = await worker.fetch(new Request("https://portfolio.example/api/admin/login", {
    method: "POST",
    headers: {
      Origin: "https://attacker.example",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ username: "admin", password: "A".repeat(43) }),
  }), {});
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "Request origin was not accepted." });
});

test("cross-origin admin mutations are rejected before session or storage access", async () => {
  for (const [path, method, body] of [
    ["/api/admin/logout", "POST", "{}"],
    ["/api/admin/password", "POST", "{}"],
    ["/api/admin/upload", "POST", "image-bytes"],
  ]) {
    const response = await worker.fetch(new Request(`https://portfolio.example${path}`, {
      method,
      headers: {
        Origin: "https://attacker.example",
        "Content-Type": "application/json",
      },
      body,
    }), {});
    assert.equal(response.status, 403, path);
    assert.deepEqual(await response.json(), { error: "Request origin was not accepted." }, path);
  }
});
