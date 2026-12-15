import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HTTP_ROUTES } from "./routes";

describe("HTTP_ROUTES", () => {
  it("has unique names and routes for Azure registration", () => {
    const names = HTTP_ROUTES.map((entry) => entry.name);
    const routes = HTTP_ROUTES.map((entry) => entry.route);
    assert.equal(new Set(names).size, names.length);
    assert.equal(new Set(routes).size, routes.length);
    assert.ok(routes.includes("events/{id}/invites"));
    assert.ok(routes.includes("push/subscriptions"));
  });
});
