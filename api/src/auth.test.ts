import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodePrincipal, parseClientPrincipal } from "./auth/principal";
import type { AuthUser } from "./domain/types";

const user: AuthUser = {
  id: "user-1",
  email: "hana@example.com",
  name: "花",
  roles: ["authenticated"],
};

describe("parseClientPrincipal", () => {
  it("reads an authenticated SWA principal", () => {
    const parsed = parseClientPrincipal(encodePrincipal(user));
    assert.deepEqual(parsed, user);
  });

  it("rejects anonymous and missing principals", () => {
    assert.equal(parseClientPrincipal(null), null);
    assert.equal(parseClientPrincipal(""), null);
    assert.equal(parseClientPrincipal("not-base64-json"), null);
    const anonymous = Buffer.from(
      JSON.stringify({ userId: "anon", userRoles: ["anonymous"], userDetails: "" }),
    ).toString("base64");
    assert.equal(parseClientPrincipal(anonymous), null);
  });

  it("falls back to userDetails when claims are absent", () => {
    const header = Buffer.from(
      JSON.stringify({
        userId: "oid-9",
        userDetails: "taro@example.com",
        userRoles: ["anonymous", "authenticated"],
      }),
    ).toString("base64");
    const parsed = parseClientPrincipal(header);
    assert.equal(parsed?.id, "oid-9");
    assert.equal(parsed?.email, "taro@example.com");
    assert.equal(parsed?.name, "taro");
  });
});
