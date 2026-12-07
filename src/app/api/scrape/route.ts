import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_ASSET_BYTES = 256 * 1024;
const MAX_ASSETS = 12;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 8_000;
const TOTAL_TIMEOUT_MS = 15_000;

type AssetKind = "css" | "javascript";

class ScrapeError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function isPublicIpv4(address: string) {
  const octets = address.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  const [first, second, third] = octets;
  if (
    first === 0 || first === 10 || first === 127 || first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && (second === 0 || second === 168)) ||
    (first === 192 && second === 88) ||
    (first === 198 && (second === 18 || second === 19 || second === 51)) ||
    (first === 203 && second === 0 && third === 113)
  ) {
    return false;
  }

  return true;
}

function isPublicAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return isPublicIpv4(address);
  if (family !== 6) return false;

  const normalized = address.toLowerCase();
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    return isIP(mapped) === 4 && isPublicIpv4(mapped);
  }

  const firstGroup = Number.parseInt(normalized.split(":")[0] || "0", 16);
  return (firstGroup & 0xe000) === 0x2000 &&
    !normalized.startsWith("2001:0:") &&
    !normalized.startsWith("2001:db8:") &&
    !normalized.startsWith("2002:");
}

async function validateTarget(target: URL) {
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ScrapeError("Use an HTTP or HTTPS page URL.");
  }
  if (target.username || target.password) {
    throw new ScrapeError("URLs containing a username or password are not accepted.");
  }
  if ((target.protocol === "http:" && target.port && target.port !== "80") ||
      (target.protocol === "https:" && target.port && target.port !== "443")) {
    throw new ScrapeError("Only the standard HTTP and HTTPS ports are accepted.");
  }

  const hostname = target.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new ScrapeError("The address must point to a public website.");
  }

  let addresses: LookupAddress[];
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ScrapeError("The website address could not be resolved.", 422);
  }

  const publicAddress = addresses.find((entry) => isPublicAddress(entry.address));
  if (!publicAddress) {
    throw new ScrapeError("The address does not resolve to a public website.");
  }

  return publicAddress;
}

function readPublicPage(target: URL, address: string, family: number, signal: AbortSignal, maxBytes = MAX_RESPONSE_BYTES) {
  return new Promise<{ statusCode: number; contentType: string; body: string; location?: string }>((resolve, reject) => {
    const pinnedLookup: LookupFunction = (_hostname, _options, callback) => {
      if (typeof _options === "object" && _options !== null && "all" in _options && _options.all) {
        callback(null, [{ address, family }]);
        return;
      }
      callback(null, address, family);
    };
    const request = (target.protocol === "https:" ? httpsRequest : httpRequest)(target, {
      method: "GET",
      headers: {
        Accept: "*/*",
        "User-Agent": "Kissper public page reader",
      },
      lookup: pinnedLookup,
    });

    let settled = false;
    const abortRequest = () => request.destroy(new Error("Request timed out."));
    const timeout = setTimeout(abortRequest, REQUEST_TIMEOUT_MS);
    const finishWithError = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abortRequest);
      reject(error);
    };

    signal.addEventListener("abort", abortRequest, { once: true });
    if (signal.aborted) abortRequest();

    request.on("response", (response) => {
      const statusCode = response.statusCode || 502;
      const contentType = response.headers["content-type"] || "";
      const location = response.headers.location;

      if ([301, 302, 303, 307, 308].includes(statusCode) && location) {
        response.resume();
        response.on("end", () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          signal.removeEventListener("abort", abortRequest);
          resolve({ statusCode, contentType, body: "", location });
        });
        return;
      }

      const declaredLength = Number(response.headers["content-length"] || 0);
      if (declaredLength > maxBytes) {
        response.destroy();
        finishWithError(new ScrapeError("The response exceeds its size limit.", 413));
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      response.on("data", (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          response.destroy();
          finishWithError(new ScrapeError("The response exceeds its size limit.", 413));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal.removeEventListener("abort", abortRequest);
        resolve({ statusCode, contentType, body: Buffer.concat(chunks).toString("utf8") });
      });
      response.on("error", finishWithError);
    });

    request.on("error", finishWithError);
    request.end();
  });
}

async function fetchAsset(asset: { url: string; kind: AssetKind }, signal: AbortSignal) {
  let target: URL;
  try {
    target = new URL(asset.url);
  } catch {
    throw new ScrapeError("The asset URL is invalid.");
  }

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
    const address = await validateTarget(target);
    const response = await readPublicPage(target, address.address, address.family, signal, MAX_ASSET_BYTES);

    if (response.location) {
      if (redirectCount === MAX_REDIRECTS) {
        throw new ScrapeError("The asset redirected too many times.", 502);
      }
      const nextTarget = new URL(response.location, target);
      if (target.protocol === "https:" && nextTarget.protocol !== "https:") {
        throw new ScrapeError("An HTTPS asset cannot redirect to an insecure HTTP asset.", 502);
      }
      target = nextTarget;
      continue;
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw new ScrapeError(`The asset returned HTTP ${response.statusCode}.`, 502);
    }
    if (/^text\/html(?:;|$)/i.test(response.contentType)) {
      throw new ScrapeError("The asset URL returned an HTML document.", 415);
    }
    return { url: asset.url, kind: asset.kind, content: response.body };
  }

  throw new ScrapeError("The asset could not be fetched.", 502);
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 32_768) {
    return Response.json({ error: "The request is too large." }, { status: 413 });
  }

  let input: { url?: unknown; assets?: unknown };
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Send a valid page URL." }, { status: 400 });
  }

  if (Array.isArray(input.assets)) {
    if (input.assets.length > MAX_ASSETS) {
      return Response.json({ error: `A maximum of ${MAX_ASSETS} external assets can be fetched per request.` }, { status: 413 });
    }
    if (!input.assets.every((asset) =>
      typeof asset === "object" && asset !== null &&
      "url" in asset && typeof asset.url === "string" && asset.url.length <= 2_048 &&
      "kind" in asset && (asset.kind === "css" || asset.kind === "javascript")
    )) {
      return Response.json({ error: "The asset request is invalid." }, { status: 400 });
    }

    const assets = input.assets as { url: string; kind: AssetKind }[];
    const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
    const results = await Promise.all(assets.map(async (asset) => {
      try {
        return await fetchAsset(asset, signal);
      } catch (caught) {
        return {
          url: asset.url,
          kind: asset.kind,
          content: "",
          error: caught instanceof ScrapeError ? caught.message : "The asset could not be reached.",
        };
      }
    }));

    return Response.json({ assets: results }, { headers: { "Cache-Control": "no-store" } });
  }

  if (typeof input.url !== "string" || input.url.length > 2_048) {
    return Response.json({ error: "Enter a page URL under 2,048 characters." }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(input.url);
  } catch {
    return Response.json({ error: "Enter a valid HTTP or HTTPS page URL." }, { status: 400 });
  }

  const signal = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
  try {
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      const address = await validateTarget(target);
      const response = await readPublicPage(target, address.address, address.family, signal);

      if (response.location) {
        if (redirectCount === MAX_REDIRECTS) {
          throw new ScrapeError("The page redirected too many times.", 502);
        }
        const nextTarget = new URL(response.location, target);
        if (target.protocol === "https:" && nextTarget.protocol !== "https:") {
          throw new ScrapeError("An HTTPS page cannot redirect to an insecure HTTP page.", 502);
        }
        target = nextTarget;
        continue;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new ScrapeError(`The website returned HTTP ${response.statusCode}.`, 502);
      }
      if (!/^(text\/html|application\/xhtml\+xml)(;|$)/i.test(response.contentType)) {
        throw new ScrapeError("The address responded with a non-HTML document.", 415);
      }

      return Response.json(
        { html: response.body, finalUrl: target.href, statusCode: response.statusCode },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    throw new ScrapeError("The page could not be fetched.", 502);
  } catch (caught) {
    if (caught instanceof ScrapeError) {
      return Response.json({ error: caught.message }, { status: caught.status });
    }
    if (signal.aborted) {
      return Response.json({ error: "The request timed out. Try the page again." }, { status: 504 });
    }
    return Response.json({ error: "The website could not be reached. Check the URL and try again." }, { status: 502 });
  }
}
