import { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { audioTaskManager, MediaPlaybackController } from '../services/audioTaskManager';
import type { MediaTrackItem } from '../services/mediaSearchService';
import {
  _updateChannelTelemetry, getMediaPlayerState, markChannelPlaybackEnded,
  MediaPlayerState, nextVideoTrack, playVideoTrackList, subscribeMediaPlayerCommands,
} from '../services/mediaPlayerStore';
import { loadYouTubeIframeApi, YTPlayerInstance } from './LiquidMediaPlayer';
import { isNativeAndroid, nativeOpenVideoPlayer, nativeControlVideoPlayback, nativeStartYouTubePlayer, nativeControlYouTubePlayer, nativeStopYouTubePlayer, nativeSetWebViewMediaPlaybackActive, nativeIsAppInForeground, nativeUpdateMediaSession, nativeClearMediaSession, nativeOpenYouTubeMedia, getBridge } from '../utils/capacitorBridge';
import { reportMediaPlaybackError } from '../services/mediaCrashDiagnostics';

const VIDEO_PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2] as const;
type Args = {
  playerState: MediaPlayerState;
  savedVolume: number;
  videoMuted: boolean;
  videoPlaybackRate: number;
  setVideoPlaybackRate: (rate: number) => void;
  setAvailableVideoPlaybackRates: (rates: number[]) => void;
  enabled?: boolean;
  singleWebViewYouTube?: boolean;
  repeatCurrentVideo?: boolean;
  autoPlayNext?: boolean;
};

export function useVideoPlayerEngine({ playerState, savedVolume, videoMuted, videoPlaybackRate, setVideoPlaybackRate, setAvailableVideoPlaybackRates, enabled = true, singleWebViewYouTube = false, repeatCurrentVideo = false, autoPlayNext = true }: Args) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const forcePlayOnRetryRef = useRef(false);
  const autoplayRetryTimersRef = useRef<Set<number>>(new Set());
  const clearAutoplayRetryTimers = () => {
    autoplayRetryTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    autoplayRetryTimersRef.current.clear();
  };
  const pendingPlaybackCommandRef = useRef<'play' | 'pause' | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const resumeSnapshotRef = useRef<{ trackId: string; engineGeneration: number; currentTimeSec: number; wasPlaying: boolean } | null>(null);
  const observedEngineGenerationRef = useRef(playerState.video.engineGeneration);
  const activeTrackRef = useRef(playerState.video.currentTrack);
  const pendingTrackLoadRef = useRef<MediaTrackItem | null>(null);
  const isPlayingRef = useRef(false);
  const pauseRequestedByInterruptRef = useRef(false);
  // Distinguish an explicit user pause from Chromium's transient WebView lifecycle pause.
  const pauseRequestedByUserRef = useRef(false);
  const pauseRequestedByCommandRef = useRef(false);
  // Invalidates delayed background-resume callbacks after any newer playback intent/state.
  const lifecycleResumeGenerationRef = useRef(0);
  // Failed YouTube embeds are skipped within the current search queue instead of
  // leaving the user on a permanent thumbnail/loading state.
  const failedEmbedVideoIdsRef = useRef<Set<string>>(new Set());
  const embedAutoSkipPendingRef = useRef(false);
  const autoplayBlockedRetryGenerationRef = useRef(-1);
  const directNativeVideoRef = useRef(false);
  const nativeYouTubeSnapshotRef = useRef({ ready: false, playing: false, currentTime: 0, duration: 0, playbackRate: 1, playbackRates: [1] as number[], qualityLevels: [] as string[], quality: 'auto', playerState: -1 });
  const configRef = useRef({ savedVolume, videoMuted, videoPlaybackRate });
  configRef.current = { savedVolume, videoMuted, videoPlaybackRate };
  const playbackOptionsRef = useRef({ repeatCurrentVideo, autoPlayNext });
  playbackOptionsRef.current = { repeatCurrentVideo, autoPlayNext };
  activeTrackRef.current = playerState.video.currentTrack;
  isPlayingRef.current = playerState.video.isPlaying;

  const backgroundYouTubeHandoffRef = useRef<string | null>(null);
  const backgroundYouTubeTrackId = playerState.video.currentTrack?.id || null;

  // YouTube's embedded IFrame is not a reliable background audio owner on Android.
  // When a user backgrounds the app during an active YouTube video, pause the
  // embedded session and hand the exact video (plus its current position) to the
  // official YouTube app. Direct MP4/HLS/DASH playback remains in Native Media3.
  useEffect(() => {
    backgroundYouTubeHandoffRef.current = null;
  }, [backgroundYouTubeTrackId]);

  useEffect(() => {
    const track = playerState.video.currentTrack;
    if (!isNativeAndroid() || playerState.activeChannel !== 'video'
        || !playerState.video.isPlaying || !track?.youtubeVideoId) return;
    let disposed = false;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('appStateChange', ({ isActive }) => {
      if (disposed || isActive || backgroundYouTubeHandoffRef.current === track.id) return;
      const latest = getMediaPlayerState();
      if (latest.activeChannel !== 'video'
          || latest.video.currentTrack?.id !== track.id
          || !latest.video.isPlaying) return;

      backgroundYouTubeHandoffRef.current = track.id;
      let positionSec = Math.max(0, latest.video.currentTimeSec || 0);
      // Mark this as an intentional handoff pause. Otherwise the normal
      // background-lifecycle recovery can immediately resume the iframe and
      // race the official YouTube app launch.
      pauseRequestedByCommandRef.current = true;
      try {
        const measured = playerRef.current?.getCurrentTime?.();
        if (Number.isFinite(measured) && Number(measured) >= 0) positionSec = Number(measured);
        playerRef.current?.pauseVideo();
      } catch { /* The native handoff remains the fallback if the iframe is already suspended. */ }
      window.setTimeout(() => {
        if (backgroundYouTubeHandoffRef.current === track.id) {
          pauseRequestedByCommandRef.current = false;
        }
      }, 1500);

      _updateChannelTelemetry('video', {
        isPlaying: false,
        isLoading: false,
        currentTimeSec: positionSec,
      });
      void nativeSetWebViewMediaPlaybackActive(false);
      const startAt = Math.floor(positionSec);
      const url = `https://www.youtube.com/watch?v=${encodeURIComponent(track.youtubeVideoId!)}&t=${startAt}s`;
      void nativeOpenYouTubeMedia({ videoId: track.youtubeVideoId!, url }).then((result) => {
        console.info('[VL-VIDEO-BACKGROUND-HANDOFF]', {
          trackId: track.id, videoId: track.youtubeVideoId,
          positionSec: startAt, opened: result.opened, pendingUnlock: result.pendingUnlock,
        });
      });
    }).then((handle) => {
      if (disposed) void handle.remove();
      else listenerHandle = handle;
    }).catch((error) => {
      console.warn('[VL-VIDEO-BACKGROUND-HANDOFF] Could not register app lifecycle listener.', error);
    });
    return () => {
      disposed = true;
      if (listenerHandle) void listenerHandle.remove();
    };
  }, [
    playerState.activeChannel,
    playerState.video.currentTrack?.id,
    playerState.video.currentTrack?.youtubeVideoId,
    playerState.video.isPlaying,
  ]);

  const stopEngine = () => {
    lifecycleResumeGenerationRef.current += 1;
    clearAutoplayRetryTimers();
    if (isNativeAndroid() && singleWebViewYouTube) void nativeSetWebViewMediaPlaybackActive(false);
    pauseRequestedByInterruptRef.current = false;
    pauseRequestedByCommandRef.current = false;
    isPlayingRef.current = false;
    readyRef.current = false;
    if (playerRef.current) {
      try { playerRef.current.stopVideo(); } catch { /* Ignore teardown errors. */ }
      try { playerRef.current.destroy(); } catch { /* Ignore teardown errors. */ }
      playerRef.current = null;
      readyRef.current = false;
    }
    if (hostRef.current) hostRef.current.innerHTML = '';
  };
  const applyVolume = (effectiveMediaVolume: number) => {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    const effectiveVolume = Number.isFinite(effectiveMediaVolume)
      ? Math.max(0, Math.min(100, effectiveMediaVolume))
      : 0;
    // STREAM_MUSIC remains the only user-volume control on Android. Apply only
    // the temporary speech duck as YouTube's internal gain, just like the
    // native Media3 player path; use the manager's live duck state rather than
    // React's possibly one-render-old saved-volume snapshot.
    const androidTransientGain = audioTaskManager.isDucked() ? 20 : 100;
    try {
      player.setVolume(isNativeAndroid() ? androidTransientGain : effectiveVolume);
      if (configRef.current.videoMuted || effectiveVolume <= 0) player.mute?.();
      else player.unMute?.();
    } catch { /* Retry on next native volume synchronization tick. */ }
  };

  useEffect(() => {
    if (!enabled) {
      // Keep the hook mounted but release its iframe while Assistant media routing is isolated.
      stopEngine();
      return;
    }
    const track = playerState.video.currentTrack;
    if (!track || !track.playableInApp || track.isSearchOnly
        || (!track.youtubeVideoId && !track.directPlaybackUrl)) {
      stopEngine(); resumeSnapshotRef.current = null; return;
    }
    if (playerState.activeChannel !== 'video' && !playerRef.current && !directNativeVideoRef.current) return;

    // A new playlist request (including asking the Assistant to open the same
    // movie again) increments engineGeneration. Never reuse the previous session's
    // paused snapshot or pending Pause command for that new Play request.
    if (observedEngineGenerationRef.current !== playerState.video.engineGeneration) {
      observedEngineGenerationRef.current = playerState.video.engineGeneration;
      forcePlayOnRetryRef.current = true;
      failedEmbedVideoIdsRef.current.clear();
      embedAutoSkipPendingRef.current = false;
      autoplayBlockedRetryGenerationRef.current = -1;
      clearAutoplayRetryTimers();
      pendingPlaybackCommandRef.current = null;
      pauseRequestedByInterruptRef.current = false;
      pauseRequestedByUserRef.current = false;
      pauseRequestedByCommandRef.current = false;
    }
    const storedSnapshot = resumeSnapshotRef.current;
    if (storedSnapshot && (
      storedSnapshot.trackId !== track.id
      || storedSnapshot.engineGeneration !== playerState.video.engineGeneration
    )) {
      resumeSnapshotRef.current = null;
    }
    const resumeSnapshot = resumeSnapshotRef.current;

    if (isNativeAndroid() && track.directPlaybackUrl) {
      let cancelled = false;
      directNativeVideoRef.current = true;
      pendingPlaybackCommandRef.current = null;
      const nativeController: MediaPlaybackController = {
        kind: 'movie',
        isPlaying: () => getMediaPlayerState().video.isPlaying,
        pauseForInterrupt: () => { void nativeControlVideoPlayback('pause', { byUser: false }); },
        resumeFromInterrupt: () => { void nativeControlVideoPlayback('play', { byUser: false }); },
        applyEffectiveVolume: () => { /* Android STREAM_MUSIC owns output volume. */ },
        stopAndRelease: () => { void nativeControlVideoPlayback('stop', { byUser: false }); },
      };
      audioTaskManager.registerMediaController(nativeController);
      _updateChannelTelemetry('video', { isLoading: true, isPlaying: false, errorMessage: null });
      void nativeOpenVideoPlayer({
        url: track.directPlaybackUrl,
        title: track.title,
        artist: track.artist,
        mimeType: track.mediaMimeType,
      }).then((result) => {
        if (cancelled) return;
        _updateChannelTelemetry('video', {
          isLoading: false,
          isPlaying: Boolean(result.ok),
          errorMessage: result.ok ? null : (result.error || 'Không mở được video Media3.'),
        });
        if (result.ok) {
          // Apply saved video preferences to the shared Media3 session only after
          // the service has accepted the new direct-video item.
          void nativeControlVideoPlayback('speed', { volume: configRef.current.videoPlaybackRate || 1 });
          void nativeControlVideoPlayback('repeatVideo', { volume: playbackOptionsRef.current.repeatCurrentVideo ? 1 : 0 });
        }
      });
      return () => {
        cancelled = true;
        audioTaskManager.unregisterMediaController(nativeController);
        if (directNativeVideoRef.current) {
          directNativeVideoRef.current = false;
          const latest = getMediaPlayerState();
          // Never let an old hook cleanup STOP a replacement video session.
          if (latest.video.currentTrack?.id === track.id && latest.activeChannel !== 'video') {
            void nativeControlVideoPlayback('pause', { byUser: false });
          }
        }
      };
    }
    const releaseLegacyNativeYouTube = isNativeAndroid()
      && singleWebViewYouTube
      && Boolean(track.youtubeVideoId)
      ? nativeStopYouTubePlayer()
      : Promise.resolve();
    if (isNativeAndroid() && track.youtubeVideoId && !singleWebViewYouTube) {
      let cancelled = false;
      let listener: { remove: () => Promise<void> } | null = null;
      const snapshot = nativeYouTubeSnapshotRef.current;
      snapshot.ready = false;
      snapshot.playing = false;
      snapshot.currentTime = resumeSnapshot?.currentTimeSec || 0;
      snapshot.duration = 0;
      snapshot.playbackRate = configRef.current.videoPlaybackRate || 1;
      snapshot.playbackRates = [1];
      snapshot.qualityLevels = [];
      snapshot.playerState = -1;
      readyRef.current = false;
      isPlayingRef.current = false;
      const adapter = {
        playVideo: () => { void nativeControlYouTubePlayer('play'); },
        pauseVideo: () => { void nativeControlYouTubePlayer('pause'); },
        stopVideo: () => { void nativeControlYouTubePlayer('stop'); },
        destroy: () => { void nativeStopYouTubePlayer(); },
        seekTo: (seconds: number) => { snapshot.currentTime = Math.max(0, seconds); void nativeControlYouTubePlayer('seek', { value: snapshot.currentTime }); },
        setVolume: (volume: number) => { void nativeControlYouTubePlayer('volume', { value: Math.max(0, Math.min(100, volume)) }); },
        mute: () => { void nativeControlYouTubePlayer('mute'); },
        unMute: () => { void nativeControlYouTubePlayer('unmute'); },
        setPlaybackRate: (rate: number) => { void nativeControlYouTubePlayer('rate', { value: rate }); },
        getPlaybackRate: () => snapshot.playbackRate,
        getAvailablePlaybackRates: () => snapshot.playbackRates,
        getCurrentTime: () => snapshot.currentTime,
        getDuration: () => snapshot.duration,
        getAvailableQualityLevels: () => snapshot.qualityLevels,
        getPlaybackQuality: () => snapshot.quality,
        setPlaybackQuality: (quality: string) => { void nativeControlYouTubePlayer('quality', { quality }); },
        getPlayerState: () => snapshot.playerState,
        getIframe: () => null,
      } as unknown as YTPlayerInstance;
      playerRef.current = adapter;
      const nativeController: MediaPlaybackController = {
        kind: 'movie',
        isPlaying: () => snapshot.playing,
        pauseForInterrupt: () => { pauseRequestedByInterruptRef.current = true; void nativeControlYouTubePlayer('pause'); },
        resumeFromInterrupt: () => { pauseRequestedByInterruptRef.current = false; void nativeControlYouTubePlayer('play'); },
        applyEffectiveVolume: applyVolume,
        stopAndRelease: stopEngine,
      };
      audioTaskManager.registerMediaController(nativeController);
      _updateChannelTelemetry('video', { isLoading: true, isPlaying: false, errorMessage: null });
      const attachListenerAndStart = async () => {
        try {
          const bridge = getBridge();
          if (!bridge) throw new Error('Không kết nối được Native Android Bridge.');
          listener = await bridge.addListener('nativeYouTubeState', (data: any) => {
            if (cancelled || data?.videoId !== track.youtubeVideoId) return;
            const event = String(data?.event || '');
            snapshot.currentTime = Math.max(0, Number(data?.currentTime) || 0);
            snapshot.duration = Math.max(0, Number(data?.duration) || 0);
            snapshot.playbackRate = Number(data?.playbackRate) || 1;
            snapshot.playbackRates = Array.isArray(data?.playbackRates) && data.playbackRates.length ? data.playbackRates.map(Number).filter(Number.isFinite) : [1];
            snapshot.qualityLevels = Array.isArray(data?.qualityLevels) ? data.qualityLevels.map(String) : [];
            snapshot.quality = String(data?.quality || 'auto');
            snapshot.playerState = Number.isFinite(Number(data?.playerState)) ? Number(data.playerState) : snapshot.playerState;
            snapshot.playing = Boolean(data?.playing) || snapshot.playerState === 1;
            if (event === 'ready') {
              snapshot.ready = true;
              readyRef.current = true;
              const rates = VIDEO_PLAYBACK_RATES.filter((rate) => snapshot.playbackRates.includes(rate));
              setAvailableVideoPlaybackRates(rates.length ? rates : [1]);
              setVideoPlaybackRate(snapshot.playbackRate);
              if (snapshot.duration > 0) _updateChannelTelemetry('video', { durationSec: snapshot.duration });
              applyVolume(audioTaskManager.getEffectiveMediaVolume());
              const pendingCommand = pendingPlaybackCommandRef.current;
              pendingPlaybackCommandRef.current = null;
              if (pendingCommand === 'pause') adapter.pauseVideo();
              else if (pendingCommand === 'play') adapter.playVideo();
              if (resumeSnapshot?.trackId === track.id) resumeSnapshotRef.current = null;
            } else if (event === 'error') {
              snapshot.ready = false;
              readyRef.current = false;
              const error = new Error('YouTube IFrame native error ' + String(data?.errorCode ?? 'unknown'));
              reportMediaPlaybackError(error, 'useVideoPlayerEngine.nativeYouTube');
              audioTaskManager.notifyMediaPlaybackState(false, false);
              const fallbackMessage = Number(data?.errorCode) === 150
                ? 'YouTube chặn phát video trong trình phát nhúng (mã 150). Anh có thể mở trang YouTube đầy đủ bằng trình duyệt để thử phát.'
                : 'YouTube không phát được video này trong WebView Android.';
              _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: fallbackMessage });
              return;
            }
            if (event === 'state' || event === 'ready' || event === 'time') {
              const state = snapshot.playerState;
              if (state === 1 || snapshot.playing) {
                isPlayingRef.current = true;
                audioTaskManager.notifyMediaPlaybackState(true, false);
                _updateChannelTelemetry('video', { isPlaying: true, isLoading: false, currentTimeSec: snapshot.currentTime, durationSec: snapshot.duration || undefined, errorMessage: null, endedAtMs: null });
              } else if (state === 2 || state === 5 || state === -1) {
                isPlayingRef.current = false;
                const interrupted = pauseRequestedByInterruptRef.current;
                pauseRequestedByInterruptRef.current = false;
                audioTaskManager.notifyMediaPlaybackState(false, !interrupted);
                _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, currentTimeSec: snapshot.currentTime, durationSec: snapshot.duration || undefined });
              } else if (state === 3) {
                _updateChannelTelemetry('video', { isLoading: true, currentTimeSec: snapshot.currentTime, durationSec: snapshot.duration || undefined });
              } else if (state === 0) {
                isPlayingRef.current = false;
                audioTaskManager.notifyMediaPlaybackState(false, false);
                const current = getMediaPlayerState().video;
                if (playbackOptionsRef.current.repeatCurrentVideo && playerRef.current) {
                  playerRef.current.seekTo(0, true);
                  playerRef.current.playVideo();
                  _updateChannelTelemetry('video', { isPlaying: true, isLoading: false, currentTimeSec: 0, endedAtMs: null });
                } else if (playbackOptionsRef.current.autoPlayNext && current.queue.length > 1 && current.currentIndex < current.queue.length - 1) {
                  _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
                  nextVideoTrack();
                } else markChannelPlaybackEnded('video');
              }

              // The Android-native YouTube WebView is the active decoder on HONOR.
              // Publish its state to the one shared Android MediaSession; otherwise
              // the headphone action can hide the player while HONOR Live has no
              // reliable session to display. Do not republish on 500 ms time ticks.
              if (event === 'ready' || event === 'state') {
                const current = getMediaPlayerState().video;
                const playing = state === 1 || snapshot.playing;
                const buffering = state === 3;
                void nativeSetWebViewMediaPlaybackActive(playing || buffering);
                void nativeUpdateMediaSession({
                  title: current.currentTrack?.title || 'YouTube',
                  artist: current.currentTrack?.artist || 'VĨ LƯƠNG BUSINESS',
                  channel: 'video',
                  playing,
                  loading: buffering,
                  positionMs: Math.round(snapshot.currentTime * 1000),
                  durationMs: Math.round(snapshot.duration * 1000),
                  hasNext: current.currentIndex < current.queue.length - 1,
                  hasPrevious: current.currentIndex > 0,
                });
              }
            }
            if (event === 'rate') setVideoPlaybackRate(snapshot.playbackRate);
          });
          const startResult = await nativeStartYouTubePlayer({
            videoId: track.youtubeVideoId!,
            autoplay: pendingPlaybackCommandRef.current !== 'pause',
            volume: audioTaskManager.getEffectiveMediaVolume(),
            muted: configRef.current.videoMuted,
            playbackRate: configRef.current.videoPlaybackRate,
            startSeconds: resumeSnapshot?.trackId === track.id ? resumeSnapshot.currentTimeSec : 0,
          });
          if (!cancelled && !startResult.ok) {
            throw new Error(startResult.error || 'Không mở được YouTube Native WebView.');
          }
        } catch (error) {
          if (cancelled) return;
          reportMediaPlaybackError(error, 'useVideoPlayerEngine.nativeYouTube.start');
          _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: error instanceof Error ? error.message : 'Không khởi chạy được YouTube Native WebView.' });
        }
      };
      void attachListenerAndStart();
      return () => {
        cancelled = true;
        if (listener) void listener.remove();
        audioTaskManager.unregisterMediaController(nativeController);
        void nativeStopYouTubePlayer();
        if (playerRef.current === adapter) playerRef.current = null;
        readyRef.current = false;
        isPlayingRef.current = false;
      };
    }
    if (!track.youtubeVideoId) {
      stopEngine();
      _updateChannelTelemetry('video', {
        isLoading: false, isPlaying: false,
        errorMessage: 'Nguồn video không có URL trực tiếp hợp lệ hoặc YouTube ID.',
      });
      return;
    }
    let cancelled = false;
    let playerReadyTimer: number | null = null;
    stopEngine();
    const controller: MediaPlaybackController = {
      kind: 'movie',
      isPlaying: () => isPlayingRef.current,
      pauseForInterrupt: () => {
        if (!playerRef.current || !readyRef.current) return;
        try { pauseRequestedByInterruptRef.current = true; playerRef.current.pauseVideo(); }
        catch { pauseRequestedByInterruptRef.current = false; }
      },
      resumeFromInterrupt: () => {
        const player = playerRef.current;
        if (!player || !readyRef.current) return;
        pauseRequestedByInterruptRef.current = false;
        const resumeGeneration = ++lifecycleResumeGenerationRef.current;
        const resume = () => {
          if (cancelled || playerRef.current !== player || !readyRef.current
              || lifecycleResumeGenerationRef.current !== resumeGeneration
              || pauseRequestedByInterruptRef.current || pauseRequestedByUserRef.current) return;
          try { applyVolume(audioTaskManager.getEffectiveMediaVolume()); player.playVideo(); }
          catch { /* Ignore. */ }
        };
        if (isNativeAndroid() && singleWebViewYouTube) {
          void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
            if (ready) resume();
            else _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: 'Không mở được phiên phát nền của WebView.' });
          });
        } else resume();
      },
      applyEffectiveVolume: applyVolume,
      stopAndRelease: stopEngine,
    };
    audioTaskManager.registerMediaController(controller);
    // Android keeps the main WebView autoplay gate closed while no video session
    // owns it. Acquire the native media-playback lease BEFORE loading the YouTube
    // iframe; opening it only after IFrame onReady is too late on some HONOR WebViews.
    let nativePlaybackLeaseActive = false;
    const mount = async () => {
      const host = hostRef.current;
      if (!host) return;
      try {
      // Await removal of the legacy native YouTube WebView before creating the
      // IFrame inside the app WebView; never let both video surfaces overlap.
      await releaseLegacyNativeYouTube;
      if (cancelled || hostRef.current !== host) return;
      if (isNativeAndroid() && singleWebViewYouTube) {
        console.info('[VL-VIDEO-TRACE] autoplay_preflight_start', {
          trackId: track.id, videoId: track.youtubeVideoId,
          engineGeneration: playerState.video.engineGeneration,
        });
        const leaseReady = await nativeSetWebViewMediaPlaybackActive(true);
        if (cancelled || hostRef.current !== host) {
          if (leaseReady) void nativeSetWebViewMediaPlaybackActive(false);
          return;
        }
        if (!leaseReady) {
          throw new Error('Android không mở được quyền phát media cho WebView trước khi tải YouTube.');
        }
        nativePlaybackLeaseActive = true;
        console.info('[VL-VIDEO-TRACE] autoplay_preflight_ready', {
          trackId: track.id, videoId: track.youtubeVideoId,
          engineGeneration: playerState.video.engineGeneration,
        });
      }
      const YT = await loadYouTubeIframeApi();
      if (cancelled || hostRef.current !== host) return;
      if (!YT?.Player) {
        if (nativePlaybackLeaseActive) {
          nativePlaybackLeaseActive = false;
          void nativeSetWebViewMediaPlaybackActive(false);
        }
        _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Không tải được trình phát video nội bộ. Anh có thể mở kết quả khác trong tab Web.' });
        return;
      }
      // Create the iframe ourselves so its HTTP Referer policy is set before
      // YouTube's first navigation. WebView embeds can otherwise omit Referer
      // and be rejected with IFrame API error 153.
      const mountEl = document.createElement('iframe');
      mountEl.className = 'w-full h-full border-0';
      mountEl.title = 'YouTube video player';
      mountEl.width = '100%';
      mountEl.height = '100%';
      mountEl.referrerPolicy = 'strict-origin-when-cross-origin';
      mountEl.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen; accelerometer; gyroscope';
      mountEl.allowFullscreen = true;
      const playerUrl = new URL(`https://www.youtube.com/embed/${encodeURIComponent(track.youtubeVideoId!)}`);
      playerUrl.searchParams.set('enablejsapi', '1');
      playerUrl.searchParams.set('origin', window.location.origin);
      playerUrl.searchParams.set('autoplay', '1');
      playerUrl.searchParams.set('playsinline', '1');
      playerUrl.searchParams.set('mute', '0');
      playerUrl.searchParams.set('rel', '0');
      playerUrl.searchParams.set('controls', '0');
      playerUrl.searchParams.set('fs', '0');
      playerUrl.searchParams.set('iv_load_policy', '3');
      playerUrl.searchParams.set('disablekb', '1');
      playerUrl.searchParams.set('hl', 'vi');
      mountEl.src = playerUrl.toString();
      host.replaceChildren(mountEl);
      try {
        playerReadyTimer = window.setTimeout(() => {
          playerReadyTimer = null;
          if (cancelled || readyRef.current) return;
          if (nativePlaybackLeaseActive) {
            nativePlaybackLeaseActive = false;
            void nativeSetWebViewMediaPlaybackActive(false);
          }
          console.warn('[VL-VIDEO-TRACE] iframe_ready_timeout', {
            trackId: track.id, videoId: track.youtubeVideoId,
            engineGeneration: playerState.video.engineGeneration,
          });
          _updateChannelTelemetry('video', {
            isPlaying: false,
            isLoading: false,
            errorMessage: 'YouTube không phản hồi khi khởi tạo video. Anh kiểm tra mạng hoặc bấm Thử lại.',
          });
        }, 15000);
        // The iframe already contains the video ID/player parameters above;
        // the official IFrame API supports attaching YT.Player to that iframe.
        playerRef.current = new YT.Player(mountEl, {
          events: {
            onReady: (event) => {
              if (cancelled || playerRef.current !== event.target) return;
              if (playerReadyTimer !== null) { window.clearTimeout(playerReadyTimer); playerReadyTimer = null; }
              try {
              readyRef.current = true;
              console.info('[VL-VIDEO-TRACE] iframe_ready', {
                trackId: track.id, videoId: track.youtubeVideoId,
                engineGeneration: playerState.video.engineGeneration,
                playerState: event.target.getPlayerState?.() ?? -1,
                nativePlaybackLeaseActive,
              });
              const queuedTrackLoad = pendingTrackLoadRef.current;
              pendingTrackLoadRef.current = null;
              if (queuedTrackLoad?.youtubeVideoId) event.target.loadVideoById(queuedTrackLoad.youtubeVideoId);
              const pendingPlaybackCommand = pendingPlaybackCommandRef.current;
              pendingPlaybackCommandRef.current = null;
              const sourceRates = event.target.getAvailablePlaybackRates?.() || [1];
              const supported = VIDEO_PLAYBACK_RATES.filter((rate) => sourceRates.includes(rate));
              const rates = supported.includes(1) ? supported : [1];
              setAvailableVideoPlaybackRates(rates);
              // Read the latest controls when the asynchronous YouTube iframe becomes ready.
              // Volume and speed may have changed while the API/player was loading.
              const latestPlaybackRate = configRef.current.videoPlaybackRate;
              const initialRate = rates.includes(latestPlaybackRate) ? latestPlaybackRate : 1;
              setVideoPlaybackRate(initialRate);
              try { event.target.setPlaybackRate?.(initialRate); } catch { /* Source default. */ }
              // Re-apply the current single-source-of-truth volume after ready; the
              // controller registration above happens before the iframe is ready.
              applyVolume(audioTaskManager.getEffectiveMediaVolume());
              try {
                const iframe = event.target.getIframe?.();
                if (iframe) { iframe.style.width = '100%'; iframe.style.height = '100%'; iframe.style.position = 'absolute'; iframe.style.inset = '0'; iframe.style.border = '0'; }
              } catch { /* Keep native controls. */ }
              try {
                const duration = event.target.getDuration();
                if (Number.isFinite(duration) && duration > 0) _updateChannelTelemetry('video', { durationSec: duration });
                const forcePlayAfterRetry = forcePlayOnRetryRef.current;
                forcePlayOnRetryRef.current = false;
                if (resumeSnapshot?.trackId === track.id && resumeSnapshot.currentTimeSec > 0) {
                  event.target.seekTo(resumeSnapshot.currentTimeSec, true);
                  resumeSnapshotRef.current = null;
                }
                if (pendingPlaybackCommand === 'pause') {
                  event.target.pauseVideo();
                } else if (pendingPlaybackCommand === 'play' || resumeSnapshot?.wasPlaying || forcePlayAfterRetry || !resumeSnapshot) {
                  // A fresh track generation is an explicit Assistant/user Play request.
                  // Wait until Android confirms the main WebView gesture gate and FGS
                  // request before sending playVideo; fire-and-forget races Chromium.
                  const shouldCancelAutoplay = () => cancelled
                    || playerRef.current !== event.target
                    || !readyRef.current
                    || pauseRequestedByUserRef.current
                    || pauseRequestedByInterruptRef.current
                    || pauseRequestedByCommandRef.current
                    || pendingPlaybackCommandRef.current === 'pause';
                  const startPlayback = () => {
                    if (shouldCancelAutoplay()) return;
                    try {
                      if (event.target.getPlayerState() !== 1) event.target.playVideo();
                    } catch (error) {
                      reportMediaPlaybackError(error, 'useVideoPlayerEngine.onReady.play');
                    }
                  };
                  const schedulePlaybackRetries = () => {
                    [350, 900, 1700].forEach((delay) => {
                      const timer = window.setTimeout(() => {
                        autoplayRetryTimersRef.current.delete(timer);
                        startPlayback();
                      }, delay);
                      autoplayRetryTimersRef.current.add(timer);
                    });
                  };
                  if (isNativeAndroid() && singleWebViewYouTube) {
                    // The native WebView media lease was acquired before the iframe
                    // was created, so its very first autoplay attempt is not racing
                    // MainActivity's default requires-user-gesture policy.
                    if (nativePlaybackLeaseActive) {
                      startPlayback();
                      schedulePlaybackRetries();
                    } else {
                      console.error('[VL-VIDEO-TRACE] autoplay_lease_missing_on_ready', {
                        trackId: track.id, videoId: track.youtubeVideoId,
                      });
                      _updateChannelTelemetry('video', {
                        isPlaying: false, isLoading: false,
                        errorMessage: 'Phiên phát Android chưa được mở trước khi YouTube khởi tạo. Anh bấm Thử lại.',
                      });
                    }
                  } else {
                    startPlayback();
                    schedulePlaybackRetries();
                  }
                } else {
                  event.target.pauseVideo();
                }
                if (resumeSnapshot?.trackId === track.id) resumeSnapshotRef.current = null;
              } catch { /* Autoplay may be blocked. */ }
              } catch (error) {
                reportMediaPlaybackError(error, 'useVideoPlayerEngine.onReady');
                _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Không thể hoàn tất khởi tạo trình phát video.' });
              }
            },
            onStateChange: (event) => {
              if (cancelled || playerRef.current !== event.target) return;
              console.info('[VL-VIDEO-TRACE] iframe_state', {
                trackId: track.id, videoId: track.youtubeVideoId,
                engineGeneration: playerState.video.engineGeneration,
                state: event.data,
              });
              try {
              if (event.data === 1) {
                embedAutoSkipPendingRef.current = false;
                clearAutoplayRetryTimers();
                lifecycleResumeGenerationRef.current += 1;
                if (isNativeAndroid() && singleWebViewYouTube) {
                  void nativeSetWebViewMediaPlaybackActive(true);
                  const duration = Math.max(0, Number(event.target.getDuration()) || 0);
                  const position = Math.max(0, Number(event.target.getCurrentTime()) || 0);
                  nativeUpdateMediaSession({
                    title: getMediaPlayerState().video.currentTrack?.title || 'YouTube',
                    artist: getMediaPlayerState().video.currentTrack?.artist || 'VĨ LƯƠNG BUSINESS',
                    channel: 'video',
                    playing: true,
                    positionMs: Math.round(position * 1000),
                    durationMs: Math.round(duration * 1000),
                    hasNext: getMediaPlayerState().video.currentIndex < getMediaPlayerState().video.queue.length - 1,
                    hasPrevious: getMediaPlayerState().video.currentIndex > 0,
                  });
                }
                pauseRequestedByInterruptRef.current = false;
                pauseRequestedByUserRef.current = false;
                pauseRequestedByCommandRef.current = false;
                const duration = event.target.getDuration();
                audioTaskManager.notifyMediaPlaybackState(true, false);
                _updateChannelTelemetry('video', { isPlaying: true, isLoading: false, durationSec: Number.isFinite(duration) && duration > 0 ? duration : undefined, errorMessage: null, endedAtMs: null });
              } else if (event.data === 3) {
                embedAutoSkipPendingRef.current = false;
                _updateChannelTelemetry('video', { isLoading: true, errorMessage: null });
              }
              else if (event.data === 2) {
                const pauseGeneration = ++lifecycleResumeGenerationRef.current;
                const userPaused = pauseRequestedByUserRef.current;
                const commandPaused = pauseRequestedByCommandRef.current;
                const interrupted = pauseRequestedByInterruptRef.current;
                pauseRequestedByUserRef.current = false;
                pauseRequestedByCommandRef.current = false;
                pauseRequestedByInterruptRef.current = false;

                const commitPausedState = () => {
                  if (isNativeAndroid() && singleWebViewYouTube) {
                    void nativeSetWebViewMediaPlaybackActive(false);
                    const duration = Math.max(0, Number(event.target.getDuration()) || 0);
                    const position = Math.max(0, Number(event.target.getCurrentTime()) || 0);
                    nativeUpdateMediaSession({
                      title: getMediaPlayerState().video.currentTrack?.title || 'YouTube',
                      artist: getMediaPlayerState().video.currentTrack?.artist || 'VĨ LƯƠNG BUSINESS',
                      channel: 'video',
                      playing: false,
                      positionMs: Math.round(position * 1000),
                      durationMs: Math.round(duration * 1000),
                    });
                  }
                  audioTaskManager.notifyMediaPlaybackState(false, !interrupted);
                  _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
                };

                if (isNativeAndroid() && singleWebViewYouTube && !userPaused && !commandPaused && !interrupted) {
                  // YouTube can emit PAUSED just before Android publishes onPause and
                  // before document.hidden changes. Do not classify that first snapshot
                  // as a real user pause; confirm the Activity state after a short grace.
                  const resumeAfterLifecyclePause = () => {
                    if (cancelled || playerRef.current !== event.target
                        || lifecycleResumeGenerationRef.current !== pauseGeneration
                        || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current) return;
                    void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
                      if (!ready || cancelled || playerRef.current !== event.target
                          || lifecycleResumeGenerationRef.current !== pauseGeneration
                          || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current) return;
                      window.setTimeout(() => {
                        if (cancelled || playerRef.current !== event.target
                            || lifecycleResumeGenerationRef.current !== pauseGeneration
                            || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current) return;
                        try {
                          if (event.target.getPlayerState() !== 1) event.target.playVideo();
                        } catch { /* Best-effort resume of the same iframe after Activity backgrounding. */ }
                      }, 350);
                    });
                  };

                  void nativeIsAppInForeground().then((nativeAppInForeground) => {
                    if (cancelled || playerRef.current !== event.target
                        || lifecycleResumeGenerationRef.current !== pauseGeneration
                        || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current) return;
                    const backgroundLifecyclePause = document.hidden || nativeAppInForeground === false;
                    if (backgroundLifecyclePause) {
                      resumeAfterLifecyclePause();
                      return;
                    }

                    // The first native snapshot can still say foreground while Android
                    // is entering the background. Recheck after onPause/visibilitychange
                    // have had time to propagate before publishing PAUSED to MediaSession.
                    window.setTimeout(() => {
                      if (cancelled || playerRef.current !== event.target
                          || lifecycleResumeGenerationRef.current !== pauseGeneration
                          || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current) return;
                      void nativeIsAppInForeground().then((confirmedForeground) => {
                        if (cancelled || playerRef.current !== event.target
                            || lifecycleResumeGenerationRef.current !== pauseGeneration
                            || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current) return;
                        if (document.hidden || confirmedForeground === false) {
                          resumeAfterLifecyclePause();
                        } else {
                          commitPausedState();
                        }
                      });
                    }, 450);
                  });
                  return;
                }

                commitPausedState();
              } else if (event.data === 0) {
                lifecycleResumeGenerationRef.current += 1;
                pauseRequestedByCommandRef.current = false;
                if (isNativeAndroid() && singleWebViewYouTube) {
                  void nativeSetWebViewMediaPlaybackActive(false);
                  nativeClearMediaSession();
                }
                audioTaskManager.notifyMediaPlaybackState(false, false);
                const current = getMediaPlayerState().video;
                if (repeatCurrentVideo && playerRef.current) {
                  if (isNativeAndroid() && singleWebViewYouTube) void nativeSetWebViewMediaPlaybackActive(true);
                  playerRef.current.seekTo(0, true);
                  playerRef.current.playVideo();
                  _updateChannelTelemetry('video', { isPlaying: true, isLoading: false, currentTimeSec: 0, endedAtMs: null });
                } else if (autoPlayNext && current.queue.length > 1 && current.currentIndex < current.queue.length - 1) {
                  _updateChannelTelemetry('video', { isPlaying: false, isLoading: false }); nextVideoTrack();
                } else markChannelPlaybackEnded('video');
              }
              } catch (error) {
                reportMediaPlaybackError(error, 'useVideoPlayerEngine.onStateChange');
                audioTaskManager.notifyMediaPlaybackState(false, false);
                _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: 'Đã cô lập lỗi sự kiện video. Anh có thể thử lại trong ứng dụng.' });
              }
            },
            onPlaybackRateChange: (event) => {
              if (cancelled || playerRef.current !== event.target) return;
              try { if (Number.isFinite(event.data)) setVideoPlaybackRate(event.data); }
              catch (error) { reportMediaPlaybackError(error, 'useVideoPlayerEngine.onPlaybackRateChange'); }
            },
            onAutoplayBlocked: (event) => {
              if (cancelled || playerRef.current !== event.target) return;
              console.warn('[VL-VIDEO-TRACE] autoplay_blocked', {
                trackId: track.id, videoId: track.youtubeVideoId,
                engineGeneration: playerState.video.engineGeneration,
                playerState: (() => { try { return event.target.getPlayerState(); } catch { return -1; } })(),
                nativePlaybackLeaseActive,
              });
              const current = getMediaPlayerState().video;
              const blockedTrackId = current.currentTrack?.id;
              const generation = current.engineGeneration;
              if (autoplayBlockedRetryGenerationRef.current === generation) {
                if (nativePlaybackLeaseActive) {
                  nativePlaybackLeaseActive = false;
                  void nativeSetWebViewMediaPlaybackActive(false);
                }
                console.error('[VL-VIDEO-TRACE] autoplay_blocked_after_retry', {
                  trackId: blockedTrackId, videoId: track.youtubeVideoId, generation,
                });
                _updateChannelTelemetry('video', {
                  isPlaying: false,
                  isLoading: false,
                  errorMessage: 'YouTube đã chặn cả lần tự phát thử lại. Anh chạm nút Phát một lần để xác nhận.',
                });
                return;
              }
              autoplayBlockedRetryGenerationRef.current = generation;
              if (!isNativeAndroid() || !singleWebViewYouTube) {
                _updateChannelTelemetry('video', {
                  isPlaying: false,
                  isLoading: false,
                  errorMessage: 'Trình duyệt chặn tự phát có âm thanh. Anh chạm Phát để bắt đầu video.',
                });
                return;
              }
              void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
                const latest = getMediaPlayerState().video;
                if (cancelled || !ready || playerRef.current !== event.target
                    || latest.currentTrack?.id !== blockedTrackId
                    || latest.engineGeneration !== generation
                    || pauseRequestedByUserRef.current
                    || pauseRequestedByCommandRef.current
                    || pauseRequestedByInterruptRef.current) {
                  if (!ready && latest.currentTrack?.id === blockedTrackId) {
                    _updateChannelTelemetry('video', {
                      isPlaying: false,
                      isLoading: false,
                      errorMessage: 'Android chưa mở được quyền tự phát cho WebView video.',
                    });
                  }
                  return;
                }
                window.setTimeout(() => {
                  const stillCurrent = getMediaPlayerState().video;
                  if (cancelled || playerRef.current !== event.target
                      || stillCurrent.currentTrack?.id !== blockedTrackId
                      || stillCurrent.engineGeneration !== generation) return;
                  try { event.target.playVideo(); }
                  catch (error) {
                    reportMediaPlaybackError(error, 'useVideoPlayerEngine.onAutoplayBlocked.retry');
                    _updateChannelTelemetry('video', {
                      isPlaying: false,
                      isLoading: false,
                      errorMessage: 'Không thể gửi lại lệnh tự phát cho YouTube.',
                    });
                  }
                }, 300);
              }).catch((error) => {
                reportMediaPlaybackError(error, 'useVideoPlayerEngine.onAutoplayBlocked');
                _updateChannelTelemetry('video', {
                  isPlaying: false,
                  isLoading: false,
                  errorMessage: 'Không thiết lập lại được quyền tự phát cho WebView.',
                });
              });
            },
            onError: (event) => {
              if (cancelled) return;
              const errorCode = Number(event.data);
              console.error('[VL-VIDEO-TRACE] iframe_error', {
                trackId: track.id, videoId: track.youtubeVideoId,
                engineGeneration: playerState.video.engineGeneration,
                errorCode,
                queueIndex: getMediaPlayerState().video.currentIndex,
                queueLength: getMediaPlayerState().video.queue.length,
              });
              const current = getMediaPlayerState().video;
              const currentTrack = current.currentTrack;
              const currentVideoId = currentTrack?.youtubeVideoId || '';
              const embedDenied = errorCode === 101 || errorCode === 150;

              // YouTube search results may contain videos whose owner disabled
              // embedding. Skip those candidates in the already-loaded voice-search
              // queue and keep the same iframe/foreground session alive.
              if (embedDenied && currentTrack && currentVideoId
                  && current.currentIndex < current.queue.length - 1
                  && !failedEmbedVideoIdsRef.current.has(currentVideoId)
                  && !embedAutoSkipPendingRef.current) {
                failedEmbedVideoIdsRef.current.add(currentVideoId);
                embedAutoSkipPendingRef.current = true;
                const next = nextVideoTrack();
                if (next) {
                  console.warn('[VL-YT-EMBED-REJECTED-SKIP]', {
                    code: errorCode,
                    skippedVideoId: currentVideoId,
                    nextVideoId: next.youtubeVideoId || null,
                    remaining: Math.max(0, current.queue.length - current.currentIndex - 2),
                  });
                  _updateChannelTelemetry('video', {
                    isPlaying: false,
                    isLoading: true,
                    currentTimeSec: 0,
                    durationSec: next.durationSec ?? undefined,
                    errorMessage: null,
                    endedAtMs: null,
                  });
                  // Buffering/playing on the next item releases the pending guard.
                  window.setTimeout(() => { embedAutoSkipPendingRef.current = false; }, 6000);
                  return;
                }
                embedAutoSkipPendingRef.current = false;
              }

              lifecycleResumeGenerationRef.current += 1;
              pauseRequestedByCommandRef.current = false;
              if (playerReadyTimer !== null) { window.clearTimeout(playerReadyTimer); playerReadyTimer = null; }
              if (nativePlaybackLeaseActive) {
                nativePlaybackLeaseActive = false;
                void nativeSetWebViewMediaPlaybackActive(false);
              } else if (isNativeAndroid() && singleWebViewYouTube) {
                void nativeSetWebViewMediaPlaybackActive(false);
              }
              const error = new Error('YouTube IFrame playback error code ' + String(errorCode));
              reportMediaPlaybackError(error, 'useVideoPlayerEngine.onError');
              audioTaskManager.notifyMediaPlaybackState(false, false);
              const fallbackMessage = errorCode === 101 || errorCode === 150
                ? 'Các video tìm được đều bị chủ kênh chặn phát nhúng. Anh chọn video khác hoặc mở bằng ứng dụng YouTube.'
                : errorCode === 153
                  ? 'YouTube không nhận được thông tin Referer/nhận diện ứng dụng từ WebView (mã 153). Video này chưa thể phát nhúng trong phiên hiện tại.'
                  : errorCode === 2
                    ? 'YouTube từ chối mã video không hợp lệ (mã 2). Anh thử tìm video khác.'
                    : errorCode === 5
                      ? 'Trình phát HTML5 của YouTube gặp lỗi giải mã video (mã 5). Anh thử lại hoặc chọn video khác.'
                      : errorCode === 100
                        ? 'Video đã bị xóa, đặt riêng tư hoặc không còn khả dụng trên YouTube (mã 100).'
                        : 'Video này không phát được trong trình phát nội bộ (mã ' + errorCode + '). Anh thử video khác trong tab Web nhé.';
              _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: fallbackMessage });
            },
          },
        });
      } catch (error) {
        if (playerReadyTimer !== null) { window.clearTimeout(playerReadyTimer); playerReadyTimer = null; }
        if (cancelled) return;
        reportMediaPlaybackError(error, 'useVideoPlayerEngine.YT.Player');
        _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Trình phát video nội bộ gặp lỗi. Anh có thể thử lại hoặc mở video trong tab Web.' });
      }
      } catch (error) {
        if (nativePlaybackLeaseActive) {
          nativePlaybackLeaseActive = false;
          void nativeSetWebViewMediaPlaybackActive(false);
        }
        if (cancelled) return;
        reportMediaPlaybackError(error, 'useVideoPlayerEngine.mount');
        audioTaskManager.notifyMediaPlaybackState(false, false);
        _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Không tải được trình phát video nội bộ. Anh thử lại trong tab Web nhé.' });
      }
    };
    void mount();
    return () => {
      cancelled = true;
      if (playerReadyTimer !== null) { window.clearTimeout(playerReadyTimer); playerReadyTimer = null; }
      if (playerRef.current && readyRef.current) {
        try {
          const currentTimeSec = playerRef.current.getCurrentTime();
          resumeSnapshotRef.current = { trackId: track.id, engineGeneration: playerState.video.engineGeneration, currentTimeSec: Number.isFinite(currentTimeSec) && currentTimeSec >= 0 ? currentTimeSec : 0, wasPlaying: isPlayingRef.current };
        } catch {
          resumeSnapshotRef.current = { trackId: track.id, engineGeneration: playerState.video.engineGeneration, currentTimeSec: getMediaPlayerState().video.currentTimeSec || 0, wasPlaying: isPlayingRef.current };
        }
      }
      audioTaskManager.unregisterMediaController(controller);
      stopEngine();
    };
  }, [enabled, singleWebViewYouTube, playerState.video.engineGeneration, retryVersion]);


  // A buffering/ready iframe that never reaches PLAYING must not spin forever.
  // This guard is scoped to the current track so a late timer cannot stop a new one.
  useEffect(() => {
    const track = playerState.video.currentTrack;
    if (!track?.youtubeVideoId || !playerState.video.isLoading || playerState.video.isPlaying) return;
    const trackId = track.id;
    const timer = window.setTimeout(() => {
      const current = getMediaPlayerState().video;
      if (current.currentTrack?.id !== trackId || !current.isLoading || current.isPlaying) return;
      let playerStateCode = -1;
      try { playerStateCode = playerRef.current?.getPlayerState() ?? -1; } catch { /* Keep unknown state. */ }
      if (playerStateCode === 1) return;
      const currentVideoId = current.currentTrack?.youtubeVideoId || '';
      if (currentVideoId
          && current.currentIndex < current.queue.length - 1
          && !failedEmbedVideoIdsRef.current.has(currentVideoId)
          && !embedAutoSkipPendingRef.current) {
        failedEmbedVideoIdsRef.current.add(currentVideoId);
        embedAutoSkipPendingRef.current = true;
        const next = nextVideoTrack();
        if (next) {
          console.warn('[VL-VIDEO-TRACE] playback_watchdog_skip', {
            trackId, failedVideoId: currentVideoId,
            nextVideoId: next.youtubeVideoId || null,
            playerState: playerStateCode,
            remaining: Math.max(0, current.queue.length - current.currentIndex - 2),
          });
          _updateChannelTelemetry('video', {
            isPlaying: false,
            isLoading: true,
            currentTimeSec: 0,
            durationSec: next.durationSec ?? undefined,
            errorMessage: null,
            endedAtMs: null,
          });
          // The active iframe and native playback lease stay alive for the next queued candidate.
          return;
        }
        embedAutoSkipPendingRef.current = false;
      }
      // A track-scoped autoplay watchdog has confirmed this session never reached
      // PLAYING and there are no more queued candidates to try. Release Android's
      // WebView media FGS/gesture lease rather than leaving a foreground wake lock behind.
      if (isNativeAndroid() && singleWebViewYouTube) {
        void nativeSetWebViewMediaPlaybackActive(false);
      }
      console.warn('[VL-VIDEO-TRACE] playback_watchdog_timeout', {
        trackId, videoId: track.youtubeVideoId,
        engineGeneration: current.engineGeneration,
        playerState: playerStateCode,
        queueIndex: current.currentIndex,
        queueLength: current.queue.length,
      });
      _updateChannelTelemetry('video', {
        isPlaying: false,
        isLoading: false,
        errorMessage: 'Không video nào trong danh sách bắt đầu phát sau nhiều lần thử. Có thể video chặn nhúng hoặc autoplay/WebView bị chặn.',
      });
    }, 18000);
    return () => window.clearTimeout(timer);
  }, [
    playerState.video.currentTrack?.id,
    playerState.video.isLoading,
    playerState.video.isPlaying,
    playerState.video.engineGeneration,
  ]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const track = activeTrackRef.current;
      const player = playerRef.current;
      if (!track || !player || !readyRef.current) return;
      try {
        const rawPosition = player.getCurrentTime();
        const durationSec = player.getDuration();
        if (!Number.isFinite(rawPosition) || rawPosition < 0) return;
        // Progress text is displayed as mm:ss. Publish only when that displayed
        // second changes, rather than forcing the whole TabWeb tree to re-render
        // 2+ times per second with fractional slider positions.
        const currentTimeSec = Math.floor(rawPosition);
        const current = getMediaPlayerState().video;
        const nextDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined;
        const positionChanged = Math.floor(Math.max(0, current.currentTimeSec)) !== currentTimeSec;
        const durationChanged = nextDuration !== undefined
          && (!current.durationSec || Math.abs(current.durationSec - nextDuration) >= 1);
        if (positionChanged || durationChanged) {
          _updateChannelTelemetry('video', {
            ...(positionChanged ? { currentTimeSec } : {}),
            ...(durationChanged ? { durationSec: nextDuration } : {}),
          });
        }
      } catch { /* Ignore transient polling errors. */ }
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    let cancelled = false;
    void import('../utils/capacitorBridge').then(async ({ getBridge }) => {
      const bridge = getBridge();
      if (!bridge || cancelled) return;
      handle = await bridge.addListener('nativeMediaState', (data: any) => {
        if (data?.channel !== 'video') return;
        _updateChannelTelemetry('video', {
          isPlaying: Boolean(data.playing),
          isLoading: Boolean(data.loading),
          currentTimeSec: Math.max(0, Number(data.positionMs || 0) / 1000),
          durationSec: Number(data.durationMs) > 0 ? Number(data.durationMs) / 1000 : undefined,
          errorMessage: data.error || null,
        });
      });
      if (cancelled && handle) void handle.remove();
    });
    return () => {
      cancelled = true;
      if (handle) void handle.remove();
    };
  }, []);

  useEffect(() => subscribeMediaPlayerCommands((command) => {
    if (command.target !== 'video') return;
    const track = activeTrackRef.current;
    if (command.type === 'stop') {
      lifecycleResumeGenerationRef.current += 1;
      pendingTrackLoadRef.current = null;
      stopEngine();
      if (directNativeVideoRef.current) {
        directNativeVideoRef.current = false;
        void nativeControlVideoPlayback('stop', { byUser: false });
      }
      return;
    }
    if (command.type === 'loadTrack') {
      lifecycleResumeGenerationRef.current += 1;
      pauseRequestedByCommandRef.current = false;
      // Each in-place queue switch is a new embed attempt. Release only the
      // pending-skip latch; keep the failed-ID set so consecutive 101/150
      // responses can advance through several blocked search results safely.
      embedAutoSkipPendingRef.current = false;
      const nextTrack = command.track;
      if (!nextTrack.youtubeVideoId) return;
      if (!playerRef.current || !readyRef.current) {
        pendingTrackLoadRef.current = nextTrack;
        _updateChannelTelemetry('video', { isPlaying: false, isLoading: true, currentTimeSec: 0, durationSec: nextTrack.durationSec ?? undefined, errorMessage: null });
        return;
      }
      try {
        const loadVideoById = (playerRef.current as YTPlayerInstance & { loadVideoById?: (id: string) => void }).loadVideoById;
        if (typeof loadVideoById !== 'function') {
          const latest = getMediaPlayerState().video;
          playVideoTrackList(latest.queue, latest.currentIndex);
          return;
        }
        _updateChannelTelemetry('video', { isPlaying: false, isLoading: true, currentTimeSec: 0, durationSec: nextTrack.durationSec ?? undefined, errorMessage: null, endedAtMs: null });
        applyVolume(audioTaskManager.getEffectiveMediaVolume());
        loadVideoById.call(playerRef.current, nextTrack.youtubeVideoId);
      } catch (error) {
        reportMediaPlaybackError(error, 'useVideoPlayerEngine.loadTrack');
        _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: 'Không thể chuyển video trong trình phát hiện tại.' });
      }
      return;
    }
    if (!track) return;
    // Direct Media3 video has no YouTube IFrame instance. Route the existing
    // React player controls to the shared native MediaSession instead of
    // falling through to the iframe-only command handler.
    if (directNativeVideoRef.current) {
      if (command.type === 'play' || command.type === 'pause') {
        audioTaskManager.notifyMediaPlaybackState(command.type === 'play', Boolean(command.byUser));
        void nativeControlVideoPlayback(command.type, { byUser: Boolean(command.byUser) });
      } else if (command.type === 'seek') {
        void nativeControlVideoPlayback('seek', {
          positionMs: Math.max(0, Math.round(command.seconds * 1000)),
          byUser: false,
        });
      }
      return;
    }
    if (command.type === 'play' || command.type === 'pause') {
      if (command.type === 'pause') clearAutoplayRetryTimers();
      pendingPlaybackCommandRef.current = command.type;
      audioTaskManager.notifyMediaPlaybackState(command.type === 'play', Boolean(command.byUser));
      if (!playerRef.current || !readyRef.current) {
        // TabWeb may mount only after a saved video card is tapped. Request
        // an engine mount on demand instead of dropping the Resume command.
        if (command.type === 'play' && getMediaPlayerState().activeChannel === 'video'
            && !playerRef.current) {
          setRetryVersion((version) => version + 1);
        }
        return;
      }
      pendingPlaybackCommandRef.current = null;
      if (command.type === 'play') {
        const playGeneration = ++lifecycleResumeGenerationRef.current;
        const player = playerRef.current;
        pauseRequestedByUserRef.current = false;
        pauseRequestedByInterruptRef.current = false;
        pauseRequestedByCommandRef.current = false;
        const playWhenReady = () => {
          if (playerRef.current !== player || !readyRef.current
              || lifecycleResumeGenerationRef.current !== playGeneration
              || pauseRequestedByUserRef.current || pauseRequestedByInterruptRef.current
              || pauseRequestedByCommandRef.current) return;
          try { applyVolume(audioTaskManager.getEffectiveMediaVolume()); player.playVideo(); }
          catch (error) { reportMediaPlaybackError(error, 'useVideoPlayerEngine.command.play'); }
        };
        if (isNativeAndroid() && singleWebViewYouTube) {
          void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
            if (ready) playWhenReady();
            else _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: 'Android chưa sẵn sàng giữ phiên phát video trong nền.' });
          });
        } else playWhenReady();
      } else {
        lifecycleResumeGenerationRef.current += 1;
        pauseRequestedByUserRef.current = Boolean(command.byUser);
        pauseRequestedByCommandRef.current = true;
        try {
          playerRef.current.pauseVideo();
          _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
          // Do not depend on a second IFrame PAUSED event: after an Android lifecycle
          // pause the player may already report PAUSED, so an explicit user/interrupt
          // pause can be deduplicated by YouTube. Publish the commanded pause natively.
          if (isNativeAndroid() && singleWebViewYouTube) {
            void nativeSetWebViewMediaPlaybackActive(false);
            const current = getMediaPlayerState().video;
            let position = current.currentTimeSec || 0;
            let duration = current.durationSec || 0;
            try {
              position = Math.max(0, Number(playerRef.current.getCurrentTime()) || position);
              duration = Math.max(0, Number(playerRef.current.getDuration()) || duration);
            } catch { /* Keep the last known player position. */ }
            void nativeUpdateMediaSession({
              title: current.currentTrack?.title || 'YouTube',
              artist: current.currentTrack?.artist || 'VĨ LƯƠNG BUSINESS',
              channel: 'video',
              playing: false,
              positionMs: Math.round(position * 1000),
              durationMs: Math.round(duration * 1000),
              hasNext: current.currentIndex < current.queue.length - 1,
              hasPrevious: current.currentIndex > 0,
            });
          }
        } catch {
          pauseRequestedByUserRef.current = false;
          /* Ignore. */
        }
      }
    } else if (!playerRef.current || !readyRef.current) return;
    else if (command.type === 'seek') {
      try { playerRef.current.seekTo(command.seconds, true); _updateChannelTelemetry('video', { currentTimeSec: command.seconds }); } catch { /* Ignore. */ }
    }
  }), []);

  const retryCurrentVideo = () => {
    forcePlayOnRetryRef.current = true;
    _updateChannelTelemetry('video', {
      isLoading: true,
      isPlaying: false,
      errorMessage: null,
    });
    setRetryVersion((version) => version + 1);
  };

  return {
    hostRef, playerRef, readyRef, activeTrackRef, isPlayingRef,
    stopEngine, applyVolume, retryCurrentVideo,
  };
}
