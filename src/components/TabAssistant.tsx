import { App as CapApp } from '@capacitor/app';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { VIETNAMESE_BANKS } from '../data/banks';
import {
  AppSettings,
  BankAccountSaved,
  ChatMessage,
  Customer,
  GlobalErrorAlert,
  InventoryItem,
  LearnedHabits,
  LotteryResultPayload,
  NotificationItem,
  Order,
  TabId,
  VoiceOrderDraft,
} from '../types/app';
import {
  attachDoubleShakeListener,
  buildPlaceCardsFromQuery,
  buildShoppingItemsForProduct,
  canPlayAnyTingNow,
  createAmbientNoiseMonitor,
  detectLocalIntent,
  detectSemanticShoppingOffline,
  extractAfterWakeWord,
  fetchLiveWeatherVietnam,
  generateOfflineAssistantReply,
  getGlobalSelfAudioState,
  isExactWakeWord,
  isSelfAudio,
  isStopMusicCommand,
  openDeepLink,
  playTingSound,
  requestAecMicrophone,
  setGlobalSelfAudioState,
  stripAccentsLower,
} from '../utils/assistantEngine';
import { getEffectiveGeminiKey } from '../services/serviceKeys';
import {
  BackgroundAssistantStatusSnapshot,
  createUnifiedSpeechRecCtor,
  getBrowserSpeechRecCtor,
  isNativeAndroid,
  nativeGetCurrentGps,
  nativeGetRecentNotifications,
  nativeLookupContactPhone,
  nativeOpenApp,
  nativeOpenZalo,
  nativeSetFlashlight,
  nativeSetRingerMode,
  nativeRequestRingerPolicyAccess,
  nativeOpenWifiPanel,
  nativeOpenBluetoothSettings,
  nativeStopAssistantSpeechOnly,
  nativeRequestEnableBluetooth,
  nativeOpenSmsComposer,
  nativeSetDeviceAlarm,
  nativeSetDeviceTimer,
  nativeOpenCalendarEvent,
  nativeOpenSystemSettings,
  nativeOpenHomeScreen,
  nativeGetSystemVolume,
  nativeSetSystemVolume,
  nativeResolveAssistantBrowserCommand,
  nativeSetWebViewMediaPlaybackActive,
} from '../utils/capacitorBridge';
import { formatVND } from '../utils/format';
import {
  formatDateVietnameseSpeech,
  formatVNMoneySpeech,
  getVoiceRuntimeState,
  speakVietnamese,
  subscribeVoiceRuntime,
  unlockAudioForSpeech,
  VoiceRuntimeState,
} from '../utils/tts';
import {
  applyVoiceDraftEdit,
  isVoiceOrderCreationCommand,
  parseIncomingTransferNotification,
  parseVoiceOrderDraft,
} from '../utils/voiceBusinessParser';
import {
  findInquiryByCustomerName,
  getLatestActiveInquiry,
  matchCustomersByName,
  updateCustomerInquiryStatus,
} from '../utils/customerInquiryStore';
import { Film, Globe, Music2, PlayCircle, Trash2, X } from 'lucide-react';
import { AssistantMiniBrowserHandle } from './AssistantMiniBrowser';
import { ActiveEmbedState } from './TabWeb';
import {
  BrowserAction,
  parseAssistantBrowserAction,
} from '../utils/browserActionEngine';
import { Icon3D } from './Icon3D';
import { VLAssistantLogo } from './VLAssistantLogo';
import { LiquidToggle } from './LiquidControls';
import {
  AllApiKeysExhaustedError,
  executeUnifiedAssistantTurn,
  getApiKeySummaryStats,
  getLastLiveAiStatus,
  hasConfiguredClientSlots,
  initApiKeyManagerVault,
  isNetworkConnected,
  LiveAiStatusSnapshot,
  ONLINE_AI_TIMEOUT_MS,
  probeOnlineAiConnectivity,
  subscribeApiKeyManager,
  subscribeLiveAiStatus,
} from '../services/apiKeyManager';
import {
  audioTaskManager,
  classifySpeechError,
  decidePostTtsFollowUp,
  isGoodbyeTranscript,
  VOICE_POST_TTS_ECHO_COOLDOWN_MS,
} from '../services/audioTaskManager';
import {
  closeAndStopMedia,
  getMediaPlayerState,
  resumeMusic,
  resumeVideo,
  nextTrack,
  openCurrentInExternal,
  pauseMedia,
  prevTrack,
  resumeMedia,
  setMediaViewMode,
  subscribeMediaPlayerState,
  playOrSearchMedia,
  playVideoTrackList,
  playMusicTrackList,
} from '../services/mediaPlayerStore';
import {
  lookupLotteryPublic,
  lookupNewsRss,
  lookupOpenKnowledge,
  lookupPlacesPublic,
  lookupProductsPublic,
  sanitizeTextForTts,
} from '../services/publicWebLookup';
import { showCapsuleNotice, triggerOpenDiagnosticsDrawer } from '../services/toastBus';
import { openMediaExternalOption } from '../services/mediaSearchService';
import { reportMediaPlaybackError } from '../services/mediaCrashDiagnostics';
import {
  AI_MAX_TRANSIENT_RETRIES,
  AiErrorCategory,
  ClassifiedAiError,
  classifyAiError,
  delayWithBackoff,
  getApiBaseUrl,
  logAiDiagnostic,
  resolveApiUrl,
} from '../utils/aiDiagnostics';

interface TabAssistantProps {
  settings: AppSettings;
  messages: ChatMessage[];
  orders: Order[];
  customers: Customer[];
  inventory: InventoryItem[];
  savedBank: BankAccountSaved;
  notifications: NotificationItem[];
  onAddMessage: (msg: ChatMessage) => void;
  onClearChat: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSpeakText: (text: string, onEnd?: () => void) => void;
  onReadNotifications: () => void;
  onSaveVoiceOrder: (
    payload: Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'>
  ) => Order;
  onNavigateTab: (tab: TabId, options?: { assistantMovieSession?: boolean }) => void;
  onOpenOrderInvoice: (
    order: Order,
    opts?: { openBluetooth?: boolean; autoSaveJpg?: boolean }
  ) => void;
  onDeleteOrder: (orderId: string) => void;
  onClearTodayNotifications: () => void;
  onReadSingleNotification: (item: NotificationItem) => void;
  learnedHabits?: LearnedHabits | null;
  externalCommand?: string | null;
  onConsumeExternalCommand?: () => void;
  onReportAppError?: (kind: GlobalErrorAlert['kind'], customMsg?: string) => void;
  onOpenSettingsApiKeyGuide?: () => void;
  isTabActive?: boolean;
  bgAssistantActive?: boolean;
  nativeBgStatus?: BackgroundAssistantStatusSnapshot | null;
  micPaused?: boolean;
  pocketPaused?: boolean;
  onToggleBackgroundAssistant?: (nextVal: boolean) => Promise<void> | void;
  onTogglePauseMic?: () => void;
  onResumeMic?: () => void;
  onTurnOffAllMic?: () => Promise<void> | void;
  showMiniBrowser: boolean;
  onSetShowMiniBrowser: React.Dispatch<React.SetStateAction<boolean>>;
  miniBrowserRef: React.RefObject<AssistantMiniBrowserHandle | null>;
  activeEmbed: ActiveEmbedState | null;
  onSetActiveEmbed: React.Dispatch<React.SetStateAction<ActiveEmbedState | null>>;
  onSetWebMediaPlayerVisible: (visible: boolean) => void;
  assistantMediaSafeMode: boolean;
  onSetAssistantMediaSafeMode: (active: boolean) => void;
  onOpenDedicatedMediaPlayer: (kind: 'music' | 'oneplay') => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: {
    resultIndex: number;
    results: ArrayLike<{
      isFinal: boolean;
      0: { transcript: string };
    }>;
  }) => void;
  onerror: (e?: { error?: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
}

function isShoppingOrSuggestionQuery(rawText: string): boolean {
  const norm = stripAccentsLower(rawText);
  if (detectSemanticShoppingOffline(rawText)) return true;
  return /\b(goi y tim san pham|goi y noi ban|tim noi ban|noi ban|shop nao ban|mua o dau|cho mua|san pham nao|gia bao nhieu)\b/.test(
    norm
  );
}

async function getQuickGpsForMaps(timeoutMs = 3000): Promise<{
  coords?: { lat: number; lon: number };
  note: string;
}> {
  try {
    const res = await Promise.race([
      nativeGetCurrentGps(),
      new Promise<{ ok: false; message: string }>((resolve) =>
        window.setTimeout(
          () => resolve({ ok: false, message: 'Chưa khóa kịp GPS, đang dùng vị trí mặc định.' }),
          timeoutMs
        )
      ),
    ]);
    if (res && res.ok && typeof res.lat === 'number' && typeof res.lon === 'number') {
      return {
        coords: { lat: Number(res.lat.toFixed(6)), lon: Number(res.lon.toFixed(6)) },
        note: `GPS thực tế: ${res.lat.toFixed(4)}, ${res.lon.toFixed(4)}`,
      };
    }
    return {
      note: res?.message || 'Chưa lấy được GPS — mở bản đồ theo vị trí mặc định.',
    };
  } catch {
    return { note: 'Không đọc được GPS — mở bản đồ theo vị trí mặc định.' };
  }
}

function buildOsmEmbedUrl(coords?: { lat: number; lon: number }): string {
  const lat = coords?.lat ?? 10.7626;
  const lon = coords?.lon ?? 106.6022;
  const pad = 0.035;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${(lon - pad).toFixed(4)}%2C${(lat - pad).toFixed(4)}%2C${(lon + pad).toFixed(4)}%2C${(lat + pad).toFixed(4)}&layer=mapnik&marker=${lat.toFixed(4)}%2C${lon.toFixed(4)}`;
}

function extractLotteryStationSlugOrQuery(rawText: string): string {
  const norm = stripAccentsLower(rawText);
  const aliases: Array<[RegExp, string]> = [
    [/\b(mien bac|xsmb|ha noi|thu do)\b/, 'mien-bac'],
    [/\b(tp\.?\s*hcm|ho chi minh|sai gon|thanh pho)\b/, 'tp-hcm'],
    [/\b(vinh long)\b/, 'vinh-long'],
    [/\b(binh duong)\b/, 'binh-duong'],
    [/\b(tra vinh)\b/, 'tra-vinh'],
    [/\b(dong nai)\b/, 'dong-nai'],
    [/\b(can tho)\b/, 'can-tho'],
    [/\b(soc trang)\b/, 'soc-trang'],
    [/\b(tay ninh)\b/, 'tay-ninh'],
    [/\b(an giang)\b/, 'an-giang'],
    [/\b(binh thuan)\b/, 'binh-thuan'],
    [/\b(long an)\b/, 'long-an'],
    [/\b(ben tre)\b/, 'ben-tre'],
    [/\b(vung tau)\b/, 'vung-tau'],
    [/\b(bac lieu)\b/, 'bac-lieu'],
    [/\b(dong thap)\b/, 'dong-thap'],
    [/\b(ca mau)\b/, 'ca-mau'],
    [/\b(tien giang)\b/, 'tien-giang'],
    [/\b(kien giang)\b/, 'kien-giang'],
    [/\b(da lat|lam dong)\b/, 'da-lat'],
    [/\b(hau giang)\b/, 'hau-giang'],
    [/\b(binh phuoc)\b/, 'binh-phuoc'],
    [/\b(da nang)\b/, 'da-nang'],
    [/\b(khanh hoa)\b/, 'khanh-hoa'],
    [/\b(hue|thua thien hue)\b/, 'thua-thien-hue'],
    [/\b(phu yen)\b/, 'phu-yen'],
    [/\b(dak lak|dac lac)\b/, 'dak-lak'],
    [/\b(quang nam)\b/, 'quang-nam'],
    [/\b(quang ngai)\b/, 'quang-ngai'],
    [/\b(quang binh)\b/, 'quang-binh'],
    [/\b(quang tri)\b/, 'quang-tri'],
    [/\b(binh dinh)\b/, 'binh-dinh'],
    [/\b(gia lai)\b/, 'gia-lai'],
    [/\b(ninh thuan)\b/, 'ninh-thuan'],
    [/\b(dak nong)\b/, 'dak-nong'],
    [/\b(kon tum)\b/, 'kon-tum'],
  ];
  for (const [rx, slug] of aliases) {
    if (rx.test(norm)) return slug;
  }
  return '';
}

function isLotteryQuery(rawText: string): boolean {
  const norm = stripAccentsLower(rawText);
  return /\b(xo so|kqxs|xsmb|xsmn|xsmt|ket qua xo so|ve so|so xo)\b/.test(norm);
}

export const TabAssistant: React.FC<TabAssistantProps> = ({
  settings,
  messages,
  orders,
  customers,
  inventory,
  savedBank,
  notifications,
  onAddMessage,
  onClearChat,
  onUpdateSettings,
  onSpeakText,
  onReadNotifications,
  onSaveVoiceOrder,
  onNavigateTab,
  onOpenOrderInvoice,
  onDeleteOrder,
  onClearTodayNotifications,
  onReadSingleNotification,
  learnedHabits,
  externalCommand,
  onConsumeExternalCommand,
  onReportAppError,
  onOpenSettingsApiKeyGuide,
  isTabActive = true,
  bgAssistantActive,
  nativeBgStatus = null,
  micPaused = false,
  pocketPaused = false,
  onToggleBackgroundAssistant,
  onTogglePauseMic,
  onResumeMic,
  onTurnOffAllMic,
  showMiniBrowser,
  onSetShowMiniBrowser: setShowMiniBrowser,
  miniBrowserRef,
  activeEmbed,
  onSetActiveEmbed: setActiveEmbed,
  onSetWebMediaPlayerVisible,
  assistantMediaSafeMode,
  onSetAssistantMediaSafeMode,
  onOpenDedicatedMediaPlayer,
}) => {
  const [input, setInput] = useState('');
  useEffect(() => {
    const handleWebSelectedText = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      const selected = typeof detail?.text === 'string' ? detail.text.trim().slice(0, 500) : '';
      if (!selected) return;
      setInput(`Hãy giải thích và phân tích nội dung sau, nếu có sản phẩm hoặc máy móc thì cho biết thông tin liên quan: ${selected}`);
    };
    window.addEventListener('vl-web-text-to-assistant', handleWebSelectedText);
    return () => window.removeEventListener('vl-web-text-to-assistant', handleWebSelectedText);
  }, []);
  const [loading, setLoading] = useState(false);
  // Ignore repeated voice/text submissions of the same command for a short
  // window. The in-flight lock below still protects the full async operation.
  const recentSendRef = useRef<{ signature: string; at: number } | null>(null);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('vl-assistant-nav-listening-state', { detail: { listening } }));
  }, [listening]);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speakingGlow, setSpeakingGlow] = useState(false);
  const [showQuickSettings, setShowQuickSettings] = useState(false);
  const [assistantControlsOpen, setAssistantControlsOpen] = useState(false);
  const [backgroundToggleBusy, setBackgroundToggleBusy] = useState(false);
  const assistantControlsTimerRef = useRef<number | null>(null);
  const assistantLongPressTimerRef = useRef<number | null>(null);
  const assistantLongPressTriggeredRef = useRef(false);
  const suppressAssistantHeaderClickRef = useRef(false);

  const clearAssistantControlsTimer = useCallback(() => {
    if (assistantControlsTimerRef.current !== null) {
      window.clearTimeout(assistantControlsTimerRef.current);
      assistantControlsTimerRef.current = null;
    }
  }, []);

  const bumpAssistantControlsTimer = useCallback(() => {
    clearAssistantControlsTimer();
    assistantControlsTimerRef.current = window.setTimeout(() => {
      assistantControlsTimerRef.current = null;
      setAssistantControlsOpen(false);
    }, 5000);
  }, [clearAssistantControlsTimer]);

  const toggleAssistantControlsBubble = useCallback(() => {
    setAssistantControlsOpen((prev) => !prev);
  }, []);

  const clearAssistantLongPressTimer = useCallback(() => {
    if (assistantLongPressTimerRef.current !== null) {
      window.clearTimeout(assistantLongPressTimerRef.current);
      assistantLongPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearAssistantLongPressTimer(), [clearAssistantLongPressTimer]);

  useEffect(() => {
    if (assistantControlsOpen) {
      bumpAssistantControlsTimer();
    } else {
      clearAssistantControlsTimer();
    }
    return () => clearAssistantControlsTimer();
  }, [assistantControlsOpen, bumpAssistantControlsTimer, clearAssistantControlsTimer]);

  const [nowPlaying, setNowPlaying] = useState<{
    title: string;
    artist: string;
    videoId?: string;
  } | null>(null);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [mediaSnapshot, setMediaSnapshot] = useState(() => getMediaPlayerState());
  const [dismissedActions, setDismissedActions] = useState<Record<string, boolean>>({});
  const pendingDeleteNoticeIdsRef = useRef<Set<string>>(new Set());
  const [activeOrderDraft, setActiveOrderDraft] = useState<VoiceOrderDraft | null>(null);
  const [draftEditHint, setDraftEditHint] = useState(false);
  const [pendingLotteryChoice, setPendingLotteryChoice] = useState<{
    stations: Array<{ id: string; name: string; region?: string; regionLabel?: string; drawTime?: string }>;
  } | null>(null);
  const [aiStatus, setAiStatus] = useState<LiveAiStatusSnapshot>(() => getLastLiveAiStatus());
  const [voiceRuntime, setVoiceRuntime] = useState<VoiceRuntimeState>(() =>
    getVoiceRuntimeState()
  );
  const chatScrollContainerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollChatRef = useRef(true);
  const inFlightSendKeyRef = useRef<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const stopListeningForWebSearchRef = useRef<() => void>(() => {});
  const wakeRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const isAppForegroundRef = useRef<boolean>(
    typeof document !== 'undefined' ? !document.hidden : true
  );
  const wasListeningBeforeInterruptionRef = useRef(false);
  const lastResumeRecoveryAtRef = useRef(0);
  const resumeRecoveryTimerRef = useRef<number | null>(null);

  const hasPlayedStartTingRef = useRef(false);
  const isActivelyListeningRef = useRef(false);
  const receivedSpeechThisSessionRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const listenRestartTimerRef = useRef<number | null>(null);
  const wakeRestartTimerRef = useRef<number | null>(null);
  const followUpTimerRef = useRef<number | null>(null);
  const initiatedByVoiceRef = useRef(false);
  const userManuallyStoppedMicRef = useRef(false);
  const lastTtsCompletedAtRef = useRef(0);
  const lastUserTranscriptRef = useRef('');
  const isTabActiveRef = useRef(isTabActive);
  const micPausedRef = useRef(micPaused);
  const pocketPausedRef = useRef(pocketPaused);
  const musicPlayingRef = useRef(false);
  const assistantEnabledRef = useRef(settings.assistantEnabled);
  const musicWasPlayingBeforeListenRef = useRef(false);
  const ambientDbRef = useRef(45);
  const falseTriggerCountRef = useRef(0);
  const missCountRef = useRef(0);
  const twoStepWindowRef = useRef<{ active: boolean; timer: number | null }>({
    active: false,
    timer: null,
  });
  isTabActiveRef.current = isTabActive;
  micPausedRef.current = micPaused;
  pocketPausedRef.current = pocketPaused;
  musicPlayingRef.current = musicPlaying;
  assistantEnabledRef.current = settings.assistantEnabled;

  const clearFollowUpTimer = useCallback(() => {
    if (followUpTimerRef.current !== null) {
      window.clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeVoiceRuntime(setVoiceRuntime);
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsubLive = subscribeLiveAiStatus(setAiStatus);
    const syncSlotStats = () => {
      void probeOnlineAiConnectivity({ forceLiveTest: false });
    };

    void initApiKeyManagerVault().then(() => {
      void probeOnlineAiConnectivity({ forceLiveTest: false });
    });
    const unsubKeys = subscribeApiKeyManager(syncSlotStats);

    return () => {
      unsubLive();
      unsubKeys();
    };
  }, []);

  useEffect(() => {
    // Keep automatic scrolling inside the chat pane. scrollIntoView() can also
    // move Android WebView's outer tab/page viewport, which makes the whole
    // Assistant screen appear to jump when messages or the loading row change.
    if (!shouldAutoScrollChatRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const pane = chatScrollContainerRef.current;
      if (!pane) return;
      pane.scrollTop = 0;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, loading]);

  useEffect(() => {
    messages.forEach((msg) => {
      const pending = msg.pendingDeleteOrder;
      if (!pending || dismissedActions[msg.id] || pendingDeleteNoticeIdsRef.current.has(msg.id)) return;
      pendingDeleteNoticeIdsRef.current.add(msg.id);
      showCapsuleNotice({
        severity: 'warning',
        title: `Xác nhận xóa đơn #${pending.orderCode}`,
        message: `${pending.customerName} · ${pending.productName}`,
        actions: [
          {
            label: 'Xác nhận xóa',
            primary: true,
            onClick: () => {
              onDeleteOrder(pending.orderId);
              setDismissedActions((previous) => ({ ...previous, [msg.id]: true }));
            },
          },
          {
            label: 'Hủy',
            onClick: () => setDismissedActions((previous) => ({ ...previous, [msg.id]: true })),
          },
        ],
        onDismiss: () => setDismissedActions((previous) => ({ ...previous, [msg.id]: true })),
      });
    });
  }, [messages, dismissedActions, onDeleteOrder]);

  useEffect(() => {
    return subscribeMediaPlayerState((snap) => {
      setMediaSnapshot(snap);
      setMusicPlaying(snap.isPlaying);
      const nextTrack = snap.currentTrack
        ? {
            title: snap.currentTrack.title,
            artist: snap.currentTrack.artist,
            videoId: snap.currentTrack.youtubeVideoId,
          }
        : null;
      // Player progress publishes frequently; keep the assistant from rendering
      // again when only currentTime/duration changed and the displayed track did not.
      setNowPlaying((current) => {
        if (!current && !nextTrack) return current;
        if (
          current && nextTrack &&
          current.title === nextTrack.title &&
          current.artist === nextTrack.artist &&
          current.videoId === nextTrack.videoId
        ) return current;
        return nextTrack;
      });
    });
  }, []);

  useEffect(() => {
    const forceStopMicOnly = () => {
      if (silenceTimerRef.current) {
        window.clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      if (listenRestartTimerRef.current) {
        window.clearTimeout(listenRestartTimerRef.current);
        listenRestartTimerRef.current = null;
      }
      if (wakeRestartTimerRef.current) {
        window.clearTimeout(wakeRestartTimerRef.current);
        wakeRestartTimerRef.current = null;
      }
      clearFollowUpTimer();
      if (twoStepWindowRef.current.timer) {
        window.clearTimeout(twoStepWindowRef.current.timer);
        twoStepWindowRef.current = { active: false, timer: null };
      }
      isActivelyListeningRef.current = false;
      hasPlayedStartTingRef.current = false;
      setListening(false);
      setInterimTranscript('');
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
      try {
        wakeRecRef.current?.stop();
      } catch {
        // Ignore
      }
      wakeRecRef.current = null;
      audioTaskManager.endListening();
      audioTaskManager.releaseSpeechSession('assistant');
    };

    const syncBackgroundAnimationState = (backgrounded: boolean) => {
      document.documentElement.classList.toggle('vl-app-backgrounded', backgrounded);
    };

    syncBackgroundAnimationState(document.hidden);

    const markInterrupted = () => {
      if (isActivelyListeningRef.current && !userManuallyStoppedMicRef.current) {
        wasListeningBeforeInterruptionRef.current = true;
      }
      isAppForegroundRef.current = false;
      forceStopMicOnly();
    };

    const recoverAfterInterruption = () => {
      if (document.hidden) return;
      isAppForegroundRef.current = true;
      const now = Date.now();
      if (now - lastResumeRecoveryAtRef.current < 1800) return;
      lastResumeRecoveryAtRef.current = now;

      // Re-check the live endpoint after a phone call / Android activity interruption.
      // This refreshes the AI online/offline state instead of leaving a stale offline badge.
      window.setTimeout(() => {
        if (!document.hidden) {
          void probeOnlineAiConnectivity({ forceLiveTest: true });
        }
      }, 650);

      if (resumeRecoveryTimerRef.current !== null) {
        window.clearTimeout(resumeRecoveryTimerRef.current);
      }
      if (wasListeningBeforeInterruptionRef.current) {
        resumeRecoveryTimerRef.current = window.setTimeout(() => {
          resumeRecoveryTimerRef.current = null;
          const shouldRestoreMic =
            wasListeningBeforeInterruptionRef.current &&
            !userManuallyStoppedMicRef.current &&
            assistantEnabledRef.current &&
            !micPausedRef.current &&
            !pocketPausedRef.current &&
            isTabActiveRef.current &&
            !document.hidden;
          wasListeningBeforeInterruptionRef.current = false;
          if (shouldRestoreMic && !isActivelyListeningRef.current) {
            void startListeningWithAnimation({ fromWakeWord: true });
          }
        }, 950);
      }
    };

    const handleVisibility = () => {
      const backgrounded = document.hidden;
      syncBackgroundAnimationState(backgrounded);
      if (backgrounded) markInterrupted();
      else recoverAfterInterruption();
    };

    const handlePageHide = () => {
      syncBackgroundAnimationState(true);
      markInterrupted();
    };

    const handlePageShow = () => {
      recoverAfterInterruption();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    let appHandle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('appStateChange', ({ isActive }) => {
      syncBackgroundAnimationState(!isActive);
      if (isActive) recoverAfterInterruption();
      else markInterrupted();
    })
      .then((h) => {
        appHandle = h;
      })
      .catch(() => {});

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      void appHandle?.remove().catch(() => {});
      if (resumeRecoveryTimerRef.current !== null) {
        window.clearTimeout(resumeRecoveryTimerRef.current);
        resumeRecoveryTimerRef.current = null;
      }
      wasListeningBeforeInterruptionRef.current = false;
      document.documentElement.classList.remove('vl-app-backgrounded');
      forceStopMicOnly();
    };
  }, [clearFollowUpTimer]);

  useEffect(() => {
    if (
      settings.shakeAndPowerFallbackEnabled === false ||
      !settings.assistantEnabled ||
      micPaused ||
      pocketPaused
    ) {
      return;
    }
    return attachDoubleShakeListener(() => {
      if (
        !isActivelyListeningRef.current &&
        isAppForegroundRef.current &&
        !micPausedRef.current &&
        !pocketPausedRef.current
      ) {
        startListeningWithAnimation({ fromWakeWord: true });
      }
    });
  }, [settings.shakeAndPowerFallbackEnabled, settings.assistantEnabled, micPaused, pocketPaused]);

  useEffect(() => {
    if (externalCommand && externalCommand.trim()) {
      const cmd = externalCommand;
      onConsumeExternalCommand?.();
      initiatedByVoiceRef.current = true;
      userManuallyStoppedMicRef.current = false;
      void handleSend(cmd, { source: 'voice' });
    }
  }, [externalCommand]);

  const applyAudioDucking = (duck: boolean, pauseTemporarily = false) => {
    if (duck) {
      audioTaskManager.beginListening(pauseTemporarily);
    } else {
      audioTaskManager.endListening();
    }
  };

  const stopMusicCompletely = () => {
    musicWasPlayingBeforeListenRef.current = false;
    closeAndStopMedia();
    setActiveEmbed(null);
  };

  const stopListening = (opts?: { manual?: boolean; preserveSpeechOutput?: boolean }) => {
    if (!opts?.preserveSpeechOutput) void nativeStopAssistantSpeechOnly();
    clearFollowUpTimer();
    if (opts?.manual) {
      userManuallyStoppedMicRef.current = true;
    }
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (listenRestartTimerRef.current) {
      window.clearTimeout(listenRestartTimerRef.current);
      listenRestartTimerRef.current = null;
    }
    isActivelyListeningRef.current = false;
    hasPlayedStartTingRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    setListening(false);
    setInterimTranscript('');
    applyAudioDucking(false);
    audioTaskManager.releaseSpeechSession('assistant');
  };


  // Web Search can temporarily take the shared microphone. Stop the Assistant's
  // active command session first; native AudioCoordinator serializes the hand-off.
  stopListeningForWebSearchRef.current = () => {
    if (isActivelyListeningRef.current || recognitionRef.current) stopListening({ preserveSpeechOutput: true });
  };
  useEffect(() => {
    const requestWebSearchMic = () => stopListeningForWebSearchRef.current();
    window.addEventListener('vl:request-web-search-mic', requestWebSearchMic);
    return () => window.removeEventListener('vl:request-web-search-mic', requestWebSearchMic);
  }, []);

  useEffect(() => {
    if (!isTabActive) {
      clearFollowUpTimer();
      if (isActivelyListeningRef.current) {
        stopListening();
      }
    }
  }, [isTabActive, clearFollowUpTimer]);

  // Passive Wake Word Listener ("OK Trợ lý") — skipped on Native Android
  useEffect(() => {
    const wakeActive =
      !isNativeAndroid() &&
      !micPaused &&
      !pocketPaused &&
      Boolean(bgAssistantActive ?? (settings.wakeWordEnabled || settings.backgroundAssistantEverywhere));
    if (!wakeActive || !settings.assistantEnabled || listening) {
      if (wakeRestartTimerRef.current) {
        window.clearTimeout(wakeRestartTimerRef.current);
        wakeRestartTimerRef.current = null;
      }
      try {
        wakeRecRef.current?.stop();
      } catch {
        // Ignore
      }
      wakeRecRef.current = null;
      return;
    }

    const SpeechRec = getBrowserSpeechRecCtor();
    if (!SpeechRec) return;

    let cancelled = false;
    const antiSelf = settings.antiSelfAudioEnabled !== false;
    const baseMinDb = settings.noiseFilterMinDb ?? 40;
    const sensitivityBoost = settings.micSensitivityBoostPercent ?? 0;
    const effectiveMinDb = Math.max(22, Math.min(58, baseMinDb - Math.round(sensitivityBoost * 0.25)));

    const noiseMon = createAmbientNoiseMonitor((db) => {
      ambientDbRef.current = db;
    });

    const recordFalseTrigger = () => {
      const nextCount = falseTriggerCountRef.current + 1;
      falseTriggerCountRef.current = nextCount;
      if (nextCount >= 3) {
        falseTriggerCountRef.current = 0;
        const nextBoost = Math.max(-40, (settings.micSensitivityBoostPercent ?? 0) - 20);
        onUpdateSettings({ micSensitivityBoostPercent: nextBoost });
        const notice = 'Em nghe nhầm nhiều quá, em giảm độ nhạy xuống rồi anh';
        showCapsuleNotice({ severity: 'warning', title: 'Trợ lý AI', message: notice });
        if (settings.assistantReadAloud) onSpeakText(notice);
      }
    };

    const startPassiveWake = async () => {
      if (cancelled) return;
      if (antiSelf && musicPlaying && !isNativeAndroid()) {
        await requestAecMicrophone();
      }
      if (cancelled) return;

      try {
        const wakeRec = new SpeechRec();
        wakeRec.lang = 'vi-VN';
        wakeRec.continuous = true;
        wakeRec.interimResults = true;
        wakeRec.onresult = (event) => {
          const selfAudio = getGlobalSelfAudioState();
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const phrase = event.results[i][0]?.transcript || '';
            if (antiSelf && selfAudio.isSpeakingOutput) {
              continue;
            }
            const exactWake = isExactWakeWord(phrase);

            if (ambientDbRef.current < effectiveMinDb && !exactWake) {
              continue;
            }

            if (antiSelf && musicPlaying) {
              if (isStopMusicCommand(phrase) && event.results[i].isFinal) {
                falseTriggerCountRef.current = 0;
                if (twoStepWindowRef.current.timer) {
                  window.clearTimeout(twoStepWindowRef.current.timer);
                  twoStepWindowRef.current = { active: false, timer: null };
                }
                try {
                  wakeRec.stop();
                } catch {
                  // Ignore
                }
                stopMusicCompletely();
                onAddMessage({
                  id: `msg-${Date.now()}-stopmusic`,
                  role: 'assistant',
                  text: 'Đã dừng phát nhạc theo yêu cầu của anh Lương.',
                  timestamp: new Date().toISOString(),
                });
                break;
              }

              if (twoStepWindowRef.current.active && event.results[i].isFinal) {
                const candidate = extractAfterWakeWord(phrase) || phrase.trim();
                if (candidate.length >= 4 && !isSelfAudio(candidate, nowPlaying)) {
                  if (twoStepWindowRef.current.timer) window.clearTimeout(twoStepWindowRef.current.timer);
                  twoStepWindowRef.current = { active: false, timer: null };
                  falseTriggerCountRef.current = 0;
                  try {
                    wakeRec.stop();
                  } catch {
                    // Ignore
                  }
                  applyAudioDucking(true, true);
                  if (!hasPlayedStartTingRef.current && canPlayAnyTingNow() && audioTaskManager.canPlayListeningTing('wake_two_step')) {
                    hasPlayedStartTingRef.current = true;
                    playTingSound(settings.tingSoundEnabled !== false, settings.assistantVolume, 'bắt đầu nghe');
                    navigator.vibrate?.(30);
                  }
                  window.setTimeout(() => {
                    hasPlayedStartTingRef.current = false;
                    applyAudioDucking(false);
                    initiatedByVoiceRef.current = true;
                    userManuallyStoppedMicRef.current = false;
                    void handleSend(candidate, { source: 'voice' });
                  }, 300);
                  break;
                }
                continue;
              }

              if (!exactWake) {
                continue;
              }

              const afterWakeDuringMusic = extractAfterWakeWord(phrase);
              if (!afterWakeDuringMusic && !twoStepWindowRef.current.active) {
                twoStepWindowRef.current.active = true;
                twoStepWindowRef.current.timer = window.setTimeout(() => {
                  twoStepWindowRef.current = { active: false, timer: null };
                  recordFalseTrigger();
                }, 3500);
                continue;
              }
            }

            if (!exactWake) {
              if (
                event.results[i].isFinal &&
                /\b(ok|o ke|tro ly|hey|vi luong)\b/i.test(stripAccentsLower(phrase))
              ) {
                recordFalseTrigger();
              }
              continue;
            }

            if (ambientDbRef.current < Math.max(20, effectiveMinDb - 8)) {
              recordFalseTrigger();
              continue;
            }

            falseTriggerCountRef.current = 0;
            missCountRef.current = 0;
            if (twoStepWindowRef.current.timer) {
              window.clearTimeout(twoStepWindowRef.current.timer);
              twoStepWindowRef.current = { active: false, timer: null };
            }

            try {
              wakeRec.stop();
            } catch {
              // Ignore
            }
            const afterWake = extractAfterWakeWord(phrase);

            if (musicPlaying) {
              applyAudioDucking(true, true);
            }

            if (afterWake.length > 3 && event.results[i].isFinal) {
              hasPlayedStartTingRef.current = false;
              if (!hasPlayedStartTingRef.current && canPlayAnyTingNow() && audioTaskManager.canPlayListeningTing('wake_cmd')) {
                hasPlayedStartTingRef.current = true;
                playTingSound(
                  settings.tingSoundEnabled !== false,
                  settings.assistantVolume,
                  'bắt đầu nghe'
                );
                navigator.vibrate?.(30);
              }
              if (isStopMusicCommand(afterWake)) {
                hasPlayedStartTingRef.current = false;
                stopMusicCompletely();
                const stopReply = 'Dạ, em đã dừng phát nhạc theo yêu cầu của anh rồi ạ.';
                onAddMessage({
                  id: `msg-${Date.now()}-stopmusic`,
                  role: 'assistant',
                  text: stopReply,
                  timestamp: new Date().toISOString(),
                });
                if (settings.assistantReadAloud) {
                  speakAndGlow(stopReply, false);
                }
              } else {
                window.setTimeout(() => {
                  hasPlayedStartTingRef.current = false;
                  applyAudioDucking(false);
                  initiatedByVoiceRef.current = true;
                  userManuallyStoppedMicRef.current = false;
                  void handleSend(afterWake, { source: 'voice' });
                }, musicPlaying ? 900 : 100);
              }
            } else {
              hasPlayedStartTingRef.current = false;
              window.setTimeout(() => {
                startListeningWithAnimation({ fromWakeWord: true });
              }, musicPlaying ? 950 : 50);
            }
            break;
          }
        };
        wakeRec.onerror = () => {};
        wakeRec.onend = () => {
          if (
            !cancelled &&
            wakeActive &&
            !isActivelyListeningRef.current &&
            isAppForegroundRef.current &&
            !document.hidden
          ) {
            wakeRestartTimerRef.current = window.setTimeout(() => {
              try {
                if (
                  !cancelled &&
                  !isActivelyListeningRef.current &&
                  isAppForegroundRef.current &&
                  !document.hidden
                ) {
                  wakeRec.start();
                }
              } catch {
                // Ignore
              }
            }, 2500);
          }
        };
        wakeRec.start();
        wakeRecRef.current = wakeRec;
      } catch {
        // Ignore
      }
    };

    startPassiveWake();

    return () => {
      cancelled = true;
      noiseMon.stop();
      if (twoStepWindowRef.current.timer) {
        window.clearTimeout(twoStepWindowRef.current.timer);
        twoStepWindowRef.current = { active: false, timer: null };
      }
      if (wakeRestartTimerRef.current) {
        window.clearTimeout(wakeRestartTimerRef.current);
        wakeRestartTimerRef.current = null;
      }
      try {
        wakeRecRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, [
    bgAssistantActive,
    micPaused,
    pocketPaused,
    settings.wakeWordEnabled,
    settings.backgroundAssistantEverywhere,
    settings.assistantEnabled,
    settings.antiSelfAudioEnabled,
    settings.micSensitivityBoostPercent,
    settings.noiseFilterMinDb,
    listening,
    musicPlaying,
    nowPlaying,
    onAddMessage,
    onSpeakText,
    onUpdateSettings,
  ]);

  const openMovieInApp = (query: string, url?: string): void => {
    const cleanQuery = String(query || '').trim() || 'video';
    // Movie recommendations use the same Web-tab inline route as voice commands.
    // Only a verified direct media file URL is passed as the lookup request;
    // ordinary watch/search URLs are resolved from the movie title instead.
    const directMediaUrl = String(url || '').trim();
    const directFile = /\.(mp4|m4v|mov|webm|m3u8|mpd)(?:[?#]|$)/i.test(directMediaUrl);
    void runAssistantMediaRequest('movie', directFile ? directMediaUrl : cleanQuery, '', 'ai-action');
  };

  const runAssistantMediaRequest = async (
    kind: 'music' | 'movie',
    title: string,
    artist = '',
    source: 'local-intent' | 'ai-action' = 'local-intent',
    openInYouTubeApp = false
  ): Promise<void> => {
    const query = (String(title || '').trim() + (artist.trim() ? ' ' + artist.trim() : '')).trim()
      || (kind === 'movie' ? 'video đang thịnh hành' : 'nhạc Việt đang thịnh hành');
    const context = 'kind=' + kind + '; source=' + source + '; query=' + query;

    // Ordinary voice music requests use the global LiquidMediaPlayer on the current tab.
    // Explicit requests for the official YouTube app are handled separately above.
    if (kind === 'music' && openInYouTubeApp) {
      try {
        console.info('[VL-YOUTUBE-APP-REQUEST-START]', context);
        setLoading(true);
        const outcome = await playOrSearchMedia(query, 'music', { openInYouTubeApp: true });
        const opened = outcome.status === 'opened_external_search';
        const reply = outcome.spokenReply || outcome.chatReply || 'Không mở được video trên YouTube.';
        onAddMessage({
          id: 'msg-' + Date.now() + '-youtube-app',
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: opened
            ? 'Mở YouTube chính thức: ' + (outcome.track?.title || query)
            : 'Không mở được YouTube: ' + query,
        });
        if (!opened) {
          showCapsuleNotice({
            severity: 'warning',
            title: 'Không mở được YouTube',
            message: reply,
          });
        }
        if (settings.assistantReadAloud) speakAndGlow(reply, false);
      } catch (error) {
        console.error('[VL-YOUTUBE-APP-REQUEST-ERROR]', context, error);
        const reply = 'Không tìm hoặc mở được video trên ứng dụng YouTube lúc này.';
        onAddMessage({
          id: 'msg-' + Date.now() + '-youtube-app-error',
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: 'Lỗi mở YouTube: ' + query,
        });
        showCapsuleNotice({ severity: 'warning', title: 'Không mở được YouTube', message: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply, false);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (kind === 'music') {
      try {
        console.info('[VL-MEDIA-REQUEST-START]', context);
        setLoading(true);
        onSetAssistantMediaSafeMode(false);
        setActiveEmbed(null);
        // Assistant commands are app-authorized playback requests, not browser clicks.
        // Open Android WebView's media gesture gate BEFORE the YouTube iframe mounts;
        // otherwise Chromium blocks the first play and the player waits for a manual tap.
        const webViewPlaybackReady = await nativeSetWebViewMediaPlaybackActive(true);
        console.info('[VL-MUSIC-AUTOPLAY] webview_media_gate', { ready: webViewPlaybackReady, nativeAndroid: isNativeAndroid() });
        const outcome = await playOrSearchMedia(query, 'music', {
          openSearchAutomatically: false,
          openFull: true,
        });
        const started = outcome.status === 'playing_in_app' && Boolean(outcome.track);
        if (started) {
          onOpenDedicatedMediaPlayer('music');
          setShowMiniBrowser(false);
          onSetWebMediaPlayerVisible(false);
          // Mirror the OnePlay hand-off: wait for the Music route to become visible,
          // then issue an explicit Play command. The Music player queues it if the
          // YouTube IFrame has not reported onReady yet.
          await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
          // Preserve the verified #3947 hand-off: after the dedicated Music
          // surface is mounted, always send Play to the active music controller.
          // For a native full-track source this reinforces ACTION_START and keeps
          // the same MediaSession/Media3 service as the lock-screen owner.
          const playRequested = resumeMusic(false);
          console.info('[VL-MUSIC-AUTOPLAY]', {
            query, trackId: outcome.track?.id,
            sourceId: outcome.track?.sourceId,
            youtubeVideoId: outcome.track?.youtubeVideoId || null,
            playRequested,
          });
        }
        const reply = started
          ? outcome.spokenReply
          : (outcome.chatReply || 'Chưa tìm được nguồn phát trực tiếp cho bài này.');

        console.info('[VL-MEDIA-REQUEST-RESULT]', {
          kind, source, query, status: outcome.status, trackId: outcome.track?.id || null,
          sourceId: outcome.track?.sourceId || null,
          sourceLabel: outcome.track?.sourceLabel || null,
          hasFullTrackAudioUrl: Boolean(outcome.track?.fullTrackAudioUrl),
          hasYoutubeVideoId: Boolean(outcome.track?.youtubeVideoId),
          hasAudioPreviewUrl: Boolean(outcome.track?.audioPreviewUrl),
          playableItemCount: outcome.searchResult.playableItems.length,
          externalOptionIds: outcome.searchResult.externalOptions.map((option) => option.id),
        });
        onAddMessage({
          id: 'msg-' + Date.now() + '-media-' + kind,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: started
            ? 'Phát nhạc: ' + (outcome.track?.title || query)
            : 'Không tìm được nguồn phát: ' + query,
          ...(started && outcome.track
            ? {
                mediaPlayback: {
                  kind: 'music' as const,
                  track: outcome.track,
                  queue: outcome.searchResult.playableItems,
                  currentIndex: Math.max(0, outcome.searchResult.playableItems.findIndex((item) => item.id === outcome.track?.id)),
                },
              }
            : {}),
        });
        if (!started) {
          showCapsuleNotice({
            severity: 'warning',
            title: 'Chưa tìm được nguồn phát',
            message: 'Ứng dụng không tự chuyển sang tab Web hoặc mở trang tìm kiếm thay thế.',
          });
        }
        if (settings.assistantReadAloud) speakAndGlow(reply, false);
      } catch (error) {
        console.error('[VL-MEDIA-REQUEST-ERROR]', context, error);
        const reply = 'Không tìm hoặc khởi chạy được nguồn nhạc lúc này. Anh thử lại sau.';
        onAddMessage({
          id: 'msg-' + Date.now() + '-media-error',
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: 'Lỗi phát nhạc: ' + query,
        });
        showCapsuleNotice({
          severity: 'warning',
          title: 'Không phát được nhạc',
          message: error instanceof Error ? error.message : 'Bộ phát media chưa khởi chạy được.',
        });
        if (settings.assistantReadAloud) speakAndGlow(reply, false);
      } finally {
        setLoading(false);
      }
      return;
    }

    // Movie requests open the app-owned OnePlay route, not the Web tab.
    // OnePlay is a portrait app screen with an inline 16:9 player, transport
    // controls, related videos and the persistent bottom navigation.
    // Fullscreen remains an explicit user action on the expand control.
    try {
      console.info('[VL-MEDIA-REQUEST-START]', context);
      setLoading(true);
      onSetAssistantMediaSafeMode(false);
      setActiveEmbed(null);

      const outcome = await playOrSearchMedia(query, 'movie', {
        openSearchAutomatically: false,
        openFull: true,
      });
      const started = outcome.status === 'playing_in_app' && Boolean(outcome.track);
      if (started) {
        onOpenDedicatedMediaPlayer('oneplay');
        setShowMiniBrowser(false);
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        const playRequested = resumeVideo(false);
        console.info('[VL-MOVIE-AUTOPLAY]', {
          query, trackId: outcome.track?.id, playRequested,
          target: 'standalone-oneplay-inline', fullscreen: false,
        });
      }
      const fallbackOptions = started
        ? []
        : outcome.searchResult.externalOptions.slice(0, 3).map((option, index) => ({
            id: 'assistant-movie-' + Date.now() + '-' + index,
            label: 'Mở ' + option.label,
            url: option.url,
          }));
      const reply = started
        ? outcome.spokenReply
        : (outcome.chatReply || 'Chưa tìm được video có nguồn phát hợp lệ.')
          + (fallbackOptions.length ? ' Anh có thể chọn nguồn xem bên dưới.' : '');

      console.info('[VL-MEDIA-REQUEST-RESULT]', {
        kind, source, query, status: outcome.status, trackId: outcome.track?.id || null,
      });
      onAddMessage({
        id: 'msg-' + Date.now() + '-media-movie',
        role: 'assistant',
        text: reply,
        timestamp: new Date().toISOString(),
        ...(fallbackOptions.length ? { mediaOptions: fallbackOptions } : {}),
        actionSummary: started
          ? 'Phát phim: ' + (outcome.track?.title || query)
          : 'Tìm nguồn video: ' + query,
        ...(started && outcome.track ? { mediaPlayback: { kind: 'movie' as const, track: outcome.track } } : {}),
      });
      if (!started) {
        showCapsuleNotice({
          severity: 'warning',
          title: 'Chưa có nguồn video phát được',
          message: 'Không tự mở trang tìm kiếm rồi coi như phim đã phát. Anh có thể chọn nguồn xem trong tin nhắn.',
        });
      }
      if (settings.assistantReadAloud) speakAndGlow(reply, false);
    } catch (error) {
      console.error('[VL-MEDIA-REQUEST-ERROR]', context, error);
      const reply = 'Không tìm hoặc khởi chạy được video lúc này. Anh thử lại sau.';
      onAddMessage({
        id: 'msg-' + Date.now() + '-media-movie-error',
        role: 'assistant',
        text: reply,
        timestamp: new Date().toISOString(),
        actionSummary: 'Lỗi phát phim: ' + query,
      });
      showCapsuleNotice({
        severity: 'warning',
        title: 'Không phát được phim',
        message: error instanceof Error ? error.message : 'Bộ phát video chưa khởi chạy được.',
      });
      if (settings.assistantReadAloud) speakAndGlow(reply, false);
    } finally {
      setLoading(false);
    }
  };

  const speakAndGlow = (
    text: string,
    autoFollowUp = false,
    opts?: { isAlert?: boolean }
  ) => {
    clearFollowUpTimer();
    const isAlertCtx = Boolean(opts?.isAlert);
    const spokenUserText = lastUserTranscriptRef.current;

    const tryReopenAfterCooldown = () => {
      const now = Date.now();
      const decision = decidePostTtsFollowUp({
        ttsCompleted: true,
        isAlert: isAlertCtx,
        isAlertTtsSpeaking: audioTaskManager.isAlertSpeaking(),
        musicPlaying: musicPlayingRef.current,
        isGoodbye: isGoodbyeTranscript(spokenUserText),
        userManuallyStoppedMic: userManuallyStoppedMicRef.current,
        initiatedByVoice: initiatedByVoiceRef.current,
        autoFollowUpRequested: autoFollowUp,
        assistantEnabled: assistantEnabledRef.current,
        micPaused: micPausedRef.current,
        isAssistantTabActive: isTabActiveRef.current,
        isAppForeground: isAppForegroundRef.current,
        isDocumentHidden: typeof document !== 'undefined' ? document.hidden : false,
        msSinceLastTtsCompleted:
          lastTtsCompletedAtRef.current > 0 ? now - lastTtsCompletedAtRef.current : 0,
      });

      if (decision.shouldReopenMic && !isActivelyListeningRef.current) {
        void startListeningWithAnimation({ continuousFollowUp: decision.skipTing });
        return;
      }

      if (decision.cooldownRemainingMs > 0) {
        clearFollowUpTimer();
        followUpTimerRef.current = window.setTimeout(async () => {
          followUpTimerRef.current = null;
          if (audioTaskManager.isAlertSpeaking()) {
            await audioTaskManager.waitUntilAlertTtsCompletes(4500);
          }
          const finalDecision = decidePostTtsFollowUp({
            ttsCompleted: true,
            isAlert: isAlertCtx,
            isAlertTtsSpeaking: audioTaskManager.isAlertSpeaking(),
            musicPlaying: musicPlayingRef.current,
            isGoodbye: isGoodbyeTranscript(spokenUserText),
            userManuallyStoppedMic: userManuallyStoppedMicRef.current,
            initiatedByVoice: initiatedByVoiceRef.current,
            autoFollowUpRequested: autoFollowUp,
            assistantEnabled: assistantEnabledRef.current,
            micPaused: micPausedRef.current,
            isAssistantTabActive: isTabActiveRef.current,
            isAppForeground: isAppForegroundRef.current,
            isDocumentHidden: typeof document !== 'undefined' ? document.hidden : false,
            msSinceLastTtsCompleted:
              lastTtsCompletedAtRef.current > 0
                ? Date.now() - lastTtsCompletedAtRef.current
                : VOICE_POST_TTS_ECHO_COOLDOWN_MS,
          });
          if (finalDecision.shouldReopenMic && !isActivelyListeningRef.current) {
            void startListeningWithAnimation({ continuousFollowUp: finalDecision.skipTing });
          }
        }, decision.cooldownRemainingMs + 20);
      }
    };

    setSpeakingGlow(true);
    setGlobalSelfAudioState({ isSpeakingOutput: true });
    onSpeakText(text, () => {
      setGlobalSelfAudioState({ isSpeakingOutput: false });
      setSpeakingGlow(false);
      lastTtsCompletedAtRef.current = Date.now();
      tryReopenAfterCooldown();
    });
    window.setTimeout(() => {
      setGlobalSelfAudioState({ isSpeakingOutput: false });
      setSpeakingGlow(false);
    }, Math.min(45000, Math.max(2500, text.length * 140)));
  };

  const buildOrderPayloadFromDraft = (
    draft: VoiceOrderDraft
  ): Omit<Order, 'id' | 'orderCode' | 'createdAt' | 'status'> => {
    const remainingAmount = Math.max(0, draft.totalPrice + draft.shippingFee - draft.depositAmount);
    const matchedBank = draft.bankName
      ? VIETNAMESE_BANKS.find((bank) =>
          stripAccentsLower(bank.shortName).includes(stripAccentsLower(draft.bankName || '')) ||
          stripAccentsLower(bank.fullName).includes(stripAccentsLower(draft.bankName || ''))
        )
      : undefined;
    const usesTransfer = draft.depositMethod === 'transfer' || draft.remainingMethod === 'transfer';

    const paymentDeposit = draft.depositAmount > 0 && draft.depositMethod
      ? draft.depositMethod === 'transfer'
        ? {
            method: 'transfer' as const,
            amount: draft.depositAmount,
            bankName: draft.bankName || undefined,
            bankCode: matchedBank?.code,
            bankLogo: matchedBank?.logo,
            accountNumber: draft.bankAccountNumber || undefined,
            accountName: draft.bankAccountOwner || undefined,
          }
        : { method: 'cash' as const, amount: draft.depositAmount }
      : undefined;

    const paymentRemaining = remainingAmount > 0 && draft.remainingMethod
      ? draft.remainingMethod === 'transfer'
        ? {
            method: 'transfer' as const,
            amount: remainingAmount,
            bankName: draft.bankName || undefined,
            bankCode: matchedBank?.code,
            bankLogo: matchedBank?.logo,
            accountNumber: draft.bankAccountNumber || undefined,
            accountName: draft.bankAccountOwner || undefined,
          }
        : { method: 'cash' as const, amount: remainingAmount }
      : undefined;

    return {
      customerName: draft.customerName || 'Khách mới',
      phone: draft.phone || '0900000000',
      address: draft.address || '',
      productName: draft.productName || 'Máy',
      productImage: draft.productImage,
      totalPrice: draft.totalPrice,
      depositAmount: draft.depositAmount,
      depositMethod: draft.depositMethod,
      shippingFee: draft.shippingFee,
      remainingAmount,
      remainingMethod: draft.remainingMethod,
      deliveryDate: draft.deliveryDate,
      bankId: usesTransfer ? matchedBank?.id : undefined,
      bankName: usesTransfer ? draft.bankName || undefined : undefined,
      bankAccountNumber: usesTransfer ? draft.bankAccountNumber || undefined : undefined,
      bankAccountOwner: usesTransfer ? draft.bankAccountOwner || undefined : undefined,
      paymentDeposit,
      paymentRemaining,
      warranty: draft.warranty,
      notes: draft.notes,
    };
  };

  const commitVoiceOrderDraft = (draft: VoiceOrderDraft, msgId?: string) => {
    const payload = buildOrderPayloadFromDraft(draft);
    const saved = onSaveVoiceOrder(payload);
    if (msgId) {
      setDismissedActions((p) => ({ ...p, [msgId]: true }));
    }
    setActiveOrderDraft(null);
    setDraftEditHint(false);

    const speech = `Đã lưu đơn cho ${saved.customerName} rồi anh, còn lại ${formatVNMoneySpeech(
      saved.remainingAmount
    )}, anh có muốn in phiếu hoặc lưu JPG không?`;

    onAddMessage({
      id: `msg-${Date.now()}-saved-ord`,
      role: 'assistant',
      text: `Đã lưu đơn #${saved.orderCode} cho ${saved.customerName} (${saved.productName}) — Tổng: ${formatVND(
        saved.totalPrice
      )}, Còn lại: ${formatVND(saved.remainingAmount)}.`,
      timestamp: new Date().toISOString(),
      savedOrderSummary: {
        orderId: saved.id,
        orderCode: saved.orderCode,
        customerName: saved.customerName,
        remainingAmount: saved.remainingAmount,
      },
    });
    if (settings.assistantReadAloud) speakAndGlow(speech);
  };

  const pushVoiceDraftPrompt = (draft: VoiceOrderDraft) => {
    setActiveOrderDraft(draft);

    if (draft.missingFields.length > 0 && (draft.totalPrice <= 0 || !draft.productName)) {
      const missingParts: string[] = [];
      if (!draft.customerName) missingParts.push('tên khách');
      if (!draft.productName) missingParts.push('tên máy');
      if (draft.totalPrice <= 0) missingParts.push('giá bao nhiêu');
      if (draft.depositAmount <= 0 && !draft.depositExplicitNone) missingParts.push('cọc bao nhiêu');

      const question = `Máy ${draft.productName || '...'} cho ${draft.customerName || 'khách'} — ${
        draft.totalPrice <= 0
          ? `giá bao nhiêu anh? ${draft.depositAmount <= 0 && !draft.depositExplicitNone ? 'Cọc bao nhiêu?' : ''}`
          : `anh bổ sung giúp em: ${missingParts.join(', ')} ạ.`
      }`;

      onAddMessage({
        id: `msg-${Date.now()}-draft-ask`,
        role: 'assistant',
        text: question.trim(),
        timestamp: new Date().toISOString(),
        pendingOrderDraft: draft,
      });
      if (settings.assistantReadAloud) speakAndGlow(question);
      return;
    }

    if (
      draft.missingFields.includes('depositAmount') &&
      !draft.depositExplicitNone &&
      draft.depositAmount <= 0 &&
      learnedHabits?.commonDeposit
    ) {
      const habitDep = learnedHabits.commonDeposit.amount;
      const askHabit = `Đơn hàng: ${draft.customerName || 'Khách mới'}, ${draft.productName}, giá ${formatVNMoneySpeech(
        draft.totalPrice
      )}. Anh cọc ${formatVNMoneySpeech(habitDep)} như mọi lần hả anh?`;
      onAddMessage({
        id: `msg-${Date.now()}-draft-habit`,
        role: 'assistant',
        text: `${askHabit}\n(Bấm nút "Cọc ${formatVND(habitDep)} như mọi lần" hoặc nói "Đúng" / nhập số tiền cọc khác)`,
        timestamp: new Date().toISOString(),
        pendingOrderDraft: draft,
      });
      if (settings.assistantReadAloud) speakAndGlow(askHabit);
      return;
    }

    const depText =
      draft.depositAmount > 0
        ? `cọc ${formatVNMoneySpeech(draft.depositAmount)}${
            draft.depositMethod === 'transfer' ? ' chuyển khoản' : draft.depositMethod === 'cash' ? ' tiền mặt' : ' chưa chọn phương thức nhận cọc'
          }`
        : 'không cọc';
    const spoken = `Đơn hàng: ${draft.customerName || 'Khách mới'}, ${draft.productName}, giá ${formatVNMoneySpeech(
      draft.totalPrice
    )}, ${depText}, giao ${formatDateVietnameseSpeech(draft.deliveryDate)}. Đúng không anh?`;

    onAddMessage({
      id: `msg-${Date.now()}-draft`,
      role: 'assistant',
      text: `Xác nhận tạo đơn hàng:\n• Khách: ${draft.customerName}${draft.phone ? ` (${draft.phone})` : ''}\n• Máy: ${draft.productName}\n• Tổng giá: ${formatVND(draft.totalPrice)} · ${draft.depositAmount > 0 ? `Cọc: ${formatVND(draft.depositAmount)}` : 'Không cọc'} · Giao: ${draft.deliveryDate}`,
      timestamp: new Date().toISOString(),
      pendingOrderDraft: draft,
    });
    if (settings.assistantReadAloud) speakAndGlow(spoken);
  };

  const openShoppingSearchInWeb = async (query: string, speechReply?: string): Promise<boolean> => {
    const cleanQuery = query.trim();
    if (!cleanQuery) return false;
    const action: BrowserAction = {
      type: 'search',
      query: cleanQuery,
      source: 'all',
      speechReply: speechReply || `Đang mở tab Web tìm mua "${cleanQuery}" trên đa sàn.`,
      actionLabel: `Tìm đa sàn: ${cleanQuery}`,
    };
    setShowMiniBrowser(true);
    onNavigateTab('web');

    // TabWeb is lazy-mounted on first visit. Wait for its imperative browser
    // handle instead of firing once before the ref exists and losing the voice search.
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const browser = miniBrowserRef.current;
      if (browser) {
        const result = browser.dispatchAction(action);
        if (result.ok) return true;
      }
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    }

    showCapsuleNotice({
      severity: 'warning',
      title: 'Chưa mở được tìm kiếm đa sàn',
      message: 'Tab Web chưa sẵn sàng. Anh mở tab Web và thử lại lệnh tìm sản phẩm nhé.',
    });
    return false;
  };

  const handleSend = async (
    overrideText?: string,
    sendOpts?: { source?: 'voice' | 'text' }
  ) => {
    const text = (overrideText ?? input).trim();
    if (!text || loading || !settings.assistantEnabled) return;
    // A wake-only transcript activates the assistant; it is not a user question.
    if (isExactWakeWord(text) && !extractAfterWakeWord(text)) {
      console.info('[VL-ASSISTANT-WAKE-ONLY-SKIPPED]', { source: sendOpts?.source || 'text' });
      return;
    }
    const dedupeSig = stripAccentsLower(text).replace(/\\s+/g, ' ').trim();
    if (inFlightSendKeyRef.current === dedupeSig) return;
    const now = Date.now();
    const recentSend = recentSendRef.current;
    if (recentSend?.signature === dedupeSig && now - recentSend.at < 4500) {
      console.info('[VL-ASSISTANT-DUPLICATE-SUPPRESSED]', { source: sendOpts?.source || 'text' });
      return;
    }
    recentSendRef.current = { signature: dedupeSig, at: now };
    inFlightSendKeyRef.current = dedupeSig;
    clearFollowUpTimer();
    lastUserTranscriptRef.current = text;
    if (sendOpts?.source === 'voice') {
      initiatedByVoiceRef.current = true;
    } else if (sendOpts?.source === 'text') {
      initiatedByVoiceRef.current = false;
    }
    setInput('');
    try {
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        text,
        timestamp: new Date().toISOString(),
      };
      onAddMessage(userMsg);

      const lowerClean = stripAccentsLower(extractAfterWakeWord(text) || text);

      if (isGoodbyeTranscript(text)) {
        stopListening({ manual: true });
        setPendingLotteryChoice(null);
        const byeReply = 'Dạ vâng anh Lương, em tắt Micro nghỉ đây ạ. Khi nào cần anh cứ gọi hoặc chạm Mic nhé.';
        onAddMessage({
          id: `msg-${Date.now()}-bye`,
          role: 'assistant',
          text: byeReply,
          timestamp: new Date().toISOString(),
          actionSummary: 'Đã kết thúc phiên thoại',
        });
        if (settings.assistantReadAloud) speakAndGlow(byeReply, false);
        return;
      }

      // 0A. VIETNAM LOTTERY MULTI-TURN CONVERSATION FLOW
      const matchedPendingStation = pendingLotteryChoice
        ? pendingLotteryChoice.stations.find((st) => {
            const stNorm = stripAccentsLower(st.name);
            return lowerClean.includes(stNorm) || lowerClean === st.id.replace(/-/g, ' ');
          }) ||
          (() => {
            const slug = extractLotteryStationSlugOrQuery(text);
            return slug ? { id: slug, name: text.trim(), region: '', regionLabel: '' } : undefined;
          })()
        : undefined;

      if (
        pendingLotteryChoice &&
        /^(khong|ko|thoi|du roi|ngung|khong can|khong xem nua|het roi)$/i.test(lowerClean)
      ) {
        setPendingLotteryChoice(null);
        const stopLotMsg = 'Dạ vâng anh Lương, khi nào cần tra cứu kết quả xổ số anh cứ bảo em nhé.';
        onAddMessage({
          id: `msg-${Date.now()}-lot-stop`,
          role: 'assistant',
          text: stopLotMsg,
          timestamp: new Date().toISOString(),
          actionSummary: 'Kết thúc tra xổ số',
        });
        if (settings.assistantReadAloud) speakAndGlow(stopLotMsg, false);
        return;
      }

      if (isLotteryQuery(text) || matchedPendingStation) {
        setLoading(true);
        try {
          const directSlug = matchedPendingStation?.id || extractLotteryStationSlugOrQuery(text);
          if (!directSlug) {
            const lotSched = await lookupLotteryPublic('');
            const stations = lotSched.schedule.stations || [];
            if (stations.length > 0) {
              setPendingLotteryChoice({ stations });
              const mb = stations.filter((s) => (s.region || s.regionLabel) === 'Miền Bắc').map((s) => s.name);
              const mt = stations.filter((s) => (s.region || s.regionLabel) === 'Miền Trung').map((s) => s.name);
              const mn = stations.filter((s) => (s.region || s.regionLabel) === 'Miền Nam').map((s) => s.name);
              const parts: string[] = [];
              if (mn.length) parts.push(`Miền Nam: ${mn.join(', ')}`);
              if (mt.length) parts.push(`Miền Trung: ${mt.join(', ')}`);
              if (mb.length) parts.push(`Miền Bắc: ${mb.join(', ')}`);
              const msgText = `Hôm nay ${lotSched.schedule.weekdayLabel} (${lotSched.schedule.displayDate}) có các đài mở thưởng:\n• ${parts.join('\n• ')}\nAnh muốn em đọc đài nào ạ?`;
              const spokenText = sanitizeTextForTts(
                `Hôm nay ${lotSched.schedule.weekdayLabel} có các đài ${stations.map((s) => s.name).join(', ')}. Anh muốn em đọc đài nào ạ?`,
                360
              );
              onAddMessage({
                id: `msg-${Date.now()}-lot-sched`,
                role: 'assistant',
                text: msgText,
                timestamp: new Date().toISOString(),
                lotteryStations: stations,
                mediaOptions: [{ id: 'minhngoc', label: 'Mở Minh Ngọc', url: lotSched.fallbackUrl }],
                actionSummary: 'Lịch mở thưởng xổ số hôm nay',
              });
              if (settings.assistantReadAloud) speakAndGlow(spokenText, true);
            } else {
              const failTxt = 'Chưa lấy được lịch mở thưởng xổ số lúc này, anh có thể mở nhanh Minh Ngọc bên dưới nhé.';
              onAddMessage({
                id: `msg-${Date.now()}-lot-err`,
                role: 'assistant',
                text: failTxt,
                timestamp: new Date().toISOString(),
                mediaOptions: [{ id: 'minhngoc', label: 'Xem trên Minh Ngọc', url: lotSched.fallbackUrl }],
              });
              if (settings.assistantReadAloud) speakAndGlow(failTxt, false);
            }
            return;
          }

          const lotOutcome = await lookupLotteryPublic(directSlug);
          const todayStations = lotOutcome.schedule.stations || [];
          if (todayStations.length > 0) {
            setPendingLotteryChoice({ stations: todayStations });
          }
          const payload: LotteryResultPayload = lotOutcome.result || {
            ok: false,
            status: 'source_unavailable',
            stationName: matchedPendingStation?.name || directSlug,
            sourceUrl: lotOutcome.fallbackUrl,
            message: 'Tạm chưa tải được bảng số trực tiếp lúc này. Anh bấm mở Minh Ngọc bên dưới nhé.',
          };
          const resolvedStationName = payload.station?.name || payload.stationName || matchedPendingStation?.name || directSlug;
          const resolvedDrawDate = payload.displayDate || payload.drawDate || lotOutcome.schedule.displayDate;
          const resolvedPrizes = payload.prizes || [];

          if (payload.status === 'available' && resolvedPrizes.length > 0) {
            const chatText = `Kết quả xổ số ${resolvedStationName}${resolvedDrawDate ? ` (${resolvedDrawDate})` : ''} từ ${payload.sourceName || 'xskt.com.vn'}:\nAnh có muốn xem thêm đài khác không ạ?`;
            const speechText =
              lotOutcome.ttsSummary ||
              sanitizeTextForTts(`Kết quả xổ số đài ${resolvedStationName} ${resolvedDrawDate}.`, 320);
            onAddMessage({
              id: `msg-${Date.now()}-lot-res`,
              role: 'assistant',
              text: chatText,
              timestamp: new Date().toISOString(),
              lotteryResult: payload,
              lotteryStations: todayStations,
              mediaOptions: [{ id: 'minhngoc', label: 'Đối chiếu Minh Ngọc', url: lotOutcome.fallbackUrl }],
              actionSummary: `KQXS ${resolvedStationName}`,
            });
            if (settings.assistantReadAloud) speakAndGlow(speechText, true);
          } else {
            const honestMsg = sanitizeTextForTts(
              payload.message ||
                `Hiện chưa có kết quả chính thức cho đài ${resolvedStationName}. Anh có muốn xem đài khác không ạ?`,
              300
            );
            onAddMessage({
              id: `msg-${Date.now()}-lot-wait`,
              role: 'assistant',
              text: honestMsg,
              timestamp: new Date().toISOString(),
              lotteryResult: payload,
              lotteryStations: todayStations,
              mediaOptions: [{ id: 'minhngoc', label: 'Mở trang Minh Ngọc', url: lotOutcome.fallbackUrl }],
              actionSummary: `Tra cứu ${resolvedStationName}`,
            });
            if (settings.assistantReadAloud) speakAndGlow(honestMsg, Boolean(todayStations.length));
          }
        } catch {
          const netMsg = 'Không kết nối được nguồn xổ số lúc này. Anh mở nhanh Minh Ngọc hoặc kiểm tra lại mạng nhé.';
          onAddMessage({
            id: `msg-${Date.now()}-lot-neterr`,
            role: 'assistant',
            text: netMsg,
            timestamp: new Date().toISOString(),
            mediaOptions: [{ id: 'minhngoc', label: 'Mở Minh Ngọc', url: 'https://www.minhngoc.net.vn/' }],
          });
          if (settings.assistantReadAloud) speakAndGlow(netMsg, false);
        } finally {
          setLoading(false);
        }
        return;
      }

      const localIntent = detectLocalIntent(text, customers);

      if (localIntent?.kind === 'news_query') {
        setLoading(true);
        try {
          const news = await lookupNewsRss(localIntent.query);
          if (news.ok && news.items.length > 0) {
            const newsText = news.items.map((item, index) => `${index + 1}. ${item.title}${item.description ? `\n${item.description}` : ''}\nNguồn: ${item.source}`).join('\n\n');
            const sourceWarning = news.sourceErrors.length ? `\n\nLưu ý: một số nguồn RSS không phản hồi: ${news.sourceErrors.join('; ')}.` : '';
            onAddMessage({
              id: `msg-${Date.now()}-rss`,
              role: 'assistant',
              text: `Tin công khai từ RSS${localIntent.query ? ` về ${localIntent.query}` : ''}:${news.fromCache ? ' (dữ liệu đã lưu, chưa xác minh bản mới nhất)' : ''}\n\n${newsText}${sourceWarning}`,
              timestamp: new Date().toISOString(),
              mediaOptions: news.items.map((item, index) => ({ id: `rss-${index}`, label: `${item.source}: ${item.title.slice(0, 52)}`, url: item.url })),
              actionSummary: `Đọc ${news.items.length} tin RSS`,
              webQuery: localIntent.query || 'tin mới nhất',
            });
            const spokenNews = sanitizeTextForTts(
              `Bản tin hôm nay có ${news.items.length} tin. ${news.items.map((item, index) =>
                `Tin thứ ${index + 1}: ${item.title}. ${item.description || ''} Nguồn: ${item.source}.`
              ).join(' ')}`,
              2600
            );
            speakAndGlow(spokenNews, false);
          } else {
            const message = 'Hiện chưa lấy được bản tin RSS phù hợp từ các nguồn công khai. Em không tự tạo tin; anh có thể mở trang tin để kiểm tra trực tiếp.';
            onAddMessage({
              id: `msg-${Date.now()}-rss-empty`,
              role: 'assistant',
              text: message,
              timestamp: new Date().toISOString(),
              mediaOptions: [
                { id: 'rss-gov', label: 'Báo Chính phủ', url: 'https://baochinhphu.vn/' },
                { id: 'rss-vne', label: 'VnExpress', url: 'https://vnexpress.net/' },
              ],
              actionSummary: 'Nguồn RSS chưa trả dữ liệu',
            });
            if (settings.assistantReadAloud) speakAndGlow(message, false);
          }
        } catch {
          const message = 'Không kết nối được nguồn tin RSS lúc này. Em chưa xác minh được tin mới.';
          onAddMessage({ id: `msg-${Date.now()}-rss-error`, role: 'assistant', text: message, timestamp: new Date().toISOString() });
          if (settings.assistantReadAloud) speakAndGlow(message, false);
        } finally {
          setLoading(false);
        }
        return;
      }

      if (localIntent?.kind === 'knowledge_query') {
        setLoading(true);
        setShowMiniBrowser(true);
        onNavigateTab('web');
        try {
          const knowledge = await lookupOpenKnowledge(localIntent.query);
          const message = knowledge.ok
            ? `${knowledge.title}\n\n${knowledge.summary}\n\nNguồn: ${knowledge.source}.${knowledge.fromCache ? ' Dữ liệu lấy từ bộ nhớ đệm, chưa xác minh cập nhật mới nhất.' : ''} Đây là thông tin tóm tắt; anh có thể mở nguồn để xem đầy đủ.`
            : `${knowledge.error || 'Chưa tìm được mục kiến thức phù hợp.'} Em không tự đoán nội dung.`;
          onAddMessage({
            id: `msg-${Date.now()}-knowledge`,
            role: 'assistant',
            text: message,
            timestamp: new Date().toISOString(),
            mediaOptions: [{ id: 'knowledge-source', label: knowledge.ok ? `Mở ${knowledge.source}` : 'Tìm trên Wikipedia', url: knowledge.url }],
            actionSummary: knowledge.ok ? `Tra cứu ${knowledge.source}: ${knowledge.title}` : 'Nguồn kiến thức chưa trả kết quả',
            webQuery: localIntent.query,
          });
          if (settings.assistantReadAloud) speakAndGlow(sanitizeTextForTts(message, 480), false);
        } catch {
          const message = 'Không kết nối được Wikipedia hoặc Wikidata lúc này. Em chưa có dữ liệu để xác minh câu trả lời.';
          onAddMessage({ id: `msg-${Date.now()}-knowledge-error`, role: 'assistant', text: message, timestamp: new Date().toISOString() });
          if (settings.assistantReadAloud) speakAndGlow(message, false);
        } finally {
          setLoading(false);
        }
        return;
      }

      const isShoppingIntent =
        localIntent?.kind === 'shopping' || isShoppingOrSuggestionQuery(text);
      const isHighPriorityNonOrderIntent = Boolean(
        isShoppingIntent ||
          (localIntent &&
            (localIntent.kind === 'play_music' ||
              localIntent.kind === 'play_movie' ||
              localIntent.kind === 'search_media' ||
              localIntent.kind === 'maps_directions' ||
              localIntent.kind === 'maps_search' ||
              localIntent.kind === 'media_control' ||
              localIntent.kind === 'time_date_tet' ||
              localIntent.kind === 'weather_query' ||
              localIntent.kind === 'open_app' ||
              localIntent.kind === 'device_control' ||
              localIntent.kind === 'read_today_notifications' ||
              localIntent.kind === 'stop_notification_reading' ||
              localIntent.kind === 'call_contact' ||
              localIntent.kind === 'send_message'))
      );

      // 0. CUSTOMER INQUIRY FOLLOW-UP COMMANDS
      if (!isHighPriorityNonOrderIntent) {
        const isNotClosedReply =
          lowerClean === 'chua chot' ||
          lowerClean === 'chua' ||
          lowerClean.includes('chua chot don') ||
          lowerClean.includes('khach chua chot');
        if (isNotClosedReply && !activeOrderDraft) {
          const latestInq = getLatestActiveInquiry(true);
          if (latestInq) {
            updateCustomerInquiryStatus(latestInq.id, 'pending');
            const pendingTxt = `Dạ em đã ghi nhận khách ${latestInq.sender} hỏi ${latestInq.detectedProduct} là chưa chốt, chưa tạo đơn. Em vẫn giữ lại thông tin này, khi nào chốt anh cứ nói "Chốt đơn" hoặc "Tạo đơn cho khách ${latestInq.sender}" nhé.`;
            onAddMessage({
              id: `msg-${Date.now()}-inq-pending`,
              role: 'assistant',
              text: pendingTxt,
              timestamp: new Date().toISOString(),
              actionSummary: `Giữ thông tin hỏi giá: ${latestInq.sender}`,
            });
            if (settings.assistantReadAloud) speakAndGlow(pendingTxt, false);
            return;
          }
        }

        const isRecallInquiry =
          lowerClean.includes('khach nao moi hoi') ||
          lowerClean.includes('khach nao chua chot') ||
          lowerClean.includes('khach hoi gia');
        if (isRecallInquiry) {
          const latestInq = getLatestActiveInquiry(true);
          const recallTxt = latestInq
            ? `Gần nhất có khách ${latestInq.sender} (${latestInq.appName}) hỏi "${latestInq.detectedProduct}" lúc ${new Date(latestInq.receivedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}: "${latestInq.message}". Trạng thái: ${latestInq.status === 'pending' ? 'chưa chốt' : 'đang chờ xác nhận'}. Anh có muốn tạo đơn không?`
            : 'Hiện chưa có tin nhắn khách hỏi giá nào đang chờ chốt anh Lương nhé.';
          onAddMessage({
            id: `msg-${Date.now()}-inq-recall`,
            role: 'assistant',
            text: recallTxt,
            timestamp: new Date().toISOString(),
            actionSummary: 'Nhắc lại khách hỏi giá',
          });
          if (settings.assistantReadAloud) speakAndGlow(recallTxt, false);
          return;
        }

        const isQuickCloseInquiry =
          !activeOrderDraft &&
          (lowerClean === 'chot don' ||
            lowerClean === 'chot roi' ||
            lowerClean === 'da chot' ||
            lowerClean === 'chot don luon' ||
            lowerClean === 'tao don luon' ||
            lowerClean === 'chot');
        if (isQuickCloseInquiry) {
          const latestInq = getLatestActiveInquiry(true);
          if (latestInq) {
            const matched = matchCustomersByName(latestInq.sender, customers);
            const pool = matched.exact.length > 0 ? matched.exact : matched.partial;
            if (pool.length > 1) {
              const choices = pool
                .slice(0, 4)
                .map((c, i) => `${i + 1}. ${c.name}${c.phone ? ` (${c.phone})` : ''}`)
                .join('\n');
              const askTxt = `Trong danh bạ có ${pool.length} khách trùng tên gần với "${latestInq.sender}":\n${choices}\nAnh muốn tạo đơn cho khách nào? (Em chưa tự gửi tin nhắn cho khách.)`;
              onAddMessage({
                id: `msg-${Date.now()}-inq-disambig`,
                role: 'assistant',
                text: askTxt,
                timestamp: new Date().toISOString(),
                actionSummary: 'Cần chọn đúng khách hàng',
              });
              if (settings.assistantReadAloud) {
                speakAndGlow(
                  `Trong danh bạ có ${pool.length} khách gần tên ${latestInq.sender}. Anh cho em biết tạo đơn cho khách nào kèm số điện thoại nhé.`,
                  false
                );
              }
              return;
            }
            const single = pool[0];
            const draft: VoiceOrderDraft = {
              id: `draft-${Date.now()}`,
              customerName: single ? single.name : latestInq.sender,
              phone: single?.phone || '',
              address: single?.address || '',
              productName: latestInq.detectedProduct !== 'sản phẩm' ? latestInq.detectedProduct : '',
              totalPrice: 0,
              depositAmount: 0,
              depositExplicitNone: false,
              shippingFee: 0,
              deliveryDate: new Date().toISOString().slice(0, 10),
              notes: `Từ tin nhắn ${latestInq.appName}: ${latestInq.message}`,
              missingFields: [
                ...(latestInq.detectedProduct === 'sản phẩm' ? (['productName'] as const) : []),
                'totalPrice',
                'depositAmount',
              ],
            };
            updateCustomerInquiryStatus(latestInq.id, 'converted', {
              id: single?.id,
              name: single?.name || latestInq.sender,
            });
            pushVoiceDraftPrompt(draft);
            return;
          }
        }
      }

      // 1. MULTI-TURN VOICE ORDER DRAFT HANDLING
      if (activeOrderDraft && !isHighPriorityNonOrderIntent) {
        if (
          lowerClean === 'huy' ||
          lowerClean === 'huy don' ||
          lowerClean.includes('huy tao don')
        ) {
          setActiveOrderDraft(null);
          setDraftEditHint(false);
          const cancelTxt = 'Đã hủy đơn nháp anh Lương nhé.';
          onAddMessage({
            id: `msg-${Date.now()}-cancel`,
            role: 'assistant',
            text: cancelTxt,
            timestamp: new Date().toISOString(),
          });
          if (settings.assistantReadAloud) speakAndGlow(cancelTxt);
          return;
        }

        if (
          activeOrderDraft.missingFields.includes('depositAmount') &&
          learnedHabits?.commonDeposit &&
          (lowerClean === 'dung' ||
            lowerClean === 'dung roi' ||
            lowerClean === 'co' ||
            lowerClean === 'ok' ||
            lowerClean.includes('nhu moi lan')) &&
          activeOrderDraft.totalPrice > 0 &&
          activeOrderDraft.productName
        ) {
          const applied: VoiceOrderDraft = {
            ...activeOrderDraft,
            depositAmount: learnedHabits.commonDeposit.amount,
            missingFields: activeOrderDraft.missingFields.filter((f) => f !== 'depositAmount'),
          };
          pushVoiceDraftPrompt(applied);
          return;
        }

        if (
          (lowerClean === 'dung' ||
            lowerClean === 'dung roi' ||
            lowerClean === 'ok' ||
            lowerClean === 'luu' ||
            lowerClean === 'luu don' ||
            lowerClean === 'dung luu don') &&
          activeOrderDraft.totalPrice > 0 &&
          activeOrderDraft.productName
        ) {
          commitVoiceOrderDraft(activeOrderDraft);
          return;
        }

        const editRes = applyVoiceDraftEdit(text, activeOrderDraft, customers, inventory);
        if (editRes) {
          setDraftEditHint(false);
          onAddMessage({
            id: `msg-${Date.now()}-draft-edit`,
            role: 'assistant',
            text: `${editRes.summary}. Anh kiểm tra lại thông tin mới bên dưới:`,
            timestamp: new Date().toISOString(),
            pendingOrderDraft: editRes.updated,
          });
          setActiveOrderDraft(editRes.updated);
          if (settings.assistantReadAloud) {
            speakAndGlow(`${editRes.summary}, đúng chưa anh?`);
          }
          return;
        }

        if (activeOrderDraft.missingFields.length > 0 || draftEditHint) {
          const merged = parseVoiceOrderDraft(text, customers, inventory, savedBank, activeOrderDraft);
          if (merged) {
            setDraftEditHint(false);
            pushVoiceDraftPrompt(merged);
            return;
          }
        }
      }

      if (!isHighPriorityNonOrderIntent && isVoiceOrderCreationCommand(text)) {
        const namedMatch = text.match(/(?:tạo đơn|lên đơn|đặt đơn|chốt đơn)\s+(?:cho\s+)?(?:khách(?:\s+hàng)?\s+)?([^\d,.;]{2,40})/i);
        const queriedName = namedMatch?.[1]
          ?.replace(/\b(máy|mua|lấy|đặt|giá|cọc|triệu|tr|ngàn|k|nhé|nha|giúp|giùm|em|anh)\b.*$/i, '')
          .trim();
        if (queriedName && queriedName.length >= 2) {
          const hits = matchCustomersByName(queriedName, customers);
          const pool = hits.exact.length > 0 ? hits.exact : hits.partial;
          if (pool.length > 1) {
            const listStr = pool
              .slice(0, 4)
              .map((c, i) => `${i + 1}. ${c.name}${c.phone ? ` (${c.phone})` : ''}`)
              .join('\n');
            const disambigMsg = `Có ${pool.length} khách phù hợp với "${queriedName}":\n${listStr}\nAnh cho em biết tên đầy đủ hoặc số điện thoại để tránh nhầm đơn nhé.`;
            onAddMessage({
              id: `msg-${Date.now()}-cust-dup`,
              role: 'assistant',
              text: disambigMsg,
              timestamp: new Date().toISOString(),
              actionSummary: 'Xác nhận khách hàng trùng tên',
            });
            if (settings.assistantReadAloud) {
              speakAndGlow(`Có ${pool.length} khách tên ${queriedName}, anh chọn đúng khách giúp em nhé.`, false);
            }
            return;
          }
        }

        const parsedDraft = parseVoiceOrderDraft(text, customers, inventory, savedBank, null);
        if (parsedDraft) {
          const priorInq = findInquiryByCustomerName(parsedDraft.customerName || queriedName || '');
          if (priorInq) {
            if (!parsedDraft.productName && priorInq.detectedProduct !== 'sản phẩm') {
              parsedDraft.productName = priorInq.detectedProduct;
              parsedDraft.missingFields = parsedDraft.missingFields.filter((f) => f !== 'productName');
            }
            if (!parsedDraft.notes) {
              parsedDraft.notes = `Từ tin nhắn ${priorInq.appName}: ${priorInq.message}`;
            }
            updateCustomerInquiryStatus(priorInq.id, 'converted', {
              name: parsedDraft.customerName || priorInq.sender,
            });
          }
          pushVoiceDraftPrompt(parsedDraft);
          return;
        }
      }

      // Helper: dispatch structured browser action directly to embedded AssistantMiniBrowser (auto-switches to Tab Web)
      const runAssistantBrowserAction = (action: BrowserAction) => {
        if (action.type !== 'close_browser') {
          setShowMiniBrowser(true);
          onNavigateTab('web');
        } else {
          setShowMiniBrowser(false);
        }
        const outcome = miniBrowserRef.current?.dispatchAction(action);
        if (!outcome && action.type !== 'close_browser') {
          window.setTimeout(() => {
            miniBrowserRef.current?.dispatchAction(action);
          }, 70);
        }
        const replyText = outcome?.ok === false && outcome.message ? outcome.message : action.speechReply;
        onAddMessage({
          id: `msg-${Date.now()}-browser`,
          role: 'assistant',
          text: replyText,
          timestamp: new Date().toISOString(),
          actionSummary: action.actionLabel,
        });
        if (settings.assistantReadAloud) {
          speakAndGlow(replyText, false);
        }
      };

      const browserCtxSnapshot = miniBrowserRef.current?.getContext() || {
        isOpen: showMiniBrowser,
        currentQuery: '',
        currentSource: 'all' as const,
        customSources: undefined,
      };
      const resolveBrowserAction = async (rawText: string, context: {
        browserOpen: boolean;
        currentQuery: string;
        currentSource: string;
        customSources?: unknown[];
      }): Promise<BrowserAction | null> => {
        const nativeAction = await nativeResolveAssistantBrowserCommand(rawText, context);
        if (nativeAction) return nativeAction as unknown as BrowserAction;
        return parseAssistantBrowserAction(rawText, {
          browserOpen: context.browserOpen,
          currentQuery: context.currentQuery,
          currentSource: context.currentSource as any,
          customSources: context.customSources as any,
        });
      };

      if (showMiniBrowser && (!localIntent || localIntent.kind === 'shopping')) {
        const followUpAction = await resolveBrowserAction(text, {
          browserOpen: true,
          currentQuery: browserCtxSnapshot.currentQuery,
          currentSource: browserCtxSnapshot.currentSource,
          customSources: browserCtxSnapshot.customSources,
        });
        if (followUpAction) {
          runAssistantBrowserAction(followUpAction);
          return;
        }
      }

      if (localIntent?.kind === 'time_date_tet') {
        onAddMessage({
          id: `msg-${Date.now()}-clock`,
          role: 'assistant',
          text: localIntent.reply,
          timestamp: new Date().toISOString(),
          actionSummary: 'Đồng hồ & lịch thực tế',
        });
        if (settings.assistantReadAloud) speakAndGlow(localIntent.reply, false);
        return;
      }

      if (localIntent?.kind === 'read_today_notifications') {
        const nativeHistory = await nativeGetRecentNotifications();
        const nativeItems: NotificationItem[] = nativeHistory
          .map((item): NotificationItem | null => {
            const timestampMs = Number(item.postTime || item.timestamp || 0);
            if (!Number.isFinite(timestampMs) || timestampMs <= 0) return null;
            return {
              id: item.uniqueKey || `${item.packageName}|${timestampMs}|${item.sender}|${item.message}`,
              profileId: item.profileId,
              packageName: item.packageName || '',
              appName: item.appName || item.packageName || 'Thông báo',
              sender: item.sender || '',
              message: item.message || '',
              timestamp: new Date(timestampMs).toISOString(),
              readAloud: false,
            } satisfies NotificationItem;
          })
          .filter((item): item is NotificationItem => item !== null);

        // Merge the live UI list with the persisted native history; native IDs deduplicate
        // notifications already loaded in the current session without losing older Zalo items.
        const mergedById = new Map<string, NotificationItem>();
        [...notifications, ...nativeItems].forEach((item) => mergedById.set(item.id, item));
        const allHistory = [...mergedById.values()];
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const appFilter = localIntent.app;
        const senderFilter = stripAccentsLower(localIntent.sender || '');
        const matchesApp = (item: NotificationItem) => {
          if (!appFilter) return true;
          const source = stripAccentsLower(`${item.appName} ${item.packageName}`);
          if (appFilter === 'zalo') return source.includes('zalo') || source.includes('com.zing.zalo');
          if (appFilter === 'messenger') return source.includes('messenger') || source.includes('com.facebook.orca');
          if (appFilter === 'facebook') return source.includes('facebook') || source.includes('com.facebook.katana');
          if (appFilter === 'sms') return source.includes('sms') || source.includes('message') || source.includes('tin nhan');
          return /ngan hang|bank|acb|mbmobile|vietcombank|techcombank|bidv|vietinbank|vpbank|sacombank|agribank/.test(source);
        };
        const filteredHistory = allHistory.filter((item) => {
          const itemTime = new Date(item.timestamp).getTime();
          if (!Number.isFinite(itemTime) || !matchesApp(item)) return false;
          if (localIntent.todayOnly && itemTime < todayStart.getTime()) return false;
          if (senderFilter && !stripAccentsLower(item.sender).includes(senderFilter)) return false;
          return true;
        });
        const limit = Math.max(1, Math.min(50, localIntent.limit || 10));
        const selectedItems = filteredHistory
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .slice(0, limit)
          .reverse();
        const scopeLabel = localIntent.todayOnly ? 'Hôm nay' : 'Trong lịch sử đã lưu';
        const appLabel = appFilter === 'zalo' ? ' Zalo' : appFilter === 'messenger' ? ' Messenger' : appFilter === 'facebook' ? ' Facebook' : appFilter === 'sms' ? ' SMS' : appFilter === 'bank' ? ' ngân hàng' : '';

        if (selectedItems.length === 0) {
          const emptyMsg = `Không tìm thấy thông báo${appLabel} ${localIntent.todayOnly ? 'hôm nay' : 'trong lịch sử đã lưu'}.${nativeHistory.length === 0 ? ' Ứng dụng chưa có dữ liệu lịch sử thông báo native để đọc lại.' : ''}`;
          onAddMessage({
            id: `msg-${Date.now()}-todaynotif-empty`,
            role: 'assistant',
            text: emptyMsg,
            timestamp: new Date().toISOString(),
          });
          if (settings.assistantReadAloud) speakAndGlow(emptyMsg);
          return;
        }

        const totalBankIn = selectedItems.reduce((sum, n) => {
          const parsedTx = parseIncomingTransferNotification(n, customers);
          return sum + (parsedTx && parsedTx.source === 'bank' ? parsedTx.amount : 0);
        }, 0);
        const spokenList = selectedItems
          .map((n, idx) => {
            const timeStr = new Date(n.timestamp).toLocaleString('vi-VN', {
              day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
            });
            return `Thông báo ${idx + 1}, lúc ${timeStr}, từ ${n.appName}, ${n.sender}: ${n.message}.`;
          })
          .join(' ');
        const totalSpeech = totalBankIn > 0
          ? ` Tổng tiền chuyển khoản nhận được trong các thông báo này là ${formatVNMoneySpeech(totalBankIn)}.`
          : '';
        const fullSpeech = `${scopeLabel} anh có ${selectedItems.length} thông báo${appLabel}. ${spokenList}${totalSpeech}`;

        onAddMessage({
          id: `msg-${Date.now()}-todaynotif`,
          role: 'assistant',
          text: `Tìm thấy ${selectedItems.length} thông báo${appLabel} ${localIntent.todayOnly ? 'hôm nay' : 'trong lịch sử'}${totalBankIn > 0 ? ` · Tổng tiền CK nhận: ${formatVND(totalBankIn)}` : ''}:`,
          timestamp: new Date().toISOString(),
          todayNotificationsSummary: {
            items: selectedItems,
            totalBankIn,
          },
        });
        if (settings.assistantReadAloud) speakAndGlow(fullSpeech);
        return;
      }

      if (localIntent?.kind === 'navigate_tab') {
        const reply = `Đang mở tab ${localIntent.label} cho anh Lương.`;
        onNavigateTab(localIntent.tab);
        onAddMessage({
          id: `msg-${Date.now()}-nav`,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: `Đã chuyển sang ${localIntent.label}`,
        });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }

      if (localIntent?.kind === 'search_orders') {
        const q = stripAccentsLower(localIntent.customerQuery).replace(/^(anh|chi|chu|bac|em|co)\s+/i, '');
        const matched = orders.filter(
          (o) =>
            stripAccentsLower(o.customerName).includes(q) ||
            stripAccentsLower(o.orderCode).includes(q) ||
            o.phone.includes(q)
        );
        const reply =
          matched.length > 0
            ? `Tìm thấy ${matched.length} đơn hàng của "${localIntent.customerQuery}":`
            : `Không tìm thấy đơn hàng nào của "${localIntent.customerQuery}".`;
        onAddMessage({
          id: `msg-${Date.now()}-findord`,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          matchingOrders: matched.slice(0, 6),
        });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }

      if (localIntent?.kind === 'delete_order_request') {
        const q = stripAccentsLower(localIntent.customerQuery).replace(/^(anh|chi|chu|bac|em|co)\s+/i, '');
        const target = orders.find(
          (o) =>
            stripAccentsLower(o.customerName).includes(q) ||
            stripAccentsLower(o.orderCode).includes(q)
        );
        if (!target) {
          const notFound = `Không tìm thấy đơn hàng nào khớp với "${localIntent.customerQuery}" để xóa.`;
          onAddMessage({
            id: `msg-${Date.now()}-delnf`,
            role: 'assistant',
            text: notFound,
            timestamp: new Date().toISOString(),
          });
          if (settings.assistantReadAloud) speakAndGlow(notFound);
          return;
        }
        const ask = `Anh có chắc chắn muốn xóa đơn #${target.orderCode} của ${target.customerName} (${target.productName}) không?`;
        onAddMessage({
          id: `msg-${Date.now()}-delconfirm`,
          role: 'assistant',
          text: ask,
          timestamp: new Date().toISOString(),
          pendingDeleteOrder: {
            orderId: target.id,
            orderCode: target.orderCode,
            customerName: target.customerName,
            productName: target.productName,
          },
        });
        if (settings.assistantReadAloud) speakAndGlow(ask);
        return;
      }

      if (localIntent?.kind === 'business_qa') {
        const answer = generateOfflineAssistantReply(text, { orders, customers, inventory });
        onAddMessage({
          id: `msg-${Date.now()}-bqa`,
          role: 'assistant',
          text: answer,
          timestamp: new Date().toISOString(),
          actionSummary: 'Dữ liệu thực tế cửa hàng VĨ LƯƠNG BUSINESS',
        });
        if (settings.assistantReadAloud) speakAndGlow(answer, true);
        return;
      }

      if (localIntent?.kind === 'stop_notification_reading') {
        audioTaskManager.cancelNotificationReading(true);
        const reply = 'Đã dừng đọc thông báo.';
        showCapsuleNotice({ severity: 'info', message: reply });
        onAddMessage({
          id: `msg-${Date.now()}-stopnotif`,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: 'Đã dừng đọc thông báo',
        });
        return;
      }

      if (localIntent?.kind === 'device_volume') {
        const current = await nativeGetSystemVolume(localIntent.stream);
        const currentValue = current?.value ?? 50;
        const target = localIntent.operation === 'set' ? (localIntent.value ?? currentValue) : localIntent.operation === 'up' ? Math.min(100, currentValue + 10) : localIntent.operation === 'down' ? Math.max(0, currentValue - 10) : currentValue;
        const result = localIntent.operation === 'read' ? current : await nativeSetSystemVolume(localIntent.stream, target);
        const actual = result?.value ?? target;
        const reply = result?.ok ? 'Âm lượng ' + localIntent.label + ' hiện ở mức ' + actual + '%.' : 'Không đọc hoặc chỉnh được âm lượng ' + localIntent.label + ': ' + (result?.error || 'Android không phản hồi.');
        onAddMessage({ id: 'msg-' + Date.now() + '-device-volume', role: 'assistant', text: reply, timestamp: new Date().toISOString(), actionSummary: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'media_control') {
        let reply = '';
        switch (localIntent.action) {
          case 'pause':
            reply = pauseMedia(true)
              ? 'Đã tạm dừng phát media.'
              : 'Hiện không có bài nhạc hoặc phim nào đang phát.';
            break;
          case 'resume':
            reply = resumeMedia(true)
              ? 'Đã tiếp tục phát.'
              : 'Hiện chưa có bài nhạc hoặc phim nào để tiếp tục.';
            break;
          case 'next': {
            const item = nextTrack();
            reply = item
              ? `Đang chuyển sang: ${item.title}.`
              : 'Danh sách hiện tại chỉ có 1 mục, chưa có bài tiếp theo.';
            break;
          }
          case 'prev': {
            const item = prevTrack();
            reply = item
              ? `Đang quay lại: ${item.title}.`
              : 'Danh sách hiện tại chỉ có 1 mục, chưa có bài trước đó.';
            break;
          }
          case 'stop':
            stopMusicCompletely();
            reply = 'Đã tắt trình phát media.';
            break;
          case 'open_youtube': {
            const opened = await openCurrentInExternal('youtube');
            reply = opened
              ? 'Đang mở nội dung hiện tại bằng YouTube.'
              : 'Chưa có nội dung nào trong trình phát để mở trên YouTube.';
            break;
          }
          case 'volume_up': {
            const current = await nativeGetSystemVolume('media');
            const result = await nativeSetSystemVolume('media', Math.min(100, (current?.value ?? settings.mediaVolume ?? 50) + 10));
            const nextVol = result.value ?? Math.min(100, (current?.value ?? settings.mediaVolume ?? 50) + 10);
            onUpdateSettings({ mediaVolume: nextVol });
            reply = result.ok ? `Đã tăng âm lượng điện thoại lên ${nextVol}%.` : `Không tăng được âm lượng hệ thống: ${result.error || 'Android từ chối thao tác.'}`;
            break;
          }
          case 'volume_down': {
            const current = await nativeGetSystemVolume('media');
            const result = await nativeSetSystemVolume('media', Math.max(0, (current?.value ?? settings.mediaVolume ?? 50) - 10));
            const nextVol = result.value ?? Math.max(0, (current?.value ?? settings.mediaVolume ?? 50) - 10);
            onUpdateSettings({ mediaVolume: nextVol });
            reply = result.ok ? `Đã giảm âm lượng điện thoại xuống ${nextVol}%.` : `Không giảm được âm lượng hệ thống: ${result.error || 'Android từ chối thao tác.'}`;
            break;
          }
          case 'volume_set': {
            const requested = Math.max(0, Math.min(100, localIntent.volumeValue ?? 75));
            const result = await nativeSetSystemVolume('media', requested);
            const nextVol = result.value ?? requested;
            onUpdateSettings({ mediaVolume: nextVol });
            reply = result.ok ? `Đã đặt âm lượng điện thoại ở mức ${nextVol}%.` : `Không đặt được âm lượng hệ thống: ${result.error || 'Android từ chối thao tác.'}`;
            break;
          }
        }
        showCapsuleNotice({ severity: 'info', message: reply });
        onAddMessage({
          id: `msg-${Date.now()}-mediactrl`,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: reply,
        });
        if (settings.assistantReadAloud && localIntent.action !== 'resume') {
          speakAndGlow(reply, false);
        }
        return;
      }

      if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media') {
        const mediaKind = localIntent.kind === 'play_movie' ? 'movie' : localIntent.mediaKind;
        await runAssistantMediaRequest(mediaKind, localIntent.query, '', 'local-intent');
        return;
      }

      if (localIntent?.kind === 'stop_music') {
        stopMusicCompletely();
        const reply = 'Đã dừng phát nhạc theo yêu cầu của anh Lương.';
        showCapsuleNotice({ severity: 'info', message: reply });
        onAddMessage({
          id: `msg-${Date.now()}-stopmusic`,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: 'Đã tắt nhạc',
        });
        if (settings.assistantReadAloud) speakAndGlow(reply, false);
        return;
      }

      if (localIntent?.kind === 'weather_query') {
        setLoading(true);
        try {
          const rawNorm = stripAccentsLower(localIntent.rawQuery || '');
          const userNamedOtherPlace =
            rawNorm.includes('ha noi') ||
            rawNorm.includes('da nang') ||
            rawNorm.includes('da lat') ||
            rawNorm.includes('can tho') ||
            rawNorm.includes('hai phong') ||
            rawNorm.includes('nha trang') ||
            rawNorm.includes('vung tau') ||
            rawNorm.includes('hue') ||
            rawNorm.includes('phu quoc') ||
            rawNorm.includes('binh duong') ||
            rawNorm.includes('dong nai') ||
            /\b(o|tai)\s+(quan|huyen|phuong|xa|thanh pho|tp|tinh)\s+/.test(rawNorm);

          let gpsCoords: { lat: number; lon: number } | undefined;
          if (!userNamedOtherPlace) {
            try {
              const nativeGps = await nativeGetCurrentGps();
              if (nativeGps?.ok && typeof nativeGps.lat === 'number' && typeof nativeGps.lon === 'number') {
                gpsCoords = { lat: nativeGps.lat, lon: nativeGps.lon };
              }
            } catch { /* Try WebView geolocation below. */ }
            if (!gpsCoords && !isNativeAndroid() && typeof navigator !== 'undefined' && navigator.geolocation) {
              try {
                const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
                  navigator.geolocation.getCurrentPosition(resolve, reject, {
                    timeout: 5000, maximumAge: 0, enableHighAccuracy: true,
                  })
                );
                gpsCoords = { lat: pos.coords.latitude, lon: pos.coords.longitude };
              } catch { /* Use the explicitly configured fallback city. */ }
            }
          }
          const manualLocation = settings.manualWeatherLocation?.trim() || '';
          const intentLocation = String(localIntent.locationLabel || '').trim();
          const usingFallbackCity = !userNamedOtherPlace && !gpsCoords && !manualLocation && !intentLocation;
          const preferredLabel = userNamedOtherPlace
            ? intentLocation
            : manualLocation || intentLocation || (usingFallbackCity ? 'TP. Hồ Chí Minh, Việt Nam' : '');
          const weatherReply = await fetchLiveWeatherVietnam(
            preferredLabel,
            localIntent.rawQuery,
            gpsCoords
          );
          const finalWeatherReply = usingFallbackCity
            ? 'GPS chưa sẵn sàng, em dùng TP. Hồ Chí Minh làm địa điểm dự phòng. ' + weatherReply
            : weatherReply;
          onAddMessage({
            id: `msg-${Date.now()}-w`,
            role: 'assistant',
            text: finalWeatherReply,
            timestamp: new Date().toISOString(),
            actionSummary: 'Thời tiết trực tiếp',
          });
          if (settings.assistantEnabled && settings.assistantReadAloud) {
            speakAndGlow(finalWeatherReply, false);
          }
        } catch (err: unknown) {
          const errMsg =
            err instanceof Error && err.message
              ? `Không lấy được dữ liệu thời tiết lúc này: ${err.message}. Anh kiểm tra kết nối Internet hoặc chọn địa điểm thời tiết trong Cài đặt nhé.`
              : 'Không lấy được dữ liệu thời tiết lúc này. Anh kiểm tra lại kết nối mạng nhé.';
          onAddMessage({
            id: `msg-${Date.now()}-werr`,
            role: 'assistant',
            text: errMsg,
            timestamp: new Date().toISOString(),
            actionSummary: 'Lỗi tải thời tiết',
          });
          if (settings.assistantEnabled && settings.assistantReadAloud) {
            speakAndGlow(errMsg, false);
          }
        } finally {
          setLoading(false);
        }
        return;
      }

      if (localIntent?.kind === 'calendar_event') {
        const event = await nativeOpenCalendarEvent({ title: localIntent.title, startAt: localIntent.startAt, endAt: localIntent.endAt, allDay: localIntent.allDay, description: localIntent.description });
        const startLabel = new Date(localIntent.startAt).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
        const reply = event.opened
          ? 'Đã mở Lịch với sự kiện “' + localIntent.title + '” lúc ' + startLabel + '. Anh kiểm tra rồi bấm Lưu trên ứng dụng Lịch nhé.'
          : 'Không mở được sự kiện Lịch: ' + (event.error || 'Android không tìm thấy ứng dụng Lịch.');
        onAddMessage({ id: 'msg-' + Date.now() + '-calendar', role: 'assistant', text: reply, timestamp: new Date().toISOString(), actionSummary: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'device_timer') {
        const timer = await nativeSetDeviceTimer({ seconds: localIntent.seconds, message: 'Vĩ Lương Business' });
        const reply = timer.requested
          ? 'Đã gửi hẹn giờ ' + localIntent.label + ' tới Đồng hồ Android.'
          : 'Không đặt được hẹn giờ: ' + (timer.error || 'Ứng dụng Đồng hồ không nhận lệnh.');
        onAddMessage({ id: 'msg-' + Date.now() + '-timer', role: 'assistant', text: reply, timestamp: new Date().toISOString(), actionSummary: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'system_screen') {
        const result = localIntent.screen === 'home' ? { opened: await nativeOpenHomeScreen() } : await nativeOpenSystemSettings(localIntent.screen);
        const reply = result.opened ? 'Đã mở ' + localIntent.label + '.' : 'Không mở được ' + localIntent.label + (('error' in result && result.error) ? ': ' + result.error : '.');
        onAddMessage({ id: 'msg-' + Date.now() + '-system-screen', role: 'assistant', text: reply, timestamp: new Date().toISOString(), actionSummary: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'device_alarm') {
        const alarm = await nativeSetDeviceAlarm({ hour: localIntent.hour, minute: localIntent.minute, dayOffset: localIntent.dayOffset, message: 'Vĩ Lương Business' });
        const timeLabel = String(localIntent.hour).padStart(2, '0') + ':' + String(localIntent.minute).padStart(2, '0');
        const reply = alarm.requested
          ? (localIntent.dayOffset === 1
              ? 'Đã mở màn hình Đồng hồ với giờ ' + timeLabel + ' và ghi chú ngày mai. Anh kiểm tra ngày trên màn hình Đồng hồ rồi tự xác nhận lưu nhé.'
              : 'Đã mở màn hình Đồng hồ với giờ ' + timeLabel + '. Anh kiểm tra rồi tự xác nhận lưu báo thức nhé.')
          : 'Không mở được màn hình báo thức: ' + (alarm.error || 'Ứng dụng Đồng hồ không nhận lệnh.');
        onAddMessage({ id: 'msg-' + Date.now() + '-alarm', role: 'assistant', text: reply, timestamp: new Date().toISOString(), actionSummary: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'device_control') {
        let reply = '';
        const action = localIntent.action;
        if (action === 'flashlight_on' || action === 'flashlight_off') {
          const result = await nativeSetFlashlight(action === 'flashlight_on');
          reply = result.ok
            ? (result.enabled ? 'Đã bật đèn pin.' : 'Đã tắt đèn pin.')
            : `Không điều khiển được đèn pin: ${result.error || 'Hệ thống từ chối thao tác.'}`;
        } else if (action === 'ringer_normal' || action === 'ringer_vibrate' || action === 'ringer_silent') {
          const mode = action === 'ringer_normal' ? 'normal' : action === 'ringer_vibrate' ? 'vibrate' : 'silent';
          const result = await nativeSetRingerMode(mode);
          if (result.permissionRequired) {
            const opened = await nativeRequestRingerPolicyAccess();
            reply = opened ? 'Android yêu cầu cấp quyền Không làm phiền. Em đã mở trang cấp quyền; anh cấp quyền rồi ra lệnh lại nhé.' : 'Cần cấp quyền Không làm phiền trong Cài đặt Android trước khi đổi chế độ chuông.';
          } else {
            reply = result.ok ? (mode === 'normal' ? 'Đã bật chuông bình thường.' : mode === 'vibrate' ? 'Đã chuyển sang chế độ rung.' : 'Đã chuyển sang im lặng.') : `Không đổi được chế độ chuông: ${result.error || 'Hệ thống từ chối.'}`;
          }
        } else if (action === 'wifi_panel') {
          const opened = await nativeOpenWifiPanel();
          reply = opened ? 'Đã mở bảng cài đặt Wi-Fi. Android yêu cầu anh xác nhận bật hoặc tắt tại đây.' : 'Không mở được bảng cài đặt Wi-Fi.';
        } else if (action === 'bluetooth_on') {
          const result = await nativeRequestEnableBluetooth();
          reply = result?.enabled ? 'Bluetooth đang bật.' : result?.requested ? 'Đã yêu cầu Android bật Bluetooth; anh xác nhận trên hộp thoại hệ thống nhé.' : result?.permissionRequired ? 'Cần cấp quyền Thiết bị ở gần (Bluetooth), sau đó thử lại.' : `Chưa bật được Bluetooth${result?.error ? `: ${result.error}` : '.'}`;
        } else {
          const opened = await nativeOpenBluetoothSettings();
          reply = opened ? 'Đã mở cài đặt Bluetooth để anh bật hoặc tắt.' : 'Không mở được cài đặt Bluetooth.';
        }
        onAddMessage({ id: `msg-${Date.now()}-device`, role: 'assistant', text: reply, timestamp: new Date().toISOString(), actionSummary: reply });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }

      if (localIntent?.kind === 'open_app') {
        const appRes = await nativeOpenApp(localIntent.appName);
        const reply = appRes.note;
        onAddMessage({
          id: `msg-${Date.now()}-app`,
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: reply,
        });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }

      if (localIntent?.kind === 'send_message') {
        const requestedName = String(localIntent.contactName || '').trim();
        const contactRes = isNativeAndroid() && requestedName ? await nativeLookupContactPhone(requestedName) : null;
        const verifiedPhone = contactRes?.found ? String(contactRes.phone || '').trim() : '';
        const verifiedName = contactRes?.found && contactRes.name ? contactRes.name : requestedName;
        if (!verifiedPhone) {
          const missingReply = contactRes && !contactRes.hasPermission
            ? 'Chưa được cấp quyền đọc danh bạ. Anh cấp quyền Danh bạ rồi yêu cầu gửi tin nhắn lại nhé.'
            : requestedName + ' không có trong danh bạ, anh vui lòng kiểm tra lại.';
          onAddMessage({ id: 'msg-' + Date.now() + '-sms-missing', role: 'assistant', text: missingReply, timestamp: new Date().toISOString(), actionSummary: missingReply });
          if (settings.assistantReadAloud) speakAndGlow(missingReply);
          return;
        }
        if (localIntent.channel === 'sms') {
          const composer = await nativeOpenSmsComposer(verifiedPhone, localIntent.messageText);
          const smsReply = composer.opened ? 'Đã mở trình soạn SMS cho ' + verifiedName + ' (' + verifiedPhone + '). Nội dung đã điền sẵn; anh đọc kiểm tra rồi tự bấm Gửi nhé.' : 'Không mở được trình soạn SMS: ' + (composer.error || 'Không rõ nguyên nhân.');
          onAddMessage({ id: 'msg-' + Date.now() + '-sms', role: 'assistant', text: smsReply, timestamp: new Date().toISOString(), actionSummary: smsReply });
          if (settings.assistantReadAloud) speakAndGlow(smsReply);
          return;
        }
        const reply = 'Em đã soạn tin nhắn cho ' + verifiedName + '. Anh kiểm tra rồi bấm Gửi nhé:';
        onAddMessage({
          id: 'msg-' + Date.now() + '-a',
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          pendingMessage: {
            contactName: verifiedName,
            phone: verifiedPhone,
            channel: localIntent.channel,
            text: localIntent.messageText,
          },
        });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'call_contact') {
        const requestedName = String(localIntent.contactName || '').trim();
        const contactRes = isNativeAndroid() && requestedName ? await nativeLookupContactPhone(requestedName) : null;
        const resolvedName = contactRes?.found && contactRes.name ? contactRes.name : requestedName;
        const resolvedPhone = contactRes?.found ? String(contactRes.phone || '').trim() : '';
        // Ignore any phone guessed by speech parsing; only Android Contacts is trusted.
        const reply = resolvedPhone
          ? 'Đã tìm thấy đúng liên hệ ' + resolvedName + ' (' + resolvedPhone + '). Anh kiểm tra số rồi bấm Gọi ngay để xác nhận:'
          : !isNativeAndroid()
            ? 'Chức năng tra cứu danh bạ điện thoại chỉ dùng được trên Android. Anh vui lòng kiểm tra lại ' + requestedName + '.'
            : contactRes && !contactRes.hasPermission
              ? 'Chưa được cấp quyền đọc danh bạ. Anh cấp quyền Danh bạ rồi yêu cầu gọi lại cho ' + requestedName + ' nhé.'
              : requestedName + ' không có trong danh bạ, anh vui lòng kiểm tra lại.';
        onAddMessage({
          id: 'msg-' + Date.now() + '-a',
          role: 'assistant',
          text: reply,
          timestamp: new Date().toISOString(),
          actionSummary: undefined,
          pendingCall: resolvedPhone ? { contactName: resolvedName, phone: resolvedPhone } : undefined,
        });
        if (settings.assistantReadAloud) speakAndGlow(reply);
        return;
      }
      if (localIntent?.kind === 'maps_directions') {
        onSetWebMediaPlayerVisible(false);
        setMediaViewMode('hidden');
        setShowMiniBrowser(true);
        onNavigateTab('web');
        setLoading(true);
        try {
          const gps = await getQuickGpsForMaps(3000);
          const destEnc = encodeURIComponent(localIntent.destination);
          const embedUrl = gps.coords
            ? `https://maps.google.com/maps?output=embed&saddr=${gps.coords.lat},${gps.coords.lon}&daddr=${destEnc}`
            : `https://maps.google.com/maps?output=embed&daddr=${destEnc}`;
          const externalUrl = gps.coords
            ? `https://www.google.com/maps/dir/?api=1&origin=${gps.coords.lat},${gps.coords.lon}&destination=${destEnc}`
            : localIntent.mapsUrl;
          const deepLinkUrl = gps.coords
            ? `comgooglemaps://?saddr=${gps.coords.lat},${gps.coords.lon}&daddr=${destEnc}`
            : `comgooglemaps://?daddr=${destEnc}`;
          const reply = `Đã chuẩn bị chỉ đường tới ${localIntent.destination}${gps.coords ? ' từ vị trí GPS hiện tại' : ''}. Anh bấm nút bên dưới để mở Google Maps hoặc xem bản đồ nhé:`;
          setActiveEmbed({
            type: 'maps_directions',
            title: `Chỉ đường tới ${localIntent.destination}`,
            embedUrl,
            externalUrl,
            deepLinkUrl,
            expanded: true,
            gpsCoords: gps.coords,
            gpsStatusNote: gps.note,
          });
          onAddMessage({
            id: `msg-${Date.now()}-a`,
            role: 'assistant',
            text: reply,
            timestamp: new Date().toISOString(),
            embedType: 'maps_directions',
            embedUrl,
            embedDestination: localIntent.destination,
            webQuery: localIntent.destination,
          });
          if (settings.assistantReadAloud) speakAndGlow(reply);
        } finally {
          setLoading(false);
        }
        return;
      }

      if (localIntent?.kind === 'maps_search') {
        onSetWebMediaPlayerVisible(false);
        setMediaViewMode('hidden');
        setShowMiniBrowser(true);
        onNavigateTab('web');
        setLoading(true);
        try {
          const [connected, gps] = await Promise.all([
            isNetworkConnected(),
            getQuickGpsForMaps(2500),
          ]);
          const pubPlaces = connected
            ? await lookupPlacesPublic(localIntent.query, gps.coords)
            : null;
          const cards =
            pubPlaces && pubPlaces.places.length > 0
              ? pubPlaces.places
              : buildPlaceCardsFromQuery(localIntent.query, []);
          const qEnc = encodeURIComponent(localIntent.query);
          const embedUrl = buildOsmEmbedUrl(gps.coords);
          const externalUrl =
            pubPlaces?.googleMapsSearchUrl || `https://www.google.com/maps/search/?api=1&query=${qEnc}`;
          const deepLinkUrl = gps.coords
            ? `geo:${gps.coords.lat},${gps.coords.lon}?q=${qEnc}`
            : `geo:0,0?q=${qEnc}`;
          const reply =
            pubPlaces?.ttsSummary ||
            `Dưới đây là kết quả gợi ý cho "${localIntent.query}"${gps.coords ? ' quanh vị trí GPS của anh' : ''}:`;
          setActiveEmbed({
            type: 'maps_search',
            title: `Kết quả: ${localIntent.query}`,
            embedUrl,
            externalUrl,
            deepLinkUrl,
            placeCards: cards,
            expanded: true,
            gpsCoords: gps.coords,
            gpsStatusNote: gps.note,
          });
          onAddMessage({
            id: `msg-${Date.now()}-a`,
            role: 'assistant',
            text: reply,
            timestamp: new Date().toISOString(),
            embedType: 'maps_search',
            placeCards: cards,
            webQuery: localIntent.query,
            actionSummary: 'Gợi ý địa điểm công khai + Google Maps',
          });
          if (settings.assistantReadAloud) speakAndGlow(sanitizeTextForTts(reply, 340));
        } finally {
          setLoading(false);
        }
        return;
      }

      // FIXED: Shopping / nơi bán -> mở tab Web + bật mini browser + tìm đa sàn theo productQuery
      if (localIntent?.kind === 'shopping') {
        onSetWebMediaPlayerVisible(false);
        setMediaViewMode('hidden');
        const parsedShop = await resolveBrowserAction(text, {
          browserOpen: showMiniBrowser,
          currentQuery: browserCtxSnapshot.currentQuery,
          currentSource: browserCtxSnapshot.currentSource,
          customSources: browserCtxSnapshot.customSources,
        });
        if (parsedShop && parsedShop.type === 'switch_source') {
          runAssistantBrowserAction(parsedShop);
          return;
        }
        setLoading(true);
        try {
          // Open the Web tab immediately; do not make the user wait for a marketplace API.
          const searchQuery = (localIntent.productQuery || text).trim();
          const openingReply = `Đang mở tab Web để tìm "${searchQuery}" trên các sàn đang bật. Anh có thể chạm Shopee, TikTok Shop, Lazada hoặc sàn đã thêm để xem kết quả riêng.`;
          const shopAction: BrowserAction = {
            type: 'search',
            query: searchQuery,
            source: 'all',
            speechReply: openingReply,
            actionLabel: `Tìm đa sàn: ${searchQuery}`,
          };
          const opened = await openShoppingSearchInWeb(searchQuery, openingReply);
          const prodRes = await lookupProductsPublic(searchQuery);
          const resolvedQuery = (prodRes.query || searchQuery).trim();
          const verifiedSummary = prodRes.items.length > 0
            ? `${prodRes.ttsSummary} Em đã mở Tab Web để anh xem thêm từng sàn.`
            : opened
              ? openingReply
              : 'Chưa mở được Tab Web và chưa lấy được sản phẩm thực tế. Anh thử lại khi kết nối mạng ổn định.';
          onAddMessage({
            id: `msg-${Date.now()}-shop`,
            role: 'assistant',
            text: verifiedSummary,
            timestamp: new Date().toISOString(),
            productResults: prodRes.items,
            embedType: 'shopping',
            actionSummary: `Tìm đa sàn: ${resolvedQuery}`,
          });
          if (settings.assistantReadAloud) {
            speakAndGlow(verifiedSummary, false);
          }
        } finally {
          setLoading(false);
        }
        return;
      }

      if (localIntent?.kind === 'play_music') {
        await runAssistantMediaRequest(
          'music',
          localIntent.songTitle,
          localIntent.artist || '',
          'local-intent',
          Boolean(localIntent.openInYouTubeApp)
        );
        return;
      }

            // Multi-platform product / website search & direct URL navigation inside embedded mini browser
      const globalBrowserAction = await resolveBrowserAction(text, {
        browserOpen: showMiniBrowser,
        currentQuery: browserCtxSnapshot.currentQuery,
        currentSource: browserCtxSnapshot.currentSource,
        customSources: browserCtxSnapshot.customSources,
      });
      if (globalBrowserAction) {
        onSetWebMediaPlayerVisible(false);
        setMediaViewMode('hidden');
        runAssistantBrowserAction(globalBrowserAction);
        return;
      }

      // All open & semantic queries go directly to intelligent Gemini reasoning first
      setLoading(true);
      audioTaskManager.setProcessing(true);
      try {
        const todayStr = new Date().toISOString().slice(0, 10);
        const totalRevenueToday = orders
          .filter((o) => o.createdAt.slice(0, 10) === todayStr)
          .reduce((s, o) => s + o.totalPrice, 0);
        const totalDebt = orders.reduce((s, o) => s + Math.max(0, o.remainingAmount), 0);
        const stockCount = inventory.reduce((s, i) => s + i.stock, 0);

        let latLng: { latitude: number; longitude: number } | undefined;
        if (
          navigator.geolocation &&
          (text.toLowerCase().includes('quán') || text.toLowerCase().includes('gần'))
        ) {
          try {
            const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
              navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 2500 })
            );
            latLng = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
          } catch {
            // Use default
          }
        }

        let data: {
          ok: boolean;
          connected?: boolean;
          reply?: string;
          offlineFallback?: boolean;
          quotaExhausted?: boolean;
          exhaustedMessage?: string;
          classifiedError?: ClassifiedAiError;
          action?: {
            type?: string;
            mediaKind?: 'music' | 'movie';
            searchOnly?: boolean;
            productQuery?: string;
            songTitle?: string;
            artist?: string;
            contactName?: string;
            phone?: string;
            messageText?: string;
            appName?: string;
            query?: string;
            places?: Array<{ title: string; uri: string }>;
          };
        } | null = null;

        if (hasConfiguredClientSlots()) {
          try {
            const unified = await executeUnifiedAssistantTurn({
              message: text,
              history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
              totalRevenueToday,
              totalDebt,
              stockCount,
              customers: customers.map((c) => ({ name: c.name, phone: c.phone })),
            });
            const stats = getApiKeySummaryStats();
            const totalKeys = Math.max(1, stats.enabledCount);
            const est = Math.max(1, stats.activeCount) * 48;
            setAiStatus((prev) => ({
              ...prev,
              checking: false,
              connected: true,
              ok: true,
              mode: 'online',
              quotaExhausted: false,
              errorCategory: undefined,
              httpStatus: 200,
              activeKeyIndex: unified.slotIndex,
              totalKeys,
              estimatedRemaining: est,
              message: `Đã kết nối - Đang chạy Online (Key #${unified.slotIndex}/${totalKeys} - Còn ~${est} lượt)`,
            }));
            data = {
              ok: true,
              reply: unified.reply,
              action: unified.action,
            };
          } catch (err: unknown) {
            const connectedNow = await isNetworkConnected();
            const classified =
              err instanceof AllApiKeysExhaustedError && err.classified
                ? err.classified
                : classifyAiError({
                    message: err instanceof Error ? err.message : 'Lỗi gọi AI Online',
                    errorName: err instanceof Error ? err.name : '',
                    networkConnected: connectedNow,
                  });
            const stats = getApiKeySummaryStats();
            setAiStatus((prev) => ({
              ...prev,
              checking: false,
              connected: connectedNow,
              ok: false,
              mode: 'offline',
              quotaExhausted: classified.category === 'quota_exceeded',
              errorCategory: classified.category,
              httpStatus: classified.httpStatus,
              activeKeyIndex: 0,
              totalKeys: stats.enabledCount,
              estimatedRemaining: 0,
              message: classified.userMessage,
            }));
            data = {
              ok: false,
              connected: connectedNow,
              offlineFallback: !connectedNow,
              quotaExhausted: classified.category === 'quota_exceeded',
              exhaustedMessage: classified.userMessage,
              classifiedError: classified,
            };
          }
        }

        if (!data) {
          const connected = await isNetworkConnected();
          if (!connected) {
            const offlineErr = classifyAiError({ networkConnected: false });
            setAiStatus((prev) => ({
              ...prev,
              checking: false,
              connected: false,
              ok: false,
              mode: 'offline',
              errorCategory: 'offline',
              httpStatus: 0,
              message: offlineErr.userMessage,
            }));
            data = {
              ok: false,
              connected: false,
              offlineFallback: true,
              quotaExhausted: false,
              exhaustedMessage: offlineErr.userMessage,
              classifiedError: offlineErr,
            };
          } else if (isNativeAndroid() && !getApiBaseUrl()) {
            const directGeminiKey = getEffectiveGeminiKey();
            if (directGeminiKey) {
              try {
                const directHistory = messages.slice(-10).map((m) => ({
                  role: m.role === 'assistant' ? 'model' : 'user',
                  parts: [{ text: m.text }],
                }));
                const directSystemPrompt = `Bạn là Trợ lý VĨ LƯƠNG BUSINESS, trợ lý tiếng Việt cho anh Trần Vĩ Lương. Lĩnh vực chính: máy móc và thiết bị sản xuất giày da, ba lô, túi xách; mua bán máy và phụ tùng. Xưng em, gọi người dùng là anh Lương.\n\nDỮ LIỆU HIỆN TẠI: doanh thu hôm nay ${totalRevenueToday} đồng; công nợ ${totalDebt} đồng; tồn kho ${stockCount} máy; danh sách khách hàng: ${customers.slice(0, 30).map((c) => `${c.name} (${c.phone})`).join(', ') || 'chưa có'}.\n\nLỊCH SỬ HỘI THOẠI được cung cấp ở các lượt trước; phải dùng đúng ngữ cảnh gần nhất, không tự bịa dữ liệu. Trả lời ngắn gọn, đúng trọng tâm. Nếu không đủ dữ liệu hoặc không thực hiện được, nói rõ.\n\nChỉ trả về một JSON hợp lệ, không Markdown, gồm reply và actionType. actionType phải là một trong: weather_query, shopping, play_music, call_contact, send_message, open_app, read_notifications, create_order, search_web, chat. Khi cần có thể thêm songTitle, artist, mediaKind (music/movie), searchOnly, productQuery, contactName, phone, messageText, appName, searchQuery, cityName, askTonight.`;
                const directRes = await fetch(
                  `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(directGeminiKey)}`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      systemInstruction: { parts: [{ text: directSystemPrompt }] },
                      contents: [
                        ...directHistory,
                        { role: 'user', parts: [{ text: `Yêu cầu mới của anh Lương: ${text}` }] },
                      ],
                      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
                    }),
                  }
                );
                const directJson = (await directRes.json().catch(() => ({}))) as {
                  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                  error?: { message?: string };
                };
                const directOutput = directJson.candidates?.[0]?.content?.parts
                  ?.map((p) => p.text || '').join('').trim() || '';
                if (directRes.ok && directOutput) {
                  let directParsed: Record<string, unknown> = {};
                  try {
                    const cleaned = directOutput.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
                    directParsed = JSON.parse(cleaned) as Record<string, unknown>;
                  } catch {
                    directParsed = { reply: directOutput, actionType: 'chat' };
                  }
                  const directReply = String(directParsed.reply || directOutput).trim();
                  const directActionType = String(directParsed.actionType || 'chat');
                  setAiStatus((prev) => ({
                    ...prev,
                    checking: false,
                    connected: true,
                    ok: true,
                    mode: 'online',
                    quotaExhausted: false,
                    httpStatus: 200,
                    message: 'Đã kết nối Gemini dự phòng trên APK (đã gửi lịch sử và dữ liệu nghiệp vụ)',
                  }));
                  data = {
                    ok: true,
                    connected: true,
                    reply: directReply,
                    action: {
                      type: directActionType,
                      mediaKind: directParsed.mediaKind === 'movie' ? 'movie' : directParsed.mediaKind === 'music' ? 'music' : undefined,
                      searchOnly: typeof directParsed.searchOnly === 'boolean' ? directParsed.searchOnly : undefined,
                      productQuery: directParsed.productQuery ? String(directParsed.productQuery) : undefined,
                      songTitle: directParsed.songTitle ? String(directParsed.songTitle) : undefined,
                      artist: directParsed.artist ? String(directParsed.artist) : undefined,
                      contactName: directParsed.contactName ? String(directParsed.contactName) : undefined,
                      phone: directParsed.phone ? String(directParsed.phone) : undefined,
                      messageText: directParsed.messageText ? String(directParsed.messageText) : undefined,
                      appName: directParsed.appName ? String(directParsed.appName) : undefined,
                      query: directParsed.searchQuery ? String(directParsed.searchQuery) : undefined,
                    },
                  };
                } else if (!directRes.ok) {
                  throw new Error(directJson.error?.message || `Gemini HTTP ${directRes.status}`);
                }
              } catch {
                // Fall through
              }
            }
            if (!data) {
              const apkMissingKey = classifyAiError({
                rawCode: 'NO_API_KEY',
                networkConnected: true,
                endpoint: '/api/ai/assistant',
              });
              logAiDiagnostic({
                provider: 'apk:config',
                endpoint: '/api/ai/assistant',
                httpStatus: 401,
                category: apkMissingKey.category,
                latencyMs: 0,
                attempt: 1,
                ok: false,
                message: apkMissingKey.userMessage,
              });
              setAiStatus((prev) => ({
                ...prev,
                checking: false,
                connected: true,
                ok: false,
                mode: 'offline',
                errorCategory: apkMissingKey.category,
                httpStatus: 401,
                message: apkMissingKey.userMessage,
              }));
              data = {
                ok: false,
                connected: true,
                offlineFallback: false,
                quotaExhausted: false,
                exhaustedMessage: apkMissingKey.userMessage,
                classifiedError: apkMissingKey,
              };
            }
          } else {
            const assistantEndpoint = resolveApiUrl('/api/ai/assistant');
            let attempt = 0;
            let lastErr: ClassifiedAiError | null = null;
            while (attempt <= AI_MAX_TRANSIENT_RETRIES) {
              attempt += 1;
              const startedAt = Date.now();
              const controller = new AbortController();
              const timer = window.setTimeout(() => controller.abort(), ONLINE_AI_TIMEOUT_MS);
              try {
                const res = await fetch(assistantEndpoint, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    message: text,
                    preferredProvider: settings.preferredAiProvider || 'gemini',
                    history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
                    context: {
                      totalRevenueToday,
                      totalDebt,
                      stockCount,
                      customers: customers.map((c) => ({ name: c.name, phone: c.phone })),
                    },
                    latLng,
                  }),
                  signal: controller.signal,
                });
                const serverData = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  reply?: string;
                  provider?: string;
                  model?: string;
                  httpStatus?: number;
                  errorCode?: string;
                  category?: AiErrorCategory;
                  retryable?: boolean;
                  quotaExhausted?: boolean;
                  message?: string;
                  friendlyMessage?: string;
                  statusInfo?: {
                    mode?: string;
                    totalKeys?: number;
                    activeKeyIndex?: number;
                    estimatedRemaining?: number;
                  };
                  action?: {
                    type?: string;
                    mediaKind?: 'music' | 'movie';
                    searchOnly?: boolean;
                    productQuery?: string;
                    songTitle?: string;
                    artist?: string;
                    contactName?: string;
                    phone?: string;
                    messageText?: string;
                    appName?: string;
                    query?: string;
                    places?: Array<{ title: string; uri: string }>;
                  };
                };

                if (res.ok && serverData.ok) {
                  logAiDiagnostic({
                    provider: serverData.provider || 'server:gemini',
                    model: serverData.model || 'gemini-2.5-flash',
                    endpoint: assistantEndpoint,
                    httpStatus: 200,
                    category: 'unknown',
                    latencyMs: Date.now() - startedAt,
                    attempt,
                    ok: true,
                    message: 'Phản hồi AI thành công',
                  });
                  const totalKeys = Math.max(1, Number(serverData.statusInfo?.totalKeys ?? 1));
                  const activeKeyIndex = Math.max(1, Number(serverData.statusInfo?.activeKeyIndex ?? 1));
                  const estimatedRemaining = Number(serverData.statusInfo?.estimatedRemaining ?? 48);
                  setAiStatus((prev) => ({
                    ...prev,
                    checking: false,
                    connected: true,
                    ok: true,
                    mode: 'online',
                    quotaExhausted: false,
                    errorCategory: undefined,
                    httpStatus: 200,
                    activeKeyIndex,
                    totalKeys,
                    estimatedRemaining,
                    message: `Đã kết nối - Đang chạy Online (Key #${activeKeyIndex}/${totalKeys} - Còn ~${estimatedRemaining} lượt)`,
                  }));
                  data = {
                    ok: true,
                    connected: true,
                    reply: serverData.reply,
                    action: serverData.action,
                  };
                  break;
                }

                lastErr = classifyAiError({
                  statusCode: serverData.httpStatus ?? res.status,
                  rawCode: serverData.errorCode || serverData.category,
                  message: serverData.message || serverData.friendlyMessage || `HTTP ${res.status}`,
                  networkConnected: true,
                  endpoint: assistantEndpoint,
                });
                logAiDiagnostic({
                  provider: serverData.provider || 'server:gemini',
                  model: serverData.model || 'gemini-2.5-flash',
                  endpoint: assistantEndpoint,
                  httpStatus: lastErr.httpStatus,
                  category: lastErr.category,
                  latencyMs: Date.now() - startedAt,
                  attempt,
                  ok: false,
                  message: lastErr.userMessage,
                });
                if (!lastErr.retryable || attempt > AI_MAX_TRANSIENT_RETRIES) {
                  break;
                }
                await delayWithBackoff(attempt);
              } catch (fetchErr: unknown) {
                const stillOnline = await isNetworkConnected();
                lastErr = classifyAiError({
                  statusCode: 0,
                  errorName: fetchErr instanceof Error ? fetchErr.name : '',
                  message: fetchErr instanceof Error ? fetchErr.message : 'Fetch failed',
                  networkConnected: stillOnline,
                  endpoint: assistantEndpoint,
                });
                logAiDiagnostic({
                  provider: 'server:gemini',
                  endpoint: assistantEndpoint,
                  httpStatus: lastErr.httpStatus,
                  category: lastErr.category,
                  latencyMs: Date.now() - startedAt,
                  attempt,
                  ok: false,
                  message: lastErr.userMessage,
                });
                if (!stillOnline || !lastErr.retryable || attempt > AI_MAX_TRANSIENT_RETRIES) {
                  break;
                }
                await delayWithBackoff(attempt);
              } finally {
                window.clearTimeout(timer);
              }
            }

            if (!data && lastErr) {
              const isOffline = lastErr.category === 'offline';
              setAiStatus((prev) => ({
                ...prev,
                checking: false,
                connected: !isOffline,
                ok: false,
                mode: 'offline',
                quotaExhausted: lastErr.category === 'quota_exceeded',
                errorCategory: lastErr.category,
                httpStatus: lastErr.httpStatus,
                message: lastErr.userMessage,
              }));
              data = {
                ok: false,
                connected: !isOffline,
                offlineFallback: isOffline,
                quotaExhausted: lastErr.category === 'quota_exceeded',
                exhaustedMessage: lastErr.userMessage,
                classifiedError: lastErr,
              };
            }
          }
        }

        if (!data || !data.ok) {
          const classified =
            data?.classifiedError ||
            classifyAiError({
              networkConnected: data?.connected !== false,
              message: data?.exhaustedMessage,
            });
          const isOffline = classified.category === 'offline';
          const needsKey = classified.category === 'missing_key' || classified.category === 'auth_invalid';
          showCapsuleNotice({
            severity: isOffline || classified.category === 'quota_exceeded' ? 'warning' : 'error',
            title: needsKey ? 'Chưa cấu hình API Key' : isOffline ? 'Đang ngoại tuyến' : classified.shortLabel,
            message: needsKey ? 'Mở Cài đặt để cấu hình Key.' : isOffline ? 'Đang trả lời bằng dữ liệu nội bộ.' : classified.userMessage,
            details: `${classified.userMessage}${classified.actionHint ? ` • Gợi ý: ${classified.actionHint}` : ''}`,
            showDiagnosticsButton: true,
            actions: needsKey
              ? [{ label: 'Mở Cài đặt', primary: true, onClick: () => onNavigateTab('settings') }]
              : [{ label: 'Thử lại', primary: true, onClick: () => { void handleSend(text); } }],
          });
          const offlineAnswer = generateOfflineAssistantReply(text, {
            orders,
            customers,
            inventory,
          });
          const offlineShopQuery = detectSemanticShoppingOffline(text);
          const shoppingItems = offlineShopQuery
            ? buildShoppingItemsForProduct(offlineShopQuery)
            : undefined;
          const hasUsefulOfflineAnswer = Boolean(offlineAnswer) && !offlineAnswer.startsWith('Em đang dùng chế độ ngoại tuyến.');
          if (hasUsefulOfflineAnswer) {
            onAddMessage({
              id: `msg-${Date.now()}-err`,
              role: 'assistant',
              text: String(offlineAnswer).trim().slice(0, 240),
              timestamp: new Date().toISOString(),
              shoppingItems,
              embedType: shoppingItems ? 'shopping' : undefined,
            });
          }
          if (settings.assistantReadAloud) {
            speakAndGlow(
              hasUsefulOfflineAnswer ? offlineAnswer : needsKey ? 'Chưa cấu hình API Key. Anh mở Cài đặt để nhập Key nhé.' : 'Hiện chưa kết nối AI trực tuyến, anh thử lại khi có mạng nhé.',
              false
            );
          }
          return;
        }

        const action = data.action || {};
        let actionSummary = '';
        let pendingCallPayload: ChatMessage['pendingCall'];
        let musicObj: ChatMessage['music'];
        let shoppingItems: ChatMessage['shoppingItems'];
        let aiProductResults: ChatMessage['productResults'];
        let aiMediaOptions: ChatMessage['mediaOptions'];
        let musicPlaybackStarted = false;
        let musicSpokenReply = '';

        if (action.type === 'play_music' || action.type === 'play_movie' ||
            (action.type === 'search_media' && (action.mediaKind === 'music' || action.mediaKind === 'movie'))) {
          const mediaKind: 'movie' | 'music' =
            action.type === 'play_movie' || action.mediaKind === 'movie' ? 'movie' : 'music';
          const title = action.songTitle || action.query || text;
          const artist = action.artist || '';
          const explicitYouTubeAppRequest =
            /^(?:hay\s+)?(?:mo|nghe|phat|bat)\s+(?:bai hat|ca khuc|bai)\b/.test(lowerClean) ||
            (/(?:tren youtube|mo (?:app|ung dung) youtube|youtube app|bang youtube)/.test(lowerClean) &&
              !lowerClean.includes('youtube music'));
          await runAssistantMediaRequest(mediaKind, title, artist, 'ai-action', explicitYouTubeAppRequest);
          return;
        } else if (action.type === 'shopping') {
          const pq = String(action.productQuery || action.query || text).trim();
          shoppingItems = buildShoppingItemsForProduct(pq);
          const prodRes = await lookupProductsPublic(pq).catch(() => null);
          if (prodRes) {
            aiProductResults = prodRes.items;
            aiMediaOptions = prodRes.fallbackLinks.slice(0, 4).map((lnk, idx) => ({
              id: `shop-${idx}`,
              label: lnk.store,
              url: lnk.url,
            }));
          }
          actionSummary =
            prodRes && prodRes.items.length > 0
              ? `Tìm thấy ${prodRes.items.length} sản phẩm công khai cho "${pq}"`
              : `Gợi ý mua sắm "${pq}" trên Shopee, TikTok, Lazada, Tiki`;
          const shopAction: BrowserAction = {
            type: 'search',
            query: pq,
            source: 'all',
            speechReply: prodRes?.ttsSummary || `Đang mở tìm mua "${pq}" trong tab Web.`,
            actionLabel: `Tìm đa sàn: ${pq}`,
          };
          await openShoppingSearchInWeb(pq, shopAction.speechReply);
        } else if (action.type === 'call_contact') {
          const query = String(action.contactName || text || '').trim();
          const contactRes = isNativeAndroid() && query ? await nativeLookupContactPhone(query) : null;
          const targetName = contactRes?.found && contactRes.name ? contactRes.name : query;
          const targetPhone = contactRes?.found ? String(contactRes.phone || '').trim() : '';
          // Never trust action.phone or the business customer cache for calls.
          pendingCallPayload = targetPhone ? { contactName: targetName, phone: targetPhone } : undefined;
          actionSummary = targetPhone
            ? 'Đã tìm thấy đúng liên hệ ' + targetName + '; cần anh xác nhận bằng nút Gọi ngay.'
            : contactRes && !contactRes.hasPermission
              ? 'Chưa được cấp quyền đọc danh bạ để tìm ' + query + '.'
              : query + ' không có trong danh bạ, anh vui lòng kiểm tra lại.';        } else if (action.type === 'send_message') {
          const query = action.contactName || '';
          const matched = customers.find((c) => c.name.toLowerCase().includes(query.toLowerCase()));
          if (matched?.phone || action.phone) {
            await nativeOpenZalo(action.phone || matched?.phone || '');
            actionSummary = `Đã mở Zalo nhắn tin tới ${matched?.name || query}`;
          }
        } else if (action.type === 'open_app' && action.appName) {
          const appRes = await nativeOpenApp(action.appName);
          actionSummary = appRes.note;
        } else if (action.type === 'read_notifications') {
          onReadNotifications();
          actionSummary = 'Đang đọc các thông báo mới nhất';
        }

        const isMediaAction =
          action.type === 'play_music' || action.type === 'play_movie' || action.type === 'search_media';
        if (!isMediaAction) {
          // Hide only the Web-tab player surface. Do not stop the audio engine or
          // clear its native media-session projection: background music and capsule
          // controls must continue while non-media search results are displayed.
          onSetWebMediaPlayerVisible(false);
          // Hide the in-app player surface without pausing/clearing the active
          // music channel; Android MediaSession (HONOR Magic Capsule) stays live.
          setMediaViewMode('hidden');
        }

        const isMapSearch =
          action.type === 'web_embed' || action.type === 'search_web';

        const searchQuery = action.query || text;
        const placeCards = isMapSearch
          ? buildPlaceCardsFromQuery(searchQuery, action.places)
          : undefined;

        if (isMapSearch) {
          const gps = await getQuickGpsForMaps(2200);
          const mapUrl = buildOsmEmbedUrl(gps.coords);
          setActiveEmbed({
            type: 'maps_search',
            title: `Kết quả: ${searchQuery}`,
            embedUrl: mapUrl,
            externalUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery)}`,
            deepLinkUrl: gps.coords
              ? `geo:${gps.coords.lat},${gps.coords.lon}?q=${encodeURIComponent(searchQuery)}`
              : `geo:0,0?q=${encodeURIComponent(searchQuery)}`,
            placeCards,
            expanded: true,
            gpsCoords: gps.coords,
            gpsStatusNote: gps.note,
          });
        }

        const rawReply = isMapSearch
          ? `OK, sau đây là kết quả cho "${searchQuery}":`
          : (action.type === 'play_music' || action.type === 'play_movie' || action.type === 'search_media')
            ? (action.type === 'play_movie' || action.mediaKind === 'movie'
                ? musicSpokenReply
                : (musicSpokenReply === 'Em chưa thể mở nhạc khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé.'
                    ? musicSpokenReply
                    : String(data.reply || '').trim() || musicSpokenReply))
            : String(data.reply || '').trim();
        const finalReply = action.type === 'call_contact'
          ? (pendingCallPayload
              ? 'Đã tìm thấy đúng liên hệ ' + pendingCallPayload.contactName + ' (' + pendingCallPayload.phone + '). Anh kiểm tra số rồi bấm Gọi ngay để xác nhận cuộc gọi.'
              : actionSummary && actionSummary.startsWith('Chưa được cấp quyền')
                ? actionSummary
                : (action.contactName || 'Người cần gọi') + ' không có trong danh bạ, anh vui lòng kiểm tra lại.')
          : (rawReply || 'Dạ em đã xử lý xong.');

        const botMsg: ChatMessage = {
          id: `msg-${Date.now()}-a`,
          role: 'assistant',
          text: finalReply,
          timestamp: new Date().toISOString(),
          music: musicObj,
          mediaOptions: aiMediaOptions,
          places: action.places,
          placeCards,
          shoppingItems,
          productResults: aiProductResults,
          embedType: isMapSearch ? 'maps_search' : shoppingItems ? 'shopping' : undefined,
          webQuery: isMapSearch ? searchQuery : undefined,
          actionSummary: actionSummary || undefined,
          pendingCall: pendingCallPayload,
        };
        onAddMessage(botMsg);
        if (settings.assistantReadAloud && !(action.type === 'play_music' && musicSpokenReply === 'Em chưa thể mở nhạc khi màn hình đang khóa. Anh mở khóa điện thoại giúp em nhé.')) {
          const isMovieAction = action.type === 'play_movie' || action.mediaKind === 'movie';
          speakAndGlow(isMovieAction ? musicSpokenReply : botMsg.text, !isMovieAction && action.type !== 'play_music' && !musicPlaybackStarted);
        }
      } catch (err: unknown) {
        const stillConnected = await isNetworkConnected();
        const classified = classifyAiError({
          networkConnected: stillConnected,
          errorName: err instanceof Error ? err.name : '',
          message: err instanceof Error ? err.message : 'Lỗi không xác định khi gửi yêu cầu AI',
        });
        setAiStatus((prev) => ({
          ...prev,
          checking: false,
          connected: stillConnected,
          ok: false,
          mode: 'offline',
          errorCategory: classified.category,
          httpStatus: classified.httpStatus,
          message: classified.userMessage,
        }));
        const needsKey = classified.category === 'missing_key' || classified.category === 'auth_invalid';
        showCapsuleNotice({
          severity: stillConnected ? 'error' : 'warning',
          title: needsKey ? 'Chưa cấu hình API Key' : stillConnected ? classified.shortLabel : 'Đang ngoại tuyến',
          message: needsKey ? 'Mở Cài đặt để cấu hình Key.' : stillConnected ? classified.userMessage : 'Đang trả lời bằng dữ liệu nội bộ.',
          details: classified.technicalReason || classified.userMessage,
          showDiagnosticsButton: true,
          actions: [needsKey
            ? { label: 'Mở Cài đặt', primary: true, onClick: () => onNavigateTab('settings') }
            : { label: 'Thử lại', primary: true, onClick: () => { void handleSend(text); } }],
        });
        const offlineAnswer = generateOfflineAssistantReply(text, {
          orders,
          customers,
          inventory,
        });
        const offlineShopQuery = detectSemanticShoppingOffline(text);
        const shoppingItems = offlineShopQuery
          ? buildShoppingItemsForProduct(offlineShopQuery)
          : undefined;
        const hasUsefulOfflineAnswer = Boolean(offlineAnswer) && !offlineAnswer.startsWith('Em đang dùng chế độ ngoại tuyến.');
        if (hasUsefulOfflineAnswer) {
          onAddMessage({
            id: `msg-${Date.now()}-err`,
            role: 'assistant',
            text: String(offlineAnswer).trim().slice(0, 240),
            timestamp: new Date().toISOString(),
            shoppingItems,
            embedType: shoppingItems ? 'shopping' : undefined,
          });
        }
        if (settings.assistantReadAloud) {
          speakAndGlow(
            hasUsefulOfflineAnswer ? offlineAnswer : needsKey ? 'Chưa cấu hình API Key. Anh mở Cài đặt để nhập Key nhé.' : 'Hiện chưa kết nối AI trực tuyến, anh thử lại khi có mạng nhé.',
            false
          );
        }
      } finally {
        audioTaskManager.setProcessing(false);
        setLoading(false);
      }
    } finally {
      inFlightSendKeyRef.current = null;
    }
  };

  const resetSilenceTimer = () => {
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
    }
    silenceTimerRef.current = window.setTimeout(() => {
      const missed = !receivedSpeechThisSessionRef.current;
      stopListening();
      if (missed) {
        const nextMiss = missCountRef.current + 1;
        missCountRef.current = nextMiss;
        if (nextMiss >= 3) {
          missCountRef.current = 0;
          const boosted = Math.min(100, (settings.micSensitivityBoostPercent ?? 0) + 20);
          onUpdateSettings({ micSensitivityBoostPercent: boosted });
          const hint = 'Anh bấm giữ nút nguồn 2 giây hoặc lắc máy 2 cái để gọi em nhé.';
          showCapsuleNotice({ severity: 'warning', title: 'Trợ lý AI', message: hint });
          if (settings.assistantReadAloud) onSpeakText(hint);
        }
      }
    }, 10000);
  };

  const startListeningWithAnimation = async (opts?: {
    fromWakeWord?: boolean;
    continuousFollowUp?: boolean;
  }) => {
    // A long-press, wake-word callback, and follow-up timer can arrive close
    // together. Never create a second native SpeechRecognizer session while
    // this tab already owns an active command-recognition session.
    if (isActivelyListeningRef.current || recognitionRef.current) return;
    clearFollowUpTimer();
    if (!opts?.continuousFollowUp) {
      userManuallyStoppedMicRef.current = false;
      initiatedByVoiceRef.current = true;
    } else if (userManuallyStoppedMicRef.current || !initiatedByVoiceRef.current) {
      return;
    }

    if (audioTaskManager.isAlertSpeaking()) {
      await audioTaskManager.waitUntilAlertTtsCompletes(4500);
      if (audioTaskManager.isAlertSpeaking()) {
        const alertErr = classifySpeechError({ alertProtected: true });
        audioTaskManager.recordSpeechError(alertErr);
        showCapsuleNotice({ severity: 'warning', title: 'Trợ lý AI', message: alertErr.message });
        return;
      }
    }

    if (micPaused) {
      onResumeMic?.();
    }
    const SpeechRec = createUnifiedSpeechRecCtor();

    if (!SpeechRec) {
      audioTaskManager.releaseSpeechSession('assistant');
      onAddMessage({
        id: `msg-${Date.now()}-mic`,
        role: 'assistant',
        text: 'Trình duyệt chưa hỗ trợ thu âm trực tiếp, anh hãy nhập chữ bên dưới hoặc cài APK để dùng Micro chạy nền.',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    try {
      wakeRecRef.current?.stop();
    } catch {
      // Ignore
    }

    if (!isNativeAndroid()) {
      await requestAecMicrophone();
    }

    if (!audioTaskManager.tryAcquireSpeechSession('assistant')) return;
    audioTaskManager.beginListening(Boolean(opts?.fromWakeWord) || true);
    audioTaskManager.setVoiceMicStage('MIC_STARTED');

    const isBgPassive = document.hidden && !opts?.fromWakeWord;
    if (opts?.continuousFollowUp) {
      hasPlayedStartTingRef.current = true;
    } else if (
      !hasPlayedStartTingRef.current &&
      !isBgPassive &&
      canPlayAnyTingNow() &&
      audioTaskManager.canPlayListeningTing('tab_mic')
    ) {
      hasPlayedStartTingRef.current = true;
      navigator.vibrate?.(30);
      playTingSound(
        settings.tingSoundEnabled !== false,
        settings.assistantVolume,
        'bắt đầu nghe'
      );
    }

    isActivelyListeningRef.current = true;
    receivedSpeechThisSessionRef.current = false;
    setInterimTranscript('');
    setListening(true);
    resetSilenceTimer();

    const antiSelf = settings.antiSelfAudioEnabled !== false;

    const launchRecognizer = () => {
      if (!isActivelyListeningRef.current) return;
      const rec = new SpeechRec();
      rec.lang = 'vi-VN';
      rec.continuous = false;
      rec.interimResults = true;
      recognitionRef.current = rec;

      let finalTranscript = '';

      rec.onresult = (e) => {
        let interim = '';
        let receivedValidSpeech = false;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const chunk = e.results[i][0]?.transcript || '';

          if (antiSelf && musicPlaying && isSelfAudio(chunk, nowPlaying)) {
            continue;
          }

          receivedValidSpeech = true;
          if (e.results[i].isFinal) {
            finalTranscript += chunk + ' ';
          } else {
            interim += chunk;
          }
        }

        if (receivedValidSpeech) {
          audioTaskManager.setVoiceMicStage('SPEECH_RECOGNIZED');
          receivedSpeechThisSessionRef.current = true;
          missCountRef.current = 0;
          
          resetSilenceTimer();
        }

        const combined = (finalTranscript + interim).trim();
        if (combined) {
          setInterimTranscript(combined);
        }

        if (finalTranscript.trim()) {
          const rawTranscript = finalTranscript.trim();
          const wakeRemainder = extractAfterWakeWord(rawTranscript);
          if (!wakeRemainder && isExactWakeWord(rawTranscript)) {
            console.info('[VL-ASSISTANT-WAKE-ONLY-SKIPPED]', { source: 'command_recognizer' });
            stopListening();
            setInterimTranscript('');
            return;
          }
          const cleaned = wakeRemainder || rawTranscript;
          stopListening();
          void handleSend(cleaned, { source: 'voice' });
        }
      };

      rec.onerror = (err) => {
        const classified = classifySpeechError({
          webError: err?.error,
          unavailable: err?.error === 'unavailable',
          alertProtected: err?.error === 'alert-protected',
          message: err?.error,
        });
        audioTaskManager.recordSpeechError(classified);
        if (
          classified.category === 'RECOGNITION_SERVICE_UNAVAILABLE' ||
          classified.category === 'AUDIO_ERROR' ||
          classified.category === 'ALERT_TTS_PROTECTED'
        ) {
          showCapsuleNotice({ severity: 'warning', title: 'Trợ lý AI', message: classified.message });
        } else if (classified.category === 'PERMISSION_DENIED') {
          onReportAppError?.('mic_permission');
        }
        stopListening();
      };

      rec.onend = () => {
        if (isNativeAndroid()) {
          stopListening();
          return;
        }
        if (isActivelyListeningRef.current && isAppForegroundRef.current && !document.hidden) {
          listenRestartTimerRef.current = window.setTimeout(() => {
            if (isActivelyListeningRef.current && isAppForegroundRef.current && !document.hidden) {
              try {
                launchRecognizer();
              } catch {
                stopListening();
              }
            }
          }, 500);
        } else {
          stopListening();
        }
      };

      try {
        rec.start();
      } catch {
        stopListening();
      }
    };

    launchRecognizer();
  };

  const handleAssistantHeaderPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!settings.assistantEnabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    clearAssistantLongPressTimer();
    assistantLongPressTriggeredRef.current = false;
    suppressAssistantHeaderClickRef.current = false;
    assistantLongPressTimerRef.current = window.setTimeout(() => {
      assistantLongPressTimerRef.current = null;
      assistantLongPressTriggeredRef.current = true;
      suppressAssistantHeaderClickRef.current = true;
      void startListeningWithAnimation();
    }, 500);
  };

  const handleAssistantHeaderPointerEnd = () => {
    clearAssistantLongPressTimer();
    if (assistantLongPressTriggeredRef.current) {
      // Suppress the synthetic click after pointerup, then clear the guard even if
      // the platform cancels the click (for example, after an interrupted touch).
      suppressAssistantHeaderClickRef.current = true;
      window.setTimeout(() => {
        suppressAssistantHeaderClickRef.current = false;
      }, 0);
    }
  };

  const handleAssistantHeaderClick = () => {
    if (suppressAssistantHeaderClickRef.current) {
      suppressAssistantHeaderClickRef.current = false;
      return;
    }
    toggleAssistantControlsBubble();
  };

  const stopListeningNow = (opts?: { manual?: boolean }) => {
    const rawPending = interimTranscript.trim();
    const strippedPending = extractAfterWakeWord(rawPending);
    const pendingCmd = strippedPending || (isExactWakeWord(rawPending) ? '' : rawPending);
    stopListening(opts);
    if (pendingCmd && !opts?.manual) {
      void handleSend(pendingCmd, { source: 'voice' });
    }
  };

  const handleConfirmSendMessage = (
    msgId: string,
    payload: NonNullable<ChatMessage['pendingMessage']>,
    chosenChannel: 'zalo' | 'messenger' | 'sms'
  ) => {
    const encoded = encodeURIComponent(payload.text);
    const cleanPhone = (payload.phone || '').replace(/[^\d+]/g, '');

    if (chosenChannel === 'messenger') {
      openDeepLink(
        `fb-messenger://share?link=${encoded}`,
        'https://www.messenger.com/'
      );
    } else if (chosenChannel === 'sms') {
      openDeepLink(`sms:${cleanPhone}?body=${encoded}`, `sms:${cleanPhone}`);
    } else {
      const zaloWeb = cleanPhone
        ? `https://zalo.me/${cleanPhone}`
        : 'https://chat.zalo.me';
      openDeepLink(
        cleanPhone ? `zalo://conversation?phone=${cleanPhone}` : 'zalo://',
        zaloWeb
      );
    }

    setDismissedActions((p) => ({ ...p, [msgId]: true }));
    onSpeakText(`Đã mở ${chosenChannel === 'messenger' ? 'Messenger' : chosenChannel === 'sms' ? 'SMS' : 'Zalo'} cho ${payload.contactName}`);
  };

  const handleConfirmCall = (msgId: string, phone: string, contactName: string) => {
    const clean = phone.replace(/[^\d+]/g, '');
    if (!clean) return;
    openDeepLink(`tel:${clean}`, `tel:${clean}`);
    setDismissedActions((p) => ({ ...p, [msgId]: true }));
    onSpeakText(`Đã mở trình gọi cho ${contactName}. Anh bấm Gọi trên màn hình điện thoại để xác nhận lần cuối.`);
  };

  const quickPrompts = [
    'Tạo đơn cho anh Sơn, máy chặt, giá 5 triệu, cọc 1 triệu, giao ngày mai',
    'Hôm nay bán được bao nhiêu tiền?',
    'Đọc thông báo hôm nay',
    'Hôm nay thời tiết là sao',
    'Mở bài Anh Nhớ Em của Tuấn Hưng',
    'Gợi ý cho tôi quán nhậu ngon ở Bình Tân',
    'Nhắn tin cho anh Sơn là chiều nay có về nhà không?',
    'Gọi cho anh Sơn',
  ];

  const isBgEnabled =
    isNativeAndroid() && nativeBgStatus
      ? Boolean(nativeBgStatus.enabled)
      : Boolean(bgAssistantActive ?? (settings.backgroundAssistantEverywhere || settings.wakeWordEnabled));
  const nativeMicPermMissing = Boolean(
    isNativeAndroid() && isBgEnabled && nativeBgStatus && !nativeBgStatus.micPermissionGranted
  );
  const nativeInPocket = Boolean(pocketPaused || nativeBgStatus?.inPocketPaused);
  const nativeWakeError =
    isNativeAndroid() &&
    isBgEnabled &&
    nativeBgStatus &&
    nativeBgStatus.micPermissionGranted &&
    !nativeBgStatus.micPaused &&
    !nativeInPocket &&
    !nativeBgStatus.waitingForWakeWord
      ? nativeBgStatus.audioRecordError || ''
      : '';
  const micStatusMode: 'listening' | 'paused' | 'perm_missing' | 'error' | 'wake_ready' | 'off' = listening
    ? 'listening'
    : micPaused || nativeInPocket
      ? 'paused'
      : nativeMicPermMissing
        ? 'perm_missing'
        : nativeWakeError
          ? 'error'
          : isBgEnabled
            ? 'wake_ready'
            : 'off';
  const activeWakeEngineTag =
    nativeBgStatus?.activeEngineMode === 'DSP_HARDWARE'
      ? 'DSP Hardware'
      : nativeBgStatus?.activeEngineMode === 'SOFTWARE_KWS'
        ? 'Local KWS'
        : nativeBgStatus?.activeEngineMode === 'NOISE_GATE_FALLBACK'
          ? 'Lọc ồn nền'
          : '';

  return (
    <div className="relative flex h-full min-h-0 flex-col gap-2.5">
      {/* Compact Top Bar */}
      <div className="app-card px-3.5 sm:px-4 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onPointerDown={handleAssistantHeaderPointerDown}
            onPointerUp={handleAssistantHeaderPointerEnd}
            onPointerLeave={handleAssistantHeaderPointerEnd}
            onPointerCancel={handleAssistantHeaderPointerEnd}
            onContextMenu={(event) => event.preventDefault()}
            onClick={handleAssistantHeaderClick}
            aria-expanded={assistantControlsOpen}
            aria-label="Chạm để mở bảng điều khiển; nhấn giữ để gọi trợ lý nghe lệnh"
            title="Chạm để mở bảng điều khiển · Nhấn giữ để gọi trợ lý nghe lệnh"
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer rounded-2xl py-0.5 pr-1 transition-transform duration-200 active:scale-[0.98] touch-manipulation select-none"
          >
            <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bubble-3d-purple flex items-center justify-center shrink-0">
              <div className="flex items-center gap-0.5 h-5">
                {[0, 1, 2, 3].map((idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full bg-white ${
                      listening || loading || musicPlaying || speakingGlow
                        ? 'voice-bar h-5'
                        : 'h-2'
                    }`}
                    style={{ animationDelay: `${idx * 0.14}s` }}
                  />
                ))}
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-extrabold truncate">Trợ lý Vĩ Lương</h2>
              <p className="text-[11px] app-text-muted truncate">
                {micStatusMode === 'listening'
                  ? 'Đang nghe lệnh giọng nói...'
                  : micStatusMode === 'paused'
                    ? nativeInPocket
                      ? 'Đang tạm nghỉ trong túi (Đọc thông báo vẫn chạy)'
                      : 'Micro đang tạm dừng (Đọc thông báo & giọng nói AI vẫn chạy)'
                    : micStatusMode === 'perm_missing'
                      ? 'Thiếu quyền Micro — chưa thể chờ OK trợ lý'
                      : micStatusMode === 'error'
                        ? `Mic nền chưa sẵn sàng: ${nativeWakeError}`
                        : micStatusMode === 'wake_ready'
                          ? `Đang chờ "${settings.customWakeWord?.trim() || 'OK trợ lý'}"${activeWakeEngineTag ? ` · ${activeWakeEngineTag}` : ''}`
                          : 'Mic chạy nền đang tắt — chạm Mic hoặc gõ lệnh bên dưới'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowMiniBrowser((v) => !v)}
              className={`min-h-[36px] px-2.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer rounded-2xl border transition ${
                showMiniBrowser
                  ? 'bg-gradient-to-r from-sky-500 to-violet-600 text-white border-transparent shadow-md'
                  : 'btn-glass-secondary'
              }`}
              aria-label="Mở trình duyệt web và tìm kiếm đa sàn"
            >
              <Globe className="w-4 h-4" />
              <span className="hidden sm:inline">Trình duyệt</span>
            </button>

            <button
              type="button"
              onClick={() => startListeningWithAnimation()}
              disabled={!settings.assistantEnabled}
              className="btn-glass-3d min-h-[36px] px-3 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Icon3D name="mic" size={28} className="w-5 h-5" />
              <span className="hidden sm:inline">Mic</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQuickSettings((v) => !v)}
              aria-expanded={showQuickSettings}
              className="btn-glass-secondary min-h-[36px] px-2.5 text-xs font-bold flex items-center gap-1 cursor-pointer"
              aria-label="Cài đặt nhanh trợ lý"
            >
              <Icon3D name="settings" size={28} className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Collapsible Voice & Mic Hub Bubble */}
        <div
          aria-hidden={!assistantControlsOpen}
          className={`grid transition-[grid-template-rows,opacity,transform,margin,visibility] duration-300 ease-out origin-top ${
            assistantControlsOpen
              ? 'grid-rows-[1fr] opacity-100 translate-y-0 scale-100 mt-2.5 visible'
              : 'grid-rows-[0fr] opacity-0 -translate-y-2 scale-[0.97] mt-0 pointer-events-none invisible'
          }`}
        >
          <div className="overflow-hidden">
            <div
              className="space-y-2.5 pt-0.5"
              onPointerDownCapture={bumpAssistantControlsTimer}
              onClickCapture={bumpAssistantControlsTimer}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/30 text-[11px]">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                      aiStatus.checking
                        ? 'bg-sky-500 animate-pulse'
                        : aiStatus.mode === 'online' && aiStatus.ok && !aiStatus.quotaExhausted
                          ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.85)]'
                          : aiStatus.connected === false
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                    }`}
                  />
                  <span className="font-bold truncate">
                    {aiStatus.checking
                      ? 'Đang kiểm tra AI Online...'
                      : aiStatus.mode === 'online' && aiStatus.ok && !aiStatus.quotaExhausted
                        ? `AI Online · Key #${Math.max(1, aiStatus.activeKeyIndex)}/${Math.max(1, aiStatus.totalKeys)}`
                        : aiStatus.connected === false
                          ? 'Không có Internet (Offline)'
                          : aiStatus.message || 'API AI đang lỗi (vẫn có mạng)'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-voice-unlock-btn="true"
                    onClick={() => {
                      onUpdateSettings({ assistantEnabled: true, assistantReadAloud: true });
                      setSpeakingGlow(true);
                      unlockAudioForSpeech({
                        speakTestPhrase: true,
                        volume: settings.assistantVolume ?? 90,
                        persona: settings.voicePersona,
                      });
                      window.setTimeout(() => setSpeakingGlow(false), 3200);
                    }}
                    className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                  >
                    {voiceRuntime.audioUnlocked && settings.assistantReadAloud !== false
                      ? 'Test giọng'
                      : 'Bật tiếng'}
                  </button>
                  {!aiStatus.ok && (
                    <button
                      type="button"
                      onClick={triggerOpenDiagnosticsDrawer}
                      className="btn-glass-secondary min-h-[30px] px-2 text-[11px] font-bold cursor-pointer"
                    >
                      Chi tiết
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={aiStatus.checking}
                    onClick={async () => {
                      const res = await probeOnlineAiConnectivity({
                        forceLiveTest: true,
                        resetCooldown: true,
                      });
                      onSpeakText(
                        res.ok
                          ? 'Đã kết nối lại AI Online thành công.'
                          : res.message || 'Hiện đang tạm thời Offline.'
                      );
                    }}
                    className="btn-glass-3d px-2.5 py-1 text-[10px] font-extrabold cursor-pointer disabled:opacity-60"
                  >
                    {aiStatus.checking ? 'Đang thử...' : 'Thử kết nối lại Online'}
                  </button>
                  {(aiStatus.mode === 'offline' || aiStatus.quotaExhausted) && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenSettingsApiKeyGuide
                          ? onOpenSettingsApiKeyGuide()
                          : onNavigateTab('settings')
                      }
                      className="btn-glass-secondary px-2.5 py-1 text-[10px] font-extrabold text-violet-700 dark:text-violet-200 cursor-pointer"
                    >
                      Đổi API Key
                    </button>
                  )}
                </div>
              </div>

              <div className="app-card-muted px-3 py-2.5 rounded-2xl border border-white/45 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px]">
                    <span
                      className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                        micStatusMode === 'listening'
                          ? 'bg-emerald-500 animate-pulse'
                          : micStatusMode === 'wake_ready'
                            ? 'bg-cyan-500'
                            : micStatusMode === 'paused'
                              ? 'bg-amber-500'
                              : micStatusMode === 'perm_missing' || micStatusMode === 'error'
                                ? 'bg-rose-500'
                                : 'bg-slate-400'
                      }`}
                    />
                    <span className="font-extrabold">
                      Điều khiển Micro tập trung:{' '}
                      {micStatusMode === 'listening'
                        ? 'Đang nghe lệnh'
                        : micStatusMode === 'paused'
                          ? nativeInPocket
                            ? 'Nghỉ trong túi'
                            : 'Tạm dừng Micro'
                          : micStatusMode === 'perm_missing'
                            ? 'Thiếu quyền Micro'
                            : micStatusMode === 'error'
                              ? `Lỗi AudioRecord (${nativeWakeError})`
                              : micStatusMode === 'wake_ready'
                                ? `Chờ "${settings.customWakeWord?.trim() || 'OK trợ lý'}"${activeWakeEngineTag ? ` (${activeWakeEngineTag})` : ''}`
                                : 'Đã tắt Micro nền'}
                    </span>
                  </div>
                  <span className="text-[10px] app-text-muted font-semibold">
                    Đọc thông báo Zalo/Ngân hàng hoạt động độc lập 100% với Micro
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      listening
                        ? stopListeningNow({ manual: true })
                        : void startListeningWithAnimation()
                    }
                    disabled={!settings.assistantEnabled}
                    className={`${
                      listening ? 'btn-glass-3d ring-2 ring-emerald-300/80' : 'btn-glass-3d'
                    } min-h-[32px] px-2.5 text-[11px] font-extrabold cursor-pointer disabled:opacity-50`}
                  >
                    {listening ? 'Dừng nghe' : 'Nghe lệnh ngay'}
                  </button>

                  {onToggleBackgroundAssistant && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (backgroundToggleBusy) return;
                        setBackgroundToggleBusy(true);
                        try {
                          await onToggleBackgroundAssistant(!isBgEnabled);
                        } finally {
                          setBackgroundToggleBusy(false);
                        }
                      }}
                      disabled={!settings.assistantEnabled || backgroundToggleBusy}
                      className={`${
                        isBgEnabled && !micPaused
                          ? 'btn-glass-3d ring-1 ring-cyan-300/75'
                          : 'btn-glass-secondary'
                      } min-h-[32px] px-2.5 text-[11px] font-bold cursor-pointer disabled:opacity-50`}
                    >
                      {backgroundToggleBusy ? 'Đang cập nhật...' : isBgEnabled ? 'Chờ OK Trợ lý: BẬT' : 'Chờ OK Trợ lý: TẮT'}
                    </button>
                  )}

                  {onTogglePauseMic && (isBgEnabled || micPaused || listening) && (
                    <button
                      type="button"
                      onClick={() => {
                        clearFollowUpTimer();
                        userManuallyStoppedMicRef.current = !micPaused;
                        if (listening) stopListening({ manual: true });
                        onTogglePauseMic();
                      }}
                      className={`${
                        micPaused ? 'btn-glass-3d' : 'btn-glass-secondary'
                      } min-h-[32px] px-2.5 text-[11px] font-bold cursor-pointer`}
                    >
                      {micPaused ? 'Tiếp tục Micro' : 'Tạm dừng Micro'}
                    </button>
                  )}

                  {onTurnOffAllMic && (isBgEnabled || listening || micPaused) && (
                    <button
                      type="button"
                      onClick={() => {
                        clearFollowUpTimer();
                        userManuallyStoppedMicRef.current = true;
                        if (listening) stopListening({ manual: true });
                        void onTurnOffAllMic();
                      }}
                      className="btn-glass-secondary min-h-[32px] px-2.5 text-[11px] font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                    >
                      Tắt toàn bộ Micro
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Compact Quick Settings Toggle Row */}
        <div className="mt-2 pt-1.5 border-t border-white/25">
          <button
            type="button"
            onClick={() => setShowQuickSettings((v) => !v)}
            aria-expanded={showQuickSettings}
            aria-controls="assistant-quick-settings-panel"
            className="w-full py-1 px-2.5 rounded-xl text-[11px] font-bold app-text-muted hover:text-inherit hover:bg-white/15 active:scale-[0.99] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>⚙️ Cài đặt nhanh {showQuickSettings ? '▴' : '▾'}</span>
          </button>
        </div>

        {/* Merged Quick Settings Controls */}
        <div
          id="assistant-quick-settings-panel"
          aria-hidden={!showQuickSettings}
          className={`grid transition-[grid-template-rows,opacity,margin,visibility] duration-300 ease-out ${
            showQuickSettings
              ? 'grid-rows-[1fr] opacity-100 mt-2 visible'
              : 'grid-rows-[0fr] opacity-0 mt-0 pointer-events-none invisible'
          }`}
        >
          <div className="overflow-hidden">
            <div className="pt-2 border-t border-white/25 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold">Trợ lý</span>
                <LiquidToggle
                  checked={settings.assistantEnabled}
                  onChange={() =>
                    onUpdateSettings({ assistantEnabled: !settings.assistantEnabled })
                  }
                  ariaLabel="Bật tắt trợ lý"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold">Đọc thông báo</span>
                <LiquidToggle
                  checked={settings.notificationReadingEnabled !== false}
                  onChange={() =>
                    onUpdateSettings({
                      notificationReadingEnabled: settings.notificationReadingEnabled === false,
                    })
                  }
                  ariaLabel="Bật tắt đọc thông báo độc lập"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold">Đọc tiếng</span>
                <LiquidToggle
                  checked={settings.assistantReadAloud}
                  onChange={() =>
                    onUpdateSettings({ assistantReadAloud: !settings.assistantReadAloud })
                  }
                  ariaLabel="Đọc thành tiếng"
                />
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('settings')}
                className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
              >
                Cài đặt đầy đủ →
              </button>

            </div>
          </div>
        </div>
      </div>

      {/* Listening uses the same VL logo and waveform as the native singleton bubble. */}
      {listening && (
        <div className="app-card p-6 text-center space-y-4 overflow-hidden relative">
          <div className="relative mx-auto mb-1 w-44 h-44 flex items-center justify-center">
            <VLAssistantLogo className="w-36 h-36" state="listening" />
            <button
              type="button"
              onClick={() => stopListeningNow()}
              aria-label="Dừng nghe"
              className="absolute inset-0 z-20 rounded-full bg-transparent cursor-pointer"
            />
          </div>
          <span className="mx-auto inline-flex w-fit rounded-full border border-white/70 bg-slate-900/80 px-3 py-1 text-[10px] font-extrabold text-white pointer-events-none">
            Chạm để xong
          </span>
          <div className="space-y-1.5">
            <p className="text-xs font-extrabold uppercase tracking-wider text-purple-700 dark:text-purple-300">
              Đang nghe lệnh tiếng Việt...
            </p>
            <div className="app-card-muted px-4 py-3 min-h-[50px] flex items-center justify-center">
              <p className="text-base font-extrabold">
                {interimTranscript || 'Hãy nói: "Nhắn tin cho anh Sơn...", "Mở bài Anh Nhớ Em...", "Gợi ý quán ngon Bình Tân"...'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Compact Chat Area + Center Quick Mic */}
      <div className="app-card flex min-h-0 flex-1 flex-col overflow-hidden p-3.5 sm:p-4 gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold app-text-muted">HỘI THOẠI TRỢ LÝ</span>
          <button
            type="button"
            onClick={onClearChat}
            disabled={messages.length === 0}
            aria-label="Xóa toàn bộ khung chat Trợ lý AI"
            className="btn-glass-secondary min-h-[34px] shrink-0 px-3 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xóa khung chat</span>
          </button>
        </div>
        {(mediaSnapshot.video.currentTrack || mediaSnapshot.music.currentTrack) && (
          <div className="space-y-2 rounded-2xl border border-white/70 bg-white/35 p-2.5 shadow-sm dark:border-white/10 dark:bg-slate-900/25">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-extrabold tracking-wide app-text-muted">NỘI DUNG ĐÃ PHÁT · CHẠM ĐỂ MỞ LẠI</span>
            </div>
            {mediaSnapshot.video.currentTrack && (
              <button type="button" onClick={() => {
                  onSetAssistantMediaSafeMode(false);
                  onSetWebMediaPlayerVisible(true);
                  setShowMiniBrowser(false);
                  onNavigateTab('web', { assistantMovieSession: true });
                  resumeVideo(true);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-white/70 bg-white/55 p-2.5 text-left shadow-sm transition active:scale-[0.99] dark:border-white/10 dark:bg-slate-800/55">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-700 text-white shadow-md"><Film className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-extrabold">{mediaSnapshot.video.currentTrack.title}</span>
                  <span className="mt-0.5 block truncate text-[10px] app-text-muted">Phim · {Math.floor(mediaSnapshot.video.currentTimeSec / 60)}:{String(Math.floor(mediaSnapshot.video.currentTimeSec % 60)).padStart(2, '0')} · {mediaSnapshot.video.isPlaying ? 'Đang phát' : 'Đã tạm dừng'}</span>
                </span>
                <PlayCircle className="h-6 w-6 shrink-0 text-violet-600" />
              </button>
            )}
            {mediaSnapshot.music.currentTrack && (
              <button type="button" onClick={() => {
                  onSetAssistantMediaSafeMode(false);
                  onSetWebMediaPlayerVisible(true);
                  setShowMiniBrowser(true);
                  onNavigateTab('web');
                  setMediaViewMode('mini');
                  resumeMusic(true);
                }}
                className="flex w-full items-center gap-3 rounded-xl border border-white/70 bg-white/55 p-2.5 text-left shadow-sm transition active:scale-[0.99] dark:border-white/10 dark:bg-slate-800/55">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-md"><Music2 className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-extrabold">{mediaSnapshot.music.currentTrack.title}</span>
                  <span className="mt-0.5 block truncate text-[10px] app-text-muted">Nhạc · {Math.floor(mediaSnapshot.music.currentTimeSec / 60)}:{String(Math.floor(mediaSnapshot.music.currentTimeSec % 60)).padStart(2, '0')} · {mediaSnapshot.music.isPlaying ? 'Đang phát' : 'Đã tạm dừng'}</span>
                </span>
                <PlayCircle className="h-6 w-6 shrink-0 text-violet-600" />
              </button>
            )}
          </div>
        )}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void handleSend(prompt, { source: 'text' })}
              className="btn-glass-secondary min-h-[34px] px-3 py-1 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>

        <div
          ref={chatScrollContainerRef}
          onScroll={(event) => {
            const pane = event.currentTarget;
            shouldAutoScrollChatRef.current = pane.scrollTop <= 72;
          }}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1 pb-2"
        >
          {[...messages].reverse().map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[90%] md:max-w-[78%] rounded-[20px] p-3 sm:p-3.5 text-xs sm:text-sm space-y-2.5 ${
                  msg.role === 'user' ? 'btn-glass-3d' : 'app-card-muted'
                }`}
              >
                <p className="leading-relaxed whitespace-pre-line">{msg.text}</p>

                {msg.mediaPlayback?.kind === 'music' && (
                  <button
                    type="button"
                    onClick={() => {
                      const saved = msg.mediaPlayback!;
                      const current = getMediaPlayerState().music;
                      const sameTrack = current.currentTrack?.id === saved.track.id;
                      onSetAssistantMediaSafeMode(false);
                      setActiveEmbed(null);
                      setShowMiniBrowser(false);
                      onSetWebMediaPlayerVisible(false);
                      if (!sameTrack) {
                        const queue = saved.queue?.length ? saved.queue : [saved.track];
                        const restored = playMusicTrackList(queue, saved.currentIndex ?? 0, { viewMode: 'full' });
                        if (!restored) return;
                      } else {
                        setMediaViewMode('full');
                      }
                      onOpenDedicatedMediaPlayer('music');
                      if (!sameTrack) {
                        void new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
                          .then(() => { resumeMusic(false); });
                      }
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-violet-300/50 bg-white/55 p-2.5 text-left shadow-sm transition active:scale-[0.99] dark:bg-slate-800/55"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-700 text-white"><Music2 className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-extrabold">{msg.mediaPlayback.track.title}</span>
                      <span className="block truncate text-[10px] app-text-muted">Nhạc đã lưu · Chạm để mở trình phát</span>
                    </span>
                    <PlayCircle className="h-6 w-6 shrink-0 text-violet-600" />
                  </button>
                )}

                {msg.mediaPlayback?.kind === 'movie' && (
                  <button
                    type="button"
                    onClick={() => {
                      onSetAssistantMediaSafeMode(false);
                      closeAndStopMedia();
                      setActiveEmbed(null);
                      setShowMiniBrowser(false);
                      onSetWebMediaPlayerVisible(true);
                      onNavigateTab('web', { assistantMovieSession: true });
                      const restored = playVideoTrackList([msg.mediaPlayback!.track], 0);
                      if (restored) resumeVideo(true);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-violet-300/50 bg-white/55 p-2.5 text-left shadow-sm transition active:scale-[0.99] dark:bg-slate-800/55"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-700 text-white"><Film className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-extrabold">{msg.mediaPlayback.track.title}</span>
                      <span className="block truncate text-[10px] app-text-muted">Phim đã lưu · Chạm để phát lại ngay</span>
                    </span>
                    <PlayCircle className="h-6 w-6 shrink-0 text-violet-600" />
                  </button>
                )}

                {msg.actionSummary && (
                  <p className="text-xs font-bold opacity-90 flex items-center gap-2 pt-1.5 border-t border-white/30">
                    <Icon3D name="phone" size={28} />
                    <span>{msg.actionSummary}</span>
                  </p>
                )}

                {msg.pendingMessage && !dismissedActions[msg.id] && (
                  <div className="p-3 rounded-2xl bg-white/55 border border-white/80 text-slate-900 space-y-2.5">
                    <p className="text-xs font-extrabold">
                      Nhắn cho {msg.pendingMessage.contactName}: &ldquo;{msg.pendingMessage.text}&rdquo;
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmSendMessage(msg.id, msg.pendingMessage!, 'zalo')
                        }
                        className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Gửi Zalo
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmSendMessage(msg.id, msg.pendingMessage!, 'messenger')
                        }
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Messenger
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmSendMessage(msg.id, msg.pendingMessage!, 'sms')
                        }
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        SMS
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedActions((p) => ({ ...p, [msg.id]: true }))
                        }
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                {msg.pendingCall && !dismissedActions[msg.id] && (
                  <div className="p-3 rounded-2xl bg-white/55 border border-white/80 text-slate-900 space-y-2">
                    <p className="text-xs font-extrabold">
                      Gọi cho {msg.pendingCall.contactName} — {msg.pendingCall.phone || 'Chưa có số'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {msg.pendingCall.phone && (
                        <button
                          type="button"
                          onClick={() =>
                            handleConfirmCall(
                              msg.id,
                              msg.pendingCall!.phone,
                              msg.pendingCall!.contactName
                            )
                          }
                          className="btn-glass-3d min-h-[34px] px-4 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Icon3D name="phone" size={28} />
                          <span>Gọi ngay</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedActions((p) => ({ ...p, [msg.id]: true }))
                        }
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                {!assistantMediaSafeMode && msg.mediaOptions && msg.mediaOptions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {msg.mediaOptions.map((opt) => (
                      <button
                        key={opt.id + opt.label}
                        type="button"
                        onClick={() => {
                          if (opt.id.startsWith('assistant-media-music-')) {
                            const sourceId = opt.id
                              .replace(/^assistant-media-music-/, '')
                              .replace(/-[0-9]+$/, '');
                            const allowedSources = ['youtube_music', 'youtube', 'zing_mp3', 'nhaccuatui', 'browser'] as const;
                            if (allowedSources.includes(sourceId as (typeof allowedSources)[number])) {
                              void openMediaExternalOption({
                                id: sourceId as (typeof allowedSources)[number],
                                label: opt.label,
                                url: opt.url,
                              }).then((opened) => {
                                if (!opened) {
                                  showCapsuleNotice({
                                    severity: 'warning',
                                    title: `Không mở được ${opt.label}`,
                                    message: 'Anh kiểm tra ứng dụng nguồn đã cài đặt hoặc thử mở liên kết bằng trình duyệt.',
                                  });
                                }
                              });
                            }
                            return;
                          }
                          openMovieInApp(msg.movieInfo?.title || opt.label, opt.url);
                        }}
                        className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                {!assistantMediaSafeMode && msg.movieInfo && (
                  <div className="p-3 rounded-2xl bg-white/65 border border-white/85 text-slate-900 space-y-2">
                    <div className="flex items-start gap-2.5">
                      {msg.movieInfo.thumbnailUrl && (
                        <img
                          src={msg.movieInfo.thumbnailUrl}
                          alt={msg.movieInfo.title}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-16 h-20 rounded-xl object-cover shrink-0 border border-white shadow-sm"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-extrabold leading-snug">{msg.movieInfo.title}</p>
                        {(msg.movieInfo.year || msg.movieInfo.genre) && (
                          <p className="text-[10px] font-bold text-indigo-700">
                            {[msg.movieInfo.year, msg.movieInfo.genre].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-700 line-clamp-3 leading-relaxed">
                          {msg.movieInfo.summary}
                        </p>
                      </div>
                    </div>
                    {msg.movieInfo.links.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.movieInfo.links.slice(0, 4).map((lk, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => openMovieInApp(msg.movieInfo?.title || lk.label, lk.url)}
                            className="btn-glass-3d min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                          >
                            {lk.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {msg.productResults && msg.productResults.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {msg.productResults.slice(0, 5).map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => openDeepLink(item.url, item.url)}
                        className="w-full p-2.5 rounded-2xl bg-white/75 border border-white text-left text-slate-900 flex items-center gap-2.5 cursor-pointer hover:scale-[1.01] transition-transform"
                      >
                        {item.image && (
                          <img
                            src={item.image}
                            alt={item.title}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-sky-600 text-white">
                            {item.source}
                          </span>
                          <p className="text-xs font-extrabold line-clamp-2 mt-0.5">{item.title}</p>
                          <p className="text-[11px] font-bold text-rose-600">{item.priceText}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {msg.shoppingItems && msg.shoppingItems.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {msg.shoppingItems.map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => openDeepLink(item.deepLink, item.fallbackWeb)}
                        className="p-2.5 rounded-2xl bg-white/65 border border-white text-left text-slate-900 flex items-center gap-2.5 cursor-pointer hover:scale-[1.01] transition-transform"
                      >
                        <img
                          src={item.image}
                          alt={item.title}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="w-12 h-12 rounded-xl object-cover shrink-0 border border-white"
                        />
                        <div className="min-w-0 flex-1">
                          <span
                            className="inline-block px-2 py-0.5 rounded-md text-[10px] font-extrabold text-white"
                            style={{ backgroundColor: item.badgeColor }}
                          >
                            {item.store}
                          </span>
                          <p className="text-xs font-extrabold truncate mt-0.5">
                            {item.title}
                          </p>
                          <p className="text-[11px] font-bold text-rose-600">{item.price}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {msg.pendingOrderDraft && !dismissedActions[msg.id] && (
                  <div className="p-3 rounded-2xl bg-white/60 border border-white/85 text-slate-900 space-y-2.5">
                    <div className="text-xs space-y-1">
                      <p className="font-extrabold text-purple-800">
                        Đơn nháp bằng giọng nói:
                      </p>
                      <p>
                        • Khách: <strong>{msg.pendingOrderDraft.customerName || 'Chưa rõ'}</strong>
                        {msg.pendingOrderDraft.phone ? ` (${msg.pendingOrderDraft.phone})` : ''}
                      </p>
                      <p>
                        • Máy: <strong>{msg.pendingOrderDraft.productName || 'Chưa rõ'}</strong>
                      </p>
                      <p>
                        • Giá:{' '}
                        <strong>
                          {msg.pendingOrderDraft.totalPrice > 0
                            ? formatVND(msg.pendingOrderDraft.totalPrice)
                            : 'Chưa có giá'}
                        </strong>{' '}
                        ·{' '}
                        {msg.pendingOrderDraft.depositAmount > 0
                          ? `Cọc: ${formatVND(msg.pendingOrderDraft.depositAmount)} (${
                              msg.pendingOrderDraft.depositMethod === 'transfer'
                                ? 'Chuyển khoản'
                                : 'Tiền mặt'
                            })`
                          : 'Không cọc'}
                      </p>
                      <p>• Giao: {msg.pendingOrderDraft.deliveryDate}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.pendingOrderDraft.missingFields.includes('depositAmount') &&
                        msg.pendingOrderDraft.depositAmount <= 0 &&
                        !msg.pendingOrderDraft.depositExplicitNone &&
                        learnedHabits?.commonDeposit && (
                          <button
                            type="button"
                            onClick={() => {
                              const applied: VoiceOrderDraft = {
                                ...msg.pendingOrderDraft!,
                                depositAmount: learnedHabits.commonDeposit!.amount,
                                missingFields: msg.pendingOrderDraft!.missingFields.filter(
                                  (f) => f !== 'depositAmount'
                                ),
                              };
                              setDismissedActions((p) => ({ ...p, [msg.id]: true }));
                              pushVoiceDraftPrompt(applied);
                            }}
                            className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                          >
                            Cọc {formatVND(learnedHabits.commonDeposit.amount)} như mọi lần
                          </button>
                        )}
                      {msg.pendingOrderDraft.totalPrice > 0 && msg.pendingOrderDraft.productName && (
                        <button
                          type="button"
                          onClick={() =>
                            commitVoiceOrderDraft(msg.pendingOrderDraft!, msg.id)
                          }
                          className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                        >
                          Đúng - Lưu đơn
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setActiveOrderDraft(msg.pendingOrderDraft!);
                          setDraftEditHint(true);
                          onSpeakText(
                            'Anh muốn sửa phần nào? Nói ví dụ: sửa giá thành 4 triệu nhé.'
                          );
                          startListeningWithAnimation();
                        }}
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Sửa lại
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDismissedActions((p) => ({ ...p, [msg.id]: true }));
                          setActiveOrderDraft(null);
                          setDraftEditHint(false);
                        }}
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}

                {msg.savedOrderSummary && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const found = orders.find((o) => o.id === msg.savedOrderSummary!.orderId);
                        if (found) onOpenOrderInvoice(found, { openBluetooth: true });
                      }}
                      className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                    >
                      In phiếu
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const found = orders.find((o) => o.id === msg.savedOrderSummary!.orderId);
                        if (found) onOpenOrderInvoice(found, { autoSaveJpg: true });
                      }}
                      className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                    >
                      Lưu JPG
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const found = orders.find((o) => o.id === msg.savedOrderSummary!.orderId);
                        if (found) onOpenOrderInvoice(found);
                      }}
                      className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                    >
                      Xem đơn
                    </button>
                  </div>
                )}

                {msg.todayNotificationsSummary && (
                  <div className="p-3 rounded-2xl bg-white/55 border border-white/80 text-slate-900 space-y-2.5">
                    <div className="space-y-1.5 max-h-52 overflow-y-auto">
                      {msg.todayNotificationsSummary.items.map((n, idx) => (
                        <div
                          key={n.id}
                          className="p-2 rounded-xl bg-white/65 border border-white text-xs flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-extrabold">
                              {idx + 1}. {n.appName} ·{' '}
                              {new Date(n.timestamp).toLocaleTimeString('vi-VN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                            <p className="font-bold text-slate-800">{n.sender}</p>
                            <p className="text-slate-700">{n.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onReadSingleNotification(n)}
                            className="btn-glass-secondary min-h-[30px] px-2 text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            Đọc
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleSend('Đọc thông báo hôm nay')}
                        className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Đọc lại
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClearTodayNotifications();
                          onSpeakText('Đã xóa lịch sử thông báo hôm nay');
                        }}
                        className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                      >
                        Xóa lịch sử hôm nay
                      </button>
                    </div>
                  </div>
                )}

                {msg.matchingOrders && msg.matchingOrders.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {msg.matchingOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="p-2.5 rounded-2xl bg-white/60 border border-white text-slate-900 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 text-xs">
                          <p className="font-extrabold">
                            #{ord.orderCode} — {ord.customerName}
                          </p>
                          <p className="truncate">
                            {ord.productName} · {formatVND(ord.totalPrice)} (Còn:{' '}
                            {formatVND(ord.remainingAmount)})
                          </p>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenOrderInvoice(ord)}
                            className="btn-glass-3d min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                          >
                            Xem / In
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenOrderInvoice(ord, { autoSaveJpg: true })}
                            className="btn-glass-secondary min-h-[30px] px-2.5 text-[11px] font-bold cursor-pointer"
                          >
                            Lưu JPG
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}



                {msg.lotteryStations && msg.lotteryStations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {msg.lotteryStations.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => void handleSend(`Xổ số đài ${st.name}`, { source: 'text' })}
                        className="btn-glass-secondary min-h-[32px] px-2.5 text-[11px] font-bold cursor-pointer"
                      >
                        {st.name}
                      </button>
                    ))}
                  </div>
                )}

                {msg.lotteryResult && (
                  <div className="p-3 rounded-2xl bg-white/65 border border-white/85 text-slate-900 space-y-2">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
                      <div>
                        <p className="text-xs font-extrabold text-indigo-800">
                          KQXS {msg.lotteryResult.stationName}
                        </p>
                        <p className="text-[10px] font-semibold text-slate-600">
                          {msg.lotteryResult.region}
                          {msg.lotteryResult.drawDate ? ` · ${msg.lotteryResult.drawDate}` : ''}
                          {msg.lotteryResult.sourceName ? ` · Nguồn: ${msg.lotteryResult.sourceName}` : ''}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                          msg.lotteryResult.status === 'available'
                            ? 'bg-emerald-500/20 text-emerald-800'
                            : 'bg-amber-500/20 text-amber-800'
                        }`}
                      >
                        {msg.lotteryResult.status === 'available'
                          ? 'Đã mở thưởng'
                          : msg.lotteryResult.status === 'not_drawn_yet'
                            ? 'Chưa mở thưởng'
                            : 'Chưa tải được'}
                      </span>
                    </div>
                    {msg.lotteryResult.status === 'available' &&
                    msg.lotteryResult.prizes &&
                    msg.lotteryResult.prizes.length > 0 ? (
                      <div className="space-y-1 text-xs">
                        {msg.lotteryResult.prizes.map((p) => (
                          <div
                            key={p.label}
                            className="flex items-start justify-between gap-2 py-0.5 border-b border-slate-200/60 last:border-none"
                          >
                            <span className="font-bold text-slate-700 shrink-0">{p.label}</span>
                            <span
                              className={`font-extrabold text-right tabular-nums ${
                                p.label.toLowerCase().includes('đặc biệt') ? 'text-rose-600 text-sm' : 'text-slate-900'
                              }`}
                            >
                              {p.numbers.join(' - ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs font-semibold text-slate-700">
                        {msg.lotteryResult.message}
                      </p>
                    )}
                  </div>
                )}

                {msg.placeCards && msg.placeCards.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {msg.placeCards.slice(0, 4).map((place, pIdx) => (
                      <div
                        key={pIdx}
                        className="p-2.5 rounded-2xl bg-white/65 border border-white text-slate-900 flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-extrabold truncate">{place.name}</p>
                          <p className="text-[11px] text-slate-600 truncate">{place.address}</p>
                          <p className="text-[10px] font-bold text-amber-700">
                            {place.rating ? `★ ${place.rating} · ` : ''}{place.status}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openDeepLink(
                              `comgooglemaps://?q=${encodeURIComponent(place.directionsQuery)}`,
                              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.directionsQuery)}`
                            )
                          }
                          className="btn-glass-3d min-h-[30px] px-2.5 text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          Mở Google Maps
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {msg.webQuery && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        openDeepLink(
                          msg.embedType === 'maps_directions'
                            ? `comgooglemaps://?daddr=${encodeURIComponent(msg.webQuery!)}`
                            : `geo:0,0?q=${encodeURIComponent(msg.webQuery!)}`,
                          msg.embedType === 'maps_directions'
                            ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(msg.webQuery!)}`
                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(msg.webQuery!)}`
                        )
                      }
                      className="btn-glass-3d min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                    >
                      Mở Google Maps
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveEmbed({
                          type: msg.embedType === 'maps_directions' ? 'maps_directions' : 'maps_search',
                          title: `Kết quả: ${msg.webQuery}`,
                          embedUrl: msg.embedUrl || buildOsmEmbedUrl(),
                          externalUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(msg.webQuery!)}`,
                          placeCards: msg.placeCards,
                          expanded: true,
                        });
                        onNavigateTab('web');
                      }}
                      className="btn-glass-secondary min-h-[34px] px-3 text-xs font-bold cursor-pointer"
                    >
                      Xem bản đồ ở Tab Web
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {(loading || speakingGlow) && (
            <div className="flex justify-start">
              <div className="app-card-muted px-4 py-2.5 text-xs font-bold flex items-center gap-2">
                <VLAssistantLogo className="w-7 h-7" state={speakingGlow ? 'speaking' : 'thinking'} />
                <span>{speakingGlow ? 'Trợ lý Vĩ Lương đang trả lời...' : 'Trợ lý Vĩ Lương đang xử lý...'}</span>
              </div>
            </div>
          )}

        </div>


        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend(undefined, { source: 'text' });
          }}
          className="sticky bottom-0 z-20 flex shrink-0 items-center gap-2 border-0 bg-transparent pt-2 pb-[max(4px,env(safe-area-inset-bottom))]"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!settings.assistantEnabled}
            placeholder={
              settings.assistantEnabled
                ? 'Nói "OK Trợ lý..." hoặc nhập lệnh...'
                : 'Trợ lý đang tắt'
            }
            className="flex-1 min-h-[44px] px-3.5 text-sm app-input"
          />

          <button
            type="submit"
            disabled={!settings.assistantEnabled || !input.trim() || loading}
            className="btn-glass-3d min-h-[44px] px-4 text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
          >
            Gửi
          </button>
        </form>
      </div>
    </div>
  );
};
              
