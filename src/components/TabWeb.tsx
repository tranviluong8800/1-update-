import React, { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Download,
  Film,
  Headphones,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Music2,
  Navigation,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AssistantPlaceCard } from '../types/app';
import { audioTaskManager, MediaPlaybackController } from '../services/audioTaskManager';
import {
  _updateChannelTelemetry,
  getMediaPlayerState,
  markChannelPlaybackEnded,
  MediaPlayerState,
  nextVideoTrack,
  openChannelInExternal,
  playMusicTrackList,
  playVideoTrackList,
  prevMusicTrack,
  prevVideoTrack,
  nextMusicTrack,
  seekMusicTo,
  seekVideoTo,
  stopMusic,
  stopVideo,
  subscribeMediaPlayerCommands,
  subscribeMediaPlayerState,
  toggleMusicPlayPause,
  toggleVideoPlayPause,
} from '../services/mediaPlayerStore';
import { openMediaExternalOption } from '../services/mediaSearchService';
import { showFloatingToast } from '../services/toastBus';
import { openDeepLink } from '../utils/assistantEngine';
import { registerBackModalHandler } from '../utils/backNavigation';
import {
  getBridge,
  nativeEnterVideoPictureInPicture,
  nativeSetVideoPictureInPictureEligible,
  nativeDownloadDirectMediaUrl,
  nativeGetCurrentEmbeddedVideoUrl,
  nativeGetVideoScreenBrightness,
  nativeSetVideoScreenBrightness,
  nativeGetSystemVolume,
  nativeSetSystemVolume,
  nativeSetImmersiveVideoMode,
  nativeSetVideoOrientation,
  nativeSetMediaFullscreenActive,
} from '../utils/capacitorBridge';
import {
  AssistantMiniBrowser,
  AssistantMiniBrowserHandle,
} from './AssistantMiniBrowser';
import { Icon3D } from './Icon3D';
import {
  formatMediaClock,
  loadYouTubeIframeApi,
  YTPlayerInstance,
} from './LiquidMediaPlayer';

export interface ActiveEmbedState {
  type: 'maps_search' | 'maps_directions' | 'youtube';
  title: string;
  embedUrl: string;
  externalUrl: string;
  deepLinkUrl?: string;
  videoId?: string;
  placeCards?: AssistantPlaceCard[];
  expanded: boolean;
  gpsCoords?: { lat: number; lon: number };
  gpsStatusNote?: string;
}

interface TabWebProps {
  isTabActive: boolean;
  showMiniBrowser: boolean;
  onOpenMiniBrowser: (query?: string) => void;
  onCloseMiniBrowser: () => void;
  miniBrowserRef: React.RefObject<AssistantMiniBrowserHandle | null>;
  activeEmbed: ActiveEmbedState | null;
  onSetActiveEmbed: React.Dispatch<React.SetStateAction<ActiveEmbedState | null>>;
  showMediaPlayer?: boolean;
  bottomNavHidden?: boolean;
  onUserScroll?: () => void;
}

const AUTO_HIDE_AFTER_END_MS = 10_000;
const VIDEO_PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2] as const;

export const TabWeb: React.FC<TabWebProps> = ({
  isTabActive,
  showMiniBrowser,
  onOpenMiniBrowser,
  onCloseMiniBrowser,
  miniBrowserRef,
  activeEmbed,
  onSetActiveEmbed,
  showMediaPlayer = true,
  bottomNavHidden = false,
  onUserScroll,
}) => {
  const [playerState, setPlayerState] = useState<MediaPlayerState>(() =>
    getMediaPlayerState()
  );
  const [savedVolume, setSavedVolume] = useState<number>(() =>
    audioTaskManager.getSavedMediaVolume()
  );
  const [isDucked, setIsDucked] = useState<boolean>(() =>
    audioTaskManager.isDucked()
  );
  const [videoFullscreen, setVideoFullscreen] = useState(false);
  const [videoFullscreenControlsVisible, setVideoFullscreenControlsVisible] = useState(true);
  // YouTube does not expose manual quality selection through its IFrame API.
  // This mode passes touch input through to YouTube's own quality/settings UI.
  const [videoNativeQualityMode, setVideoNativeQualityMode] = useState(false);
  const [videoPlaybackRate, setVideoPlaybackRate] = useState(1);
  const [availableVideoPlaybackRates, setAvailableVideoPlaybackRates] = useState<number[]>([1]);
  const videoLongPressRef = useRef<{ timer: number; activated: boolean; previousRate: number } | null>(null);
  const videoFullscreenHideTimerRef = useRef<number | null>(null);
  // Keep fullscreen controls visible for the entire duration of an active drag.
  const videoControlsInteractingRef = useRef(false);
  const [videoSeekDraft, setVideoSeekDraft] = useState<number | null>(null);
  const [videoBrightnessDraft, setVideoBrightnessDraft] = useState<number | null>(null);
  const [videoPlayerVolume, setVideoPlayerVolume] = useState<number>(() => {
    try {
      const value = Number(localStorage.getItem('vl_web_video_volume_v1'));
      return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 20;
    } catch { return 20; }
  });
  const [videoMuted, setVideoMuted] = useState(false);
  const videoMutedRef = useRef(false);
  const videoSystemVolumeSyncTimerRef = useRef<number | null>(null);
  const videoVolumeSliderDraggingRef = useRef(false);
  const musicVolumeSliderDraggingRef = useRef(false);
  const videoVolumeWriteGuardUntilRef = useRef(0);
  const videoPendingSliderVolumeRef = useRef<number | null>(null);
  const videoGestureFeedbackTimerRef = useRef<number | null>(null);
  const videoLastAudibleVolumeRef = useRef<number>((() => {
    try {
      const saved = Number(localStorage.getItem('vl_web_video_last_audible_volume_v1'));
      if (Number.isFinite(saved) && saved > 0) return Math.max(1, Math.min(100, Math.round(saved)));
    } catch { /* ignore */ }
    return videoPlayerVolume > 0 ? videoPlayerVolume : 20;
  })());
  const videoGestureRef = useRef<{
    startX: number; startY: number; lastX: number; lastY: number;
    left: number; top: number; width: number; height: number; startTime: number; duration: number;
    startVolume: number; startBrightness: number; brightnessReady: boolean; mode: 'seek' | 'brightness' | 'volume' | 'hold' | null;
  } | null>(null);
  const [videoPopupOpen, setVideoPopupOpen] = useState(false);
  const [musicPopupOpen, setMusicPopupOpen] = useState(false);
  const [videoPopupCollapsed, setVideoPopupCollapsed] = useState(false);
  const [musicPopupCollapsed, setMusicPopupCollapsed] = useState(false);
  const videoPopupDragRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0, x: 0, y: 0 });
  const videoPopupRef = useRef<HTMLElement | null>(null);
  const videoPipPlaceholderRef = useRef<Comment | null>(null);
  const [systemPipActive, setSystemPipActive] = useState(false);
  const [musicHideCountdownSec, setMusicHideCountdownSec] = useState<number | null>(null);
  const [videoHideCountdownSec, setVideoHideCountdownSec] = useState<number | null>(null);

  const videoYtHostRef = useRef<HTMLDivElement | null>(null);
  const videoYtPlayerRef = useRef<YTPlayerInstance | null>(null);
  const videoYtReadyRef = useRef(false);
  const videoResumeSnapshotRef = useRef<{ trackId: string; currentTimeSec: number; wasPlaying: boolean } | null>(null);
  const activeVideoTrackRef = useRef(playerState.video.currentTrack);
  const isVideoPlayingRef = useRef(false);
  // Distinguish an assistant/notification pause from a pause initiated by the
  // user through YouTube's own iframe controls.
  const videoPauseRequestedByInterruptRef = useRef(false);

  activeVideoTrackRef.current = playerState.video.currentTrack;
  isVideoPlayingRef.current = playerState.video.isPlaying;

  useEffect(() => {
    const bridge = getBridge();
    if (!bridge) return;
    let listener: { remove: () => Promise<void> } | null = null;
    let cancelled = false;
    void bridge.addListener('videoPipModeChanged', (data) => {
      setSystemPipActive(Boolean(data?.active));
    }).then((handle) => {
      if (cancelled) void handle.remove();
      else listener = handle;
    }).catch(() => {});
    return () => {
      cancelled = true;
      if (listener) void listener.remove();
    };
  }, []);

  useEffect(() => {
    if (systemPipActive) {
      document.body.classList.add('vl-video-pip-mode');
      const section = videoPopupRef.current;
      if (section && section.parentNode && !videoPipPlaceholderRef.current) {
        const placeholder = document.createComment('vl-video-pip-player-origin');
        section.parentNode.insertBefore(placeholder, section);
        videoPipPlaceholderRef.current = placeholder;
        section.classList.add('vl-video-pip-player');
        document.body.appendChild(section);
      }
    } else {
      document.body.classList.remove('vl-video-pip-mode');
      const section = videoPopupRef.current;
      const placeholder = videoPipPlaceholderRef.current;
      if (section) section.classList.remove('vl-video-pip-player');
      if (section && placeholder?.parentNode) {
        placeholder.parentNode.insertBefore(section, placeholder);
        placeholder.remove();
      }
      videoPipPlaceholderRef.current = null;
    }
  }, [systemPipActive, playerState.video.currentTrack?.id]);

  useEffect(() => () => {
    document.body.classList.remove('vl-video-pip-mode');
    const section = videoPopupRef.current;
    const placeholder = videoPipPlaceholderRef.current;
    if (section) section.classList.remove('vl-video-pip-player');
    if (section && placeholder?.parentNode) {
      placeholder.parentNode.insertBefore(section, placeholder);
      placeholder.remove();
    }
    videoPipPlaceholderRef.current = null;
  }, []);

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

  // Ensure default full-screen browser is open whenever Tab Web is shown
  useEffect(() => {
    if (isTabActive && !showMiniBrowser) {
      onOpenMiniBrowser();
    }
  }, [isTabActive, showMiniBrowser, onOpenMiniBrowser]);

  // 10-second auto-hide timer when Music finishes and receives no new command
  useEffect(() => {
    const endedAt = playerState.music.endedAtMs;
    if (!endedAt || !playerState.music.currentTrack || playerState.music.isPlaying || playerState.music.isLoading) {
      setMusicHideCountdownSec(null);
      return;
    }

    const updateCountdown = () => {
      const elapsed = Date.now() - endedAt;
      const remainMs = AUTO_HIDE_AFTER_END_MS - elapsed;
      if (remainMs <= 0) {
        setMusicHideCountdownSec(null);
        stopMusic(true);
        return true;
      }
      setMusicHideCountdownSec(Math.ceil(remainMs / 1000));
      return false;
    };

    if (updateCountdown()) return;
    const interval = window.setInterval(() => {
      if (updateCountdown()) {
        window.clearInterval(interval);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [playerState.music.endedAtMs, playerState.music.currentTrack, playerState.music.isPlaying, playerState.music.isLoading]);

  // 10-second auto-hide timer when Video finishes and receives no new command
  useEffect(() => {
    const endedAt = playerState.video.endedAtMs;
    if (!endedAt || !playerState.video.currentTrack || playerState.video.isPlaying || playerState.video.isLoading) {
      setVideoHideCountdownSec(null);
      return;
    }

    const updateCountdown = () => {
      const elapsed = Date.now() - endedAt;
      const remainMs = AUTO_HIDE_AFTER_END_MS - elapsed;
      if (remainMs <= 0) {
        setVideoHideCountdownSec(null);
        stopVideo(true);
        return true;
      }
      setVideoHideCountdownSec(Math.ceil(remainMs / 1000));
      return false;
    };

    if (updateCountdown()) return;
    const interval = window.setInterval(() => {
      if (updateCountdown()) {
        window.clearInterval(interval);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [playerState.video.endedAtMs, playerState.video.currentTrack, playerState.video.isPlaying, playerState.video.isLoading]);

  // Allow automatic system PiP only while the Web tab itself is visible and
  // its video is actually playing. This avoids showing the wrong app tab in PiP
  // when the user has switched to Orders/Assistant but the video engine persists.
  useEffect(() => {
    nativeSetVideoPictureInPictureEligible(
      Boolean(isTabActive && playerState.activeChannel === 'video' && playerState.video.isPlaying)
    );
    return () => nativeSetVideoPictureInPictureEligible(false);
  }, [isTabActive, playerState.activeChannel, playerState.video.isPlaying]);

  // Back hardware support for video fullscreen in Tab Web (clean exit without black screen)
  useEffect(() => {
    if (!videoFullscreen || !isTabActive) return;
    return registerBackModalHandler('tab-web-video-fullscreen', () => {
      setUnifiedVideoFullscreen(false);
      return true;
    });
  }, [videoFullscreen, isTabActive]);

  // Reset fullscreen safely when leaving Web tab or when video stops
  useEffect(() => {
    setVideoPopupOpen(false);
    setVideoPopupCollapsed(false);
    setUnifiedVideoFullscreen(false);
    videoPopupDragRef.current.x = 0;
    videoPopupDragRef.current.y = 0;
  }, [playerState.video.currentTrack?.id]);
  useEffect(() => {
    setMusicPopupOpen(false);
    setMusicPopupCollapsed(false);
    videoPopupDragRef.current.x = 0;
    videoPopupDragRef.current.y = 0;
  }, [playerState.music.currentTrack?.id]);
  useEffect(() => {
    if (playerState.activeChannel !== 'video') {
      setVideoPopupOpen(false);
      setVideoPopupCollapsed(false);
      setUnifiedVideoFullscreen(false);
    }
    if (playerState.activeChannel !== 'music') {
      setMusicPopupOpen(false);
      setMusicPopupCollapsed(false);
    }
  }, [playerState.activeChannel]);

  const handleVideoPopupPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button,input,a')) return;
    const d = videoPopupDragRef.current;
    d.active = true; d.startX = e.clientX; d.startY = e.clientY; d.originX = d.x; d.originY = d.y;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handleVideoPopupPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = videoPopupDragRef.current;
    if (!d.active || !videoPopupRef.current) return;
    const el = videoPopupRef.current;
    const dx = e.clientX - d.startX; const dy = e.clientY - d.startY;
    const maxX = Math.max(0, (window.innerWidth - el.offsetWidth) / 2 - 8);
    const maxY = Math.max(0, (window.innerHeight - el.offsetHeight) / 2 - 12);
    d.x = Math.max(-maxX, Math.min(maxX, d.originX + dx));
    d.y = Math.max(-maxY, Math.min(maxY, d.originY + dy));
    el.style.transform = `translate(calc(-50% + ${d.x}px), calc(-50% + ${d.y}px))`;
  };
  const handleVideoPopupPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    videoPopupDragRef.current.active = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const handleVideoPopupPointerCancel = () => {
    // A cancelled gesture must not leave the popup in a permanent dragging state.
    videoPopupDragRef.current.active = false;
  };

  useEffect(() => {
    if (!isTabActive || !playerState.video.currentTrack) {
      setUnifiedVideoFullscreen(false);
    }
  }, [isTabActive, playerState.video.currentTrack]);

  const stopVideoYtEngine = () => {
    if (videoYtPlayerRef.current) {
      try {
        videoYtPlayerRef.current.stopVideo();
      } catch {
        // Ignore
      }
      try {
        videoYtPlayerRef.current.destroy();
      } catch {
        // Ignore
      }
      videoYtPlayerRef.current = null;
      videoYtReadyRef.current = false;
    }
    if (videoYtHostRef.current) {
      videoYtHostRef.current.innerHTML = '';
    }
  };

  const syncVideoVolumeToSystem = (value: number) => {
    if (videoSystemVolumeSyncTimerRef.current !== null) window.clearTimeout(videoSystemVolumeSyncTimerRef.current);
    videoSystemVolumeSyncTimerRef.current = window.setTimeout(() => {
      videoSystemVolumeSyncTimerRef.current = null;
      void nativeSetSystemVolume('media', value).then((result) => {
        if (!result.ok) console.warn('[TabWeb][Volume] Không đồng bộ được âm lượng về STREAM_MUSIC.', result.error);
      });
    }, 120);
  };

  const applyVolumeToVideoEngine = (_effectiveMediaVolume: number) => {
    // The in-player volume remains independent from app-wide ducking.
    const player = videoYtPlayerRef.current;
    if (!player || !videoYtReadyRef.current) return;
    // Android STREAM_MUSIC is the single attenuation stage. Keep the
    // YouTube iframe at unity gain so hardware volume is not applied twice.
    const playerVolume = 100;
    try {
      player.setVolume(playerVolume);
      if (videoMutedRef.current || videoPlayerVolume <= 0) {
        player.mute?.();
      } else {
        player.unMute?.();
        if (player.isMuted?.()) {
          player.unMute?.();
          player.setVolume(playerVolume);
        }
      }
    } catch {
      // Retry on the volume synchronization poll after transient iframe states.
    }
  };

  useEffect(() => {
    const bridge = getBridge();
    if (!bridge?.addListener) return;
    let active = true;
    let handle: { remove: () => Promise<void> } | null = null;
    const applyHardwareVolume = (rawValue: unknown) => {
      if (!active) return;
      const raw = Number(rawValue);
      if (!Number.isFinite(raw)) return;
      const next = Math.max(0, Math.min(100, Math.round(raw)));
      if (playerState.activeChannel === 'video' && playerState.video.currentTrack) {
        if (videoVolumeSliderDraggingRef.current || Date.now() < videoVolumeWriteGuardUntilRef.current) return;
        setVideoPlayerVolume(next);
        setVideoMuted(next <= 0);
        videoMutedRef.current = next <= 0;
      } else if (playerState.activeChannel === 'music' && playerState.music.currentTrack) {
        if (musicVolumeSliderDraggingRef.current || Date.now() < videoVolumeWriteGuardUntilRef.current) return;
        audioTaskManager.setUserMediaVolume(next);
      }
      console.info('[TabWeb][Volume] STREAM_MUSIC đồng bộ theo kênh:', playerState.activeChannel, next);
    };
    void nativeGetSystemVolume('media').then((snapshot) => {
      if (snapshot?.ok && typeof snapshot.value === 'number') applyHardwareVolume(snapshot.value);
    });
    void bridge.addListener('systemMediaVolumeChanged', (payload: { value?: number }) => {
      applyHardwareVolume(payload?.value);
    }).then((listener) => {
      if (!active) void listener.remove();
      else handle = listener;
    }).catch((error) => console.warn('[TabWeb][Volume] Không đăng ký được listener.', error));
    return () => {
      active = false;
      if (handle) void handle.remove();
    };
  }, [playerState.activeChannel, playerState.video.currentTrack?.id, playerState.music.currentTrack?.id]);

  useEffect(() => {
    try {
      localStorage.setItem('vl_web_video_volume_v1', String(videoPlayerVolume));
      if (videoPlayerVolume > 0) {
        videoLastAudibleVolumeRef.current = videoPlayerVolume;
        localStorage.setItem('vl_web_video_last_audible_volume_v1', String(videoPlayerVolume));
      }
    } catch { /* ignore */ }
    videoMutedRef.current = videoMuted || videoPlayerVolume <= 0;
    applyVolumeToVideoEngine(audioTaskManager.getEffectiveMediaVolume());
  }, [videoPlayerVolume, videoMuted]);

  function setUnifiedVideoFullscreen(active: boolean): void {
    setVideoFullscreen(active);
    if (active) {
      setVideoFullscreenControlsVisible(true);
      window.requestAnimationFrame(() => revealVideoFullscreenControls());
    } else {
      videoControlsInteractingRef.current = false;
      setVideoFullscreenControlsVisible(true);
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
    }
    void nativeSetMediaFullscreenActive(active);
  }

  const revealVideoFullscreenControls = () => {
    setVideoFullscreenControlsVisible(true);
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
    if (videoFullscreen && !videoNativeQualityMode && !videoControlsInteractingRef.current) {
      videoFullscreenHideTimerRef.current = window.setTimeout(() => {
        // A slider drag or button interaction must never lose its controls midway.
        if (!videoControlsInteractingRef.current) setVideoFullscreenControlsVisible(false);
      }, 5000);
    }
  };

  const beginVideoControlsInteraction = () => {
    videoControlsInteractingRef.current = true;
    setVideoFullscreenControlsVisible(true);
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
  };

  const endVideoControlsInteraction = () => {
    if (!videoControlsInteractingRef.current) return;
    videoControlsInteractingRef.current = false;
    revealVideoFullscreenControls();
  };

  const applyVideoPlaybackRate = (rate: number, reportFailure = false): boolean => {
    const player = videoYtPlayerRef.current;
    const safeRate = Number.isFinite(rate) ? rate : 1;
    const supportedRates = player?.getAvailablePlaybackRates?.() || availableVideoPlaybackRates;
    if (!player || !videoYtReadyRef.current || typeof player.setPlaybackRate !== 'function') {
      if (reportFailure) {
        console.warn('[TabWeb][YouTube] Không thể đổi tốc độ: IFrame API chưa sẵn sàng hoặc không có setPlaybackRate.');
        showFloatingToast({ severity: 'warning', title: 'YouTube chưa đổi được tốc độ', message: 'Trình phát chưa sẵn sàng điều khiển tốc độ. Thử lại sau khi video phát ổn định.' });
      }
      return false;
    }
    if (!supportedRates.includes(safeRate)) {
      if (reportFailure) {
        console.warn('[TabWeb][YouTube] Nguồn không hỗ trợ tốc độ yêu cầu.', { requestedRate: safeRate, supportedRates });
        showFloatingToast({ severity: 'warning', title: 'Nguồn YouTube không hỗ trợ tốc độ này', message: `Các mức nguồn hỗ trợ: ${supportedRates.map((value) => `${value}x`).join(', ') || 'chỉ tốc độ mặc định'}. Có thể mở ⚙ của YouTube để kiểm tra.` });
      }
      return false;
    }
    try {
      player.setPlaybackRate(safeRate);
      setVideoPlaybackRate(safeRate);
      window.setTimeout(() => {
        if (videoYtPlayerRef.current !== player || !videoYtReadyRef.current) return;
        let actualRate: number | undefined;
        try { actualRate = player.getPlaybackRate?.(); } catch { actualRate = undefined; }
        if (typeof actualRate === 'number' && Math.abs(actualRate - safeRate) > 0.01) {
          console.warn('[TabWeb][YouTube] YouTube không áp dụng tốc độ được yêu cầu.', { requestedRate: safeRate, actualRate, supportedRates });
          if (reportFailure) {
            showFloatingToast({ severity: 'warning', title: 'YouTube từ chối đổi tốc độ', message: `Đã yêu cầu ${safeRate}x nhưng nguồn vẫn phát ở ${actualRate}x. Dùng ⚙ → Tốc độ phát của YouTube nếu có.` });
          }
        }
      }, 650);
      return true;
    } catch (error) {
      console.warn('[TabWeb][YouTube] setPlaybackRate thất bại.', error);
      if (reportFailure) {
        showFloatingToast({ severity: 'warning', title: 'Không đổi được tốc độ YouTube', message: 'Nguồn phát hoặc iframe đã từ chối lệnh đổi tốc độ. Hãy thử menu ⚙ của YouTube.' });
      }
      return false;
    }
  };

  const clearVideoLongPress = (restoreRate: boolean) => {
    const hold = videoLongPressRef.current;
    if (!hold) return;
    window.clearTimeout(hold.timer);
    videoLongPressRef.current = null;
    if (restoreRate && hold.activated) applyVideoPlaybackRate(hold.previousRate);
  };

  useEffect(() => {
    if (!videoFullscreen) {
      videoControlsInteractingRef.current = false;
      setVideoFullscreenControlsVisible(true);
      setVideoNativeQualityMode(false);
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
      return;
    }
    revealVideoFullscreenControls();
    return () => {
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
    };
  }, [videoFullscreen, playerState.video.isPlaying, videoNativeQualityMode]);


  useEffect(() => {
    document.documentElement.classList.toggle('vl-video-fullscreen-active', videoFullscreen);
    document.body.classList.toggle('vl-video-fullscreen-active', videoFullscreen);
    if (videoFullscreen) {
      void nativeSetImmersiveVideoMode(true);
      void nativeSetVideoOrientation('landscape');
      void nativeSetMediaFullscreenActive(true);
    } else {
      void nativeSetImmersiveVideoMode(false);
      void nativeSetVideoOrientation('auto');
      void nativeSetMediaFullscreenActive(false);
      void nativeSetVideoScreenBrightness(-1);
    }
    return () => {
      document.documentElement.classList.remove('vl-video-fullscreen-active');
      document.body.classList.remove('vl-video-fullscreen-active');
    };
  }, [videoFullscreen]);

  // Move the fullscreen player out of transformed/overflow-clipped tab containers.
  // Restore it to its exact React-owned position when fullscreen ends.
  const videoFullscreenPlaceholderRef = useRef<Comment | null>(null);
  useEffect(() => {
    const playerNode = videoPopupRef.current;
    if (!playerNode || typeof document === 'undefined') return;
    if (videoFullscreen) {
      if (playerNode.parentNode !== document.body) {
        const placeholder = document.createComment('vl-video-player-home');
        playerNode.parentNode?.insertBefore(placeholder, playerNode);
        videoFullscreenPlaceholderRef.current = placeholder;
        document.body.appendChild(playerNode);
      }
    } else {
      const placeholder = videoFullscreenPlaceholderRef.current;
      if (placeholder?.parentNode) {
        placeholder.parentNode.insertBefore(playerNode, placeholder);
        placeholder.parentNode.removeChild(placeholder);
      }
      videoFullscreenPlaceholderRef.current = null;
    }
    return () => {
      const placeholder = videoFullscreenPlaceholderRef.current;
      if (placeholder?.parentNode && playerNode.parentNode === document.body) {
        placeholder.parentNode.insertBefore(playerNode, placeholder);
        placeholder.parentNode.removeChild(placeholder);
      }
      videoFullscreenPlaceholderRef.current = null;
    };
  }, [videoFullscreen]);

  const handleDownloadCurrentVideo = async () => {
    const url = await nativeGetCurrentEmbeddedVideoUrl();
    if (!url) {
      showFloatingToast({
        severity: 'warning',
        title: 'Không tìm thấy tệp video trực tiếp',
        message: 'Nguồn đang phát có thể là YouTube/iframe hoặc luồng được bảo vệ. Ứng dụng không tải hay vượt bảo vệ các luồng này.',
      });
      return;
    }
    const baseName = (playerState.video.currentTrack?.title || 'video')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
      .slice(0, 80) || 'video';
    const result = await nativeDownloadDirectMediaUrl({ url, fileName: `${baseName}.mp4` });
    showFloatingToast({
      severity: result.started ? 'success' : 'warning',
      title: result.started ? 'Đang tải video' : 'Không thể tải video',
      message: result.started
        ? `Đã gửi ${result.fileName || baseName} tới trình tải xuống Android.`
        : (result.error || 'Chỉ tải được liên kết tệp video trực tiếp được phép.'),
    });
  };

  const openNativeVideoQualityControls = () => {
    if (!videoFullscreen) {
      setUnifiedVideoFullscreen(true);
      setVideoPopupOpen(true);
      setVideoPopupCollapsed(false);
    }
    setVideoNativeQualityMode(true);
    setVideoFullscreenControlsVisible(true);
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
    showFloatingToast({
      severity: 'info',
      title: 'Chất lượng video',
      message: 'Chạm biểu tượng ⚙ của YouTube trong video rồi chọn Chất lượng. YouTube chỉ hiển thị các mức nguồn này hỗ trợ.',
    });
  };

  const handleVideoGestureStart = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    if ((event.target as HTMLElement).closest('button, input, select, label, a')) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setVideoSeekDraft(null);
    setVideoBrightnessDraft(null);
    const gesture = {
      startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY,
      left: rect.left, top: rect.top, width: rect.width, height: rect.height,
      startTime: playerState.video.currentTimeSec, duration: Math.max(1, playerState.video.durationSec || 1),
      startVolume: videoPlayerVolume, startBrightness: 50, brightnessReady: false, mode: null as 'seek' | 'brightness' | 'volume' | 'hold' | null,
    };
    videoGestureRef.current = gesture;
    if (videoFullscreen && !videoNativeQualityMode && event.pointerType !== 'mouse') {
      const hold = { timer: 0, activated: false, previousRate: videoPlaybackRate };
      hold.timer = window.setTimeout(() => {
        if (videoGestureRef.current !== gesture || gesture.mode) return;
        if (!availableVideoPlaybackRates.includes(2)) {
          console.warn('[TabWeb][YouTube] Nhấn giữ không thể bật 2.0x; nguồn không công bố tốc độ 2.0x.', { availableVideoPlaybackRates });
          showFloatingToast({ severity: 'warning', title: 'Nguồn YouTube không hỗ trợ 2.0x', message: `Tốc độ có sẵn: ${availableVideoPlaybackRates.map((rate) => `${rate}x`).join(', ')}. Bạn vẫn có thể dùng menu ⚙ của YouTube nếu nguồn cung cấp thêm lựa chọn.` });
          return;
        }
        const applied = applyVideoPlaybackRate(2, true);
        if (!applied) return;
        hold.activated = true;
        gesture.mode = 'hold';
      }, 450);
      videoLongPressRef.current = hold;
    }
    try { target.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    void nativeGetVideoScreenBrightness().then((brightness) => {
      if (videoGestureRef.current !== gesture || brightness === null) return;
      gesture.startBrightness = brightness;
      gesture.brightnessReady = true;
    });
  };

  const handleVideoGestureMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = videoGestureRef.current;
    if (!gesture) return;
    event.preventDefault();
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.mode && Math.max(Math.abs(dx), Math.abs(dy)) > 12) {
      clearVideoLongPress(false);
      const localStartX = gesture.startX - gesture.left;
      gesture.mode = Math.abs(dx) >= Math.abs(dy) ? 'seek' : (localStartX < gesture.width / 2 ? 'brightness' : 'volume');
    }
    if (gesture.mode === 'seek') {
      const next = Math.max(0, Math.min(gesture.duration, gesture.startTime + (dx / gesture.width) * gesture.duration));
      setVideoSeekDraft(next);
    } else if (gesture.mode === 'brightness' && gesture.brightnessReady) {
      const next = Math.max(1, Math.min(100, gesture.startBrightness - (dy / gesture.height) * 100));
      setVideoBrightnessDraft(Math.round(next));
      void nativeSetVideoScreenBrightness(next);
    } else if (gesture.mode === 'volume') {
      const next = Math.max(0, Math.min(100, Math.round(gesture.startVolume - (dy / gesture.height) * 100)));
      if (next > 0) {
        videoLastAudibleVolumeRef.current = next;
        videoMutedRef.current = false;
        setVideoMuted(false);
      } else {
        videoMutedRef.current = true;
        setVideoMuted(true);
      }
      setVideoPlayerVolume(next);
      syncVideoVolumeToSystem(next);
    }
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
  };

  const handleVideoGestureEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = videoGestureRef.current;
    videoGestureRef.current = null;
    clearVideoLongPress(true);
    if (gesture?.mode === 'seek') {
      const dx = event.clientX - gesture.startX;
      const next = Math.max(0, Math.min(gesture.duration, gesture.startTime + (dx / gesture.width) * gesture.duration));
      setVideoSeekDraft(null);
      seekVideoTo(next);
    } else if (gesture?.mode === 'brightness') {
      setVideoBrightnessDraft((current) => current);
    } else if (gesture && !gesture.mode && videoFullscreen) {
      // A simple tap reveals the fullscreen controls; it must not unexpectedly
      // toggle playback. Play/pause remains an explicit button action.
      revealVideoFullscreenControls();
    }
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (videoGestureFeedbackTimerRef.current !== null) window.clearTimeout(videoGestureFeedbackTimerRef.current);
    if (gesture?.mode === 'seek' || gesture?.mode === 'brightness' || gesture?.mode === 'volume') {
      videoGestureFeedbackTimerRef.current = window.setTimeout(() => {
        setVideoSeekDraft(null);
        setVideoBrightnessDraft(null);
        videoGestureFeedbackTimerRef.current = null;
      }, 900);
    }
    if (videoFullscreen) {
      endVideoControlsInteraction();
      revealVideoFullscreenControls();
    }
  };

  // Mount dedicated Video Player YouTube IFrame engine (completely separate from Music Player)
  useEffect(() => {
    const track = playerState.video.currentTrack;
    if (!track || !track.playableInApp || track.isSearchOnly || !track.youtubeVideoId) {
      stopVideoYtEngine();
      videoResumeSnapshotRef.current = null;
      return;
    }
    // Only the active channel may own the single shared media controller.
    // Re-run this effect on channel changes so interrupt/volume controls never
    // remain attached to a paused player from the previous channel.
    if (playerState.activeChannel !== 'video') {
      stopVideoYtEngine();
      return;
    }
    // Keep the single YouTube iframe and its media controller mounted while
    // another app tab is selected. The parent Web tab is hidden by App.tsx, but
    // tearing this iframe down here stopped background audio and left Android's
    // MediaSession pointing at a player that no longer existed. Reuse the same
    // player when Web becomes visible again; only a track/channel change releases it.
    if (videoResumeSnapshotRef.current?.trackId !== track.id) {
      videoResumeSnapshotRef.current = null;
    }
    const resumeSnapshot = videoResumeSnapshotRef.current;

    let cancelled = false;
    stopVideoYtEngine();

    const controller: MediaPlaybackController = {
      kind: 'movie',
      isPlaying: () => isVideoPlayingRef.current,
      pauseForInterrupt: () => {
        if (videoYtPlayerRef.current && videoYtReadyRef.current) {
          try {
            videoPauseRequestedByInterruptRef.current = true;
            videoYtPlayerRef.current.pauseVideo();
          } catch {
            videoPauseRequestedByInterruptRef.current = false;
          }
        }
      },
      resumeFromInterrupt: () => {
        if (videoYtPlayerRef.current && videoYtReadyRef.current) {
          try {
            videoPauseRequestedByInterruptRef.current = false;
            videoYtPlayerRef.current.playVideo();
          } catch {
            // Ignore
          }
        }
      },
      applyEffectiveVolume: (effectiveVol0To100) => {
        applyVolumeToVideoEngine(effectiveVol0To100);
      },
      stopAndRelease: stopVideoYtEngine,
    };
    audioTaskManager.registerMediaController(controller);

    const mountYt = async () => {
      const YT = await loadYouTubeIframeApi();
      if (cancelled || !videoYtHostRef.current) return;
      if (!YT?.Player) {
        _updateChannelTelemetry('video', {
          isLoading: false,
          isPlaying: false,
          errorMessage: 'Không tải được trình phát YouTube trong ứng dụng. Bấm "Mở trên YouTube" để xem ngay.',
        });
        return;
      }

      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      videoYtHostRef.current.innerHTML = '';
      videoYtHostRef.current.appendChild(mountEl);

      try {
        videoYtPlayerRef.current = new YT.Player(mountEl, {
          videoId: track.youtubeVideoId!,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            mute: 0,
            enablejsapi: 1,
            rel: 0,
            modestbranding: 1,
            // Use YouTube's native controls for quality selection. The IFrame API
            // no longer supports getAvailableQualityLevels/setPlaybackQuality.
            controls: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              videoYtReadyRef.current = true;
              const sourceRates = e.target.getAvailablePlaybackRates?.() || [1];
              const supportedRates = VIDEO_PLAYBACK_RATES.filter((rate) => sourceRates.includes(rate));
              const safeRates = supportedRates.includes(1) ? supportedRates : [1];
              setAvailableVideoPlaybackRates(safeRates);
              console.info('[TabWeb][YouTube] IFrame sẵn sàng; tốc độ nguồn hỗ trợ:', safeRates);
              const initialRate = safeRates.includes(videoPlaybackRate) ? videoPlaybackRate : 1;
              setVideoPlaybackRate(initialRate);
              try { e.target.setPlaybackRate?.(initialRate); } catch { /* Keep source default. */ }
              videoMutedRef.current = videoMuted || videoPlayerVolume <= 0;
              applyVolumeToVideoEngine(audioTaskManager.getEffectiveMediaVolume());
              try {
                const iframe = e.target.getIframe?.();
                if (iframe) {
                  iframe.style.width = '100%';
                  iframe.style.height = '100%';
                  iframe.style.position = 'absolute';
                  iframe.style.inset = '0';
                  iframe.style.border = '0';
                }
              } catch { /* Native controls remain available even if iframe sizing fails. */ }
              try {
                const dur = e.target.getDuration();
                if (Number.isFinite(dur) && dur > 0) {
                  _updateChannelTelemetry('video', { durationSec: dur });
                }
                if (resumeSnapshot && resumeSnapshot.trackId === track.id) {
                  if (resumeSnapshot.currentTimeSec > 0) {
                    e.target.seekTo(resumeSnapshot.currentTimeSec, true);
                  }
                  videoResumeSnapshotRef.current = null;
                  if (resumeSnapshot.wasPlaying) e.target.playVideo();
                  else e.target.pauseVideo();
                } else {
                  e.target.playVideo();
                }
              } catch {
                // Autoplay blocked
              }
            },
            onStateChange: (e) => {
              if (cancelled) return;
              // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
              if (e.data === 1) {
                videoPauseRequestedByInterruptRef.current = false;
                const dur = e.target.getDuration();
                // Keep the shared audio arbiter in sync with the real YouTube
                // player. Assistant/notification interruptions rely on this flag
                // to pause and later resume the currently active media controller.
                audioTaskManager.notifyMediaPlaybackState(true, false);
                _updateChannelTelemetry('video', {
                  isPlaying: true,
                  isLoading: false,
                  durationSec: Number.isFinite(dur) && dur > 0 ? dur : undefined,
                  errorMessage: null,
                  endedAtMs: null,
                });
              } else if (e.data === 3) {
                _updateChannelTelemetry('video', { isLoading: true });
              } else if (e.data === 2) {
                const wasPausedByInterrupt = videoPauseRequestedByInterruptRef.current;
                videoPauseRequestedByInterruptRef.current = false;
                // Pauses from the iframe's own controls are user intent. Do not
                // let the next assistant interruption resume a manually paused video.
                audioTaskManager.notifyMediaPlaybackState(false, !wasPausedByInterrupt);
                _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
              } else if (e.data === 0) {
                audioTaskManager.notifyMediaPlaybackState(false, false);
                const curV = getMediaPlayerState().video;
                if (curV.queue.length > 1 && curV.currentIndex < curV.queue.length - 1) {
                  _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
                  nextVideoTrack();
                } else {
                  markChannelPlaybackEnded('video');
                }
              }
            },
            onPlaybackRateChange: (e) => {
              if (cancelled || !Number.isFinite(e.data)) return;
              setVideoPlaybackRate(e.data);
              console.info('[TabWeb][YouTube] Tốc độ phát thực tế đã đổi:', e.data);
            },
            onError: () => {
              if (cancelled) return;
              audioTaskManager.notifyMediaPlaybackState(false, false);
              _updateChannelTelemetry('video', {
                isPlaying: false,
                isLoading: false,
                errorMessage: 'Video này hạn chế nhúng trực tiếp hoặc cần mạng ổn định. Dùng nút "Mở trên YouTube" để xem ngay.',
              });
            },
          },
        });
      } catch {
        _updateChannelTelemetry('video', {
          isLoading: false,
          isPlaying: false,
          errorMessage: 'Không khởi tạo được trình phát video YouTube.',
        });
      }
    };

    void mountYt();

    return () => {
      cancelled = true;
      // Save position before releasing the iframe. The video surface is rebuilt
      // when the user returns to Web, without restarting from 00:00.
      if (videoYtPlayerRef.current && videoYtReadyRef.current) {
        try {
          const currentTimeSec = videoYtPlayerRef.current.getCurrentTime();
          videoResumeSnapshotRef.current = {
            trackId: track.id,
            currentTimeSec: Number.isFinite(currentTimeSec) && currentTimeSec >= 0 ? currentTimeSec : 0,
            wasPlaying: isVideoPlayingRef.current,
          };
        } catch {
          videoResumeSnapshotRef.current = {
            trackId: track.id,
            currentTimeSec: getMediaPlayerState().video.currentTimeSec || 0,
            wasPlaying: isVideoPlayingRef.current,
          };
        }
      }
      audioTaskManager.unregisterMediaController(controller);
      stopVideoYtEngine();
    };
  }, [playerState.video.currentTrack?.id, playerState.activeChannel]);

  // Keep the mute/volume controls synchronized with YouTube's own iframe controls.
  // The IFrame API exposes isMuted/getVolume but does not expose a reliable audio-track inventory.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const player = videoYtPlayerRef.current;
      if (!player || !videoYtReadyRef.current) return;
      try {
        const mutedNow = Boolean(player.isMuted?.());
        const apiVolume = player.getVolume?.();
        if (mutedNow !== videoMutedRef.current) {
          videoMutedRef.current = mutedNow;
          setVideoMuted(mutedNow);
          if (mutedNow && videoPlayerVolume > 0) {
            videoLastAudibleVolumeRef.current = videoPlayerVolume;
            setVideoPlayerVolume(0);
          } else if (!mutedNow && videoPlayerVolume === 0) {
            setVideoPlayerVolume(Math.max(1, Math.min(100, videoLastAudibleVolumeRef.current || 80)));
          }
        } else if (!mutedNow && Number.isFinite(apiVolume)) {
          const normalized = Math.max(1, Math.min(100, Math.round(apiVolume as number)));
          if (Math.abs(normalized - videoPlayerVolume) >= 2) {
            videoLastAudibleVolumeRef.current = normalized;
            setVideoPlayerVolume(normalized);
          }
        }
      } catch { /* iframe may be transitioning between player states */ }
    }, 500);
    return () => window.clearInterval(timer);
  }, [videoPlayerVolume]);

  // Poll playback position & duration for Video seek bar
  useEffect(() => {
    const timer = window.setInterval(() => {
      const track = activeVideoTrackRef.current;
      if (!track || !videoYtPlayerRef.current || !videoYtReadyRef.current) return;
      try {
        const cur = videoYtPlayerRef.current.getCurrentTime();
        const dur = videoYtPlayerRef.current.getDuration();
        if (Number.isFinite(cur) && cur >= 0) {
          _updateChannelTelemetry('video', {
            currentTimeSec: cur,
            durationSec: Number.isFinite(dur) && dur > 0 ? dur : undefined,
          });
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 450);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe to Video channel commands ONLY
  useEffect(() => {
    return subscribeMediaPlayerCommands((cmd) => {
      if (cmd.target !== 'video') return;
      const track = activeVideoTrackRef.current;

      if (cmd.type === 'stop') {
        stopVideoYtEngine();
        return;
      }

      if (!track || !videoYtPlayerRef.current || !videoYtReadyRef.current) return;
      if (cmd.type === 'play') {
        // A transport/UI play command is an explicit user choice; clear any
        // previous manual-pause latch before the YouTube state callback arrives.
        audioTaskManager.notifyMediaPlaybackState(true, Boolean(cmd.byUser));
        try {
          applyVolumeToVideoEngine(audioTaskManager.getEffectiveMediaVolume());
          videoYtPlayerRef.current.playVideo();
        } catch {
          // Ignore
        }
      } else if (cmd.type === 'pause') {
        // Preserve a user's deliberate pause so assistant/notification
        // interruptions never unexpectedly resume the video afterward.
        audioTaskManager.notifyMediaPlaybackState(false, Boolean(cmd.byUser));
        try {
          videoYtPlayerRef.current.pauseVideo();
          _updateChannelTelemetry('video', { isPlaying: false, isLoading: false });
        } catch {
          // Ignore
        }
      } else if (cmd.type === 'seek') {
        try {
          videoYtPlayerRef.current.seekTo(cmd.seconds, true);
          _updateChannelTelemetry('video', { currentTimeSec: cmd.seconds });
        } catch {
          // Ignore
        }
      }
    });
  }, []);

  const music = playerState.music;
  const video = playerState.video;
  const musicTrack = music.currentTrack;
  const videoTrack = video.currentTrack;
  const hasMultipleMusic = music.queue.length > 1;
  const hasMultipleVideo = video.queue.length > 1;

  return (
    <div className="space-y-4 pb-3">
      {/* ======================== 1. TRÌNH PHÁT NHẠC (CHỈ HIỆN KHI ĐANG PHÁT / ĐƯỢC MỞ) ======================== */}
      {showMediaPlayer && musicTrack && (
        <section
          aria-label="Trình phát nhạc"
          className="app-card p-4 space-y-3.5 border border-sky-300/60"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white flex items-center justify-center shadow-md shrink-0">
                <Music2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold truncate">
                  Trình phát nhạc
                </h3>
                <p className="text-[11px] app-text-muted truncate">
                  {musicTrack.sourceLabel}
                  {isDucked ? ' · Đang giảm âm nhường giọng Trợ lý' : ''}
                  {musicHideCountdownSec !== null ? ` · Tự ẩn sau ${musicHideCountdownSec}s` : ''}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setVideoPopupOpen(false); setVideoPopupCollapsed(false); setMusicPopupOpen(true); setMusicPopupCollapsed(false); }}
                aria-label="Hiện popup nhạc"
                title="Hiện popup nhạc"
                className="btn-glass-secondary min-h-[36px] px-3 text-xs font-bold text-blue-700 dark:text-blue-200 cursor-pointer flex items-center gap-1"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Popup</span>
              </button>
              <button
                type="button"
                onClick={() => stopMusic(true)}
                className="btn-glass-secondary min-h-[36px] px-3 text-xs font-bold text-rose-600 dark:text-rose-300 cursor-pointer flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>Đóng nhạc</span>
              </button>
            </div>
          </div>

          <div className="app-card-muted p-3.5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-2xl overflow-hidden bg-gradient-to-br from-sky-500/30 to-indigo-600/40 border border-white/60 flex items-center justify-center shrink-0 shadow">
                {musicTrack.thumbnailUrl ? (
                  <img
                    src={musicTrack.thumbnailUrl}
                    alt={musicTrack.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music2 className="w-6 h-6 text-sky-600 dark:text-sky-300" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold text-sky-700 dark:text-sky-300 block truncate">
                  {music.isLoading
                    ? 'Đang tải âm thanh...'
                    : music.isPlaying
                      ? 'Đang phát nhạc'
                      : musicHideCountdownSec !== null
                        ? `Đã phát xong · Tự ẩn sau ${musicHideCountdownSec} giây`
                        : 'Đang tạm dừng'}
                </span>
                <p className="text-sm sm:text-base font-extrabold truncate mt-0.5">
                  {musicTrack.title}
                </p>
                <p className="text-xs app-text-muted truncate">
                  {musicTrack.artist || 'Nhạc trực tuyến'}
                </p>
              </div>
            </div>

            {(music.searchNotice || music.errorMessage) && (
              <p className="text-[11px] font-semibold px-3 py-2 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-400/40">
                {music.errorMessage || music.searchNotice}
              </p>
            )}

            {/* Seekable Music Progress Bar */}
            <div>
              <input
                type="range"
                min={0}
                max={music.durationSec ?? 0}
                step={0.5}
                value={
                  music.durationSec
                    ? Math.min(music.currentTimeSec, music.durationSec)
                    : 0
                }
                disabled={!music.durationSec}
                onChange={(e) => seekMusicTo(Number(e.target.value))}
                aria-label="Tua tiến trình bài hát"
                className="h-2 w-full cursor-pointer accent-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
              />
              <div className="mt-1 flex items-center justify-between text-[11px] font-bold tabular-nums app-text-muted">
                <span>{formatMediaClock(music.currentTimeSec)}</span>
                <span>{formatMediaClock(music.durationSec)}</span>
              </div>
            </div>

            {/* Music Transport Buttons: Lùi bài / Tạm dừng - Phát / Qua bài */}
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={!hasMultipleMusic}
                onClick={() => prevMusicTrack()}
                aria-label="Lùi bài"
                className="btn-glass-secondary min-h-[44px] px-3.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <SkipBack className="w-4 h-4" />
                <span>Lùi bài</span>
              </button>

              <button
                type="button"
                onClick={() => toggleMusicPlayPause(true)}
                aria-label={music.isPlaying ? 'Tạm dừng' : 'Phát'}
                className="min-h-[48px] px-5 rounded-full bg-gradient-to-br from-sky-500 to-indigo-600 text-white font-extrabold text-xs flex items-center gap-2 shadow-lg hover:scale-[1.03] active:scale-95 transition-transform cursor-pointer"
              >
                {music.isLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : music.isPlaying ? (
                  <Pause className="w-5 h-5" />
                ) : (
                  <Play className="w-5 h-5" />
                )}
                <span>{music.isPlaying ? 'Tạm dừng' : 'Phát'}</span>
              </button>

              <button
                type="button"
                disabled={!hasMultipleMusic}
                onClick={() => nextMusicTrack()}
                aria-label="Qua bài"
                className="btn-glass-secondary min-h-[44px] px-3.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <span>Qua bài</span>
                <SkipForward className="w-4 h-4" />
              </button>
            </div>

            {/* Volume control */}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  audioTaskManager.setUserMediaVolume(savedVolume > 0 ? 0 : 75)
                }
                aria-label="Bật hoặc tắt tiếng nhạc"
                className="text-sky-600 dark:text-sky-300 cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
              >
                {savedVolume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={savedVolume}
                onPointerDown={() => { musicVolumeSliderDraggingRef.current = true; }}
                onPointerUp={(e) => {
                  musicVolumeSliderDraggingRef.current = false;
                  videoVolumeWriteGuardUntilRef.current = Date.now() + 450;
                  void nativeSetSystemVolume('media', audioTaskManager.getSavedMediaVolume());
                }}
                onPointerCancel={() => { musicVolumeSliderDraggingRef.current = false; }}
                onChange={(e) => {
                  const next = Math.max(0, Math.min(100, Math.round(Number(e.target.value))));
                  audioTaskManager.setUserMediaVolume(next);
                  if (!musicVolumeSliderDraggingRef.current) {
                    videoVolumeWriteGuardUntilRef.current = Date.now() + 350;
                    void nativeSetSystemVolume('media', next);
                  }
                }}
                aria-label="Âm lượng trình phát nhạc"
                className="h-1.5 flex-1 cursor-pointer accent-sky-500"
              />
              <span className="text-xs font-bold tabular-nums w-9 text-right">
                {savedVolume}%
              </span>
            </div>

            {/* External options + Queue */}
            {musicTrack.externalOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/30">
                {musicTrack.externalOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      audioTaskManager.markExternalAppOpened();
                      void openMediaExternalOption(opt);
                    }}
                    className="btn-glass-secondary min-h-[34px] px-2.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}

            {music.queue.length > 1 && (
              <div className="pt-1 border-t border-white/30 space-y-1.5 max-h-36 overflow-y-auto pr-1">
                <p className="text-[11px] font-extrabold app-text-muted uppercase tracking-wider">
                  Danh sách bài hát ({music.queue.length})
                </p>
                {music.queue.map((item, idx) => {
                  const active = idx === music.currentIndex;
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      onClick={() => playMusicTrackList(music.queue, idx)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer ${
                        active
                          ? 'bg-sky-500/20 border border-sky-400/60 font-extrabold'
                          : 'hover:bg-white/30 font-semibold'
                      }`}
                    >
                      <span className="truncate">
                        {idx + 1}. {item.title}
                      </span>
                      <span className="text-[10px] app-text-muted shrink-0">
                        {item.artist}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Video player stays in the Web tab by default. Popup is shown only after the user taps "Popup". */}
      {showMediaPlayer && videoTrack && playerState.activeChannel === 'video' && (
        <>
          {videoPopupOpen && videoPopupCollapsed && (
            <div data-no-tab-swipe="true" className="fixed left-1/2 top-2 z-[120] -translate-x-1/2 flex items-center gap-2 rounded-full border border-white/50 bg-slate-950/85 px-3 py-2 text-white shadow-[0_8px_32px_rgba(0,0,0,.45)] backdrop-blur-2xl">
              <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_10px_#67e8f9]" />
              <span className="max-w-[42vw] truncate text-[11px] font-bold">{videoTrack.title}</span>
              <button type="button" onClick={() => setVideoPopupCollapsed(false)} aria-label="Mở lại popup video" className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-cyan-100"><Headphones className="h-4 w-4" /></button>
              <button type="button" onClick={() => toggleVideoPlayPause(true)} aria-label={video.isPlaying ? 'Tạm dừng video' : 'Phát video'} className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-500 text-white">{video.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}</button>
            </div>
          )}
          <section
            ref={videoPopupRef}
            data-no-tab-swipe="true"
            aria-label={videoPopupOpen ? "Popup trình phát video Liquid Glass" : "Trình phát video trong tab Web"}
            data-vl-video-player="true"
            className={videoFullscreen
              ? 'vl-video-fullscreen-shell fixed inset-0 z-[2147483000] m-0 h-[100dvh] w-[100vw] max-h-[100dvh] max-w-none overflow-hidden rounded-none border-0 bg-black p-0 text-white shadow-none'
              : videoPopupOpen
                ? 'fixed left-1/2 top-1/2 z-[120] w-[min(94vw,760px)] max-h-[96dvh] overflow-y-auto rounded-[30px] border border-cyan-100/35 bg-gradient-to-br from-[#07152f]/96 via-[#142d5d]/94 to-[#31245e]/94 p-2.5 text-white shadow-[0_24px_80px_rgba(3,8,25,.68),inset_0_1px_18px_rgba(255,255,255,.16)] backdrop-blur-3xl'
                : "app-card relative w-full overflow-hidden border border-sky-300/60 p-3 text-slate-900"}
            style={videoPopupOpen && !videoFullscreen
              ? {
                  transform: `translate(calc(-50% + ${videoPopupDragRef.current.x}px), calc(-50% + ${videoPopupDragRef.current.y}px))`,
                  ...(videoPopupCollapsed ? { visibility: 'hidden' as const, width: '2px', height: '2px' } : {}),
                }
              : videoPopupCollapsed ? { visibility: 'hidden' as const, width: '2px', height: '2px' } : undefined}
          >
            <div
              onPointerDown={videoPopupOpen ? handleVideoPopupPointerDown : undefined}
              onPointerMove={videoPopupOpen ? handleVideoPopupPointerMove : undefined}
              onPointerUp={videoPopupOpen ? handleVideoPopupPointerUp : undefined}
              onPointerCancel={videoPopupOpen ? handleVideoPopupPointerCancel : undefined}
              onLostPointerCapture={videoPopupOpen ? handleVideoPopupPointerCancel : undefined}
              className={`flex flex-wrap items-center justify-between gap-2 px-2 pb-2 transition-opacity duration-300 ${videoFullscreen ? `absolute left-2 right-2 top-2 z-30 rounded-xl bg-slate-950/65 backdrop-blur-xl ${videoFullscreenControlsVisible ? 'opacity-100' : 'pointer-events-none -translate-y-3 opacity-0'}` : ''} ${videoPopupOpen ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
            >
              <div className="min-w-0">
                <div className={`truncate text-sm font-black ${videoPopupOpen ? 'text-white' : 'text-slate-900'}`}>🎬 Trình phát video</div>
                <div className={`truncate text-[11px] font-semibold ${videoPopupOpen ? 'text-slate-300' : 'text-slate-700'}`}>{videoTrack.title}</div>
              </div>
              <div className="flex flex-wrap shrink-0 items-center justify-end gap-1.5">
                <button type="button" onClick={() => void handleDownloadCurrentVideo()} aria-label="Tải video nếu nguồn cung cấp tệp trực tiếp" title="Tải video (chỉ nguồn có tệp trực tiếp)" className="btn-glass-secondary flex min-h-[36px] items-center gap-1 px-2.5 text-[11px] font-extrabold text-amber-700">
                  <Download className="h-4 w-4" /><span>Tải video</span>
                </button>
                {videoFullscreen && videoTrack.youtubeVideoId && (
                  <button
                    type="button"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => {
                      if (videoNativeQualityMode) {
                        setVideoNativeQualityMode(false);
                        revealVideoFullscreenControls();
                      } else {
                        openNativeVideoQualityControls();
                      }
                    }}
                    aria-label={videoNativeQualityMode ? "Đóng điều khiển chất lượng YouTube" : "Mở cài đặt chất lượng video của YouTube"}
                    title={videoNativeQualityMode ? "Quay lại điều khiển Vĩ Lương" : "Chọn chất lượng từ trình phát YouTube"}
                    className="flex min-h-[36px] items-center gap-1 rounded-full border border-white/25 bg-slate-900/90 px-3 text-[11px] font-extrabold text-white shadow-lg"
                  >
                    <span>⚙</span><span>{videoNativeQualityMode ? 'Xong' : 'Chất lượng'}</span>
                  </button>
                )}
                <button type="button" onClick={() => {
                  if (!videoPopupOpen) {
                    setMusicPopupOpen(false);
                    setMusicPopupCollapsed(false);
                    setVideoPopupOpen(true);
                    setVideoPopupCollapsed(false);
                  }
                  setUnifiedVideoFullscreen(!videoFullscreen);
                }} aria-label={videoFullscreen ? 'Thoát toàn màn hình video' : 'Toàn màn hình video'} title={videoFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'} className="btn-glass-secondary flex min-h-[36px] items-center gap-1 px-2.5 text-[11px] font-extrabold text-blue-700">
                  {videoFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  <span>{videoFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}</span>
                </button>
                {videoPopupOpen && (
                  <>
                    <button type="button" onClick={async () => { const result = await nativeEnterVideoPictureInPicture(); if (!result.entered) showFloatingToast({ severity: 'warning', title: 'Video nổi', message: result.error || 'Không thể mở video nổi trên thiết bị này.' }); }} aria-label="Phát video nổi trên ứng dụng khác" title="Nổi trên ứng dụng khác" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/65 text-blue-900 shadow-lg"><Maximize2 className="h-4 w-4" /></button>
                    <button type="button" onClick={() => { setUnifiedVideoFullscreen(false); setVideoPopupCollapsed(true); }} aria-label="Thu nhỏ popup video vào viên nang" title="Thu nhỏ vào viên nang" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/65 text-blue-900 shadow-lg"><Headphones className="h-5 w-5" /></button>
                    <button type="button" onClick={() => { setVideoPopupOpen(false); setVideoPopupCollapsed(false); setUnifiedVideoFullscreen(false); }} aria-label="Đóng popup video, tiếp tục phát trong tab" title="Đóng popup (không dừng video)" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/65 text-rose-600 shadow-lg"><X className="h-4 w-4" /></button>
                  </>
                )}
                {!videoPopupOpen && (
                  <button type="button" onClick={() => { setMusicPopupOpen(false); setMusicPopupCollapsed(false); setVideoPopupOpen(true); setVideoPopupCollapsed(false); }} aria-label="Hiện popup video" title="Hiện popup video" className="btn-glass-secondary flex min-h-[36px] items-center gap-1.5 px-3 text-xs font-bold text-blue-700">
                    <Maximize2 className="h-4 w-4" /> Popup
                  </button>
                )}
              </div>
            </div>

            <div
              className={videoFullscreen
                ? 'vl-video-fullscreen-stage absolute inset-0 flex h-full min-h-0 w-full items-center justify-center overflow-hidden rounded-none border-0 bg-black shadow-none'
                : 'relative aspect-video overflow-hidden rounded-[22px] border-2 border-white/90 bg-slate-950 shadow-[inset_0_0_20px_rgba(0,0,0,.6)]'}
            >
              <div
                ref={videoYtHostRef}
                className={videoFullscreen
                  ? 'vl-video-fullscreen-host absolute inset-0 h-full w-full overflow-hidden bg-black'
                  : 'absolute inset-0 h-full w-full overflow-hidden bg-black'}
              />
              {videoFullscreen && (videoSeekDraft !== null || videoBrightnessDraft !== null) && (
                <div className="pointer-events-none absolute left-1/2 top-1/2 z-40 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/25 bg-slate-950/85 px-5 py-3 text-center text-white shadow-2xl backdrop-blur-xl">
                  {videoSeekDraft !== null ? (
                    <>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-white/65">Đang tua</div>
                      <div className="mt-1 text-2xl font-black tabular-nums">{formatMediaClock(videoSeekDraft)}</div>
                      <div className="mt-0.5 text-[10px] text-white/70">Thả tay để chuyển tới vị trí này</div>
                    </>
                  ) : (
                    <>
                      <Sun className="mx-auto h-6 w-6" />
                      <div className="mt-1 text-2xl font-black tabular-nums">{videoBrightnessDraft}%</div>
                      <div className="text-[10px] text-white/70">Độ sáng màn hình</div>
                    </>
                  )}
                </div>
              )}
              <div
                className="absolute inset-0 z-10 touch-none select-none"
                style={{
                  touchAction: videoFullscreen && !videoNativeQualityMode ? 'none' : 'auto',
                  WebkitUserSelect: 'none',
                  // Outside fullscreen, never sit above the cross-origin YouTube iframe:
                  // otherwise native play/pause, settings and iframe gestures are swallowed.
                  pointerEvents: videoFullscreen && !videoNativeQualityMode ? 'auto' : 'none',
                }}
                onClick={() => { if (videoFullscreen && !videoNativeQualityMode) revealVideoFullscreenControls(); }}
                onPointerDown={(event) => {
                  if (videoFullscreen && !videoNativeQualityMode) {
                    beginVideoControlsInteraction();
                  }
                  handleVideoGestureStart(event);
                }}
                onTouchStart={() => {
                  if (videoFullscreen && !videoNativeQualityMode) {
                    revealVideoFullscreenControls();
                    beginVideoControlsInteraction();
                  }
                }}
                onTouchEnd={() => {
                  if (videoFullscreen && !videoNativeQualityMode) {
                    endVideoControlsInteraction();
                    revealVideoFullscreenControls();
                  }
                }}
                onPointerMove={(event) => {
                  if (videoFullscreen && !videoNativeQualityMode) revealVideoFullscreenControls();
                  handleVideoGestureMove(event);
                }}
                onPointerUp={handleVideoGestureEnd}
                onPointerCancel={() => {
                  videoGestureRef.current = null;
                  clearVideoLongPress(true);
                  setVideoSeekDraft(null);
                  setVideoBrightnessDraft(null);
                  endVideoControlsInteraction();
                }}
                onLostPointerCapture={() => {
                  videoGestureRef.current = null;
                  clearVideoLongPress(true);
                  setVideoSeekDraft(null);
                  setVideoBrightnessDraft(null);
                  endVideoControlsInteraction();
                }}
                aria-label={videoNativeQualityMode ? undefined : "Vuốt ngang để tua, vuốt dọc bên trái để chỉnh sáng, bên phải để chỉnh âm lượng"}
              />
              {videoFullscreen && videoNativeQualityMode && (
                <div className="pointer-events-none absolute left-1/2 top-20 z-40 -translate-x-1/2 rounded-full border border-white/20 bg-black/75 px-4 py-2 text-center text-xs font-bold text-white shadow-xl backdrop-blur-xl">
                  Chọn ⚙ trong trình phát YouTube → Chất lượng
                </div>
              )}
              {!video.isPlaying && !video.isLoading && (
                <button type="button" onClick={() => toggleVideoPlayPause(true)} aria-label="Phát video" className="absolute left-1/2 top-1/2 flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-4 border-white/80 bg-white/55 text-blue-700 shadow-[0_0_30px_rgba(255,255,255,.8)] backdrop-blur-xl"><Play className="ml-1 h-10 w-10 fill-current" /></button>
              )}
              <div className={`absolute bottom-2 right-2 z-20 flex gap-1.5 transition-opacity duration-300 ${videoFullscreen ? (videoFullscreenControlsVisible && !videoNativeQualityMode ? 'opacity-100' : 'pointer-events-none opacity-0') : ''}`}>
                <span className="rounded-full border border-white/50 bg-slate-900/60 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xl">{videoTrack.sourceLabel || 'Video'}</span>
                <span className="rounded-full border border-white/50 bg-slate-900/60 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-xl">{formatMediaClock(video.durationSec)}</span>
              </div>
            </div>

            <div className={videoFullscreen ? `absolute bottom-0 left-0 right-0 z-30 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3 pb-3 pt-12 transition-opacity duration-300 ${videoFullscreenControlsVisible && !videoNativeQualityMode ? 'opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}` : ''}>
              <div
                onPointerDown={() => { if (videoFullscreen) beginVideoControlsInteraction(); }}
                onPointerUp={endVideoControlsInteraction}
                onPointerCancel={endVideoControlsInteraction}
                onLostPointerCapture={endVideoControlsInteraction}
                onTouchStart={() => { if (videoFullscreen) beginVideoControlsInteraction(); }}
                onTouchEnd={endVideoControlsInteraction}
              >
            <div className="px-2 pt-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-[13px] font-black ${videoPopupOpen ? 'text-white' : 'text-slate-900'}`}>{videoTrack.title}</div>
                  <div className={`truncate text-[11px] ${videoPopupOpen ? 'text-slate-300' : 'text-slate-700'}`}>{videoTrack.artist || videoTrack.sourceLabel || 'Video'}</div>
                </div>

              </div>
              {video.errorMessage && <p className="mt-1 text-[10px] font-semibold text-rose-700">{video.errorMessage}</p>}
              <input type="range" min={0} max={video.durationSec ?? 0} step={0.5} value={video.durationSec ? Math.min(videoSeekDraft ?? video.currentTimeSec, video.durationSec) : 0} disabled={!video.durationSec} onPointerDown={(e) => { e.stopPropagation(); beginVideoControlsInteraction(); setVideoSeekDraft(video.currentTimeSec); }} onTouchStart={(e) => e.stopPropagation()} onChange={(e) => { const next = Number(e.target.value); setVideoSeekDraft(next); seekVideoTo(next); }} onPointerUp={(e) => { e.stopPropagation(); setVideoSeekDraft(null); endVideoControlsInteraction(); }} onPointerCancel={() => { setVideoSeekDraft(null); endVideoControlsInteraction(); }} onBlur={() => { setVideoSeekDraft(null); endVideoControlsInteraction(); }} aria-label="Tua video" className="mt-2 h-2 w-full cursor-pointer accent-fuchsia-500" />
              <div className={`flex items-center justify-between gap-2 text-[11px] font-bold tabular-nums ${videoPopupOpen ? 'text-slate-200' : 'text-slate-800'}`}>
                <span>{formatMediaClock(video.currentTimeSec)} / {formatMediaClock(video.durationSec)}</span>
                <div className="flex items-center gap-1.5 text-[10px]">
                  {videoFullscreen && (
                    <label className="flex items-center gap-1 rounded-full border border-white/25 bg-slate-950/75 px-2 py-1 text-[10px] font-bold text-white">
                      <span>Tốc độ</span>
                      <select value={videoPlaybackRate} onPointerDown={(event) => event.stopPropagation()} onChange={(event) => applyVideoPlaybackRate(Number(event.target.value))} aria-label="Tốc độ phát video" className="max-w-[76px] bg-transparent text-white outline-none">
                        {availableVideoPlaybackRates.map((rate) => <option key={rate} value={rate} className="bg-slate-900 text-white">{rate.toFixed(2).replace(/0$/, '')}x</option>)}
                      </select>
                    </label>
                  )}
                  <button type="button" onClick={() => {
                    const nextMuted = !(videoMuted || videoPlayerVolume <= 0);
                    if (nextMuted) {
                      if (videoPlayerVolume > 0) videoLastAudibleVolumeRef.current = videoPlayerVolume;
                      videoMutedRef.current = true;
                      setVideoMuted(true);
                      setVideoPlayerVolume(0);
                    } else {
                      const restored = Math.max(1, videoLastAudibleVolumeRef.current || 80);
                      videoMutedRef.current = false;
                      setVideoMuted(false);
                      setVideoPlayerVolume(restored);
                    }
                  }} onPointerDown={(event) => event.stopPropagation()} aria-label={videoMuted || videoPlayerVolume <= 0 ? "Bật tiếng video" : "Tắt tiếng video"} title={videoMuted || videoPlayerVolume <= 0 ? "Bật tiếng" : "Tắt tiếng"} className="rounded-full p-1 text-white">{videoMuted || videoPlayerVolume <= 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
                  <input type="range" min={0} max={100} step={1} value={Math.max(0, Math.min(100, videoPlayerVolume))} onPointerDown={(event) => { event.stopPropagation(); videoVolumeSliderDraggingRef.current = true; videoPendingSliderVolumeRef.current = videoPlayerVolume; beginVideoControlsInteraction(); }} onPointerUp={(event) => { event.stopPropagation(); videoVolumeSliderDraggingRef.current = false; const finalValue = videoPendingSliderVolumeRef.current; videoPendingSliderVolumeRef.current = null; if (finalValue !== null) { videoVolumeWriteGuardUntilRef.current = Date.now() + 450; syncVideoVolumeToSystem(finalValue); } endVideoControlsInteraction(); }} onPointerCancel={(event) => { event.stopPropagation(); videoVolumeSliderDraggingRef.current = false; videoPendingSliderVolumeRef.current = null; endVideoControlsInteraction(); }} onTouchStart={(event) => { event.stopPropagation(); videoVolumeSliderDraggingRef.current = true; videoPendingSliderVolumeRef.current = videoPlayerVolume; beginVideoControlsInteraction(); }} onTouchEnd={(event) => { event.stopPropagation(); videoVolumeSliderDraggingRef.current = false; const finalValue = videoPendingSliderVolumeRef.current; videoPendingSliderVolumeRef.current = null; if (finalValue !== null) { videoVolumeWriteGuardUntilRef.current = Date.now() + 450; syncVideoVolumeToSystem(finalValue); } endVideoControlsInteraction(); }} onChange={(event) => {
                    const next = Math.max(0, Math.min(100, Math.round(Number(event.target.value))));
                    videoPendingSliderVolumeRef.current = next;
                    if (next > 0) { videoLastAudibleVolumeRef.current = next; videoMutedRef.current = false; setVideoMuted(false); }
                    else { videoMutedRef.current = true; setVideoMuted(true); }
                    setVideoPlayerVolume(next);
                    if (!videoVolumeSliderDraggingRef.current) { videoVolumeWriteGuardUntilRef.current = Date.now() + 350; syncVideoVolumeToSystem(next); }
                  }} aria-label="Âm lượng riêng của video" className="w-24 accent-sky-400" />
                  {videoPlayerVolume}%
                </div>
              </div>
              {videoFullscreen && <div className={`mt-1 text-center text-[9px] font-semibold ${videoPopupOpen ? 'text-slate-300' : 'text-slate-600'}`}>Chạm: hiện điều khiển · Vuốt ngang: tua · Vuốt dọc trái: độ sáng · Vuốt dọc phải: âm lượng · Nhấn giữ 450 ms: 2.0x (nếu nguồn hỗ trợ)</div>}
            </div>


            <div className="mt-1 flex items-center justify-center gap-3 border-t border-white/60 pt-2">
              <button type="button" disabled={!hasMultipleVideo} onClick={() => prevVideoTrack()} aria-label="Video trước" className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/90 bg-white/65 text-blue-950 shadow-lg disabled:opacity-40"><SkipBack className="h-5 w-5" /></button>
              <button type="button" onClick={() => toggleVideoPlayPause(true)} aria-label={video.isPlaying ? 'Tạm dừng video' : 'Phát video'} className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-blue-400 to-blue-700 text-white shadow-[0_5px_22px_rgba(30,100,240,.5)]">{video.isLoading ? <Loader2 className="h-6 w-6 animate-spin" /> : video.isPlaying ? <Pause className="h-6 w-6" /> : <Play className="ml-1 h-6 w-6 fill-current" />}</button>
              <button type="button" disabled={!hasMultipleVideo} onClick={() => nextVideoTrack()} aria-label="Video tiếp theo" className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/90 bg-white/65 text-blue-950 shadow-lg disabled:opacity-40"><SkipForward className="h-5 w-5" /></button>
            </div>
            {!videoFullscreen && <div className="flex justify-center pt-2"><button type="button" onClick={() => void openChannelInExternal('video', 'youtube')} className="rounded-full border border-cyan-100/30 bg-white/10 px-3 py-1.5 text-[10px] font-bold text-white shadow-lg backdrop-blur-xl"><ExternalLink className="mr-1 inline h-3 w-3" />Mở trên YouTube</button></div>}
              </div>
            </div>
          </section>
        </>
      )}

      {/* Music popup is opt-in; closing/collapsing it never stops the music engine. */}
      {showMediaPlayer && musicTrack && playerState.activeChannel === 'music' && musicPopupOpen && (
        musicPopupCollapsed ? (
          <div data-no-tab-swipe="true" className="fixed left-1/2 top-2 z-[120] -translate-x-1/2 flex items-center gap-2 rounded-full border border-white/50 bg-slate-950/85 px-3 py-2 text-white shadow-[0_8px_32px_rgba(0,0,0,.45)] backdrop-blur-2xl">
            <span className="h-2 w-2 rounded-full bg-fuchsia-300 shadow-[0_0_10px_#e879f9]" />
            <span className="max-w-[42vw] truncate text-[11px] font-bold">{musicTrack.title}</span>
            <button type="button" onClick={() => setMusicPopupCollapsed(false)} aria-label="Mở lại popup nhạc" className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 text-cyan-100"><Headphones className="h-4 w-4" /></button>
            <button type="button" onClick={() => toggleMusicPlayPause(true)} aria-label={music.isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc'} className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-500 text-white">{music.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}</button>
          </div>
        ) : (
          <section ref={videoPopupRef} data-no-tab-swipe="true" style={{ transform: `translate(calc(-50% + ${videoPopupDragRef.current.x}px), calc(-50% + ${videoPopupDragRef.current.y}px))` }} className="fixed left-1/2 top-1/2 z-[120] w-[min(94vw,760px)] max-h-[92dvh] overflow-y-auto rounded-[30px] border-[3px] border-white/70 bg-gradient-to-br from-[#f3f8ff]/95 via-[#c9dcff]/90 to-[#8eaef0]/95 p-2.5 text-slate-900 shadow-[0_24px_80px_rgba(0,0,0,.5),inset_0_2px_14px_rgba(255,255,255,.95)] backdrop-blur-3xl">
            <div onPointerDown={handleVideoPopupPointerDown} onPointerMove={handleVideoPopupPointerMove} onPointerUp={handleVideoPopupPointerUp} onPointerCancel={handleVideoPopupPointerCancel} onLostPointerCapture={handleVideoPopupPointerCancel} className="flex cursor-grab touch-none items-center justify-between gap-2 px-2 pb-2 active:cursor-grabbing">
              <div className="min-w-0"><div className="text-sm font-black text-slate-900">🎵 Nhạc xưởng giày da</div><div className="truncate text-[11px] font-semibold text-slate-700">{musicTrack.title}</div></div>
              <div className="flex shrink-0 gap-1.5"><button type="button" onClick={() => setMusicPopupCollapsed(true)} aria-label="Thu nhỏ popup nhạc vào viên nang" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/65 text-blue-900 shadow-lg"><Headphones className="h-5 w-5" /></button><button type="button" onClick={() => { setMusicPopupOpen(false); setMusicPopupCollapsed(false); }} aria-label="Đóng popup, tiếp tục phát nhạc trong tab" title="Đóng popup (không dừng nhạc)" className="flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/65 text-rose-600 shadow-lg"><X className="h-4 w-4" /></button></div>
            </div>
            <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-[22px] border-2 border-white/90 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 shadow-inner">
              {musicTrack.thumbnailUrl ? <img src={musicTrack.thumbnailUrl} alt={musicTrack.title} className="absolute inset-0 h-full w-full object-cover opacity-80" /> : <Music2 className="h-24 w-24 text-cyan-200" />}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-slate-950/20" />
              <div className="absolute left-3 top-3 rounded-full border border-white/50 bg-slate-900/55 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-xl">♫ {formatMediaClock(music.currentTimeSec)} · {musicTrack.title}</div>
              <div className="absolute bottom-3 left-3 right-3 h-8 overflow-hidden rounded-full opacity-90" style={{background:'linear-gradient(90deg,#06b6d4,#3b82f6,#d946ef,#f59e0b)', maskImage:'linear-gradient(transparent,black,transparent)'}} />
              <button type="button" onClick={() => toggleMusicPlayPause(true)} aria-label={music.isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc'} className="relative z-10 flex h-20 w-20 items-center justify-center rounded-full border-4 border-white/85 bg-white/55 text-blue-700 shadow-[0_0_32px_rgba(255,255,255,.7)] backdrop-blur-xl">{music.isPlaying ? <Pause className="h-10 w-10" /> : <Play className="ml-1 h-10 w-10 fill-current" />}</button>
            </div>
            <div className="px-2 pt-2"><div className="truncate text-[13px] font-black text-slate-900">{musicTrack.title}</div><div className="truncate text-[11px] text-slate-700">{musicTrack.artist || musicTrack.sourceLabel || 'VĨ LƯƠNG BUSINESS'}</div><input type="range" min={0} max={music.durationSec ?? 0} step={0.5} value={music.durationSec ? Math.min(music.currentTimeSec, music.durationSec) : 0} disabled={!music.durationSec} onChange={(e) => seekMusicTo(Number(e.target.value))} aria-label="Tua nhạc" className="mt-2 h-2 w-full cursor-pointer accent-fuchsia-500" /><div className="flex justify-end text-[11px] font-bold tabular-nums text-slate-800">{formatMediaClock(music.currentTimeSec)} / {formatMediaClock(music.durationSec)}</div></div>
            <div className="mt-1 flex items-center justify-center gap-3 border-t border-white/60 pt-2"><button type="button" disabled={music.queue.length < 2} onClick={() => prevMusicTrack()} aria-label="Bài trước" className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/90 bg-white/65 text-blue-950 shadow-lg disabled:opacity-40"><SkipBack className="h-5 w-5" /></button><button type="button" onClick={() => toggleMusicPlayPause(true)} aria-label={music.isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc'} className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-blue-400 to-blue-700 text-white shadow-xl">{music.isPlaying ? <Pause className="h-6 w-6" /> : <Play className="ml-1 h-6 w-6 fill-current" />}</button><button type="button" disabled={music.queue.length < 2} onClick={() => nextMusicTrack()} aria-label="Bài tiếp theo" className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-white/90 bg-white/65 text-blue-950 shadow-lg disabled:opacity-40"><SkipForward className="h-5 w-5" /></button></div>
          </section>
        )
      )}

      {/* ======================== 3. BẢN ĐỒ TÌM ĐƯỜNG GOOGLE MAPS VỚI GPS THỰC ======================== */}
      {activeEmbed && (
        <div
          className={`app-card overflow-hidden flex flex-col transition-all duration-300 ${
            activeEmbed.expanded ? 'min-h-[calc(100dvh-160px)]' : 'min-h-[320px]'
          }`}
        >
          <div className="px-4 py-2.5 border-b border-white/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Icon3D
                name={activeEmbed.type === 'youtube' ? 'music' : 'address'}
                size={28}
              />
              <div className="min-w-0">
                <span className="text-xs sm:text-sm font-extrabold truncate block">
                  {activeEmbed.title}
                </span>
                {activeEmbed.gpsStatusNote && (
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 truncate">
                    <Navigation className="w-3 h-3 shrink-0" />
                    <span>{activeEmbed.gpsStatusNote}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  openDeepLink(
                    activeEmbed.deepLinkUrl || activeEmbed.externalUrl,
                    activeEmbed.externalUrl
                  )
                }
                className="btn-glass-3d min-h-[34px] px-3 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {activeEmbed.type === 'youtube'
                    ? 'Mở bằng app YouTube'
                    : 'Mở app Google Maps'}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onSetActiveEmbed((prev) =>
                    prev ? { ...prev, expanded: !prev.expanded } : null
                  )
                }
                className="btn-glass-secondary min-h-[34px] px-2.5 text-[11px] font-bold cursor-pointer"
              >
                {activeEmbed.expanded ? 'Thu gọn' : 'Toàn màn hình'}
              </button>
              <button
                type="button"
                onClick={() => onSetActiveEmbed(null)}
                aria-label="Đóng khung xem"
                className="btn-glass-secondary min-h-[34px] px-2.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Đóng</span>
              </button>
            </div>
          </div>

          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
            {activeEmbed.type !== 'youtube' && (
              <iframe
                title={activeEmbed.title}
                src={activeEmbed.embedUrl}
                allow="autoplay; encrypted-media; geolocation; picture-in-picture"
                allowFullScreen
                className={`w-full border-0 bg-white ${
                  activeEmbed.placeCards
                    ? 'h-64 sm:h-72 shrink-0'
                    : activeEmbed.expanded
                      ? 'flex-1 min-h-[60vh]'
                      : 'h-64'
                }`}
              />
            )}

            {activeEmbed.placeCards && activeEmbed.placeCards.length > 0 && (
              <div className="p-3 space-y-2.5 overflow-y-auto">
                {activeEmbed.placeCards.map((place, idx) => (
                  <div
                    key={idx}
                    className="app-card-muted p-3 flex flex-col sm:flex-row gap-3"
                  >
                    <img
                      src={place.image}
                      alt={place.name}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-full sm:w-24 h-28 sm:h-24 rounded-2xl object-cover shrink-0 border border-white/70"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="text-sm font-extrabold truncate">{place.name}</p>
                      <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        {place.status}
                      </p>
                      <p className="text-xs app-text-muted truncate">{place.address}</p>

                      <div className="flex flex-wrap gap-1.5 pt-1.5">
                        <a
                          href={`https://www.google.com/search?q=${encodeURIComponent(`menu ${place.name}`)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold"
                        >
                          Menu
                        </a>
                        {place.phone && (
                          <button
                            type="button"
                            onClick={() =>
                              openDeepLink(`tel:${place.phone}`, `tel:${place.phone}`)
                            }
                            className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                          >
                            Gọi
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const lat = activeEmbed.gpsCoords?.lat ?? 10.7626;
                            const lon = activeEmbed.gpsCoords?.lon ?? 106.6022;
                            const pad = 0.035;
                            const dirUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${(lon - pad).toFixed(4)}%2C${(lat - pad).toFixed(4)}%2C${(lon + pad).toFixed(4)}%2C${(lat + pad).toFixed(4)}&layer=mapnik&marker=${lat.toFixed(4)}%2C${lon.toFixed(4)}`;
                            onSetActiveEmbed({
                              type: 'maps_directions',
                              title: `Chỉ đường tới ${place.name}`,
                              embedUrl: dirUrl,
                              externalUrl: `https://www.google.com/maps/dir/?api=1&${
                                activeEmbed.gpsCoords
                                  ? `origin=${activeEmbed.gpsCoords.lat},${activeEmbed.gpsCoords.lon}&`
                                  : ''
                              }destination=${encodeURIComponent(place.directionsQuery)}`,
                              deepLinkUrl: `comgooglemaps://?daddr=${encodeURIComponent(place.directionsQuery)}`,
                              expanded: true,
                              gpsCoords: activeEmbed.gpsCoords,
                              gpsStatusNote: activeEmbed.gpsStatusNote,
                            });
                          }}
                          className="btn-glass-3d min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                        >
                          Đường đi
                        </button>
                        {place.website && (
                          <a
                            href={place.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold"
                          >
                            Trang web
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (navigator.share) {
                              navigator
                                .share({
                                  title: place.name,
                                  text: `${place.name} - ${place.address}`,
                                  url: place.website || activeEmbed.externalUrl,
                                })
                                .catch(() => {});
                            } else {
                              openDeepLink('zalo://', 'https://zalo.me/');
                            }
                          }}
                          className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                        >
                          Chia sẻ
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================== 4. TRÌNH DUYỆT WEB TOÀN MÀN HÌNH (MẶC ĐỊNH) ======================== */}
      <AssistantMiniBrowser
        ref={miniBrowserRef}
        open={showMiniBrowser}
        isTabActive={isTabActive}
        fullScreenMode
        bottomNavHidden={bottomNavHidden}
        onContentScroll={onUserScroll}
        onClose={onCloseMiniBrowser}
        onStatusToast={(msg) =>
          showFloatingToast({
            severity: 'info',
            title: 'Trình duyệt Web',
            message: msg,
          })
        }
      />
    </div>
  );
};
