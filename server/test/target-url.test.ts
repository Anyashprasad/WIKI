import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeTargetUrl } from "../../client/src/lib/target-url";

test("accepts hosts with or without a scheme, port, path and query", () => {
  assert.equal(normalizeTargetUrl(" example.com "), "https://example.com/");
  assert.equal(normalizeTargetUrl("http://localhost:8088"), "http://localhost:8088/");
  assert.equal(normalizeTargetUrl("https://my.technology/a?id=1&b=2"), "https://my.technology/a?id=1&b=2");
});

test("rejects everything else", () => {
  for (const input of ["", "hello", "two words.com", "ftp://example.com", "javascript:alert(1)"]) {
    assert.equal(normalizeTargetUrl(input), null, input);
  }
});
