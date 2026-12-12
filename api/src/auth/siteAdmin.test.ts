import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isSiteAdminUserId, parseSiteAdminUserIds } from "./siteAdmin";

describe("parseSiteAdminUserIds", () => {
  it("accepts comma, semicolon, and whitespace separated ids", () => {
    const ids = parseSiteAdminUserIds(" a-1, b-2;c-3\nd-4 ");
    assert.deepEqual([...ids].sort(), ["a-1", "b-2", "c-3", "d-4"]);
    assert.equal(isSiteAdminUserId("b-2", ids), true);
    assert.equal(isSiteAdminUserId("missing", ids), false);
    assert.equal(isSiteAdminUserId("", ids), false);
  });

  it("returns an empty set when unset", () => {
    assert.equal(parseSiteAdminUserIds(undefined).size, 0);
    assert.equal(parseSiteAdminUserIds("").size, 0);
  });
});
