import assert from "node:assert/strict";
import test from "node:test";
import { cancelReason, requestDeadline } from "../../src/services/requestDeadline.ts";

test("request deadlines work without modern AbortSignal helpers", async () => {
  const recent = [AbortSignal.any, AbortSignal.timeout, AbortSignal.prototype.throwIfAborted];
  try {
    AbortSignal.any = undefined;
    AbortSignal.timeout = undefined;
    AbortSignal.prototype.throwIfAborted = undefined;
    const parent = new AbortController();
    const deadline = requestDeadline(parent.signal, 5);
    try {
      await new Promise((resolve) => deadline.signal.addEventListener("abort", resolve, { once: true }));
      assert.throws(() => cancelReason(deadline.signal), { name: "TimeoutError" });
    } finally { deadline.dispose(); }
  } finally {
    [AbortSignal.any, AbortSignal.timeout, AbortSignal.prototype.throwIfAborted] = recent;
  }
});

test("user cancellation and disposal preserve the active request boundary", async () => {
  const parent = new AbortController();
  const active = requestDeadline(parent.signal, 1000);
  const disposed = requestDeadline(parent.signal, 5);
  disposed.dispose();
  parent.abort();
  try {
    assert.throws(() => cancelReason(active.signal), { name: "AbortError" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(disposed.signal.aborted, false);
  } finally { active.dispose(); }
});
