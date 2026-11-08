import assert from "node:assert/strict";
import test from "node:test";
import { decideFollowUp } from "../src/follow_up_policy.js";

test("holds a legal follow-up before its due hour", () => {
  const now = new Date("2026-09-25T09:00:00.000Z");
  assert.equal(decideFollowUp("2026-09-25T13:00:00.000Z", now), "wait");
});

test("delivers a signed-document follow-up at its due hour", () => {
  const now = new Date("2026-09-25T13:00:00.000Z");
  assert.equal(decideFollowUp("2026-09-25T13:00:00.000Z", now), "deliver");
});
