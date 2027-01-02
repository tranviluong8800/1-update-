import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const detector = readFileSync(
  'android/app/src/main/assets/viluong_media_bridge/media-detector.js',
  'utf8'
);
const geckoEngine = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/GeckoViewEngine.java',
  'utf8'
);
const mediaService = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/AiForegroundService.java',
  'utf8'
);
const extensionManifest = readFileSync(
  'android/app/src/main/assets/viluong_media_bridge/manifest.json',
  'utf8'
);

type MockButton = {
  disabled: boolean;
  clicks: number;
  getAttribute(name: string): string | null;
  click(): void;
};

function button(disabled = false): MockButton {
  return {
    disabled,
    clicks: 0,
    getAttribute(name) {
      if (name === 'disabled' && this.disabled) return 'true';
      if (name === 'aria-disabled' && this.disabled) return 'true';
      return null;
    },
    click() {
      this.clicks += 1;
    },
  };
}

function runDetector(
  hostname: string,
  selectorButtons: Record<string, MockButton[]>,
  connectFailures = 0
) {
  const nativeMessages: Array<{ app: string; payload: Record<string, unknown> }> = [];
  const hostMessages: Array<Record<string, unknown>> = [];
  const handlers: { message?: (message: Record<string, unknown>) => void } = {};
  let nativePortConnections = 0;
  const observedEvents: Record<string, Function> = {};
  let timerId = 0;
  let remainingConnectFailures = connectFailures;
  const intervalCallbacks: Function[] = [];

  const port = {
    postMessage(message: Record<string, unknown>) {
      hostMessages.push(message);
    },
    onMessage: {
      addListener(listener: (message: Record<string, unknown>) => void) {
        handlers.message = listener;
      },
    },
    onDisconnect: {
      addListener(_listener: () => void) {},
    },
  };

  const windowMock: Record<string, unknown> = {
    __vlMediaDetectorInstalled: false,
    setTimeout(_callback: Function, _delay: number) {
      timerId += 1;
      return timerId;
    },
    clearTimeout(_id: number) {},
    setInterval(callback: Function, _delay: number) {
      intervalCallbacks.push(callback);
      timerId += 1;
      return timerId;
    },
    addEventListener(name: string, listener: Function) {
      observedEvents[name] = listener;
    },
  };
  windowMock.top = windowMock;

  const documentMock = {
    baseURI: `https://${hostname}/`,
    title: 'Test playlist',
    documentElement: {},
    querySelectorAll(selector: string) {
      return selectorButtons[selector] || [];
    },
    addEventListener(name: string, listener: Function) {
      observedEvents[`document:${name}`] = listener;
    },
  };

  class MockMutationObserver {
    constructor(_callback: Function) {}
    observe(_target: unknown, _options: Record<string, unknown>) {}
  }

  const browserMock = {
    runtime: {
      sendNativeMessage(app: string, payload: Record<string, unknown>) {
        nativeMessages.push({ app, payload });
      },
      connectNative(app: string) {
        assert.equal(app, 'viluong.media');
        nativePortConnections += 1;
        if (remainingConnectFailures > 0) {
          remainingConnectFailures -= 1;
          throw new Error('temporary native host startup failure');
        }
        return port;
      },
    },
  };

  runInNewContext(detector, {
    window: windowMock,
    document: documentMock,
    location: { hostname, href: `https://${hostname}/watch?v=test` },
    browser: browserMock,
    MutationObserver: MockMutationObserver,
    URL,
    HTMLVideoElement: class MockHTMLVideoElement {},
  });

  return {
    nativeMessages,
    get nativePortConnections() {
      return nativePortConnections;
    },
    async sendEvaluation(requestId: number, script: string) {
      assert.ok(handlers.message, 'Top-level pages must register the native bridge message handler.');
      handlers.message?.({ type: 'vlEvaluateJavaScript', requestId, script });
      await Promise.resolve();
      return hostMessages.find((message) =>
        message.type === 'vlEvaluateResult' && message.requestId === requestId
      );
    },
    sendAction(action: 'next' | 'previous') {
      assert.ok(handlers.message, 'YouTube port must register a message handler.');
      handlers.message?.({ type: 'vlYoutubeTrackAction', action });
    },
    tick() {
      intervalCallbacks.forEach((callback) => callback());
    },
  };
}

const next = button();
const previous = button();
const youtube = runDetector('www.youtube.com', {
  '#movie_player .ytp-next-button': [next],
  '#movie_player .ytp-prev-button': [previous],
});
const capabilities = youtube.nativeMessages.find(
  (message) => message.payload.type === 'vlYoutubeCapabilities'
);
assert.ok(capabilities, 'YouTube top frame must publish playlist capabilities.');
assert.equal(capabilities?.app, 'viluong.media');
assert.equal(capabilities?.payload.hasNext, true);
assert.equal(capabilities?.payload.hasPrevious, true);

youtube.sendAction('next');
youtube.sendAction('previous');
assert.equal(next.clicks, 1, 'Next command must click the active YouTube next button once.');
assert.equal(previous.clicks, 1, 'Previous command must click the active YouTube previous button once.');

const disabledNext = button(true);
const disabledPage = runDetector('youtube.com', {
  '#movie_player .ytp-next-button': [disabledNext],
});
const disabledCapabilities = disabledPage.nativeMessages.find(
  (message) => message.payload.type === 'vlYoutubeCapabilities'
);
assert.equal(disabledCapabilities?.payload.hasNext, false,
  'Disabled YouTube track buttons must not be advertised to HONOR Capsule.');

const musicNext = button();
const youtubeMusic = runDetector('music.youtube.com', {
  'ytmusic-player-bar #next-button': [musicNext],
});
const musicCapabilities = youtubeMusic.nativeMessages.find(
  (message) => message.payload.type === 'vlYoutubeCapabilities'
);
assert.equal(musicCapabilities?.payload.hasNext, true,
  'YouTube Music playlist next control must be detected.');

const retryNext = button();
const retryPage = runDetector('www.youtube.com', {
  '#movie_player .ytp-next-button': [retryNext],
}, 1);
assert.ok(retryPage.nativeMessages.some((message) => message.payload.type === 'vlYoutubeCapabilities'),
  'Capabilities must be discoverable even while the native command port is starting.');
retryPage.tick();
retryPage.sendAction('next');
assert.equal(retryNext.clicks, 1,
  'A transient native-port startup failure must recover without reloading the YouTube page.');

const nonYouTube = runDetector('example.com', {});
assert.equal(nonYouTube.nativeMessages.length, 0,
  'Non-YouTube pages must not publish YouTube playlist capability messages.');
assert.equal(nonYouTube.nativePortConnections, 1,
  'Every top-level Gecko page must connect the generic Native Shell JavaScript bridge.');
const genericResult = await nonYouTube.sendEvaluation(42, '6 * 7');
assert.equal(genericResult?.value, '42',
  'The Gecko content script must return trusted native JavaScript evaluation results.');
nonYouTube.tick();
assert.equal(nonYouTube.nativePortConnections, 1,
  'The generic page retry loop must not create duplicate native ports.');

assert.ok(geckoEngine.includes('source.setPriorityHint(GeckoSession.PRIORITY_HIGH)'),
  'A playing Gecko session must request high priority so its media pipeline remains eligible in background.');
assert.ok(geckoEngine.includes('AiForegroundService.updateBrowserMediaSessionState(')
  && !geckoEngine.includes('new android.media.session.MediaSession('),
  'GeckoView must publish through the existing app media owner, not create a second Android MediaSession.');

assert.ok(extensionManifest.includes('"nativeMessagingFromContent"'),
  'The bundled Gecko extension must permit its content script to connect to the native host.');
assert.ok(geckoEngine.includes('sender.isTopLevel()')
  && geckoEngine.includes('sender.session != session')
  && geckoEngine.includes('isYouTubeUrl(sender.url)'),
  'Native Gecko commands must be restricted to the active top-level YouTube session.');
assert.ok(geckoEngine.includes('port.postMessage(command)')
  && geckoEngine.includes('sendYouTubeTrackAction("next")')
  && geckoEngine.includes('sendYouTubeTrackAction("previous")'),
  'GeckoView must route supported HONOR track actions through its active YouTube port.');
assert.ok(mediaService.includes('GeckoViewEngine.handleMediaSessionAction(action, positionMs)')
  && mediaService.includes('EmbeddedBrowserManager.getInstance().handleMediaSessionAction(action, positionMs)'),
  'Browser transport must prefer GeckoView and retain WebView as the fallback.');

console.log('GeckoView YouTube playlist transport regression: all assertions passed.');
