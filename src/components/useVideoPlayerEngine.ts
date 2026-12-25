import { useEffect, useRef, useState } from 'react';
import { audioTaskManager, MediaPlaybackController } from '../services/audioTaskManager';
import {
  _updateChannelTelemetry, getMediaPlayerState, markChannelPlaybackEnded,
  MediaPlayerState, nextVideoTrack, subscribeMediaPlayerCommands,
} from '../services/mediaPlayerStore';
import { loadYouTubeIframeApi, YTPlayerInstance } from './LiquidMediaPlayer';
import { isNativeAndroid } from '../utils/capacitorBridge';

const VIDEO_PLAYBACK_RATES = [1, 1.25, 1.5, 1.75, 2] as const;
type Args = {
  playerState: MediaPlayerState;
  savedVolume: number;
  videoMuted: boolean;
  videoPlaybackRate: number;
  setVideoPlaybackRate: (rate: number) => void;
  setAvailableVideoPlaybackRates: (rates: number[]) => void;
};

export function useVideoPlayerEngine({ playerState, savedVolume, videoMuted, videoPlaybackRate, setVideoPlaybackRate, setAvailableVideoPlaybackRates }: Args) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const forcePlayOnRetryRef = useRef(false);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const resumeSnapshotRef = useRef<{ trackId: string; currentTimeSec: number; wasPlaying: boolean } | null>(null);
  const activeTrackRef = useRef(playerState.video.currentTrack);
  const isPlayingRef = useRef(false);
  const pauseRequestedByInterruptRef = useRef(false);
  const configRef = useRef({ savedVolume, videoMuted, videoPlaybackRate });
  configRef.current = { savedVolume, videoMuted, videoPlaybackRate };
  activeTrackRef.current = playerState.video.currentTrack;
  isPlayingRef.current = playerState.video.isPlaying;

  const stopEngine = () => {
    pauseRequestedByInterruptRef.current = false;
    isPlayingRef.current = false;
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
    // Native MediaPlayer path; use the manager's live duck state rather than
    // React's possibly one-render-old saved-volume snapshot.
    const androidTransientGain = audioTaskManager.isDucked() ? 20 : 100;
    try {
      player.setVolume(isNativeAndroid() ? androidTransientGain : effectiveVolume);
      if (configRef.current.videoMuted || effectiveVolume <= 0) player.mute?.();
      else player.unMute?.();
    } catch { /* Retry on next native volume synchronization tick. */ }
  };

  useEffect(() => {
    const track = playerState.video.currentTrack;
    if (!track || !track.playableInApp || track.isSearchOnly || !track.youtubeVideoId) {
      stopEngine(); resumeSnapshotRef.current = null; return;
    }
    if (playerState.activeChannel !== 'video') { stopEngine(); return; }
    if (resumeSnapshotRef.current?.trackId !== track.id) resumeSnapshotRef.current = null;
    const resumeSnapshot = resumeSnapshotRef.current;
    let cancelled = false;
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
      const YT = await loadYouTubeIframeApi();
      if (cancelled || !hostRef.current) return;
      if (!YT?.Player) {
        _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Không tải được trình phát YouTube trong ứng dụng. Bấm "Mở trên YouTube" để xem ngay.' });
        return;
      }
      const mountEl = document.createElement('div');
      mountEl.className = 'w-full h-full';
      hostRef.current.innerHTML = '';
      hostRef.current.appendChild(mountEl);
      try {
        playerRef.current = new YT.Player(mountEl, {
          videoId: track.youtubeVideoId!, width: '100%', height: '100%',
          playerVars: { autoplay: 1, playsinline: 1, mute: 0, enablejsapi: 1, rel: 0, modestbranding: 1, controls: 0, origin: window.location.origin },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              readyRef.current = true;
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
                if (resumeSnapshot?.trackId === track.id) {
                  if (resumeSnapshot.currentTimeSec > 0) event.target.seekTo(resumeSnapshot.currentTimeSec, true);
                  resumeSnapshotRef.current = null;
                  if (resumeSnapshot.wasPlaying || forcePlayAfterRetry) event.target.playVideo();
                  else event.target.pauseVideo();
                } else event.target.playVideo();
              } catch { /* Autoplay may be blocked. */ }
            },
            onStateChange: (event) => {
              if (cancelled) return;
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
            },
            onPlaybackRateChange: (event) => { if (!cancelled && Number.isFinite(event.data)) setVideoPlaybackRate(event.data); },
            onError: () => {
              if (cancelled) return;
              audioTaskManager.notifyMediaPlaybackState(false, false);
              _updateChannelTelemetry('video', { isPlaying: false, isLoading: false, errorMessage: 'Video này hạn chế nhúng trực tiếp hoặc cần mạng ổn định. Dùng nút "Mở trên YouTube" để xem ngay.' });
            },
          },
        });
      } catch {
        _updateChannelTelemetry('video', { isLoading: false, isPlaying: false, errorMessage: 'Không khởi tạo được trình phát video YouTube.' });
      }
    };
    void mount();
    return () => {
      cancelled = true;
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
  }, [playerState.video.currentTrack?.id, playerState.activeChannel, retryVersion]);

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

  useEffect(() => subscribeMediaPlayerCommands((command) => {
    if (command.target !== 'video') return;
    const track = activeTrackRef.current;
    if (command.type === 'stop') { stopEngine(); return; }
    if (!track || !playerRef.current || !readyRef.current) return;
    if (command.type === 'play') {
      audioTaskManager.notifyMediaPlaybackState(true, Boolean(command.byUser));
      try { applyVolume(audioTaskManager.getEffectiveMediaVolume()); playerRef.current.playVideo(); } catch { /* Ignore. */ }
    } else if (command.type === 'pause') {
      audioTaskManager.notifyMediaPlaybackState(false, Boolean(command.byUser));
      try { playerRef.current.pauseVideo(); _updateChannelTelemetry('video', { isPlaying: false, isLoading: false }); } catch { /* Ignore. */ }
    } else if (command.type === 'seek') {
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
