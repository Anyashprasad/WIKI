import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { guardedLookup, isInScope } from "../target-policy.js";

const { NODE_ENV } = process.env;
afterEach(() => {
  process.env.NODE_ENV = NODE_ENV ?? "";
  delete process.env.ALLOW_PRIVATE_TARGETS;
});

test("scope covers the target and its subdomains only", () => {
  assert.ok(isInScope("example.com", "example.com"));
  assert.ok(isInScope("api.example.com", "www.example.com"));

  assert.ok(!isInScope("evilexample.com", "example.com"));
  assert.ok(!isInScope("other.co.uk", "shop.co.uk"));
  assert.ok(!isInScope("someone-else.github.io", "me.github.io"));
  assert.ok(!isInScope("example.com", "blog.example.com"));
});

test("production refuses private, loopback and metadata addresses", async () => {
  process.env.NODE_ENV = "production";
  for (const host of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "169.254.169.254", "[::1]", "[::ffff:127.0.0.1]", "localhost"]) {
    await assert.rejects(guardedLookup(host), /private or reserved/, host);
  }
  assert.deepEqual(await guardedLookup("8.8.8.8"), [[{ address: "8.8.8.8", family: 4 }]]);
});

test("private targets work in development and when explicitly allowed", async () => {
  process.env.NODE_ENV = "development";
  await guardedLookup("127.0.0.1");
  process.env.NODE_ENV = "production";
  process.env.ALLOW_PRIVATE_TARGETS = "true";
  await guardedLookup("127.0.0.1");
});
