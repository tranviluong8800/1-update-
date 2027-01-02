(() => {
  "use strict";
  if (window.__vlMediaDetectorInstalled) return;
  window.__vlMediaDetectorInstalled = true;

  const sent = new Set();
  const isTopLevel = window.top === window;
  const isYouTubePage = () => { const host = location.hostname.toLowerCase(); return host === "youtube.com" || host.endsWith(".youtube.com"); };
  const YT_NEXT_SELECTORS = [
    "#movie_player .ytp-next-button",
    ".html5-video-player .ytp-next-button",
    "ytmusic-player-bar #next-button",
    "ytmusic-player-bar .next-button"
  ];
  const YT_PREVIOUS_SELECTORS = [
    "#movie_player .ytp-prev-button",
    ".html5-video-player .ytp-prev-button",
    "ytmusic-player-bar #previous-button",
    "ytmusic-player-bar .previous-button"
  ];
  let youtubePort = null;
  let lastYoutubeCapabilityKey = "";
  let youtubeCapabilityTimer = 0;

  const findEnabledYouTubeButton = (selectors) => {
    for (const selector of selectors) {
      const buttons = document.querySelectorAll(selector);
      for (const button of buttons) {
        if (!button || button.disabled ||
            button.getAttribute("disabled") !== null ||
            button.getAttribute("aria-disabled") === "true" ||
            button.getAttribute("aria-hidden") === "true") continue;
        return button;
      }
    }
    return null;
  };

  const sendYouTubeCapabilities = () => {
    if (!isTopLevel || !isYouTubePage()) return;
    const hasNext = !!findEnabledYouTubeButton(YT_NEXT_SELECTORS);
    const hasPrevious = !!findEnabledYouTubeButton(YT_PREVIOUS_SELECTORS);
    const key = (hasNext ? "1" : "0") + (hasPrevious ? "1" : "0");
    if (key === lastYoutubeCapabilityKey) return;
    lastYoutubeCapabilityKey = key;
    try {
      browser.runtime.sendNativeMessage("viluong.media", {
        type: "vlYoutubeCapabilities",
        hasNext,
        hasPrevious,
        pageUrl: location.href
      });
    } catch (_) {}
  };

  const scheduleYouTubeCapabilities = () => {
    if (!isTopLevel || !isYouTubePage()) return;
    if (youtubeCapabilityTimer) window.clearTimeout(youtubeCapabilityTimer);
    youtubeCapabilityTimer = window.setTimeout(() => {
      youtubeCapabilityTimer = 0;
      sendYouTubeCapabilities();
    }, 250);
  };

  const clickYouTubeTrack = (action) => {
    if (!isTopLevel || !isYouTubePage()) return false;
    const selectors = action === "next" ? YT_NEXT_SELECTORS
      : action === "previous" ? YT_PREVIOUS_SELECTORS : null;
    if (!selectors) return false;
    const button = findEnabledYouTubeButton(selectors);
    if (!button) return false;
    button.click();
    scheduleYouTubeCapabilities();
    return true;
  };

  const connectYouTubePort = () => {
    if (!isTopLevel || !isYouTubePage() || youtubePort) return;
    try {
      const port = browser.runtime.connectNative("viluong.media");
      youtubePort = port;
      lastYoutubeCapabilityKey = "";
      port.onMessage.addListener((message) => {
        if (!message || message.type !== "vlYoutubeTrackAction") return;
        clickYouTubeTrack(message.action);
      });
      port.onDisconnect.addListener(() => {
        if (youtubePort === port) {
          youtubePort = null;
          lastYoutubeCapabilityKey = "";
        }
      });
    } catch (_) {
      youtubePort = null;
    }
  };

  if (isTopLevel && isYouTubePage()) {
    connectYouTubePort();
    sendYouTubeCapabilities();
    document.addEventListener("yt-navigate-finish", scheduleYouTubeCapabilities, true);
    document.addEventListener("yt-page-data-updated", scheduleYouTubeCapabilities, true);
    window.addEventListener("popstate", scheduleYouTubeCapabilities, true);
    // Retry a transient native-port startup failure and refresh capabilities
    // after playlist navigation without creating duplicate ports.
    window.setInterval(() => {
      connectYouTubePort();
      sendYouTubeCapabilities();
    }, 1500);
  }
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
    attributeFilter: ["src", "disabled", "aria-disabled"]
  });

})();
