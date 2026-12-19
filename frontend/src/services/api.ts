import type { components } from "../types/api.generated";
export type S = components["schemas"];
export type Point = S["GeoLocation"];
export const demo =
  import.meta.env.DEV && import.meta.env.VITE_DEV_FIXTURE_MODE === "true";
export function apiRoot(configured: string | undefined, development: boolean) {
  const value =
    configured?.trim() || (development ? "http://localhost:8000" : "");
  if (!value) throw Error("The forecast service has not been configured.");
  const url = new URL(value);
  if (
    (!development && url.protocol !== "https:") ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error(
      "Invalid forecast service address. Check the deployment configuration.",
    );
  return (
    url.origin +
    url.pathname.replace(/\/+$/, "").replace(/\/api\/v1$/, "") +
    "/api/v1"
  );
}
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
  const root = apiRoot(import.meta.env.VITE_BACKEND_URL, import.meta.env.DEV);
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await fetch(root + "/" + path, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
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
        throw Error(
          "Forecast service returned an unreadable response (HTTP " +
            response.status +
            ").",
        );
      });
      if (!response.ok) {
        if (response.status === 429)
          throw {
            ...data,
            message:
              "The forecast service is busy. Wait a moment, then try again.",
          };
        throw data;
      }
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
  const reply = await request("skyscan/profile", signal, body);
  if (reply.status === 202)
    throw Error(
      "Calibration is queued. Keep your measurements and try again later.",
    );
  if (
    !reply.data?.profile_id ||
    !reply.data.horizon ||
    !Array.isArray(reply.data.warnings)
  )
    throw Error("Incomplete horizon profile. Please retry.");
  return reply.data;
}
