export interface StreamProbeResult {
  reachable: boolean;
  frame_blocked: boolean;
  status: number | null;
  reason: string | null;
}

export async function probeStreamUrl(url: string): Promise<StreamProbeResult> {
  const trimmed = url.trim();
  if (!trimmed) {
    return {
      reachable: false,
      frame_blocked: false,
      status: null,
      reason: "No streaming URL is configured yet.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return {
        reachable: false,
        frame_blocked: false,
        status: null,
        reason: "Stream URL must use HTTPS to load inside mobile browsers.",
      };
    }
  } catch {
    return {
      reachable: false,
      frame_blocked: false,
      status: null,
      reason: "The configured streaming URL is invalid.",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(parsed.toString(), {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "CloudRig-StreamCheck/1.0",
      },
      cache: "no-store",
    });

    const xfo = (res.headers.get("x-frame-options") || "").toLowerCase();
    const csp = (res.headers.get("content-security-policy") || "").toLowerCase();

    let frameBlocked = false;
    if (xfo.includes("deny") || xfo.includes("sameorigin")) {
      frameBlocked = true;
    } else if (csp.includes("frame-ancestors")) {
      const match = csp.match(/frame-ancestors\s+([^;]+)/);
      if (match) {
        const value = match[1].trim();
        if (value === "'none'" || value === "'self'") {
          frameBlocked = true;
        }
      }
    }

    if (res.status >= 500) {
      return {
        reachable: false,
        frame_blocked: frameBlocked,
        status: res.status,
        reason: `Stream server returned HTTP ${res.status}. The host tunnel or moonlight-web service may be offline.`,
      };
    }

    if (res.status === 404) {
      return {
        reachable: false,
        frame_blocked: frameBlocked,
        status: res.status,
        reason:
          "Stream tunnel URL not found (HTTP 404). Update it with the active Cloudflare Tunnel URL.",
      };
    }

    if (frameBlocked) {
      return {
        reachable: true,
        frame_blocked: true,
        status: res.status,
        reason:
          "The stream server blocks iframe embedding (X-Frame-Options / CSP).",
      };
    }

    return {
      reachable: true,
      frame_blocked: false,
      status: res.status,
      reason: null,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      reachable: false,
      frame_blocked: false,
      status: null,
      reason: isAbort
        ? "Stream server timed out after 5 seconds."
        : "Stream tunnel is unreachable or expired. Ask the admin to restart the host stack.",
    };
  } finally {
    clearTimeout(timeout);
  }
}
