import { CapacitorHttp, registerPlugin } from "@capacitor/core";
import { addProtocol } from "maplibre-gl";
import { androidMapKey, mapStyleUrl } from "./mapConfig";
import { cancelReason } from "./requestDeadline";

const protocol = "dhoopdry-maps";
const identity = registerPlugin<{
  getIdentity(): Promise<{ packageName: string; fingerprint: string }>;
}>("DhoopDryMapIdentity");
let appIdentity: ReturnType<typeof identity.getIdentity> | undefined;

export function isLocationMapsResource(url: URL) {
  if (!mapStyleUrl) return false;
  const style = new URL(mapStyleUrl);
  return url.protocol === "https:" && !url.username && !url.password &&
    url.origin === style.origin &&
    /^maps\.geo\.[a-z0-9-]+\.(?:amazonaws\.com|api\.aws)$/.test(url.hostname) &&
    url.pathname.startsWith("/v2/");
}

export function androidMapRequest(url: URL) {
  return protocol + url.href.slice("https".length);
}

export function registerAndroidMapTransport() {
  addProtocol(protocol, async (request, controller) => {
    cancelReason(controller.signal);
    const url = new URL("https" + request.url.slice(protocol.length));
    if (!androidMapKey || !isLocationMapsResource(url)) throw Error("Map resource is unavailable");
    url.searchParams.set("key", androidMapKey);
    try {
      appIdentity ??= identity.getIdentity().catch((error: unknown) => {
        appIdentity = undefined;
        throw error;
      });
      const app = await appIdentity;
      cancelReason(controller.signal);
      const json = request.type === "json";
      const response = await CapacitorHttp.get({
        url: url.href, disableRedirects: true, connectTimeout: 5000, readTimeout: 8000,
        responseType: json ? "json" : "arraybuffer",
        headers: { "X-Android-Package": app.packageName, "X-Android-Cert": app.fingerprint },
      });
      cancelReason(controller.signal);
      if (response.status < 200 || response.status >= 300) {
        throw Error(response.status === 403 ? "Map authorization denied" : "Map resource is unavailable");
      }
      return { data: json ? response.data
        : Uint8Array.from(atob(response.data), (byte) => byte.charCodeAt(0)).buffer };
    } catch (error) {
      cancelReason(controller.signal);
      throw Error(error instanceof Error && error.message === "Map authorization denied"
        ? "Map authorization denied" : "Map resource is unavailable");
    }
  });
}
