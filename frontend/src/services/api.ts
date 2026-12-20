import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { cancelReason, requestDeadline } from "./requestDeadline";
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
    cancelReason(signal);
    const deadline = requestDeadline(signal, 40000);
    try {
      const response = await send(root + "/" + path, deadline.signal, body);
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
    } finally {
      deadline.dispose();
    }
  }
}

async function send(url: string, signal: AbortSignal, body: unknown): Promise<Response> {
  const method = body ? "POST" : "GET";
  const headers = body ? { "Content-Type": "application/json" } : undefined;
  if (Capacitor.getPlatform() !== "android") {
    return fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal });
  }

  // Only planner API calls use native networking. Browser fetch and the hosted CORS policy stay independent.
  const response = await CapacitorHttp.request({
    url, method, headers, data: body, disableRedirects: true,
    connectTimeout: 8000, readTimeout: 30000, responseType: "text",
  }).catch((cause: unknown) => {
    cancelReason(signal);
    throw new TypeError("Native forecast request failed", { cause });
  });
  // The native transport cannot cancel an in-flight request. Its response is ignored after abort or timeout.
  cancelReason(signal);
  const payload = typeof response.data === "string" ? response.data : JSON.stringify(response.data);
  const empty = [204, 205, 304].includes(response.status);
  return new Response(empty ? null : payload, { status: response.status });
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export async function plan(
  body: S["AnalysisRequest"],
  signal: AbortSignal,
  options?: { advisor?: boolean },
): Promise<S["ComparisonResult"]> {
  if (import.meta.env.DEV && demo)
    return (await import("../../../fixtures/comparison_success.json"))
      .data as S["ComparisonResult"];
  const path = "compare?resolve_geometry=true" + (options?.advisor ? "&include_advisor=true" : "");
  return (await request(path, signal, body)).data;
}
export async function requestAdvisor(
  body: S["AdvisorRequest"],
  signal: AbortSignal,
): Promise<S["AdvisorResponse"]> {
  return (await request("advisor", signal, body)).data;
}
export async function validation(
  signal: AbortSignal,
): Promise<S["ValidationSummary"]> {
  if (import.meta.env.DEV && demo)
    return (await import("../../../fixtures/validation_summary.json"))
      .data as S["ValidationSummary"];
  return (await request("validation/summary", signal)).data;
}
export async function horizonEvidence(
  body: S["HorizonRequest"],
  signal: AbortSignal,
): Promise<S["HorizonEvidence"]> {
  const { data } = await request("horizon/evidence", signal, body);
  if (!Array.isArray(data?.rays) || !Array.isArray(data?.profile?.samples))
    throw Error("The service returned incomplete horizon evidence.");
  return data;
}
export async function scan(
  body: S["SkyScanRequest"],
  signal: AbortSignal,
): Promise<S["SkyScanProfile"]> {
  if (import.meta.env.DEV && demo)
    return (await import("../../../fixtures/skyscan_profile.json"))
      .data as S["SkyScanProfile"];
  const reply = await request("skyscan/profile?preserve_gaps=true", signal, body);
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
