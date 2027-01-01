import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Film,
  Headphones,
  Loader2,
  Music2,
  Settings2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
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
  openChannelInExternal,
  pauseVideo,
  prevMusicTrack,
  seekMusicTo,
  setMediaViewMode,
  stopMusic,
  stopVideo,
  subscribeMediaPlayerCommands,
  subscribeMediaPlayerState,
  toggleMusicPlayPause,
  toggleVideoPlayPause,
} from '../services/mediaPlayerStore';
import { openMediaExternalOption } from '../services/mediaSearchService';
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
} from '../utils/capacitorBridge';
import { TabId } from '../types/app';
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
  activeTab?: TabId;
  onNavigateToTab?: (tab: TabId) => void;
}

export const LiquidMediaPlayer: React.FC<LiquidMediaPlayerProps> = ({
  activeTab,
  onNavigateToTab,
}) => {
  const [playerState, setPlayerState] = useState<MediaPlayerState>(() => getMediaPlayerState());
  const [musicOverlayPosition, setMusicOverlayPosition] = useState({ x: 18, y: 116 });
  const musicOverlayDragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);

  const [savedVolume, setSavedVolume] = useState<number>(() => audioTaskManager.getSavedMediaVolume());
  const [isDucked, setIsDucked] = useState<boolean>(() => audioTaskManager.isDucked());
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
  const activeMusicTrackRef = useRef(playerState.music.currentTrack);
  const isMusicPlayingRef = useRef(false);
  const nativeMusicTrackIdRef = useRef<string | null>(null);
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
      setSavedVolume(snap.savedMediaVolume);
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
      setMediaViewMode('mini');
      return true;
    });
  }, [playerState.musicViewMode]);

  const stopMusicEngines = (forceNativeStop = false, preserveNativeTrack = false) => {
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
          try {
            ytPlayerRef.current.playVideo();
          } catch {
            // Ignore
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
    } else if (track.youtubeVideoId && isNativeAndroid()) {
      // Safety guard for legacy/restored Android state: a YouTube video ID is not
      // an authorized direct audio URL. Never mount an IFrame mini-player for
      // music on Android; only Media3 fullTrackAudioUrl may own background audio.
      _updateChannelTelemetry('music', {
        isPlaying: false,
        isLoading: false,
        errorMessage: 'Nguồn YouTube không phải luồng âm thanh trực tiếp. Hãy chọn nguồn có URL âm thanh hợp lệ để phát nền bằng Media3.',
      });
      audioTaskManager.notifyMediaPlaybackState(false, false);
      return () => { cancelled = true; };
    } else if (track.youtubeVideoId) {
      // YouTube IFrame music remains available on non-Android web builds only.
      // Background playback remains subject to YouTube's platform restrictions; do not promise unrestricted IFrame background playback.
      const videoId = track.youtubeVideoId;
      let startedPlayback = false;
      ytStartupTimer = window.setTimeout(() => {
        if (cancelled || startedPlayback || isMusicPlayingRef.current) return;
        _updateChannelTelemetry('music', {
          isPlaying: false,
          isLoading: false,
          errorMessage: 'Không tự phát được nhạc nhúng trong app. Chạm "Mở YouTube" để nghe ngay.',
        });
        audioTaskManager.notifyMediaPlaybackState(false, false);
        showFloatingToast({
          severity: 'warning',
          title: 'YouTube chưa cho phát nhúng',
          message: `Không thể phát "${track.title}" bên trong ứng dụng. Video có thể đang chặn nhúng hoặc YouTube chưa tải xong. Ứng dụng không tự chuyển sang app bên ngoài.`,
        });
      }, 7500);

      void loadYouTubeIframeApi().then((YT) => {
        if (cancelled || !YT?.Player || !ytHostRef.current) {
          if (ytStartupTimer !== null) {
            window.clearTimeout(ytStartupTimer);
            ytStartupTimer = null;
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
              } catch {
                // Ignore
              }
            },
            onStateChange: (e) => {
              if (cancelled) return;
              if (e.data === 1) {
                startedPlayback = true;
                if (ytStartupTimer !== null) {
                  window.clearTimeout(ytStartupTimer);
                  ytStartupTimer = null;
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
                _updateChannelTelemetry('music', { isPlaying: false, isLoading: false });
                audioTaskManager.notifyMediaPlaybackState(false, false);
              } else if (e.data === 3) {
                _updateChannelTelemetry('music', { isLoading: true });
              } else if (e.data === 0) {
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
              audioTaskManager.notifyMediaPlaybackState(false, false);
            },
          },
        });
      });
    }

    return () => {
      cancelled = true;
      if (ytStartupTimer !== null) {
        window.clearTimeout(ytStartupTimer);
      }
    };
  }, [playerState.music.currentTrack?.id, playerState.activeChannel]);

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
          try {
            ytPlayerRef.current.setVolume(audioTaskManager.getEffectiveMediaVolume());
            ytPlayerRef.current.playVideo();
          } catch {
            // Ignore
          }
        }
      } else if (cmd.type === 'pause') {
        audioTaskManager.notifyMediaPlaybackState(false, cmd.byUser);
        if (track.audioPreviewUrl && audioRef.current) {
          audioRef.current.pause();
        } else if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerRef.current.pauseVideo();
          } catch {
            // Ignore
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
    playerState.activeChannel === 'music'
      && playerState.musicViewMode === 'full'
      && music.currentTrack
  );
  const musicEngineLabel = !music.currentTrack
    ? 'Chưa có nguồn phát'
    : isNativeAndroid() && music.currentTrack.fullTrackAudioUrl
      ? 'Native Media3 · phát nền'
      : isNativeAndroid() && music.currentTrack.youtubeVideoId
        ? 'YouTube ID · không chạy trong player Android'
        : isNativeAndroid() && music.currentTrack.audioPreviewUrl
          ? 'AAC Preview · Android đã chặn'
          : music.currentTrack.youtubeVideoId
            ? 'YouTube IFrame'
            : music.currentTrack.audioPreviewUrl
              ? 'Web Audio · AAC Preview'
              : music.currentTrack.fullTrackAudioUrl
                ? 'Web Audio · direct stream'
                : 'Nguồn trong ứng dụng · chưa xác định';
  const handleMusicOverlayPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    musicOverlayDragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - musicOverlayPosition.x,
      offsetY: event.clientY - musicOverlayPosition.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handleMusicOverlayPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = musicOverlayDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const width = 320;
    const height = 112;
    setMusicOverlayPosition({
      x: Math.max(0, Math.min(window.innerWidth - width, event.clientX - drag.offsetX)),
      y: Math.max(24, Math.min(window.innerHeight - height, event.clientY - drag.offsetY)),
    });
  };
  const handleMusicOverlayPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (musicOverlayDragRef.current?.pointerId === event.pointerId) musicOverlayDragRef.current = null;
  };

  return (
    <>
      {/* Browser audio preview source must remain attached to a real media element. */}
      <audio ref={audioRef} preload="none" className="hidden" />

      {/* Keep the WebView mounted to preserve its page/session, but cover its
          visible content while the independent music surface is open on the Web tab. */}
      {showMusicOverlay && activeTab === 'web' && (
        <div
          className="fixed inset-x-0 top-[72px] bottom-[82px] z-[110] overflow-hidden bg-[radial-gradient(ellipse_at_top,rgba(39,75,155,.98),rgba(8,13,35,.99)_62%)]"
          aria-label="Không gian trình phát nhạc độc lập"
        >
          <div className="absolute inset-x-0 top-8 text-center text-[11px] font-extrabold tracking-[0.28em] text-cyan-100/55">
            VĨ LƯƠNG · MUSIC PLAYER
          </div>
          <div className="absolute inset-x-8 bottom-8 h-px bg-gradient-to-r from-transparent via-cyan-300/30 to-transparent" />
        </div>
      )}

      {/* Movable music mini-window. X stops/closes; headphones hide the window
          while leaving the Media3/MediaSession playback running in the background. */}
      {showMusicOverlay && music.currentTrack && (
        <section
          className="fixed z-[120] w-[min(320px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-white/30 bg-slate-950/95 text-white shadow-2xl backdrop-blur-xl"
          style={{ left: musicOverlayPosition.x, top: musicOverlayPosition.y, touchAction: 'none' }}
          aria-label="Trình phát nhạc nổi"
        >
          <div
            className="flex cursor-move items-center gap-2 border-b border-white/15 px-3 py-2"
            onPointerDown={handleMusicOverlayPointerDown}
            onPointerMove={handleMusicOverlayPointerMove}
            onPointerUp={handleMusicOverlayPointerUp}
            onPointerCancel={handleMusicOverlayPointerUp}
          >
            <Music2 className="h-4 w-4 shrink-0 text-violet-300" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{music.currentTrack.title}</div>
              <div className="truncate text-xs text-white/65">{music.currentTrack.artist || 'Vĩ Lương BUSINESS'}</div>
            </div>
            <div className="relative">
              <button
                type="button"
                aria-label="Chọn chất lượng âm thanh"
                title="Chất lượng âm thanh"
                aria-expanded={musicQualityMenuOpen}
                className="rounded-full p-2 hover:bg-white/15"
                onClick={() => setMusicQualityMenuOpen((open) => !open)}
              >
                <Settings2 className="h-5 w-5" />
              </button>
              {musicQualityMenuOpen && (
                <div role="menu" aria-label="Chất lượng âm thanh" className="absolute right-0 top-[calc(100%+8px)] z-[140] w-52 rounded-xl border border-white/20 bg-slate-950/95 p-2 text-white shadow-2xl backdrop-blur-xl">
                  <p className="px-2 pb-1 text-[11px] font-bold text-cyan-200">Ưu tiên chất lượng</p>
                  {AUDIO_QUALITY_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={musicQuality === option.value}
                      onClick={() => {
                        handleMusicQualityChange(option.value);
                        setMusicQualityMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-xs hover:bg-white/10 ${musicQuality === option.value ? 'bg-cyan-400/15 text-cyan-100' : 'text-white/85'}`}
                    >
                      <span>{option.value === 'auto-max' ? 'Tự động – cao nhất' : option.label}</span>
                      <span>{musicQuality === option.value ? '✓' : ''}</span>
                    </button>
                  ))}
                  <p className="px-2 pt-2 text-[10px] leading-snug text-white/65">
                    {musicQualityNote || 'YouTube và nguồn AAC có thể tự quyết định bitrate; lựa chọn này là mức ưu tiên, không bảo đảm kbps.'}
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label="Ẩn trình phát, tiếp tục phát nền"
              title="Phát nền · Ẩn khung"
              className="rounded-full p-2 hover:bg-white/15"
              onClick={() => setMediaViewMode('hidden')}
            >
              <Headphones className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Đóng và dừng nhạc"
              title="Đóng và dừng nhạc"
              className="rounded-full p-2 hover:bg-red-500/30"
              onClick={() => stopMusic(true, true)}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex items-center justify-between px-3 py-2 text-xs text-white/75">
            <span>{music.isLoading ? 'Đang tải nguồn nhạc…' : music.isPlaying ? 'Đang phát' : 'Đã tạm dừng'}</span>
            <span className="max-w-[58%] truncate text-right" title={musicEngineLabel}>{musicEngineLabel}</span>
          </div>
        </section>
      )}

      {/* YouTube music is not mounted as an in-app floating IFrame on Android.
          Android music must use an authorized direct stream through Media3.
          Keep the hidden host for the existing non-Android web player only. */}
      <div ref={ytHostRef} className="hidden" aria-hidden="true" />
    </>
  );
};
