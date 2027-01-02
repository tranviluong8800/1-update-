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
  MonitorPlay,
  Music2,
  Navigation,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sun,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AssistantPlaceCard } from '../types/app';
import { audioTaskManager } from '../services/audioTaskManager';
import {
  setMediaViewMode,
  getMediaPlayerState,
  MediaPlayerState,
  openChannelInExternal,
  playMusicTrackList,
  playVideoTrackList,
  appendVideoQueue,
  nextVideoTrack,
  prevMusicTrack,
  prevVideoTrack,
  nextMusicTrack,
  seekMusicTo,
  seekVideoTo,
  stopMusic,
  stopVideo,
  pauseVideo,
  subscribeMediaPlayerState,
  toggleMusicPlayPause,
  toggleVideoPlayPause,
  setMediaFullscreenOwner,
} from '../services/mediaPlayerStore';
import { openMediaExternalOption, searchYouTubeRelatedPage } from '../services/mediaSearchService';
import { bestAvailableYouTubeQuality, loadMediaQualityPreference, MediaQualityMode, qualityLabel, saveMediaQualityPreference, VIDEO_QUALITY_OPTIONS, youtubeQualityForMode } from '../services/mediaQuality';
import { showFloatingToast } from '../services/toastBus';
import { openDeepLink } from '../utils/assistantEngine';
import { registerBackModalHandler } from '../utils/backNavigation';
import {
  getBridge,
  nativeEnterVideoPictureInPicture,
  nativeShowVideoOverlay,
  nativeSetVideoPictureInPictureEligible,
  nativeDownloadDirectMediaUrl,
  nativeGetCurrentEmbeddedVideoUrl,
  nativeGetVideoScreenBrightness,
  nativeSetVideoScreenBrightness,
  nativeGetVideoTracks,
  nativeSetVideoTrack,
  nativeCaptureVideoFrame,
  nativeSetVideoSubtitleStyle,
  nativeSetVideoResizeMode,
  nativeSetVideoDecoderMode,
  nativeSetVideoSurfaceBounds,
  nativeSetYouTubeSurfaceBounds,
  nextNativeVideoSurfaceLayoutGeneration,
  nativeSetWebViewMediaPlaybackActive,
  nativeUpdateMediaSession,
  nativeControlMusicPlayback,
  nativeOpenExternalUrl,
  nativeGetCurrentGps,
  nativeIsGpsEnabled,
  nativeConsumePendingLocalVideo,
  nativePickLocalVideoFromStorage,
  isNativeAndroid,
} from '../utils/capacitorBridge';
import {
  AssistantMiniBrowser,
  AssistantMiniBrowserHandle,
} from './AssistantMiniBrowser';
import { Icon3D } from './Icon3D';
import { VideoPlayerSurface } from './VideoPlayerSurface';
import { formatMediaClock } from './LiquidMediaPlayer';
import { useVideoPlayerEngine } from './useVideoPlayerEngine';
import { OsmMapModal } from './OsmMapModal';
import { getRelatedVideoWindow, RELATED_VIDEO_ROW_HEIGHT, RELATED_VIDEO_ROW_PITCH } from '../utils/relatedVideoWindow';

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
  onHideMediaPlayer?: () => void;
  miniBrowserRef: React.RefObject<AssistantMiniBrowserHandle | null>;
  activeEmbed: ActiveEmbedState | null;
  onSetActiveEmbed: React.Dispatch<React.SetStateAction<ActiveEmbedState | null>>;
  showMediaPlayer?: boolean;
  bottomNavHidden?: boolean;
  assistantMovieSessionActive?: boolean;
  assistantMovieSessionRevision?: number;
  assistantMediaSafeMode?: boolean;
  standalonePlayerMode?: boolean;
  onCloseStandalonePlayer?: () => void;
  onUserScroll?: (event?: React.UIEvent<HTMLElement>) => void;
  onContentSwipe?: (direction: 'up' | 'down') => void;
  onBrowserFullScreenChange?: (enabled: boolean) => void;
}

const AUTO_HIDE_AFTER_END_MS = 10_000;
// Related videos stay unlimited in the playback queue, but only a viewport-sized window is mounted.
const VIDEO_PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2] as const;
type VideoDisplayMode = 'fit' | 'fill' | 'stretch' | 'original' | 'ratio16' | 'ratio4';

const readVideoPlayerFlag = (key: string, fallback: boolean): boolean => {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved === 'true';
  } catch { return fallback; }
};

export const TabWeb: React.FC<TabWebProps> = ({
  isTabActive,
  showMiniBrowser,
  onOpenMiniBrowser,
  onCloseMiniBrowser,
  onHideMediaPlayer,
  miniBrowserRef,
  activeEmbed,
  onSetActiveEmbed,
  showMediaPlayer = true,
  bottomNavHidden = false,
  assistantMovieSessionActive = false,
  assistantMovieSessionRevision = 0,
  assistantMediaSafeMode = false,
  standalonePlayerMode = false,
  onCloseStandalonePlayer,
  onUserScroll,
  onContentSwipe,
  onBrowserFullScreenChange,
}) => {
  const [playerState, setPlayerState] = useState<MediaPlayerState>(() =>
    getMediaPlayerState()
  );
  const gpsSyncAttemptedRef = useRef(false);

  const [savedVolume, setSavedVolume] = useState<number>(() =>
    audioTaskManager.getSavedMediaVolume()
  );
  const [isDucked, setIsDucked] = useState<boolean>(() =>
    audioTaskManager.isDucked()
  );
  const [videoFullscreen, setVideoFullscreen] = useState(false);
  const preserveFullscreenOnTrackChangeRef = useRef(false);
  const [videoFullscreenControlsVisible, setVideoFullscreenControlsVisible] = useState(true);
  const [videoControlsInteracting, setVideoControlsInteracting] = useState(false);
  const [videoControlsActivityVersion, setVideoControlsActivityVersion] = useState(0);
  const [videoQuality, setVideoQuality] = useState<MediaQualityMode>(() => loadMediaQualityPreference('video'));
  const [videoDisplayMode, setVideoDisplayMode] = useState<VideoDisplayMode>(() => {
    try {
      const saved = localStorage.getItem('vl_video_display_mode');
      return saved === 'fit' || saved === 'stretch' || saved === 'original' || saved === 'fill' ? saved : 'fill';
    } catch { return 'fill'; }
  });
  const [videoRatioMenuOpen, setVideoRatioMenuOpen] = useState(false);
  const [videoRateMenuOpen, setVideoRateMenuOpen] = useState(false);
  const [videoQualityMenuOpen, setVideoQualityMenuOpen] = useState(false);
  const [videoSettingsOpen, setVideoSettingsOpen] = useState(false);
  const [videoAutoHideEnabled, setVideoAutoHideEnabled] = useState(() => readVideoPlayerFlag('vl_video_auto_hide_controls', true));
  const [videoGesturesEnabled, setVideoGesturesEnabled] = useState(() => readVideoPlayerFlag('vl_video_gestures_enabled', true));
  const [videoRepeatEnabled, setVideoRepeatEnabled] = useState(() => readVideoPlayerFlag('vl_video_repeat_enabled', false));
  const [videoAutoNextEnabled, setVideoAutoNextEnabled] = useState(() => readVideoPlayerFlag('vl_video_auto_next_enabled', true));
  const [videoSeekStep, setVideoSeekStep] = useState<number>(() => { try { const value = Number(localStorage.getItem('vl_video_seek_step')); return [5, 10, 30].includes(value) ? value : 10; } catch { return 10; } });
  const [videoRememberPositionEnabled, setVideoRememberPositionEnabled] = useState(() => readVideoPlayerFlag('vl_video_remember_position', true));
  const [videoDoubleTapEnabled, setVideoDoubleTapEnabled] = useState(() => readVideoPlayerFlag('vl_video_double_tap', true));
  const [videoTouchLocked, setVideoTouchLocked] = useState(false);
  const [videoLockLandscape, setVideoLockLandscape] = useState(() => readVideoPlayerFlag('vl_video_lock_landscape', true));
  const [videoKeepScreenOn, setVideoKeepScreenOn] = useState(() => readVideoPlayerFlag('vl_video_keep_screen_on', true));
  const [videoBrightness, setVideoBrightness] = useState(70);
  const [videoDecoderMode, setVideoDecoderMode] = useState<'auto' | 'hardware' | 'software'>(() => {
    try {
      const value = localStorage.getItem('vl_video_decoder_mode');
      return value === 'hardware' || value === 'software' ? value : 'auto';
    } catch { return 'auto'; }
  });
  const [videoSubtitleFontSize, setVideoSubtitleFontSize] = useState(() => {
    try { const value = Number(localStorage.getItem('vl_video_subtitle_font_size')); return value >= 12 && value <= 42 ? value : 22; }
    catch { return 22; }
  });
  const [videoSubtitleColor, setVideoSubtitleColor] = useState<'white' | 'yellow' | 'cyan'>(() => {
    const value = (() => { try { return localStorage.getItem('vl_video_subtitle_color'); } catch { return null; } })();
    return value === 'yellow' || value === 'cyan' ? value : 'white';
  });
  const [videoSubtitleBackground, setVideoSubtitleBackground] = useState<'transparent' | 'black' | 'blue'>(() => {
    const value = (() => { try { return localStorage.getItem('vl_video_subtitle_background'); } catch { return null; } })();
    return value === 'black' || value === 'blue' ? value : 'transparent';
  });
  const [nativeVideoTracks, setNativeVideoTracks] = useState<Awaited<ReturnType<typeof nativeGetVideoTracks>> | null>(null);
  const [nativeVideoTracksLoading, setNativeVideoTracksLoading] = useState(false);
  const [nativeVideoTracksError, setNativeVideoTracksError] = useState('');
  const [videoSleepTimerMinutes, setVideoSleepTimerMinutes] = useState<number | null>(null);
  const [placeMap, setPlaceMap] = useState<{ address: string; name: string } | null>(null);
  const videoSleepTimerRef = useRef<number | null>(null);
  const videoGesturesEnabledRef = useRef(videoGesturesEnabled);
  const videoTouchLockedRef = useRef(videoTouchLocked);
  const videoTapRef = useRef<{ zone: 'left' | 'center' | 'right'; at: number; timer: number } | null>(null);
  const restoredVideoTrackRef = useRef<string | null>(null);
  videoGesturesEnabledRef.current = videoGesturesEnabled;
  videoTouchLockedRef.current = videoTouchLocked;
  useEffect(() => {
    if (!videoRatioMenuOpen && !videoRateMenuOpen && !videoQualityMenuOpen) return;
    const closeVideoMenus = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.vl-video-menu-anchor')) return;
      setVideoRatioMenuOpen(false);
      setVideoRateMenuOpen(false);
      setVideoQualityMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeVideoMenus, true);
    return () => document.removeEventListener('pointerdown', closeVideoMenus, true);
  }, [videoRatioMenuOpen, videoRateMenuOpen, videoQualityMenuOpen]);

  const [videoAvailableQualities, setVideoAvailableQualities] = useState<string[]>([]);
  const [videoQualityNote, setVideoQualityNote] = useState('');
  const [videoPlaybackRate, setVideoPlaybackRate] = useState(() => { try { const rate = Number(localStorage.getItem('vl_video_default_rate')); return [1, 1.25, 1.5, 1.75, 2].includes(rate) ? rate : 1; } catch { return 1; } });
  const [availableVideoPlaybackRates, setAvailableVideoPlaybackRates] = useState<number[]>([1]);
  const videoLongPressRef = useRef<{ timer: number; activated: boolean; previousRate: number } | null>(null);
  const videoFullscreenHideTimerRef = useRef<number | null>(null);
  // Keep fullscreen controls visible for the entire duration of an active drag.
  const videoControlsInteractingRef = useRef(false);
  const [videoSeekDraft, setVideoSeekDraft] = useState<number | null>(null);
  const [videoBrightnessDraft, setVideoBrightnessDraft] = useState<number | null>(null);
  const [videoMuted, setVideoMuted] = useState(false);
  const videoMutedRef = useRef(false);
  const [videoVolumeVisible, setVideoVolumeVisible] = useState(false);
  const videoVolumeHideTimerRef = useRef<number | null>(null);
  const videoGestureFeedbackTimerRef = useRef<number | null>(null);
  const videoLastAudibleVolumeRef = useRef<number>(savedVolume);
  const videoGestureLayerRef = useRef<HTMLDivElement | null>(null);
  const [videoPinchZoom, setVideoPinchZoom] = useState(1);
  const videoPinchZoomRef = useRef(videoPinchZoom);
  videoPinchZoomRef.current = videoPinchZoom;
  const videoPinchGestureRef = useRef<{ startDistance: number; startZoom: number } | null>(null);
  const videoGestureRef = useRef<{
    startX: number; startY: number; lastX: number; lastY: number;
    left: number; top: number; width: number; height: number; startTime: number; duration: number;
    startVolume: number; startBrightness: number; brightnessReady: boolean; controlsWereVisible?: boolean; mode: 'seek' | 'brightness' | 'volume' | 'hold' | 'disabled' | null;
  } | null>(null);
  const videoGestureHandlersRef = useRef<{
    begin: () => void;
    start: (event: React.PointerEvent<HTMLDivElement>) => void;
    move: (event: React.PointerEvent<HTMLDivElement>) => void;
    end: (event: React.PointerEvent<HTMLDivElement>) => void;
    clearLongPress: (restoreRate: boolean) => void;
    finishInteraction: () => void;
  }>({
    begin: () => {},
    start: () => {},
    move: () => {},
    end: () => {},
    clearLongPress: () => {},
    finishInteraction: () => {},
  });
  const [videoPopupOpen, setVideoPopupOpen] = useState(false);
  const [videoPopupCollapsed, setVideoPopupCollapsed] = useState(false);
  const [videoMiniPlayerWidth, setVideoMiniPlayerWidth] = useState(260);
  const videoMiniPlayerResizeRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startWidth: number;
    startOffsetX: number;
    startOffsetY: number;
    minDeltaX: number;
    maxDeltaX: number;
    minDeltaY: number;
    maxDeltaY: number;
  }>({
    active: false, moved: false, pointerId: -1,
    startX: 0, startY: 0, startWidth: 260,
    startOffsetX: 0, startOffsetY: 0,
    minDeltaX: 0, maxDeltaX: 0, minDeltaY: 0, maxDeltaY: 0,
  });
  const [videoHeadphoneMode, setVideoHeadphoneMode] = useState(false);
  const [relatedVideosLoading, setRelatedVideosLoading] = useState(false);
  const [relatedVideosHasMore, setRelatedVideosHasMore] = useState(true);
  const [relatedVideosLoadError, setRelatedVideosLoadError] = useState('');
  const [relatedVideosPanelHeight, setRelatedVideosPanelHeight] = useState(320);
  const relatedVideosPageTokenRef = useRef<string | null>(null);
  const relatedVideosLoadingRef = useRef(false);
  const relatedVideosFailedRef = useRef(false);
  const relatedVideosSeenTokensRef = useRef<Set<string>>(new Set());
  const relatedVideosTrackIdRef = useRef<string | null>(null);
  const relatedVideosScrollRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRelatedVideosRef = useRef<((manual?: boolean) => Promise<void>) | null>(null);
  const [relatedVideosVirtualScrollTop, setRelatedVideosVirtualScrollTop] = useState(0);
  const relatedVideosVirtualScrollTopRef = useRef(0);
  const relatedVideosLastObservedScrollTopRef = useRef(0);
  const relatedVideosUserLoadTriggeredRef = useRef(false);
  const relatedVideosAutoFillPagesRef = useRef(0);
  const relatedVideosRequestGenerationRef = useRef(0);
  const videoPopupDragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    x: 0,
    y: 0,
    minX: 0,
    maxX: 0,
    minY: 0,
    maxY: 0,
  });
  const videoPopupRef = useRef<HTMLElement | null>(null);
  const browserFullscreenOwnedRef = useRef(false);
  const videoFullscreenRef = useRef(videoFullscreen);
  videoFullscreenRef.current = videoFullscreen;
  const videoControlsVisibleRef = useRef(videoFullscreenControlsVisible);
  videoControlsVisibleRef.current = videoFullscreenControlsVisible;
  const videoPipPlaceholderRef = useRef<Comment | null>(null);
  const [systemPipActive, setSystemPipActive] = useState(false);
  const [nativeVideoActivityActive, setNativeVideoActivityActive] = useState(false);
  const [musicHideCountdownSec, setMusicHideCountdownSec] = useState<number | null>(null);
  const [videoHideCountdownSec, setVideoHideCountdownSec] = useState<number | null>(null);

  const {
    hostRef: videoYtHostRef,
    playerRef: videoYtPlayerRef,
    readyRef: videoYtReadyRef,
    activeTrackRef: activeVideoTrackRef,
    isPlayingRef: isVideoPlayingRef,
    stopEngine: stopVideoYtEngine,
    applyVolume: applyVolumeToVideoEngine,
    retryCurrentVideo: retryVideoYtEngine,
  } = useVideoPlayerEngine({
    playerState, savedVolume, videoMuted, videoPlaybackRate,
    setVideoPlaybackRate, setAvailableVideoPlaybackRates,
    enabled: !assistantMediaSafeMode,
    singleWebViewYouTube: isNativeAndroid(),
    repeatCurrentVideo: videoRepeatEnabled,
    autoPlayNext: videoAutoNextEnabled,
  });

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let active = true;
    let listener: { remove: () => Promise<void> } | null = null;
    let lastOpenedUri = '';
    let lastOpenedAt = 0;
    const openLocalVideo = (payload?: { uri?: string; title?: string; mimeType?: string }) => {
      const uri = String(payload?.uri || '').trim();
      if (!active || !uri || !/^(content|file):\/\//i.test(uri)) return;
      const now = Date.now();
      if (uri === lastOpenedUri && now - lastOpenedAt < 2500) return;
      lastOpenedUri = uri;
      lastOpenedAt = now;
      const title = String(payload?.title || 'Video từ bộ nhớ máy').trim() || 'Video từ bộ nhớ máy';
      const mimeType = String(payload?.mimeType || 'video/*').trim() || 'video/*';
      setVideoHeadphoneMode(false);
      const localTrack = {
        id: `local-video-${now}`,
        kind: 'movie' as const,
        title,
        artist: 'Bộ nhớ máy',
        sourceId: 'direct_stream' as const,
        sourceLabel: 'Bộ nhớ máy',
        playableInApp: true,
        isSearchOnly: false,
        directPlaybackUrl: uri,
        mediaMimeType: mimeType,
        externalUrl: uri,
        externalOptions: [],
      };
      const started = playVideoTrackList([localTrack], 0);
      if (!started) {
        showFloatingToast({ severity: 'error', title: 'Không mở được video', message: 'Không thể đưa video trong bộ nhớ máy vào trình phát Vĩ Lương.' });
        return;
      }
      setVideoPopupOpen(true);
      setVideoPopupCollapsed(false);
      setUnifiedVideoFullscreen(false);
    };
    const bridge = getBridge();
    if (bridge?.addListener) {
      void bridge.addListener('incomingLocalVideo', (data) => openLocalVideo(data)).then((handle) => {
        if (!active) void handle.remove();
        else listener = handle;
      }).catch(() => {});
    }
    void nativeConsumePendingLocalVideo().then((pending) => {
      if (active && pending?.available) openLocalVideo(pending);
    }).catch(() => {});
    return () => {
      active = false;
      if (listener) void listener.remove();
    };
  }, []);

  // Keep the Google Maps origin synchronized with Android's live location setting.
  // Poll only while a directions map is visible; never request location in the background.
  useEffect(() => {
    if (!isNativeAndroid() || !isTabActive || activeEmbed?.type !== 'maps_directions') {
      gpsSyncAttemptedRef.current = false;
      return;
    }
    let cancelled = false;
    let busy = false;
    const syncGps = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        const enabled = await nativeIsGpsEnabled();
        if (cancelled) return;
        if (enabled === false) {
          gpsSyncAttemptedRef.current = false;
          onSetActiveEmbed(prev => prev?.type === 'maps_directions'
            ? { ...prev, gpsCoords: undefined, gpsStatusNote: 'Bật Vị trí trên điện thoại để cập nhật điểm xuất phát.' }
            : prev);
          return;
        }
        if (enabled !== true) return;
        // Ask for permission/location once per map session. Subsequent checks refresh
        // coordinates without repeatedly opening Android's permission dialog.
        if (gpsSyncAttemptedRef.current) return;
        gpsSyncAttemptedRef.current = true;
        const location = await nativeGetCurrentGps();
        if (cancelled) return;
        if (!location?.ok || typeof location.lat !== 'number' || typeof location.lon !== 'number') {
          onSetActiveEmbed(prev => prev?.type === 'maps_directions'
            ? { ...prev, gpsStatusNote: location?.message || 'Chưa lấy được vị trí hiện tại.' }
            : prev);
          return;
        }
        const lat = location.lat;
        const lon = location.lon;
        onSetActiveEmbed(prev => {
          if (!prev || prev.type !== 'maps_directions') return prev;
          if (prev.gpsCoords && Math.abs(prev.gpsCoords.lat - lat) < 0.00001
              && Math.abs(prev.gpsCoords.lon - lon) < 0.00001) return prev;
          let embedUrl = prev.embedUrl;
          try {
            const parsed = new URL(embedUrl);
            const originKey = parsed.searchParams.has('saddr') ? 'saddr'
              : parsed.searchParams.has('origin') ? 'origin' : 'saddr';
            parsed.searchParams.set(originKey, lat + ',' + lon);
            embedUrl = parsed.toString();
          } catch { /* Keep the original map URL if it is not a valid absolute URL. */ }
          return { ...prev, embedUrl, gpsCoords: { lat, lon }, gpsStatusNote: 'Đã đồng bộ vị trí hiện tại.' };
        });
      } finally {
        busy = false;
      }
    };
    void syncGps();
    const interval = window.setInterval(() => {
      // Detect GPS being switched off while the map remains open. Re-enable the
      // one-shot location request when Android reports it has become available again.
      void nativeIsGpsEnabled().then(enabled => {
        if (cancelled) return;
        if (enabled === false) {
          gpsSyncAttemptedRef.current = false;
          onSetActiveEmbed(prev => prev?.type === 'maps_directions'
            ? { ...prev, gpsCoords: undefined, gpsStatusNote: 'Vị trí trên điện thoại đang tắt.' }
            : prev);
        } else if (enabled === true && !gpsSyncAttemptedRef.current) {
          void syncGps();
        }
      }).catch(() => {});
    }, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeEmbed?.type, isTabActive, onSetActiveEmbed]);

  // Keep the Media3 picture inside the existing React video rectangle.
  useEffect(() => {
    const track = playerState.video.currentTrack;
    const shouldShowNativeSurface = isNativeAndroid()
      && !assistantMediaSafeMode
      && isTabActive
      // The native surface in this TabWeb path belongs to direct Media3 media only.
      // YouTube renders inside the main app WebView to avoid a second overlapping WebView.
      && !nativeVideoActivityActive
      && playerState.activeChannel === 'video'
      && Boolean(track?.directPlaybackUrl);
    const hideSurface = () => {
      const generation = nextNativeVideoSurfaceLayoutGeneration();
      const hidden = { x: 0, y: 0, width: 0, height: 0, visible: false, generation };
      void nativeSetVideoSurfaceBounds(hidden);
      void nativeSetYouTubeSurfaceBounds(hidden);
    };
    if (!shouldShowNativeSurface) {
      hideSurface();
      return;
    }
    const host = videoYtHostRef.current;
    if (!host) {
      hideSurface();
      return;
    }
    let disposed = false;
    let frame = 0;
    let observer: ResizeObserver | null = null;
    const syncBounds = () => {
      if (disposed) return;
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (disposed) return;
        const rect = host.getBoundingClientRect();
        let x = rect.left;
        let y = rect.top;
        let width = rect.width;
        let height = rect.height;

        // The native Media3 surface follows the measured React host in non-fullscreen
        // mode. YouTube itself stays inside this app WebView, including fullscreen;
        // no second native YouTube WebView is positioned underneath the React controls.


        const generation = nextNativeVideoSurfaceLayoutGeneration();
        // DOMRect coordinates are CSS pixels. Pass the browser's actual CSS-to-device
        // pixel ratio instead of multiplying Android density by deprecated WebView.getScale().
        const pixelRatio = Math.max(
          0.5,
          Math.min(10, (window.devicePixelRatio || 1) * (window.visualViewport?.scale || 1)),
        );
        const bounds = { x, y, width, height, visible: width > 1 && height > 1, generation, pixelRatio };
        const hidden = { x: 0, y: 0, width: 0, height: 0, visible: false, generation, pixelRatio };
        // The separate native YouTube WebView is not used by TabWeb anymore.
        // Keep it hidden and position only the Media3 surface for direct video URLs.
        void nativeSetYouTubeSurfaceBounds(hidden);
        void nativeSetVideoSurfaceBounds(bounds);
      });
    };
    syncBounds();
    window.addEventListener('scroll', syncBounds, true);
    window.addEventListener('resize', syncBounds);
    window.addEventListener('orientationchange', syncBounds);
    window.visualViewport?.addEventListener('resize', syncBounds);
    window.visualViewport?.addEventListener('scroll', syncBounds);
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncBounds);
      observer.observe(host);
    }
    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('scroll', syncBounds, true);
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('orientationchange', syncBounds);
      window.visualViewport?.removeEventListener('resize', syncBounds);
      window.visualViewport?.removeEventListener('scroll', syncBounds);
    };
  }, [
    playerState.activeChannel,
    playerState.video.currentTrack?.id,
    playerState.video.currentTrack?.directPlaybackUrl,
    playerState.video.currentTrack?.youtubeVideoId,
    isTabActive,
    systemPipActive,
    nativeVideoActivityActive,
    videoFullscreen,
    assistantMediaSafeMode,
  ]);

  // A controls/fullscreen state change rebinds the bounds observer; it must
  // not hide the native surface during that handoff. Hide both native surfaces
  // only when the owning TabWeb component is actually unmounted.
  useEffect(() => () => {
    const generation = nextNativeVideoSurfaceLayoutGeneration();
    const hidden = { x: 0, y: 0, width: 0, height: 0, visible: false, generation };
    void nativeSetVideoSurfaceBounds(hidden);
    void nativeSetYouTubeSurfaceBounds(hidden);
  }, []);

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
    let nativeActivityListener: { remove: () => Promise<void> } | null = null;
    void bridge.addListener('nativeVideoActivityActive', (data) => {
      setNativeVideoActivityActive(Boolean(data?.active));
    }).then((handle) => {
      if (cancelled) void handle.remove();
      else nativeActivityListener = handle;
    }).catch(() => {});
    return () => {
      cancelled = true;
      if (listener) void listener.remove();
      if (nativeActivityListener) void nativeActivityListener.remove();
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
    if (videoVolumeHideTimerRef.current !== null) {
      window.clearTimeout(videoVolumeHideTimerRef.current);
      videoVolumeHideTimerRef.current = null;
    }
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

  // The Native Shell covers this legacy React tree. Pause only the video channel
  // and dismiss its floating/fullscreen controls so hidden video cannot keep playing.
  // Music is intentionally untouched and may continue through the existing native service.
  useEffect(() => {
    const handleNativeShellOpen = () => {
      pauseVideo(false);
      setVideoPopupOpen(false);
      setVideoPopupCollapsed(false);
      setVideoFullscreen(false);
      setUnifiedVideoFullscreen(false);
      setVideoSeekDraft(null);
      setVideoBrightnessDraft(null);
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
      if (videoGestureFeedbackTimerRef.current !== null) {
        window.clearTimeout(videoGestureFeedbackTimerRef.current);
        videoGestureFeedbackTimerRef.current = null;
      }
    };
    window.addEventListener('vl:native-shell-open', handleNativeShellOpen);
    return () => window.removeEventListener('vl:native-shell-open', handleNativeShellOpen);
  }, []);

  useEffect(() => {
    // Tab Web is kept mounted after first visit. Subscribe only while visible so
    // media progress ticks do not re-render the entire hidden browser tree.
    if (!isTabActive) return;
    const unsubState = subscribeMediaPlayerState(setPlayerState);
    const unsubAudio = audioTaskManager.subscribe((snap) => {
      setSavedVolume(snap.savedMediaVolume);
      setIsDucked(snap.isDucked);
    });
    return () => {
      unsubState();
      unsubAudio();
    };
  }, [isTabActive]);

  // Assistant movie sessions must never auto-open the legacy embedded browser.
  // This also protects older navigation callers that still enter Tab Web.
  useEffect(() => {
    if (isTabActive && !showMiniBrowser && !assistantMovieSessionActive) {
      onOpenMiniBrowser();
    }
  }, [isTabActive, showMiniBrowser, assistantMovieSessionActive, onOpenMiniBrowser]);

  // 10-second auto-hide timer when Music finishes and receives no new command
  useEffect(() => {
    // This tab remains mounted after first visit. Do not poll or re-render it while hidden.
    // Recalculate elapsed time immediately when the user returns to Web.
    if (!isTabActive) {
      setMusicHideCountdownSec(null);
      return;
    }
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
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isTabActive, playerState.music.endedAtMs, playerState.music.currentTrack, playerState.music.isPlaying, playerState.music.isLoading]);

  // 10-second auto-hide timer when Video finishes and receives no new command
  useEffect(() => {
    // Hidden Web tabs must not keep a 500 ms React countdown running in the background.
    if (!isTabActive) {
      setVideoHideCountdownSec(null);
      return;
    }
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
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isTabActive, playerState.video.endedAtMs, playerState.video.currentTrack, playerState.video.isPlaying, playerState.video.isLoading]);

  // System PiP is intentionally opt-in only through the explicit player menu.
  useEffect(() => {
    nativeSetVideoPictureInPictureEligible(false);
    return () => nativeSetVideoPictureInPictureEligible(false);
  }, []);

  // Back hardware support for video fullscreen in Tab Web (clean exit without black screen)
  useEffect(() => {
    if (!videoFullscreen || !isTabActive) return;
    return registerBackModalHandler('tab-web-video-fullscreen', () => {
      setUnifiedVideoFullscreen(false);
      if (standalonePlayerMode) onCloseStandalonePlayer?.();
      return true;
    });
  }, [videoFullscreen, isTabActive, standalonePlayerMode, onCloseStandalonePlayer]);

  // If Android cannot confirm landscape, cancel CSS fullscreen instead of
  // leaving the user on a black portrait screen.
  useEffect(() => {
    const handleNativeFullscreenFailure = () => setUnifiedVideoFullscreen(false);
    window.addEventListener('vl-native-video-fullscreen-failed', handleNativeFullscreenFailure);
    return () => window.removeEventListener('vl-native-video-fullscreen-failed', handleNativeFullscreenFailure);
  }, []);

  // A normal new video session starts inline, but previous/next actions inside
  // the current player must keep the existing fullscreen surface mounted.
  useEffect(() => {
    if (preserveFullscreenOnTrackChangeRef.current) {
      preserveFullscreenOnTrackChangeRef.current = false;
      return;
    }
    setVideoPopupOpen(false);
    setVideoPopupCollapsed(false);
    setUnifiedVideoFullscreen(false);
    videoPopupDragRef.current.x = 0;
    videoPopupDragRef.current.y = 0;
  }, [playerState.video.currentTrack?.id]);
  useEffect(() => {
    videoPopupDragRef.current.x = 0;
    videoPopupDragRef.current.y = 0;
  }, [playerState.music.currentTrack?.id]);
  useEffect(() => {
    if (playerState.activeChannel !== 'video') {
      setVideoPopupOpen(false);
      setVideoPopupCollapsed(false);
      setUnifiedVideoFullscreen(false);
    }
  }, [playerState.activeChannel]);

  const handleMiniPlayerResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!videoPopupCollapsed || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();

    const el = videoPopupRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const resize = videoMiniPlayerResizeRef.current;
    const drag = videoPopupDragRef.current;

    resize.active = true;
    resize.moved = false;
    resize.pointerId = event.pointerId;
    resize.startX = event.clientX;
    resize.startY = event.clientY;
    resize.startWidth = videoMiniPlayerWidth;
    resize.startOffsetX = drag.x;
    resize.startOffsetY = drag.y;
    // Record the available movement from the actual popup rectangle, not
    // from a symmetric center estimate that can collapse to zero on narrow screens.
    resize.minDeltaX = 12 - rect.left;
    resize.maxDeltaX = window.innerWidth - 12 - rect.right;
    resize.minDeltaY = 12 - rect.top;
    resize.maxDeltaY = window.innerHeight - 12 - rect.bottom;

    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Android WebView fallback. */ }
  };

  const handleMiniPlayerResizeMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const resize = videoMiniPlayerResizeRef.current;
    if (!resize.active || resize.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();

    const dx = event.clientX - resize.startX;
    const dy = event.clientY - resize.startY;
    if (!resize.moved && Math.hypot(dx, dy) < 7) return;
    resize.moved = true;

    const drag = videoPopupDragRef.current;
    const el = videoPopupRef.current;
    if (!el) return;

    // The ruby corner is also a reliable drag grip: horizontal and vertical
    // movement both reposition the whole popup, including when it starts at an edge.
    const boundedDx = Math.max(resize.minDeltaX, Math.min(resize.maxDeltaX, dx));
    const boundedDy = Math.max(resize.minDeltaY, Math.min(resize.maxDeltaY, dy));
    drag.x = resize.startOffsetX + boundedDx;
    drag.y = resize.startOffsetY + boundedDy;
    el.style.transform = 'translate(calc(-50% + ' + drag.x + 'px), ' + drag.y + 'px)';
  };

  const handleMiniPlayerResizeEnd = (event: React.PointerEvent<HTMLButtonElement>) => {
    const resize = videoMiniPlayerResizeRef.current;
    if (!resize.active || resize.pointerId !== event.pointerId) return;
    const wasMoved = resize.moved;
    const startWidth = resize.startWidth;
    resize.active = false;
    resize.moved = false;
    resize.pointerId = -1;
    event.stopPropagation();

    // A tap toggles between compact and expanded sizes. A drag moves the popup.
    if (event.type === 'pointerup' && !wasMoved) {
      const maxWidth = Math.max(180, Math.min(460, window.innerWidth - 24));
      setVideoMiniPlayerWidth(startWidth >= maxWidth - 4 ? 260 : maxWidth);
    }
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
  };

  const handleVideoPopupPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button,input,select,label,a,summary,details')) return;
    const d = videoPopupDragRef.current;
    const el = videoPopupRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    d.active = true;
    d.startX = e.clientX;
    d.startY = e.clientY;
    d.originX = d.x;
    d.originY = d.y;
    // Keep the full popup inside all four viewport edges.
    d.minX = 12 - rect.left;
    d.maxX = window.innerWidth - 12 - rect.right;
    d.minY = 12 - rect.top;
    d.maxY = window.innerHeight - 12 - rect.bottom;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* WebView may reject capture during system gestures. */ }
  };
  const handleVideoPopupPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = videoPopupDragRef.current;
    const el = videoPopupRef.current;
    if (!d.active || !el) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    d.x = d.originX + Math.max(d.minX, Math.min(d.maxX, dx));
    d.y = d.originY + Math.max(d.minY, Math.min(d.maxY, dy));
    el.style.transform = videoPopupCollapsed
      ? 'translate(calc(-50% + ' + d.x + 'px), ' + d.y + 'px)'
      : 'translate(calc(-50% + ' + d.x + 'px), calc(-50% + ' + d.y + 'px))';
  };
  const handleVideoPopupPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    videoPopupDragRef.current.active = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const handleVideoPopupPointerCancel = () => {
    // A cancelled gesture must not leave the popup in a permanent dragging state.
    videoPopupDragRef.current.active = false;
  };

  const resetVideoPopupPosition = () => {
    const drag = videoPopupDragRef.current;
    drag.active = false;
    drag.x = 0;
    drag.y = 0;
    const surface = videoPopupRef.current;
    if (surface) {
      // Dragging writes an inline transform. Clear it before switching from the
      // centered/bottom-anchored popup back to the inline player layout.
      surface.style.removeProperty('transform');
      surface.style.removeProperty('left');
      surface.style.removeProperty('top');
    }
  };

  const closeVideoPopup = (hidePlayer = false) => {
    resetVideoPopupPosition();
    setVideoPopupOpen(false);
    setVideoPopupCollapsed(false);
    setUnifiedVideoFullscreen(false);
    if (hidePlayer) onHideMediaPlayer?.();
  };

  // Only true fullscreen owns Android's immersive/orientation lease.
  // A floating Popup must stay inside the current app window and must not
  // rotate the device or hide the system bars.
  const videoUiOwnsFullscreen = videoFullscreen;
  useEffect(() => {
    setMediaFullscreenOwner('video-ui', videoUiOwnsFullscreen);
    return () => setMediaFullscreenOwner('video-ui', false);
  }, [videoUiOwnsFullscreen]);

  const hasCurrentVideoTrack = Boolean(playerState.video.currentTrack);
  useEffect(() => {
    if (!isTabActive || !hasCurrentVideoTrack) {
      setUnifiedVideoFullscreen(false);
    }
    // A track change inside the same queue must not exit fullscreen. Only leave
    // fullscreen when the Web tab is hidden or the video session is cleared.
  }, [isTabActive, hasCurrentVideoTrack]);

  // Assistant movie commands intentionally land on the normal inline Web-tab
  // player, never the standalone fullscreen OnePlay route. Reset a previously
  // expanded/fullscreen player too, including when the same video is requested again.
  useEffect(() => {
    if (!assistantMovieSessionActive || !isTabActive
        || playerState.activeChannel !== 'video' || !playerState.video.currentTrack) return;
    setVideoPopupOpen(false);
    setVideoPopupCollapsed(false);
    setUnifiedVideoFullscreen(false);
  }, [
    assistantMovieSessionActive,
    assistantMovieSessionRevision,
    isTabActive,
    playerState.activeChannel,
  ]);

  // When an Assistant-launched movie session ends, remove fixed player layers
  // before the source tab becomes interactive again. Playback state is untouched.
  useEffect(() => {
    if (assistantMovieSessionActive || isTabActive) return;
    setVideoPopupOpen(false);
    setVideoPopupCollapsed(false);
    setUnifiedVideoFullscreen(false);
    setVideoSeekDraft(null);
    setVideoBrightnessDraft(null);
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
    videoControlsInteractingRef.current = false;
  }, [assistantMovieSessionActive, isTabActive]);

  useEffect(() => {
    if (savedVolume > 0) videoLastAudibleVolumeRef.current = savedVolume;
    videoMutedRef.current = videoMuted || savedVolume <= 0;
    applyVolumeToVideoEngine(audioTaskManager.getEffectiveMediaVolume());
  }, [savedVolume, videoMuted]);

  const enterVideoFullscreen = (event?: React.SyntheticEvent<HTMLButtonElement>) => {
    event?.stopPropagation();
    // Ignore the synthetic click that Android WebView may dispatch after the
    // touch pointer-up already switched the player to fullscreen.
    if (videoFullscreen) return;
    const surface = videoPopupRef.current;
    // Request fullscreen directly in the tap handler so Android WebView can
    // validate the user gesture; CSS/native fullscreen remains the fallback.
    // Android WebView uses the native immersive/orientation lease plus the fixed CSS surface.
    // Do not call Element.requestFullscreen here: moving the surface to document.body in
    // VideoPlayerSurface's fullscreen effect reparents the active element and can cancel
    // the browser fullscreen transition on WebView, leaving the button apparently inert.
    if (!isNativeAndroid() && surface && typeof surface.requestFullscreen === 'function' && document.fullscreenElement !== surface) {
      try {
        const requestResult = surface.requestFullscreen();
        if (requestResult && typeof requestResult.catch === 'function') {
          void requestResult.catch((error) => {
            console.warn('[TabWeb] Browser fullscreen request rejected; using native/CSS fullscreen fallback.', error);
          });
        }
      } catch (error) {
        console.warn('[TabWeb] Browser fullscreen request failed; using native/CSS fullscreen fallback.', error);
      }
    }
    setVideoPopupOpen(true);
    setVideoPopupCollapsed(false);
    setUnifiedVideoFullscreen(true);
  };

  const handlePreviousVideoTrack = () => {
    preserveFullscreenOnTrackChangeRef.current = videoFullscreen;
    prevVideoTrack();
  };
  const handleNextVideoTrack = () => {
    preserveFullscreenOnTrackChangeRef.current = videoFullscreen;
    nextVideoTrack();
  };

  function setUnifiedVideoFullscreen(active: boolean): void {
    setVideoFullscreen(active);
    if (active) {
      setVideoFullscreenControlsVisible(true);
      window.requestAnimationFrame(() => revealVideoFullscreenControls());
    } else {
      setVideoSettingsOpen(false);
      videoControlsInteractingRef.current = false;
      setVideoControlsInteracting(false);
      setVideoFullscreenControlsVisible(true);
      if (typeof document !== 'undefined' && document.fullscreenElement === videoPopupRef.current) {
        // This is an app-requested exit. Suppress the resulting fullscreenchange
        // event so it cannot be mistaken for a user-initiated browser exit.
        browserFullscreenOwnedRef.current = false;
        try {
          const exitResult = document.exitFullscreen?.();
          if (exitResult && typeof exitResult.catch === 'function') void exitResult.catch(() => {});
        } catch { /* CSS/native fullscreen fallback remains available. */ }
      }
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
    }
  }



  useEffect(() => {
    const handleBrowserFullscreenChange = () => {
      const surface = videoPopupRef.current;
      const stillOwnedByVideo = Boolean(surface && document.fullscreenElement === surface);
      if (stillOwnedByVideo) {
        browserFullscreenOwnedRef.current = true;
        return;
      }

      // Only collapse React/native fullscreen when this video previously owned
      // the browser Fullscreen API. CSS/native fallback has no fullscreenElement
      // and must remain active until its own exit path runs.
      if (!browserFullscreenOwnedRef.current) return;
      browserFullscreenOwnedRef.current = false;
      if (videoFullscreenRef.current) setUnifiedVideoFullscreen(false);
    };

    document.addEventListener('fullscreenchange', handleBrowserFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleBrowserFullscreenChange);
      browserFullscreenOwnedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!standalonePlayerMode || !playerState.video.currentTrack || playerState.activeChannel !== 'video') return;
    setVideoPopupOpen(true);
    setVideoPopupCollapsed(false);
    // Assistant-launched OnePlay opens as its own portrait app screen with an
    // inline 16:9 player, controls, related videos and the app bottom navigation.
    // Fullscreen is entered only when the user taps the expand button.
    setUnifiedVideoFullscreen(false);
  }, [standalonePlayerMode, playerState.video.currentTrack?.id, playerState.activeChannel]);

  // Hardware/system Back closes only the standalone OnePlay route and returns
  // to the previously selected app tab without navigating to the Web tab.
  useEffect(() => {
    if (!standalonePlayerMode) return;
    return registerBackModalHandler('standalone-oneplay-screen', () => {
      setVideoSettingsOpen(false);
      setUnifiedVideoFullscreen(false);
      onCloseStandalonePlayer?.();
      return true;
    });
  }, [standalonePlayerMode, onCloseStandalonePlayer]);

  const closeStandaloneOnePlay = () => {
    setVideoSettingsOpen(false);
    setUnifiedVideoFullscreen(false);
    if (standalonePlayerMode) onCloseStandalonePlayer?.();
    else closeVideoPopup(true);
  };

  const revealVideoFullscreenControls = () => {
    setVideoFullscreenControlsVisible(true);
    setVideoControlsActivityVersion((value) => value + 1);
  };

  // The in-player volume row is transient: show on playback start or STREAM_MUSIC
  // key event, then hide five seconds after the most recent volume interaction.
  const showVideoVolumeForFiveSeconds = () => {
    setVideoVolumeVisible(true);
    if (videoVolumeHideTimerRef.current !== null) {
      window.clearTimeout(videoVolumeHideTimerRef.current);
    }
    videoVolumeHideTimerRef.current = window.setTimeout(() => {
      setVideoVolumeVisible(false);
      videoVolumeHideTimerRef.current = null;
    }, 5000);
    if (videoFullscreen) revealVideoFullscreenControls();
  };

  useEffect(() => {
    if (!playerState.video.currentTrack || !playerState.video.isPlaying) return;
    showVideoVolumeForFiveSeconds();
  }, [playerState.video.currentTrack?.id, playerState.video.isPlaying]);

  useEffect(() => {
    const bridge = getBridge();
    if (!bridge?.addListener) return;
    let active = true;
    let listener: { remove: () => Promise<void> } | null = null;
    void bridge.addListener('systemMediaVolumeChanged', () => {
      if (!active || !playerState.video.currentTrack) return;
      // AudioTaskManager is the single source of truth for the updated level.
      // Reveal the same slider in normal and fullscreen modes after hardware keys.
      showVideoVolumeForFiveSeconds();
    }).then((handle) => {
      if (!active) void handle.remove();
      else listener = handle;
    }).catch(() => {});
    return () => {
      active = false;
      if (listener) void listener.remove();
    };
  }, [playerState.video.currentTrack?.id, videoFullscreen]);

  const beginVideoControlsInteraction = () => {
    videoControlsInteractingRef.current = true;
    setVideoControlsInteracting(true);
    setVideoFullscreenControlsVisible(true);
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
  };

  const endVideoControlsInteraction = (revealControls = true) => {
    if (!videoControlsInteractingRef.current) return;
    videoControlsInteractingRef.current = false;
    setVideoControlsInteracting(false);
    if (revealControls) revealVideoFullscreenControls();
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
      setVideoControlsInteracting(false);
      setVideoFullscreenControlsVisible(true);
      videoPinchGestureRef.current = null;
      return;
    }
    revealVideoFullscreenControls();
  }, [videoFullscreen]);

  // A new video starts at its normal scale; pinch zoom is local to the current track.
  useEffect(() => {
    setVideoPinchZoom(1);
    videoPinchGestureRef.current = null;
    if (videoTapRef.current) {
      window.clearTimeout(videoTapRef.current.timer);
      videoTapRef.current = null;
    }
    restoredVideoTrackRef.current = null;
  }, [playerState.video.currentTrack?.id]);

  useEffect(() => () => {
    if (videoTapRef.current) {
      window.clearTimeout(videoTapRef.current.timer);
      videoTapRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    if (videoSleepTimerRef.current !== null) {
      window.clearTimeout(videoSleepTimerRef.current);
      videoSleepTimerRef.current = null;
    }
  }, []);

  const setVideoSleepTimer = (minutes: number | null) => {
    if (videoSleepTimerRef.current !== null) {
      window.clearTimeout(videoSleepTimerRef.current);
      videoSleepTimerRef.current = null;
    }
    setVideoSleepTimerMinutes(minutes);
    if (minutes === null) return;
    videoSleepTimerRef.current = window.setTimeout(() => {
      pauseVideo(false);
      setVideoSleepTimerMinutes(null);
      videoSleepTimerRef.current = null;
      showFloatingToast({ severity: 'success', title: 'Hẹn giờ trình phát', message: 'Đã tạm dừng video theo thời gian đã đặt.' });
    }, minutes * 60_000);
  };

  useEffect(() => {
    const track = playerState.video.currentTrack;
    if (!track || !videoRememberPositionEnabled) return;
    const trackId = track.id || track.youtubeVideoId || track.title;
    if (!trackId) return;
    const storageKey = `vl_video_resume_${encodeURIComponent(trackId)}`;
    const savePosition = () => {
      const current = getMediaPlayerState().video;
      if (current.currentTrack?.id !== track.id) return;
      if (current.endedAtMs !== null) {
        try { localStorage.removeItem(storageKey); } catch { /* Resume storage is optional. */ }
        return;
      }
      const seconds = Number(current.currentTimeSec);
      if (!Number.isFinite(seconds) || seconds < 1) return;
      const duration = Number(current.durationSec || current.currentTrack?.durationSec || 0);
      if (duration > 0 && seconds >= duration - 10) {
        try { localStorage.removeItem(storageKey); } catch { /* Resume storage is optional. */ }
        return;
      }
      try { localStorage.setItem(storageKey, String(seconds)); } catch { /* Resume storage is optional. */ }
    };
    const interval = window.setInterval(savePosition, 1500);
    window.addEventListener('pagehide', savePosition);
    return () => {
      savePosition();
      window.clearInterval(interval);
      window.removeEventListener('pagehide', savePosition);
    };
  }, [playerState.video.currentTrack?.id, videoRememberPositionEnabled]);

  useEffect(() => {
    const track = playerState.video.currentTrack;
    if (!track || !videoRememberPositionEnabled) return;
    const trackId = track.id || track.youtubeVideoId || track.title;
    if (!trackId || restoredVideoTrackRef.current === trackId) return;
    let checks = 0;
    const storageKey = `vl_video_resume_${encodeURIComponent(trackId)}`;
    const interval = window.setInterval(() => {
      checks += 1;
      const current = getMediaPlayerState().video;
      if (current.currentTrack?.id !== track.id) {
        window.clearInterval(interval);
        return;
      }
      if (checks > 48) {
        window.clearInterval(interval);
        return;
      }
      let playerReady = videoYtReadyRef.current;
      let duration = Number(current.durationSec || 0);
      try {
        const liveDuration = videoYtPlayerRef.current?.getDuration?.();
        if (typeof liveDuration === 'number' && Number.isFinite(liveDuration) && liveDuration > 0) {
          duration = liveDuration;
          playerReady = true;
        }
      } catch { /* Wait for store telemetry. */ }
      if (!playerReady && !current.isLoading && duration > 0) playerReady = true;
      if (!playerReady) return;
      let savedSeconds = 0;
      try { savedSeconds = Number(localStorage.getItem(storageKey) || 0); } catch { savedSeconds = 0; }
      restoredVideoTrackRef.current = trackId;
      window.clearInterval(interval);
      if (!Number.isFinite(savedSeconds) || savedSeconds < 5) return;
      if (duration > 0 && savedSeconds >= duration - 10) {
        try { localStorage.removeItem(storageKey); } catch { /* Resume storage is optional. */ }
        return;
      }
      const safePosition = duration > 0 ? Math.min(savedSeconds, Math.max(0, duration - 10)) : savedSeconds;
      if (duration > 0 && safePosition < 5) return;
      seekVideoTo(safePosition);
      showFloatingToast({
        severity: 'success',
        title: 'Đã khôi phục vị trí xem',
        message: `Tiếp tục từ ${formatMediaClock(safePosition)}.`,
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [playerState.video.currentTrack?.id, videoRememberPositionEnabled]);

  useEffect(() => {
    if (!videoSettingsOpen) return;
    let active = true;
    setNativeVideoTracksLoading(true);
    setNativeVideoTracksError('');
    void nativeGetVideoTracks().then((result) => {
      if (!active) return;
      setNativeVideoTracks(result);
      if (result.available && getMediaPlayerState().video.currentTrack?.directPlaybackUrl) {
        setAvailableVideoPlaybackRates([...VIDEO_PLAYBACK_RATES]);
        if (typeof result.playbackSpeed === 'number' && Number.isFinite(result.playbackSpeed)) {
          setVideoPlaybackRate(result.playbackSpeed);
        }
        void nativeSetVideoResizeMode(
          videoDisplayMode === 'fit' || videoDisplayMode === 'fill'
            || videoDisplayMode === 'stretch' || videoDisplayMode === 'original'
            ? videoDisplayMode : 'fit'
        );
        void nativeSetVideoSubtitleStyle({
          fontSize: videoSubtitleFontSize,
          textColor: videoSubtitleColor,
          backgroundColor: videoSubtitleBackground,
        });
      }
      if (!result.available) setNativeVideoTracksError(result.reason || result.error || 'Nguồn hiện tại không cung cấp track Media3.');
    }).catch((error) => {
      if (active) setNativeVideoTracksError(error instanceof Error ? error.message : 'Không đọc được thông tin track.');
    }).finally(() => {
      if (active) setNativeVideoTracksLoading(false);
    });
    void nativeGetVideoScreenBrightness().then((value) => {
      if (active && value !== null) setVideoBrightness(value);
    });
    return () => { active = false; };
  }, [videoSettingsOpen, playerState.video.currentTrack?.id]);

  const refreshNativeVideoTracks = async () => {
    setNativeVideoTracksLoading(true);
    const result = await nativeGetVideoTracks();
    setNativeVideoTracks(result);
    setNativeVideoTracksError(result.available ? '' : (result.reason || result.error || 'Nguồn hiện tại không cung cấp track Media3.'));
    setNativeVideoTracksLoading(false);
    return result;
  };

  const selectNativeVideoTrack = async (trackType: number, groupIndex: number, trackIndex: number) => {
    const result = await nativeSetVideoTrack({ trackType, groupIndex, trackIndex });
    if (!result.ok) {
      showFloatingToast({ severity: 'warning', title: 'Không đổi được track', message: result.error || 'Nguồn không hỗ trợ lựa chọn này.' });
      return;
    }
    await refreshNativeVideoTracks();
    showFloatingToast({ severity: 'success', title: 'Đã cập nhật track', message: trackType === 3 ? 'Đã cập nhật phụ đề.' : 'Đã cập nhật đường tiếng.' });
  };

  const applyVideoSubtitleStyle = async (fontSize: number, textColor: 'white' | 'yellow' | 'cyan', backgroundColor: 'transparent' | 'black' | 'blue') => {
    const result = await nativeSetVideoSubtitleStyle({ fontSize, textColor, backgroundColor });
    if (!result.ok) {
      showFloatingToast({ severity: 'warning', title: 'Không áp dụng được kiểu phụ đề', message: result.error || 'Kiểu phụ đề chỉ chỉnh được trên Media3 native.' });
      return;
    }
    try {
      localStorage.setItem('vl_video_subtitle_font_size', String(fontSize));
      localStorage.setItem('vl_video_subtitle_color', textColor);
      localStorage.setItem('vl_video_subtitle_background', backgroundColor);
    } catch { /* Optional preference. */ }
  };

  const captureVideoFrame = async () => {
    const result = await nativeCaptureVideoFrame();
    showFloatingToast({
      severity: result.saved ? 'success' : 'warning',
      title: result.saved ? 'Đã chụp khung hình' : 'Không chụp được khung hình',
      message: result.saved
        ? `Đã lưu ${result.fileName || 'ảnh'} vào Pictures/ViLuongBusiness.`
        : (result.error || 'Chức năng này chỉ hoạt động với video Media3 native trên Android.'),
    });
  };

  const changeVideoDecoderMode = async (mode: 'auto' | 'hardware' | 'software') => {
    setVideoDecoderMode(mode);
    try { localStorage.setItem('vl_video_decoder_mode', mode); } catch { /* Optional preference. */ }
    const result = await nativeSetVideoDecoderMode(mode);
    if (!result.ok) {
      showFloatingToast({ severity: 'warning', title: 'Không lưu được bộ giải mã', message: result.error || 'Thiết bị không hỗ trợ tùy chọn này.' });
      return;
    }
    showFloatingToast({
      severity: 'success',
      title: 'Đã lưu chế độ giải mã',
      message: 'Ưu tiên giải mã sẽ áp dụng khi dịch vụ Media3 được khởi tạo lại; không đổi decoder trực tiếp lúc video đang chạy hoặc với YouTube iframe.',
    });
  };

  const resetVideoPlayerSettings = async () => {
    const defaults: Array<[string, string]> = [
      ['vl_video_auto_hide_controls', 'true'],
      ['vl_video_gestures_enabled', 'true'],
      ['vl_video_repeat_enabled', 'false'],
      ['vl_video_auto_next_enabled', 'true'],
      ['vl_video_seek_step', '10'],
      ['vl_video_remember_position', 'true'],
      ['vl_video_double_tap', 'true'],
      ['vl_video_lock_landscape', 'true'],
      ['vl_video_keep_screen_on', 'true'],
      ['vl_video_default_rate', '1'],
      ['vl_video_display_mode', 'fill'],
      ['vl_video_decoder_mode', 'auto'],
      ['vl_video_subtitle_font_size', '22'],
      ['vl_video_subtitle_color', 'white'],
      ['vl_video_subtitle_background', 'transparent'],
    ];
    try { defaults.forEach(([key, value]) => localStorage.setItem(key, value)); } catch { /* Defaults remain in memory. */ }
    setVideoAutoHideEnabled(true);
    setVideoGesturesEnabled(true);
    videoGesturesEnabledRef.current = true;
    setVideoRepeatEnabled(false);
    setVideoAutoNextEnabled(true);
    setVideoSeekStep(10);
    setVideoRememberPositionEnabled(true);
    setVideoDoubleTapEnabled(true);
    setVideoTouchLocked(false);
    videoTouchLockedRef.current = false;
    setVideoLockLandscape(true);
    setVideoKeepScreenOn(true);
    setVideoDisplayMode('fill');
    setVideoDecoderMode('auto');
    setVideoSubtitleFontSize(22);
    setVideoSubtitleColor('white');
    setVideoSubtitleBackground('transparent');
    setVideoBrightness(70);
    setVideoPlaybackRate(1);
    setVideoQuality('auto-max');
    saveMediaQualityPreference('video', 'auto-max');
    setVideoPinchZoom(1);
    setVideoTouchLocked(false);
    videoTouchLockedRef.current = false;
    setVideoSettingsOpen(false);
    setVideoSleepTimer(null);
    if (videoTapRef.current) {
      window.clearTimeout(videoTapRef.current.timer);
      videoTapRef.current = null;
    }
    if (videoYtPlayerRef.current && videoYtReadyRef.current) {
      applyVideoPlaybackRate(1);
      applyVideoQuality('auto-max');
    }
    const currentTrack = getMediaPlayerState().video.currentTrack;
    if (isNativeAndroid() && currentTrack?.directPlaybackUrl) {
      await nativeControlMusicPlayback('speed', { volume: 1 });
      await nativeControlMusicPlayback('repeatVideo', { volume: 0 });
      await nativeSetVideoTrack({ trackType: 1, groupIndex: -1, trackIndex: -2 });
      await nativeSetVideoTrack({ trackType: 3, groupIndex: -1, trackIndex: -2 });
    }
    await nativeSetVideoDecoderMode('auto');
    await nativeSetVideoResizeMode('fill');
    await nativeSetVideoSubtitleStyle({ fontSize: 22, textColor: 'white', backgroundColor: 'transparent' });
    void nativeSetVideoScreenBrightness(70);
    void refreshNativeVideoTracks();
    showFloatingToast({ severity: 'success', title: 'Đã khôi phục cài đặt', message: 'Các tùy chọn ONE PLAY đã về mặc định.' });
  };

  const toggleVideoRememberPosition = () => {
    const next = !videoRememberPositionEnabled;
    setVideoRememberPositionEnabled(next);
    persistVideoFlag('vl_video_remember_position', next);
  };
  const toggleVideoDoubleTap = () => {
    const next = !videoDoubleTapEnabled;
    setVideoDoubleTapEnabled(next);
    persistVideoFlag('vl_video_double_tap', next);
    if (!next && videoTapRef.current) {
      window.clearTimeout(videoTapRef.current.timer);
      videoTapRef.current = null;
    }
  };
  const toggleVideoTouchLock = () => {
    const next = !videoTouchLocked;
    setVideoTouchLocked(next);
    videoTouchLockedRef.current = next;
    videoGestureRef.current = null;
    videoPinchGestureRef.current = null;
    audioTaskManager.endUserMediaVolumeDrag();
    if (next) setVideoSettingsOpen(false);
    else revealVideoFullscreenControls();
  };
  const toggleVideoLandscapeLock = () => {
    const next = !videoLockLandscape;
    setVideoLockLandscape(next);
    persistVideoFlag('vl_video_lock_landscape', next);
  };
  const toggleVideoKeepScreenOn = () => {
    const next = !videoKeepScreenOn;
    setVideoKeepScreenOn(next);
    persistVideoFlag('vl_video_keep_screen_on', next);
  };
  const applyBrightness = (value: number) => {
    const next = Math.max(1, Math.min(100, Math.round(value)));
    setVideoBrightness(next);
    void nativeSetVideoScreenBrightness(next);
  };

  const persistVideoFlag = (key: string, value: boolean) => {
    try { localStorage.setItem(key, String(value)); } catch { /* Preference storage is optional. */ }
  };

  const toggleVideoAutoHide = () => {
    const next = !videoAutoHideEnabled;
    setVideoAutoHideEnabled(next);
    persistVideoFlag('vl_video_auto_hide_controls', next);
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
    if (next) revealVideoFullscreenControls();
    else setVideoFullscreenControlsVisible(true);
  };

  const toggleVideoGestures = () => {
    const next = !videoGesturesEnabled;
    setVideoGesturesEnabled(next);
    persistVideoFlag('vl_video_gestures_enabled', next);
    videoGesturesEnabledRef.current = next;
    if (!next) {
      videoGestureRef.current = null;
      videoPinchGestureRef.current = null;
      audioTaskManager.endUserMediaVolumeDrag();
      setVideoSeekDraft(null);
      setVideoBrightnessDraft(null);
    }
  };

  const toggleVideoRepeat = () => {
    const next = !videoRepeatEnabled;
    setVideoRepeatEnabled(next);
    persistVideoFlag('vl_video_repeat_enabled', next);
    const track = getMediaPlayerState().video.currentTrack;
    if (isNativeAndroid() && track?.directPlaybackUrl) {
      void nativeControlMusicPlayback('repeatVideo', { volume: next ? 1 : 0 }).then((ok) => {
        if (!ok) showFloatingToast({ severity: 'warning', title: 'Chưa áp dụng được phát lặp', message: 'Phiên Media3 hiện tại không cho phép đổi repeat mode. Cài đặt sẽ được giữ cho lần khởi tạo dịch vụ tiếp theo.' });
      });
    }
  };

  const toggleVideoAutoNext = () => { const next = !videoAutoNextEnabled; setVideoAutoNextEnabled(next); persistVideoFlag('vl_video_auto_next_enabled', next); };

  const selectVideoDisplayMode = (mode: VideoDisplayMode) => {
    setVideoDisplayMode(mode);
    try { localStorage.setItem('vl_video_display_mode', mode); } catch { /* Optional preference. */ }
  };

  const selectVideoPlaybackRate = (rate: number) => {
    const track = getMediaPlayerState().video.currentTrack;
    if (isNativeAndroid() && track?.directPlaybackUrl) {
      void nativeControlMusicPlayback('speed', { volume: rate }).then((ok) => {
        if (!ok) {
          showFloatingToast({ severity: 'warning', title: 'Nguồn không hỗ trợ tốc độ này', message: 'Media3 hoặc phiên MediaSession hiện tại không cho phép đổi tốc độ.' });
          return;
        }
        setVideoPlaybackRate(rate);
        try { localStorage.setItem('vl_video_default_rate', String(rate)); } catch { /* Optional preference. */ }
      });
      return;
    }
    if (applyVideoPlaybackRate(rate, true)) {
      try { localStorage.setItem('vl_video_default_rate', String(rate)); } catch { /* Optional preference. */ }
    }
  };

  const openLocalVideoFromPhone = async () => {
    const result = await nativePickLocalVideoFromStorage();
    if (result.opened) {
      showFloatingToast({
        severity: 'success',
        title: 'Đã chọn video',
        message: result.title ? `Đang mở ${result.title} bằng trình phát Media3 native.` : 'Đang mở video bằng trình phát Media3 native.',
      });
      return;
    }
    if (!result.cancelled) {
      showFloatingToast({
        severity: 'warning',
        title: 'Không mở được video trong bộ nhớ',
        message: result.error || 'Không đọc được tệp đã chọn.',
      });
    }
  };

  const enterVideoHeadphoneMode = async () => {
    const current = getMediaPlayerState().video;
    const track = current.currentTrack;
    if (isNativeAndroid() && track && !track.directPlaybackUrl) {
      const positionMs = Math.max(0, Math.round((current.currentTimeSec || 0) * 1000));
      const durationMs = Math.max(0, Math.round((current.durationSec || 0) * 1000));
      const sessionReady = await nativeUpdateMediaSession({
        title: track.title || 'Video',
        artist: track.artist || track.sourceLabel || 'VĨ LƯƠNG BUSINESS',
        channel: 'video',
        playing: current.isPlaying,
        loading: current.isLoading,
        positionMs,
        durationMs,
        hasNext: current.currentIndex < current.queue.length - 1,
        hasPrevious: current.currentIndex > 0,
      });
      if (!sessionReady) {
        showFloatingToast({ severity: 'warning', title: 'HONOR Live', message: 'Android chưa xác nhận phiên điều khiển media. Trình phát vẫn được giữ mở để không mất điều khiển.' });
        return;
      }
      if (current.isPlaying) await nativeSetWebViewMediaPlaybackActive(true);
    }
    setVideoSettingsOpen(false);
    closeVideoPopup(false);
    setVideoHeadphoneMode(true);
  };

  const renderRubyToggle = (label: string, detail: string, enabled: boolean, onToggle: () => void) => (
    <button type="button" role="switch" aria-checked={enabled} onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); onToggle(); }}
      className="flex w-full items-center gap-3 rounded-2xl border border-sky-100/20 bg-gradient-to-r from-slate-900/55 via-blue-950/45 to-violet-950/45 px-3 py-2.5 text-left shadow-[inset_0_1px_1px_rgba(255,255,255,.12),0_5px_14px_rgba(0,0,0,.18)]">
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-bold text-white">{label}</span>
        <span className="mt-0.5 block text-[10px] leading-snug text-blue-100/65">{detail}</span>
      </span>
      <span className={`relative h-7 w-[50px] shrink-0 rounded-full border p-[2px] transition-all duration-200 ${enabled ? 'border-rose-100/90 bg-gradient-to-r from-rose-300 via-red-600 to-rose-900 shadow-[0_0_13px_rgba(225,29,72,.62),inset_0_1px_2px_rgba(255,255,255,.55)]' : 'border-slate-300/40 bg-gradient-to-r from-slate-600 to-slate-800'}`}>
        <span className={`block h-5 w-5 rounded-full bg-gradient-to-br from-white via-slate-100 to-slate-400 shadow-[0_2px_5px_rgba(0,0,0,.5)] transition-transform duration-200 ${enabled ? 'translate-x-[22px]' : 'translate-x-0'}`} />
      </span>
    </button>
  );

  // Single owner for fullscreen auto-hide: pauses while the user is touching
  // controls and restarts the full delay after the interaction ends.
  useEffect(() => {
    if (videoFullscreenHideTimerRef.current !== null) {
      window.clearTimeout(videoFullscreenHideTimerRef.current);
      videoFullscreenHideTimerRef.current = null;
    }
    if (!videoFullscreen || !videoFullscreenControlsVisible || videoControlsInteracting || videoSettingsOpen || !videoAutoHideEnabled) return;
    videoFullscreenHideTimerRef.current = window.setTimeout(() => {
      videoFullscreenHideTimerRef.current = null;
      if (!videoControlsInteractingRef.current) setVideoFullscreenControlsVisible(false);
    }, 5000);
    return () => {
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
    };
  }, [videoFullscreen, videoFullscreenControlsVisible, videoControlsInteracting, videoControlsActivityVersion, videoSettingsOpen, videoAutoHideEnabled]);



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

  const handleVideoGestureStart = (event: React.PointerEvent<HTMLDivElement>) => {
    if (videoTouchLockedRef.current) return;
    const target = event.currentTarget;
    if ((event.target as HTMLElement).closest('button, input, select, label, a')) return;
    event.preventDefault();
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setVideoSeekDraft(null);
    setVideoBrightnessDraft(null);
    let startTime = playerState.video.currentTimeSec;
    let duration = playerState.video.durationSec || playerState.video.currentTrack?.durationSec || 0;
    const livePlayer = videoYtPlayerRef.current;
    if (livePlayer && videoYtReadyRef.current) {
      try {
        const liveTime = livePlayer.getCurrentTime?.();
        const liveDuration = livePlayer.getDuration?.();
        if (Number.isFinite(liveTime) && liveTime >= 0) startTime = liveTime;
        if (Number.isFinite(liveDuration) && liveDuration > 0) duration = liveDuration;
      } catch { /* Use the latest store telemetry when the iframe is transitioning. */ }
    }
    const gesture = {
      startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY,
      left: rect.left, top: rect.top, width: rect.width, height: rect.height,
      startTime: Math.max(0, startTime), duration: Math.max(0, duration),
      startVolume: savedVolume, startBrightness: 50, brightnessReady: true,
      controlsWereVisible: videoFullscreenControlsVisible,
      mode: null as 'seek' | 'brightness' | 'volume' | 'hold' | 'disabled' | null,
    };
    videoGestureRef.current = gesture;
    if (videoFullscreen && event.pointerType !== 'mouse' && videoGesturesEnabledRef.current) {
      const hold = { timer: 0, activated: false, previousRate: videoPlaybackRate };
      hold.timer = window.setTimeout(() => {
        if (videoGestureRef.current !== gesture || gesture.mode) return;
        let liveRates = availableVideoPlaybackRates;
        try {
          const advertisedRates = videoYtPlayerRef.current?.getAvailablePlaybackRates?.();
          if (Array.isArray(advertisedRates) && advertisedRates.length > 0) {
            liveRates = VIDEO_PLAYBACK_RATES.filter((rate) => advertisedRates.includes(rate));
            if (liveRates.length === 0) liveRates = [1];
            setAvailableVideoPlaybackRates(liveRates);
          }
        } catch { /* Keep the latest rates already published by the iframe. */ }
        const fastRate = [...liveRates].filter((rate) => rate > 1).sort((a, b) => b - a)[0];
        if (!fastRate) {
          console.warn('[TabWeb][YouTube] Nguồn không công bố tốc độ phát nhanh.', { availableVideoPlaybackRates });
          showFloatingToast({ severity: 'warning', title: 'Nguồn không hỗ trợ phát nhanh', message: 'Video này chỉ công bố tốc độ 1x. Không thể ép tốc độ 2x bằng điều khiển ứng dụng.' });
          return;
        }
        const applied = applyVideoPlaybackRate(fastRate, true);
        if (!applied) return;
        hold.activated = true;
        gesture.mode = 'hold';
      }, 450);
      videoLongPressRef.current = hold;
    }
    try { target.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    void nativeGetVideoScreenBrightness().then((brightness) => {
      if (videoGestureRef.current !== gesture || brightness === null) return;
      // Replace the safe 50% fallback only before the user's finger has moved.
      if (gesture.lastX === gesture.startX && gesture.lastY === gesture.startY) {
        gesture.startBrightness = brightness;
      }
    });
  };

  const handleVideoGestureMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = videoGestureRef.current;
    if (!gesture) return;
    event.preventDefault();
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!videoGesturesEnabledRef.current) {
      if (!gesture.mode && Math.max(Math.abs(dx), Math.abs(dy)) > 12) gesture.mode = 'disabled';
      return;
    }
    if (!gesture.mode && Math.max(Math.abs(dx), Math.abs(dy)) > 12) {
      clearVideoLongPress(false);
      const localStartX = gesture.startX - gesture.left;
      gesture.mode = Math.abs(dx) >= Math.abs(dy) ? 'seek' : (localStartX < gesture.width / 2 ? 'brightness' : 'volume');
      if (gesture.mode === 'volume') audioTaskManager.beginUserMediaVolumeDrag();
    }
    if (gesture.mode === 'seek') {
      if (gesture.duration <= 0 && videoYtPlayerRef.current && videoYtReadyRef.current) {
        try {
          const liveDuration = videoYtPlayerRef.current.getDuration?.();
          if (Number.isFinite(liveDuration) && liveDuration > 0) gesture.duration = liveDuration;
        } catch { /* Wait for the next move or use the store duration. */ }
      }
      if (gesture.duration > 0) {
        const next = Math.max(0, Math.min(gesture.duration, gesture.startTime + (dx / gesture.width) * gesture.duration));
        setVideoSeekDraft(next);
      }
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
      audioTaskManager.setUserMediaVolume(next);
    }
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
  };

  const handleVideoGestureEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const gesture = videoGestureRef.current;
    videoGestureRef.current = null;
    if (gesture?.mode === 'volume') audioTaskManager.endUserMediaVolumeDrag();
    clearVideoLongPress(true);
    if (gesture?.mode === 'seek') {
      const dx = event.clientX - gesture.startX;
      let duration = gesture.duration || playerState.video.durationSec || playerState.video.currentTrack?.durationSec || 0;
      const livePlayer = videoYtPlayerRef.current;
      if (livePlayer && videoYtReadyRef.current) {
        try {
          const liveDuration = livePlayer.getDuration?.();
          if (Number.isFinite(liveDuration) && liveDuration > 0) duration = liveDuration;
        } catch { /* Keep duration captured at gesture start. */ }
      }
      setVideoSeekDraft(null);
      if (duration > 0) {
        const next = Math.max(0, Math.min(duration, gesture.startTime + (dx / gesture.width) * duration));
        if (livePlayer && videoYtReadyRef.current) {
          try { livePlayer.seekTo(next, true); } catch { seekVideoTo(next); }
        } else {
          seekVideoTo(next);
        }
      } else {
        showFloatingToast({ severity: 'warning', title: 'Video chưa sẵn sàng tua', message: 'Thời lượng video chưa được YouTube cung cấp. Đợi video phát ổn định rồi vuốt lại.' });
      }
    } else if (gesture?.mode === 'brightness') {
      setVideoBrightnessDraft((current) => current);
    }
    const isFullscreenTap = Boolean(gesture && !gesture.mode && videoFullscreen && !videoTouchLockedRef.current);
    const tapX = gesture ? (event.clientX - gesture.left) / Math.max(1, gesture.width) : 0;
    const tapY = gesture ? (event.clientY - gesture.top) / Math.max(1, gesture.height) : 0;
    const isCenterPlaybackTap = Boolean(isFullscreenTap && tapX >= 0.28 && tapX <= 0.72 && tapY >= 0.24 && tapY <= 0.76);
    const tapZone: 'left' | 'center' | 'right' = tapX < 0.28 ? 'left' : tapX > 0.72 ? 'right' : 'center';
    const controlsWereVisible = gesture?.controlsWereVisible ?? videoControlsVisibleRef.current;
    let doubleTapHandled = false;
    if (isFullscreenTap && videoDoubleTapEnabled) {
      const now = Date.now();
      const previousTap = videoTapRef.current;
      if (previousTap && previousTap.zone === tapZone && now - previousTap.at <= 330) {
        window.clearTimeout(previousTap.timer);
        videoTapRef.current = null;
        doubleTapHandled = true;
        if (tapZone === 'center') {
          toggleVideoPlayPause(true);
        } else {
          const livePlayer = videoYtPlayerRef.current;
          let currentTime = playerState.video.currentTimeSec || 0;
          let duration = playerState.video.durationSec || 0;
          try {
            const liveTime = livePlayer?.getCurrentTime?.();
            const liveDuration = livePlayer?.getDuration?.();
            if (typeof liveTime === 'number' && Number.isFinite(liveTime) && liveTime >= 0) currentTime = liveTime;
            if (typeof liveDuration === 'number' && Number.isFinite(liveDuration) && liveDuration > 0) duration = liveDuration;
          } catch { /* Keep the latest store values. */ }
          const next = tapZone === 'left'
            ? Math.max(0, currentTime - videoSeekStep)
            : (duration > 0 ? Math.min(duration, currentTime + videoSeekStep) : currentTime + videoSeekStep);
          seekVideoTo(next);
          setVideoSeekDraft(next);
          if (videoGestureFeedbackTimerRef.current !== null) window.clearTimeout(videoGestureFeedbackTimerRef.current);
          videoGestureFeedbackTimerRef.current = window.setTimeout(() => {
            setVideoSeekDraft(null);
            videoGestureFeedbackTimerRef.current = null;
          }, 700);
        }
        setVideoFullscreenControlsVisible(true);
        revealVideoFullscreenControls();
      } else {
        if (previousTap) window.clearTimeout(previousTap.timer);
        const pendingTap = { zone: tapZone, at: now, timer: 0 };
        pendingTap.timer = window.setTimeout(() => {
          if (videoTapRef.current !== pendingTap) return;
          videoTapRef.current = null;
          if (pendingTap.zone === 'center' && !videoTouchLockedRef.current) {
            toggleVideoPlayPause(true);
            setVideoFullscreenControlsVisible(true);
            revealVideoFullscreenControls();
          }
        }, 330);
        videoTapRef.current = pendingTap;
      }
    } else if (isCenterPlaybackTap) {
      toggleVideoPlayPause(true);
      setVideoFullscreenControlsVisible(true);
      revealVideoFullscreenControls();
    }
    if (!doubleTapHandled && isFullscreenTap && controlsWereVisible && tapZone !== 'center') {
      if (videoFullscreenHideTimerRef.current !== null) {
        window.clearTimeout(videoFullscreenHideTimerRef.current);
        videoFullscreenHideTimerRef.current = null;
      }
      setVideoFullscreenControlsVisible(false);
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
      endVideoControlsInteraction(false);
      if (!isFullscreenTap || !controlsWereVisible) revealVideoFullscreenControls();
    }
  };

  // Keep native touch listeners attached for the active video track.
  // Refs avoid removing/re-adding listeners on every state change during a swipe.
  videoGestureHandlersRef.current = {
    begin: beginVideoControlsInteraction,
    start: handleVideoGestureStart,
    move: handleVideoGestureMove,
    end: handleVideoGestureEnd,
    clearLongPress: clearVideoLongPress,
    finishInteraction: endVideoControlsInteraction,
  };

  useEffect(() => {
    const layer = videoGestureLayerRef.current;
    if (!layer) return;
    const asPointerLike = (event: TouchEvent, touch: Touch): React.PointerEvent<HTMLDivElement> => ({
      currentTarget: layer,
      target: event.target,
      clientX: touch.clientX,
      clientY: touch.clientY,
      pointerType: 'touch',
      pointerId: -1,
      preventDefault: () => event.preventDefault(),
    } as unknown as React.PointerEvent<HTMLDivElement>);
    const touchDistance = (a: Touch, b: Touch) => {
      const dx = b.clientX - a.clientX;
      const dy = b.clientY - a.clientY;
      return Math.max(1, Math.hypot(dx, dy));
    };
    const onStart = (event: TouchEvent) => {
      if (!videoFullscreenRef.current || videoTouchLockedRef.current) return;
      if (event.touches.length >= 2) {
        if (event.cancelable) event.preventDefault();
        if (!videoGesturesEnabledRef.current) return;
        if (!videoPinchGestureRef.current) {
          const first = event.touches[0];
          const second = event.touches[1];
          if (first && second) {
            videoPinchGestureRef.current = { startDistance: touchDistance(first, second), startZoom: videoPinchZoomRef.current };
            videoGestureRef.current = null;
            videoGestureHandlersRef.current.clearLongPress(true);
            audioTaskManager.endUserMediaVolumeDrag();
            videoGestureHandlersRef.current.begin();
            setVideoSeekDraft(null);
            setVideoBrightnessDraft(null);
            setVideoFullscreenControlsVisible(true);
          }
        }
        return;
      }
      // After a pinch, ignore the remaining finger until all fingers are lifted.
      if (videoPinchGestureRef.current) return;
      if (!videoFullscreenRef.current || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      if (!touch) return;
      if (event.cancelable) event.preventDefault();
      const controlsWereVisible = videoControlsVisibleRef.current;
      // Reveal immediately on the first touch after auto-hide. Do not wait for
      // touchend/double-tap classification: some Android WebViews/iframes can
      // cancel or retarget the final event even though touchstart was received.
      if (!controlsWereVisible) revealVideoFullscreenControls();
      const handlers = videoGestureHandlersRef.current;
      handlers.begin();
      handlers.start(asPointerLike(event, touch));
      if (videoGestureRef.current) videoGestureRef.current.controlsWereVisible = controlsWereVisible;
    };
    const onMove = (event: TouchEvent) => {
      if (videoTouchLockedRef.current || !videoGesturesEnabledRef.current) return;
      const pinch = videoPinchGestureRef.current;
      if (pinch) {
        if (event.touches.length >= 2) {
          if (event.cancelable) event.preventDefault();
          const first = event.touches[0];
          const second = event.touches[1];
          if (first && second) {
            const nextZoom = pinch.startZoom * touchDistance(first, second) / pinch.startDistance;
            setVideoPinchZoom(Math.max(0.65, Math.min(3, nextZoom)));
            setVideoFullscreenControlsVisible(true);
          }
        }
        return;
      }
      if (!videoGestureRef.current || event.changedTouches.length !== 1) return;
      if (event.cancelable) event.preventDefault();
      const touch = event.changedTouches[0];
      if (touch) videoGestureHandlersRef.current.move(asPointerLike(event, touch));
    };
    const onEnd = (event: TouchEvent) => {
      if (videoPinchGestureRef.current) {
        if (event.touches.length === 0) {
          videoPinchGestureRef.current = null;
          videoGestureHandlersRef.current.finishInteraction();
        }
        return;
      }
      const gesture = videoGestureRef.current;
      if (!gesture) return;
      const touch = event.changedTouches[0];
      videoGestureHandlersRef.current.end({
        currentTarget: layer,
        target: event.target,
        clientX: touch?.clientX ?? gesture.lastX,
        clientY: touch?.clientY ?? gesture.lastY,
        pointerType: 'touch',
        pointerId: -1,
        preventDefault: () => event.preventDefault(),
      } as unknown as React.PointerEvent<HTMLDivElement>);
    };
    const onCancel = () => {
      videoGestureRef.current = null;
      videoPinchGestureRef.current = null;
      const handlers = videoGestureHandlersRef.current;
      handlers.clearLongPress(true);
      setVideoSeekDraft(null);
      setVideoBrightnessDraft(null);
      audioTaskManager.endUserMediaVolumeDrag();
      handlers.finishInteraction();
    };
    layer.addEventListener('touchstart', onStart, { passive: false });
    layer.addEventListener('touchmove', onMove, { passive: false });
    layer.addEventListener('touchend', onEnd, { passive: false });
    layer.addEventListener('touchcancel', onCancel, { passive: false });
    return () => {
      layer.removeEventListener('touchstart', onStart);
      layer.removeEventListener('touchmove', onMove);
      layer.removeEventListener('touchend', onEnd);
      layer.removeEventListener('touchcancel', onCancel);
    };
  }, [playerState.video.currentTrack?.id]);


  const music = playerState.music;
  const video = playerState.video;
  const musicTrack = music.currentTrack;
  const videoTrack = video.currentTrack;
  const relatedVideoCurrentQueueIndex = video.currentIndex >= 0 && video.currentIndex < video.queue.length
    ? video.currentIndex : -1;
  const relatedVideoItemCount = Math.max(0, video.queue.length - (relatedVideoCurrentQueueIndex >= 0 ? 1 : 0));
  const relatedVideoWindow = getRelatedVideoWindow(
    relatedVideoItemCount,
    relatedVideosVirtualScrollTop,
    relatedVideosPanelHeight,
  );

  useEffect(() => {
    relatedVideosRequestGenerationRef.current += 1;
    relatedVideosTrackIdRef.current = videoTrack?.id || null;
    // The native bridge obtains the first real continuation token from ytInitialData.
    // Do not seed a fake numeric page number: YouTube does not paginate by ?page=2.
    relatedVideosPageTokenRef.current = null;
    relatedVideosLoadingRef.current = false;
    relatedVideosFailedRef.current = false;
    relatedVideosSeenTokensRef.current = new Set<string>();
    relatedVideosVirtualScrollTopRef.current = 0;
    relatedVideosLastObservedScrollTopRef.current = 0;
    relatedVideosUserLoadTriggeredRef.current = false;
    relatedVideosAutoFillPagesRef.current = 0;
    setRelatedVideosVirtualScrollTop(0);
    if (relatedVideosScrollRef.current) relatedVideosScrollRef.current.scrollTop = 0;
    setRelatedVideosLoading(false);
    setRelatedVideosHasMore(Boolean(videoTrack?.youtubeVideoId));
    setRelatedVideosLoadError('');
  }, [videoTrack?.id]);

  const loadMoreRelatedVideos = async (manual = false) => {
    if (!videoTrack?.youtubeVideoId || relatedVideosLoadingRef.current || !relatedVideosHasMore) return;
    if (relatedVideosFailedRef.current && !manual) return;

    const requestedTrackId = videoTrack.id;
    const requestGeneration = relatedVideosRequestGenerationRef.current;
    let pageToken = relatedVideosPageTokenRef.current;
    let lastPageError = '';
    let addedItemsTotal = 0;
    let currentRequestKey = pageToken || '__initial_continuation__';
    relatedVideosLoadingRef.current = true;
    relatedVideosFailedRef.current = false;
    setRelatedVideosLoadError('');
    setRelatedVideosLoading(true);

    // YouTube can return an intermediate continuation response with a new token
    // but no videoRenderer/lockup items. Walk a small bounded number of pages in
    // the same tap so the user does not have to press "Tải thêm" repeatedly.
    const MAX_EMPTY_CONTINUATION_PAGES = 4;

    try {
      for (let pageIndex = 0; pageIndex < MAX_EMPTY_CONTINUATION_PAGES; pageIndex += 1) {
        currentRequestKey = pageToken || '__initial_continuation__';
        if (relatedVideosSeenTokensRef.current.has(currentRequestKey)) {
          relatedVideosPageTokenRef.current = pageToken;
          relatedVideosFailedRef.current = true;
          setRelatedVideosHasMore(true);
          setRelatedVideosLoadError('YouTube trả lại continuation token đã dùng. Chạm thử tải lại để tạo phiên phân trang mới.');
          return;
        }
        relatedVideosSeenTokensRef.current.add(currentRequestKey);

        const page = await searchYouTubeRelatedPage(
          [videoTrack.title, videoTrack.artist].filter(Boolean).join(' '),
          pageToken,
          20
        );
        if (requestGeneration !== relatedVideosRequestGenerationRef.current
            || relatedVideosTrackIdRef.current !== requestedTrackId
            || getMediaPlayerState().video.currentTrack?.id !== requestedTrackId) return;

        const addedThisPage = appendVideoQueue(page.items);
        addedItemsTotal += addedThisPage;
        const nextToken = page.nextPageToken && !relatedVideosSeenTokensRef.current.has(page.nextPageToken)
          ? page.nextPageToken
          : null;
        lastPageError = page.error || lastPageError;
        console.info('[TabWeb] YouTube related page result', {
          page: pageIndex + 1,
          received: page.items.length,
          appended: addedThisPage,
          hasNext: Boolean(nextToken),
        });

        if (addedThisPage > 0) {
          relatedVideosPageTokenRef.current = nextToken;
          if (nextToken) {
            setRelatedVideosHasMore(true);
            setRelatedVideosLoadError('');
          } else if (page.error) {
            // If YouTube returned a partial page with an error, retry that same
            // continuation state rather than resetting to the first page.
            relatedVideosPageTokenRef.current = pageToken;
            relatedVideosSeenTokensRef.current.delete(currentRequestKey);
            relatedVideosFailedRef.current = true;
            setRelatedVideosHasMore(true);
            setRelatedVideosLoadError(page.error);
          } else {
            setRelatedVideosHasMore(false);
            setRelatedVideosLoadError('');
          }
          return;
        }

        if (nextToken) {
          // Skip empty/duplicate-only pages while preserving the newest unseen token.
          pageToken = nextToken;
          relatedVideosPageTokenRef.current = nextToken;
          continue;
        }

        relatedVideosPageTokenRef.current = pageToken;
        if (page.error) {
          relatedVideosSeenTokensRef.current.delete(currentRequestKey);
          relatedVideosFailedRef.current = true;
          setRelatedVideosHasMore(true);
          setRelatedVideosLoadError(page.error);
        } else {
          setRelatedVideosHasMore(false);
          setRelatedVideosLoadError('YouTube không còn video liên quan mới cho kết quả này.');
        }
        return;
      }

      if (addedItemsTotal === 0) {
        relatedVideosPageTokenRef.current = pageToken;
        relatedVideosFailedRef.current = true;
        setRelatedVideosHasMore(true);
        setRelatedVideosLoadError(
          lastPageError || 'YouTube đã trả các trang tiếp theo nhưng chưa có video mới. Chạm thử tải tiếp.'
        );
      }
    } catch (error) {
      if (requestGeneration !== relatedVideosRequestGenerationRef.current
          || relatedVideosTrackIdRef.current !== requestedTrackId
          || getMediaPlayerState().video.currentTrack?.id !== requestedTrackId) return;
      // Keep the exact continuation state that failed so the manual retry can replay it.
      relatedVideosSeenTokensRef.current.delete(currentRequestKey);
      relatedVideosPageTokenRef.current = pageToken;
      relatedVideosFailedRef.current = true;
      setRelatedVideosHasMore(true);
      setRelatedVideosLoadError(
        error instanceof Error && error.message
          ? error.message
          : 'Không tải được video tiếp theo. Chạm thử tải lại.'
      );
      console.warn('[TabWeb] Không tải thêm được video liên quan.', error);
    } finally {
      // A late response from the previous video must never unlock a newer request.
      if (requestGeneration === relatedVideosRequestGenerationRef.current
          && getMediaPlayerState().video.currentTrack?.id === requestedTrackId) {
        relatedVideosLoadingRef.current = false;
        setRelatedVideosLoading(false);
      }
    }
  };
  loadMoreRelatedVideosRef.current = loadMoreRelatedVideos;

  // The recommendation list owns all usable space from its own top edge to
  // the bottom of the app's scroll viewport. This also works after the player
  // collapses: VideoPlayerSurface releases its inline placeholder, while its
  // floating mini-player remains fixed above the 7-tab dock.
  useEffect(() => {
    if (videoFullscreen || videoHeadphoneMode || !showMediaPlayer) return;
    const main = document.querySelector<HTMLElement>('main.app-main-scroll-region');
    const panel = relatedVideosScrollRef.current;
    const player = videoPopupRef.current;
    if (!main || !panel || !player) return;

    let frame = 0;
    const measureRemainingHeight = () => {
      const mainRect = main.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      // Convert the list's viewport position to a stable content coordinate.
      // Its top does not move when the panel's own height is updated, and adding
      // main.scrollTop prevents the old resize-while-scrolling feedback loop.
      const relatedPanelContentTop = panelRect.top - mainRect.top + main.scrollTop;
      const remaining = Math.floor(main.clientHeight - relatedPanelContentTop - 8);
      const minimum = Math.min(220, Math.max(160, Math.floor(main.clientHeight * 0.2)));
      const nextHeight = Math.max(minimum, Math.min(main.clientHeight, remaining));
      setRelatedVideosPanelHeight((previous) =>
        Math.abs(previous - nextHeight) > 3 ? nextHeight : previous
      );
    };
    const scheduleMeasure = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(measureRemainingHeight);
    };

    scheduleMeasure();
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(scheduleMeasure)
      : null;
    observer?.observe(main);
    observer?.observe(player);
    observer?.observe(panel);
    main.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('orientationchange', scheduleMeasure);
    window.visualViewport?.addEventListener('resize', scheduleMeasure);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      main.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('orientationchange', scheduleMeasure);
      window.visualViewport?.removeEventListener('resize', scheduleMeasure);
    };
  }, [videoTrack?.id, videoFullscreen, videoHeadphoneMode, videoPopupCollapsed, showMediaPlayer]);

  // If a short page does not yet fill the visible list viewport, fetch the next
  // continuation immediately. This avoids stopping after the first 10 items
  // simply because appending a page did not generate a second scroll event.
  useEffect(() => {
    const panel = relatedVideosScrollRef.current;
    if (!panel || !videoTrack?.youtubeVideoId || !relatedVideosHasMore
        || relatedVideosLoading || relatedVideosLoadError) return;
    if (relatedVideosAutoFillPagesRef.current >= 2) return;
    const frame = window.requestAnimationFrame(() => {
      const current = relatedVideosScrollRef.current;
      if (!current) return;
      const remaining = current.scrollHeight - current.scrollTop - current.clientHeight;
      if (remaining < 180 && relatedVideosAutoFillPagesRef.current < 2) {
        relatedVideosAutoFillPagesRef.current += 1;
        void loadMoreRelatedVideosRef.current?.();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [video.queue.length, videoTrack?.id, relatedVideosHasMore, relatedVideosLoading, relatedVideosLoadError]);

  useEffect(() => {
    if (!isNativeAndroid() || !videoTrack?.directPlaybackUrl) return;
    setAvailableVideoPlaybackRates([...VIDEO_PLAYBACK_RATES]);
  }, [videoTrack?.id]);

  useEffect(() => {
    if (!isNativeAndroid() || !videoTrack?.directPlaybackUrl) return;
    let cancelled = false;
    const applyNativeResizeMode = async () => {
      for (let attempt = 0; attempt < 16 && !cancelled; attempt++) {
        const result = await nativeSetVideoResizeMode(
          videoDisplayMode === 'fit' || videoDisplayMode === 'fill'
            || videoDisplayMode === 'stretch' || videoDisplayMode === 'original'
            ? videoDisplayMode : 'fit'
        );
        if (result.ok) return;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
      }
      if (!cancelled) {
        showFloatingToast({ severity: 'warning', title: 'Chưa áp dụng được tỷ lệ Media3', message: 'Bề mặt video native chưa sẵn sàng hoặc nguồn không hỗ trợ đổi kiểu hiển thị.' });
      }
    };
    void applyNativeResizeMode();
    return () => { cancelled = true; };
  }, [videoTrack?.id, videoDisplayMode]);

  useEffect(() => {
    if (!isNativeAndroid() || !videoTrack?.directPlaybackUrl) return;
    let cancelled = false;
    const applyStoredSubtitleStyle = async () => {
      for (let attempt = 0; attempt < 16 && !cancelled; attempt++) {
        const tracks = await nativeGetVideoTracks();
        if (tracks.available) {
          await nativeSetVideoSubtitleStyle({
            fontSize: videoSubtitleFontSize,
            textColor: videoSubtitleColor,
            backgroundColor: videoSubtitleBackground,
          });
          return;
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
      }
    };
    void applyStoredSubtitleStyle();
    return () => { cancelled = true; };
  }, [videoTrack?.id, videoSubtitleFontSize, videoSubtitleColor, videoSubtitleBackground]);

  const applyVideoQuality = (mode: MediaQualityMode) => {
    const player = videoYtPlayerRef.current;
    if (!player || !videoYtReadyRef.current) {
      setVideoQualityNote('Đã lưu lựa chọn; sẽ áp dụng khi video sẵn sàng.');
      return;
    }
    try {
      const levels = player.getAvailableQualityLevels?.() || videoAvailableQualities;
      setVideoAvailableQualities((current) =>
        current.length === levels.length && current.every((value, index) => value === levels[index])
          ? current
          : levels
      );
      if (mode === 'auto-max') {
        // Prefer the highest level currently advertised by YouTube. YouTube may
        // still step down dynamically when bandwidth/device limits require it.
        const highest = bestAvailableYouTubeQuality(levels);
        if (highest) {
          player.setPlaybackQuality?.(highest);
          setVideoQualityNote(`Tự động ưu tiên mức cao nhất hiện có: ${qualityLabel(highest)}. YouTube vẫn có thể tự hạ khi mạng không đủ.`);
        } else {
          setVideoQualityNote('Tự động – ưu tiên cao nhất; đang chờ YouTube công bố các mức chất lượng.');
        }
        return;
      }
      const requested = youtubeQualityForMode(mode);
      const selected = requested && levels.includes(requested)
        ? requested
        : bestAvailableYouTubeQuality(levels);
      if (selected) {
        player.setPlaybackQuality?.(selected);
        setVideoQualityNote(
          requested && selected !== requested
            ? `Nguồn hiện tại chỉ hỗ trợ tối đa ${qualityLabel(selected)}.`
            : `Đang yêu cầu ${qualityLabel(selected)}. YouTube có thể tự điều chỉnh lại.`
        );
      } else {
        setVideoQualityNote('YouTube chưa công bố mức chất lượng khả dụng; đang dùng Auto.');
      }
    } catch {
      setVideoQualityNote('Nguồn hiện tại không cho phép thay đổi chất lượng thủ công.');
    }
  };

  const handleVideoQualityChange = (mode: MediaQualityMode) => {
    setVideoQuality(mode);
    saveMediaQualityPreference('video', mode);
    applyVideoQuality(mode);
  };

  // Apply the saved quality after the single YouTube iframe is ready and starts playing.
  // Direct Android streams use NativeVideoPlayerActivity's Media3 track selector instead.
  useEffect(() => {
    if (!videoTrack?.youtubeVideoId || !video.isPlaying) return;
    applyVideoQuality(videoQuality);
  }, [videoTrack?.id, video.isPlaying, videoQuality]);
  const hasMultipleMusic = music.queue.length > 1;
  const hasMultipleVideo = video.queue.length > 1;

  // Publish WebView-backed video state continuously to Android's existing MediaSession.
  // This keeps HONOR Live informed even when the user backgrounds the app without
  // first pressing the headphone-mode control. Native Media3 owns direct-file sessions.
  useEffect(() => {
    if (!isNativeAndroid() || !videoTrack || videoTrack.directPlaybackUrl) return;
    void nativeUpdateMediaSession({
      title: videoTrack.title || 'Video',
      artist: videoTrack.artist || videoTrack.sourceLabel || 'VĨ LƯƠNG BUSINESS',
      channel: 'video',
      playing: video.isPlaying,
      loading: video.isLoading,
      positionMs: Math.max(0, Math.round((video.currentTimeSec || 0) * 1000)),
      durationMs: Math.max(0, Math.round((video.durationSec || videoTrack.durationSec || 0) * 1000)),
      hasNext: video.currentIndex < video.queue.length - 1,
      hasPrevious: video.currentIndex > 0,
    }).catch((error) => {
      console.warn('[TabWeb] Không đồng bộ được Android MediaSession cho video.', error);
    });
  }, [
    videoTrack?.id,
    videoTrack?.title,
    videoTrack?.artist,
    videoTrack?.sourceLabel,
    videoTrack?.directPlaybackUrl,
    video.isPlaying,
    video.isLoading,
    video.currentTimeSec,
    video.durationSec,
    video.currentIndex,
    video.queue.length,
  ]);

  useEffect(() => {
    if (!isNativeAndroid() || !videoTrack || videoTrack.directPlaybackUrl || !video.isPlaying) return;
    void nativeSetWebViewMediaPlaybackActive(true).catch((error) => {
      console.warn('[TabWeb] Không duy trì được WebView media foreground service.', error);
    });
  }, [videoTrack?.id, videoTrack?.directPlaybackUrl, video.isPlaying]);

  return (
    <div className={standalonePlayerMode ? "w-full min-h-0 space-y-3 pb-3" : "space-y-4 pb-3"}>
      {!standalonePlayerMode && (
        <>
      {/* ======================== 1. TRÌNH PHÁT NHẠC (CHỈ HIỆN KHI ĐANG PHÁT / ĐƯỢC MỞ) ======================== */}
      {showMediaPlayer && musicTrack && playerState.activeChannel === 'music' && playerState.musicViewMode !== 'full' && (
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
                  {' · Engine: '}
                  {isNativeAndroid() && musicTrack.fullTrackAudioUrl
                    ? 'Native Media3 (Android)'
                    : isNativeAndroid() && musicTrack.youtubeVideoId
                      ? 'YouTube ID (Android không phát trong player này)'
                      : isNativeAndroid() && musicTrack.audioPreviewUrl
                        ? 'AAC Preview (Android đã chặn)'
                        : musicTrack.fullTrackAudioUrl
                          ? 'Web Audio · direct stream'
                          : musicTrack.youtubeVideoId
                            ? 'YouTube IFrame'
                            : musicTrack.audioPreviewUrl
                              ? 'Web Audio · AAC Preview'
                              : 'chưa xác định'}
                  {isDucked ? ' · Đang giảm âm nhường giọng Trợ lý' : ''}
                  {musicHideCountdownSec !== null ? ` · Tự ẩn sau ${musicHideCountdownSec}s` : ''}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => { setVideoPopupOpen(false); setVideoPopupCollapsed(false); setMediaViewMode('full'); }}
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
                onPointerDown={() => audioTaskManager.beginUserMediaVolumeDrag()}
                onPointerUp={() => audioTaskManager.endUserMediaVolumeDrag()}
                onPointerCancel={() => audioTaskManager.endUserMediaVolumeDrag()}
                onBlur={() => audioTaskManager.endUserMediaVolumeDrag()}
                onChange={(e) => {
                  const next = Math.max(0, Math.min(100, Math.round(Number(e.target.value))));
                  audioTaskManager.setUserMediaVolume(next);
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

        </>
      )}

      {/* Dedicated OnePlay route reuses the existing player and related queue only. */}
      {/* It is an app screen, not the Web tab and not automatic fullscreen. */}
      {showMediaPlayer && videoTrack && playerState.activeChannel === 'video' && (
        <>
          {videoHeadphoneMode && (
            <button
              type="button"
              onClick={() => { setVideoHeadphoneMode(false); setVideoPopupOpen(true); setVideoPopupCollapsed(false); }}
              className="fixed bottom-24 left-1/2 z-[2147483000] -translate-x-1/2 rounded-full border border-white/70 bg-slate-950/85 px-4 py-2 text-xs font-bold text-white shadow-xl backdrop-blur-xl"
              aria-label="Mở lại trình phát video đang chạy nền"
            >
              Đang phát nền · Mở trình phát
            </button>
          )}
          <VideoPlayerSurface
            ref={videoPopupRef}
            fullscreen={videoFullscreen}
            collapsed={videoPopupCollapsed}
            lockLandscape={videoLockLandscape}
            keepScreenOn={videoKeepScreenOn}
            data-no-tab-swipe="true"
            aria-label={standalonePlayerMode ? "OnePlay độc lập" : videoPopupOpen ? "Popup One Play" : "Trình phát One Play trong tab Web"}
            data-vl-video-player="true"
            data-vl-oneplay-ui="true"
            className={videoHeadphoneMode
              ? 'fixed left-[-10000px] top-0 z-[1] m-0 flex h-[180px] w-[320px] max-h-[180px] max-w-[320px] flex-col overflow-hidden rounded-none border-0 bg-black p-0 opacity-0 pointer-events-none'
              : videoFullscreen
                ? 'vl-video-fullscreen-shell fixed inset-0 z-[2147483000] m-0 flex h-[100dvh] w-[100vw] max-h-[100dvh] max-w-none flex-col overflow-hidden rounded-none border-0 bg-transparent p-0 text-white shadow-none'
                : videoPopupCollapsed
                ? 'fixed bottom-24 vl-float-above-bottom-nav left-1/2 z-[2147483000] m-0 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col gap-1 overflow-hidden rounded-[16px] border border-white/90 bg-gradient-to-br from-white/90 via-sky-100/90 to-indigo-200/90 p-1.5 text-blue-950 shadow-[0_12px_32px_rgba(65,85,180,.28)] backdrop-blur-2xl'
                : (standalonePlayerMode || assistantMovieSessionActive)
                  ? "vl-video-inline-compact relative mx-auto block aspect-video w-full max-w-none overflow-hidden rounded-[22px] border border-white/75 bg-gradient-to-br from-sky-100/55 via-indigo-100/45 to-violet-200/55 p-0 text-slate-900 shadow-[0_12px_34px_rgba(58,75,180,.18)] backdrop-blur-2xl"
                  : "vl-video-inline-compact relative mx-auto block aspect-[4/3] w-full max-w-[760px] overflow-hidden rounded-[22px] border border-white/75 bg-gradient-to-br from-sky-100/55 via-indigo-100/45 to-violet-200/55 p-0 text-slate-900 shadow-[0_12px_34px_rgba(58,75,180,.18)] backdrop-blur-2xl"}
          >

            {videoPopupCollapsed && videoPopupOpen && (
              <button
                type="button"
                data-vl-mini-player-resize="true"
                aria-label="Chạm để phóng to hoặc thu gọn; giữ và kéo để di chuyển mini-player"
                title="Chạm để đổi kích thước · Giữ và kéo để di chuyển"
                onPointerDown={handleMiniPlayerResizeStart}
                onPointerMove={handleMiniPlayerResizeMove}
                onPointerUp={handleMiniPlayerResizeEnd}
                onPointerCancel={handleMiniPlayerResizeEnd}
                onLostPointerCapture={() => { videoMiniPlayerResizeRef.current.active = false; videoMiniPlayerResizeRef.current.pointerId = -1; }}
                className="absolute bottom-0 right-0 z-[80] flex h-7 w-7 touch-none select-none items-center justify-center rounded-tl-xl border-l border-t border-rose-100/90 bg-gradient-to-br from-rose-300 via-red-600 to-rose-950 text-[19px] font-black leading-none text-white shadow-[-3px_-3px_12px_rgba(225,29,72,.42),inset_0_1px_2px_rgba(255,255,255,.85)] active:brightness-125"
                style={{ touchAction: 'none', cursor: 'move' }}
              >↘</button>
            )}
            {videoPopupCollapsed && videoPopupOpen && (
              <style>{`[data-vl-video-player="true"][data-vl-oneplay-ui="true"] { width: ${videoMiniPlayerWidth}px; }`}</style>
            )}
            {videoPopupCollapsed && (
              <div
                data-no-tab-swipe="true"
                className="flex min-w-0 items-center gap-1.5 px-0.5"
                onPointerDown={videoPopupOpen ? handleVideoPopupPointerDown : undefined}
                onPointerMove={videoPopupOpen ? handleVideoPopupPointerMove : undefined}
                onPointerUp={videoPopupOpen ? handleVideoPopupPointerUp : undefined}
                onPointerCancel={videoPopupOpen ? handleVideoPopupPointerCancel : undefined}
                onLostPointerCapture={videoPopupOpen ? handleVideoPopupPointerCancel : undefined}
                aria-label="Kéo để di chuyển mini-player"
                style={{ touchAction: 'none', cursor: 'grab' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[9px] font-extrabold leading-tight text-blue-950" title={videoTrack.title}>{videoTrack.title}</div>
                  <div className="truncate text-[8px] leading-tight text-blue-800/70">{videoTrack.artist || videoTrack.sourceLabel || 'Đang phát video'}</div>
                </div>
                <button type="button" onClick={() => void handleDownloadCurrentVideo()} aria-label="Tải video nếu nguồn cho phép" title="Tải video" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/85 bg-white/75 text-blue-800 shadow-sm"><Download className="h-3 w-3" /></button>
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => void enterVideoHeadphoneMode()} aria-label="Ẩn hình, tiếp tục phát âm thanh nền" title="Chế độ tai nghe" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-fuchsia-200/90 bg-gradient-to-br from-fuchsia-100 to-violet-200 text-violet-800 shadow-sm"><Headphones className="h-3 w-3" /></button>
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={async () => {
                  const currentTrack = getMediaPlayerState().video.currentTrack;
                  const isLocalMedia3 = Boolean(currentTrack?.id.startsWith('local-video-') && currentTrack?.directPlaybackUrl);
                  if (isLocalMedia3) {
                    const result = await nativeShowVideoOverlay();
                    if (!result.shown) showFloatingToast({ severity: 'warning', title: result.permissionRequired ? 'Cần cấp quyền cửa sổ nổi' : 'Video nổi', message: result.error || 'Không thể mở mini-player nổi.' });
                    return;
                  }
                  // YouTube/WebView video stays on Android system PiP. A WebView
                  // cannot be re-parented into WindowManager without breaking playback.
                  const result = await nativeEnterVideoPictureInPicture(false);
                  if (!result.entered) showFloatingToast({ severity: 'warning', title: 'Video nổi', message: result.error || 'Không thể mở PiP video trên thiết bị này.' });
                }} aria-label="Hiển thị video trên ứng dụng khác" title="Nổi trên ứng dụng khác" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-sky-200/90 bg-white/85 text-sky-800 shadow-sm"><Maximize2 className="h-3 w-3" /></button>
                <button type="button" onClick={(event) => { event.stopPropagation(); if (videoPopupRef.current) videoPopupRef.current.style.transform = ''; setVideoPopupCollapsed(false); }} aria-label="Mở bảng điều khiển đầy đủ" title="Mở rộng điều khiển" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/85 bg-white/75 text-blue-800 shadow-sm"><Maximize2 className="h-3 w-3" /></button>
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.preventDefault(); event.stopPropagation(); closeVideoPopup(true); }} aria-label="Ẩn mini-player, tiếp tục phát nền" title="Ẩn trình phát, tiếp tục phát nền" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/85 bg-white/75 text-blue-800 shadow-sm"><X className="h-3 w-3" /></button>
              </div>
            )}
            {!videoPopupCollapsed && !videoFullscreen && (
              <div
                data-no-tab-swipe="true"
                aria-label="Vuốt xuống để thu gọn video"
                title="Vuốt xuống để thu gọn"
                className="absolute left-0 right-0 top-0 z-40 h-5 touch-pan-y"
                onPointerDown={(event) => {
                  if (event.pointerType !== 'touch') return;
                  videoPopupDragRef.current.active = true;
                  videoPopupDragRef.current.startX = event.clientX;
                  videoPopupDragRef.current.startY = event.clientY;
                  try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* ignore */ }
                }}
                onPointerUp={(event) => {
                  if (!videoPopupDragRef.current.active) return;
                  const deltaY = event.clientY - videoPopupDragRef.current.startY;
                  const deltaX = Math.abs(event.clientX - videoPopupDragRef.current.startX);
                  videoPopupDragRef.current.active = false;
                  try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
                  if (deltaY > 56 && deltaY > deltaX * 1.2) {
                    setVideoPopupOpen(true);
                    setVideoPopupCollapsed(true);
                  }
                }}
                onPointerCancel={() => { videoPopupDragRef.current.active = false; }}
              />
            )}
            <div
              onPointerDown={videoPopupOpen ? handleVideoPopupPointerDown : undefined}
              onPointerMove={videoPopupOpen ? handleVideoPopupPointerMove : undefined}
              onPointerUp={videoPopupOpen ? handleVideoPopupPointerUp : undefined}
              onPointerCancel={videoPopupOpen ? handleVideoPopupPointerCancel : undefined}
              onLostPointerCapture={videoPopupOpen ? handleVideoPopupPointerCancel : undefined}
              data-vl-video-controls-top="true"
              className={`${videoPopupCollapsed ? 'hidden' : ''} ${videoFullscreen ? `absolute right-3 top-3 z-50 flex min-w-0 items-center justify-end gap-2 pointer-events-auto transition-opacity duration-300 ${videoFullscreenControlsVisible ? 'opacity-100' : 'pointer-events-none -translate-y-3 opacity-0'}` : 'hidden'}`}
            >
              {videoFullscreen && (
                <>
                  <span aria-label="ONE PLAY" className="mr-auto inline-flex h-9 items-center rounded-full border border-white/35 bg-white/10 px-3 text-[10px] font-black tracking-[0.16em] text-white shadow-lg backdrop-blur-xl">ONE PLAY</span>
                  <div className="relative vl-video-menu-anchor">
                    <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => { setVideoRateMenuOpen(false); setVideoRatioMenuOpen((open) => !open); }} aria-label="Chọn tỷ lệ khung hình" aria-expanded={videoRatioMenuOpen} title="Tỷ lệ" className="vl-video-3d-control vl-video-3d-ratio bg-white/10 flex h-12 w-12 flex-col items-center justify-center rounded-[15px] border border-sky-200/80 text-white shadow-[0_7px_18px_rgba(0,80,220,.42),inset_0_1px_2px_rgba(255,255,255,.75)]">
                      <Maximize2 className="h-5 w-5 drop-shadow-[0_2px_3px_rgba(0,0,0,.4)]" />
                      <span className="text-[8px] font-black leading-none">Tỷ lệ</span>
                    </button>
                    {videoRatioMenuOpen && (
                      <div role="menu" aria-label="Tùy chọn tỷ lệ video" className="vl-video-glass-menu absolute right-0 top-[calc(100%+9px)] z-[90] w-[min(220px,calc(100vw-28px))] p-1.5">
                        {([
                          ['fit', 'Vừa màn hình'],
                          ['fill', 'Lấp đầy'],
                          ['stretch', 'Kéo giãn'],
                          ['original', 'Nguyên tỷ lệ'],
                        ] as const).map(([mode, label]) => (
                          <button key={mode} type="button" role="menuitemradio" aria-checked={videoDisplayMode === mode} data-video-display-option={mode} onPointerDown={(event) => event.stopPropagation()} onClick={() => {
                            selectVideoDisplayMode(mode);
                            setVideoRatioMenuOpen(false);
                          }} className={`vl-video-glass-menu-item ${videoDisplayMode === mode ? 'is-selected' : ''}`}>
                            <span>{label}</span><span className="vl-video-glass-menu-check">{videoDisplayMode === mode ? '✓' : ''}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {videoTrack?.youtubeVideoId && (
                    <div className="relative vl-video-menu-anchor">
                      <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => { setVideoRatioMenuOpen(false); setVideoRateMenuOpen(false); setVideoQualityMenuOpen((open) => !open); }} aria-label="Chọn chất lượng video" aria-expanded={videoQualityMenuOpen} title={videoQualityNote || 'Chọn chất lượng video'} data-vl-video-quality="true" className="vl-video-3d-control vl-video-3d-quality bg-white/10 flex h-12 min-w-12 flex-col items-center justify-center rounded-[15px] border border-cyan-200/80 px-1.5 text-white shadow-[0_7px_18px_rgba(0,130,220,.42),inset_0_1px_2px_rgba(255,255,255,.75)]">
                        <MonitorPlay className="h-5 w-5 drop-shadow-[0_2px_3px_rgba(0,0,0,.45)]" />
                        <span className="max-w-[54px] truncate text-[8px] font-black leading-none">{(() => { const reported = videoYtPlayerRef.current?.getPlaybackQuality?.(); return reported && reported !== 'auto' ? qualityLabel(reported).replace(' (4K)', '') : videoQuality === 'auto-max' ? 'Auto' : qualityLabel(youtubeQualityForMode(videoQuality)).replace(' (4K)', ''); })()}</span>
                      </button>
                      {videoQualityMenuOpen && (
                        <div role="menu" aria-label="Chất lượng video" className="vl-video-glass-menu absolute right-0 top-[calc(100%+9px)] z-[90] max-h-[min(62vh,340px)] w-[min(190px,calc(100vw-24px))] overflow-y-auto p-1.5">
                          {VIDEO_QUALITY_OPTIONS.filter((option) => option.value !== 'hd1080-60' && (!option.yt || videoAvailableQualities.length === 0 || videoAvailableQualities.includes(option.yt))).map((option) => {
                            const selected = videoQuality === option.value || (option.value === 'hd1080' && videoQuality === 'hd1080-60');
                            return (
                              <button key={option.value} type="button" role="menuitemradio" aria-checked={selected} onPointerDown={(event) => event.stopPropagation()} onClick={() => { handleVideoQualityChange(option.value); setVideoQualityMenuOpen(false); }} className={`vl-video-glass-menu-item ${selected ? 'is-selected' : ''}`}>
                                <span>{option.label}</span><span className="vl-video-glass-menu-check">{selected ? '✓' : ''}</span>
                              </button>
                            );
                          })}
                          {videoQualityNote && <p className="px-2 py-1.5 text-[10px] leading-snug text-white/75">{videoQualityNote}</p>}
                        </div>
                      )}
                    </div>
                  )}
                  <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => void enterVideoHeadphoneMode()} aria-label="Chuyển video sang chế độ tai nghe" title="Chế độ tai nghe" className="vl-video-3d-control vl-video-3d-headphones bg-white/10 flex h-12 w-12 items-center justify-center rounded-[15px] border border-fuchsia-200/80 text-white shadow-[0_7px_18px_rgba(150,30,230,.42),inset_0_1px_2px_rgba(255,255,255,.75)]">
                    <Headphones className="h-6 w-6 drop-shadow-[0_2px_3px_rgba(0,0,0,.45)]" />
                  </button>
                  <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => { setUnifiedVideoFullscreen(false); setVideoPopupOpen(true); setVideoPopupCollapsed(true); }} aria-label="Thu nhỏ trình phát video" title="Thu nhỏ" className="vl-video-3d-control vl-video-3d-minimize bg-white/10 flex h-12 w-12 items-center justify-center rounded-[15px] border border-sky-200/80 text-white shadow-[0_7px_18px_rgba(0,80,220,.42),inset_0_1px_2px_rgba(255,255,255,.75)]">
                    <Minimize2 className="h-6 w-6 drop-shadow-[0_2px_3px_rgba(0,0,0,.45)]" />
                  </button>
                  <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
                    event.stopPropagation();
                    setVideoRatioMenuOpen(false);
                    setVideoRateMenuOpen(false);
                    setVideoQualityMenuOpen(false);
                    setVideoSettingsOpen((open) => !open);
                    revealVideoFullscreenControls();
                  }} aria-label="Cài đặt trình phát video" aria-expanded={videoSettingsOpen} title="Cài đặt"
                    className="vl-video-3d-control vl-video-3d-settings flex h-12 w-12 items-center justify-center rounded-[15px] border border-rose-100/90 bg-gradient-to-br from-rose-300 via-red-600 to-rose-950 text-white shadow-[0_7px_20px_rgba(225,29,72,.62),inset_0_1px_3px_rgba(255,255,255,.85)]">
                    <Settings className="h-6 w-6 drop-shadow-[0_2px_3px_rgba(0,0,0,.5)]" />
                  </button>
                  <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={closeStandaloneOnePlay} aria-label={standalonePlayerMode ? "Đóng OnePlay" : "Đóng cửa sổ trình phát"} title={standalonePlayerMode ? "Đóng OnePlay" : "Đóng cửa sổ trình phát"} className="vl-video-3d-control vl-video-3d-close bg-white/10 flex h-12 w-12 items-center justify-center rounded-[15px] border border-rose-200/80 text-white shadow-[0_7px_18px_rgba(220,40,80,.38),inset_0_1px_2px_rgba(255,255,255,.75)]">
                    <X className="h-6 w-6 drop-shadow-[0_2px_3px_rgba(0,0,0,.45)]" />
                  </button>
                </>
              )}
            </div>

            {videoFullscreen && videoSettingsOpen && (
              <aside data-vl-video-settings="true" role="dialog" aria-modal="false" aria-label="Cài đặt trình phát"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
                className="absolute right-3 top-[4.35rem] z-[110] flex max-h-[min(78dvh,560px)] w-[min(350px,calc(100vw-24px))] flex-col overflow-hidden rounded-[26px] border border-sky-100/40 bg-gradient-to-br from-slate-800/85 via-blue-950/80 to-indigo-950/85 text-white shadow-[0_18px_55px_rgba(0,0,0,.55),inset_0_1px_2px_rgba(255,255,255,.25)] backdrop-blur-2xl">
                <div className="flex items-center gap-3 border-b border-white/15 bg-gradient-to-r from-white/10 to-transparent px-4 py-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-100/80 bg-gradient-to-br from-rose-300 via-red-600 to-rose-950 text-white shadow-[0_0_18px_rgba(225,29,72,.5),inset_0_1px_3px_rgba(255,255,255,.8)]">
                    <Settings className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-black tracking-[.12em]">CÀI ĐẶT TRÌNH PHÁT</span>
                    <span className="block text-[9px] font-semibold tracking-[.16em] text-sky-100/60">LIQUID GLASS · RUBY</span>
                  </span>
                  <button type="button" onClick={() => { setVideoSettingsOpen(false); revealVideoFullscreenControls(); }} aria-label="Đóng cài đặt"
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white backdrop-blur-xl">×</button>
                </div>
                <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3">
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">PHÁT VIDEO</h3>
                    {renderRubyToggle('Tự phát video tiếp theo', 'Chuyển sang video kế khi video hiện tại kết thúc', videoAutoNextEnabled, toggleVideoAutoNext)}
                    {videoTrack.directPlaybackUrl && video.queue.length <= 1 && <p className="rounded-xl border border-amber-200/20 bg-amber-950/20 p-2 text-[9px] text-amber-100/80">Nguồn video trực tiếp hiện tại là một tệp riêng lẻ, không có danh sách bài kế tiếp để tự chuyển.</p>}
                    {renderRubyToggle('Phát lặp video hiện tại', 'Tua về đầu và phát lại thay vì chuyển video kế', videoRepeatEnabled, toggleVideoRepeat)}
                    {renderRubyToggle('Ghi nhớ vị trí đang xem', 'Lần mở lại video này sẽ tiếp tục tại vị trí đã xem', videoRememberPositionEnabled, toggleVideoRememberPosition)}
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 text-[11px] font-bold text-white">Bước tua nhanh</div>
                      <div className="flex gap-2">{[5, 10, 30].map((step) => <button key={step} type="button" aria-pressed={videoSeekStep === step} onClick={() => { setVideoSeekStep(step); try { localStorage.setItem('vl_video_seek_step', String(step)); } catch { /* Optional preference. */ } }} className={`flex-1 rounded-xl border px-2 py-2 text-[10px] font-bold ${videoSeekStep === step ? 'border-rose-100 bg-gradient-to-br from-rose-300 via-red-600 to-rose-900 text-white shadow-[0_0_12px_rgba(225,29,72,.35)]' : 'border-white/20 bg-white/5 text-white'}`}>{step} giây</button>)}</div>
                    </div>
                  </section>
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">ĐIỀU KHIỂN BẰNG CỬ CHỈ</h3>
                    {renderRubyToggle('Điều khiển bằng cử chỉ', 'Vuốt ngang để tua, vuốt dọc trái chỉnh sáng, phải chỉnh âm lượng; chụm để phóng to', videoGesturesEnabled, toggleVideoGestures)}
                    {renderRubyToggle('Chạm hai lần để phát/tạm dừng và tua', 'Chạm giữa để phát/tạm dừng; chạm hai lần cạnh trái/phải để tua theo bước đã chọn', videoDoubleTapEnabled, toggleVideoDoubleTap)}
                    {renderRubyToggle('Khóa cảm ứng khi xem phim', 'Chặn thao tác nhầm trên video; chạm nút MỞ KHÓA để sử dụng lại', videoTouchLocked, toggleVideoTouchLock)}
                    <p className="rounded-xl border border-sky-100/15 bg-slate-900/40 p-2 text-[10px] text-blue-100/70">Khi tắt cử chỉ, vuốt/chụm không đổi video. Nút điều khiển vẫn hoạt động; khóa cảm ứng là chế độ riêng.</p>
                  </section>
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">PHỤ ĐỀ & NGÔN NGỮ</h3>
                    <button type="button" onClick={() => void refreshNativeVideoTracks()} className="w-full rounded-xl border border-sky-100/25 bg-white/10 px-3 py-2 text-[10px] font-bold text-white">
                      {nativeVideoTracksLoading ? 'Đang đọc track…' : 'Quét phụ đề và ngôn ngữ nguồn'}
                    </button>
                    {nativeVideoTracks?.available ? (
                      <div className="space-y-1.5 rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                        <button type="button" onClick={() => void selectNativeVideoTrack(3, -1, -2)} className="w-full rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-left text-[10px] font-bold text-white">Phụ đề tự động</button>
                        <button type="button" onClick={() => void selectNativeVideoTrack(3, -1, -1)} className="w-full rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-left text-[10px] font-bold text-white">Tắt phụ đề</button>
                        {nativeVideoTracks.tracks.filter((track) => track.typeLabel === 'text').map((track) => (
                          <button key={`${track.groupIndex}-${track.trackIndex}`} type="button" disabled={!track.supported}
                            onClick={() => void selectNativeVideoTrack(track.type, track.groupIndex, track.trackIndex)}
                            className={`w-full rounded-lg border px-2 py-2 text-left text-[10px] ${track.selected ? 'border-rose-100 bg-rose-700/50 text-white' : 'border-white/15 bg-white/5 text-white/85'} disabled:opacity-40`}>
                            {track.label || track.language || 'Phụ đề'}{track.language ? ` · ${track.language}` : ''}{track.selected ? ' · Đang dùng' : ''}
                          </button>
                        ))}
                        {!nativeVideoTracks.tracks.some((track) => track.typeLabel === 'text') && <p className="text-[10px] text-amber-100/80">Nguồn Media3 này không có track phụ đề tích hợp.</p>}
                        <div className="border-t border-white/10 pt-2">
                          <div className="mb-1 text-[10px] font-bold text-white">Cỡ chữ phụ đề: {videoSubtitleFontSize}</div>
                          <input type="range" min="12" max="42" step="1" value={videoSubtitleFontSize}
                            onChange={(event) => setVideoSubtitleFontSize(Number(event.target.value))}
                            onPointerUp={() => void applyVideoSubtitleStyle(videoSubtitleFontSize, videoSubtitleColor, videoSubtitleBackground)}
                            className="w-full accent-rose-500" aria-label="Cỡ chữ phụ đề"/>
                          <div className="flex gap-1.5">
                            {(['white', 'yellow', 'cyan'] as const).map((color) => <button key={color} type="button" onClick={() => { setVideoSubtitleColor(color); void applyVideoSubtitleStyle(videoSubtitleFontSize, color, videoSubtitleBackground); }} className={`flex-1 rounded-lg border px-2 py-1.5 text-[9px] font-bold ${videoSubtitleColor === color ? 'border-rose-100 bg-rose-700/60' : 'border-white/15 bg-white/5'} ${color === 'yellow' ? 'text-yellow-200' : color === 'cyan' ? 'text-cyan-200' : 'text-white'}`}>{color === 'white' ? 'Trắng' : color === 'yellow' ? 'Vàng' : 'Xanh'}</button>)}
                          </div>
                          <div className="mt-1.5 flex gap-1.5">
                            {(['transparent', 'black', 'blue'] as const).map((bg) => <button key={bg} type="button" onClick={() => { setVideoSubtitleBackground(bg); void applyVideoSubtitleStyle(videoSubtitleFontSize, videoSubtitleColor, bg); }} className={`flex-1 rounded-lg border px-2 py-1.5 text-[9px] font-bold ${videoSubtitleBackground === bg ? 'border-rose-100 bg-rose-700/60 text-white' : 'border-white/15 bg-white/5 text-white/80'}`}>{bg === 'transparent' ? 'Trong' : bg === 'black' ? 'Nền đen' : 'Nền xanh'}</button>)}
                          </div>
                        </div>
                        <p className="text-[9px] text-blue-100/60">Các tùy chọn track và kiểu chữ áp dụng với Media3 native. YouTube iframe chỉ dùng phụ đề do YouTube kiểm soát.</p>
                      </div>
                    ) : (
                      <p className="rounded-xl border border-amber-200/20 bg-amber-950/25 p-3 text-[10px] leading-relaxed text-amber-100/85">{nativeVideoTracksError || 'Nguồn hiện tại không công khai track phụ đề. YouTube và luồng iframe tự quản lý phụ đề; ứng dụng không thể ép đọc track riêng.'}</p>
                    )}
                    <p className="text-[9px] text-blue-100/60">Dịch sang tiếng Việt chỉ dùng được khi nguồn có track tiếng Việt hoặc có phụ đề ngoài hợp lệ; chưa tự dịch lời thoại của mọi video. Đồng bộ phụ đề sớm/trễ chưa được triển khai. Các track YouTube do chính YouTube quản lý.</p>
                  </section>
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">ÂM THANH</h3>
                    {nativeVideoTracks?.available ? (
                      <div className="space-y-1.5 rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                        <button type="button" onClick={() => void selectNativeVideoTrack(1, -1, -1)} className="w-full rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-left text-[10px] font-bold text-white">Âm thanh tự động</button>
                        {nativeVideoTracks.tracks.filter((track) => track.typeLabel === 'audio').map((track) => (
                          <button key={`${track.groupIndex}-${track.trackIndex}`} type="button" disabled={!track.supported}
                            onClick={() => void selectNativeVideoTrack(track.type, track.groupIndex, track.trackIndex)}
                            className={`w-full rounded-lg border px-2 py-2 text-left text-[10px] ${track.selected ? 'border-rose-100 bg-rose-700/50 text-white' : 'border-white/15 bg-white/5 text-white/85'} disabled:opacity-40`}>
                            {track.label || track.language || 'Âm thanh'}{track.language ? ` · ${track.language}` : ''}{track.channelCount ? ` · ${track.channelCount} kênh` : ''}{track.selected ? ' · Đang dùng' : ''}
                          </button>
                        ))}
                        {!nativeVideoTracks.tracks.some((track) => track.typeLabel === 'audio') && <p className="text-[10px] text-amber-100/80">Nguồn không cung cấp lựa chọn nhiều đường tiếng.</p>}
                      </div>
                    ) : <p className="rounded-xl border border-amber-200/20 bg-amber-950/25 p-3 text-[10px] text-amber-100/85">{nativeVideoTracksError || 'Chọn track tiếng chỉ hỗ trợ nguồn Media3 native; YouTube iframe tự quản lý đường tiếng.'}</p>}
                    <p className="rounded-xl border border-sky-100/15 bg-slate-900/40 p-2 text-[10px] text-blue-100/70">Âm lượng chính vẫn theo phím âm lượng và STREAM_MUSIC của điện thoại. Tăng âm lượng vượt 100%, chỉnh trễ tiếng và đồng bộ âm thanh/hình ảnh chưa hỗ trợ đồng nhất cho mọi nguồn.</p>
                    <button type="button" onClick={() => void enterVideoHeadphoneMode()}
                      className="w-full rounded-xl border border-fuchsia-100/50 bg-gradient-to-br from-indigo-500/80 via-violet-700/80 to-fuchsia-950/90 px-3 py-2.5 text-[10px] font-black text-white shadow-[0_4px_14px_rgba(150,30,230,.3)]">
                      CHUYỂN SANG PHÁT ÂM THANH NỀN
                    </button>
                    <p className="text-[9px] text-blue-100/60">Video được ẩn, phiên phát và MediaSession vẫn tiếp tục chạy. Mở lại trình phát từ nút nổi khi cần.</p>
                    <p className="rounded-xl border border-amber-200/20 bg-amber-950/20 p-2 text-[9px] text-amber-100/80">Tăng âm lượng vượt mức hệ thống và đồng bộ lệch tiếng/hình chưa được triển khai cho mọi loại nguồn. Không hiển thị công tắc giả.</p>
                  </section>
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">MÀN HÌNH</h3>
                    {renderRubyToggle('Khóa xoay ngang', 'Giữ trình phát ở chiều ngang khi xem toàn màn hình', videoLockLandscape, toggleVideoLandscapeLock)}
                    {renderRubyToggle('Chống tắt màn hình', 'Giữ màn hình sáng trong lúc trình phát đang toàn màn hình', videoKeepScreenOn, toggleVideoKeepScreenOn)}
                    {renderRubyToggle('Tự ẩn thanh điều khiển', 'Ẩn sau 5 giây không thao tác', videoAutoHideEnabled, toggleVideoAutoHide)}
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-white"><span>Độ sáng màn hình</span><span>{videoBrightness}%</span></div>
                      <input type="range" min="1" max="100" step="1" value={videoBrightness} onChange={(event) => applyBrightness(Number(event.target.value))} className="w-full accent-rose-500" aria-label="Chỉnh độ sáng video"/>
                      <p className="mt-1 text-[9px] text-blue-100/60">Điều chỉnh độ sáng cửa sổ phát Android, không thay đổi độ sáng toàn hệ thống.</p>
                    </div>
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 text-[11px] font-bold text-white">Kiểu hiển thị</div>
                      <div className="grid grid-cols-2 gap-2">
                        {([
                          ['fit', 'Vừa màn hình'],
                          ['fill', 'Lấp đầy'],
                          ['stretch', 'Kéo giãn'],
                          ['original', 'Nguyên tỷ lệ'],
                        ] as const).map(([mode, label]) => (
                          <button key={mode} type="button" aria-pressed={videoDisplayMode === mode}
                            onClick={() => selectVideoDisplayMode(mode)}
                            className={`rounded-xl border px-2 py-2 text-[10px] font-bold transition-all ${videoDisplayMode === mode ? 'border-rose-100 bg-gradient-to-br from-rose-300 via-red-600 to-rose-900 text-white shadow-[0_0_12px_rgba(225,29,72,.4)]' : 'border-white/20 bg-white/5 text-white/80'}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 text-[11px] font-bold text-white">Tốc độ phát</div>
                      <div className="flex flex-wrap gap-2">
                        {availableVideoPlaybackRates.map((rate) => (
                          <button key={rate} type="button" aria-pressed={Math.abs(videoPlaybackRate - rate) < 0.01}
                            onClick={() => selectVideoPlaybackRate(rate)}
                            className={`rounded-full border px-3 py-1.5 text-[10px] font-extrabold ${Math.abs(videoPlaybackRate - rate) < 0.01 ? 'border-rose-100 bg-gradient-to-r from-rose-300 via-red-600 to-rose-900 text-white shadow-[0_0_12px_rgba(225,29,72,.45)]' : 'border-white/20 bg-white/5 text-white/80'}`}>
                            {rate}×
                          </button>
                        ))}
                      </div>
                      {!videoYtReadyRef.current && !videoTrack.directPlaybackUrl && <p className="mt-2 text-[9px] text-amber-100/80">Nguồn hiện tại chưa xác nhận hỗ trợ đổi tốc độ.</p>}
                    </div>
                  </section>
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">HẸN GIỜ TẮT</h3>
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 text-[10px] text-white/75">{videoSleepTimerMinutes ? `Sẽ tạm dừng sau ${videoSleepTimerMinutes} phút` : 'Chưa đặt hẹn giờ'}</div>
                      <div className="flex flex-wrap gap-2">
                        {[15, 30, 45, 60, 90].map((minutes) => (
                          <button key={minutes} type="button" onClick={() => setVideoSleepTimer(minutes)}
                            className="rounded-full border border-rose-100/50 bg-gradient-to-br from-rose-400/90 via-red-700/90 to-rose-950 px-3 py-1.5 text-[10px] font-bold text-white shadow-[0_3px_10px_rgba(225,29,72,.25)]">{minutes}p</button>
                        ))}
                        {videoSleepTimerMinutes !== null && <button type="button" onClick={() => setVideoSleepTimer(null)} className="rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-bold text-white">Hủy</button>}
                      </div>
                    </div>
                  </section>
                  <section className="space-y-2">
                    <h3 className="px-1 text-[10px] font-black tracking-[.18em] text-sky-200">NÂNG CAO</h3>
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 text-[11px] font-bold text-white">Bộ giải mã video (Media3)</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([
                          ['auto', 'Tự động'],
                          ['hardware', 'Phần cứng'],
                          ['software', 'Phần mềm'],
                        ] as const).map(([mode, label]) => (
                          <button key={mode} type="button" aria-pressed={videoDecoderMode === mode}
                            onClick={() => void changeVideoDecoderMode(mode)}
                            className={`rounded-xl border px-1 py-2 text-[9px] font-bold ${videoDecoderMode === mode ? 'border-rose-100 bg-gradient-to-br from-rose-300 via-red-600 to-rose-900 text-white shadow-[0_0_10px_rgba(225,29,72,.35)]' : 'border-white/15 bg-white/5 text-white/80'}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-2 text-[9px] text-blue-100/60">Chế độ này được áp dụng khi dịch vụ Media3 khởi tạo lại; không đổi decoder trực tiếp lúc video đang chạy và không tác động YouTube iframe.</p>
                    </div>
                    <div className="rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-white">Thông tin hình ảnh / codec</span>
                        <button type="button" onClick={() => void refreshNativeVideoTracks()} className="text-[9px] font-bold text-cyan-200">Làm mới</button>
                      </div>
                      {nativeVideoTracks?.available ? (
                        <>
                          <p className="text-[10px] leading-relaxed text-white/85">
                            {nativeVideoTracks.videoWidth || nativeVideoTracks.tracks.find((track) => track.typeLabel === 'video')?.width || '—'} × {nativeVideoTracks.videoHeight || nativeVideoTracks.tracks.find((track) => track.typeLabel === 'video')?.height || '—'}
                            {' · '}{nativeVideoTracks.tracks.find((track) => track.typeLabel === 'video')?.frameRate || '—'} FPS
                          </p>
                          <p className="break-all text-[9px] text-blue-100/65">
                            Codec: {nativeVideoTracks.tracks.find((track) => track.typeLabel === 'video')?.codecs || nativeVideoTracks.tracks.find((track) => track.typeLabel === 'video')?.mimeType || 'Chưa công bố'}
                          </p>
                          <p className="text-[9px] text-blue-100/65">Media3 · {nativeVideoTracks.playbackSpeed || videoPlaybackRate}×</p>
                        </>
                      ) : (
                        <p className="text-[10px] leading-relaxed text-amber-100/80">
                          {nativeVideoTracksError || 'Thông tin codec/FPS chỉ đọc được khi nguồn là Media3 native. YouTube iframe không cung cấp các trường này cho ứng dụng.'}
                        </p>
                      )}
                    </div>
                    <button type="button" onClick={() => void captureVideoFrame()}
                      disabled={!nativeVideoTracks?.available}
                      className="w-full rounded-xl border border-rose-100/50 bg-gradient-to-br from-rose-300 via-red-600 to-rose-950 px-3 py-2.5 text-[10px] font-black text-white shadow-[0_5px_15px_rgba(225,29,72,.35)] disabled:cursor-not-allowed disabled:opacity-40">
                      CHỤP ẢNH KHUNG HÌNH VIDEO
                    </button>
                    <p className="text-[9px] text-blue-100/60">Ảnh được lưu tại thư viện Pictures/ViLuongBusiness. Chụp màn hình video chỉ hỗ trợ bề mặt TextureView của Media3 native.</p>
                    <button type="button" onClick={() => {
                      if (window.confirm('Khôi phục toàn bộ cài đặt trình phát về mặc định?')) void resetVideoPlayerSettings();
                    }} className="w-full rounded-xl border border-white/20 bg-white/5 px-3 py-2.5 text-[10px] font-bold text-white/90">
                      KHÔI PHỤC CÀI ĐẶT MẶC ĐỊNH
                    </button>
                  </section>
                  <section className="space-y-1 rounded-2xl border border-sky-100/20 bg-slate-900/45 p-3">
                    <h3 className="text-[10px] font-black tracking-[.18em] text-sky-200">THÔNG TIN VIDEO</h3>
                    <p className="break-words text-[11px] font-semibold text-white">{videoTrack.title || 'Video đang phát'}</p>
                    <p className="text-[10px] text-white/65">{videoTrack.sourceLabel || videoTrack.artist || 'Nguồn video'}</p>
                    <p className="text-[10px] tabular-nums text-white/65">{formatMediaClock(video.currentTimeSec)} / {formatMediaClock(video.durationSec)}</p>
                  </section>
                </div>
              </aside>
            )}

            {videoFullscreen && videoTouchLocked && (
              <div data-vl-video-touch-lock="true" className="absolute inset-0 z-[120] flex items-start justify-center bg-black/5 pt-4 pointer-events-auto">
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
                  event.stopPropagation();
                  setVideoTouchLocked(false);
                  videoTouchLockedRef.current = false;
                  revealVideoFullscreenControls();
                }} className="rounded-full border border-rose-100/80 bg-gradient-to-br from-rose-300 via-red-600 to-rose-950 px-5 py-2.5 text-[11px] font-black text-white shadow-[0_5px_18px_rgba(225,29,72,.55)]">
                  MỞ KHÓA CẢM ỨNG
                </button>
              </div>
            )}

            <div
              data-video-display={videoDisplayMode}
              className={videoFullscreen
                ? 'vl-video-fullscreen-stage absolute inset-0 flex h-full min-h-0 w-full items-center justify-center overflow-hidden rounded-none border-0 bg-black shadow-none'
                : videoPopupCollapsed
                  ? 'relative block aspect-video w-full min-h-0 overflow-hidden rounded-[11px] border border-white/80 bg-black shadow-[0_5px_16px_rgba(15,23,70,.22)]'
                  : 'absolute inset-x-0 top-[54px] bottom-[34%] overflow-hidden rounded-[11px] border border-white/75 bg-transparent shadow-[0_5px_16px_rgba(15,23,70,.18)] ring-1 ring-blue-300/25'}
            >
              <div
                ref={videoYtHostRef}
                className={videoFullscreen
                  ? 'vl-video-fullscreen-host absolute inset-0 h-full w-full overflow-hidden bg-black'
                  : 'absolute inset-0 h-full w-full overflow-hidden bg-transparent'}
                style={videoFullscreen ? {
                  // In fullscreen, route every touch through the app-owned
                  // gesture layer above the cross-origin YouTube iframe. Iframe
                  // hit-testing can otherwise swallow taps/swipes on Android,
                  // leaving controls hidden and all custom gestures dead.
                  pointerEvents: 'none',
                  transform: `scale(${(videoDisplayMode === 'fill'
                    ? Math.max(
                        1,
                        (window.innerWidth / Math.max(1, window.innerHeight)) / (16 / 9),
                        (16 / 9) / (window.innerWidth / Math.max(1, window.innerHeight)),
                      )
                    : 1) * videoPinchZoom})`,
                  transformOrigin: 'center center',
                } : undefined}
              />
              {videoFullscreen && (videoSeekDraft !== null || videoBrightnessDraft !== null) && (
                <div className="pointer-events-none absolute left-1/2 top-1/2 z-40 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/25 bg-slate-950/55 px-5 py-3 text-center text-white shadow-2xl backdrop-blur-2xl">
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
                ref={videoGestureLayerRef}
                className="absolute inset-0 z-20 touch-none select-none"
                style={{
                  touchAction: videoFullscreen ? 'none' : 'auto',
                  WebkitUserSelect: 'none',
                  // Outside fullscreen, never sit above the cross-origin YouTube iframe:
                  // otherwise native play/pause, settings and iframe gestures are swallowed.
                  pointerEvents: videoFullscreen ? 'auto' : 'none',
                }}
                onPointerDown={(event) => {
                  // Touch gestures are handled by the non-passive native touch listeners
                  // below; pointer handlers own mouse/pen only to avoid double-seeking.
                  if (event.pointerType === 'touch') return;
                  if (videoFullscreen) beginVideoControlsInteraction();
                  handleVideoGestureStart(event);
                }}
                onPointerMove={(event) => { if (event.pointerType !== 'touch') handleVideoGestureMove(event); }}
                onPointerUp={(event) => { if (event.pointerType !== 'touch') handleVideoGestureEnd(event); }}
                onPointerCancel={(event) => {
                  if (event.pointerType === 'touch') return;
                  videoGestureRef.current = null;
                  clearVideoLongPress(true);
                  setVideoSeekDraft(null);
                  setVideoBrightnessDraft(null);
                  endVideoControlsInteraction();
                }}
                onLostPointerCapture={(event) => {
                  if (event.pointerType === 'touch') return;
                  videoGestureRef.current = null;
                  clearVideoLongPress(true);
                  setVideoSeekDraft(null);
                  setVideoBrightnessDraft(null);
                  endVideoControlsInteraction();
                }}
                aria-label="Vuốt ngang để tua, vuốt dọc bên trái để chỉnh sáng, bên phải để chỉnh âm lượng"
              />

              {!videoFullscreen && (
                <div className="absolute bottom-1 right-1 z-20 flex gap-1.5">
                  <span className="rounded-full border border-white/70 bg-slate-950/65 px-1.5 py-0.5 text-[8px] font-bold text-white backdrop-blur-xl">{formatMediaClock(video.durationSec)}</span>
                </div>
              )}
            </div>

            {videoPopupCollapsed && (
              <div className="flex flex-col gap-1 px-0.5 pb-0.5">
                <div className="flex items-center gap-1 text-[8px] font-bold tabular-nums text-blue-900">
                  <span className="shrink-0">{formatMediaClock(video.currentTimeSec)}</span>
                  <input
                    type="range"
                    min={0}
                    max={video.durationSec ?? 0}
                    step={0.5}
                    value={video.durationSec ? Math.min(videoSeekDraft ?? video.currentTimeSec, video.durationSec) : 0}
                    disabled={!video.durationSec}
                    onPointerDown={(event) => event.stopPropagation()}
                    onTouchStart={(event) => event.stopPropagation()}
                    onChange={(event) => { const next = Number(event.target.value); setVideoSeekDraft(next); seekVideoTo(next); }}
                    onPointerUp={() => setVideoSeekDraft(null)}
                    onPointerCancel={() => setVideoSeekDraft(null)}
                    aria-label="Tua video mini-player"
                    className="h-1 min-w-0 flex-1 cursor-pointer rounded-full accent-violet-600"
                  />
                  <span className="shrink-0">{formatMediaClock(video.durationSec)}</span>
                </div>
                <div className="flex items-center justify-center gap-2.5">
                  <button type="button" disabled={!hasMultipleVideo} onClick={handlePreviousVideoTrack} aria-label="Video trước" title="Video trước" className="vl-video-ruby-button !rounded-full h-7 w-7 shrink-0"><SkipBack className="h-3.5 w-3.5" /></button>
                  <button type="button" disabled={video.isLoading} onClick={() => toggleVideoPlayPause(true)} aria-label={video.isPlaying ? "Tạm dừng video" : "Phát video"} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white bg-gradient-to-br from-blue-500 to-violet-600 text-white shadow-[0_3px_10px_rgba(65,85,200,.35)] disabled:opacity-60">{video.isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : video.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />}</button>
                  <button type="button" disabled={!hasMultipleVideo} onClick={handleNextVideoTrack} aria-label="Video tiếp theo" title="Video tiếp theo" className="vl-video-ruby-button !rounded-full h-7 w-7 shrink-0"><SkipForward className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            )}

            <div data-vl-video-controls-bottom="true" data-vl-oneplay-controls="true" className={videoPopupCollapsed ? 'hidden' : videoFullscreen ? `absolute bottom-0 left-0 right-0 z-30 bg-transparent px-3 pb-[calc(env(safe-area-inset-bottom)+4px)] pt-1 transition-opacity duration-300 ${videoFullscreenControlsVisible ? 'opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}` : 'absolute bottom-0 left-0 right-0 z-30 h-[34%] overflow-hidden rounded-t-xl border-t border-white/65 bg-gradient-to-b from-sky-100/55 via-indigo-100/60 to-violet-200/70 px-2 pb-1 pt-2 text-blue-950 shadow-[0_-8px_24px_rgba(35,65,145,.16)] backdrop-blur-2xl'}>
              <div
                onPointerDown={() => { if (videoFullscreen) beginVideoControlsInteraction(); }}
                onPointerUp={() => endVideoControlsInteraction()}
                onPointerCancel={() => endVideoControlsInteraction()}
                onLostPointerCapture={() => endVideoControlsInteraction()}
                onTouchStart={() => { if (videoFullscreen) beginVideoControlsInteraction(); }}
                onTouchEnd={() => endVideoControlsInteraction()}
              >
                {videoFullscreen ? (
                  <div className="w-full space-y-1.5 text-white">
                    <div className="flex min-h-9 items-center justify-end gap-2.5">
                      <button type="button" disabled={!hasMultipleVideo} onClick={handlePreviousVideoTrack} aria-label="Video trước" className="flex h-8 w-8 items-center justify-center rounded-full border border-white/30 bg-white/15 text-white shadow-sm backdrop-blur-xl disabled:opacity-40"><SkipBack className="h-4 w-4" /></button>
                      <button type="button" disabled={video.isLoading} onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); }} onTouchStart={(event) => { event.stopPropagation(); }} onTouchEnd={(event) => { event.stopPropagation(); }} onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (!video.isLoading) toggleVideoPlayPause(true); }} aria-label={video.isPlaying ? 'Tạm dừng video' : 'Phát video'} className="pointer-events-auto relative z-50 flex h-9 w-9 touch-manipulation items-center justify-center rounded-full border border-rose-200/80 bg-gradient-to-br from-rose-400 via-red-600 to-rose-800 text-white shadow-[0_4px_16px_rgba(190,24,93,.45)] active:brightness-110 disabled:opacity-60">{video.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : video.isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}</button>
                      <button type="button" disabled={!hasMultipleVideo} onClick={handleNextVideoTrack} aria-label="Video tiếp theo" className="flex h-8 w-8 items-center justify-center rounded-full border border-white/30 bg-white/15 text-white shadow-sm backdrop-blur-xl disabled:opacity-40"><SkipForward className="h-4 w-4" /></button>
                      <div className="relative vl-video-menu-anchor">
                        <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => { setVideoRatioMenuOpen(false); setVideoRateMenuOpen((open) => !open); }} aria-label="Chọn tốc độ phát" aria-expanded={videoRateMenuOpen} className="flex h-8 min-w-[58px] items-center justify-center gap-1 rounded-full border border-white/40 bg-white/20 px-2 text-[11px] font-bold text-white shadow-sm backdrop-blur-xl">
                          {videoPlaybackRate.toFixed(2).replace(/0$/, '')}x <span aria-hidden="true" className="text-[10px] leading-none">⌄</span>
                        </button>
                        {videoRateMenuOpen && (
                          <div role="menu" aria-label="Tốc độ phát video" className="vl-video-glass-menu absolute bottom-[calc(100%+9px)] right-0 z-[90] w-[142px] p-1.5">
                            {availableVideoPlaybackRates.map((rate) => (
                              <button key={rate} type="button" role="menuitemradio" aria-checked={Math.abs(videoPlaybackRate - rate) < 0.01} onPointerDown={(event) => event.stopPropagation()} onClick={() => { applyVideoPlaybackRate(rate); setVideoRateMenuOpen(false); }} className={`vl-video-glass-menu-item ${Math.abs(videoPlaybackRate - rate) < 0.01 ? 'is-selected' : ''}`}>
                                <span>{rate.toFixed(2).replace(/0$/, '')}x</span><span className="vl-video-glass-menu-check">{Math.abs(videoPlaybackRate - rate) < 0.01 ? '✓' : ''}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => {
                        const nextMuted = !(videoMuted || savedVolume <= 0);
                        if (nextMuted) {
                          if (savedVolume > 0) videoLastAudibleVolumeRef.current = savedVolume;
                          videoMutedRef.current = true;
                          setVideoMuted(true);
                          audioTaskManager.setUserMediaVolume(0);
                        } else {
                          const restored = Math.max(0, Math.min(100, Math.round(videoLastAudibleVolumeRef.current)));
                          videoMutedRef.current = false;
                          setVideoMuted(false);
                          audioTaskManager.setUserMediaVolume(restored);
                        }
                      }} aria-label={videoMuted || savedVolume <= 0 ? "Bật tiếng video" : "Tắt tiếng video"} title={videoMuted || savedVolume <= 0 ? "Bật tiếng" : "Tắt tiếng"} className="flex h-8 w-8 items-center justify-center rounded-lg text-white/95">{videoMuted || savedVolume <= 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
                    </div>
                    <div className="vl-video-progress-glass flex min-w-0 items-center gap-2 text-[10px] font-semibold tabular-nums text-white/95">
                      <span className="w-10 shrink-0 text-left">{formatMediaClock(video.currentTimeSec)}</span>
                      <input
                        type="range"
                        min={0}
                        max={video.durationSec ?? 0}
                        step={0.5}
                        value={video.durationSec ? Math.min(videoSeekDraft ?? video.currentTimeSec, video.durationSec) : 0}
                        disabled={!video.durationSec}
                        style={{ background: `linear-gradient(90deg, #790d32 0%, #c8174d ${video.durationSec ? Math.max(0, Math.min(100, ((videoSeekDraft ?? video.currentTimeSec) / video.durationSec) * 100)) : 0}%, rgba(190, 220, 255, .22) ${video.durationSec ? Math.max(0, Math.min(100, ((videoSeekDraft ?? video.currentTimeSec) / video.durationSec) * 100)) : 0}%, rgba(190, 220, 255, .22) 100%)` }}
                        onPointerDown={(event) => { event.stopPropagation(); beginVideoControlsInteraction(); setVideoSeekDraft(video.currentTimeSec); }}
                        onTouchStart={(event) => event.stopPropagation()}
                        onChange={(event) => { const next = Number(event.target.value); setVideoSeekDraft(next); seekVideoTo(next); }}
                        onPointerUp={(event) => { event.stopPropagation(); setVideoSeekDraft(null); endVideoControlsInteraction(); }}
                        onPointerCancel={() => { setVideoSeekDraft(null); endVideoControlsInteraction(); }}
                        onBlur={() => { setVideoSeekDraft(null); endVideoControlsInteraction(); }}
                        aria-label="Thanh tiến trình video"
                        className="vl-video-fullscreen-seek h-2 min-w-0 flex-1 cursor-pointer rounded-full"
                      />
                      <span className="w-10 shrink-0 text-right">{formatMediaClock(video.durationSec)}</span>
                    </div>
                  </div>
                ) : (
                  <>

            <div className="vl-video-inline-meta">
              {video.errorMessage && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-[10px] font-semibold text-rose-700">{video.errorMessage}</p>
                  {video.errorMessage.includes('150') && videoTrack.youtubeVideoId && (
                    <button
                      type="button"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={async (event) => {
                        event.stopPropagation();
                        const opened = await nativeOpenExternalUrl(`https://www.youtube.com/watch?v=${encodeURIComponent(videoTrack.youtubeVideoId!)}`);
                        if (!opened) showFloatingToast({ severity: 'error', title: 'Không mở được YouTube', message: 'Anh kiểm tra ứng dụng YouTube hoặc trình duyệt mặc định trên điện thoại.' });
                      }}
                      className="shrink-0 rounded-full border border-sky-300/80 bg-sky-500/10 px-2.5 py-1 text-[10px] font-extrabold text-sky-800"
                      aria-label="Mở video bằng YouTube hoặc trình duyệt"
                    >
                      Mở YouTube
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={video.isLoading}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      retryVideoYtEngine();
                    }}
                    className="shrink-0 rounded-full border border-rose-300/70 bg-rose-500/10 px-2.5 py-1 text-[10px] font-extrabold text-rose-700 disabled:opacity-50"
                    aria-label="Thử tải lại trình phát video"
                  >
                    {video.isLoading ? 'Đang thử lại...' : 'Thử lại'}
                  </button>
                </div>
              )}
              
              <div className="vl-video-inline-toolbar flex min-w-0 items-center justify-between gap-1 text-[10px]">
                {!videoFullscreen && (
                  <>
                    <button type="button" disabled={!hasMultipleVideo} onClick={handlePreviousVideoTrack} aria-label="Video trước" title="Video trước" className="vl-video-ruby-button h-8 w-8 shrink-0"><SkipBack className="h-4 w-4" /></button>
                    <button type="button" disabled={video.isLoading} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.preventDefault(); event.stopPropagation(); toggleVideoPlayPause(true); }} aria-label={video.isPlaying ? 'Tạm dừng video' : 'Phát video'} title={video.isPlaying ? 'Tạm dừng' : 'Phát'} className="vl-video-ruby-button vl-video-ruby-primary h-9 w-9 shrink-0">{video.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : video.isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}</button>
                    <button type="button" disabled={!hasMultipleVideo} onClick={handleNextVideoTrack} aria-label="Video tiếp theo" title="Video tiếp theo" className="vl-video-ruby-button h-8 w-8 shrink-0"><SkipForward className="h-4 w-4" /></button>
                    <div className="relative vl-video-menu-anchor">
                      <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => { setVideoRatioMenuOpen(false); setVideoRateMenuOpen((open) => !open); }} aria-label="Chọn tốc độ phát" aria-expanded={videoRateMenuOpen} title="Tốc độ phát" className={`inline-flex h-7 min-w-[58px] shrink-0 items-center justify-center gap-1 rounded-full border border-white/30 bg-white/75 px-2 text-[11px] font-black shadow-sm ${videoPopupOpen ? 'text-white' : 'text-blue-950'}`}>
                        {videoPlaybackRate.toFixed(2).replace(/0$/, '')}x <span aria-hidden="true" className="text-[10px] leading-none">⌄</span>
                      </button>
                      {videoRateMenuOpen && (
                        <div role="menu" aria-label="Tốc độ phát video" className="vl-video-glass-menu absolute bottom-[calc(100%+8px)] right-0 z-[90] w-[142px] p-1.5">
                          {availableVideoPlaybackRates.map((rate) => (
                            <button key={rate} type="button" role="menuitemradio" aria-checked={Math.abs(videoPlaybackRate - rate) < 0.01} onPointerDown={(event) => event.stopPropagation()} onClick={() => { applyVideoPlaybackRate(rate); setVideoRateMenuOpen(false); }} className={`vl-video-glass-menu-item ${Math.abs(videoPlaybackRate - rate) < 0.01 ? 'is-selected' : ''}`}>
                              <span>{rate.toFixed(2).replace(/0$/, '')}x</span><span className="vl-video-glass-menu-check">{Math.abs(videoPlaybackRate - rate) < 0.01 ? '✓' : ''}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {videoTrack.youtubeVideoId && (
                      <select data-vl-video-quality="true" aria-label="Chất lượng video" title={videoQualityNote || 'Chọn chất lượng video'} value={videoQuality} onChange={(event) => handleVideoQualityChange(event.target.value as MediaQualityMode)} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} className="h-7 max-w-[112px] rounded-full border border-white/60 bg-white/75 px-2 text-[10px] font-extrabold text-blue-950 shadow-sm">
                        {VIDEO_QUALITY_OPTIONS.map((option) => <option key={option.value} value={option.value} className="text-slate-900">{option.label}</option>)}
                      </select>
                    )}
                    <details className="relative">
                                          <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full border border-white/50 bg-slate-900/80 text-white shadow-lg">⋯</summary>
                                          <div className="absolute right-0 top-10 z-50 min-w-[170px] rounded-xl border border-white/30 bg-slate-950/95 p-1.5 text-white shadow-2xl backdrop-blur-xl">
                                            <button type="button" onClick={() => void handleDownloadCurrentVideo()} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-white/10"><Download className="mr-2 inline h-3.5 w-3.5" />Tải video (nếu nguồn cho phép)</button>
                                            {!videoPopupOpen && <button type="button" onClick={() => void openChannelInExternal('video', 'youtube')} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-white/10"><ExternalLink className="mr-2 inline h-3.5 w-3.5" />Mở trên YouTube</button>}
                                            {videoPopupOpen && <button type="button" onClick={async () => { const currentTrack = playerState.video.currentTrack; const useNativeMedia3 = Boolean(currentTrack?.directPlaybackUrl); const result = await nativeEnterVideoPictureInPicture(useNativeMedia3); if (!result.entered) showFloatingToast({ severity: 'warning', title: 'Video nổi', message: result.error || 'Không thể mở video nổi trên thiết bị này.' }); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold hover:bg-white/10"><Maximize2 className="mr-2 inline h-3.5 w-3.5" />Phát nổi trên ứng dụng khác</button>}
                                          </div>
                                        </details>
                    {!videoFullscreen && <button type="button" onClick={(event) => enterVideoFullscreen(event)} aria-label="Phóng to video toàn màn hình" title="Phóng to toàn màn hình" className="vl-video-ruby-button h-8 w-8 shrink-0"><Maximize2 className="h-4 w-4" /></button>}
                  </>
                )}

                  {videoVolumeVisible && (
                  <>
                  <button type="button" onClick={() => {
                    const nextMuted = !(videoMuted || savedVolume <= 0);
                    if (nextMuted) {
                      if (savedVolume > 0) videoLastAudibleVolumeRef.current = savedVolume;
                      videoMutedRef.current = true;
                      setVideoMuted(true);
                      audioTaskManager.setUserMediaVolume(0);
                    } else {
                      const restored = Math.max(0, Math.min(100, Math.round(videoLastAudibleVolumeRef.current)));
                      videoMutedRef.current = false;
                      setVideoMuted(false);
                      audioTaskManager.setUserMediaVolume(restored);
                    }
                  }} onPointerDown={(event) => event.stopPropagation()} aria-label={videoMuted || savedVolume <= 0 ? "Bật tiếng video" : "Tắt tiếng video"} title={videoMuted || savedVolume <= 0 ? "Bật tiếng" : "Tắt tiếng"} className="vl-video-ruby-button h-7 w-7 rounded-[10px]">{videoMuted || savedVolume <= 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</button>
                  <input type="range" min={0} max={100} step={1} value={Math.max(0, Math.min(100, savedVolume))} onPointerDown={(event) => { event.stopPropagation(); audioTaskManager.beginUserMediaVolumeDrag(); beginVideoControlsInteraction(); }} onPointerUp={(event) => { event.stopPropagation(); audioTaskManager.endUserMediaVolumeDrag(); endVideoControlsInteraction(); }} onPointerCancel={(event) => { event.stopPropagation(); audioTaskManager.endUserMediaVolumeDrag(); endVideoControlsInteraction(); }} onBlur={() => audioTaskManager.endUserMediaVolumeDrag()} onTouchStart={(event) => { event.stopPropagation(); audioTaskManager.beginUserMediaVolumeDrag(); beginVideoControlsInteraction(); }} onTouchEnd={(event) => { event.stopPropagation(); audioTaskManager.endUserMediaVolumeDrag(); endVideoControlsInteraction(); }} onChange={(event) => {
                    const next = Math.max(0, Math.min(100, Math.round(Number(event.target.value))));
                    if (next > 0) { videoLastAudibleVolumeRef.current = next; videoMutedRef.current = false; setVideoMuted(false); }
                    else { videoMutedRef.current = true; setVideoMuted(true); }
                    audioTaskManager.setUserMediaVolume(next);
                  }} aria-label="Âm lượng riêng của video" className="vl-video-inline-volume w-10 accent-rose-500" />
                  <span className="hidden sm:inline">{savedVolume}%</span>
                  </>
                  )}
                </div>
              </div>


            <div className="vl-video-progress-glass vl-video-inline-progress-row mt-2 flex min-w-0 items-center gap-2 text-[9px] font-semibold tabular-nums text-blue-950/80">
              <span className="w-9 shrink-0 text-left">{formatMediaClock(video.currentTimeSec)}</span>
              <input type="range" min={0} max={video.durationSec ?? 0} step={0.5} value={video.durationSec ? Math.min(videoSeekDraft ?? video.currentTimeSec, video.durationSec) : 0} disabled={!video.durationSec} onPointerDown={(e) => { e.stopPropagation(); beginVideoControlsInteraction(); setVideoSeekDraft(video.currentTimeSec); }} onTouchStart={(e) => e.stopPropagation()} onChange={(e) => { const next = Number(e.target.value); setVideoSeekDraft(next); seekVideoTo(next); }} onPointerUp={(e) => { e.stopPropagation(); setVideoSeekDraft(null); endVideoControlsInteraction(); }} onPointerCancel={() => { setVideoSeekDraft(null); endVideoControlsInteraction(); }} onBlur={() => { setVideoSeekDraft(null); endVideoControlsInteraction(); }} aria-label="Tua video" className="h-2 min-w-0 flex-1 cursor-pointer rounded-full accent-violet-600" />
              <span className="w-9 shrink-0 text-right">{formatMediaClock(video.durationSec)}</span>
            </div>
            {!videoFullscreen && (
              <div className="vl-video-inline-external flex flex-wrap items-center justify-center gap-2 pt-2">
                <button type="button" onClick={() => void openChannelInExternal('video', 'youtube')} className="rounded-full border border-cyan-100/30 bg-white/10 px-3 py-1.5 text-[10px] font-bold text-white shadow-lg backdrop-blur-xl"><ExternalLink className="mr-1 inline h-3 w-3" />Mở trên YouTube</button>
              </div>
            )}
                  </>
                )}
              </div>
            </div>
          </VideoPlayerSurface>

          {!videoFullscreen && !videoHeadphoneMode
            && (video.queue.length > 1 || Boolean(videoTrack.youtubeVideoId && relatedVideosHasMore)) && (
            <section
              data-no-tab-swipe="true"
              aria-label="Video liên quan"
              className="app-card-muted mt-1 min-h-0 overflow-y-auto overscroll-y-contain rounded-2xl border border-white/60 p-3"
              style={{
                height: relatedVideosPanelHeight,
                maxHeight: 'none',
                flex: '0 0 auto',
                touchAction: 'pan-y',
                overscrollBehaviorY: 'contain',
                WebkitOverflowScrolling: 'touch',
              }}
              ref={relatedVideosScrollRef}
              onTouchStart={(event) => {
                relatedVideosUserLoadTriggeredRef.current = false;
                relatedVideosLastObservedScrollTopRef.current = event.currentTarget.scrollTop;
                event.stopPropagation();
              }}
              onTouchMove={(event) => event.stopPropagation()}
              onScroll={(event) => {
                const element = event.currentTarget;
                const scrollTop = element.scrollTop;
                const previousScrollTop = relatedVideosLastObservedScrollTopRef.current;
                relatedVideosLastObservedScrollTopRef.current = scrollTop;
                if (scrollTop <= 0
                    || Math.abs(scrollTop - relatedVideosVirtualScrollTopRef.current) >= RELATED_VIDEO_ROW_PITCH * 2) {
                  relatedVideosVirtualScrollTopRef.current = scrollTop;
                  setRelatedVideosVirtualScrollTop(scrollTop);
                }
                const remaining = element.scrollHeight - scrollTop - element.clientHeight;
                // Fetch only when the user moves down toward the end. Scrolling
                // back up near the bottom must never drain more continuation pages.
                if (scrollTop > previousScrollTop + 1
                    && remaining < 180
                    && !relatedVideosUserLoadTriggeredRef.current
                    && !relatedVideosLoadingRef.current) {
                  relatedVideosUserLoadTriggeredRef.current = true;
                  void loadMoreRelatedVideosRef.current?.();
                }
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold">Video liên quan</h3>
                <span className="shrink-0 text-[10px] font-semibold app-text-muted">Vuốt lên xuống để xem thêm</span>
              </div>
              <div className="flex flex-col gap-2">
                {relatedVideoWindow.topSpacerHeight > 0 && (
                  <div aria-hidden="true" style={{ height: relatedVideoWindow.topSpacerHeight }} />
                )}
                {Array.from(
                  { length: relatedVideoWindow.end - relatedVideoWindow.start },
                  (_, offset) => {
                    const visibleIndex = relatedVideoWindow.start + offset;
                    const queueIndex = relatedVideoCurrentQueueIndex >= 0
                      && visibleIndex >= relatedVideoCurrentQueueIndex
                      ? visibleIndex + 1 : visibleIndex;
                    const item = video.queue[queueIndex];
                    if (!item) return null;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-no-tab-swipe="true"
                        onClick={() => {
                          const started = playVideoTrackList(video.queue, queueIndex);
                          if (started) {
                            setVideoHeadphoneMode(false);
                            setVideoPopupOpen(true);
                            setVideoPopupCollapsed(false);
                          }
                        }}
                        className="vl-related-video-item h-[74px] w-full min-w-0 shrink-0 flex items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-white/45 active:bg-white/60"
                        style={{ height: RELATED_VIDEO_ROW_HEIGHT }}
                      >
                        <div className="relative h-[62px] w-[110px] shrink-0 overflow-hidden rounded-lg border border-white/70 bg-slate-900/90 shadow-sm">
                          {item.thumbnailUrl ? (
                            <img
                              src={item.thumbnailUrl}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                              onError={(event) => {
                                event.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/85">
                              <Film className="h-5 w-5" />
                            </div>
                          )}
                          <span className="absolute inset-0 flex items-center justify-center bg-black/10">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/80 bg-slate-950/55 text-white">
                              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                            </span>
                          </span>
                        </div>
                        <span className="min-w-0 flex-1">
                          <span className="block line-clamp-2 text-xs font-extrabold leading-snug">{item.title}</span>
                          <span className="mt-1 block truncate text-[10px] app-text-muted">{item.artist || item.sourceLabel || 'Video đề xuất'}</span>
                        </span>
                      </button>
                    );
                  },
                )}
                {relatedVideoWindow.bottomSpacerHeight > 0 && (
                  <div aria-hidden="true" style={{ height: relatedVideoWindow.bottomSpacerHeight }} />
                )}
              </div>
              {relatedVideosHasMore && !relatedVideosLoading
                  && relatedVideosAutoFillPagesRef.current >= 2
                  && !relatedVideosLoadError && (
                <button
                  type="button"
                  data-no-tab-swipe="true"
                  onClick={() => void loadMoreRelatedVideos(true)}
                  className="mt-2 w-full rounded-xl border border-white/60 bg-white/25 px-3 py-2 text-[10px] font-semibold app-text-muted active:bg-white/45"
                >
                  Tải thêm video liên quan
                </button>
              )}
              {relatedVideosLoading && (
                <div className="flex items-center justify-center gap-2 py-3 text-[11px] font-semibold app-text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang tải video tiếp theo...
                </div>
              )}
              {Boolean(relatedVideosLoadError) && relatedVideosHasMore && !relatedVideosLoading && (
                <>
                  <div
                    data-no-tab-swipe="true"
                    role="status"
                    className="mt-2 rounded-lg border border-rose-200/70 bg-rose-50/70 px-3 py-2 text-[11px] leading-relaxed text-rose-800"
                  >
                    {relatedVideosLoadError}
                  </div>
                  <button
                  type="button"
                  data-no-tab-swipe="true"
                  onClick={() => void loadMoreRelatedVideos(true)}
                  className="mt-2 w-full rounded-xl border border-white/70 bg-white/45 px-3 py-2 text-xs font-bold text-blue-700 shadow-sm active:scale-[.99]"
                >
                    Thử tải video tiếp theo
                  </button>
                </>
              )}
              {!relatedVideosHasMore && !relatedVideosLoading && videoTrack.youtubeVideoId && (
                <div className="py-3 text-center text-[10px] font-semibold app-text-muted">
                  Đã hiển thị hết video YouTube phù hợp.
                </div>
              )}
            </section>
          )}
        </>
      )}

      {!standalonePlayerMode && (
        <>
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
                          onClick={() => setPlaceMap({ address: place.directionsQuery || place.address, name: place.name })}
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

      {placeMap && (
        <OsmMapModal
          isOpen={Boolean(placeMap)}
          destinationAddress={placeMap.address}
          destinationLabel={placeMap.name}
          onClose={() => setPlaceMap(null)}
        />
      )}

      {/* ======================== 4. TRÌNH DUYỆT WEB TOÀN MÀN HÌNH (MẶC ĐỊNH) ======================== */}
      <AssistantMiniBrowser
        ref={miniBrowserRef}
        open={showMiniBrowser}
        isTabActive={isTabActive}
        fullScreenMode
        bottomNavHidden={bottomNavHidden}
        onFullScreenChange={onBrowserFullScreenChange}
        disableBackHandler={assistantMovieSessionActive}
        onContentScroll={onUserScroll}
        onContentSwipe={onContentSwipe}
        onClose={onCloseMiniBrowser}
        onStatusToast={(msg) =>
          showFloatingToast({
            severity: 'info',
            title: 'Trình duyệt Web',
            message: msg,
          })
        }
      />
        </>
      )}
    </div>
  );
};
