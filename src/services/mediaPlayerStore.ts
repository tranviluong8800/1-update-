import { audioTaskManager } from './audioTaskManager';
import {
  MediaExternalOption,
  MediaItemKind,
  MediaSearchResult,
  MediaTrackItem,
  buildOfficialExternalOptions,
  openMediaExternalOption,
  openMediaExternalOptionWithStatus,
  searchLegalMedia,
} from './mediaSearchService';
import { showFloatingToast } from './toastBus';
import { setGlobalSelfAudioState } from '../utils/assistantEngine';
import {
  isNativeAndroid,
  nativePauseEmbeddedBrowserMedia,
  nativeSetMediaFullscreenActive,
  nativeSetVideoPictureInPictureEligible,
} from '../utils/capacitorBridge';

export type MediaPlayerViewMode = 'closed' | 'mini' | 'hidden' | 'full';
export type ActiveMediaChannel = 'music' | 'video' | null;

export interface MediaChannelState {
  queue: MediaTrackItem[];
  currentIndex: number;
  currentTrack: MediaTrackItem | null;
  isPlaying: boolean;
  isLoading: boolean;
  currentTimeSec: number;
  durationSec: number | null;
  errorMessage: string | null;
  searchNotice: string | null;
  endedAtMs: number | null;
  /** Changes on every explicit play request, even when the same video ID is requested again. */
  engineGeneration: number;
}

export interface MediaPlayerState {
  // Independent dual channels (Music Player vs Video Player — NEVER merged, strictly mutually exclusive)
  music: MediaChannelState;
  video: MediaChannelState;
  activeChannel: ActiveMediaChannel;
  musicViewMode: MediaPlayerViewMode;
  videoExpanded: boolean;

  // Compatibility projections reflecting activeChannel (used by TTS echo filter & legacy callers)
  queue: MediaTrackItem[];
  currentIndex: number;
  currentTrack: MediaTrackItem | null;
  isPlaying: boolean;
  isLoading: boolean;
  currentTimeSec: number;
  durationSec: number | null;
  viewMode: MediaPlayerViewMode;
  errorMessage: string | null;
  searchNotice: string | null;
}

export type MediaPlayerCommand =
  | { target: 'music' | 'video'; type: 'play'; byUser: boolean }
  | { target: 'music' | 'video'; type: 'pause'; byUser: boolean }
  | { target: 'music' | 'video'; type: 'seek'; seconds: number }
  | { target: 'music' | 'video'; type: 'stop'; byUser?: boolean }
  | { target: 'video'; type: 'loadTrack'; track: MediaTrackItem };

/**
 * Shared native fullscreen lease. Video popup/fullscreen and the music player
 * may independently request the OS fullscreen flag; only this coordinator
 * decides when Android should enter or leave that state.
 */
export type MediaFullscreenOwner = 'video-ui' | 'music-ui';

const nativeFullscreenOwners = new Set<MediaFullscreenOwner>();
let nativeFullscreenActive = false;

export function setMediaFullscreenOwner(owner: MediaFullscreenOwner, active: boolean): void {
  if (active) nativeFullscreenOwners.add(owner);
  else nativeFullscreenOwners.delete(owner);

  const shouldBeActive = nativeFullscreenOwners.size > 0;
  if (shouldBeActive === nativeFullscreenActive) return;

  nativeFullscreenActive = shouldBeActive;
  void nativeSetMediaFullscreenActive(shouldBeActive);
}

const emptyChannel = (): MediaChannelState => ({
  queue: [],
  currentIndex: -1,
  currentTrack: null,
  isPlaying: false,
  isLoading: false,
  currentTimeSec: 0,
  durationSec: null,
  errorMessage: null,
  searchNotice: null,
  endedAtMs: null,
  engineGeneration: 0,
});

function withProjection(
  music: MediaChannelState,
  video: MediaChannelState,
  activeChannel: ActiveMediaChannel,
  musicViewMode: MediaPlayerViewMode,
  videoExpanded: boolean
): MediaPlayerState {
  // The explicitly selected channel owns the Android MediaSession while it has
  // a track, including its buffering/paused states. Only recover by observed
  // playback when the selected channel no longer has a current track.
  const effectiveChannel: ActiveMediaChannel =
    activeChannel === 'video' && video.currentTrack
      ? 'video'
      : activeChannel === 'music' && music.currentTrack
        ? 'music'
        : video.isPlaying || video.isLoading
          ? 'video'
          : music.isPlaying || music.isLoading
            ? 'music'
            : video.currentTrack
              ? 'video'
              : music.currentTrack
                ? 'music'
                : null;
  const ch =
    effectiveChannel === 'video'
      ? video
      : effectiveChannel === 'music'
        ? music
        : emptyChannel();
  const viewMode: MediaPlayerViewMode =
    effectiveChannel === 'music'
      ? musicViewMode
      : effectiveChannel === 'video'
        ? 'mini'
        : 'closed';
  return {
    music,
    video,
    activeChannel: effectiveChannel,
    musicViewMode,
    videoExpanded,
    queue: ch.queue,
    currentIndex: ch.currentIndex,
    currentTrack: ch.currentTrack,
    isPlaying: ch.isPlaying,
    isLoading: ch.isLoading,
    currentTimeSec: ch.currentTimeSec,
    durationSec: ch.durationSec,
    viewMode,
    errorMessage: ch.errorMessage,
    searchNotice: ch.searchNotice,
  };
}

let state: MediaPlayerState = withProjection(emptyChannel(), emptyChannel(), null, 'closed', false);
const stateListeners = new Set<(snap: MediaPlayerState) => void>();
const commandListeners = new Set<(cmd: MediaPlayerCommand) => void>();

// Monotonic token prevents a slow media search from replacing a newer user command.
let latestMediaRequestId = 0;

function beginMediaRequest(): number {
  latestMediaRequestId += 1;
  return latestMediaRequestId;
}

function isCurrentMediaRequest(requestId: number): boolean {
  return requestId === latestMediaRequestId;
}

/** Stop both in-app players and detach the old Android media-session projection. */
function pauseCurrentMediaEngines(): void {
  // Switching between music and video pauses the previous channel but keeps its
  // queue and last position available for the Assistant's resume cards.
  emitCommand({ target: 'music', type: 'pause', byUser: false });
  emitCommand({ target: 'video', type: 'pause', byUser: false });
  nativePauseEmbeddedBrowserMedia();
}

function stopCurrentMediaEngines(): void {
  // Explicit Stop/close and navigation away from in-app media still clear both
  // engines. Starting another in-app channel uses pauseCurrentMediaEngines().
  emitCommand({ target: 'music', type: 'stop' });
  emitCommand({ target: 'video', type: 'stop' });
  nativePauseEmbeddedBrowserMedia();
  // Also pause the React-hosted YouTube iframe used by AssistantMiniBrowser.
  // It is separate from the native WebView and otherwise could keep playing
  // while the in-app Music/Video engine takes ownership.
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new Event('vl:pause-external-media')); } catch { /* Ignore unavailable event targets. */ }
  }
  audioTaskManager.notifyMediaPlaybackState(false, false);
  setGlobalSelfAudioState({ isMusicPlaying: false });
}

function syncNativeMediaSessionSnapshot(_snap: MediaPlayerState): void {
  // NativeMusicPlaybackService is the single owner of the Android MediaSession.
  // Never clear it from this React state projection: doing so removes lock-screen,
  // headset and system transport controls while native audio is still playing.
}

function emitState() {
  const snap: MediaPlayerState = {
    ...state,
    music: { ...state.music },
    video: { ...state.video },
  };
  syncNativeMediaSessionSnapshot(snap);
  stateListeners.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      // Ignore subscriber error
    }
  });
}

function emitCommand(cmd: MediaPlayerCommand) {
  commandListeners.forEach((cb) => {
    try {
      cb(cmd);
    } catch {
      // Ignore subscriber error
    }
  });
}

export function getMediaPlayerState(): MediaPlayerState {
  return {
    ...state,
    music: { ...state.music },
    video: { ...state.video },
  };
}

export function subscribeMediaPlayerState(cb: (snap: MediaPlayerState) => void): () => void {
  stateListeners.add(cb);
  cb(getMediaPlayerState());
  return () => {
    stateListeners.delete(cb);
  };
}

export function subscribeMediaPlayerCommands(cb: (cmd: MediaPlayerCommand) => void): () => void {
  commandListeners.add(cb);
  return () => {
    commandListeners.delete(cb);
  };
}

/**
 * Internal state patch helper invoked ONLY from real <audio> / YouTube IFrame callbacks.
 */
export function _updateChannelTelemetry(
  channel: 'music' | 'video',
  patch: Partial<Pick<MediaChannelState, 'isPlaying' | 'isLoading' | 'currentTimeSec' | 'durationSec' | 'errorMessage' | 'endedAtMs'>>
): void {
  const prevCh = channel === 'music' ? state.music : state.video;
  const resolvedEndedAt =
    patch.endedAtMs !== undefined
      ? patch.endedAtMs
      : patch.isPlaying === true
        ? null
        : prevCh.endedAtMs;

  const nextMusic =
    channel === 'music' ? { ...state.music, ...patch, endedAtMs: resolvedEndedAt } : state.music;
  const nextVideo =
    channel === 'video' ? { ...state.video, ...patch, endedAtMs: resolvedEndedAt } : state.video;

  // Guarantee strict mutual exclusion if either channel enters real playing state
  let resolvedMusic = nextMusic;
  let resolvedVideo = nextVideo;
  if (channel === 'music' && patch.isPlaying === true && nextVideo.isPlaying) {
    emitCommand({ target: 'video', type: 'pause', byUser: false });
    resolvedVideo = { ...nextVideo, isPlaying: false, isLoading: false };
  } else if (channel === 'video' && patch.isPlaying === true && nextMusic.isPlaying) {
    emitCommand({ target: 'music', type: 'pause', byUser: false });
    resolvedMusic = { ...nextMusic, isPlaying: false, isLoading: false };
  }

  state = withProjection(
    resolvedMusic,
    resolvedVideo,
    patch.isPlaying === true || patch.isLoading === true ? channel : state.activeChannel,
    state.musicViewMode,
    state.videoExpanded
  );
  emitState();
}

export function markChannelPlaybackEnded(channel: 'music' | 'video'): void {
  _updateChannelTelemetry(channel, {
    isPlaying: false,
    isLoading: false,
    endedAtMs: Date.now(),
  });
}

export function _updateMediaTelemetry(
  patch: Partial<Pick<MediaChannelState, 'isPlaying' | 'isLoading' | 'currentTimeSec' | 'durationSec' | 'errorMessage' | 'endedAtMs'>>
): void {
  const target: 'music' | 'video' = state.activeChannel === 'video' ? 'video' : 'music';
  _updateChannelTelemetry(target, patch);
}

export function _applyNativeMusicState(payload: {
  active?: boolean;
  channel?: string;
  trackId?: string;
  title?: string;
  artist?: string;
  audioPreviewUrl?: string;
  playing?: boolean;
  loading?: boolean;
  positionMs?: number;
  durationMs?: number;
  index?: number;
  queueJson?: string;
  error?: string;
}): void {
  if (!payload?.active || payload.channel === 'video') return;
  let nativeQueue: MediaTrackItem[] = state.music.queue;
  if (state.music.queue.length === 0 && typeof payload.queueJson === 'string' && payload.queueJson.trim()) {
    try {
      const parsed = JSON.parse(payload.queueJson) as Array<Partial<MediaTrackItem>>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        nativeQueue = parsed.map((item) => {
          const existing = state.music.queue.find((track) => track.id === item.id);
          if (existing) return existing;
          const title = String(item.title || 'Đang phát nhạc');
          const artist = String(item.artist || 'Nghệ sĩ');
          const directAudioUrl = String(item.fullTrackAudioUrl || '');
          const isDirectNativeTrack = /^https?:\/\//i.test(directAudioUrl);
          return {
            id: String(item.id || `native-${title}`),
            kind: 'music' as const,
            title,
            artist,
            sourceId: (item.sourceId || 'external_search') as MediaTrackItem['sourceId'],
            sourceLabel: String(item.sourceLabel || (isDirectNativeTrack ? 'Nguồn âm thanh trực tiếp · Media3' : 'Nguồn phát hệ thống')),
            playableInApp: isDirectNativeTrack,
            isSearchOnly: !isDirectNativeTrack,
            ...(isDirectNativeTrack ? { fullTrackAudioUrl: directAudioUrl } : {}),
            thumbnailUrl: String(item.thumbnailUrl || '') || undefined,
            mediaMimeType: String(item.mediaMimeType || ''),
            durationSec: typeof item.durationSec === 'number' ? item.durationSec : undefined,
            externalUrl: String(item.externalUrl || `https://music.youtube.com/search?q=${encodeURIComponent(`${title} ${artist}`)}`),
            externalOptions: buildOfficialExternalOptions(`${title} ${artist}`, 'music'),
          } as MediaTrackItem;
        });
      }
    } catch {
      // A malformed persisted queue must not break the in-app player state.
    }
  }
  const trackIndex = nativeQueue.findIndex((item) => item.id === payload.trackId);
  const safeIndex = trackIndex >= 0 ? trackIndex : Math.max(0, Math.min(nativeQueue.length - 1, Number(payload.index || 0)));
  const currentTrack = nativeQueue[safeIndex] || state.music.currentTrack;
  if (!currentTrack) return;
  const nextMusic: MediaChannelState = {
    ...state.music,
    queue: nativeQueue,
    currentIndex: safeIndex,
    currentTrack,
    isPlaying: Boolean(payload.playing),
    isLoading: Boolean(payload.loading),
    currentTimeSec: Math.max(0, Number(payload.positionMs || 0) / 1000),
    durationSec: Number(payload.durationMs || 0) > 0 ? Number(payload.durationMs) / 1000 : currentTrack.durationSec ?? null,
    errorMessage: payload.error || null,
    endedAtMs: null,
  };
  state = withProjection(nextMusic, state.video, 'music', state.musicViewMode === 'closed' ? 'mini' : state.musicViewMode, state.videoExpanded);
  setGlobalSelfAudioState({
    isMusicPlaying: Boolean(payload.playing),
    songTitle: currentTrack.title,
    songArtist: currentTrack.artist,
  });
  emitState();
}

export function _clearNativeMusicState(): void {
  const currentMusic = state.music.currentTrack;
  // Ignore a late native-stop event if the user has already switched to a different
  // non-native track or an in-app video channel.
  if (currentMusic && !currentMusic.audioPreviewUrl) return;
  if (currentMusic?.audioPreviewUrl) {
    state = withProjection(emptyChannel(), state.video, state.video.currentTrack ? 'video' : null, 'closed', state.videoExpanded);
    setGlobalSelfAudioState({ isMusicPlaying: false, songTitle: '', songArtist: '' });
    emitState();
  }
  if (!state.video.currentTrack) audioTaskManager.unregisterMediaController();
}

function firstSourceNotice(track: MediaTrackItem): string | null {
  if (track.sourceId === 'itunes_preview') {
    return 'Đang phát bản nghe thử 30s (chạy nền đầy đủ). Bấm YouTube bên dưới để mở bản đầy đủ (video YouTube cần giữ app mở theo chính sách Google).';
  }
  if (track.youtubeVideoId) {
    return 'Luồng YouTube phát trực tiếp khi ứng dụng mở. Khi khóa màn hình hoặc chạy nền, trình duyệt/YouTube có thể tạm dừng theo chính sách YouTube.';
  }
  return null;
}

/**
 * Stop Music immediately (without wiping Video) — called before starting Video or WebView video (e.g. TikTok).
 * Pass clearTrack = true to completely hide the Music Player (e.g. after 10s idle post-playback).
 */
export function stopMusic(clearTrack = false, byUser = false): void {
  beginMediaRequest();
  emitCommand({ target: 'music', type: 'stop', byUser });
  const pausedMusic: MediaChannelState = clearTrack
    ? emptyChannel()
    : {
        ...state.music,
        isPlaying: false,
        isLoading: false,
        currentTimeSec: 0,
        endedAtMs: null,
      };
  setGlobalSelfAudioState({ isMusicPlaying: false });
  state = withProjection(
    pausedMusic,
    state.video,
    state.video.currentTrack ? 'video' : null,
    !clearTrack && state.music.currentTrack ? 'hidden' : 'closed',
    state.videoExpanded
  );
  if (clearTrack && !state.video.currentTrack) {
    audioTaskManager.unregisterMediaController();
  }
  emitState();
}

/** Clear the music UI after an external Native MediaSession Stop without sending another stop command. */
export function clearMusicStateFromNative(stoppedTrackId?: string): void {
  if (!state.music.currentTrack) return;
  if (stoppedTrackId && state.music.currentTrack.id !== stoppedTrackId) return;
  beginMediaRequest();
  const wasMusicActive = state.activeChannel === 'music';
  state = withProjection(
    emptyChannel(),
    state.video,
    state.video.currentTrack ? 'video' : null,
    'closed',
    state.videoExpanded
  );
  setGlobalSelfAudioState({ isMusicPlaying: false, songTitle: '', songArtist: '' });
  if (wasMusicActive) audioTaskManager.unregisterMediaController();
  emitState();
}

/**
 * Stop Video immediately (without wiping Music) — called before starting Music.
 */
export function stopVideo(clearTrack = false): void {
  beginMediaRequest();
  emitCommand({ target: 'video', type: 'stop' });
  const nextVideo: MediaChannelState = clearTrack
    ? emptyChannel()
    : {
        ...state.video,
        isPlaying: false,
        isLoading: false,
        currentTimeSec: 0,
        endedAtMs: null,
      };
  state = withProjection(
    state.music,
    nextVideo,
    state.music.isPlaying || state.music.currentTrack ? 'music' : null,
    state.musicViewMode,
    false
  );
  if (clearTrack && !state.music.currentTrack) {
    audioTaskManager.unregisterMediaController();
  }
  emitState();
}

/**
 * Called whenever Embedded Browser opens TikTok/YouTube/Shopee video or inline video starts,
 * guaranteeing background music or video player stops cleanly.
 */
export function pauseMusicForExternalWebMedia(): void {
  // A Web media navigation is a new session: cancel in-flight searches, stop both
  // in-app engines, pause any previous embedded page media, and clear stale cards.
  beginMediaRequest();
  stopCurrentMediaEngines();
  state = withProjection(emptyChannel(), emptyChannel(), null, 'closed', false);
  audioTaskManager.unregisterMediaController();
  emitState();
}

export function playMusicTrackList(
  items: MediaTrackItem[],
  startIndex = 0,
  options?: { searchNotice?: string | null; viewMode?: MediaPlayerViewMode }
): MediaTrackItem | null {
  const playable = items.filter((item) => item.playableInApp && !item.isSearchOnly);
  if (playable.length === 0) return null;

  beginMediaRequest();
  const safeIdx = Math.max(0, Math.min(playable.length - 1, startIndex));
  const track: MediaTrackItem = { ...playable[safeIdx], kind: 'music' };

  // Pause the other channel without deleting its queue or resume position.
  pauseCurrentMediaEngines();

  const nextMusic: MediaChannelState = {
    queue: playable.map((p) => ({ ...p, kind: 'music' })),
    currentIndex: safeIdx,
    currentTrack: track,
    isPlaying: false,
    isLoading: true,
    currentTimeSec: 0,
    durationSec: typeof track.durationSec === 'number' && track.durationSec > 0 ? track.durationSec : null,
    errorMessage: null,
    searchNotice: options?.searchNotice !== undefined ? options.searchNotice : firstSourceNotice(track),
    endedAtMs: null,
    engineGeneration: state.music.engineGeneration + 1,
  };
  const nextVideo: MediaChannelState = state.video;

  setGlobalSelfAudioState({
    isMusicPlaying: false,
    songTitle: track.title,
    songArtist: track.artist,
  });

  state = withProjection(
    nextMusic,
    nextVideo,
    'music',
    options?.viewMode || 'mini',
    false
  );
  emitState();
  return track;
}

export function playVideoTrackList(
  items: MediaTrackItem[],
  startIndex = 0,
  options?: { searchNotice?: string | null }
): MediaTrackItem | null {
  const playable = items.filter((item) => item.playableInApp && !item.isSearchOnly);
  if (playable.length === 0) return null;

  beginMediaRequest();
  const safeIdx = Math.max(0, Math.min(playable.length - 1, startIndex));
  const track: MediaTrackItem = { ...playable[safeIdx], kind: 'movie' };

  // Pause the other channel without deleting its queue or resume position.
  pauseCurrentMediaEngines();

  const nextMusic: MediaChannelState = state.music;
  const nextVideo: MediaChannelState = {
    queue: playable.map((p) => ({ ...p, kind: 'movie' })),
    currentIndex: safeIdx,
    currentTrack: track,
    isPlaying: false,
    isLoading: true,
    currentTimeSec: 0,
    durationSec: typeof track.durationSec === 'number' && track.durationSec > 0 ? track.durationSec : null,
    errorMessage: null,
    searchNotice: options?.searchNotice ?? null,
    endedAtMs: null,
    engineGeneration: state.video.engineGeneration + 1,
  };

  setGlobalSelfAudioState({
    isMusicPlaying: false,
    songTitle: track.title,
    songArtist: track.artist,
  });

  state = withProjection(
    nextMusic,
    nextVideo,
    'video',
    'closed',
    false
  );
  emitState();
  return track;
}

export function playMediaTrackList(
  items: MediaTrackItem[],
  startIndex = 0,
  options?: { openFull?: boolean; searchNotice?: string | null }
): MediaTrackItem | null {
  const playable = items.filter((item) => item.playableInApp && !item.isSearchOnly);
  if (playable.length === 0) return null;
  const target = playable[Math.max(0, Math.min(playable.length - 1, startIndex))];
  if (target.kind === 'movie') {
    return playVideoTrackList(playable, startIndex, { searchNotice: options?.searchNotice });
  }
  return playMusicTrackList(playable, startIndex, {
    searchNotice: options?.searchNotice,
    viewMode: options?.openFull ? 'full' : 'mini',
  });
}

export interface PlayOrSearchOutcome {
  status: 'playing_in_app' | 'opened_external_search' | 'empty';
  spokenReply: string;
  chatReply: string;
  track?: MediaTrackItem;
  searchResult: MediaSearchResult;
  pendingUnlock?: boolean;
}

export async function playOrSearchMedia(
  query: string,
  kind: MediaItemKind = 'music',
  options?: { openSearchAutomatically?: boolean; searchOnlyMode?: boolean; openFull?: boolean; openInYouTubeApp?: boolean }
): Promise<PlayOrSearchOutcome> {
  const trimmed = query.trim();
  const requestId = beginMediaRequest();
  const result = await searchLegalMedia(trimmed, kind, 6, {
    forceYouTubeVideo: isNativeAndroid() && Boolean(options?.openInYouTubeApp),
  });

  // Ignore a late result if the user has since stopped playback, switched to Web,
  // or issued another media request.
  if (!isCurrentMediaRequest(requestId)) {
    return {
      status: 'empty',
      spokenReply: 'Đã bỏ qua kết quả media cũ vì có lệnh mới hơn.',
      chatReply: 'Đã bỏ qua kết quả media cũ vì có lệnh mới hơn.',
      searchResult: result,
    };
  }

  if (!trimmed) {
    return {
      status: 'empty',
      spokenReply: result.note,
      chatReply: result.note,
      searchResult: result,
    };
  }

  if (options?.searchOnlyMode) {
    const firstOpt = result.externalOptions[0];
    if (options.openSearchAutomatically !== false && firstOpt) {
      audioTaskManager.markExternalAppOpened();
      const externalResult = await openMediaExternalOptionWithStatus(firstOpt);
      if (externalResult.pendingUnlock) {
        const lockedMessage = 'Em chưa thể mở nhạc khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé.';
        return { status: 'opened_external_search', spokenReply: lockedMessage, chatReply: lockedMessage, searchResult: result, pendingUnlock: true };
      }
      if (!isCurrentMediaRequest(requestId)) {
        return { status: 'empty', spokenReply: 'Đã có lệnh media mới hơn.', chatReply: 'Đã có lệnh media mới hơn.', searchResult: result };
      }
    }
    const msg = options.openSearchAutomatically === false
      ? `Đã tìm thấy liên kết ${kind === 'movie' ? 'video/phim' : 'nhạc'} "${trimmed}" trên ${firstOpt?.label || 'YouTube'}. Anh bấm liên kết bên dưới nếu muốn mở ứng dụng ngoài.`
      : `Đang mở kết quả tìm kiếm ${kind === 'movie' ? 'phim' : 'nhạc'} "${trimmed}" trên ${firstOpt?.label || 'YouTube'}.`;
    showFloatingToast({ severity: 'info', title: isNativeAndroid() && kind === 'music' ? 'YouTube Music' : 'Mở kết quả tìm kiếm', message: msg });
    return {
      status: 'opened_external_search',
      spokenReply: msg,
      chatReply: msg,
      searchResult: result,
    };
  }

  // An explicit music-to-YouTube request must launch the official YouTube app
  // with the resolved video ID. Do not mount the embedded YouTube iframe in Music Player.
  if (isNativeAndroid() && kind === 'music' && options?.openInYouTubeApp) {
    const youtubeTrack = result.playableItems.find(
      (item) => item.sourceId === 'youtube' && Boolean(item.youtubeVideoId)
    );
    closeAndStopMedia();

    if (!youtubeTrack?.youtubeVideoId) {
      const message = `Chưa tìm được video YouTube cụ thể để tự mở phát bài "${trimmed}". Em chưa mở trình phát nhạc Vĩ Lương thay thế.`;
      showFloatingToast({ severity: 'error', title: 'YouTube', message });
      return { status: 'empty', spokenReply: message, chatReply: message, searchResult: result };
    }

    const youtubeOption =
      youtubeTrack.externalOptions.find((option) => option.id === 'youtube') ||
      buildOfficialExternalOptions(youtubeTrack.title, 'music', youtubeTrack.youtubeVideoId)
        .find((option) => option.id === 'youtube');

    if (!youtubeOption) {
      const message = 'Không tạo được liên kết video YouTube chính thức.';
      showFloatingToast({ severity: 'error', title: 'YouTube', message });
      return { status: 'empty', spokenReply: message, chatReply: message, searchResult: result };
    }

    audioTaskManager.markExternalAppOpened();
    const externalResult = await openMediaExternalOptionWithStatus(youtubeOption);
    if (externalResult.pendingUnlock) {
      const message = 'Em chưa thể mở YouTube khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé.';
      return { status: 'opened_external_search', spokenReply: message, chatReply: message, searchResult: result, pendingUnlock: true };
    }
    if (!isCurrentMediaRequest(requestId)) {
      return { status: 'empty', spokenReply: 'Đã có lệnh media mới hơn.', chatReply: 'Đã có lệnh media mới hơn.', searchResult: result };
    }

    const message = externalResult.opened
      ? `Đang mở ứng dụng YouTube và phát "${youtubeTrack.title}" của ${youtubeTrack.artist || 'YouTube'}.`
      : 'Không mở được ứng dụng YouTube. Anh kiểm tra ứng dụng YouTube đã được cài đặt chưa nhé.';
    showFloatingToast({
      severity: externalResult.opened ? 'success' : 'error',
      title: 'YouTube',
      message,
    });
    return {
      status: externalResult.opened ? 'opened_external_search' : 'empty',
      spokenReply: message,
      chatReply: message,
      track: youtubeTrack,
      searchResult: result,
    };
  }

  if (result.playableItems.length > 0) {
    // A voice request to play a YouTube video on Android means open the official
    // YouTube app directly at the resolved video. Do not route it into the
    // in-app OnePlay/WebView player or leave the user on a search-results page.
    if (isNativeAndroid() && kind === 'movie') {
      const youtubeTrack = result.playableItems.find(
        (item) => item.sourceId === 'youtube' && Boolean(item.youtubeVideoId)
      );
      const youtubeOption = youtubeTrack?.externalOptions.find((option) => option.id === 'youtube');
      if (youtubeTrack && youtubeOption) {
        audioTaskManager.markExternalAppOpened();
        const externalResult = await openMediaExternalOptionWithStatus(youtubeOption);
        if (externalResult.pendingUnlock) {
          const lockedMessage = 'Em chưa thể mở YouTube khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé.';
          return { status: 'opened_external_search', spokenReply: lockedMessage, chatReply: lockedMessage, searchResult: result, pendingUnlock: true };
        }
        if (!isCurrentMediaRequest(requestId)) {
          return { status: 'empty', spokenReply: 'Đã có lệnh media mới hơn.', chatReply: 'Đã có lệnh media mới hơn.', searchResult: result };
        }
        const message = externalResult.opened
          ? `Đang mở YouTube và phát video ${youtubeTrack.title}${youtubeTrack.artist ? ` của ${youtubeTrack.artist}` : ''}.`
          : 'Không mở được ứng dụng YouTube. Anh kiểm tra ứng dụng YouTube đã được cài đặt chưa nhé.';
        showFloatingToast({
          severity: externalResult.opened ? 'success' : 'error',
          title: 'YouTube',
          message,
        });
        return {
          status: externalResult.opened ? 'opened_external_search' : 'empty',
          spokenReply: message,
          chatReply: message,
          track: youtubeTrack,
          searchResult: result,
        };
      }
    }

    const first =
      kind === 'movie'
        ? playVideoTrackList(result.playableItems, 0)
        : playMusicTrackList(result.playableItems, 0, {
            searchNotice: firstSourceNotice(result.playableItems[0]),
            // Native Android music uses Media3 only for direct authorized audio streams.
            // YouTube IDs remain explicit external choices, never an in-app floating player.
            viewMode: options?.openFull ? 'full' : 'mini',
          });
    if (first) {
      const isPreview = first.sourceId === 'itunes_preview';
      const label = kind === 'movie' ? 'video' : isPreview ? 'bản nghe thử 30 giây' : 'bài';
      const spoken = `Đang mở ${label} ${first.title}${first.artist ? ` của ${first.artist}` : ''}.`;
      showFloatingToast({
        severity: 'success',
        title: first.sourceLabel,
        message: `${first.title}${first.artist ? ` · ${first.artist}` : ''}`,
      });
      return {
        status: 'playing_in_app',
        spokenReply: spoken,
        chatReply: result.note,
        track: first,
        searchResult: result,
      };
    }
  }

  // Honest fallback — never claim an external search link is an in-app stream.
  const targetOpt = result.externalOptions[0];
  let externalOpened = false;
  const keepAndroidMusicInsideApp = isNativeAndroid() && kind === 'music';
  // A voice "play music" request must not launch YouTube Music as a fallback.
  // Only a verified direct audio URL may enter the Android in-app music player.
  if (!keepAndroidMusicInsideApp && options?.openSearchAutomatically !== false && targetOpt) {
    audioTaskManager.markExternalAppOpened();
    const externalResult = await openMediaExternalOptionWithStatus(targetOpt);
    if (externalResult.pendingUnlock) {
      const lockedMessage = 'Em chưa thể mở nhạc khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé.';
      return { status: 'opened_external_search', spokenReply: lockedMessage, chatReply: lockedMessage, searchResult: result, pendingUnlock: true };
    }
    if (!isCurrentMediaRequest(requestId)) {
      return { status: 'empty', spokenReply: 'Đã có lệnh media mới hơn.', chatReply: 'Đã có lệnh media mới hơn.', searchResult: result };
    }
    externalOpened = Boolean(externalResult.opened);
  }

  // A failed new music search must not leave an unrelated previous track displayed
  // as if it were the result of this request.
  if (kind === 'music' && result.playableItems.length === 0) {
    stopMusic(true);
  }

  const honestMsg = keepAndroidMusicInsideApp
    ? `Em chưa tìm được nguồn âm thanh hợp lệ để phát trực tiếp bài "${trimmed}" trong trình phát Vĩ Lương BUSINESS. Em không mở YouTube Music thay thế. Nguồn hiện có thể chỉ là kết quả tìm kiếm; cần luồng âm thanh trực tiếp được nhà cung cấp cho phép để phát toàn bài.`
    : options?.openSearchAutomatically === false
      ? `Chưa lấy được luồng phát trực tiếp trong ứng dụng cho "${trimmed}". Anh có thể bấm liên kết ${targetOpt?.label || 'YouTube'} bên dưới để mở thủ công.`
      : externalOpened
        ? `Đã mở kết quả tìm kiếm "${trimmed}" trên ${targetOpt?.label || 'YouTube'}.`
        : `Không mở được liên kết tìm kiếm "${trimmed}" trên ${targetOpt?.label || 'YouTube'}.`;

  showFloatingToast({
    severity: externalOpened ? 'success' : 'info',
    title: keepAndroidMusicInsideApp ? 'Trình phát nhạc Vĩ Lương' : 'Nguồn nhạc bên ngoài',
    message: honestMsg,
  });
  return {
    status: keepAndroidMusicInsideApp ? 'empty' : 'opened_external_search',
    spokenReply: honestMsg,
    chatReply: honestMsg,
    searchResult: result,
  };
}

// --- Music Player Controls ---

export function toggleMusicPlayPause(byUser = true): boolean {
  if (!state.music.currentTrack || !state.music.currentTrack.playableInApp) return false;
  if (state.music.isPlaying) {
    emitCommand({ target: 'music', type: 'pause', byUser });
  } else {
    if (state.music.endedAtMs !== null) {
      state = withProjection(
        { ...state.music, endedAtMs: null },
        state.video,
        state.activeChannel,
        state.musicViewMode,
        state.videoExpanded
      );
      emitState();
    }
    if (state.video.isPlaying || state.video.currentTrack) {
      emitCommand({ target: 'video', type: 'stop' });
      state = withProjection(
        { ...state.music, endedAtMs: null },
        { ...state.video, isPlaying: false, isLoading: false },
        'music',
        state.musicViewMode,
        state.videoExpanded
      );
      emitState();
    }
    nativePauseEmbeddedBrowserMedia();
    emitCommand({ target: 'music', type: 'play', byUser });
  }
  return true;
}

export function pauseMusic(byUser = true): boolean {
  if (!state.music.currentTrack) return false;
  emitCommand({ target: 'music', type: 'pause', byUser });
  return true;
}

export function resumeMusic(byUser = true): boolean {
  if (!state.music.currentTrack || !state.music.currentTrack.playableInApp) return false;
  if (state.music.endedAtMs !== null) {
    _updateChannelTelemetry('music', { endedAtMs: null });
  }
  if (state.video.isPlaying) {
    emitCommand({ target: 'video', type: 'pause', byUser: false });
    state = withProjection(
      state.music,
      { ...state.video, isPlaying: false, isLoading: false },
      'music',
      state.musicViewMode,
      state.videoExpanded
    );
    emitState();
  } else if (state.activeChannel !== 'music') {
    state = withProjection(state.music, state.video, 'music', state.musicViewMode, state.videoExpanded);
    emitState();
  }
  nativePauseEmbeddedBrowserMedia();
  emitCommand({ target: 'music', type: 'play', byUser });
  return true;
}

export function nextMusicTrack(): MediaTrackItem | null {
  if (state.music.queue.length <= 1) return null;
  const nextIdx = (state.music.currentIndex + 1) % state.music.queue.length;
  return playMusicTrackList(state.music.queue, nextIdx, {
    viewMode: state.musicViewMode === 'closed' ? 'mini' : state.musicViewMode,
  });
}

export function prevMusicTrack(): MediaTrackItem | null {
  if (state.music.queue.length <= 1) return null;
  const prevIdx = (state.music.currentIndex - 1 + state.music.queue.length) % state.music.queue.length;
  return playMusicTrackList(state.music.queue, prevIdx, {
    viewMode: state.musicViewMode === 'closed' ? 'mini' : state.musicViewMode,
  });
}

export function seekMusicTo(seconds: number): void {
  if (!state.music.currentTrack || !Number.isFinite(seconds)) return;
  // The full-screen player can know the duration from search metadata before
  // the playback engine publishes its first duration telemetry snapshot.
  // Use the same fallback as the slider so a visible, enabled seek bar always
  // has a valid seek range.
  const duration = state.music.durationSec
    || (typeof state.music.currentTrack.durationSec === 'number' && state.music.currentTrack.durationSec > 0
      ? state.music.currentTrack.durationSec : null);
  if (!duration || !Number.isFinite(duration)) return;
  if (state.music.endedAtMs !== null) {
    _updateChannelTelemetry('music', { endedAtMs: null });
  }
  const clamped = Math.max(0, Math.min(duration, seconds));
  emitCommand({ target: 'music', type: 'seek', seconds: clamped });
}

// --- Video Player Controls ---

export function toggleVideoPlayPause(byUser = true): boolean {
  if (!state.video.currentTrack || !state.video.currentTrack.playableInApp) return false;
  if (state.video.isPlaying) {
    emitCommand({ target: 'video', type: 'pause', byUser });
  } else {
    if (state.video.endedAtMs !== null) {
      state = withProjection(
        state.music,
        { ...state.video, endedAtMs: null },
        state.activeChannel,
        state.musicViewMode,
        state.videoExpanded
      );
      emitState();
    }
    if (state.music.isPlaying || state.music.currentTrack) {
      emitCommand({ target: 'music', type: 'stop' });
      state = withProjection(
        { ...state.music, isPlaying: false, isLoading: false },
        { ...state.video, endedAtMs: null },
        'video',
        state.music.currentTrack ? 'hidden' : 'closed',
        state.videoExpanded
      );
      emitState();
    }
    nativePauseEmbeddedBrowserMedia();
    emitCommand({ target: 'video', type: 'play', byUser });
  }
  return true;
}

export function pauseVideo(byUser = true): boolean {
  if (!state.video.currentTrack) return false;
  emitCommand({ target: 'video', type: 'pause', byUser });
  return true;
}

export function resumeVideo(byUser = true): boolean {
  if (!state.video.currentTrack || !state.video.currentTrack.playableInApp) return false;
  if (state.video.endedAtMs !== null) {
    _updateChannelTelemetry('video', { endedAtMs: null });
  }
  if (state.music.isPlaying) {
    emitCommand({ target: 'music', type: 'pause', byUser: false });
    state = withProjection(
      { ...state.music, isPlaying: false, isLoading: false },
      state.video,
      'video',
      state.musicViewMode,
      state.videoExpanded
    );
    emitState();
  } else if (state.activeChannel !== 'video') {
    state = withProjection(state.music, state.video, 'video', state.musicViewMode, state.videoExpanded);
    emitState();
  }
  nativePauseEmbeddedBrowserMedia();
  emitCommand({ target: 'video', type: 'play', byUser });
  return true;
}

function switchVideoTrackInPlace(nextIndex: number): MediaTrackItem | null {
  const current = state.video.currentTrack;
  const next = state.video.queue[nextIndex];
  if (!current || !next) return null;
  // Replacing the media session emits STOP and destroys the iframe. For YouTube
  // tracks, update the queue state and load the new ID into the existing player.
  if (!current.youtubeVideoId || !next.youtubeVideoId || current.directPlaybackUrl || next.directPlaybackUrl) {
    return playVideoTrackList(state.video.queue, nextIndex);
  }
  beginMediaRequest();
  const track: MediaTrackItem = { ...next, kind: 'movie' };
  const nextVideo: MediaChannelState = {
    ...state.video, currentIndex: nextIndex, currentTrack: track,
    isPlaying: false, isLoading: true, currentTimeSec: 0,
    durationSec: typeof track.durationSec === 'number' && track.durationSec > 0 ? track.durationSec : null,
    errorMessage: null, searchNotice: null, endedAtMs: null,
    // Preserve engineGeneration so the existing player and fullscreen host stay mounted.
  };
  state = withProjection(state.music, nextVideo, 'video', state.musicViewMode, state.videoExpanded);
  setGlobalSelfAudioState({ isMusicPlaying: false, songTitle: track.title, songArtist: track.artist });
  emitState();
  emitCommand({ target: 'video', type: 'loadTrack', track });
  return track;
}

/** Append more related video results without restarting the currently playing track. */
export function appendVideoQueue(items: MediaTrackItem[]): number {
  const existingIds = new Set(state.video.queue.map((item) => item.id));
  const existingYoutubeIds = new Set(
    state.video.queue.map((item) => item.youtubeVideoId).filter((id): id is string => Boolean(id))
  );
  const additions: MediaTrackItem[] = [];
  for (const item of items) {
    if (!item.playableInApp || item.isSearchOnly || !item.id) continue;
    if (existingIds.has(item.id)) continue;
    if (item.youtubeVideoId && existingYoutubeIds.has(item.youtubeVideoId)) continue;

    // Update the sets immediately so duplicates inside the same response page
    // are rejected as well as duplicates already present in the queue.
    existingIds.add(item.id);
    if (item.youtubeVideoId) existingYoutubeIds.add(item.youtubeVideoId);
    additions.push({ ...item, kind: 'movie' });
  }
  if (additions.length === 0) return 0;
  const nextVideo: MediaChannelState = {
    ...state.video,
    queue: [...state.video.queue, ...additions],
  };
  state = withProjection(state.music, nextVideo, 'video', state.musicViewMode, state.videoExpanded);
  emitState();
  return additions.length;
}

export function nextVideoTrack(): MediaTrackItem | null {
  if (state.video.queue.length <= 1) return null;
  return switchVideoTrackInPlace((state.video.currentIndex + 1) % state.video.queue.length);
}

export function prevVideoTrack(): MediaTrackItem | null {
  if (state.video.queue.length <= 1) return null;
  return switchVideoTrackInPlace((state.video.currentIndex - 1 + state.video.queue.length) % state.video.queue.length);
}

export function seekVideoTo(seconds: number): void {
  if (!state.video.currentTrack || !Number.isFinite(seconds)) return;
  if (state.video.endedAtMs !== null) {
    _updateChannelTelemetry('video', { endedAtMs: null });
  }
  // Duration telemetry can briefly be unavailable while the YouTube iframe
  // is becoming ready. Still forward a non-negative seek; clamp once known.
  const duration = state.video.durationSec;
  const safeSeconds = Math.max(0, seconds);
  const clamped = typeof duration === 'number' && Number.isFinite(duration) && duration > 0
    ? Math.min(duration, safeSeconds)
    : safeSeconds;
  emitCommand({ target: 'video', type: 'seek', seconds: clamped });
}

// --- Backward-compatible unified helpers operating on activeChannel ---

export function togglePlayPause(byUser = true): boolean {
  return state.activeChannel === 'video' ? toggleVideoPlayPause(byUser) : toggleMusicPlayPause(byUser);
}

export function pauseMedia(byUser = true): boolean {
  const m = pauseMusic(byUser);
  const v = pauseVideo(byUser);
  return m || v;
}

export function resumeMedia(byUser = true): boolean {
  return state.activeChannel === 'video' ? resumeVideo(byUser) : resumeMusic(byUser);
}

export function nextTrack(): MediaTrackItem | null {
  return state.activeChannel === 'video' ? nextVideoTrack() : nextMusicTrack();
}

export function prevTrack(): MediaTrackItem | null {
  return state.activeChannel === 'video' ? prevVideoTrack() : prevMusicTrack();
}

export function seekTo(seconds: number): void {
  if (state.activeChannel === 'video') {
    seekVideoTo(seconds);
  } else {
    seekMusicTo(seconds);
  }
}

export function setMediaViewMode(viewMode: MediaPlayerViewMode): void {
  state = withProjection(state.music, state.video, state.activeChannel, viewMode, state.videoExpanded);
  emitState();
}

export function toggleVideoExpanded(): void {
  state = withProjection(
    state.music,
    state.video,
    state.activeChannel,
    state.musicViewMode,
    !state.videoExpanded
  );
  emitState();
}

export function closeAndStopMedia(): void {
  stopCurrentMediaEngines();
  audioTaskManager.unregisterMediaController();
  setGlobalSelfAudioState({ isMusicPlaying: false });
  state = withProjection(emptyChannel(), emptyChannel(), null, 'closed', false);
  emitState();
}

export async function openChannelInExternal(
  channel: 'music' | 'video',
  optionId: MediaExternalOption['id'] = 'youtube'
): Promise<boolean> {
  const track = channel === 'video' ? state.video.currentTrack : state.music.currentTrack;
  if (!track) return false;
  const opt = track.externalOptions.find((o) => o.id === optionId) || track.externalOptions[0];
  if (!opt) return false;
  audioTaskManager.markExternalAppOpened();
  if (channel === 'video') nativeSetVideoPictureInPictureEligible(false);
  emitCommand({ target: channel, type: 'pause', byUser: true });
  return openMediaExternalOption(opt);
}

export async function openCurrentInExternal(
  optionId: MediaExternalOption['id'] = 'youtube'
): Promise<boolean> {
  const target: 'music' | 'video' = state.activeChannel === 'video' ? 'video' : 'music';
  return openChannelInExternal(target, optionId);
}

export function handleNativeMediaSessionAction(
  action: 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'seek',
  positionMs?: number,
  requestedChannel?: 'music' | 'video'
): void {
  // Android's MediaSession represents exactly one channel. Route capsule
  // actions to that channel only; pausing both players caused the inactive
  // player to lose its state and could desynchronise the active session.
  const channel: 'music' | 'video' =
    requestedChannel === 'video' && state.video.currentTrack
      ? 'video'
      : requestedChannel === 'music' && state.music.currentTrack
        ? 'music'
        : state.activeChannel === 'video' || (!state.activeChannel && state.video.currentTrack)
          ? 'video'
          : 'music';
  switch (action) {
    case 'play':
      channel === 'video' ? resumeVideo(true) : resumeMusic(true);
      break;
    case 'pause':
      channel === 'video' ? pauseVideo(true) : pauseMusic(true);
      break;
    case 'next':
      channel === 'video' ? nextVideoTrack() : nextMusicTrack();
      break;
    case 'previous':
      channel === 'video' ? prevVideoTrack() : prevMusicTrack();
      break;
    case 'stop':
      closeAndStopMedia();
      break;
    case 'seek':
      if (typeof positionMs === 'number' && Number.isFinite(positionMs)) {
        const seconds = Math.max(0, positionMs / 1000);
        channel === 'video' ? seekVideoTo(seconds) : seekMusicTo(seconds);
      }
      break;
  }
}
