"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

type ScrapeResult = {
  html: string;
  finalUrl: string;
  statusCode: number;
  styles: AssetSource[];
  scripts: AssetSource[];
};

type AssetKind = "css" | "javascript";

type AssetSource = {
  label: string;
  content: string;
  error?: string;
};

type ScrapedAsset = {
  url: string;
  kind: AssetKind;
  content: string;
  error?: string;
};

type AssetRequest = {
  url: string;
  kind: AssetKind;
};

type HistoryEntry = {
  id: string;
  url: string;
  selector: string;
  title: string;
  bytes: number;
  checkedAt: string;
};

type ResultOutline = {
  title: string;
  headings: { level: string; text: string }[];
  links: number;
  images: number;
  imagesWithoutAlt: number;
};

function getOutline(markup: string): ResultOutline {
  const document = new DOMParser().parseFromString(markup, "text/html");
  const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4"))
    .slice(0, 18)
    .map((heading) => ({
      level: heading.tagName.toLowerCase(),
      text: heading.textContent?.trim().replace(/\s+/g, " ") || "(empty heading)",
    }));
  const images = Array.from(document.querySelectorAll("img"));

  return {
    title: document.title || "Untitled page",
    headings,
    links: document.querySelectorAll("a[href]").length,
    images: images.length,
    imagesWithoutAlt: images.filter((image) => !image.hasAttribute("alt")).length,
  };
}

function collectAssets(markup: string, finalUrl: string) {
  const document = new DOMParser().parseFromString(markup, "text/html");
  let baseUrl = finalUrl;
  const baseHref = document.querySelector("base[href]")?.getAttribute("href");
  if (baseHref) {
    try {
      baseUrl = new URL(baseHref, finalUrl).href;
    } catch {
      baseUrl = finalUrl;
    }
  }

  const styles: AssetSource[] = Array.from(document.querySelectorAll("style"))
    .map((element, index) => ({ label: `Inline style ${index + 1}`, content: element.textContent || "" }))
    .filter((source) => source.content.trim());
  const scripts: AssetSource[] = [];
  const requests: AssetRequest[] = [];
  const seen = new Set<string>();

  const addRequest = (value: string, kind: AssetKind) => {
    if (requests.length >= 12) return;
    try {
      const assetUrl = new URL(value, baseUrl);
      if (assetUrl.protocol !== "http:" && assetUrl.protocol !== "https:") return;
      assetUrl.hash = "";
      const url = assetUrl.href;
      const key = `${kind}:${url}`;
      if (seen.has(key)) return;
      seen.add(key);
      requests.push({ url, kind });
    } catch {
      return;
    }
  };

  document.querySelectorAll("link[rel~='stylesheet'][href]").forEach((element) => {
    addRequest(element.getAttribute("href") || "", "css");
  });

  document.querySelectorAll("script").forEach((element, index) => {
    const type = element.getAttribute("type")?.trim().toLowerCase();
    const isJavaScript = !type || type === "module" || /^(text|application)\/(java|ecma)script(?:;|$)/.test(type);
    const source = element.getAttribute("src");
    if (source) {
      if (isJavaScript) addRequest(source, "javascript");
    } else if (isJavaScript) {
      const content = element.textContent || "";
      if (content.trim()) scripts.push({ label: `Inline script ${index + 1}`, content });
    }
  });

  return { styles, scripts, requests };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function AssetPanel({ title, sources }: { title: string; sources: AssetSource[] }) {
  return (
    <section className="panel asset-panel" aria-label={`${title} source`}>
      <div className="panel-heading">
        <h2>{title}</h2>
        <span className="panel-kicker">{sources.length} {sources.length === 1 ? "SOURCE" : "SOURCES"}</span>
      </div>
      <div className="asset-panel__body">
        {sources.length ? sources.map((source, index) => (
          <article className="asset-source" key={`${source.label}-${index}`}>
            <div className="asset-source__heading">
              <span>{source.label}</span>
              <span>{source.error || formatBytes(new Blob([source.content]).size)}</span>
            </div>
            {source.error ? <p className="asset-source__error">{source.error}</p> : (
              <pre className="source-code"><code>{source.content}</code></pre>
            )}
          </article>
        )) : (
          <p className="asset-panel__empty">No {title.toLowerCase()} found on this page.</p>
        )}
      </div>
    </section>
  );
}

function getPageLabel(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function AsciiBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cellWidth = 12;
    const cellHeight = 16;
    const ramp = "@%#*+=-:. ";
    const fieldGlyphs = "01<>[]{}()/\\|!?+-";
    const expressions = ["^ ^", "X X", "> <", "- -", "$ $", "! !"];
    let randomState = (Math.floor(performance.now() * 1_000) ^ (window.innerWidth << 12) ^ window.innerHeight) >>> 0;
    if (randomState === 0) randomState = 0x6d2b79f5;
    const random = () => {
      randomState ^= randomState << 13;
      randomState ^= randomState >>> 17;
      randomState ^= randomState << 5;
      return (randomState >>> 0) / 0x1_0000_0000;
    };
    const glitchInterval = () => 1_000 + random() * 59_000;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let animationFrame = 0;
    let expressionIndex = Math.floor(random() * expressions.length);
    let nextExpressionAt = performance.now() + 2_400 + random() * 2_100;
    let nextGlitchAt = performance.now() + glitchInterval();
    let glitchUntil = 0;
    let nextTearAt = performance.now() + 900 + random() * 2_000;
    let tearUntil = 0;
    let pointerX = -1_000;
    let pointerY = -1_000;
    let pointerMovedAt = 0;
    let rippleX = 0;
    let rippleY = 0;
    let rippleStartedAt = 0;

    const triggerGlitch = (x = width / 2, y = height / 2, time = performance.now()) => {
      if (motionPreference.matches) return;
      let nextExpression = Math.floor(random() * expressions.length);
      if (nextExpression === expressionIndex) nextExpression = (nextExpression + 1) % expressions.length;
      expressionIndex = nextExpression;
      glitchUntil = time + 720;
      nextExpressionAt = time + 2_700 + random() * 1_800;
      rippleX = x;
      rippleY = y;
      rippleStartedAt = time;
    };

    const onPointerMove = (event: PointerEvent) => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerMovedAt = performance.now();
      rippleX = event.clientX;
      rippleY = event.clientY;
      rippleStartedAt = pointerMovedAt;
    };
    const maskPoint = (x: number, y: number, centerX: number, centerY: number, maskWidth: number, maskHeight: number) => {
      const nx = (x - centerX) / (maskWidth / 2);
      const ny = (y - centerY) / (maskHeight / 2);
      const radial = Math.sqrt(nx * nx * 0.88 + ny * ny);
      const angle = Math.atan2(ny, nx);
      const edge = 0.82 + Math.cos(angle * 14) * 0.12;
      return { inside: radial < edge, rim: radial > edge - 0.065, radial, edge, nx, ny };
    };

    const draw = (time: number) => {
      if (!motionPreference.matches && time >= nextExpressionAt) {
        expressionIndex = (expressionIndex + 1 + Math.floor(random() * (expressions.length - 1))) % expressions.length;
        glitchUntil = time + 180;
        nextExpressionAt = time + 2_400 + random() * 2_100;
      }
      if (!motionPreference.matches && time >= nextGlitchAt) {
        const pointerIsFresh = pointerMovedAt > 0 && time - pointerMovedAt < 1_000;
        triggerGlitch(pointerIsFresh ? pointerX : width / 2, pointerIsFresh ? pointerY : height / 2, time);
        nextGlitchAt = time + glitchInterval();
      }
      if (!motionPreference.matches && time >= nextTearAt) {
        tearUntil = time + 90;
        nextTearAt = time + 950 + random() * 2_000;
      }

      context.clearRect(0, 0, width, height);
      context.font = `${cellHeight - 2}px "Courier New", monospace`;
      context.textBaseline = "top";

      const pointerAge = time - pointerMovedAt;
      const pointerWeight = Math.max(0, 1 - pointerAge / 1_000);
      const parallaxX = pointerWeight ? ((pointerX / Math.max(1, width)) - 0.5) * 18 : 0;
      const parallaxY = pointerWeight ? ((pointerY / Math.max(1, height)) - 0.5) * 12 : 0;
      const centerX = width / 2 + parallaxX;
      const centerY = height * 0.47 + parallaxY + Math.sin(time * 0.0012) * 3;
      const maskWidth = Math.min(width * 0.62, 720);
      const maskHeight = Math.min(height * 0.58, 510);
      const columns = Math.ceil(width / cellWidth);
      const rows = Math.ceil(height / cellHeight);
      const glitching = time < glitchUntil;
      const rippleAge = time - rippleStartedAt;
      const rippleRadius = rippleAge * 0.48;

      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const x = column * cellWidth;
          const y = row * cellHeight;
          const mask = maskPoint(x, y, centerX, centerY, maskWidth, maskHeight);
          const cursorDistance = Math.hypot(x - rippleX, y - rippleY);
          const ripple = rippleAge < 900 && Math.abs(cursorDistance - rippleRadius) < 13;

          if (mask.inside) {
            const density = Math.max(0, Math.min(1, 1 - mask.radial / mask.edge));
            const rampIndex = Math.min(ramp.length - 1, Math.floor((1 - density) * (ramp.length - 1)));
            const visor = Math.abs(mask.ny + 0.08) < 0.17 && Math.abs(mask.nx) < 0.75;
            const glyph = mask.rim
              ? "^"
              : visor
                ? ramp[Math.floor(random() * 5)]
                : ramp[rampIndex];
            context.globalAlpha = mask.rim ? 0.86 : visor ? 0.4 : 0.24 + density * 0.28;
            context.fillStyle = mask.rim || visor ? "#FFFFFF" : "#888888";
            context.fillText(glyph, x, y);
          } else if (random() < (glitching ? 0.34 : ripple ? 0.5 : 0.045)) {
            context.globalAlpha = glitching ? 0.65 : ripple ? 0.5 : 0.2;
            context.fillStyle = random() > 0.88 ? "#FFFFFF" : "#888888";
            context.fillText(fieldGlyphs[Math.floor(random() * fieldGlyphs.length)], x, y);
          }
        }
      }

      const visorY = centerY - maskHeight * 0.08;
      const visorWidth = maskWidth * 0.7;
      context.globalAlpha = glitching ? 0.82 : 0.62;
      context.fillStyle = "#000000";
      context.fillRect(centerX - visorWidth / 2, visorY - 5, visorWidth, cellHeight * 2.2);
      context.strokeStyle = "#888888";
      context.lineWidth = 1;
      context.strokeRect(centerX - visorWidth / 2, visorY - 5, visorWidth, cellHeight * 2.2);
      context.font = `bold ${Math.max(22, Math.min(38, maskWidth * 0.075))}px "Courier New", monospace`;
      context.fillStyle = "#FFFFFF";
      context.globalAlpha = glitching ? 1 : 0.92;
      const expression = expressions[expressionIndex];
      context.fillText(expression, centerX - context.measureText(expression).width / 2, visorY - 1);

      context.font = `${cellHeight}px "Courier New", monospace`;
      context.globalAlpha = 0.78;
      context.fillStyle = "#888888";
      context.fillText("/###\\", centerX - 24, centerY + maskHeight * 0.22);

      if (time < tearUntil || glitching) {
        context.globalAlpha = glitching ? 0.48 : 0.3;
        context.fillStyle = "#FFFFFF";
        const tears = glitching ? 5 : 2;
        for (let index = 0; index < tears; index += 1) {
          const tearY = random() * height;
          const tearX = random() * width * 0.18;
          context.fillRect(tearX, tearY, width * (0.25 + random() * 0.62), 1);
        }
      }

      context.globalAlpha = 1;
    };

    const resize = () => {
      const bounds = canvas.parentElement?.getBoundingClientRect();
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.round(bounds?.width || window.innerWidth);
      height = Math.round(bounds?.height || window.innerHeight);
      canvas.width = Math.floor(width * pixelRatio);
      canvas.height = Math.floor(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      draw(performance.now());
    };

    const animate = (time: number) => {
      const bounds = canvas.parentElement?.getBoundingClientRect();
      const nextWidth = Math.round(bounds?.width || window.innerWidth);
      const nextHeight = Math.round(bounds?.height || window.innerHeight);
      const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      if (nextWidth !== width || nextHeight !== height || nextPixelRatio !== pixelRatio) resize();
      draw(time);
      animationFrame = window.requestAnimationFrame(animate);
    };

    const syncMotion = () => {
      window.cancelAnimationFrame(animationFrame);
      if (motionPreference.matches) {
        draw(performance.now());
      } else {
        animationFrame = window.requestAnimationFrame(animate);
      }
    };

    const handlePreferenceChange = () => syncMotion();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") resize();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(canvas.parentElement ?? canvas);
    resize();
    syncMotion();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    motionPreference.addEventListener("change", handlePreferenceChange);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionPreference.removeEventListener("change", handlePreferenceChange);
    };
  }, []);

  return (
    <div className="ascii-backdrop" aria-hidden="true">
      <canvas className="ascii-backdrop__canvas" ref={canvasRef} />
    </div>
  );
}

export default function KissperConsole() {
  const [url, setUrl] = useState("");
  const [selector, setSelector] = useState("");
  const [view, setView] = useState<"scrape" | "history">("scrape");
  const [result, setResult] = useState<ScrapeResult | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [resultTab, setResultTab] = useState<"source" | "outline">("source");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setReducedMotion(preference.matches);
    syncPreference();
    preference.addEventListener("change", syncPreference);
    return () => preference.removeEventListener("change", syncPreference);
  }, []);

  async function scrape(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);

    const enteredUrl = url.trim();
    const targetUrl = enteredUrl.includes("://") ? enteredUrl : `https://${enteredUrl}`;

    try {
      const response = await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl }),
      });
      const payload = (await response.json()) as { html: string; finalUrl: string; statusCode: number; error?: string };

      if (!response.ok) throw new Error(payload.error || "The page could not be fetched.");

      let html = payload.html;
      if (selector.trim()) {
        const parsedPage = new DOMParser().parseFromString(html, "text/html");
        let selectedElement: Element | null;
        try {
          selectedElement = parsedPage.querySelector(selector.trim());
        } catch {
          throw new Error("That CSS selector is not valid. Check its syntax and try again.");
        }
        if (!selectedElement) throw new Error("No element matched that CSS selector on the fetched page.");
        html = selectedElement.outerHTML;
      }

      const parsedAssets = collectAssets(payload.html, payload.finalUrl);
      let fetchedAssets: ScrapedAsset[] = [];
      let assetFetchFailed = false;
      if (parsedAssets.requests.length) {
        try {
          const assetResponse = await fetch("/api/scrape", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ assets: parsedAssets.requests }),
          });
          if (assetResponse.ok) {
            const assetPayload = (await assetResponse.json()) as { assets: ScrapedAsset[] };
            fetchedAssets = assetPayload.assets;
          } else {
            assetFetchFailed = true;
          }
        } catch {
          assetFetchFailed = true;
        }
      }

      const externalAssets = assetFetchFailed
        ? parsedAssets.requests.map((asset) => ({
          url: asset.url,
          kind: asset.kind,
          content: "",
          error: "External asset request failed.",
        }))
        : fetchedAssets;
      const styles = [
        ...parsedAssets.styles,
        ...externalAssets.filter((asset) => asset.kind === "css").map((asset) => ({ label: asset.url, content: asset.content, error: asset.error })),
      ];
      const scripts = [
        ...parsedAssets.scripts,
        ...externalAssets.filter((asset) => asset.kind === "javascript").map((asset) => ({ label: asset.url, content: asset.content, error: asset.error })),
      ];

      setResult({ ...payload, html, styles, scripts });
      setResultTab("source");
      setNotice(assetFetchFailed
        ? `HTML received with status ${payload.statusCode}; external assets could not be fetched.`
        : `Page source received with status ${payload.statusCode}.`);
      setHistory((previous) => [{
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        url: payload.finalUrl,
        selector: selector.trim(),
        title: getOutline(html).title,
        bytes: new Blob([html]).size,
        checkedAt: new Date().toISOString(),
      }, ...previous].slice(0, 12));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The page could not be fetched.");
    } finally {
      setLoading(false);
    }
  }

  async function copySource() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.html);
      setNotice("HTML copied to the clipboard.");
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  function downloadSource() {
    if (!result) return;
    const file = new Blob([result.html], { type: "text/html;charset=utf-8" });
    const downloadUrl = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = downloadUrl;
    anchor.download = `${getPageLabel(result.finalUrl).replace(/[^a-z0-9.-]/gi, "_")}.html`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1_000);
    setNotice("HTML download started.");
  }

  function loadHistoryEntry(entry: HistoryEntry) {
    setUrl(entry.url);
    setSelector(entry.selector);
    setError("");
    setNotice("URL and selector loaded. Run the scrape to fetch current HTML.");
    setView("scrape");
  }

  const outline = result ? getOutline(result.html) : null;

  return (
    <div className="app-shell">
      <AsciiBackdrop />
      <header className="topbar">
        <a className="wordmark" href="#main" aria-label="Kissper scraper home">
          <span className="wordmark__glyph" aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 180 180"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <mask
                id="nextjs-logo-mask"
                style={{ maskType: "alpha" }}
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="180"
                height="180"
              >
                <circle cx="90" cy="90" r="90" fill="black" />
              </mask>
              <g mask="url(#nextjs-logo-mask)">
                <circle cx="90" cy="90" r="90" fill="currentColor" />
                <path
                  d="M149.508 157.52L69.142 54H54V125.97H66.1136V69.3836L139.999 164.845C143.333 162.614 146.509 160.165 149.508 157.52Z"
                  fill="var(--background)"
                />
                <rect x="115" y="54" width="12" height="72" fill="var(--background)" />
              </g>
            </svg>
          </span>
          <span>Kissper</span>
        </a>
        <span className="topbar__note">PUBLIC WEB / READ ONLY</span>
      </header>

      <main className="page-wrap" id="main">
        <div className="menu-layout">
          <aside className="menu-rail">
            <p className="menu-rail__label">KSP / MENU</p>
            <nav className="workspace-nav" aria-label="Workspace views">
              <button className="rail-button" type="button" aria-current={view === "scrape" ? "page" : undefined} onClick={() => setView("scrape")}>
                <span className="rail-button__number">01</span><span>Scrape</span>
              </button>
              <button className="rail-button" type="button" aria-current={view === "history" ? "page" : undefined} onClick={() => setView("history")}>
                <span className="rail-button__number">02</span><span>Run history{history.length ? ` (${history.length})` : ""}</span>
              </button>
            </nav>
            <div className="menu-rail__foot">
              <span>PUBLIC WEB</span>
              <span>READ ONLY / GET</span>
            </div>
          </aside>

          <div className="work-area">
            <div className="page-heading">
              <div>
                <p className="eyebrow">KISSPER / OPERATOR CONSOLE</p>
                <h1>{view === "scrape" ? "Scrape public page source." : "Run history."}</h1>
                <p className="page-heading__copy">
                  {view === "scrape"
                    ? "Pull HTML, CSS, and JavaScript from a public URL, or isolate one HTML element with a CSS selector."
                    : "Recent requests stay in this browser session. Select one to load its URL and selector."}
                </p>
              </div>
              <div className="page-heading__tools">
                <div className={`scene-state${reducedMotion ? " scene-state--reduced" : ""}`}>
                  <span className="scene-state__glyph" aria-hidden="true">{reducedMotion ? "0/0" : "[01]"}</span>
                  <span>{reducedMotion ? "STATIC / OS SETTING" : "ASCII FIELD / LIVE"}</span>
                </div>
              </div>
            </div>

            {view === "scrape" ? (
              <div className="scrape-layout">
            <section className="panel form-panel" aria-labelledby="request-heading">
              <div className="panel-heading">
                <h2 id="request-heading">Target input</h2>
                <span className="panel-kicker">INGRESS / 01</span>
              </div>
              <form className="scrape-form" onSubmit={scrape}>
                <div className="field">
                  <label className="field-label" htmlFor="target-url">Page URL</label>
                  <input
                    className="text-input"
                    id="target-url"
                    name="url"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    placeholder="https://example.com/page"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    required
                  />
                  <p className="field-hint">Enter a public HTTP or HTTPS address.</p>
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="css-selector">CSS selector <span>(optional)</span></label>
                  <input className="text-input" id="css-selector" name="selector" type="text" placeholder="main article" value={selector} onChange={(event) => setSelector(event.target.value)} />
                  <p className="field-hint">Leave empty to return the full document.</p>
                </div>
                {error && <p className="field-error" role="alert">{error}</p>}
                <button className="primary-button" type="submit" disabled={loading || !url.trim()}>
                  {loading ? "Fetching page..." : "Scrape page"}
                </button>
                <p className="request-note" aria-live="polite">
                  {loading ? "Connecting to the public page. This can take a few seconds." : notice}
                </p>
              </form>
              <p className="policy-line" aria-label="Request limits">
                <span>GET only</span><span>Public hosts</span><span>2 MB HTML cap</span><span>12 assets / 256 KB each</span>
              </p>
            </section>

            <section className="panel result-panel" aria-labelledby="result-heading">
              <div className="panel-heading result-heading">
                <div className="result-heading__title">
                  {result && <span className="result-dot" aria-hidden="true" />}
                  <h2 id="result-heading">{result ? getPageLabel(result.finalUrl) : "Raw response"}</h2>
                </div>
                <div className="result-heading__actions">
                  {result && <>
                    <button className="quiet-button" type="button" onClick={copySource}>Copy</button>
                    <button className="quiet-button" type="button" onClick={downloadSource}>Download</button>
                    <button className="quiet-button" type="button" onClick={() => { setResult(null); setNotice("Result cleared."); }}>Clear</button>
                  </>}
                </div>
              </div>
              <div className="result-tools">
                <div className="view-tabs" aria-label="Result view">
                  <button className="tab-button" type="button" aria-pressed={resultTab === "source"} onClick={() => setResultTab("source")}>HTML source</button>
                  <button className="tab-button" type="button" aria-pressed={resultTab === "outline"} onClick={() => setResultTab("outline")}>Page outline</button>
                </div>
                {result && <span className="panel-kicker">{formatBytes(new Blob([result.html]).size)}</span>}
              </div>
              {result && <div className="result-meta">
                <span>HTTP {result.statusCode}</span>
                <span>{formatBytes(new Blob([result.html]).size)}</span>
                <span>{result.finalUrl}</span>
              </div>}
              <div className="result-body" aria-live="polite">
                {!result ? (
                  <div className="empty-state">
                    <p className="empty-state__tag">{loading ? "SIGNAL / RECEIVING" : "SIGNAL / IDLE"}</p>
                    <h3>{loading ? "Waiting for the response" : "No source in buffer"}</h3>
                    <p>{loading ? "The request is in progress." : "Enter a public page URL to load its HTML into this pane."}</p>
                  </div>
                ) : resultTab === "source" ? (
                  <pre className="source-code"><code>{result.html}</code></pre>
                ) : outline ? (
                  <div className="outline-view">
                    <h3>DOCUMENT TITLE</h3>
                    <p className="outline-title">{outline.title}</p>
                    <h3>HEADINGS</h3>
                    {outline.headings.length ? <ul className="outline-list">
                      {outline.headings.map((heading, index) => <li key={`${heading.level}-${index}`}>
                        <code>{heading.level}</code><span>{heading.text}</span>
                      </li>)}
                    </ul> : <p className="field-hint">No heading elements were found.</p>}
                    <div className="outline-counts">
                      <span>{outline.links} links</span><span>{outline.images} images</span><span>{outline.imagesWithoutAlt} images without alt text</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>
            {result && <div className="asset-panels">
              <AssetPanel title="CSS" sources={result.styles} />
              <AssetPanel title="JavaScript" sources={result.scripts} />
            </div>}
              </div>
            ) : (
              <section className="panel history-panel" aria-labelledby="history-heading">
            <div className="panel-heading">
              <h2 id="history-heading">Recent requests</h2>
              {history.length > 0 && <button className="quiet-button" type="button" onClick={() => setHistory([])}>Clear history</button>}
            </div>
            {history.length === 0 ? (
              <div className="history-empty">
                <h3>No requests in this session</h3>
                <p>Completed scrapes will appear here until this page is refreshed.</p>
              </div>
            ) : (
              <div className="history-list">
                {history.map((entry) => <div className="history-row" key={entry.id}>
                  <div>
                    <p className="history-row__title">{getPageLabel(entry.url)}</p>
                    <p className="history-row__meta">
                      <span>{entry.selector || "Full document"}</span>
                      <span>{formatBytes(entry.bytes)}</span>
                      <span>{new Date(entry.checkedAt).toLocaleTimeString()}</span>
                    </p>
                  </div>
                  <button className="history-load" type="button" onClick={() => loadHistoryEntry(entry)}>Load URL</button>
                </div>)}
              </div>
            )}
              </section>
            )}
            <span className="sr-only" role="status">{notice}</span>
          </div>
        </div>
      </main>
    </div>
  );
}
