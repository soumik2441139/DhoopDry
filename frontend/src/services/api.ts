import type { components } from "../types/api.generated";
export type S = components["schemas"];
export type Point = S["GeoLocation"];
export const demo =
  import.meta.env.DEV && import.meta.env.VITE_DEV_FIXTURE_MODE === "true";
const base = (
  import.meta.env.VITE_BACKEND_URL || "http://localhost:8000"
).replace(/\/$/, "");
export function message(e: unknown) {
  if (e instanceof DOMException && e.name === "TimeoutError")
    return "Request timed out. Try again.";
  if (e instanceof TypeError)
    return "Cannot reach the service. Check your connection and try again.";
  const error = e as Partial<S["StructuredError"]>;
  return [
    error?.message || "Service unavailable. Try again.",
    error?.request_id,
  ]
    .filter(Boolean)
    .join(" · ");
}
async function request(path: string, signal: AbortSignal, body?: unknown) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await fetch(base + "/api/v1/" + path, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        ...(body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {}),
      });
      if (!body && !attempt && [502, 503, 504].includes(response.status)) {
        await delay(900);
        continue;
      }
      const data = await response.json().catch(() => {
        throw Error("Invalid service response");
      });
      if (!response.ok) throw data;
      return { status: response.status, data };
    } catch (e) {
      if (!body && !attempt && e instanceof TypeError) {
        await delay(900);
        continue;
      }
      throw e;
    }
  }
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export type Reply =
  | { status: 200; data: S["AnalysisResult"] }
  | { status: 202; data: S["JobAccepted"] };
export async function analyze(
  body: S["AnalysisRequest"],
  signal = new AbortController().signal,
): Promise<Reply> {
  if (import.meta.env.DEV && demo)
    return {
      status: 200,
      data: (await import("../../../fixtures/analysis_success.json"))
        .data as S["AnalysisResult"],
    };
  return request("analyze", signal, body) as Promise<Reply>;
}
export async function plan(
  body: S["AnalysisRequest"],
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  const reply = await analyze(body, signal);
  if (reply.status === 200) return reply.data;
  progress("Queued for analysis…");
  for (let i = 0; i < 45; i++) {
    await delay(1500);
    const job: S["JobStatus"] = (
      await request("jobs/" + encodeURIComponent(reply.data.job_id), signal)
    ).data;
    if (job.status === "failed") throw job.error;
    if (job.status === "completed") {
      if (job.result) return job.result;
      break;
    }
    if (job.status === "running") progress("Comparing spots…");
  }
  throw Error("No result received. Try again later.");
}
export async function validation(
  signal: AbortSignal,
): Promise<S["ValidationSummary"]> {
  if (import.meta.env.DEV && demo)
    return (await import("../../../fixtures/validation_summary.json"))
      .data as S["ValidationSummary"];
  return (await request("validation/summary", signal)).data;
}
export async function scan(
  body: S["SkyScanRequest"],
  signal: AbortSignal,
): Promise<S["SkyScanProfile"]> {
  if (import.meta.env.DEV && demo)
    return (await import("../../../fixtures/skyscan_profile.json"))
      .data as S["SkyScanProfile"];
  return (await request("skyscan/profile", signal, body)).data;
}
