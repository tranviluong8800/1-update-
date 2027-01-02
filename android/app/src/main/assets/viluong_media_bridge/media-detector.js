(() => {
  "use strict";
  if (window.__vlMediaDetectorInstalled) return;
  window.__vlMediaDetectorInstalled = true;

  const sent = new Set();
  const isHttp = (value) => {
    try {
      const url = new URL(value, document.baseURI);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch (_) {
      return false;
    }
  };

  const report = (element) => {
    if (!element || !("currentSrc" in element)) return;
    const raw = element.currentSrc || element.src ||
      (element.querySelector && element.querySelector("source[src]")?.src) || "";
    if (!raw || !isHttp(raw) || sent.has(raw)) return;
    sent.add(raw);
    if (sent.size > 80) sent.clear();

    const type = element instanceof HTMLVideoElement ? "video" : "audio";
    const mimeType = element.getAttribute("type") ||
      element.querySelector?.("source[type]")?.getAttribute("type") || "";
    const payload = {
      type: "vlMediaCandidate",
      mediaType: type,
      url: raw,
      mimeType: mimeType,
      title: (document.title || "").slice(0, 180),
      pageUrl: location.href
    };
    try {
      browser.runtime.sendNativeMessage("viluong.media", payload);
    } catch (_) {}
  };

  const scan = (root) => {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("video,audio").forEach(report);
  };

  document.addEventListener("play", (event) => {
    if (event.target instanceof HTMLMediaElement) report(event.target);
  }, true);
  document.addEventListener("loadedmetadata", (event) => {
    if (event.target instanceof HTMLMediaElement) report(event.target);
  }, true);

  scan(document);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes" && record.target instanceof HTMLMediaElement) {
        report(record.target);
      }
      for (const node of record.addedNodes) {
        if (node instanceof HTMLMediaElement) report(node);
        else scan(node);
      }
    }
  });
  observer.observe(document.documentElement || document, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["src"]
  });
})();
