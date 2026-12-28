import { useEffect, useRef, useState } from 'react';
import { audioTaskManager, MediaPlaybackController } from '../services/audioTaskManager';
import {
  _updateChannelTelemetry, getMediaPlayerState, markChannelPlaybackEnded,
  MediaPlayerState, nextVideoTrack, subscribeMediaPlayerCommands,
} from '../services/mediaPlayerStore';
import { loadYouTubeIframeApi, YTPlayerInstance } from './LiquidMediaPlayer';
import { isNativeAndroid, nativeOpenVideoPlayer, nativeControlMusicPlayback, nativeUpdateVideoSurface } from '../utils/capacitorBridge';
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
};

export function useVideoPlayerEngine({ playerState, savedVolume, videoMuted, videoPlaybackRate, setVideoPlaybackRate, setAvailableVideoPlaybackRates, enabled = true }: Args) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const forcePlayOnRetryRef = useRef(false);
  const pendingPlaybackCommandRef = useRef<'play' | 'pause' | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const resumeSnapshotRef = useRef<{ trackId: string; currentTimeSec: number; wasPlaying: boolean } | null>(null);
  const activeTrackRef = useRef(playerState.video.currentTrack);
  const isPlayingRef = useRef(false);
  const pauseRequestedByInterruptRef = useRef(false);
  const directNativeVideoRef = useRef(false);
  const configRef = useRef({ savedVolume, videoMuted, videoPlaybackRate });
  configRef.current = { savedVolume, videoMuted, videoPlaybackRate };
  activeTrackRef.current = playerState.video.currentTrack;
  isPlayingRef.current = playerState.video.isPlaying;

  const stopEngine = () => {
    pauseRequestedByInterruptRef.current = false;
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
    if (playerState.activeChannel !== 'video') { stopEngine(); return; }

    if (isNativeAndroid() && track.directPlaybackUrl) {
      let cancelled = false;
      directNativeVideoRef.current = true;
      const nativeController: MediaPlaybackController = {
        kind: 'movie',
        isPlaying: () => getMediaPlayerState().video.isPlaying,
        pauseForInterrupt: () => { void nativeControlMusicPlayback('pause', { byUser: false }); },
        resumeFromInterrupt: () => { void nativeControlMusicPlayback('play', { byUser: false }); },
        applyEffectiveVolume: () => {
          // Keep STREAM_MUSIC as the user's volume control; apply only speech ducking in ExoPlayer.
          void nativeControlMusicPlayback('volume', {
            volume: audioTaskManager.isDucked() ? 20 : 100,
            byUser: false,
          });
        },
        stopAndRelease: () => { void nativeControlMusicPlayback('stop', { byUser: false }); },
      };
      audioTaskManager.registerMediaController(nativeController);
      _updateChannelTelemetry('video', { isLoading: true, isPlaying: false, errorMessage: null });
      let surfaceTimer: number | null = null;
      let lastSurfaceRect = '';
      const updateNativeSurface = () => {
        const host = hostRef.current;
        const rect = host?.getBoundingClientRect();
        const visible = !cancelled
          && document.visibilityState !== 'hidden'
          && Boolean(rect && rect.width > 1 && rect.height > 1);
        if (!visible || !rect) {
          if (lastSurfaceRect !== 'hidden') {
            lastSurfaceRect = 'hidden';
            void nativeUpdateVideoSurface({ left: 0, top: 0, width: 0, height: 0, visible: false });
          }
          return;
        }
        const key = [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value * 2) / 2).join(':');
        if (key === lastSurfaceRect) return;
        lastSurfaceRect = key;
        void nativeUpdateVideoSurface({
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          visible: true,
        });
      };
      const onVisibilityChange = () => updateNativeSurface();
      const onViewportChange = () => updateNativeSurface();
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('scroll', onViewportChange, true);
      window.addEventListener('resize', onViewportChange);
      window.addEventListener('orientationchange', onViewportChange);
      window.visualViewport?.addEventListener('resize', onViewportChange);
      window.visualViewport?.addEventListener('scroll', onViewportChange);
      surfaceTimer = window.setInterval(updateNativeSurface, 120);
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
          updateNativeSurface();
        } else if (directNativeVideoRef.current) {
          directNativeVideoRef.current = false;
          audioTaskManager.unregisterMediaController(nativeController);
          void nativeControlMusicPlayback('stop', { byUser: false });
        }
      });
      return () => {
        cancelled = true;
        if (surfaceTimer !== null) window.clearInterval(surfaceTimer);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('scroll', onViewportChange, true);
        window.removeEventListener('resize', onViewportChange);
        window.removeEventListener('orientationchange', onViewportChange);
        window.visualViewport?.removeEventListener('resize', onViewportChange);
        window.visualViewport?.removeEventListener('scroll', onViewportChange);
        void nativeUpdateVideoSurface({ left: 0, top: 0, width: 0, height: 0, visible: false });
        audioTaskManager.unregisterMediaController(nativeController);
        if (directNativeVideoRef.current) {
          directNativeVideoRef.current = false;
          void nativeControlMusicPlayback('stop', { byUser: false });
        }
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
    if (resumeSnapshotRef.current?.trackId !== track.id) resumeSnapshotRef.current = null;
    const resumeSnapshot = resumeSnapshotRef.current;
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
        if (!playerRef.current || !readyRef.current) return;
        try { pauseRequestedByInterruptRef.current = false; playerRef.current.playVideo(); } catch { /* Ignore. */ }
      },
      applyEffectiveVolume: applyVolume,
      stopAndRelease: stopEngine,
    };
    audioTaskManager.registerMediaController(controller);
    const mount = async () => {
      const host = hostRef.current;
      if (!host) return;
      try {
      const YT = await loadYouTubeIframeApi();
      if (cancelled || hostRef.current !== host) return;
      if (!YT?.Player) {
        _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Không tải được trình phát video nội bộ. Anh có thể mở kết quả khác trong tab Web.' });
        return;
      }
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      host.innerHTML = '';
      host.appendChild(mountEl);
      try {
        playerReadyTimer = window.setTimeout(() => {
          playerReadyTimer = null;
          if (cancelled || readyRef.current) return;
          _updateChannelTelemetry('video', {
            isPlaying: false,
            isLoading: false,
            errorMessage: 'YouTube không phản hồi khi khởi tạo video. Anh kiểm tra mạng hoặc bấm Thử lại.',
          });
        }, 15000);
        playerRef.current = new YT.Player(mountEl, {
          videoId: track.youtubeVideoId!, width: '100%', height: '100%',
          playerVars: { autoplay: 1, playsinline: 1, mute: 0, enablejsapi: 1, rel: 0, modestbranding: 1, controls: 0, origin: window.location.origin },
          events: {
            onReady: (event) => {
              if (cancelled || playerRef.current !== event.target) return;
              if (playerReadyTimer !== null) { window.clearTimeout(playerReadyTimer); playerReadyTimer = null; }
              try {
              readyRef.current = true;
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
                  event.target.playVideo();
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
              try {
              if (event.data === 1) {
                pauseRequestedByInterruptRef.current = false;
                const duration = event.target.getDuration();
                audioTaskManager.notifyMediaPlaybackState(true, false);
                _updateChannelTelemetry('video', { isPlaying: true, isLoading: false, durationSec: Number.isFinite(duration) && duration > 0 ? duration : undefined, errorMessage: null, endedAtMs: null });
              } else if (event.data === 3) _updateChannelTelemetry('video', { isLoading: true });
              else if (event.data === 2) {
                const interrupted = pauseRequestedByInterruptRef.current;
                pauseRequestedByInterruptRef.current = false;
                audioTaskManager.notifyMediaPlaybackState(false, !interrupted);
                _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
              } else if (event.data === 0) {
                audioTaskManager.notifyMediaPlaybackState(false, false);
                const current = getMediaPlayerState().video;
                if (current.queue.length > 1 && current.currentIndex < current.queue.length - 1) {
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
            onError: (event) => {
              if (cancelled) return;
              if (playerReadyTimer !== null) { window.clearTimeout(playerReadyTimer); playerReadyTimer = null; }
              const error = new Error('YouTube IFrame playback error code ' + String(event.data));
              reportMediaPlaybackError(error, 'useVideoPlayerEngine.onError');
              audioTaskManager.notifyMediaPlaybackState(false, false);
              _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: 'Video này không phát được trong trình phát nội bộ. Anh thử tìm video khác trong tab Web nhé.' });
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
          resumeSnapshotRef.current = { trackId: track.id, currentTimeSec: Number.isFinite(currentTimeSec) && currentTimeSec >= 0 ? currentTimeSec : 0, wasPlaying: isPlayingRef.current };
        } catch {
          resumeSnapshotRef.current = { trackId: track.id, currentTimeSec: getMediaPlayerState().video.currentTimeSec || 0, wasPlaying: isPlayingRef.current };
        }
      }
      audioTaskManager.unregisterMediaController(controller);
      stopEngine();
    };
  }, [enabled, playerState.video.currentTrack?.id, playerState.video.engineGeneration, playerState.activeChannel, retryVersion]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const track = activeTrackRef.current;
      if (!track || !playerRef.current || !readyRef.current) return;
      try {
        const currentTimeSec = playerRef.current.getCurrentTime();
        const durationSec = playerRef.current.getDuration();
        if (Number.isFinite(currentTimeSec) && currentTimeSec >= 0) _updateChannelTelemetry('video', { currentTimeSec, durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined });
      } catch { /* Ignore transient polling errors. */ }
    }, 450);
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
      stopEngine();
      if (directNativeVideoRef.current) {
        directNativeVideoRef.current = false;
        void nativeControlMusicPlayback('stop', { byUser: false });
      }
      return;
    }
    if (!track) return;
    if (directNativeVideoRef.current) {
      if (command.type === 'play' || command.type === 'pause') {
        pendingPlaybackCommandRef.current = command.type;
        audioTaskManager.notifyMediaPlaybackState(command.type === 'play', Boolean(command.byUser));
        void nativeControlMusicPlayback(command.type, { byUser: Boolean(command.byUser) })
          .then(() => { pendingPlaybackCommandRef.current = null; });
      } else if (command.type === 'seek') {
        void nativeControlMusicPlayback('seek', {
          positionMs: Math.max(0, Math.round(command.seconds * 1000)),
          byUser: false,
        });
        _updateChannelTelemetry('video', { currentTimeSec: command.seconds });
      }
      return;
    }
    if (command.type === 'play' || command.type === 'pause') {
      pendingPlaybackCommandRef.current = command.type;
      audioTaskManager.notifyMediaPlaybackState(command.type === 'play', Boolean(command.byUser));
      if (!playerRef.current || !readyRef.current) return;
      pendingPlaybackCommandRef.current = null;
      if (command.type === 'play') {
        try { applyVolume(audioTaskManager.getEffectiveMediaVolume()); playerRef.current.playVideo(); } catch { /* Ignore. */ }
      } else {
        try { playerRef.current.pauseVideo(); _updateChannelTelemetry('video', { isPlaying: false, isLoading: false }); } catch { /* Ignore. */ }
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
