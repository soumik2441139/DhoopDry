export function cancelReason(signal: AbortSignal): void {
  if (signal.aborted)
    throw signal.reason ?? new DOMException("Request cancelled.", "AbortError");
}

// Older Android WebViews have AbortController but lack the newer AbortSignal
// helpers. Pass an explicit reason so supported implementations can
// distinguish a deadline from a user cancellation through this helper.
export function requestDeadline(parent: AbortSignal, timeoutMs: number) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(parent.reason);
  if (parent.aborted) onAbort();
  else parent.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(
    () => controller.abort(new DOMException("Request timed out.", "TimeoutError")),
    timeoutMs,
  );
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer);
      parent.removeEventListener("abort", onAbort);
    },
  };
}
