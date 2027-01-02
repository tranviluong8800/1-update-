import React, { useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Music2,
  Settings2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { audioTaskManager, MediaPlaybackController } from '../services/audioTaskManager';
import {
  _updateChannelTelemetry,
  _applyNativeMusicState,
  _clearNativeMusicState,
  clearMusicStateFromNative,
  getMediaPlayerState,
  markChannelPlaybackEnded,
  MediaPlayerState,
  nextMusicTrack,
  pauseVideo,
  prevMusicTrack,
  playMusicTrackList,
  seekMusicTo,
  setMediaViewMode,
  stopMusic,
  stopVideo,
  subscribeMediaPlayerCommands,
  subscribeMediaPlayerState,
  toggleMusicPlayPause,
} from '../services/mediaPlayerStore';
import { showFloatingToast } from '../services/toastBus';
import { registerBackModalHandler } from '../utils/backNavigation';
import {
  getBridge,
  isNativeAndroid,
  nativeControlMusicPlayback,
  nativeGetMusicPlaybackState,
  nativeStartMusicPlayback,
  nativeUpdateMediaSession,
  nativeClearMediaSession,
  nativeSetWebViewMediaPlaybackActive,
  nativeIsAppInForeground,
} from '../utils/capacitorBridge';
import { AUDIO_QUALITY_OPTIONS, bestAvailableYouTubeQuality, loadMediaQualityPreference, MediaQualityMode, qualityLabel, saveMediaQualityPreference } from '../services/mediaQuality';

export interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getAvailableQualityLevels?: () => string[];
  getPlaybackQuality?: () => string;
  setPlaybackQuality?: (quality: string) => void;
  getAvailablePlaybackRates?: () => number[];
  getPlaybackRate?: () => number;
  setPlaybackRate?: (rate: number) => void;
  getIframe?: () => HTMLIFrameElement;
  mute?: () => void;
  unMute?: () => void;
  destroy: () => void;
}

export interface YTGlobal {
  Player: new (
    element: HTMLElement,
    config: {
      // Optional when YT.Player attaches to an iframe whose src already has the video ID.
      videoId?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onPlaybackRateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: (e: { data: number }) => void;
        onAutoplayBlocked?: (e: { target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal | null> | null = null;

export function loadYouTubeIframeApi(): Promise<YTGlobal | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  const pending = new Promise<YTGlobal | null>((resolve) => {
    let settled = false;
    let timeout = 0;
    const finish = (api: YTGlobal | null) => {
      if (settled) return;
      settled = true;
      if (timeout) window.clearTimeout(timeout);
      if (!api && ytApiPromise === pending) ytApiPromise = null;
      resolve(api);
    };

    timeout = window.setTimeout(
      () => finish(window.YT?.Player ? window.YT : null),
      9000
    );
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try {
        prevReady?.();
      } catch {
        // Ignore another owner's callback failure.
      }
      finish(window.YT?.Player ? window.YT : null);
    };

    const existing = document.querySelector<HTMLScriptElement>('script[src*="youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        script.remove();
        finish(null);
      };
      document.head.appendChild(script);
    } else {
      existing.addEventListener('error', () => finish(null), { once: true });
    }
  });

  ytApiPromise = pending;
  return pending;
}

let nativeMusicControllerTrackId: string | null = null;

export function formatMediaClock(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface LiquidMediaPlayerProps {
  musicScreenOpen?: boolean;
  onCloseMusicScreen?: () => void;
}

export const LiquidMediaPlayer: React.FC<LiquidMediaPlayerProps> = ({
  musicScreenOpen = false,
  onCloseMusicScreen,
}) => {
  const [playerState, setPlayerState] = useState<MediaPlayerState>(() => getMediaPlayerState());

  const [isDucked, setIsDucked] = useState<boolean>(() => audioTaskManager.isDucked());
  const [musicQueueExpanded, setMusicQueueExpanded] = useState(false);
  const [musicQuality, setMusicQuality] = useState<MediaQualityMode>(() => loadMediaQualityPreference('music'));
  const [musicQualityNote, setMusicQualityNote] = useState('');
  const [musicQualityMenuOpen, setMusicQualityMenuOpen] = useState(false);
  const [musicAvailableQualities, setMusicAvailableQualities] = useState<string[]>([]);
  const musicQualityRef = useRef<MediaQualityMode>(musicQuality);
  musicQualityRef.current = musicQuality;

  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { addEventListener?: (name: string, cb: () => void) => void; removeEventListener?: (name: string, cb: () => void) => void } }).connection;
    const refreshPreference = () => setMusicQuality(loadMediaQualityPreference('music'));
    connection?.addEventListener?.('change', refreshPreference);
    return () => connection?.removeEventListener?.('change', refreshPreference);
  }, []);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const pendingMusicPlayRef = useRef<{ trackId: string; byUser: boolean } | null>(null);
  const activeMusicTrackRef = useRef(playerState.music.currentTrack);
  const isMusicPlayingRef = useRef(false);
  const nativeMusicTrackIdRef = useRef<string | null>(null);
  const nativeMusicYoutubeLeaseRef = useRef(false);
  const musicPauseRequestedByUserRef = useRef(false);
  const musicPauseRequestedByCommandRef = useRef(false);
  const musicPauseRequestedByInterruptRef = useRef(false);
  const musicLifecycleResumeGenerationRef = useRef(0);
  activeMusicTrackRef.current = playerState.music.currentTrack;
  isMusicPlayingRef.current = playerState.music.isPlaying;

  // Publish browser/iframe media to Android's system media card. Direct Media3
  // sources already own a native MediaSession and must not create a duplicate.
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const channel = playerState.activeChannel;
    const track = channel === 'video' ? playerState.video.currentTrack : playerState.music.currentTrack;
    if (!channel || !track) {
      nativeClearMediaSession();
      return;
    }
    const nativeMedia3OwnsSession = channel === 'music'
      ? Boolean(track.fullTrackAudioUrl && (track.fullTrackAudioUrl.startsWith('https://') || track.fullTrackAudioUrl.startsWith('http://')))
      : Boolean(track.directPlaybackUrl && (track.directPlaybackUrl.startsWith('https://') || track.directPlaybackUrl.startsWith('http://')));
    if (nativeMedia3OwnsSession) {
      nativeClearMediaSession();
      return;
    }
    nativeUpdateMediaSession({
      title: track.title || (channel === 'video' ? 'Video' : 'Nhạc'),
      artist: track.artist || 'Vĩ Lương BUSINESS',
      artworkUrl: track.thumbnailUrl || '',
      channel,
      playing: channel === 'video' ? playerState.video.isPlaying : playerState.music.isPlaying,
      loading: channel === 'video' ? playerState.video.isLoading : playerState.music.isLoading,
      positionMs: Math.max(0, Math.round((channel === 'video' ? playerState.video.currentTimeSec : playerState.music.currentTimeSec) * 1000)),
      durationMs: Math.max(0, Math.round(((channel === 'video' ? playerState.video.durationSec : playerState.music.durationSec) || track.durationSec || 0) * 1000)),
      hasNext: (channel === 'video' ? playerState.video.queue : playerState.music.queue).length > 1,
      hasPrevious: (channel === 'video' ? playerState.video.currentIndex : playerState.music.currentIndex) > 0,
    });
  }, [
    playerState.activeChannel,
    playerState.music.currentTrack?.id,
    playerState.music.currentTrack?.thumbnailUrl,
    playerState.music.isPlaying,
    playerState.music.isLoading,
    playerState.music.currentTimeSec,
    playerState.music.durationSec,
    playerState.music.currentIndex,
    playerState.music.queue.length,
    playerState.video.currentTrack?.id,
    playerState.video.currentTrack?.thumbnailUrl,
    playerState.video.isPlaying,
    playerState.video.isLoading,
    playerState.video.currentTimeSec,
    playerState.video.durationSec,
    playerState.video.currentIndex,
    playerState.video.queue.length,
  ]);

  useEffect(() => {
    const unsubState = subscribeMediaPlayerState(setPlayerState);
    const unsubAudio = audioTaskManager.subscribe((snap) => {
      setIsDucked(snap.isDucked);
    });
    return () => {
      unsubState();
      unsubAudio();
    };
  }, []);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    const bridge = getBridge();
    if (!bridge?.addListener) return;
    let disposed = false;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    bridge.addListener('nativeMusicState', (payload: any) => {
      if (disposed) return;
      console.info('[VL-MUSIC-TRACE] native_state_event', {
        active: payload?.active, stopped: payload?.stopped, playing: payload?.playing,
        loading: payload?.loading, trackId: payload?.trackId, state: payload?.playbackStateName,
        error: payload?.error, byUser: payload?.byUser,
      });
      if (payload?.stopped || payload?.active === false) {
        // Native Media3 Stop is authoritative only for the track that owned this
        // session. Ignore a delayed stop event if the user has already selected a
        // different in-app track (for example, switching from native audio to YouTube).
        const currentTrackId = getMediaPlayerState().music.currentTrack?.id || null;
        const stoppedTrackId = String(payload?.stoppedTrackId || nativeMusicTrackIdRef.current || '').trim();
        if (stoppedTrackId && currentTrackId && currentTrackId !== stoppedTrackId) return;

        if (stoppedTrackId) clearMusicStateFromNative(stoppedTrackId);
        else _clearNativeMusicState();
        nativeMusicTrackIdRef.current = null;
        nativeMusicControllerTrackId = null;
        isMusicPlayingRef.current = false;
        audioTaskManager.notifyMediaPlaybackState(false, Boolean(payload?.byUser));
        return;
      }
      nativeMusicTrackIdRef.current = payload?.trackId || null;
      nativeMusicControllerTrackId = payload?.trackId || null;
      const wasPlaying = isMusicPlayingRef.current;
      _applyNativeMusicState(payload || {});
      isMusicPlayingRef.current = Boolean(payload?.playing);
      if (wasPlaying !== Boolean(payload?.playing) || Boolean(payload?.byUser)) {
        audioTaskManager.notifyMediaPlaybackState(Boolean(payload?.playing), Boolean(payload?.byUser));
      }
    }).then((handle) => {
      if (disposed) void handle.remove();
      else listenerHandle = handle;
    }).catch(() => {});
    void nativeGetMusicPlaybackState().then((snapshot) => {
      if (!disposed && snapshot?.active && snapshot.channel !== 'video') {
        const wasPlaying = isMusicPlayingRef.current;
        _applyNativeMusicState(snapshot);
        nativeMusicTrackIdRef.current = snapshot.trackId || null;
        nativeMusicControllerTrackId = snapshot.trackId || null;
        isMusicPlayingRef.current = Boolean(snapshot.playing);
        if (wasPlaying !== Boolean(snapshot.playing)) {
          audioTaskManager.notifyMediaPlaybackState(Boolean(snapshot.playing), false);
        }
      }
    });
    return () => {
      disposed = true;
      if (listenerHandle) void listenerHandle.remove();
    };
  }, []);

  useEffect(() => {
    if (playerState.musicViewMode !== 'full') return;
    return registerBackModalHandler('liquid-media-player-full', () => {
      setMediaViewMode('hidden');
      onCloseMusicScreen?.();
      return true;
    });
  }, [playerState.musicViewMode, onCloseMusicScreen]);

  // Music and video YouTube share the main-WebView keep-alive service.
  // A music pause/error/teardown must not stop the lease while video owns it.
  const releaseMusicWebViewMediaLease = () => {
    if (!isNativeAndroid()) return;
    const video = getMediaPlayerState().video;
    const videoOwnsWebViewLease = Boolean(video.currentTrack?.youtubeVideoId)
      && (video.isPlaying || video.isLoading);
    if (!videoOwnsWebViewLease) void nativeSetWebViewMediaPlaybackActive(false);
  };

  const stopMusicEngines = (forceNativeStop = false, preserveNativeTrack = false) => {
    musicLifecycleResumeGenerationRef.current += 1;
    musicPauseRequestedByUserRef.current = false;
    musicPauseRequestedByCommandRef.current = false;
    musicPauseRequestedByInterruptRef.current = false;
    if (nativeMusicYoutubeLeaseRef.current) {
      nativeMusicYoutubeLeaseRef.current = false;
      const activeMedia = getMediaPlayerState();
      const videoOwnsMainWebViewLease = activeMedia.activeChannel === 'video'
        && Boolean(activeMedia.video.currentTrack?.youtubeVideoId)
        && (activeMedia.video.isPlaying || activeMedia.video.isLoading);
      // Music and YouTube video share one main-WebView lease. When video has
      // already taken ownership, cleaning up the previous music IFrame must not
      // clear the video session's foreground flag or schedule its keep-alive stop.
      if (isNativeAndroid() && !videoOwnsMainWebViewLease) {
        releaseMusicWebViewMediaLease();
      }
    }
    const nativeSessionMayExist = Boolean(nativeMusicTrackIdRef.current);
    if (!preserveNativeTrack && isNativeAndroid() && (forceNativeStop || nativeSessionMayExist)) {
      // An explicit Android Stop must reach Media3 even if JS lost its readiness flag.
      void nativeControlMusicPlayback('stop', { byUser: forceNativeStop });
      nativeMusicTrackIdRef.current = null;
      nativeMusicControllerTrackId = null;
    }
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // Ignore
      }
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.stopVideo();
      } catch {
        // Ignore
      }
      try {
        ytPlayerRef.current.destroy();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
    }
    if (ytHostRef.current) {
      ytHostRef.current.innerHTML = '';
    }
  };

  const applyVolumeToMusicEngine = (effectiveVol0To100: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(effectiveVol0To100)));
    if (nativeMusicTrackIdRef.current) {
      void nativeControlMusicPlayback('volume', { volume: clamped, byUser: false });
      return;
    }
    if (audioRef.current) {
      audioRef.current.volume = clamped / 100;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.setVolume(clamped);
      } catch {
        // Ignore
      }
    }
  };

  // Mount / load Music Player engine whenever music.currentTrack.id changes
  useEffect(() => {
    const track = playerState.music.currentTrack;
    console.info('[VL-MUSIC-TRACE] engine_effect', {
      platform: isNativeAndroid() ? 'android' : 'web',
      activeChannel: playerState.activeChannel,
      trackId: track?.id || null,
      sourceId: track?.sourceId || null,
      sourceLabel: track?.sourceLabel || null,
      hasFullTrackAudioUrl: Boolean(track?.fullTrackAudioUrl),
      hasYoutubeVideoId: Boolean(track?.youtubeVideoId),
      hasAudioPreviewUrl: Boolean(track?.audioPreviewUrl),
      playableInApp: Boolean(track?.playableInApp),
    });
    // The music engine must never mount while the video channel owns playback.
    // This prevents a hidden music IFrame from overlapping the active video player.
    if (!track || !track.playableInApp || track.isSearchOnly || playerState.activeChannel !== 'music') {
      stopMusicEngines();
      return;
    }

    let cancelled = false;
    const reuseExistingNativeTrack = Boolean(
      isNativeAndroid() && track.fullTrackAudioUrl && nativeMusicTrackIdRef.current === track.id
    );
    stopMusicEngines(false, reuseExistingNativeTrack);

    // Android background music is exclusively an authorized direct stream handled
    // by the existing NativeMusicPlaybackService / Media3 MediaSession.
    if (isNativeAndroid() && track.fullTrackAudioUrl) {
      const nativeQueue = playerState.music.queue
        .filter((item) => Boolean(item.fullTrackAudioUrl && /^https?:\/\//i.test(item.fullTrackAudioUrl)))
        .map((item) => ({
          id: item.id,
          title: item.title,
          artist: item.artist,
          fullTrackAudioUrl: item.fullTrackAudioUrl as string,
          thumbnailUrl: item.thumbnailUrl,
          mediaMimeType: item.mediaMimeType,
          durationSec: Number(item.durationSec),
        }));
      const nativeIndex = Math.max(0, nativeQueue.findIndex((item) => item.id === track.id));
      let nativeSessionReady = false;
      nativeMusicTrackIdRef.current = null;
      // Publish the replacement identity before registering the controller so
      // the previous track's stopAndRelease can still detect a true replacement.
      nativeMusicControllerTrackId = track.id;
      setMusicAvailableQualities([]);
      setMusicQualityNote('Đang phát bằng Native Music Player · Media3 Foreground Service · Android MediaSession (hỗ trợ phát nền).');

      const nativeController: MediaPlaybackController = {
        kind: 'music',
        isPlaying: () => isMusicPlayingRef.current,
        pauseForInterrupt: () => {
          if (nativeSessionReady) void nativeControlMusicPlayback('pause', { byUser: false });
        },
        resumeFromInterrupt: () => {
          if (nativeSessionReady) void nativeControlMusicPlayback('play', { byUser: false });
        },
        // registerMediaController synchronizes volume immediately. Do not launch
        // a foreground MediaSessionService with an empty queue before ACTION_START.
        // ACTION_START already receives the effective output volume.
        applyEffectiveVolume: (value) => {
          if (!nativeSessionReady) return;
          void nativeControlMusicPlayback('volume', { volume: Math.max(0, Math.min(100, Math.round(value))), byUser: false });
        },
        stopAndRelease: () => {
          // React may remount the visible player while the native service keeps playing.
          // Replacing the bridge controller for the same track must not stop that session.
          if (nativeMusicControllerTrackId === track.id) return;
          void nativeControlMusicPlayback('stop', { byUser: false });
          nativeMusicTrackIdRef.current = null;
        },
      };
      audioTaskManager.registerMediaController(nativeController);

      console.info('[VL-MUSIC-TRACE] engine_selected', {
        engine: 'NativeMusicPlaybackService/Media3', trackId: track.id,
        queueLength: nativeQueue.length, startIndex: nativeIndex,
      });
      void (async () => {
        const existing = await nativeGetMusicPlaybackState();
        if (cancelled) return;
        console.info('[VL-MUSIC-TRACE] native_existing_state', {
          active: existing?.active, playing: existing?.playing,
          trackId: existing?.trackId, playbackStateName: existing?.playbackStateName,
          error: existing?.error,
        });
        if (existing?.active && existing.trackId === track.id) {
          _applyNativeMusicState(existing);
          nativeMusicTrackIdRef.current = track.id;
          nativeSessionReady = true;
          void nativeControlMusicPlayback('volume', {
            volume: Math.max(0, Math.min(100, Math.round(audioTaskManager.getEffectiveMediaVolume()))),
            byUser: false,
          });
          return;
        }
        const result = await nativeStartMusicPlayback({
          tracks: nativeQueue,
          startIndex: nativeIndex,
          volume: audioTaskManager.getEffectiveMediaVolume(),
        });
        console.info('[VL-MUSIC-TRACE] native_start_bridge_result', {
          ok: result?.ok, error: result?.error, trackId: track.id,
        });
        if (cancelled) return;
        if (!result.ok) {
          nativeMusicTrackIdRef.current = null;
          nativeMusicControllerTrackId = null;
          _updateChannelTelemetry('music', {
            isPlaying: false,
            isLoading: false,
            errorMessage: result.error || 'Không khởi chạy được Native Music Player.',
          });
          showFloatingToast({
            severity: 'error',
            title: 'Không bật được nhạc nền',
            message: result.error || 'Android không cho khởi chạy dịch vụ phát nhạc nền.',
          });
        } else {
          nativeSessionReady = true;
          nativeMusicTrackIdRef.current = track.id;
          nativeMusicControllerTrackId = track.id;
          void nativeControlMusicPlayback('volume', {
            volume: Math.max(0, Math.min(100, Math.round(audioTaskManager.getEffectiveMediaVolume()))),
            byUser: false,
          });
        }
      })();

      return () => {
        cancelled = true;
        console.info('[VL-MUSIC-TRACE] native_engine_effect_cleanup', { trackId: track.id, preservePlayback: true });
        // Deliberately do not stop/release the native player on React component cleanup.
      };
    } else if (isNativeAndroid() && track.audioPreviewUrl) {
      // Apple/iTunes and other preview URLs are never accepted as full-song Android playback.
      _updateChannelTelemetry('music', {
        isPlaying: false,
        isLoading: false,
        errorMessage: 'Đây chỉ là bản nghe thử, không phải luồng nhạc đầy đủ. Android đã chặn phát để tránh dừng sau 30 giây.',
      });
      audioTaskManager.notifyMediaPlaybackState(false, false);
      showFloatingToast({
        severity: 'warning',
        title: 'Nguồn nhạc chỉ có bản nghe thử',
        message: 'Ứng dụng không phát bản preview 30 giây như một bài hát đầy đủ.',
      });
      return () => {
        cancelled = true;
      };
    }

    const controller: MediaPlaybackController = {
      kind: 'music',
      isPlaying: () => isMusicPlayingRef.current,
      pauseForInterrupt: () => {
        if (!isNativeAndroid() && track.audioPreviewUrl && audioRef.current) {
          audioRef.current.pause();
        } else if (ytPlayerRef.current && ytReadyRef.current) {
          musicPauseRequestedByInterruptRef.current = true;
          musicLifecycleResumeGenerationRef.current += 1;
          try {
            ytPlayerRef.current.pauseVideo();
          } catch {
            // Ignore
          }
        }
      },
      resumeFromInterrupt: () => {
        if (track.audioPreviewUrl && audioRef.current) {
          void audioRef.current.play().catch(() => {});
        } else if (ytPlayerRef.current && ytReadyRef.current) {
          const target = ytPlayerRef.current;
          const generation = ++musicLifecycleResumeGenerationRef.current;
          musicPauseRequestedByInterruptRef.current = false;
          const resume = () => {
            if (cancelled || generation !== musicLifecycleResumeGenerationRef.current
                || ytPlayerRef.current !== target || !ytReadyRef.current) return;
            try { target.playVideo(); } catch { /* Best-effort resume after interruption. */ }
          };
          if (isNativeAndroid()) {
            void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
              if (!ready || cancelled || generation !== musicLifecycleResumeGenerationRef.current
                  || ytPlayerRef.current !== target) return;
              nativeMusicYoutubeLeaseRef.current = true;
              resume();
            });
          } else {
            resume();
          }
        }
      },
      applyEffectiveVolume: applyVolumeToMusicEngine,
      stopAndRelease: stopMusicEngines,
    };

    audioTaskManager.registerMediaController(controller);

    let ytStartupTimer: number | null = null;
    if (track.audioPreviewUrl && audioRef.current) {
      const audio = audioRef.current;
      audio.src = track.audioPreviewUrl;
      setMusicAvailableQualities([]);
      setMusicQualityNote('Nguồn AAC preview cố định; nhà cung cấp không có các bản bitrate để chuyển.');
      audio.volume = audioTaskManager.getEffectiveMediaVolume() / 100;
      audio.play().catch(() => {
        if (!cancelled) {
          _updateChannelTelemetry('music', {
            isPlaying: false,
            isLoading: false,
            errorMessage: 'Trình duyệt chặn tự phát. Vui lòng chạm nút Phát.',
          });
        }
      });
    } else if (track.youtubeVideoId) {
      // Official YouTube IFrame remains the in-app source on Android and web.
      // YouTube IDs are never treated as audio URLs or sent to Media3.
      // Android acquires the native media lease and recovers transient Activity
      // background PAUSED events; YouTube's own embedding and account restrictions still apply.
      const videoId = track.youtubeVideoId;
      let startedPlayback = false;
      let ytAutoplayBlocked = false;
      ytStartupTimer = window.setTimeout(() => {
        if (cancelled || startedPlayback || isMusicPlayingRef.current || ytAutoplayBlocked) return;
        const currentPlayerState = (() => {
          try { return ytPlayerRef.current?.getPlayerState?.() ?? -1; } catch { return -1; }
        })();
        const audioSnapshot = audioTaskManager.getSnapshot();
        console.warn('[VL-MUSIC-TRACE] startup_timeout', {
          trackId: track.id, videoId, playerState: currentPlayerState,
          iframeReady: ytReadyRef.current, autoplayBlocked: ytAutoplayBlocked,
          isListening: audioSnapshot.isListening,
          isAssistantSpeaking: audioSnapshot.isAssistantSpeaking,
        });
        _updateChannelTelemetry('music', {
          isPlaying: false,
          isLoading: false,
          errorMessage: 'YouTube chưa xác nhận phát trong ứng dụng. Có thể video chặn nhúng hoặc chính sách tự phát đã chặn lệnh Play.',
        });
        audioTaskManager.notifyMediaPlaybackState(false, false);
        showFloatingToast({
          severity: 'warning',
          title: 'YouTube chưa bắt đầu phát',
          message: `Ứng dụng đã nạp bài "${track.title}" nhưng YouTube chưa chuyển sang trạng thái PLAYING. Anh có thể chạm Play hoặc mở YouTube để kiểm tra quyền phát nhúng.`,
        });
      }, 7500);

      void (async () => {
        // The main Capacitor WebView owns the YouTube music iframe. Acquire the
        // same native media lease used by in-app YouTube video before creating
        // or navigating the iframe, so Activity.onPause cannot suspend Chromium.
        if (isNativeAndroid()) {
          const leaseReady = await nativeSetWebViewMediaPlaybackActive(true);
          if (!leaseReady || cancelled) {
            if (leaseReady && cancelled) {
              releaseMusicWebViewMediaLease();
            }
            if (!cancelled) {
              _updateChannelTelemetry('music', {
                isPlaying: false,
                isLoading: false,
                errorMessage: 'Không khởi tạo được dịch vụ giữ nhạc YouTube khi ứng dụng chạy nền.',
              });
            }
            return;
          }
          nativeMusicYoutubeLeaseRef.current = true;
        }
        const YT = await loadYouTubeIframeApi();
        if (cancelled || !YT?.Player || !ytHostRef.current) {
          if (ytStartupTimer !== null) {
            window.clearTimeout(ytStartupTimer);
            ytStartupTimer = null;
          }
          if (nativeMusicYoutubeLeaseRef.current) {
            nativeMusicYoutubeLeaseRef.current = false;
            if (isNativeAndroid()) releaseMusicWebViewMediaLease();
          }
          if (!cancelled && !YT?.Player) {
            _updateChannelTelemetry('music', {
              isPlaying: false,
              isLoading: false,
              errorMessage: 'Không tải được trình phát YouTube nhúng. Hãy bấm "Mở YouTube".',
            });
          }
          return;
        }
        ytHostRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.className = 'h-full w-full';
        ytHostRef.current.appendChild(mountNode);

        ytPlayerRef.current = new YT.Player(mountNode, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              ytReadyRef.current = true;
              const iframe = e.target.getIframe?.();
              if (iframe) {
                const allowTokens = new Set((iframe.getAttribute('allow') || '')
                  .split(';').map((token) => token.trim()).filter(Boolean));
                allowTokens.add('autoplay');
                iframe.setAttribute('allow', Array.from(allowTokens).join('; '));
                iframe.allowFullscreen = true;
              }
              console.info('[VL-MUSIC-TRACE] iframe_ready', {
                trackId: track.id, videoId, playerState: e.target.getPlayerState?.() ?? -1,
                iframeAllow: iframe?.getAttribute('allow') || null,
              });
              const levels = e.target.getAvailableQualityLevels?.() || [];
              setMusicAvailableQualities(levels);
              const best = bestAvailableYouTubeQuality(levels);
              if (best) {
                setMusicQualityNote(musicQualityRef.current === 'auto-max'
                  ? `Auto: YouTube tự chọn luồng thích ứng; mức cao nhất đang công bố là ${qualityLabel(best)}. Bitrate âm thanh do YouTube tự quyết định.`
                  : `Đã lưu ưu tiên ${AUDIO_QUALITY_OPTIONS.find((x) => x.value === musicQualityRef.current)?.label || 'chất lượng cao'}. YouTube không cho khóa bitrate âm thanh; đang tự chọn luồng phù hợp.`);
              } else {
                setMusicQualityNote('YouTube chưa công bố mức chất lượng; đang dùng Auto.');
              }
              const eff = audioTaskManager.getEffectiveMediaVolume();
              try {
                e.target.setVolume(eff);
                const realDur = e.target.getDuration();
                if (Number.isFinite(realDur) && realDur > 0) {
                  _updateChannelTelemetry('music', { durationSec: realDur });
                }
                e.target.playVideo();
                const pending = pendingMusicPlayRef.current;
                if (pending?.trackId === track.id) {
                  pendingMusicPlayRef.current = null;
                  console.info('[VL-MUSIC-TRACE] queued_play_consumed', {
                    trackId: track.id, byUser: pending.byUser,
                  });
                }
                console.info('[VL-MUSIC-TRACE] play_requested_on_ready', {
                  trackId: track.id, videoId, playerState: e.target.getPlayerState?.() ?? -1,
                });
              } catch (error) {
                console.warn('[VL-MUSIC-TRACE] play_on_ready_error', {
                  trackId: track.id, message: error instanceof Error ? error.message : String(error),
                });
              }
            },
            onAutoplayBlocked: (e) => {
              if (cancelled) return;
              ytAutoplayBlocked = true;
              if (ytStartupTimer !== null) {
                window.clearTimeout(ytStartupTimer);
                ytStartupTimer = null;
              }
              console.warn('[VL-MUSIC-TRACE] autoplay_blocked', {
                trackId: track.id, videoId,
                playerState: (() => { try { return e.target.getPlayerState?.() ?? -1; } catch { return -1; } })(),
                iframeAllow: e.target.getIframe?.()?.getAttribute('allow') || null,
                audioState: audioTaskManager.getSnapshot(),
              });
              _updateChannelTelemetry('music', {
                isPlaying: false,
                isLoading: false,
                errorMessage: 'YouTube hoặc chính sách tự phát của Android đã chặn lệnh phát tự động. Chạm nút Play để xác nhận phát.',
              });
              if (nativeMusicYoutubeLeaseRef.current) {
                nativeMusicYoutubeLeaseRef.current = false;
                if (isNativeAndroid()) releaseMusicWebViewMediaLease();
              }
              audioTaskManager.notifyMediaPlaybackState(false, false);
            },
            onStateChange: (e) => {
              if (cancelled || ytPlayerRef.current !== e.target) return;
              console.info('[VL-MUSIC-TRACE] player_state', {
                trackId: track.id, videoId, state: e.data,
              });
              const publishNativeMusicSession = (playing: boolean, loading = false) => {
                if (!isNativeAndroid()) return;
                const duration = Math.max(0, Number(e.target.getDuration()) || 0);
                const position = Math.max(0, Number(e.target.getCurrentTime()) || 0);
                const current = getMediaPlayerState().music;
                nativeUpdateMediaSession({
                  title: current.currentTrack?.title || track.title || 'YouTube Music',
                  artist: current.currentTrack?.artist || track.artist || 'VĨ LƯƠNG BUSINESS',
                  artworkUrl: current.currentTrack?.thumbnailUrl || track.thumbnailUrl || '',
                  channel: 'music',
                  playing,
                  loading,
                  positionMs: Math.round(position * 1000),
                  durationMs: Math.round(duration * 1000),
                  hasNext: current.currentIndex < current.queue.length - 1,
                  hasPrevious: current.currentIndex > 0,
                });
              };
              if (e.data === 1) {
                startedPlayback = true;
                if (ytStartupTimer !== null) {
                  window.clearTimeout(ytStartupTimer);
                  ytStartupTimer = null;
                }
                musicLifecycleResumeGenerationRef.current += 1;
                musicPauseRequestedByUserRef.current = false;
                musicPauseRequestedByCommandRef.current = false;
                musicPauseRequestedByInterruptRef.current = false;
                if (isNativeAndroid()) {
                  nativeMusicYoutubeLeaseRef.current = true;
                  void nativeSetWebViewMediaPlaybackActive(true);
                  publishNativeMusicSession(true);
                }
                const realDur = e.target.getDuration();
                _updateChannelTelemetry('music', {
                  isPlaying: true,
                  isLoading: false,
                  errorMessage: null,
                  durationSec: Number.isFinite(realDur) && realDur > 0 ? realDur : null,
                });
                audioTaskManager.notifyMediaPlaybackState(true, false);
              } else if (e.data === 2) {
                const pauseGeneration = ++musicLifecycleResumeGenerationRef.current;
                const userPaused = musicPauseRequestedByUserRef.current;
                const commandPaused = musicPauseRequestedByCommandRef.current;
                const interrupted = musicPauseRequestedByInterruptRef.current;
                musicPauseRequestedByUserRef.current = false;
                musicPauseRequestedByCommandRef.current = false;

                const commitPausedState = () => {
                  if (isNativeAndroid()) {
                    // Ignore a delayed PAUSED callback if a newer Play already
                    // returned this same iframe to PLAYING before the grace check.
                    try {
                      if (e.target.getPlayerState() === 1) {
                        nativeMusicYoutubeLeaseRef.current = true;
                        void nativeSetWebViewMediaPlaybackActive(true);
                        publishNativeMusicSession(true);
                        return;
                      }
                    } catch { /* Fall through to the paused state when player state is unavailable. */ }
                    nativeMusicYoutubeLeaseRef.current = false;
                    releaseMusicWebViewMediaLease();
                    publishNativeMusicSession(false);
                  }
                  _updateChannelTelemetry('music', { isPlaying: false, isLoading: false });
                  audioTaskManager.notifyMediaPlaybackState(false, !interrupted);
                };

                if (isNativeAndroid() && !userPaused && !commandPaused && !interrupted) {
                  const resumeAfterLifecyclePause = () => {
                    if (cancelled || ytPlayerRef.current !== e.target
                        || musicLifecycleResumeGenerationRef.current !== pauseGeneration
                        || musicPauseRequestedByUserRef.current
                        || musicPauseRequestedByCommandRef.current
                        || musicPauseRequestedByInterruptRef.current) return;
                    void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
                      console.info('[VL-MUSIC-TRACE] youtube_background_resume_lease', {
                        trackId: track.id,
                        videoId,
                        ready,
                        cancelled,
                        playerStillCurrent: ytPlayerRef.current === e.target,
                        pauseGenerationCurrent: musicLifecycleResumeGenerationRef.current === pauseGeneration,
                        userPaused: musicPauseRequestedByUserRef.current,
                        commandPaused: musicPauseRequestedByCommandRef.current,
                        interrupted: musicPauseRequestedByInterruptRef.current,
                      });
                      if (!ready || cancelled || ytPlayerRef.current !== e.target
                          || musicLifecycleResumeGenerationRef.current !== pauseGeneration
                          || musicPauseRequestedByUserRef.current
                          || musicPauseRequestedByCommandRef.current
                          || musicPauseRequestedByInterruptRef.current) return;
                      nativeMusicYoutubeLeaseRef.current = true;
                      window.setTimeout(() => {
                        if (cancelled || ytPlayerRef.current !== e.target
                            || musicLifecycleResumeGenerationRef.current !== pauseGeneration
                            || musicPauseRequestedByUserRef.current
                            || musicPauseRequestedByCommandRef.current
                            || musicPauseRequestedByInterruptRef.current) return;
                        try {
                          if (e.target.getPlayerState() !== 1) e.target.playVideo();
                        } catch { /* Best-effort resume after Android backgrounds the app. */ }
                      }, 350);
                    });
                  };

                  void nativeIsAppInForeground().then((nativeAppInForeground) => {
                    if (cancelled || ytPlayerRef.current !== e.target
                        || musicLifecycleResumeGenerationRef.current !== pauseGeneration
                        || musicPauseRequestedByUserRef.current
                        || musicPauseRequestedByCommandRef.current
                        || musicPauseRequestedByInterruptRef.current) return;
                    const backgroundLifecyclePause = document.hidden || nativeAppInForeground === false;
                    console.info('[VL-MUSIC-TRACE] youtube_pause_classification', {
                      trackId: track.id,
                      videoId,
                      documentHidden: document.hidden,
                      nativeAppInForeground,
                      backgroundLifecyclePause,
                      userPaused,
                      commandPaused,
                      interrupted,
                      keepAliveLeaseHeld: nativeMusicYoutubeLeaseRef.current,
                    });
                    if (backgroundLifecyclePause) {
                      resumeAfterLifecyclePause();
                      return;
                    }
                    window.setTimeout(() => {
                      if (cancelled || ytPlayerRef.current !== e.target
                          || musicLifecycleResumeGenerationRef.current !== pauseGeneration
                          || musicPauseRequestedByUserRef.current
                          || musicPauseRequestedByCommandRef.current
                          || musicPauseRequestedByInterruptRef.current) return;
                      void nativeIsAppInForeground().then((confirmedForeground) => {
                        if (cancelled || ytPlayerRef.current !== e.target
                            || musicLifecycleResumeGenerationRef.current !== pauseGeneration
                            || musicPauseRequestedByUserRef.current
                            || musicPauseRequestedByCommandRef.current
                            || musicPauseRequestedByInterruptRef.current) return;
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
              } else if (e.data === 3) {
                if (isNativeAndroid()) {
                  nativeMusicYoutubeLeaseRef.current = true;
                  void nativeSetWebViewMediaPlaybackActive(true);
                  publishNativeMusicSession(false, true);
                }
                _updateChannelTelemetry('music', { isLoading: true });
              } else if (e.data === 0) {
                musicLifecycleResumeGenerationRef.current += 1;
                musicPauseRequestedByCommandRef.current = false;
                if (nativeMusicYoutubeLeaseRef.current) {
                  nativeMusicYoutubeLeaseRef.current = false;
                  if (isNativeAndroid()) {
                    releaseMusicWebViewMediaLease();
                    nativeClearMediaSession();
                  }
                }
                audioTaskManager.notifyMediaPlaybackState(false, false);
                const curM = getMediaPlayerState().music;
                if (curM.queue.length > 1 && curM.currentIndex < curM.queue.length - 1) {
                  nextMusicTrack();
                } else {
                  markChannelPlaybackEnded('music');
                }
              }
            },
            onError: (e) => {
              if (cancelled) return;
              if (ytStartupTimer !== null) {
                window.clearTimeout(ytStartupTimer);
                ytStartupTimer = null;
              }
              const code = e.data;
              const reason =
                code === 101 || code === 150 || code === 152
                  ? 'Chủ sở hữu video không cho phép phát nhúng trong ứng dụng (mã 101/150/152). Không tự chuyển sang ứng dụng khác.'
                  : `YouTube không phát được bài này trong ứng dụng (mã ${code}). Không tự chuyển hướng ra ngoài.`;
              _updateChannelTelemetry('music', {
                isPlaying: false,
                isLoading: false,
                errorMessage: reason,
              });
              if (nativeMusicYoutubeLeaseRef.current) {
                nativeMusicYoutubeLeaseRef.current = false;
                if (isNativeAndroid()) releaseMusicWebViewMediaLease();
              }
              audioTaskManager.notifyMediaPlaybackState(false, false);
            },
          },
        });
      })();
    }

    return () => {
      cancelled = true;
      if (ytStartupTimer !== null) {
        window.clearTimeout(ytStartupTimer);
      }
    };
  }, [playerState.music.currentTrack?.id, playerState.music.engineGeneration, playerState.activeChannel]);

  // Poll real currentTime & duration for Music YT engine
  useEffect(() => {
    const track = playerState.music.currentTrack;
    if (!track?.youtubeVideoId || !playerState.music.isPlaying) return;
    const timer = window.setInterval(() => {
      const yt = ytPlayerRef.current;
      if (!yt || !ytReadyRef.current) return;
      try {
        if (yt.getPlayerState() !== 1) return;
        const t = yt.getCurrentTime();
        const d = yt.getDuration();
        _updateChannelTelemetry('music', {
          currentTimeSec: Number.isFinite(t) && t >= 0 ? t : 0,
          durationSec: Number.isFinite(d) && d > 0 ? d : null,
        });
      } catch {
        // Ignore polling errors
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [playerState.music.currentTrack?.id, playerState.music.currentTrack?.youtubeVideoId, playerState.music.isPlaying]);

  // Handle imperative Music commands from store/TabWeb/voice controls
  useEffect(() => {
    return subscribeMediaPlayerCommands((cmd) => {
      if (cmd.target !== 'music') return;
      const track = activeMusicTrackRef.current;
      if (cmd.type === 'stop') {
        stopMusicEngines(Boolean(cmd.byUser) && isNativeAndroid());
        return;
      }
      if (!track) return;
      if (nativeMusicTrackIdRef.current === track.id && track.fullTrackAudioUrl) {
        if (cmd.type === 'play' || cmd.type === 'pause') {
          audioTaskManager.notifyMediaPlaybackState(cmd.type === 'play', cmd.byUser);
          void nativeControlMusicPlayback(cmd.type, { byUser: cmd.byUser });
        } else if (cmd.type === 'seek') {
          void nativeControlMusicPlayback('seek', { positionMs: Math.max(0, Math.round(cmd.seconds * 1000)), byUser: false });
        }
        return;
      }
      if (cmd.type === 'play') {
        musicLifecycleResumeGenerationRef.current += 1;
        musicPauseRequestedByUserRef.current = false;
        musicPauseRequestedByCommandRef.current = false;
        musicPauseRequestedByInterruptRef.current = false;
        if (track.audioPreviewUrl && audioRef.current) {
          audioRef.current.volume = audioTaskManager.getEffectiveMediaVolume() / 100;
          audioTaskManager.notifyMediaPlaybackState(true, cmd.byUser);
          void audioRef.current.play().catch(() => {
            _updateChannelTelemetry('music', {
              isPlaying: false,
              errorMessage: 'Không thể tự phát. Vui lòng chạm nút Phát.',
            });
          });
        } else if (ytPlayerRef.current && ytReadyRef.current) {
          audioTaskManager.notifyMediaPlaybackState(true, cmd.byUser);
          const target = ytPlayerRef.current;
          const generation = musicLifecycleResumeGenerationRef.current;
          const play = () => {
            if (generation !== musicLifecycleResumeGenerationRef.current
                || ytPlayerRef.current !== target || !ytReadyRef.current) return;
            try {
              target.setVolume(audioTaskManager.getEffectiveMediaVolume());
              target.playVideo();
            } catch {
              // Ignore
            }
          };
          if (isNativeAndroid()) {
            void nativeSetWebViewMediaPlaybackActive(true).then((ready) => {
              if (!ready || generation !== musicLifecycleResumeGenerationRef.current
                  || ytPlayerRef.current !== target) return;
              nativeMusicYoutubeLeaseRef.current = true;
              play();
            });
          } else {
            play();
          }
        } else if (track.youtubeVideoId) {
          // Keep an Assistant Play request until the IFrame API reports ready.
          pendingMusicPlayRef.current = { trackId: track.id, byUser: cmd.byUser };
          console.info('[VL-MUSIC-TRACE] queue_play_until_ready', {
            trackId: track.id, byUser: cmd.byUser,
          });
        }
      } else if (cmd.type === 'pause') {
        musicLifecycleResumeGenerationRef.current += 1;
        musicPauseRequestedByCommandRef.current = true;
        musicPauseRequestedByUserRef.current = Boolean(cmd.byUser);
        audioTaskManager.notifyMediaPlaybackState(false, cmd.byUser);
        if (track.audioPreviewUrl && audioRef.current) {
          audioRef.current.pause();
        } else if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerRef.current.pauseVideo();
          } catch {
            // Ignore
          }
          if (isNativeAndroid()) {
            nativeMusicYoutubeLeaseRef.current = false;
            releaseMusicWebViewMediaLease();
            nativeUpdateMediaSession({
              title: track.title || 'YouTube Music',
              artist: track.artist || 'VĨ LƯƠNG BUSINESS',
              artworkUrl: track.thumbnailUrl || '',
              channel: 'music',
              playing: false,
              positionMs: Math.max(0, Math.round(ytPlayerRef.current.getCurrentTime() * 1000)),
              durationMs: Math.max(0, Math.round(ytPlayerRef.current.getDuration() * 1000)),
            });
          }
        }
      } else if (cmd.type === 'seek') {
        if (track.audioPreviewUrl && audioRef.current) {
          audioRef.current.currentTime = cmd.seconds;
          _updateChannelTelemetry('music', { currentTimeSec: cmd.seconds });
        } else if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerRef.current.seekTo(cmd.seconds, true);
            _updateChannelTelemetry('music', { currentTimeSec: cmd.seconds });
          } catch {
            // Ignore
          }
        }
      }
    });
  }, []);

  const handleMusicQualityChange = (mode: MediaQualityMode) => {
    setMusicQuality(mode);
    saveMediaQualityPreference('music', mode);
    if (audioRef.current?.src) {
      setMusicQualityNote('Nguồn AAC preview chỉ có một luồng cố định; đã lưu lựa chọn cho nguồn hỗ trợ chất lượng thay đổi.');
      return;
    }
    const player = ytPlayerRef.current;
    if (!player || !ytReadyRef.current) {
      setMusicQualityNote('Đã lưu lựa chọn; sẽ áp dụng khi nguồn hỗ trợ.');
      return;
    }
    try {
      const levels = player.getAvailableQualityLevels?.() || musicAvailableQualities;
      const best = bestAvailableYouTubeQuality(levels);
      if (best) {
        setMusicQualityNote(mode === 'auto-max'
          ? `Auto: YouTube tự chọn luồng thích ứng; mức cao nhất đang công bố là ${qualityLabel(best)}.`
          : `YouTube không cung cấp khóa bitrate âm thanh; hiện luồng tối đa là ${qualityLabel(best)}. Không thể bảo đảm mức kbps đã chọn.`);
      } else {
        setMusicQualityNote('Player không cung cấp danh sách chất lượng; không thể ép bitrate thủ công.');
      }
    } catch {
      setMusicQualityNote('Nguồn hiện tại không cho phép thay đổi chất lượng thủ công.');
    }
  };

  const music = playerState.music;
  const video = playerState.video;
  const hasMultipleMusic = music.queue.length > 1;
  const showMusicOverlay = Boolean(
    musicScreenOpen
      || (playerState.activeChannel === 'music'
        && playerState.musicViewMode === 'full'
        && music.currentTrack)
  );
  return (
    <>
      {/* Browser audio preview source must remain attached to a real media element. */}
      <audio ref={audioRef} preload="none" className="hidden" />

      {/* Dedicated music screen: mounted at the app root, never inside TabWeb.
          Hiding this surface does not stop Media3, AudioTaskManager or MediaSession. */}
      <section
        className={`fixed inset-0 z-[2147483200] overflow-y-auto overscroll-contain text-white transition-opacity duration-200 ${
          showMusicOverlay ? 'visible opacity-100 pointer-events-auto' : 'invisible opacity-0 pointer-events-none'
        }`}
        style={{ background: 'radial-gradient(ellipse at 50% 18%, rgba(54,92,190,.62), rgba(12,20,48,.98) 48%, #050914 100%)' }}
        aria-label="Trình phát nhạc Vĩ Lương"
        aria-hidden={!showMusicOverlay}
      >
        <div
          className="mx-auto flex min-h-[100dvh] w-full max-w-3xl flex-col px-4 pb-[calc(env(safe-area-inset-bottom)+24px)]"
          style={{ paddingTop: 'calc(max(var(--content-safe-top, 0px), env(safe-area-inset-top, 0px), 48px) + 12px)' }}
        >
          <header className="relative z-20 isolate flex items-center justify-between gap-3 border-b border-white/15 pb-3">
            <button type="button" aria-label="Đóng giao diện nhạc, tiếp tục phát nền" title="Đóng giao diện · tiếp tục phát nền" onClick={() => { setMediaViewMode('hidden'); onCloseMusicScreen?.(); }} className="relative z-30 flex h-12 w-12 shrink-0 touch-manipulation pointer-events-auto items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-xl">
              <X className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1 text-center">
              <div className="text-[10px] font-black tracking-[.28em] text-cyan-200/70">VĨ LƯƠNG BUSINESS</div>
              <div className="text-sm font-extrabold tracking-[.12em]">MUSIC PLAYER</div>
            </div>
            <button type="button" aria-label="Chọn chất lượng âm thanh" aria-expanded={musicQualityMenuOpen} onClick={() => setMusicQualityMenuOpen((open) => !open)} className="relative z-30 flex h-12 w-12 shrink-0 touch-manipulation pointer-events-auto items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-xl">
              <Settings2 className="h-5 w-5" />
            </button>
          </header>
          {musicQualityMenuOpen && (
            <div role="menu" aria-label="Chất lượng âm thanh" className="mt-3 rounded-2xl border border-white/20 bg-slate-950/95 p-2 shadow-2xl">
              <p className="px-2 pb-1 text-[11px] font-bold text-cyan-200">Ưu tiên chất lượng âm thanh</p>
              {AUDIO_QUALITY_OPTIONS.map((option) => (
                <button key={option.value} type="button" role="menuitemradio" aria-checked={musicQuality === option.value} onClick={() => { handleMusicQualityChange(option.value); setMusicQualityMenuOpen(false); }} className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs hover:bg-white/10 ${musicQuality === option.value ? 'bg-cyan-400/15 text-cyan-100' : 'text-white/85'}`}>
                  <span>{option.value === 'auto-max' ? 'Tự động – ưu tiên cao nhất' : option.label}</span>
                  <span>{musicQuality === option.value ? '✓' : ''}</span>
                </button>
              ))}
              <p className="px-2 pt-2 text-[10px] leading-snug text-white/65">{musicQualityNote || 'Bitrate thực tế tùy nguồn phát.'}</p>
            </div>
          )}
          <main className="flex flex-1 flex-col items-center justify-start gap-3 py-4 sm:gap-4 sm:py-5">
            {music.currentTrack?.youtubeVideoId ? (
              <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/20 bg-black shadow-[0_18px_48px_rgba(0,0,0,.42)]">
                <div ref={ytHostRef} className="aspect-video w-full bg-black" aria-label="Nguồn phát nhạc YouTube tích hợp" />
              </div>
            ) : (
              <div className="relative flex aspect-square w-[min(72vw,330px)] items-center justify-center overflow-hidden rounded-[32px] border border-white/25 bg-gradient-to-br from-blue-300/25 via-indigo-500/20 to-violet-500/30 shadow-[0_24px_70px_rgba(0,0,0,.45)]">
                {music.currentTrack?.thumbnailUrl ? <img src={music.currentTrack.thumbnailUrl} alt="Ảnh bìa bài hát" className="h-full w-full object-cover" /> : <Music2 className="h-28 w-28 text-cyan-100/80" />}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/45 via-transparent to-white/10" />
              </div>
            )}
            <div className="w-full max-w-xl text-center">
              <div className="mx-auto line-clamp-2 max-w-xl text-lg font-black leading-snug sm:text-xl">{music.currentTrack?.title || 'Đang tìm bài hát…'}</div>
              <div className="mt-1 truncate text-sm text-cyan-100/70">{music.currentTrack?.artist || 'Vĩ Lương BUSINESS'}</div>
              <div className="mt-2 text-[11px] text-white/55">{music.isLoading ? 'Đang nạp nguồn phát…' : music.isPlaying ? 'Đang phát' : music.errorMessage || 'Sẵn sàng phát'}</div>
            </div>
            <div className="w-full max-w-xl">
              <div className="mb-2 flex items-center gap-3 text-[11px] font-semibold tabular-nums text-white/70">
                <span>{formatMediaClock(music.currentTimeSec)}</span>
                <input type="range" min={0} max={music.durationSec || music.currentTrack?.durationSec || 0} step={0.5} value={Math.min(music.currentTimeSec || 0, music.durationSec || music.currentTrack?.durationSec || 0)} disabled={!music.durationSec && !music.currentTrack?.durationSec} onChange={(event) => seekMusicTo(Number(event.target.value))} aria-label="Tua bài hát" className="h-2 min-w-0 flex-1 cursor-pointer accent-cyan-300" />
                <span>{formatMediaClock(music.durationSec || music.currentTrack?.durationSec)}</span>
              </div>
              <div className="flex items-center justify-center gap-6 py-2">
                <button type="button" disabled={!music.currentTrack || music.currentIndex <= 0} onClick={() => prevMusicTrack()} aria-label="Bài trước" className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white disabled:opacity-35"><SkipBack className="h-5 w-5" /></button>
                <button type="button" disabled={!music.currentTrack || music.isLoading} onClick={() => toggleMusicPlayPause(true)} aria-label={music.isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc'} className="flex h-[68px] w-[68px] items-center justify-center rounded-full border border-cyan-100/70 bg-gradient-to-br from-cyan-300 via-blue-500 to-violet-700 text-white shadow-[0_8px_35px_rgba(61,115,255,.45)] disabled:opacity-50">
                  {music.isLoading ? <Loader2 className="h-7 w-7 animate-spin" /> : music.isPlaying ? <Pause className="h-7 w-7" /> : <Play className="ml-1 h-7 w-7 fill-current" />}
                </button>
                <button type="button" disabled={!music.currentTrack || music.currentIndex >= music.queue.length - 1} onClick={() => nextMusicTrack()} aria-label="Bài tiếp theo" className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white disabled:opacity-35"><SkipForward className="h-5 w-5" /></button>
              </div>
              <div className="mt-1 flex justify-center">
                <button type="button" disabled={!music.currentTrack}
                  onClick={() => stopMusic(true, true)}
                  aria-label="Dừng hẳn nhạc" title="Dừng hẳn nhạc"
                  className="flex items-center gap-2 rounded-full border border-rose-200/20 bg-rose-400/10 px-4 py-2 text-[11px] font-bold text-rose-100/85 disabled:opacity-35">
                  <X className="h-3.5 w-3.5" /> Dừng nhạc
                </button>
              </div>
            </div>
            {isDucked && <div className="text-[10px] text-amber-100/80">Âm lượng đang được giảm tạm thời</div>}
            {music.queue.length > 1 && (
              <section className="w-full max-w-xl rounded-2xl border border-white/15 bg-white/5 p-2.5">
                <button type="button" aria-expanded={musicQueueExpanded} onClick={() => setMusicQueueExpanded((expanded) => !expanded)} className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-[11px] font-extrabold tracking-wider text-cyan-100">
                  <span>DANH SÁCH PHÁT · {music.queue.length} BÀI</span>
                  <span className="flex items-center gap-1 text-white/65"><span>{musicQueueExpanded ? 'Thu gọn' : 'Mở danh sách'}</span><span>{musicQueueExpanded ? '⌃' : '⌄'}</span></span>
                </button>
                {musicQueueExpanded && <div className="mt-1 max-h-44 space-y-1 overflow-y-auto">
                  {music.queue.map((item, index) => (
                    <button key={`${item.id}-${index}`} type="button" onClick={() => playMusicTrackList(music.queue, index, { viewMode: 'full' })} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs ${index === music.currentIndex ? 'bg-cyan-300/15 text-cyan-100' : 'text-white/75 hover:bg-white/10'}`}>
                      <span className="w-5 shrink-0 tabular-nums">{index + 1}.</span>
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="max-w-[35%] truncate text-white/45">{item.artist}</span>
                    </button>
                  ))}
                </div>}
              </section>
            )}
          </main>
        </div>
      </section>

    </>
  );
};
