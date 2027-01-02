import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Home,
  Lock,
  Languages,
  BookOpen,
  Image as ImageIcon,
  Gauge,
  MoreVertical,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  Play,
  Pause,
  Plus,
  PictureInPicture2,
  RotateCw,
  Scale,
  Search,
  Settings2,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Store,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { Icon3D } from './Icon3D';
import { lookupProductsPublic } from '../services/publicWebLookup';
import { isNetworkConnected } from '../services/apiKeyManager';
import { getApiBaseUrl, resolveApiUrl } from '../utils/aiDiagnostics';
import { speakVietnamese, stopAllSpeech } from '../utils/tts';
import { audioTaskManager } from '../services/audioTaskManager';
import {
  appendBrowserHistory,
  BrowserAction,
  BrowserHistoryEntry,
  BrowserSearchApiResponse,
  BrowserSearchFilters,
  BrowserSortMode,
  BrowserSourceId,
  buildPlatformSearchUrl,
  BUILTIN_SOURCES,
  clearBrowserHistoryStorage,
  CustomBrowserSource,
  DEFAULT_BROWSER_FILTERS,
  describeActiveFilters,
  extractDomainFromUrl,
  extractBrowserSearchQueryFromUrl,
  extractYouTubeVideoId,
  isInformationalWebQuery,
  isProductSearchIntent,
  formatCompactVnd,
  getSourceLabel,
  inferPackageForUrl,
  isKnownIframeBlockedUrl,
  loadBrowserHistory,
  loadCustomBrowserSources,
  looksLikeDirectUrl,
  RealWebSearchResult,
  RealYouTubeVideoResult,
  sanitizeHttpUrl,
  saveBrowserHistory,
  saveCustomBrowserSources,
  SUGGESTED_SEARCH_QUERIES,
} from '../utils/browserActionEngine';
import {
  BrowserSpeechRecLike,
  createUnifiedSpeechRecCtor,
  EmbeddedBrowserEventPayload,
  getBridge,
  nativeCloseEmbeddedBrowser,
  nativeGoBackEmbeddedBrowser,
  nativeGoForwardEmbeddedBrowser,
  nativeOpenEmbeddedBrowser,
  nativeOpenExternalUrl,
  nativeOpenOfficialAppOrWeb,
  nativePauseEmbeddedBrowserMedia,
  nativeEnterVideoPictureInPicture,
  nativeDownloadDirectMediaUrl,
  nativeSendMediaUrlToExternalDownloader,
  nativeOpenWebDownloads,
  nativeSetEmbeddedBrowserAdBlockEnabled,
  nativeSetBrowserBackgroundMediaEnabled,
  nativeSetEmbeddedBrowserDesktopMode,
  nativeReloadEmbeddedBrowser,
  nativeStopEmbeddedBrowserLoading,
  nativeSetEmbeddedBrowserBounds,
  nativeSetEmbeddedBrowserFullscreen,
  nativeEvaluateEmbeddedBrowserJavaScript,
  nativeTranslateEmbeddedBrowserPage,
  nativeRestoreEmbeddedBrowserTranslation,
  nativeCancelEmbeddedBrowserTranslation,
  nativeGetBrowserState,
  nativeSaveBrowserState,
  nativeSyncBrowserTabs,
  nativeSyncBrowserBookmarks,
  nativeSyncBrowserCustomSources,
  nativeFetchPublicWebUrl,
  nativeFilterBrowserResults,
  supportsNativeEmbeddedBrowser,
} from '../utils/capacitorBridge';
import { pauseMusicForExternalWebMedia } from '../services/mediaPlayerStore';
import { registerBackModalHandler } from '../utils/backNavigation';
import { showFloatingToast } from '../services/toastBus';
import type { VoicePersonaId } from '../types/app';

export interface MiniBrowserContextSnapshot {
  isOpen: boolean;
  currentQuery: string;
  currentSource: BrowserSourceId;
  customSources: CustomBrowserSource[];
  activeUrl: string | null;
}

export interface AssistantMiniBrowserHandle {
  dispatchAction: (action: BrowserAction) => {
    ok: boolean;
    message?: string;
  };
  getContext: () => MiniBrowserContextSnapshot;
}

interface AssistantMiniBrowserProps {
  open: boolean;
  isTabActive?: boolean;
  fullScreenMode?: boolean;
  bottomNavHidden?: boolean;
  disableBackHandler?: boolean;
  onContentScroll?: (event?: React.UIEvent<HTMLDivElement>) => void;
  onContentSwipe?: (direction: 'up' | 'down') => void;
  onFullScreenChange?: (enabled: boolean) => void;
  onClose: () => void;
  onStatusToast?: (msg: string) => void;
}

interface NavSnapshot {
  source: BrowserSourceId;
  query: string;
  pageUrl: string | null;
  pageTitle: string;
  videoId: string | null;
  compareMode: boolean;
}

interface BrowserTabState {
  id: string;
  label: string;
  inputValue: string;
  query: string;
  source: BrowserSourceId;
  filters: BrowserSearchFilters;
  pageUrl: string | null;
  pageTitle: string;
  videoId: string | null;
  compareMode: boolean;
  loadingSearch: boolean;
  searchError: string | null;
  webStatus: 'idle' | 'live' | 'no_api_key' | 'unavailable';
  webSummary?: string;
  webNotice?: string;
  webResults: RealWebSearchResult[];
  youtubeResults: RealYouTubeVideoResult[];
  navStack: NavSnapshot[];
  navIndex: number;
  reloadNonce: number;
}

interface WebViewAlertBanner {
  kind: 'error' | 'ssl_error' | 'blocked_or_captcha' | 'login_required' | 'app_link';
  message: string;
  url: string;
  packageHint?: string;
  fatal: boolean;
}

const MAX_OPEN_TABS = 6;

const WEB_TRANSLATE_DETECT_SCRIPT = `(function(){try{var root=document.body||document.documentElement;if(!root)return false;var sample=(root.innerText||'').slice(0,1800);if(!sample.trim())return false;var lang=(document.documentElement.lang||'').toLowerCase();if(lang)return !/^vi(?:-|$)/i.test(lang);var vi=(sample.match(/[ăâđêôơưĂÂĐÊÔƠƯ]/g)||[]).length;var latin=(sample.match(/[a-z]/gi)||[]).length;return latin>35&&vi<Math.max(2,latin*0.008)}catch(e){return false}})()`;
const WEB_READER_CONTENT_SCRIPT = `(function(){try{var m=document.querySelector('article,[role="main"],main');var t=(m&&m.innerText||document.body&&document.body.innerText||'').trim();return JSON.stringify({title:document.title||'',text:t.slice(0,50000)})}catch(e){return ''}})()`;
const WEB_HIGHEST_RES_IMAGE_SCRIPT = `(function(){try{var a=[].slice.call(document.images||[]).filter(function(i){return i.currentSrc||i.src}).map(function(i){return {url:i.currentSrc||i.src,area:(i.naturalWidth||0)*(i.naturalHeight||0)}}).sort(function(x,y){return y.area-x.area});return a.length?a[0].url:''}catch(e){return ''}})()`;
const WEB_DIRECT_MEDIA_OPTIONS_SCRIPT = `(function(){try{var out=[],seen={};var add=function(raw,kind,w,h,mime){if(!raw||/^blob:|^data:|^javascript:/i.test(raw))return;var u;try{u=new URL(raw,document.baseURI)}catch(e){return}if(!/^https?:$/.test(u.protocol))return;var host=(u.hostname||'').toLowerCase(),path=(u.pathname||'').toLowerCase();if(host==='youtube.com'||host.endsWith('.youtube.com')||host==='youtu.be'||host.endsWith('.googlevideo.com'))return;if(/\\.(m3u8|mpd|m4s|mp4\\.m3u8|ism)$/i.test(path))return;var ext=(path.match(/\\.([a-z0-9]{2,5})$/i)||[])[1]||'';if(!/^(mp4|webm|mov|mp3|m4a|aac|wav|ogg)$/i.test(ext))return;var key=u.href;if(seen[key])return;seen[key]=1;out.push({url:key,kind:kind,width:Number(w)||0,height:Number(h)||0,mime:mime||'',fileName:(path.split('/').pop()||('media-'+(out.length+1)+'.'+ext)).slice(0,120),label:kind==='audio'?'Âm thanh':((Number(h)||Number(w)||0)>0?String(Number(h)||Number(w))+'p':'Video '+ext.toUpperCase())})};[].slice.call(document.querySelectorAll('video')).forEach(function(v){var urls=[v.currentSrc,v.src];[].slice.call(v.querySelectorAll('source')).forEach(function(x){urls.push(x.src||x.getAttribute('src'))});urls.forEach(function(u){add(u,'video',v.videoWidth,v.videoHeight,(v.querySelector('source')||{}).type||'video/*')})});[].slice.call(document.querySelectorAll('audio')).forEach(function(a){var urls=[a.currentSrc,a.src];[].slice.call(a.querySelectorAll('source')).forEach(function(x){urls.push(x.src||x.getAttribute('src'))});urls.forEach(function(u){add(u,'audio',0,0,(a.querySelector('source')||{}).type||'audio/*')})});return JSON.stringify(out.slice(0,12))}catch(e){return '[]'}})()`;
const WEB_RESOLVE_LONG_PRESSED_IMAGE_SCRIPT = `(function(target){try{var norm=function(v){try{return new URL(v,document.baseURI).href}catch(e){return v||''}};var imgs=[].slice.call(document.images||[]);var img=imgs.find(function(i){var values=[i.currentSrc,i.src,i.getAttribute('src'),i.getAttribute('data-src'),i.getAttribute('data-original'),i.getAttribute('data-lazy-src'),i.getAttribute('data-zoom-image')];return values.some(function(v){return v&&norm(v)===norm(target)})});if(!img)return target;var c=[];var add=function(u,s){if(!u||/^data:|^blob:/i.test(u))return;var v=norm(u);if(/^https?:/i.test(v))c.push({url:v,score:Number(s)||0})};add(img.currentSrc,(img.naturalWidth||0)*(img.naturalHeight||0));add(img.src,0);['src','data-src'].forEach(function(k){add(img.getAttribute(k),0)});['data-original','data-lazy-src','data-zoom-image','data-full','data-full-src','data-large_image'].forEach(function(k){add(img.getAttribute(k),1000000000)});var sets=[img.getAttribute('srcset')||''];var p=img.closest('picture');if(p)p.querySelectorAll('source[srcset]').forEach(function(x){sets.push(x.getAttribute('srcset')||'')});sets.forEach(function(set){set.split(',').forEach(function(part){var b=part.trim().split(/\\s+/),d=b[1]||'',score=d.endsWith('w')?Math.pow(parseFloat(d),2):d.endsWith('x')?Math.pow(parseFloat(d),2)*(img.naturalWidth||1)*(img.naturalHeight||1):0;add(b[0],score)})});c.sort(function(x,y){return y.score-x.score});return c.length?c[0].url:target}catch(e){return target}})`;


function createEmptyTab(initialSource: BrowserSourceId = 'all'): BrowserTabState {
  const initialSnap: NavSnapshot = {
    source: initialSource,
    query: '',
    pageUrl: null,
    pageTitle: 'Trang chủ',
    videoId: null,
    compareMode: false,
  };
  return {
    id: `bt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: 'Tab mới',
    inputValue: '',
    query: '',
    source: initialSource,
    filters: { ...DEFAULT_BROWSER_FILTERS },
    pageUrl: null,
    pageTitle: 'Trang chủ',
    videoId: null,
    compareMode: false,
    loadingSearch: false,
    searchError: null,
    webStatus: 'idle',
    webResults: [],
    youtubeResults: [],
    navStack: [initialSnap],
    navIndex: 0,
    reloadNonce: 0,
  };
}

function isDirectWebViewSource(source: BrowserSourceId): boolean {
  return (
    // Web search is rendered as the real Google results page inside the native
    // Android WebView so users see the complete, live result list (not only the
    // limited set of AI-grounded links).
    source === 'web' ||
    source === 'shopee' ||
    source === 'lazada' ||
    source === 'tiktok' ||
    source === 'tiki' ||
    source === 'sendo' ||
    source.startsWith('custom:')
  );
}

export const AssistantMiniBrowser = forwardRef<
  AssistantMiniBrowserHandle,
  AssistantMiniBrowserProps
>(({ open, isTabActive = true, fullScreenMode = false, bottomNavHidden = false, disableBackHandler = false, onContentScroll, onContentSwipe, onFullScreenChange, onClose, onStatusToast }, ref) => {
  const [tabs, setTabs] = useState<BrowserTabState[]>(() => [createEmptyTab('all')]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [expanded, setExpanded] = useState(true);
  const [compactChrome, setCompactChrome] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showWebSettings, setShowWebSettings] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [browserFullScreen, setBrowserFullScreen] = useState(false);
  const [dismissedProductControlsQuery, setDismissedProductControlsQuery] = useState<string | null>(null);
  // A restored tab may contain an old product query. Marketplace controls are
  // enabled only by a fresh search action in this tab (typed or dispatched by AI).
  const [productControlsIntent, setProductControlsIntent] = useState<{ tabId: string; query: string } | null>(null);
  const edgeSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const exhaustedEdgeSwipeRef = useRef(false);
  useEffect(() => {
    onFullScreenChange?.(browserFullScreen);
    nativeSetEmbeddedBrowserFullscreen(browserFullScreen);
  }, [browserFullScreen, onFullScreenChange]);
  useEffect(() => () => nativeSetEmbeddedBrowserFullscreen(false), []);
  const [addressBarCollapsed, setAddressBarCollapsed] = useState(false);
  const [addressBarEditing, setAddressBarEditing] = useState(false);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const skipAddressFocusPrefillRef = useRef(false);
  const [desktopMode, setDesktopMode] = useState<boolean>(() => {
    try { return localStorage.getItem('vl_web_desktop_mode_v1') === 'true'; } catch { return false; }
  });
  const [adBlockEnabled, setAdBlockEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('vl_web_ad_block_enabled_v1') !== 'false'; } catch { return true; }
  });
  const [backgroundMediaEnabled, setBackgroundMediaEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('vl_web_background_media_enabled_v1') !== 'false'; } catch { return true; }
  });
  const [autoTranslateVi, setAutoTranslateVi] = useState(() => { try { return localStorage.getItem('web_auto_translate_vi') === 'true'; } catch { return false; } });
  const [translationSuggested, setTranslationSuggested] = useState(false);
  const [pageTranslated, setPageTranslated] = useState(false);
  const [readerMode, setReaderMode] = useState(false);
  const [readerText, setReaderText] = useState('');
  const [readerTitle, setReaderTitle] = useState('');
  const [readerPlaying, setReaderPlaying] = useState(false);
  const [readerSpeed, setReaderSpeed] = useState(1);
  const [readerPersona, setReaderPersona] = useState<VoicePersonaId>('gentle_girl');
  const [readerOptionsOpen, setReaderOptionsOpen] = useState(false);
  const readerPersonaRef = useRef<VoicePersonaId>('gentle_girl');
  readerPersonaRef.current = readerPersona;
  const pausedAutoTranslateTabsRef = useRef<Set<string>>(new Set());
  const lastFinishedUrlRef = useRef('');
  const readerChunksRef = useRef<string[]>([]);
  const readerIndexRef = useRef(0);
  const readerSessionRef = useRef(0);
  const readerRateRef = useRef(1);
  const startReaderAtRef = useRef<((index: number) => void) | null>(null);
  readerRateRef.current = readerSpeed;
  startReaderAtRef.current = (index: number) => {
    const chunks = readerChunksRef.current;
    if (index >= chunks.length) { setReaderPlaying(false); return; }
    const session = readerSessionRef.current;
    readerIndexRef.current = index;
    speakVietnamese(chunks[index], { enabled: true, interrupt: true, rate: readerRateRef.current, persona: readerPersonaRef.current, onEnd: () => {
      if (session !== readerSessionRef.current) return;
      readerIndexRef.current = index + 1;
      if (readerIndexRef.current < chunks.length) startReaderAtRef.current?.(readerIndexRef.current);
      else setReaderPlaying(false);
    }});
  };
  useEffect(() => {
    void nativeSetEmbeddedBrowserAdBlockEnabled(adBlockEnabled);
  }, [adBlockEnabled]);
  useEffect(() => {
    try { localStorage.setItem('vl_web_background_media_enabled_v1', String(backgroundMediaEnabled)); } catch { /* Optional local preference. */ }
    void nativeSetBrowserBackgroundMediaEnabled(backgroundMediaEnabled);
  }, [backgroundMediaEnabled]);
  const [savedPages, setSavedPages] = useState<Array<{ id: string; title: string; url: string }>>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('vl_web_saved_pages_v1') || '[]');
      return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.url === 'string' && /^https?:\/\//i.test(p.url)).slice(0, 100) : [];
    } catch { return []; }
  });
  // Browser Speed Dial shortcuts are independent from bookmarks and persist on this device.
  const [speedDialShortcuts, setSpeedDialShortcuts] = useState<Array<{ id: string; title: string; url: string }>>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('vl_web_speed_dial_v1') || '[]');
      return Array.isArray(parsed)
        ? parsed.filter((item) => item && typeof item.title === 'string' && typeof item.url === 'string' && /^https?:\/\//i.test(item.url)).slice(0, 24)
        : [];
    } catch { return []; }
  });
  const [speedDialFormOpen, setSpeedDialFormOpen] = useState(false);
  const [speedDialTitle, setSpeedDialTitle] = useState('');
  const [speedDialUrl, setSpeedDialUrl] = useState('');
  const [speedDialError, setSpeedDialError] = useState('');
  const persistSpeedDial = useCallback((next: Array<{ id: string; title: string; url: string }>) => {
    setSpeedDialShortcuts(next);
    try { localStorage.setItem('vl_web_speed_dial_v1', JSON.stringify(next)); } catch { /* Browser storage may be unavailable. */ }
  }, []);

  const [pendingDownloadUrl, setPendingDownloadUrl] = useState<string | null>(null);
  const [detectedMediaCandidates, setDetectedMediaCandidates] = useState<Array<{ url: string; kind: 'audio' | 'video'; width: number; height: number; mime: string; fileName: string; label: string }>>([]);
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [selectedWebText, setSelectedWebText] = useState<string | null>(null);
  const [history, setHistory] = useState<BrowserHistoryEntry[]>(() => loadBrowserHistory());
  const [visitHistory, setVisitHistory] = useState<BrowserHistoryEntry[]>([]);
  const displayedHistory = useMemo(() => [...history, ...visitHistory]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 500), [history, visitHistory]);
  useEffect(() => {
    void nativeSetEmbeddedBrowserDesktopMode(desktopMode);
  }, [desktopMode]);
  const [customSources, setCustomSources] = useState<CustomBrowserSource[]>(() =>
    loadCustomBrowserSources()
  );
  const [enabledBuiltinMarketplaces, setEnabledBuiltinMarketplaces] = useState<string[]>(() => {
    const available = BUILTIN_SOURCES.filter((source) => source.isEcommerce).map((source) => source.id);
    try {
      const raw = localStorage.getItem('vl_web_enabled_builtin_marketplaces_v1');
      if (!raw) return available;
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? available.filter((id) => parsed.includes(id))
        : available;
    } catch {
      return available;
    }
  });
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceTemplate, setNewSourceTemplate] = useState('');
  const [newSourceError, setNewSourceError] = useState<string | null>(null);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [voiceListening, setVoiceListening] = useState(false);
  const [nativeProgress, setNativeProgress] = useState(0);
  const [nativeCanGoBack, setNativeCanGoBack] = useState(false);
  const [nativeCanGoForward, setNativeCanGoForward] = useState(false);
  const [nativeAlert, setNativeAlert] = useState<WebViewAlertBanner | null>(null);
  const [iframeLoading, setIframeLoading] = useState(false);
  const [keyboardInputFocused, setKeyboardInputFocused] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const onContentScrollRef = useRef(onContentScroll);
  useEffect(() => {
    onContentScrollRef.current = onContentScroll;
  }, [onContentScroll]);
  const onContentSwipeRef = useRef(onContentSwipe);
  useEffect(() => {
    onContentSwipeRef.current = onContentSwipe;
  }, [onContentSwipe]);
  const voiceRecRef = useRef<BrowserSpeechRecLike | null>(null);
  const voiceStartInFlightRef = useRef(false);
  const voiceStartTokenRef = useRef(0);
  const voiceSuppressResultRef = useRef(false);
  const voiceStopFallbackTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const lastOpenedUrlKeyRef = useRef<string>('');
  const lastSyncedBoundsRef = useRef<string>('');
  const swipeStartYRef = useRef<number | null>(null);
  const useNativeWv = supportsNativeEmbeddedBrowser();
  const browserStateHydratedRef = useRef(false);

  // Android Room is authoritative. Existing localStorage data is imported only
  // when the corresponding Room record is absent, preserving current user data.
  useEffect(() => {
    let active = true;
    const parseArray = (raw: string): any[] => {
      try { const value = JSON.parse(raw); return Array.isArray(value) ? value : []; } catch { return []; }
    };
    const parseObject = (raw: string): Record<string, any> => {
      try {
        const value = JSON.parse(raw);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      } catch { return {}; }
    };
    const readLegacy = (key: string): string => {
      try { return localStorage.getItem(key) || ''; } catch { return ''; }
    };
    const loadNativeBrowserState = async () => {
      if (!useNativeWv) {
        browserStateHydratedRef.current = true;
        return;
      }
      const keys = ['history', 'bookmarks', 'custom_sources', 'settings', 'tabs', 'visits'] as const;
      const rows = await Promise.all(keys.map((key) => nativeGetBrowserState(key)));
      if (!active) return;

      const historyRow = rows[0];
      const legacyHistory = loadBrowserHistory();
      if (historyRow.found) {
        setHistory(parseArray(historyRow.payloadJson) as BrowserHistoryEntry[]);
      } else if (legacyHistory.length) {
        void nativeSaveBrowserState('history', legacyHistory);
      }

      const bookmarksRow = rows[1];
      const legacyBookmarks = parseArray(readLegacy('vl_web_saved_pages_v1'));
      if (bookmarksRow.found) {
        setSavedPages(parseArray(bookmarksRow.payloadJson)
          .filter((item) => item && typeof item.url === 'string' && /^https?:\/\//i.test(item.url))
          .slice(0, 100));
      } else if (legacyBookmarks.length) {
        void nativeSyncBrowserBookmarks(legacyBookmarks);
      }

      const customRow = rows[2];
      if (customRow.found) {
        const saved = parseArray(customRow.payloadJson) as CustomBrowserSource[];
        const defaults = loadCustomBrowserSources();
        const savedById = new Map(saved.map((source) => [source.id, source]));
        const defaultIds = new Set(defaults.map((source) => source.id));
        setCustomSources([
          ...defaults.map((source) => savedById.get(source.id) || source),
          ...saved.filter((source) => !defaultIds.has(source.id)),
        ]);
      } else {
        void nativeSyncBrowserCustomSources(loadCustomBrowserSources());
      }

      const settingsRow = rows[3];
      if (settingsRow.found) {
        const settings = parseObject(settingsRow.payloadJson);
        if (typeof settings.desktopMode === 'boolean') setDesktopMode(settings.desktopMode);
        if (typeof settings.adBlockEnabled === 'boolean') setAdBlockEnabled(settings.adBlockEnabled);
        if (typeof settings.autoTranslateVi === 'boolean') setAutoTranslateVi(settings.autoTranslateVi);
        if (Array.isArray(settings.enabledBuiltinMarketplaces)) {
          setEnabledBuiltinMarketplaces(settings.enabledBuiltinMarketplaces.filter((id: unknown) => typeof id === 'string'));
        }
      } else {
        const allMarketplaces = BUILTIN_SOURCES.filter((source) => source.isEcommerce).map((source) => source.id);
        const legacyEnabled = parseArray(readLegacy('vl_web_enabled_builtin_marketplaces_v1'));
        void nativeSaveBrowserState('settings', {
          desktopMode: readLegacy('vl_web_desktop_mode_v1') === 'true',
          adBlockEnabled: readLegacy('vl_web_ad_block_enabled_v1') !== 'false',
          autoTranslateVi: readLegacy('web_auto_translate_vi') === 'true',
          enabledBuiltinMarketplaces: legacyEnabled.length
            ? allMarketplaces.filter((id) => legacyEnabled.includes(id))
            : allMarketplaces,
        });
      }

      const visitsRow = rows[5];
      if (visitsRow.found) setVisitHistory(parseArray(visitsRow.payloadJson) as BrowserHistoryEntry[]);

      const tabsRow = rows[4];
      if (tabsRow.found) {
        const saved = parseObject(tabsRow.payloadJson);
        const validTabs = Array.isArray(saved.tabs)
          ? saved.tabs.filter((tab: any) => tab && typeof tab.id === 'string' && Array.isArray(tab.navStack)).slice(0, MAX_OPEN_TABS)
          : [];
        if (validTabs.length) {
          setTabs(validTabs.map((tab: any) => ({
            ...createEmptyTab('all'),
            ...tab,
            loadingSearch: false,
            searchError: null,
          })));
          if (typeof saved.activeTabId === 'string' && validTabs.some((tab: any) => tab.id === saved.activeTabId)) {
            setActiveTabId(saved.activeTabId);
          } else {
            setActiveTabId(validTabs[0].id);
          }
        }
      }

      browserStateHydratedRef.current = true;
    };
    void loadNativeBrowserState();
    return () => { active = false; };
  }, [useNativeWv]);

  useEffect(() => {
    if (!showHistory || !useNativeWv) return;
    let active = true;
    void nativeGetBrowserState('visits').then((row) => {
      if (!active || !row.found) return;
      try {
        const parsed = JSON.parse(row.payloadJson);
        if (Array.isArray(parsed)) setVisitHistory(parsed as BrowserHistoryEntry[]);
      } catch { /* Keep the last valid visit list. */ }
    });
    return () => { active = false; };
  }, [showHistory, useNativeWv]);

  useEffect(() => {
    if (!useNativeWv || !browserStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void nativeSaveBrowserState('history', history.slice(0, 500));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [history, useNativeWv]);

  useEffect(() => {
    if (!useNativeWv || !browserStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void nativeSyncBrowserBookmarks(savedPages.slice(0, 100));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [savedPages, useNativeWv]);

  useEffect(() => {
    if (!useNativeWv || !browserStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void nativeSyncBrowserCustomSources(customSources);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [customSources, useNativeWv]);

  useEffect(() => {
    if (!useNativeWv || !browserStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      const persistedTabs = tabs.slice(0, MAX_OPEN_TABS).map((tab) => ({
        ...tab,
        loadingSearch: false,
        searchError: null,
      }));
      void nativeSyncBrowserTabs(activeTabId, persistedTabs);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [tabs, activeTabId, useNativeWv]);

  useEffect(() => {
    if (!useNativeWv || !browserStateHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void nativeSaveBrowserState('settings', {
        desktopMode,
        adBlockEnabled,
        autoTranslateVi,
        enabledBuiltinMarketplaces,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [desktopMode, adBlockEnabled, autoTranslateVi, enabledBuiltinMarketplaces, useNativeWv]);

  // Hide browser actions while an editable field owns focus. The parent
  // bottomNavHidden flag is driven by Android/WebView IME viewport resizing;
  // it also clears this transient focus state when the keyboard is dismissed.
  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (isEditable(event.target)) setKeyboardInputFocused(true);
    };
    const handleFocusOut = () => {
      window.setTimeout(() => {
        if (!isEditable(document.activeElement)) setKeyboardInputFocused(false);
      }, 0);
    };
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
    };
  }, []);

  useEffect(() => {
    if (!bottomNavHidden) setKeyboardInputFocused(false);
  }, [bottomNavHidden]);
  const hideBottomActions = bottomNavHidden || keyboardInputFocused;

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const customSourcesRef = useRef(customSources);
  customSourcesRef.current = customSources;
  const openRef = useRef(open);
  openRef.current = open;
  const translationRunRef = useRef(0);

  const notifyTranslation = useCallback((message: string, severity: 'info' | 'success' | 'warning' = 'info') => {
    showFloatingToast({ severity, message, durationMs: 3200 });
  }, []);

  const updateTab = useCallback(
    (tabId: string, updater: (prev: BrowserTabState) => BrowserTabState) => {
      setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
    },
    []
  );

  const runPageTranslation = useCallback(async (tabId: string, expectedUrl: string): Promise<boolean> => {
    if (!useNativeWv) {
      notifyTranslation('Bản xem trước không hỗ trợ dịch trực tiếp; hãy mở trang trong APK.', 'warning');
      return false;
    }
    if (!isOnline) {
      notifyTranslation('Mất mạng — chưa thể dịch trang.', 'warning');
      return false;
    }
    const runId = ++translationRunRef.current;
    const isCurrentPage = () => {
      const current = activeTabRef.current;
      return translationRunRef.current === runId && current?.id === tabId && current?.pageUrl === expectedUrl;
    };
    notifyTranslation('Đang dịch trang sang tiếng Việt…');
    const result = await nativeTranslateEmbeddedBrowserPage(expectedUrl);
    if (!isCurrentPage()) return false;
    if (result.ok) {
      setPageTranslated(true);
      setTranslationSuggested(false);
      pausedAutoTranslateTabsRef.current.delete(tabId);
      notifyTranslation(result.message || 'Đã dịch nội dung trang sang tiếng Việt.', 'success');
      return true;
    }
    setPageTranslated(false);
    notifyTranslation(result.message || 'Trang không thể dịch hoặc không có nội dung phù hợp.', 'warning');
    return false;
  }, [isOnline, notifyTranslation, useNativeWv]);

  // Verify real Internet reachability during Wi-Fi/4G/5G handover.
  // HONOR may omit or delay browser online/offline events, so keep a lightweight
  // foreground poll and reload the current WebView once connectivity is restored.
  const networkWasOfflineRef = useRef(false);
  useEffect(() => {
    if (!open || !isTabActive) return;
    let mounted = true;
    let checking = false;

    const verifyNetwork = async () => {
      if (checking || !mounted || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const online = await isNetworkConnected();
        if (!mounted) return;
        const wasOffline = networkWasOfflineRef.current;
        if (!online) {
          if (!wasOffline) {
            networkWasOfflineRef.current = true;
            setIsOnline(false);
            if (useNativeWv) {
              lastSyncedBoundsRef.current = '';
              nativeSetEmbeddedBrowserBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
            }
            if (autoTranslateVi || pageTranslated) {
              translationRunRef.current++;
              nativeCancelEmbeddedBrowserTranslation();
              setPageTranslated(false);
              setTranslationSuggested(false);
              notifyTranslation('Mất mạng — đã dừng dịch trang.', 'warning');
            }
          }
          return;
        }

        setIsOnline(true);
        if (wasOffline) {
          networkWasOfflineRef.current = false;
          if (useNativeWv && activeTabRef.current?.pageUrl) {
            lastSyncedBoundsRef.current = '';
            // Let React restore the WebView viewport before reloading its page.
            window.setTimeout(() => {
              if (mounted && document.visibilityState !== 'hidden') {
                nativeReloadEmbeddedBrowser();
              }
            }, 350);
          }
        }
      } finally {
        checking = false;
      }
    };

    void verifyNetwork();
    const interval = window.setInterval(() => { void verifyNetwork(); }, 3000);
    const handleNetworkChange = () => { void verifyNetwork(); };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void verifyNetwork();
    };
    window.addEventListener('online', handleNetworkChange);
    window.addEventListener('offline', handleNetworkChange);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener('online', handleNetworkChange);
      window.removeEventListener('offline', handleNetworkChange);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [open, isTabActive, useNativeWv, autoTranslateVi, pageTranslated, notifyTranslation]);

  // Listen to native Android EmbeddedBrowserManager events
  useEffect(() => {
    if (!useNativeWv) return;
    const bridge = getBridge();
    if (!bridge?.addListener) return;
    let handle: { remove: () => Promise<void> } | null = null;
    bridge
      .addListener('embeddedBrowserEvent', async (payload: EmbeddedBrowserEventPayload) => {
        if (!payload?.event) return;
        // The official YouTube page enters native HTML5 fullscreen through
        // WebChromeClient.onShowCustomView, not the browser menu toggle.
        // Mirror those native lifecycle events into the app shell so the 7-tab
        // bar and app-level swipe gestures cannot overlap the video surface.
        if (payload.event === 'fullscreen_enter') {
          setBrowserFullScreen(true);
          return;
        }
        if (payload.event === 'fullscreen_exit') {
          setBrowserFullScreen(false);
          return;
        }
        if (payload.event === 'download_started') {
          showFloatingToast({
            severity: 'success',
            title: 'Đang tải xuống',
            message: payload.title || payload.description || 'Đã đưa tệp vào hàng đợi tải.',
          });
          return;
        }
        if (payload.event === 'download_error') {
          showFloatingToast({
            severity: 'warning',
            title: 'Không tải được',
            message: payload.description || 'Trang không cung cấp tệp tải trực tiếp.',
          });
          return;
        }
        if (payload.event === 'text_long_press') {
          const selected = typeof payload.selectedText === 'string' ? payload.selectedText.trim().slice(0, 500) : '';
          if (selected) setSelectedWebText(selected);
          return;
        }
        if (payload.event === 'image_long_press') {
          const imageUrl = typeof payload.url === 'string' ? payload.url : '';
          if (imageUrl) {
            setPendingImageUrl(imageUrl);
            const bestUrl = await nativeEvaluateEmbeddedBrowserJavaScript(`(${WEB_RESOLVE_LONG_PRESSED_IMAGE_SCRIPT})(${JSON.stringify(imageUrl)})`);
            if (bestUrl && (bestUrl.startsWith('https://') || bestUrl.startsWith('http://'))) setPendingImageUrl(bestUrl);
          }
          return;
        }
        if (payload.event === 'browser_edge_back') {
          window.dispatchEvent(new Event('vl-native-browser-edge-back'));
          return;
        }
        if (payload.event === 'browser_vertical_swipe' && (payload.direction === 'up' || payload.direction === 'down')) {
          onContentSwipeRef.current?.(payload.direction);
          return;
        }
        if (payload.event === 'tab_swipe' && (payload.direction === 'next' || payload.direction === 'previous')) {
          window.dispatchEvent(new CustomEvent('vl-native-web-tab-swipe', { detail: { direction: payload.direction } }));
          return;
        }
        setNativeCanGoBack(Boolean(payload.canGoBack));
        setNativeCanGoForward(Boolean(payload.canGoForward));
        if (typeof payload.progress === 'number') {
          setNativeProgress(payload.progress);
        }
        const curTab = activeTabRef.current;
        const browserSearchQuery = payload.url ? extractBrowserSearchQueryFromUrl(payload.url) : null;
        if (payload.event === 'started') {
          if (payload.url && payload.url !== lastFinishedUrlRef.current) {
            pausedAutoTranslateTabsRef.current.delete(curTab?.id || '');
            setPageTranslated(false);
            setTranslationSuggested(false);
            lastFinishedUrlRef.current = payload.url;
          }
          setNativeAlert(null);
          if (payload.url && curTab) {
            updateTab(curTab.id, (prev) => ({
              ...prev,
              pageUrl: payload.url || prev.pageUrl,
              inputValue: payload.url || prev.inputValue,
              ...(browserSearchQuery !== null ? { query: browserSearchQuery } : {}),
            }));
          }
        } else if (payload.event === 'finished' || payload.event === 'title') {
          if (payload.event === 'finished' && curTab && payload.url) {
            window.setTimeout(async () => {
              const current = activeTabRef.current;
              if (!current || current.id !== curTab.id || current.pageUrl !== payload.url) return;
              const foreign = await nativeEvaluateEmbeddedBrowserJavaScript(WEB_TRANSLATE_DETECT_SCRIPT);
              const needsTranslation = foreign === 'true';
              if (!needsTranslation) {
                setTranslationSuggested(false);
                return;
              }
              setTranslationSuggested(!pageTranslated);
              if (autoTranslateVi && !pausedAutoTranslateTabsRef.current.has(curTab.id)) {
                await runPageTranslation(curTab.id, payload.url);
              }
            }, 700);
          }
          if (curTab && (payload.url || payload.title)) {
            updateTab(curTab.id, (prev) => ({
              ...prev,
              pageUrl: payload.url || prev.pageUrl,
              pageTitle: payload.title || prev.pageTitle,
              label:
                (payload.title || prev.query || extractDomainFromUrl(payload.url || '')).slice(
                  0,
                  22
                ) || prev.label,
            }));
          }
        } else if (payload.event === 'scroll') {
          onContentScrollRef.current?.();
        } else if (payload.event === 'ssl_error' || payload.event === 'error') {
          translationRunRef.current++;
          setPageTranslated(false);
          setTranslationSuggested(false);
          if (autoTranslateVi || pageTranslated) {
            notifyTranslation('Trang gặp lỗi — đã dừng dịch.', 'warning');
          }
          setNativeAlert({
            kind: payload.event,
            message:
              payload.description ||
              (payload.event === 'ssl_error'
                ? 'Chứng chỉ bảo mật HTTPS không hợp lệ. Đã chặn tải để bảo vệ an toàn.'
                : 'Không thể tải trang web trong trình duyệt nội bộ.'),
            url: payload.url || curTab?.pageUrl || '',
            packageHint: payload.packageHint,
            fatal: true,
          });
        } else if (
          payload.event === 'blocked_or_captcha' ||
          payload.event === 'login_required' ||
          payload.event === 'app_link'
        ) {
          setNativeAlert({
            kind: payload.event,
            message:
              payload.description ||
              'Nền tảng yêu cầu xác minh hoặc mở bằng ứng dụng chính thức.',
            url: payload.url || curTab?.pageUrl || '',
            packageHint: payload.packageHint,
            fatal: false,
          });
        }
      })
      .then((h) => {
        handle = h;
      })
      .catch(() => {});
    return () => {
      void handle?.remove().catch(() => {});
    };
  }, [useNativeWv, updateTab, autoTranslateVi, pageTranslated, runPageTranslation, notifyTranslation]);

  // A tab or URL change invalidates pending translation work from the previous page.
  useEffect(() => {
    translationRunRef.current++;
    nativeCancelEmbeddedBrowserTranslation();
    setPageTranslated(false);
    setTranslationSuggested(false);
    lastFinishedUrlRef.current = activeTab?.pageUrl || '';
  }, [activeTab?.id, activeTab?.pageUrl]);

  // Fetch real grounded web links and YouTube videos via backend proxy
  const fetchLiveAggregatedResults = useCallback(
    async (
      tabId: string,
      query: string,
      source: BrowserSourceId,
      filters: BrowserSearchFilters
    ) => {
      const cleanQ = query.trim();
      if (!cleanQ) return;
      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;

      updateTab(tabId, (prev) => ({
        ...prev,
        loadingSearch: true,
        searchError: null,
      }));

      const apiSource = source === 'youtube' ? 'youtube' : source === 'web' ? 'web' : 'all';
      const filterSuffix = describeActiveFilters(filters).join(' ');
      const normalizedNewsQuery = cleanQ.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const isNewsQuery = /\b(tin tuc|ban tin|thoi su|tin moi|tin nong|diem tin|bao chi|doc bao|news|24h qua)\b/.test(normalizedNewsQuery);
      const openDirectSearchInNativeBrowser = (reason: string): boolean => {
        if (!useNativeWv) return false;
        const directSource: BrowserSourceId = apiSource === 'youtube' ? 'youtube' : 'web';
        const directUrl = apiSource === 'youtube'
          ? `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}`
          : isNewsQuery
            ? `https://news.google.com/search?q=${encodeURIComponent(cleanQ)}&hl=vi&gl=VN&ceid=VN%3Avi`
            : `https://www.google.com/search?q=${encodeURIComponent(cleanQ)}&hl=vi&gl=VN`;
        const directTitle = apiSource === 'youtube'
          ? `YouTube: ${cleanQ}`
          : isNewsQuery ? `Google Tin tức: ${cleanQ}` : `Google: ${cleanQ}`;
        updateTab(tabId, (prev) => {
          const snap: NavSnapshot = {
            source: directSource,
            query: cleanQ,
            pageUrl: directUrl,
            pageTitle: directTitle,
            videoId: null,
            compareMode: false,
          };
          const sliced = prev.navStack.slice(0, prev.navIndex + 1);
          const nextStack = [...sliced, snap].slice(-25);
          return {
            ...prev,
            ...snap,
            inputValue: directUrl,
            label: directTitle.slice(0, 22),
            reloadNonce: prev.reloadNonce + 1,
            loadingSearch: false,
            searchError: null,
            webStatus: 'live',
            webSummary: undefined,
            webNotice: `Đang mở kết quả tìm kiếm trực tiếp từ ${apiSource === 'youtube' ? 'YouTube' : isNewsQuery ? 'Google Tin tức' : 'Google'}. ${reason}`,
            webResults: [],
            navStack: nextStack,
            navIndex: nextStack.length - 1,
          };
        });
        setCompactChrome(true);
        setIframeLoading(false);
        return true;
      };
      // APK has no embedded Express server. Without an explicitly configured
      // remote API base URL, relative /api requests can never reach server.ts.
      // Route directly to the real public search page without first trusting a
      // WebView connectivity probe that may be stale during Wi-Fi/5G handover.
      if (useNativeWv && !getApiBaseUrl()) {
        openDirectSearchInNativeBrowser('Máy chủ tra cứu riêng chưa được cấu hình trong APK.');
        return;
      }
      const networkAvailable = await isNetworkConnected();
      setIsOnline(networkAvailable);

      const effectiveQ =
        apiSource === 'youtube' ? cleanQ : [cleanQ, filterSuffix].filter(Boolean).join(' ').trim();

      const isShoppingLookup = /\b(mua|giá|gia|giá bán|gia ban|shop|shopee|lazada|tiki|sendo|tiktok shop|đặt mua|dat mua|máy|máy móc|thiết bị|phụ tùng|sản phẩm|san pham|điện thoại|laptop|giày|túi|ba lô|balo)\b/i.test(cleanQ);
      const canUseProductFallback = apiSource !== 'youtube' && (source !== 'web') && isShoppingLookup;
      let requestTimedOut = false;
      const requestTimeoutId = window.setTimeout(() => {
        requestTimedOut = true;
        ctrl.abort();
      }, 12000);
      const runKeylessPublicFallback = async (): Promise<boolean> => {
        // Never replace a general Web/news lookup with unrelated product listings.
        if (!canUseProductFallback || ctrl.signal.aborted) return false;
        try {
          const prodRes = await lookupProductsPublic(effectiveQ, {
            minPrice: filters.minPrice,
            maxPrice: filters.maxPrice,
          });
          if (ctrl.signal.aborted) return true;
          const mappedWeb: RealWebSearchResult[] = [
            ...prodRes.items.map((it) => ({
              title: it.priceText ? `${it.title} — ${it.priceText}` : it.title,
              url: it.url,
              snippet: `${it.source}${it.priceText ? ` · Giá ${it.priceText}` : ''}`,
              domain: extractDomainFromUrl(it.url),
            })),
            ...(prodRes.items.length === 0
              ? prodRes.fallbackLinks.slice(0, 4).map((lnk) => ({
                  title: lnk.store,
                  url: lnk.url,
                  snippet: 'Mở trang tìm kiếm công khai',
                  domain: extractDomainFromUrl(lnk.url),
                }))
              : []),
          ];
          const nativeFilteredWeb = useNativeWv
            ? await nativeFilterBrowserResults(mappedWeb, filters)
            : mappedWeb;
          updateTab(tabId, (prev) => ({
            ...prev,
            loadingSearch: false,
            searchError: null,
            webStatus: nativeFilteredWeb.length > 0 ? 'live' : 'unavailable',
            webSummary: prodRes.ttsSummary,
            webNotice:
              prodRes.items.length > 0
                ? 'Đã tra cứu trực tiếp từ nguồn thương mại công khai (không cần API key).'
                : 'Chưa trích xuất được danh sách trực tiếp — anh mở nhanh từng sàn bên dưới.',
            webResults: nativeFilteredWeb,
          }));
          if (pendingAutoSpeakQueryRef.current) {
            const targetQ = pendingAutoSpeakQueryRef.current;
            pendingAutoSpeakQueryRef.current = null;
            speakVietnamese(
              prodRes.ttsSummary ||
                `Đã mở tìm kiếm công khai cho ${targetQ}. Anh chọn sàn phù hợp bên dưới nhé.`,
              { enabled: true, interrupt: true }
            );
          }
          return true;
        } catch {
          return false;
        }
      };

      try {
        const endpoint = resolveApiUrl(
          `/api/browser/search?q=${encodeURIComponent(effectiveQ)}&source=${encodeURIComponent(
            apiSource
          )}`
        );
        let data: BrowserSearchApiResponse;
        if (useNativeWv) {
          // APK requests go through HttpURLConnection in Native Android; React
          // receives JSON only and continues rendering the existing result UI.
          const nativeResponse = await nativeFetchPublicWebUrl(endpoint, 12000);
          if (ctrl.signal.aborted) return;
          if (nativeResponse.ok && nativeResponse.body) {
            data = JSON.parse(nativeResponse.body) as BrowserSearchApiResponse;
          } else {
            // Keep the existing web transport as a recovery path if Android's
            // native HTTP stack cannot reach a particular configured endpoint.
            const fallbackResponse = await fetch(endpoint, { signal: ctrl.signal });
            if (!fallbackResponse.ok) throw new Error(nativeResponse.error || `HTTP ${nativeResponse.status}`);
            data = (await fallbackResponse.json()) as BrowserSearchApiResponse;
          }
        } else {
          const resp = await fetch(endpoint, { signal: ctrl.signal });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          data = (await resp.json()) as BrowserSearchApiResponse;
        }
        window.clearTimeout(requestTimeoutId);
        if (ctrl.signal.aborted) return;

        if (useNativeWv && apiSource !== 'youtube' && Array.isArray(data.webResults)) {
          data.webResults = await nativeFilterBrowserResults(data.webResults, filters);
        }

        const needsPublicFallback =
          canUseProductFallback &&
          (data.webStatus === 'no_api_key' ||
            data.webStatus === 'unavailable' ||
            (data.webResults || []).length === 0);

        if (needsPublicFallback) {
          const handled = await runKeylessPublicFallback();
          if (handled) {
            if (apiSource !== 'web' && (data.youtubeResults || []).length > 0) {
              updateTab(tabId, (prev) => ({
                ...prev,
                youtubeResults: data.youtubeResults || prev.youtubeResults,
              }));
            }
            return;
          }
        }

        if (
          apiSource !== 'youtube' &&
          useNativeWv &&
          (data.webStatus === 'no_api_key' || data.webStatus === 'unavailable') &&
          !(data.webResults || []).length
        ) {
          openDirectSearchInNativeBrowser(data.notice || 'Máy chủ tra cứu chưa trả kết quả.');
          return;
        }

        updateTab(tabId, (prev) => ({
          ...prev,
          loadingSearch: false,
          searchError: null,
          webStatus:
            apiSource === 'youtube'
              ? prev.webStatus
              : data.webStatus || 'unavailable',
          webSummary: apiSource === 'youtube' ? prev.webSummary : data.webSummary,
          webNotice: apiSource === 'youtube' ? prev.webNotice : data.notice,
          webResults: apiSource === 'youtube' ? prev.webResults : data.webResults || [],
          youtubeResults:
            apiSource === 'web' ? prev.youtubeResults : data.youtubeResults || [],
        }));
        if (pendingAutoSpeakQueryRef.current && apiSource !== 'youtube') {
          const targetQ = pendingAutoSpeakQueryRef.current;
          pendingAutoSpeakQueryRef.current = null;
          if (data.webSummary?.trim()) {
            const firstDomain = data.webResults?.[0]?.domain;
            const attribution = firstDomain ? ` Theo nguồn ${firstDomain}.` : '';
            speakVietnamese(`Kết quả tra cứu cho ${targetQ}: ${data.webSummary.trim()}${attribution}`, {
              enabled: true,
              interrupt: true,
            });
          } else {
            speakVietnamese(
              `Em chưa lấy được bản tóm tắt trực tuyến cho ${targetQ}. Anh bấm nút Mở trang Google bên dưới để xem trực tiếp nhé.`,
              { enabled: true, interrupt: true }
            );
          }
        }
      } catch (err) {
        window.clearTimeout(requestTimeoutId);
        // A newer search explicitly aborting this request should stay silent;
        // a 12-second timeout is a real backend failure and must trigger fallback.
        if (ctrl.signal.aborted && !requestTimedOut) return;
        const isAbort = !requestTimedOut && err instanceof Error && err.name === 'AbortError';
        if (!isAbort && canUseProductFallback) {
          const handled = await runKeylessPublicFallback();
          if (handled) return;
        }
        if (!isAbort && openDirectSearchInNativeBrowser('Không truy cập được máy chủ tra cứu riêng; đang dùng trang tìm kiếm công khai.')) {
          return;
        }
        updateTab(tabId, (prev) => ({
          ...prev,
          loadingSearch: false,
          searchError: isAbort
            ? null
            : 'Chưa kết nối được máy chủ tìm kiếm trực tuyến. Bạn vẫn có thể mở trực tiếp trang tìm kiếm công khai của từng nền tảng bên dưới.',
        }));
      }
    },
    [updateTab, useNativeWv]
  );

  const pushSnapshot = useCallback(
    (tab: BrowserTabState, snap: NavSnapshot): { navStack: NavSnapshot[]; navIndex: number } => {
      const sliced = tab.navStack.slice(0, tab.navIndex + 1);
      const last = sliced[sliced.length - 1];
      if (
        last &&
        last.source === snap.source &&
        last.query === snap.query &&
        last.pageUrl === snap.pageUrl &&
        last.videoId === snap.videoId &&
        last.compareMode === snap.compareMode
      ) {
        return { navStack: sliced, navIndex: sliced.length - 1 };
      }
      const nextStack = [...sliced, snap].slice(-25);
      return { navStack: nextStack, navIndex: nextStack.length - 1 };
    },
    []
  );

  const pendingAutoSpeakQueryRef = useRef<string | null>(null);

  const runSearch = useCallback(
    (
      rawInput: string,
      opts?: {
        source?: BrowserSourceId;
        filters?: Partial<BrowserSearchFilters>;
        tabId?: string;
        compareMode?: boolean;
        autoSpeak?: boolean;
      }
    ) => {
      const tab =
        (opts?.tabId ? tabsRef.current.find((t) => t.id === opts.tabId) : activeTabRef.current) ||
        tabsRef.current[0];
      if (!tab) return;
      const trimmed = rawInput.trim();
      if (!opts?.autoSpeak) pendingAutoSpeakQueryRef.current = null;
      setShowHistory(false);
      setNativeAlert(null);

      // Direct URL navigation. Offer a download action for pasted links, but the
      // native downloader will only accept an actual direct media file URL.
      const directUrl = looksLikeDirectUrl(trimmed);
      if (directUrl) {
        setProductControlsIntent(null);
        setPendingDownloadUrl(directUrl);
        const ytId = extractYouTubeVideoId(directUrl);
        const domain = extractDomainFromUrl(directUrl);
        const snap: NavSnapshot = {
          source: ytId ? 'youtube' : tab.source === 'more' ? 'web' : tab.source,
          query: tab.query,
          pageUrl: ytId ? null : directUrl,
          pageTitle: domain,
          videoId: ytId,
          compareMode: false,
        };
        const nav = pushSnapshot(tab, snap);
        updateTab(tab.id, (prev) => ({
          ...prev,
          ...snap,
          inputValue: directUrl,
          label: domain.slice(0, 22),
          reloadNonce: prev.reloadNonce + 1,
          ...nav,
        }));
        if (!ytId) setCompactChrome(true);
        setIframeLoading(!ytId && !useNativeWv && !isKnownIframeBlockedUrl(directUrl));
        setHistory((prev) =>
          appendBrowserHistory(prev, {
            query: domain,
            source: snap.source,
            url: directUrl,
            title: domain,
          })
        );
        return;
      }

      // This is deliberately transient: a saved/restored query must never
      // reveal marketplace controls until the user or Assistant starts a new search.
      setDismissedProductControlsQuery(null);
      setProductControlsIntent(isProductSearchIntent(trimmed) ? { tabId: tab.id, query: trimmed } : null);

      const defaultRoutedSource: BrowserSourceId =
        tab.source === 'more' || tab.source === 'all'
          ? isInformationalWebQuery(trimmed)
            ? 'web'
            : 'all'
          : tab.source;
      const nextSource =
        opts?.source !== undefined ? opts.source : defaultRoutedSource;
      pendingAutoSpeakQueryRef.current = opts?.autoSpeak && trimmed ? trimmed : null;
      const nextFilters: BrowserSearchFilters = {
        ...tab.filters,
        ...(opts?.filters || {}),
      };
      const effectiveQuery = trimmed;

      // Auto-enable custom source tab if AI/user targets it
      if (nextSource.startsWith('custom:')) {
        setCustomSources((prev) => {
          const target = prev.find((c) => c.id === nextSource);
          if (!target || target.enabled) return prev;
          const updated = prev.map((c) => (c.id === nextSource ? { ...c, enabled: true } : c));
          saveCustomBrowserSources(updated);
          return updated;
        });
      }

      const openAsDirectPage = isDirectWebViewSource(nextSource) && effectiveQuery.length > 0;
      const targetUrl = openAsDirectPage
        ? buildPlatformSearchUrl(nextSource, effectiveQuery, nextFilters, customSourcesRef.current)
        : null;
      if (nextSource === 'tiktok' || (targetUrl && /tiktok\.com|youtube\.com|youtu\.be/i.test(targetUrl))) {
        pauseMusicForExternalWebMedia();
      }
      const sourceLabel = getSourceLabel(nextSource, customSourcesRef.current);

      const snap: NavSnapshot = {
        source: nextSource,
        query: effectiveQuery,
        pageUrl: targetUrl,
        pageTitle: effectiveQuery ? `${effectiveQuery} · ${sourceLabel}` : sourceLabel,
        videoId: null,
        compareMode: Boolean(opts?.compareMode && nextSource === 'all'),
      };
      const nav = pushSnapshot(tab, snap);

      updateTab(tab.id, (prev) => ({
        ...prev,
        ...snap,
        // The Zalo source is a one-shot Google site: search. Return subsequent
        // address-bar searches to ordinary Web so its site:zalo.me operator
        // cannot silently carry over to unrelated queries such as YouTube.
        source: nextSource === 'custom:zalo' ? 'web' : nextSource,
        inputValue: effectiveQuery,
        filters: nextFilters,
        label: (effectiveQuery || sourceLabel).slice(0, 22),
        reloadNonce: prev.reloadNonce + 1,
        ...nav,
      }));
      if (targetUrl) setCompactChrome(true);

      if (effectiveQuery) {
        setHistory((prev) =>
          appendBrowserHistory(prev, {
            query: effectiveQuery,
            source: nextSource,
            url: targetUrl || undefined,
            title: `${effectiveQuery} (${sourceLabel})`,
          })
        );
        if (nextSource === 'all' || nextSource === 'web' || nextSource === 'youtube') {
          void fetchLiveAggregatedResults(tab.id, effectiveQuery, nextSource, nextFilters);
        }
      }
    },
    [fetchLiveAggregatedResults, pushSnapshot, updateTab, useNativeWv]
  );

  const openPageInternally = useCallback(
    (rawUrl: string, title?: string, sourceHint?: BrowserSourceId) => {
      const safe = sanitizeHttpUrl(rawUrl);
      if (!safe) {
        showFloatingToast({
          severity: 'warning',
          title: 'Liên kết không hợp lệ',
          message: 'Trình duyệt nội bộ chỉ cho phép mở địa chỉ HTTPS hoặc HTTP an toàn.',
        });
        return;
      }
      const tab = activeTabRef.current;
      if (!tab) return;
      setShowHistory(false);
      setNativeAlert(null);

      const ytId = extractYouTubeVideoId(safe);
      if (ytId || /tiktok\.com|youtube\.com|youtu\.be|facebook\.com\/(watch|reel)/i.test(safe)) {
        pauseMusicForExternalWebMedia();
      }
      const domain = extractDomainFromUrl(safe);
      const label = (title || domain).trim();
      const snap: NavSnapshot = {
        source: sourceHint || (ytId ? 'youtube' : tab.source === 'more' ? 'web' : tab.source),
        query: tab.query,
        pageUrl: ytId ? null : safe,
        pageTitle: label,
        videoId: ytId,
        compareMode: false,
      };
      const nav = pushSnapshot(tab, snap);
      updateTab(tab.id, (prev) => ({
        ...prev,
        ...snap,
        inputValue: safe,
        label: label.slice(0, 22),
        reloadNonce: prev.reloadNonce + 1,
        ...nav,
      }));
      if (!ytId) setCompactChrome(true);
      setIframeLoading(!ytId && !useNativeWv && !isKnownIframeBlockedUrl(safe));
    },
    [pushSnapshot, updateTab, useNativeWv]
  );

  const handleSelectSource = useCallback(
    (source: BrowserSourceId) => {
      const tab = activeTabRef.current;
      if (!tab) return;
      setShowHistory(false);
      setNativeAlert(null);

      if (source === 'more') {
        setCompactChrome(false);
        const snap: NavSnapshot = {
          source: 'more',
          query: tab.query,
          pageUrl: null,
          pageTitle: 'Mở rộng nguồn tìm kiếm',
          videoId: null,
          compareMode: false,
        };
        const nav = pushSnapshot(tab, snap);
        updateTab(tab.id, (prev) => ({ ...prev, ...snap, ...nav }));
        return;
      }

      const q = tab.query.trim();
      if (!q) {
        setCompactChrome(false);
        const snap: NavSnapshot = {
          source,
          query: '',
          pageUrl: null,
          pageTitle: getSourceLabel(source, customSourcesRef.current),
          videoId: null,
          compareMode: false,
        };
        const nav = pushSnapshot(tab, snap);
        updateTab(tab.id, (prev) => ({
          ...prev,
          ...snap,
          label: getSourceLabel(source, customSourcesRef.current),
          ...nav,
        }));
        return;
      }

      if (isDirectWebViewSource(source)) {
        const url = buildPlatformSearchUrl(source, q, tab.filters, customSourcesRef.current);
        const label = `${q} · ${getSourceLabel(source, customSourcesRef.current)}`;
        const snap: NavSnapshot = {
          source,
          query: q,
          pageUrl: url,
          pageTitle: label,
          videoId: null,
          compareMode: false,
        };
        const nav = pushSnapshot(tab, snap);
        updateTab(tab.id, (prev) => ({
          ...prev,
          ...snap,
          inputValue: q,
          label: label.slice(0, 22),
          reloadNonce: prev.reloadNonce + 1,
          ...nav,
        }));
        setCompactChrome(true);
        return;
      }

      const snap: NavSnapshot = {
        source,
        query: q,
        pageUrl: null,
        pageTitle: `${q} · ${getSourceLabel(source, customSourcesRef.current)}`,
        videoId: null,
        compareMode: false,
      };
      const nav = pushSnapshot(tab, snap);
      updateTab(tab.id, (prev) => ({
        ...prev,
        ...snap,
        inputValue: q,
        label: q.slice(0, 22),
        ...nav,
      }));
      if (
        (source === 'web' && tab.webResults.length === 0 && tab.webStatus === 'idle') ||
        (source === 'youtube' && tab.youtubeResults.length === 0) ||
        (source === 'all' && tab.webStatus === 'idle' && tab.youtubeResults.length === 0)
      ) {
        void fetchLiveAggregatedResults(tab.id, q, source, tab.filters);
      }
    },
    [fetchLiveAggregatedResults, pushSnapshot, updateTab]
  );

  const applyFilters = useCallback(
    (patch: Partial<BrowserSearchFilters>, resetAll = false) => {
      const tab = activeTabRef.current;
      if (!tab) return;
      const nextFilters: BrowserSearchFilters = resetAll
        ? { ...DEFAULT_BROWSER_FILTERS }
        : { ...tab.filters, ...patch };
      setNativeAlert(null);
      const q = tab.query.trim();
      const nextUrl =
        q && isDirectWebViewSource(tab.source)
          ? buildPlatformSearchUrl(tab.source, q, nextFilters, customSourcesRef.current)
          : tab.pageUrl;
      updateTab(tab.id, (prev) => ({
        ...prev,
        filters: nextFilters,
        pageUrl: nextUrl,
        reloadNonce: prev.reloadNonce + 1,
      }));
      if (q && (tab.source === 'all' || tab.source === 'web')) {
        void fetchLiveAggregatedResults(tab.id, q, tab.source, nextFilters);
      }
    },
    [fetchLiveAggregatedResults, updateTab]
  );

  const handleGoBack = useCallback(async () => {
    setShowHistory(false);
    setNativeAlert(null);
    if (useNativeWv) {
      // Native WebView owns real page history. Query it even when the React
      // pageUrl snapshot is temporarily empty or stale during redirects.
      const moved = await nativeGoBackEmbeddedBrowser();
      if (moved) return;
    }
    const tab = activeTabRef.current;
    if (!tab || tab.navIndex <= 0) return;
    const nextIdx = tab.navIndex - 1;
    const snap = tab.navStack[nextIdx];
    updateTab(tab.id, (prev) => ({
      ...prev,
      ...snap,
      inputValue: snap.pageUrl || snap.query,
      navIndex: nextIdx,
      reloadNonce: prev.reloadNonce + 1,
    }));
    if (!snap.pageUrl) setCompactChrome(false);
  }, [nativeCanGoBack, updateTab, useNativeWv]);

  const handleBrowserEdgeBack = useCallback(async () => {
    if (browserFullScreen) {
      setBrowserFullScreen(false);
      exhaustedEdgeSwipeRef.current = false;
      return;
    }
    const tab = activeTabRef.current;
    if (useNativeWv) {
      const moved = await nativeGoBackEmbeddedBrowser();
      if (moved) {
        exhaustedEdgeSwipeRef.current = false;
        return;
      }
    }
    if (tab && tab.navIndex > 0) {
      exhaustedEdgeSwipeRef.current = false;
      void handleGoBack();
      return;
    }
    // Back in the browser must never close the browser surface or the app.
    exhaustedEdgeSwipeRef.current = false;
    onStatusToast?.('Không còn trang trước trong trình duyệt.');
  }, [browserFullScreen, handleGoBack, onStatusToast, useNativeWv]);
  useEffect(() => {
    const handleNativeBrowserEdgeBack = () => { void handleBrowserEdgeBack(); };
    window.addEventListener('vl-native-browser-edge-back', handleNativeBrowserEdgeBack);
    return () => window.removeEventListener('vl-native-browser-edge-back', handleNativeBrowserEdgeBack);
  }, [handleBrowserEdgeBack]);

  const handleGoForward = useCallback(() => {
    setShowHistory(false);
    setNativeAlert(null);
    if (useNativeWv && activeTabRef.current?.pageUrl && nativeCanGoForward) {
      nativeGoForwardEmbeddedBrowser();
      return;
    }
    const tab = activeTabRef.current;
    if (!tab || tab.navIndex >= tab.navStack.length - 1) return;
    const nextIdx = tab.navIndex + 1;
    const snap = tab.navStack[nextIdx];
    updateTab(tab.id, (prev) => ({
      ...prev,
      ...snap,
      inputValue: snap.pageUrl || snap.query,
      navIndex: nextIdx,
      reloadNonce: prev.reloadNonce + 1,
    }));
    if (snap.pageUrl) setCompactChrome(true);
  }, [nativeCanGoForward, updateTab, useNativeWv]);

  const handleSaveCurrentPage = useCallback(() => {
    const tab = activeTabRef.current;
    const url = tab?.pageUrl || (tab?.videoId ? `https://www.youtube.com/watch?v=${tab.videoId}` : '');
    if (!url) {
      onStatusToast?.('Chưa có trang web để lưu.');
      return;
    }
    const title = (tab.pageTitle || tab.label || extractDomainFromUrl(url)).trim();
    setSavedPages((previous) => {
      const next = [{ id: `saved-${Date.now()}`, title, url }, ...previous.filter((item) => item.url !== url)].slice(0, 100);
      if (!useNativeWv) { try { localStorage.setItem('vl_web_saved_pages_v1', JSON.stringify(next)); } catch { /* ignore quota */ } }
      return next;
    });
    onStatusToast?.('Đã lưu trang web vào danh sách yêu thích.');
  }, [onStatusToast, useNativeWv]);

  const handleToggleAutoTranslate = useCallback((enabled: boolean) => {
    setAutoTranslateVi(enabled);
    if (!useNativeWv) { try { localStorage.setItem('web_auto_translate_vi', String(enabled)); } catch { /* ignore */ } }
    if (!enabled) {
      translationRunRef.current++;
      setTranslationSuggested(false);
      if (pageTranslated) {
        void nativeRestoreEmbeddedBrowserTranslation(activeTabRef.current?.pageUrl || undefined).then((result) => {
          if (result.ok) setPageTranslated(false);
          notifyTranslation(result.message || (result.ok ? 'Đã tắt dịch và khôi phục trang gốc.' : 'Đã tắt tự động dịch.'), result.ok ? 'success' : 'warning');
        });
      } else {
        notifyTranslation('Đã tắt tự động dịch.');
      }
      return;
    }
    const tab = activeTabRef.current;
    if (tab?.pageUrl) {
      pausedAutoTranslateTabsRef.current.delete(tab.id);
      void runPageTranslation(tab.id, tab.pageUrl);
    } else {
      notifyTranslation('Đã bật tự động dịch cho trang tiếp theo.');
    }
  }, [notifyTranslation, pageTranslated, runPageTranslation, useNativeWv]);

  const handleQuickTranslate = useCallback(async () => {
    const tab = activeTabRef.current;
    if (!tab?.pageUrl) {
      notifyTranslation('Hãy mở một trang web trước khi dịch.', 'warning');
      return;
    }
    if (!useNativeWv) {
      notifyTranslation('Bản xem trước không hỗ trợ dịch trực tiếp; hãy dùng APK Android.', 'warning');
      return;
    }
    if (pageTranslated) {
      translationRunRef.current++;
      const result = await nativeRestoreEmbeddedBrowserTranslation(tab.pageUrl);
      if (result.ok) {
        setPageTranslated(false);
        pausedAutoTranslateTabsRef.current.add(tab.id);
        setTranslationSuggested(false);
        notifyTranslation(result.message || 'Đã khôi phục nội dung gốc.');
      } else {
        notifyTranslation(result.message || 'Không khôi phục được nội dung trang.', 'warning');
      }
    } else {
      await runPageTranslation(tab.id, tab.pageUrl);
    }
  }, [pageTranslated, useNativeWv, notifyTranslation, runPageTranslation]);

  const handleReadPage = useCallback(async () => {
    if (readerMode) {
      if (readerPlaying) { readerSessionRef.current++; stopAllSpeech(); setReaderPlaying(false); }
      else { readerSessionRef.current++; setReaderPlaying(true); startReaderAtRef.current?.(readerIndexRef.current); }
      return;
    }
    if (!useNativeWv || !activeTabRef.current?.pageUrl) { onStatusToast?.('Reader Mode cần trang trong WebView Android.'); return; }
    const raw = await nativeEvaluateEmbeddedBrowserJavaScript(WEB_READER_CONTENT_SCRIPT);
    try {
      const data = JSON.parse(raw) as { title?: string; text?: string };
      const text = (data.text || '').replace(/\s+/g, ' ').trim();
      if (!text) { onStatusToast?.('Không có nội dung văn bản để đọc.'); return; }
      const sentences = text.match(/[^.!?。！？]+[.!?。！？]?/g) || [text];
      let part = ''; readerChunksRef.current = [];
      sentences.forEach((sentence) => {
        const next = (part ? part + ' ' : '') + sentence.trim();
        if (next.length > 480 && part) { readerChunksRef.current.push(part); part = sentence.trim(); }
        else part = next;
      });
      if (part) readerChunksRef.current.push(part);
      readerIndexRef.current = 0; readerSessionRef.current++;
      setReaderTitle(data.title || activeTabRef.current?.pageTitle || 'Đọc trang');
      setReaderText(text); setReaderMode(true); setReaderPlaying(true);
      startReaderAtRef.current?.(0);
    } catch { onStatusToast?.('Không trích xuất được nội dung trang.'); }
  }, [readerMode, readerPlaying, useNativeWv, onStatusToast]);

  const handleStopReader = useCallback(() => {
    readerSessionRef.current++; stopAllSpeech(); setReaderPlaying(false); setReaderMode(false);
    setReaderText(''); readerChunksRef.current = []; readerIndexRef.current = 0;
  }, []);

  const handleReaderSpeed = useCallback(() => {
    const rates = [0.8, 1, 1.2, 1.4, 1.6];
    const next = rates[(rates.indexOf(readerSpeed) + 1) % rates.length];
    setReaderSpeed(next); readerRateRef.current = next;
    if (readerPlaying) { readerSessionRef.current++; stopAllSpeech(); startReaderAtRef.current?.(readerIndexRef.current); }
  }, [readerSpeed, readerPlaying]);

  const handleSaveHighestResolutionImage = useCallback(async () => {
    if (!useNativeWv) { onStatusToast?.('Lưu ảnh độ phân giải cao cần WebView Android.'); return; }
    const url = await nativeEvaluateEmbeddedBrowserJavaScript(WEB_HIGHEST_RES_IMAGE_SCRIPT);
    if (!/^https?:\/\//i.test(url)) { onStatusToast?.('Không tìm thấy ảnh có URL tải trực tiếp.'); return; }
    const fileName = `web-image-${Date.now()}.jpg`;
    const result = await nativeDownloadDirectMediaUrl({ url, fileName });
    onStatusToast?.(result.started ? 'Đang lưu ảnh độ phân giải cao.' : (result.error || 'Không tải được ảnh.'));
  }, [useNativeWv, onStatusToast]);

  const handleCycleTab = useCallback(() => {
    setShowHistory(false); setShowWebSettings(false); setCompactChrome(false);
    const list = tabsRef.current;
    if (list.length < 2) {
      if (list.length >= MAX_OPEN_TABS) return;
      const created = createEmptyTab('all');
      setTabs((previous) => [...previous, created]);
      setActiveTabId(created.id);
      return;
    }
    const index = list.findIndex((tab) => tab.id === activeTabRef.current?.id);
    setActiveTabId(list[(index + 1) % list.length].id);
  }, []);

  const handleToggleDesktopMode = useCallback((enabled: boolean) => {
    setDesktopMode(enabled);
    if (!useNativeWv) { try { localStorage.setItem('vl_web_desktop_mode_v1', String(enabled)); } catch { /* ignore */ } }
    void nativeSetEmbeddedBrowserDesktopMode(enabled);
    onStatusToast?.(enabled ? 'Đã bật chế độ trang web máy tính. Trang sẽ tải lại.' : 'Đã trở về giao diện điện thoại.');
  }, [onStatusToast, useNativeWv]);

  const handleDownloadPastedUrl = useCallback(async () => {
    if (!pendingDownloadUrl) return;
    let fileName = `web-media-${Date.now()}.mp4`;
    try {
      const pathname = new URL(pendingDownloadUrl).pathname;
      const last = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
      if (last && /\.(mp4|webm|mov|mp3|m4a|aac|wav|ogg|jpg|jpeg|png|webp|gif|avif)$/i.test(last)) fileName = last;
    } catch { /* use fallback name */ }
    const result = await nativeDownloadDirectMediaUrl({ url: pendingDownloadUrl, fileName });
    onStatusToast?.(result.started ? `Đã bắt đầu tải ${result.fileName || fileName}.` : (result.error || 'Nguồn này không cung cấp tệp media trực tiếp để tải.'));
  }, [pendingDownloadUrl, onStatusToast]);

  const handleFindPlayableMedia = useCallback(async () => {
    if (!useNativeWv) {
      onStatusToast?.('Quét nguồn media cần trình duyệt Android native.');
      return;
    }
    const raw = await nativeEvaluateEmbeddedBrowserJavaScript(WEB_DIRECT_MEDIA_OPTIONS_SCRIPT);
    try {
      const parsed = JSON.parse(raw || '[]');
      const options = Array.isArray(parsed) ? parsed.filter((item) =>
        item && typeof item.url === 'string' && /^https?:\/\//i.test(item.url)
        && (item.kind === 'audio' || item.kind === 'video')
        && typeof item.fileName === 'string'
      ).slice(0, 12) : [];
      setDetectedMediaCandidates(options);
      if (options.length) {
        onStatusToast?.(`Tìm thấy ${options.length} tệp media trực tiếp có thể tải.`);
      } else {
        const currentUrl = activeTabRef.current?.pageUrl || '';
        const isYouTube = /(^|\.)youtube\.com|youtu\.be|googlevideo\.com/i.test(currentUrl);
        onStatusToast?.(isYouTube
          ? 'YouTube không công khai URL tệp tải trực tiếp trong trang. Ứng dụng không trích xuất hoặc vượt cơ chế bảo vệ của YouTube.'
          : 'Trang không công khai URL MP4/MP3 trực tiếp. Nguồn có thể dùng blob, HLS/DASH hoặc cơ chế bảo vệ.');
      }
    } catch {
      setDetectedMediaCandidates([]);
      onStatusToast?.('Không đọc được danh sách nguồn media của trang.');
    }
  }, [useNativeWv, onStatusToast]);

  const handleDownloadDetectedMedia = useCallback(async (item: { url: string; kind: 'audio' | 'video'; fileName: string }) => {
    const result = await nativeDownloadDirectMediaUrl({
      url: item.url,
      fileName: item.fileName,
      mediaType: 'media',
      referer: activeTabRef.current?.pageUrl || '',
    });
    onStatusToast?.(result.started
      ? `Đã đưa ${result.fileName || item.fileName} vào hàng đợi tải xuống.`
      : (result.error || 'Không tải được tệp media này.'));
  }, [onStatusToast]);

  const handleSendToExternalDownloader = useCallback(async (mediaType: 'audio' | 'video') => {
    const url = pendingDownloadUrl || activeTabRef.current?.pageUrl || '';
    if (!url || !/^https?:\/\//i.test(url)) {
      onStatusToast?.('Chưa có liên kết trang hợp lệ để chuyển sang ứng dụng tải ngoài.');
      return;
    }
    const result = await nativeSendMediaUrlToExternalDownloader({ url, mediaType });
    onStatusToast?.(result.opened
      ? (result.target === 'ytdlnis' ? 'Đã chuyển liên kết sang YTDLnis.' : 'Đã mở danh sách ứng dụng tải tương thích.')
      : (result.error || 'Không mở được ứng dụng tải ngoài.'));
  }, [pendingDownloadUrl, onStatusToast]);

  const handleSaveSelectedImage = useCallback(async () => {
    if (!pendingImageUrl) return;
    let fileName = `web-image-${Date.now()}.jpg`;
    try {
      const pathname = decodeURIComponent(new URL(pendingImageUrl).pathname);
      const last = pathname.split('/').filter(Boolean).pop() || '';
      if (/\.(jpg|jpeg|png|webp|gif|avif)$/i.test(last)) fileName = last;
    } catch { /* keep fallback */ }
    const result = await nativeDownloadDirectMediaUrl({ url: pendingImageUrl, fileName, mediaType: 'image', referer: activeTabRef.current?.pageUrl || '' });
    onStatusToast?.(result.started ? `Đã bắt đầu tải ảnh chất lượng cao nhất ${result.fileName || fileName}.` : (result.error || 'Không tải được ảnh gốc từ trang này.'));
  }, [pendingImageUrl, onStatusToast]);

  const handleSendImageToOrder = useCallback(() => {
    if (!pendingImageUrl) return;
    window.dispatchEvent(new CustomEvent('vl-web-image-to-order', {
      detail: { url: pendingImageUrl, title: activeTabRef.current?.pageTitle || 'Sản phẩm từ Web' },
    }));
    setPendingImageUrl(null);
    onStatusToast?.('Đã chuyển ảnh sang tab Tạo đơn. Anh kiểm tra thông tin rồi lưu đơn.');
  }, [pendingImageUrl, onStatusToast]);

  const handleReload = useCallback(async () => {
    const tab = activeTabRef.current;
    if (!tab) return;
    const networkAvailable = await isNetworkConnected();
    setIsOnline(networkAvailable);
    setNativeAlert(null);
    if (!networkAvailable) return;
    if (tab.pageUrl) {
      if (useNativeWv) {
        lastSyncedBoundsRef.current = '';
        nativeReloadEmbeddedBrowser();
      } else {
        setIframeLoading(!isKnownIframeBlockedUrl(tab.pageUrl));
        updateTab(tab.id, (prev) => ({ ...prev, reloadNonce: prev.reloadNonce + 1 }));
      }
      return;
    }
    if (tab.query.trim()) {
      void fetchLiveAggregatedResults(tab.id, tab.query, tab.source, tab.filters);
    }
  }, [fetchLiveAggregatedResults, updateTab, useNativeWv]);

  const handleStopLoading = useCallback(() => {
    const tab = activeTabRef.current;
    if (!tab) return;
    searchAbortRef.current?.abort();
    setIframeLoading(false);
    updateTab(tab.id, (prev) => ({ ...prev, loadingSearch: false }));
    if (useNativeWv && tab.pageUrl) {
      nativeStopEmbeddedBrowserLoading();
      setNativeProgress(100);
    } else {
      const frame = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'))
        .find((candidate) => candidate.title === (tab.pageTitle || ''));
      try { frame?.contentWindow?.stop(); } catch { /* Cross-origin stop may be unavailable. */ }
    }
  }, [updateTab, useNativeWv]);

  const handleGoHome = useCallback(() => {
    const tab = activeTabRef.current;
    if (!tab) return;

    // Home is an explicit navigation away from the current document. In
    // particular, never leave a hidden YouTube document holding the native
    // WebView media lease after the React address bar has returned to Home.
    voiceSuppressResultRef.current = true;
    try { window.dispatchEvent(new Event('vl:pause-external-media')); } catch { /* Ignore. */ }
    if (useNativeWv) {
      lastOpenedUrlKeyRef.current = '';
      lastSyncedBoundsRef.current = '';
      nativeCloseEmbeddedBrowser();
      nativeSetEmbeddedBrowserBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
    }

    setShowHistory(false);
    setNativeAlert(null);
    setCompactChrome(false);
    const snap: NavSnapshot = {
      source: 'all',
      query: '',
      pageUrl: null,
      pageTitle: 'Trang chủ',
      videoId: null,
      compareMode: false,
    };
    const nav = pushSnapshot(tab, snap);
    updateTab(tab.id, (prev) => ({
      ...prev,
      ...snap,
      inputValue: '',
      label: 'Tab mới',
      ...nav,
    }));
  }, [pushSnapshot, updateTab, useNativeWv]);

  const openSpeedDialForm = useCallback(() => {
    const current = activeTabRef.current;
    const currentUrl = current?.pageUrl || (current?.videoId ? `https://www.youtube.com/watch?v=${current.videoId}` : '');
    setSpeedDialTitle(current?.pageTitle && current.pageTitle !== 'Trang chủ' ? current.pageTitle : '');
    setSpeedDialUrl(currentUrl);
    setSpeedDialError('');
    setSpeedDialFormOpen(true);
  }, []);

  const handleAddSpeedDialShortcut = useCallback(() => {
    const title = speedDialTitle.trim();
    const rawUrl = speedDialUrl.trim();
    const safeUrl = sanitizeHttpUrl(rawUrl);
    if (!title || !safeUrl) {
      setSpeedDialError('Nhập tên và địa chỉ HTTPS/HTTP hợp lệ.');
      return;
    }
    if (speedDialShortcuts.some((item) => item.url === safeUrl)) {
      setSpeedDialError('Trang này đã được ghim.');
      return;
    }
    persistSpeedDial([...speedDialShortcuts, { id: `speed-${Date.now()}`, title: title.slice(0, 48), url: safeUrl }].slice(0, 24));
    setSpeedDialFormOpen(false);
    setSpeedDialTitle('');
    setSpeedDialUrl('');
    setSpeedDialError('');
    onStatusToast?.('Đã ghim trang vào Trang chủ Web.');
  }, [onStatusToast, persistSpeedDial, speedDialShortcuts, speedDialTitle, speedDialUrl]);

  const handleRemoveSpeedDialShortcut = useCallback((id: string) => {
    persistSpeedDial(speedDialShortcuts.filter((item) => item.id !== id));
  }, [persistSpeedDial, speedDialShortcuts]);


  const handleAddTab = useCallback(() => {
    if (tabsRef.current.length >= MAX_OPEN_TABS) {
      showFloatingToast({
        severity: 'info',
        title: 'Đã đạt giới hạn tab',
        message: `Chỉ mở tối đa ${MAX_OPEN_TABS} tab để tiết kiệm bộ nhớ điện thoại.`,
      });
      return;
    }
    const created = createEmptyTab('all');
    setTabs((prev) => [...prev, created]);
    setActiveTabId(created.id);
    setShowHistory(false);
    setNativeAlert(null);
    setCompactChrome(false);
  }, []);

  const handleCloseTab = useCallback((idToClose: string) => {
    setTabs((prev) => {
      if (prev.length <= 1) {
        const fresh = createEmptyTab('all');
        setActiveTabId(fresh.id);
        return [fresh];
      }
      const idx = prev.findIndex((t) => t.id === idToClose);
      const next = prev.filter((t) => t.id !== idToClose);
      if (activeTabRef.current?.id === idToClose) {
        const fallback = next[Math.max(0, idx - 1)] || next[0];
        setActiveTabId(fallback.id);
      }
      return next;
    });
    setNativeAlert(null);
  }, []);

  const handleToggleVoiceSearch = useCallback(async () => {
    // Native AudioCoordinator is the single microphone arbiter on Android.
    // This browser session explicitly hands off to it and never opens another recorder.
    let webSearchListeningStarted = false;
    const finishPendingStart = () => {
      voiceStartInFlightRef.current = false;
      setVoiceListening(false);
      if (webSearchListeningStarted) {
        webSearchListeningStarted = false;
        audioTaskManager.endListening();
        audioTaskManager.setVoiceMicStage('IDLE');
      }
      audioTaskManager.releaseSpeechSession('web-search');
    };

    if (voiceRecRef.current || voiceStartInFlightRef.current || voiceListening) {
      voiceSuppressResultRef.current = true;
      const current = voiceRecRef.current;
      if (current) {
        // Do not release the microphone lease until Android confirms stop/end.
        try { current.stop(); } catch { /* Native coordinator still owns cleanup. */ }
        if (voiceStopFallbackTimerRef.current !== null) {
          window.clearTimeout(voiceStopFallbackTimerRef.current);
        }
        voiceStopFallbackTimerRef.current = window.setTimeout(() => {
          if (voiceRecRef.current !== current) return;
          voiceRecRef.current = null;
          voiceStopFallbackTimerRef.current = null;
          finishPendingStart();
        }, 1200);
      } else {
        // The request is still waiting for the assistant/TTS hand-off; invalidate it.
        voiceStartTokenRef.current += 1;
        finishPendingStart();
      }
      return;
    }

    const Ctor = createUnifiedSpeechRecCtor();
    if (!Ctor) {
      showFloatingToast({
        severity: 'warning',
        title: 'Không khởi tạo được micro',
        message: 'Thiết bị chưa có dịch vụ nhận dạng giọng nói. Kiểm tra quyền Micro và dịch vụ Speech Recognition của Android.',
      });
      return;
    }

    const startToken = ++voiceStartTokenRef.current;
    voiceStartInFlightRef.current = true;
    voiceSuppressResultRef.current = false;

    // Ask the Assistant to finish its active recognition session before Web search
    // takes the one shared Android SpeechRecognizer.
    window.dispatchEvent(new Event('vl:request-web-search-mic'));

    let acquired = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (voiceStartTokenRef.current !== startToken) return;
      if (audioTaskManager.tryAcquireSpeechSession('web-search')) {
        acquired = true;
        break;
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
    }
    if (voiceStartTokenRef.current !== startToken) return;
    if (!acquired) {
      finishPendingStart();
      showFloatingToast({
        severity: 'warning',
        title: 'Micro đang được sử dụng',
        message: 'Trợ lý chưa bàn giao xong micro. Dừng phiên nghe hiện tại rồi thử lại.',
      });
      return;
    }

    // Never capture the Assistant or Notification Reader speaking. Let the current
    // utterance finish; queued notifications remain queued while Web search listens.
    let outputIdle = false;
    for (let attempt = 0; attempt < 70; attempt += 1) {
      if (voiceStartTokenRef.current !== startToken) {
        audioTaskManager.releaseSpeechSession('web-search');
        return;
      }
      const snapshot = audioTaskManager.getSnapshot();
      if (!snapshot.isAssistantSpeaking && !snapshot.isNotificationSpeaking && !snapshot.isAlertTtsSpeaking) {
        outputIdle = true;
        break;
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
    }
    if (voiceStartTokenRef.current !== startToken) {
      audioTaskManager.releaseSpeechSession('web-search');
      return;
    }
    if (!outputIdle) {
      finishPendingStart();
      showFloatingToast({
        severity: 'warning',
        title: 'Đang chờ âm thanh kết thúc',
        message: 'Trợ lý hoặc Đọc thông báo vẫn đang phát tiếng. Micro chưa được mở để tránh tự nghe lại giọng đọc.',
      });
      return;
    }

    let latest = '';
    let finalTranscript = '';
    let finishedWithError = false;
    let finalized = false;
    let rec: BrowserSpeechRecLike;

    const finalize = () => {
      if (finalized) return;
      finalized = true;
      if (voiceStopFallbackTimerRef.current !== null) {
        window.clearTimeout(voiceStopFallbackTimerRef.current);
        voiceStopFallbackTimerRef.current = null;
      }
      if (voiceRecRef.current === rec) voiceRecRef.current = null;
      voiceStartInFlightRef.current = false;
      setVoiceListening(false);
      audioTaskManager.endListening();
      audioTaskManager.setVoiceMicStage('IDLE');
      audioTaskManager.releaseSpeechSession('web-search');
    };

    try {
      addressInputRef.current?.blur();
      setKeyboardInputFocused(false);
      rec = new Ctor();
      rec.lang = 'vi-VN';
      rec.continuous = false;
      rec.interimResults = true;

      rec.onresult = (ev) => {
        if (voiceRecRef.current !== rec || finalized) return;
        let transcript = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const item = ev.results[i];
          transcript += item?.[0]?.transcript || '';
          if (item?.isFinal) finalTranscript = transcript.trim();
        }
        if (transcript.trim()) {
          latest = transcript.trim();
          const cur = activeTabRef.current;
          if (cur) updateTab(cur.id, (prev) => ({ ...prev, inputValue: latest }));
        }
      };
      rec.onerror = (event) => {
        if (voiceRecRef.current !== rec || finalized) return;
        finishedWithError = true;
        const code = String(event?.error || 'unknown');
        const message =
          code === 'not-allowed'
            ? 'Chưa được cấp quyền Micro cho ứng dụng. Hãy cấp quyền Micro trong Cài đặt Android.'
            : code === 'audio-capture'
              ? 'Micro đang bị ứng dụng khác chiếm dụng. Hãy đóng phiên ghi âm khác rồi thử lại.'
              : code === 'no-speech'
                ? 'Chưa nghe rõ giọng nói. Anh thử nói gần micro và nói lại.'
                : code === 'aborted'
                  ? 'Phiên nghe bị dừng do xung đột micro. Hãy thử lại.'
                  : (event?.message || 'Không thể nhận dạng giọng nói. Kiểm tra dịch vụ Speech Recognition.');
        finalize();
        showFloatingToast({ severity: 'warning', title: 'Tìm kiếm bằng giọng nói', message });
      };
      rec.onend = () => {
        if (voiceRecRef.current !== rec || finalized) return;
        const query = finalTranscript || (!finishedWithError ? latest : '');
        const shouldSearch = !voiceSuppressResultRef.current && !finishedWithError && Boolean(query.trim());
        finalize();
        voiceSuppressResultRef.current = false;
        if (shouldSearch) runSearch(query.trim());
      };

      voiceRecRef.current = rec;
      // Duck existing music rather than pausing/stopping its player. Notification TTS
      // and Assistant TTS are already idle; queued notifications wait until endListening().
      audioTaskManager.beginWebSearchListening();
      webSearchListeningStarted = true;
      audioTaskManager.setVoiceMicStage('MIC_STARTED');
      setVoiceListening(true);
      voiceStartInFlightRef.current = false;
      rec.start();
    } catch (error) {
      voiceStartInFlightRef.current = false;
      voiceRecRef.current = null;
      if (webSearchListeningStarted) {
        webSearchListeningStarted = false;
        audioTaskManager.endListening();
        audioTaskManager.setVoiceMicStage('IDLE');
      }
      audioTaskManager.releaseSpeechSession('web-search');
      setVoiceListening(false);
      showFloatingToast({
        severity: 'warning',
        title: 'Không mở được micro',
        message: error instanceof Error && error.message ? error.message : 'Khởi động nhận dạng giọng nói thất bại. Hãy thử lại.',
      });
    }
  }, [runSearch, updateTab, voiceListening]);

  // Stop search capture on close; keep the speech lease until native stop is delivered.
  useEffect(() => {
    if (open || (!voiceRecRef.current && !voiceStartInFlightRef.current)) return;
    voiceSuppressResultRef.current = true;
    const current = voiceRecRef.current;
    if (current) {
      try { current.stop(); } catch { /* Native coordinator still owns cleanup. */ }
      if (voiceStopFallbackTimerRef.current !== null) window.clearTimeout(voiceStopFallbackTimerRef.current);
      voiceStopFallbackTimerRef.current = window.setTimeout(() => {
        if (voiceRecRef.current !== current) return;
        voiceRecRef.current = null;
        voiceStopFallbackTimerRef.current = null;
        voiceStartInFlightRef.current = false;
        setVoiceListening(false);
        audioTaskManager.endListening();
        audioTaskManager.setVoiceMicStage('IDLE');
        audioTaskManager.releaseSpeechSession('web-search');
      }, 1200);
    } else {
      voiceStartTokenRef.current += 1;
      voiceStartInFlightRef.current = false;
      setVoiceListening(false);
      audioTaskManager.endListening();
      audioTaskManager.setVoiceMicStage('IDLE');
      audioTaskManager.releaseSpeechSession('web-search');
    }
  }, [open]); 

  // Determine whether the native Android docked WebView should currently show
  const shouldDisplayNativeWebView =
    open &&
    isTabActive &&
    useNativeWv &&
    isOnline &&
    Boolean(activeTab?.pageUrl) &&
    !activeTab?.videoId &&
    !showHistory &&
    !readerMode &&
    !(nativeAlert && nativeAlert.fatal);

  useEffect(() => {
    if (!useNativeWv) return;
    if (!shouldDisplayNativeWebView || !activeTab?.pageUrl) {
      lastSyncedBoundsRef.current = '';
      nativeSetEmbeddedBrowserBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
      return;
    }
    const pageUrl = activeTab.pageUrl;
    const reloadKey = `${activeTab.id}|${pageUrl}|${activeTab.reloadNonce}`;
    let raf2 = 0;
    let settledSyncTimer = 0;

    const syncRect = (forceOpen: boolean) => {
      const el = viewportRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pixelRatio = Math.max(
        0.5,
        Math.min(10, (window.devicePixelRatio || 1) * (window.visualViewport?.scale || 1)),
      );
      // Coordinates are DOMRect CSS pixels. Android also offsets by the real
      // Capacitor WebView/root screen positions before laying out the sibling.
      const x = rect.left;
      const y = rect.top;
      const width = rect.width;
      const height = rect.height;
      if (width < 40 || height < 40) {
        lastSyncedBoundsRef.current = '';
        nativeSetEmbeddedBrowserBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
        return;
      }
      const needOpen = forceOpen || lastOpenedUrlKeyRef.current !== reloadKey;
      const boundsKey = `${x},${y},${width},${height},${pixelRatio}`;
      if (needOpen) {
        lastOpenedUrlKeyRef.current = reloadKey;
        lastSyncedBoundsRef.current = boundsKey;
        void nativeOpenEmbeddedBrowser({ url: pageUrl, x, y, width, height, pixelRatio });
      } else if (lastSyncedBoundsRef.current !== boundsKey) {
        lastSyncedBoundsRef.current = boundsKey;
        nativeSetEmbeddedBrowserBounds({ x, y, width, height, visible: true, pixelRatio });
      }
    };

    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => syncRect(false));
    });
    const el = viewportRef.current;
    const ro = el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncRect(false)) : null;
    if (el && ro) {
      ro.observe(el);
      // The parent flex shell changes size when fullscreen/browser chrome changes.
      if (el.parentElement) ro.observe(el.parentElement);
    }
    const onScrollOrResize = () => syncRect(false);
    const onViewportChange = () => syncRect(false);
    // Android immersive/inset updates can land after React's first layout frame.
    // Re-measure after the transition settles so the native hit area cannot cover the address bar.
    settledSyncTimer = window.setTimeout(() => syncRect(false), browserFullScreen ? 240 : 220);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('orientationchange', onScrollOrResize);
    window.addEventListener('pageshow', onScrollOrResize);
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('scroll', onViewportChange);
    document.addEventListener('transitionend', onScrollOrResize, true);
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      if (settledSyncTimer) window.clearTimeout(settledSyncTimer);
      ro?.disconnect();
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('orientationchange', onScrollOrResize);
      window.removeEventListener('pageshow', onScrollOrResize);
      window.visualViewport?.removeEventListener('resize', onViewportChange);
      window.visualViewport?.removeEventListener('scroll', onViewportChange);
      document.removeEventListener('transitionend', onScrollOrResize, true);
    };
  }, [shouldDisplayNativeWebView, activeTab?.id, activeTab?.pageUrl, activeTab?.reloadNonce, compactChrome, expanded, browserFullScreen, addressBarCollapsed, menuOpen, showHistory, readerMode, useNativeWv]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      if (useNativeWv) {
        lastOpenedUrlKeyRef.current = '';
        lastSyncedBoundsRef.current = '';
        nativeCloseEmbeddedBrowser();
      }
    };
  }, [useNativeWv]);

  useEffect(() => {
    if (!open || !isTabActive) {
      // A hidden browser tab must not keep its React YouTube iframe playing
      // behind the app's own Music/Video player.
      if (typeof window !== 'undefined') {
        try { window.dispatchEvent(new Event('vl:pause-external-media')); } catch { /* Ignore. */ }
      }
      if (useNativeWv) {
        lastSyncedBoundsRef.current = '';
        nativePauseEmbeddedBrowserMedia();
        nativeSetEmbeddedBrowserBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
      }
    }
  }, [open, isTabActive, useNativeWv]);

  // Keep the browser's React-hosted YouTube iframe inside the same media-session
  // ownership boundary as the native WebView and in-app players.
  useEffect(() => {
    const pauseExternalYouTube = () => {
      const tab = activeTabRef.current;
      if (!tab?.videoId) return;
      const iframe = document.querySelector<HTMLIFrameElement>(
        'iframe[data-vl-assistant-youtube-player="true"]'
      );
      try {
        iframe?.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
          'https://www.youtube-nocookie.com'
        );
      } catch {
        // The browser iframe may already be navigating or unmounted.
      }
    };
    window.addEventListener('vl:pause-external-media', pauseExternalYouTube);
    return () => window.removeEventListener('vl:pause-external-media', pauseExternalYouTube);
  }, []);

  // Android system edge-Back closes the browser only after native confirmation.
  // The address-bar arrow remains dedicated to WebView history navigation.
  useEffect(() => {
    if (!open) return;
    const closeFromSystemBack = () => {
      if (!activeTabRef.current) return;
      setShowHistory(false);
      setNativeAlert(null);
      setCompactChrome(false);
      // Close the React browser surface as well as the native WebView overlay.
      // Keep the current tab URL/history intact so opening the browser again resumes it.
      onClose();
    };
    window.addEventListener('vl-native-web-close-request', closeFromSystemBack);
    return () => window.removeEventListener('vl-native-web-close-request', closeFromSystemBack);
  }, [open, onClose]);

  // Ensure Android hardware Back / swipe-back exits fullscreen video cleanly or steps back without black screen
  const handleWebSystemBack = useCallback(() => {
    if (browserFullScreen) {
      setBrowserFullScreen(false);
      return true;
    }
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
      return true;
    }
    if (showHistory) {
      setShowHistory(false);
      return true;
    }
    const currentTab = activeTabRef.current;
    if (currentTab && (useNativeWv || currentTab.navIndex > 0)) {
      exhaustedEdgeSwipeRef.current = false;
      void handleGoBack();
      return true;
    }
    exhaustedEdgeSwipeRef.current = false;
    onStatusToast?.('Không còn trang trước trong trình duyệt.');
    return true;
  }, [browserFullScreen, showHistory, useNativeWv, handleGoBack, onStatusToast]);

  useEffect(() => {
    if (!open || !isTabActive || disableBackHandler) return;
    return registerBackModalHandler('assistant-mini-browser-inner', handleWebSystemBack);
  }, [open, isTabActive, disableBackHandler, handleWebSystemBack]);

  useEffect(() => {
    if (!open || !isTabActive) return;
    const handleNativeSystemBack = () => { handleWebSystemBack(); };
    window.addEventListener('vl-native-browser-system-back', handleNativeSystemBack);
    return () => window.removeEventListener('vl-native-browser-system-back', handleNativeSystemBack);
  }, [open, isTabActive, handleWebSystemBack]);

  // Imperative AI Action Dispatcher API for TabAssistant
  useImperativeHandle(
    ref,
    () => ({
      getContext: () => ({
        isOpen: openRef.current,
        currentQuery: activeTabRef.current?.query || '',
        currentSource: activeTabRef.current?.source || 'all',
        customSources: customSourcesRef.current,
        activeUrl: activeTabRef.current?.pageUrl || null,
      }),
      dispatchAction: (action: BrowserAction) => {
        const cur = activeTabRef.current;
        if (!cur) return { ok: false };

        switch (action.type) {
          case 'search':
            runSearch(action.query, {
              source: action.source || (isInformationalWebQuery(action.query) ? 'web' : 'all'),
              filters: action.filters,
              autoSpeak: action.autoSpeak,
            });
            return { ok: true };
          case 'switch_source':
            if (action.source.startsWith('custom:')) {
              setCustomSources((prev) => {
                const updated = prev.map((c) =>
                  c.id === action.source ? { ...c, enabled: true } : c
                );
                saveCustomBrowserSources(updated);
                return updated;
              });
            }
            handleSelectSource(action.source);
            return { ok: true };
          case 'filter_price':
            applyFilters({
              ...(action.minPrice !== undefined ? { minPrice: action.minPrice } : {}),
              ...(action.maxPrice !== undefined ? { maxPrice: action.maxPrice } : {}),
              ...(action.sort !== undefined ? { sort: action.sort } : {}),
            });
            return { ok: true };
          case 'toggle_mall':
            applyFilters({ mallOnly: action.mallOnly });
            return { ok: true };
          case 'compare_platforms': {
            const q = (action.query || cur.query || '').trim();
            if (!q) {
              handleSelectSource('all');
              return { ok: true };
            }
            runSearch(q, { source: 'all', compareMode: true });
            return { ok: true };
          }
          case 'open_result': {
            if (cur.source === 'youtube') {
              const vid = cur.youtubeResults[action.index];
              if (vid) {
                openPageInternally(vid.watchUrl, vid.title, 'youtube');
                return { ok: true };
              }
            }
            const webItem = cur.webResults[action.index];
            if (webItem) {
              openPageInternally(webItem.url, webItem.title, cur.source);
              return { ok: true };
            }
            const fallbackYt = cur.youtubeResults[action.index];
            if (fallbackYt) {
              openPageInternally(fallbackYt.watchUrl, fallbackYt.title, 'youtube');
              return { ok: true };
            }
            const msg = isDirectWebViewSource(cur.source)
              ? `Đang hiển thị trang web trực tiếp của ${getSourceLabel(cur.source, customSourcesRef.current)}. Anh chạm trực tiếp vào sản phẩm mong muốn trên màn hình giúp em nhé.`
              : `Không tìm thấy kết quả số ${action.index + 1} trong danh sách hiện tại.`;
            onStatusToast?.(msg);
            return { ok: false, message: msg };
          }
          case 'open_url':
            openPageInternally(action.url, action.label);
            return { ok: true };
          case 'refine_query': {
            const base = cur.query.trim();
            const nextQ = base ? `${base} ${action.appendTerms}` : action.appendTerms;
            runSearch(nextQ, { source: cur.source });
            return { ok: true };
          }
          case 'go_back':
            void handleGoBack();
            return { ok: true };
          case 'go_forward':
            handleGoForward();
            return { ok: true };
          case 'reload':
            handleReload();
            return { ok: true };
          case 'go_home':
            handleGoHome();
            return { ok: true };
          case 'close_browser':
            if (useNativeWv) {
              lastSyncedBoundsRef.current = '';
              nativeSetEmbeddedBrowserBounds({ x: 0, y: 0, width: 0, height: 0, visible: false });
            }
            onClose();
            return { ok: true };
          default:
            return { ok: false };
        }
      },
    }),
    [
      applyFilters,
      handleGoBack,
      handleGoForward,
      handleGoHome,
      handleReload,
      handleSelectSource,
      onClose,
      onStatusToast,
      openPageInternally,
      runSearch,
      useNativeWv,
    ]
  );

  const enabledCustomSources = useMemo(
    () => customSources.filter((c) => c.enabled),
    [customSources]
  );

  const visiblePlatformShortcuts = useMemo(() => {
    const core = BUILTIN_SOURCES.filter((s) => s.isEcommerce && enabledBuiltinMarketplaces.includes(s.id)).map((s) => ({
      id: s.id as BrowserSourceId,
      name: s.label,
      domain: s.domain || '',
      packageName: s.packageName,
      accentClass: s.accentClass,
    }));
    const extras = enabledCustomSources.map((c) => ({
      id: c.id as BrowserSourceId,
      name: c.name,
      domain: c.domain,
      packageName: c.packageName,
      accentClass: 'from-teal-500 to-cyan-600',
    }));
    return [...core, ...extras];
  }, [enabledCustomSources, enabledBuiltinMarketplaces]);

  const handleToggleBuiltinMarketplace = (sourceId: string) => {
    const enabled = enabledBuiltinMarketplaces.includes(sourceId);
    const updated = enabled
      ? enabledBuiltinMarketplaces.filter((id) => id !== sourceId)
      : [...enabledBuiltinMarketplaces, sourceId];
    setEnabledBuiltinMarketplaces(updated);
    try {
      if (!useNativeWv) localStorage.setItem('vl_web_enabled_builtin_marketplaces_v1', JSON.stringify(updated));
    } catch { /* Keep the in-memory setting if storage is unavailable. */ }
    if (enabled && activeTabRef.current?.source === sourceId) {
      handleSelectSource('all');
    }
  };

  const handleAddCustomSource = (e: React.FormEvent) => {
    e.preventDefault();
    setNewSourceError(null);
    const name = newSourceName.trim();
    const rawTpl = newSourceTemplate.trim();
    if (name.length < 2) {
      setNewSourceError('Nhập tên sàn hoặc website (tối thiểu 2 ký tự).');
      return;
    }
    const sampleUrl = rawTpl.includes('{query}') ? rawTpl.replace(/\{query\}/g, 'test') : rawTpl;
    const normalized = sanitizeHttpUrl(sampleUrl.startsWith('http') ? sampleUrl : `https://${sampleUrl}`);
    if (!normalized || !normalized.startsWith('https://')) {
      setNewSourceError('Chỉ hỗ trợ địa chỉ HTTPS hợp lệ (ví dụ: https://tiki.vn/search?q={query}).');
      return;
    }
    const finalTemplate = rawTpl.startsWith('https://') ? rawTpl : `https://${rawTpl.replace(/^http:\/\//i, '')}`;
    const domain = extractDomainFromUrl(normalized);
    const existing = editingSourceId
      ? customSources.find((source) => source.id === editingSourceId && !source.builtin)
      : undefined;
    const created: CustomBrowserSource = {
      id: `custom:${Date.now().toString(36)}`,
      name,
      domain,
      searchUrlTemplate: finalTemplate,
      enabled: true,
      builtin: false,
    };
    const updated: CustomBrowserSource[] = existing
      ? customSources.map((source) =>
          source.id === existing.id
            ? { ...source, name, domain, searchUrlTemplate: finalTemplate }
            : source
        )
      : [...customSources, created];
    setCustomSources(updated);
    saveCustomBrowserSources(updated);
    setNewSourceName('');
    setNewSourceTemplate('');
    setEditingSourceId(null);
    showFloatingToast({
      severity: 'success',
      title: existing ? 'Đã cập nhật sàn' : 'Đã thêm nguồn tìm kiếm',
      message: `${name} (${domain}) đã được lưu vào cấu hình và thanh sàn.`,
    });
  };

  if (!open || !activeTab) return null;

  const currentExternalUrl =
    activeTab.pageUrl ||
    (activeTab.videoId
      ? `https://www.youtube.com/watch?v=${activeTab.videoId}`
      : buildPlatformSearchUrl(activeTab.source, activeTab.query, activeTab.filters, customSources));
  const currentPackageHint =
    nativeAlert?.packageHint ||
    inferPackageForUrl(currentExternalUrl) ||
    BUILTIN_SOURCES.find((s) => s.id === activeTab.source)?.packageName ||
    customSources.find((c) => c.id === activeTab.source)?.packageName;
  const activeDomainLabel = activeTab.pageUrl
    ? extractDomainFromUrl(activeTab.pageUrl)
    : activeTab.videoId
      ? 'youtube.com'
      : getSourceLabel(activeTab.source, customSources);
  // Use the actual search term in the idle address bar for search-result pages.
  // Ordinary content pages continue to show their domain.
  const addressSearchQuery = activeTab.pageUrl
    ? extractBrowserSearchQueryFromUrl(activeTab.pageUrl)?.trim() || ''
    : '';
  const canGoBack = activeTab.navIndex > 0 || (useNativeWv && Boolean(activeTab.pageUrl) && nativeCanGoBack);
  const canGoForward =
    activeTab.navIndex < activeTab.navStack.length - 1 ||
    (useNativeWv && Boolean(activeTab.pageUrl) && nativeCanGoForward);
  const activeFilterChips = describeActiveFilters(activeTab.filters);
  const showProductSearchControls = Boolean(
    productControlsIntent &&
    productControlsIntent.tabId === activeTab.id &&
    productControlsIntent.query === activeTab.query &&
    isProductSearchIntent(activeTab.query) &&
    dismissedProductControlsQuery !== activeTab.query
  );
  const pageIsLoading = Boolean(activeTab.loadingSearch || iframeLoading || (nativeProgress > 0 && nativeProgress < 100));

  const sortOptions: Array<{ id: BrowserSortMode; label: string }> = [
    { id: 'relevance', label: 'Liên quan' },
    { id: 'price_asc', label: 'Giá thấp nhất' },
    { id: 'price_desc', label: 'Giá cao nhất' },
    { id: 'sales', label: 'Bán chạy' },
  ];

  const groupedWebByPlatform = (['shopee', 'tiktok', 'lazada', 'tiki', 'sendo', 'web'] as const)
    .map((key) => ({
      key,
      label:
        key === 'web'
          ? 'Website & cửa hàng'
          : BUILTIN_SOURCES.find((s) => s.id === key)?.label || key,
      items: activeTab.webResults.filter((r) =>
        key === 'web' ? !r.sourcePlatform || r.sourcePlatform === 'web' || r.sourcePlatform === 'other' : r.sourcePlatform === key
      ),
    }))
    .filter((g) => g.items.length > 0);

  const activeEcommerceMeta = BUILTIN_SOURCES.find(
    (s) => s.id === activeTab.source && s.isEcommerce
  );

  return (
    <section
      aria-label="Trình duyệt web và tìm kiếm đa sàn"
      onTouchStart={(e) => {
        swipeStartYRef.current = e.touches[0]?.clientY ?? null;
        const touch = e.touches[0];
        // Reserve Android's outer system edge; browser Back starts in the adjacent safe rail.
        edgeSwipeStartRef.current = touch && touch.clientX >= 28 && touch.clientX <= 104
          ? { x: touch.clientX, y: touch.clientY }
          : null;
      }}
      onTouchEnd={(e) => {
        const edgeStart = edgeSwipeStartRef.current;
        edgeSwipeStartRef.current = null;
        const touch = e.changedTouches[0];
        if (edgeStart && touch) {
          const dx = touch.clientX - edgeStart.x;
          const dy = Math.abs(touch.clientY - edgeStart.y);
          if (dx >= 96 && dx > dy * 1.6) {
            void handleBrowserEdgeBack();
            return;
          }
          if (dx < 20 || Math.abs(dy) > 30) exhaustedEdgeSwipeRef.current = false;
        }
        const startY = swipeStartYRef.current;
        swipeStartYRef.current = null;
        const endY = touch?.clientY ?? null;
        if (startY === null || endY === null) return;
        const deltaY = endY - startY;
        if (deltaY < -36 && activeTab.pageUrl && !compactChrome) setCompactChrome(true);
        else if (deltaY > 48 && compactChrome) setCompactChrome(false);
      }}
      className={`app-card overflow-hidden flex flex-col border border-white/60 shadow-[0_18px_48px_rgba(37,99,235,0.18)] transition-[box-shadow,border-color] duration-200 ${browserFullScreen ? 'fixed inset-x-0 top-[var(--content-safe-top,44px)] bottom-0 z-[90] h-auto w-full min-h-0 rounded-none border-0' : ''} ${
        fullScreenMode
          ? 'h-[calc(100dvh-var(--content-safe-top,44px)-var(--vl-bottom-nav-height,110px))] min-h-0'
          : expanded
            ? 'h-[76svh] min-h-[420px]'
            : 'h-[56svh] min-h-[380px]'
      }`}
    >
      {/* Compact mobile-browser address bar: one row only. */}
      {!addressBarCollapsed && (
        <form
          onSubmit={(e) => { e.preventDefault(); addressInputRef.current?.blur(); setKeyboardInputFocused(false); runSearch(activeTab.inputValue, { source: 'web' }); }}
          className="vl-web-address-bar shrink-0 flex items-center gap-1.5 px-2 py-2 border-b border-white/35 bg-gradient-to-r from-sky-500/15 via-indigo-500/10 to-violet-500/15"
        >
          <button type="button" onClick={handleGoHome} aria-label="Trang chủ Web" title="Trang chủ Web" className="shrink-0 rounded-xl border border-white/55 bg-white/55 p-1.5 shadow-[0_3px_8px_rgba(30,64,175,.18)] active:scale-95">
            <Icon3D name="home" size={32} className="drop-shadow-[0_3px_3px_rgba(30,64,175,.28)]" />
          </button>
          <button
            type="button"
            onClick={pageIsLoading ? handleStopLoading : handleReload}
            aria-label={pageIsLoading ? "Dừng tải trang" : "Tải lại trang"}
            title={pageIsLoading ? "Dừng tải" : "Tải lại"}
            className={`p-2 rounded-xl hover:bg-white/55 shrink-0 ${pageIsLoading ? 'text-rose-600' : ''}`}
          >
            {pageIsLoading ? <X className="w-4 h-4" /> : <RotateCw className="w-4 h-4" />}
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-white/60 bg-white/65 dark:bg-slate-900/60 px-2.5 py-2 shadow-inner">
            {activeTab.pageUrl ? <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Globe className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
            <input
              ref={addressInputRef}
              type="text"
              value={addressBarEditing ? activeTab.inputValue : (addressSearchQuery || (activeTab.pageUrl ? activeDomainLabel : activeTab.inputValue))}
              onFocus={(event) => {
                setAddressBarEditing(true);
                if (skipAddressFocusPrefillRef.current) {
                  skipAddressFocusPrefillRef.current = false;
                  return;
                }
                if (activeTab.pageUrl) {
                  // Search pages show their query in the idle address bar, not
                  // the fixed host name (for example, "google.com"). On focus,
                  // select the whole query so the next search replaces it cleanly.
                  const prefill = extractBrowserSearchQueryFromUrl(activeTab.pageUrl) ?? currentExternalUrl;
                  updateTab(activeTab.id, (prev) => ({ ...prev, inputValue: prefill }));
                  const input = event.currentTarget;
                  window.requestAnimationFrame(() => input.select());
                }
              }}
              onBlur={() => setAddressBarEditing(false)}
              onChange={(e) => updateTab(activeTab.id, (prev) => ({ ...prev, inputValue: e.target.value }))}
              placeholder="Tìm kiếm hoặc nhập địa chỉ"
              aria-label="Địa chỉ hoặc tìm kiếm"
              className="min-w-0 w-full bg-transparent text-xs font-semibold outline-none placeholder:opacity-65"
            />
            {activeTab.inputValue.length > 0 && (
              <button type="button" onClick={() => {
                skipAddressFocusPrefillRef.current = true;
                setAddressBarEditing(true);
                updateTab(activeTab.id, (prev) => ({ ...prev, inputValue: '' }));
                addressInputRef.current?.focus();
              }} aria-label="Xóa nội dung tìm kiếm" title="Xóa nội dung"
                className="shrink-0 rounded-full p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700/70">
                <X className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={handleToggleVoiceSearch} aria-label={voiceListening ? "Dừng tìm kiếm bằng giọng nói" : "Tìm kiếm bằng giọng nói"} title={voiceListening ? "Đang nghe" : "Tìm kiếm bằng giọng nói"}
              className={`shrink-0 rounded-xl px-2.5 py-2 shadow-sm ${voiceListening ? 'bg-rose-600 text-white animate-pulse' : 'bg-white/75 text-sky-700 dark:bg-slate-800 dark:text-sky-300'}`}>
              {voiceListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button type="submit" aria-label="Tìm kiếm" title="Tìm kiếm"
              disabled={!activeTab.inputValue.trim()}
              className="shrink-0 rounded-xl bg-sky-600 px-2.5 py-2 text-white shadow-sm hover:bg-sky-700 disabled:opacity-35">
              <Search className="h-4 w-4" />
            </button>
          </div>
          <button type="button" onClick={handleAddTab} aria-label="Mở tab mới" disabled={tabs.length >= MAX_OPEN_TABS} className="p-2 rounded-xl border border-white/45 bg-white/45 disabled:opacity-30 shrink-0">
            <Plus className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => { setShowHistory(false); setMenuOpen((v) => !v); }} aria-label="Menu trình duyệt" aria-expanded={menuOpen} className={`p-2 rounded-xl border border-white/45 shrink-0 ${menuOpen ? 'bg-sky-600 text-white' : 'bg-white/45'}`}>
            <MoreVertical className="w-4 h-4" />
          </button>
        </form>
      )}
      {menuOpen && !addressBarCollapsed && (
        <div className="mx-2 my-1 rounded-2xl border border-sky-300/50 bg-white/95 dark:bg-slate-900/95 p-2 shadow-xl shrink-0 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => { setMenuOpen(false); setShowWebSettings(false); setShowHistory(true); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><Clock className="w-4 h-4" /> Lịch sử ({history.length})</button>
          <button type="button" onClick={() => { setMenuOpen(false); setShowHistory(false); setShowWebSettings(false); setBrowserFullScreen((v) => !v); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2">{browserFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />} {browserFullScreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}</button>
          <button type="button" onClick={() => { setMenuOpen(false); setShowHistory(false); setShowWebSettings(true); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><Settings2 className="w-4 h-4" /> Cài đặt Web</button>
          <button type="button" onClick={() => { setMenuOpen(false); void handleQuickTranslate(); }} disabled={!activeTab.pageUrl} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2 disabled:opacity-35"><Languages className="w-4 h-4" /> {pageTranslated ? 'Hiện bản gốc' : 'Dịch sang tiếng Việt'}</button>
          <button type="button" onClick={() => { setMenuOpen(false); void nativeOpenExternalUrl(currentExternalUrl); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><ExternalLink className="w-4 h-4" /> Mở trình duyệt ngoài</button>
          {currentPackageHint && <button type="button" onClick={() => { setMenuOpen(false); void nativeOpenOfficialAppOrWeb(currentExternalUrl, currentPackageHint); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><Smartphone className="w-4 h-4" /> Mở ứng dụng</button>}
          <button type="button" onClick={() => { setMenuOpen(false); setShowHistory(false); setShowWebSettings(false); setTabs((prev) => prev.length > 1 ? prev : [createEmptyTab('all')]); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><Globe className="w-4 h-4" /> Tab đang mở: {tabs.length}</button>
          <button type="button" onClick={() => { setMenuOpen(false); handleGoHome(); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><Home className="w-4 h-4" /> Trang chủ</button>
          <button type="button" onClick={() => { setMenuOpen(false); handleGoForward(); }} disabled={!canGoForward} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2 disabled:opacity-35"><ArrowRight className="w-4 h-4" /> Tiến tới</button>
          <button type="button" onClick={async () => { setMenuOpen(false); const result = await nativeEnterVideoPictureInPicture(); if (!result.entered) onStatusToast?.(result.error || 'Không thể mở video nổi trên thiết bị này.'); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2"><PictureInPicture2 className="w-4 h-4" /> Video nổi</button>
          <button type="button" onClick={() => { setMenuOpen(false); setExpanded((v) => !v); }} className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold flex items-center gap-2">{expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />} {expanded ? 'Thu gọn khung Web' : 'Mở rộng khung Web'}</button>
          <div className="col-span-2 border-t border-slate-200 dark:border-slate-700 pt-2 space-y-1"><p className="px-1 text-[10px] font-black uppercase opacity-60">Các tab đang mở</p>{tabs.map((tab) => <div key={tab.id} className="flex items-center gap-1"><button type="button" onClick={() => { setActiveTabId(tab.id); setMenuOpen(false); setShowHistory(false); setNativeAlert(null); }} className="min-w-0 flex-1 truncate rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-2 text-left text-xs font-bold">{tab.label}</button>{tabs.length > 1 && <button type="button" onClick={() => handleCloseTab(tab.id)} aria-label="Đóng tab" className="rounded-lg p-2 text-rose-600"><X className="w-4 h-4" /></button>}</div>)}</div>
        </div>
      )}

      {showWebSettings && (
        <div className="mx-2.5 my-2 rounded-2xl border border-sky-300/50 bg-white/85 dark:bg-slate-900/90 p-3 shadow-lg space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-black">CÀI ĐẶT RIÊNG TAB WEB</div>
            <button type="button" onClick={() => setShowWebSettings(false)} aria-label="Đóng cài đặt Web" className="rounded-full p-1 hover:bg-slate-200/70 dark:hover:bg-slate-700"><X className="w-4 h-4" /></button>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 px-3 py-2.5 text-xs font-bold">
            <span className="flex items-center gap-2"><Monitor className="w-4 h-4 text-sky-600" /> Hiển thị trang web máy tính</span>
            <input type="checkbox" checked={desktopMode} onChange={(e) => handleToggleDesktopMode(e.target.checked)} className="h-4 w-4 accent-sky-600" />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 px-3 py-2.5 text-xs font-bold">
            <span className="min-w-0">
              <span className="flex items-center gap-2"><Volume2 className="w-4 h-4 text-emerald-600" /> Cho phép phát video và âm thanh dưới nền</span>
              <span className="mt-1 block text-[10px] font-medium app-text-muted">Tiếp tục phát khi tắt màn hình hoặc chuyển sang ứng dụng khác.</span>
            </span>
            <input type="checkbox" checked={backgroundMediaEnabled} onChange={(e) => {
              setBackgroundMediaEnabled(e.target.checked);
              onStatusToast?.(e.target.checked ? 'Đã bật phát media dưới nền cho trình duyệt.' : 'Đã tắt phát media dưới nền; media sẽ dừng khi app chuyển nền.');
            }} className="h-4 w-4 shrink-0 accent-emerald-600" />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 px-3 py-2.5 text-xs font-bold">
            <span className="flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-emerald-600" /> Chặn quảng cáo và trình theo dõi phổ biến</span>
            <input type="checkbox" checked={adBlockEnabled} onChange={(e) => {
              const enabled = e.target.checked;
              setAdBlockEnabled(enabled);
              if (!useNativeWv) { try { localStorage.setItem('vl_web_ad_block_enabled_v1', String(enabled)); } catch { /* ignore */ } }
              onStatusToast?.(enabled ? 'Đã bật chặn một số máy chủ quảng cáo/tracker phổ biến. Một số trang có thể cần tắt nếu hiển thị lỗi.' : 'Đã tắt chặn quảng cáo.');
            }} className="h-4 w-4 accent-emerald-600" />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 px-3 py-2.5 text-xs font-bold">
            <span className="flex items-center gap-2"><Languages className="w-4 h-4 text-sky-600" /> Tự động dịch sang tiếng Việt</span>
            <input type="checkbox" checked={autoTranslateVi} onChange={(e) => handleToggleAutoTranslate(e.target.checked)} className="h-4 w-4 accent-sky-600" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleSaveCurrentPage} disabled={!activeTab.pageUrl && !activeTab.videoId} className="rounded-xl bg-sky-600 px-3 py-2 text-[11px] font-extrabold text-white disabled:opacity-40"><Bookmark className="mr-1 inline h-3.5 w-3.5" /> Lưu trang hiện tại</button>
            <button type="button" onClick={() => { setShowWebSettings(false); setShowHistory(true); }} className="rounded-xl bg-slate-200 dark:bg-slate-700 px-3 py-2 text-[11px] font-extrabold"><Clock className="mr-1 inline h-3.5 w-3.5" /> Lịch sử ({history.length})</button>
            <button type="button" onClick={handleReload} className="rounded-xl bg-slate-200 dark:bg-slate-700 px-3 py-2 text-[11px] font-extrabold"><RotateCw className="mr-1 inline h-3.5 w-3.5" /> Tải lại trang</button>
            <button type="button" onClick={async () => { const result = await nativeOpenWebDownloads(); if (!result.opened) onStatusToast?.(result.error || 'Không mở được trình quản lý tải xuống.'); }} className="rounded-xl bg-indigo-600 px-3 py-2 text-[11px] font-extrabold text-white"><Download className="mr-1 inline h-3.5 w-3.5" /> Quản lý tải xuống</button>
            <button type="button" onClick={() => void handleFindPlayableMedia()} className="rounded-xl bg-amber-500 px-3 py-2 text-[11px] font-extrabold text-white"><Download className="mr-1 inline h-3.5 w-3.5" /> Quét nguồn tải được</button>
            <button type="button" onClick={() => void handleSendToExternalDownloader('audio')} disabled={!activeTab.pageUrl} className="rounded-xl bg-violet-600 px-3 py-2 text-[11px] font-extrabold text-white disabled:opacity-40">Tải trang này MP3</button>
            <button type="button" onClick={() => void handleSendToExternalDownloader('video')} disabled={!activeTab.pageUrl} className="rounded-xl bg-blue-600 px-3 py-2 text-[11px] font-extrabold text-white disabled:opacity-40">Tải trang này MP4</button>
          </div>
          <div className="rounded-xl border border-sky-300/50 bg-sky-50/70 dark:bg-sky-950/25 p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-extrabold">QUẢN LÝ SÀN & WEBSITE</p>
                <p className="text-[10px] app-text-muted">Bật/tắt sàn, sửa cấu hình hoặc thêm website HTTPS mới.</p>
              </div>
              <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300">{customSources.filter((source) => source.enabled).length + enabledBuiltinMarketplaces.length} đang bật</span>
            </div>
            <div className="space-y-1.5">
              {BUILTIN_SOURCES.filter((source) => source.isEcommerce).map((source) => {
                const enabled = enabledBuiltinMarketplaces.includes(source.id);
                return (
                  <div key={source.id} className="flex items-center gap-2 rounded-xl bg-white/75 dark:bg-slate-800/70 px-2.5 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold truncate">{source.label}</p>
                      <p className="text-[10px] app-text-muted truncate">{source.domain}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleBuiltinMarketplace(source.id)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-extrabold ${enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700'}`}
                    >
                      {enabled ? 'Đang bật' : 'Bật'}
                    </button>
                  </div>
                );
              })}
              {customSources.map((cs) => (
                <div key={cs.id} className="flex items-center gap-2 rounded-xl bg-white/75 dark:bg-slate-800/70 px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold truncate">{cs.name}</p>
                    <p className="text-[10px] app-text-muted truncate">{cs.domain}</p>
                  </div>
                  {!cs.builtin && <button type="button" onClick={() => { setEditingSourceId(cs.id); setNewSourceName(cs.name); setNewSourceTemplate(cs.searchUrlTemplate); setNewSourceError(null); }} className="rounded-lg px-2 py-1 text-[10px] font-bold bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-200">Sửa</button>}
                  <button type="button" onClick={() => { const updated = customSources.map((source) => source.id === cs.id ? { ...source, enabled: !source.enabled } : source); setCustomSources(updated); saveCustomBrowserSources(updated); }} className={`rounded-lg px-2 py-1 text-[10px] font-extrabold ${cs.enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700'}`}>
                    {cs.enabled ? 'Đang bật' : 'Bật'}
                  </button>
                  {!cs.builtin && <button type="button" onClick={() => { const updated = customSources.filter((source) => source.id !== cs.id); setCustomSources(updated); saveCustomBrowserSources(updated); if (editingSourceId === cs.id) { setEditingSourceId(null); setNewSourceName(''); setNewSourceTemplate(''); } }} aria-label={`Xóa ${cs.name}`} className="rounded-lg p-1 text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
              ))}
            </div>
            <form onSubmit={handleAddCustomSource} className="rounded-xl bg-white/75 dark:bg-slate-800/70 p-2.5 space-y-2">
              <p className="text-[11px] font-extrabold">{editingSourceId ? 'Cập nhật sàn đang chọn' : 'Thêm sàn / website mới'}</p>
              <input type="text" value={newSourceName} onChange={(e) => setNewSourceName(e.target.value)} placeholder="Tên sàn (vd: Alibaba, 1688)" className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs outline-none" />
              <input type="text" value={newSourceTemplate} onChange={(e) => setNewSourceTemplate(e.target.value)} placeholder="https://example.com/search?q={query}" className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs outline-none" />
              {newSourceError && <p className="text-[10px] font-bold text-rose-600">{newSourceError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="rounded-xl bg-sky-600 px-3 py-2 text-[11px] font-extrabold text-white">{editingSourceId ? 'Lưu cập nhật' : 'Thêm sàn'}</button>
                {editingSourceId && <button type="button" onClick={() => { setEditingSourceId(null); setNewSourceName(''); setNewSourceTemplate(''); setNewSourceError(null); }} className="rounded-xl bg-slate-200 dark:bg-slate-700 px-3 py-2 text-[11px] font-bold">Hủy sửa</button>}
              </div>
            </form>
            <button type="button" onClick={() => { saveCustomBrowserSources(customSources); showFloatingToast({ severity: 'success', title: 'Đã lưu cấu hình sàn', message: 'Cấu hình sàn đã được lưu trên thiết bị.' }); }} className="w-full rounded-xl bg-sky-600 px-3 py-2 text-[11px] font-extrabold text-white">
              Lưu / cập nhật cấu hình sàn
            </button>
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] font-black text-slate-500">TRANG ĐÃ LƯU ({savedPages.length})</div>
            {savedPages.length === 0 ? <p className="text-[11px] app-text-muted">Chưa có trang web yêu thích.</p> : savedPages.slice(0, 8).map((item) => (
              <div key={item.id} className="flex items-center gap-2 rounded-xl bg-slate-100/70 dark:bg-slate-800/70 px-2.5 py-2">
                <button type="button" onClick={() => { runSearch(item.url); setShowWebSettings(false); }} className="min-w-0 flex-1 text-left text-[11px] font-bold truncate">{item.title || item.url}</button>
                <button type="button" onClick={() => setSavedPages((previous) => { const next = previous.filter((p) => p.id !== item.id); if (!useNativeWv) { try { localStorage.setItem('vl_web_saved_pages_v1', JSON.stringify(next)); } catch { /* ignore */ } } return next; })} aria-label="Xóa trang đã lưu" className="rounded-lg p-1 text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
          <p className="text-[10px] app-text-muted">Lịch sử, tải lại và trang yêu thích được quản lý riêng tại đây. Chế độ máy tính áp dụng cho WebView Android trong APK.</p>
        </div>
      )}

      {translationSuggested && !autoTranslateVi && activeTab.pageUrl && !readerMode && (
        <div className="mx-2.5 my-1 flex items-center gap-2 rounded-full border border-sky-300/50 bg-sky-50/95 dark:bg-sky-950/75 px-3 py-1.5 shrink-0 shadow-sm">
          <span className="text-[10px] font-bold text-sky-800 dark:text-sky-200 truncate flex-1">Trang có thể không phải tiếng Việt</span>
          <button type="button" onClick={() => void handleQuickTranslate()} className="text-[10px] font-black text-sky-700 dark:text-sky-200">Dịch ngay</button>
          <button type="button" onClick={() => setTranslationSuggested(false)} aria-label="Ẩn gợi ý dịch"><X className="w-3 h-3" /></button>
        </div>
      )}
      {selectedWebText && (
        <div className="mx-2.5 my-1 rounded-xl border border-sky-300/60 bg-sky-50/95 dark:bg-sky-950/60 px-3 py-2.5 shrink-0 shadow-sm space-y-2">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-black">Văn bản đã chọn</div>
              <div className="text-[11px] app-text-muted line-clamp-2 break-words">{selectedWebText}</div>
            </div>
            <button type="button" onClick={() => setSelectedWebText(null)} aria-label="Đóng văn bản đã chọn" className="shrink-0 rounded-lg p-1"><X className="h-4 w-4" /></button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => {
              const query = selectedWebText;
              setSelectedWebText(null);
              setShowWebSettings(false); setShowHistory(false); setMenuOpen(false);
              runSearch(query, { source: 'web' });
            }} className="rounded-xl bg-sky-600 px-3 py-2 text-[10px] font-black text-white">
              <Search className="mr-1 inline h-3.5 w-3.5" /> Tìm kiếm Web
            </button>
            <button type="button" onClick={() => {
              const query = selectedWebText;
              setSelectedWebText(null);
              setShowWebSettings(false); setShowHistory(false); setMenuOpen(false);
              runSearch(query, { source: 'all' });
            }} className="rounded-xl bg-violet-600 px-3 py-2 text-[10px] font-black text-white">
              <Store className="mr-1 inline h-3.5 w-3.5" /> Tìm sản phẩm
            </button>
            <button type="button" onClick={async () => {
              try {
                if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(selectedWebText);
                else {
                  const field = document.createElement('textarea');
                  field.value = selectedWebText; field.style.position = 'fixed'; field.style.opacity = '0';
                  document.body.appendChild(field); field.select();
                  const copied = document.execCommand('copy'); field.remove();
                  if (!copied) throw new Error('copy_failed');
                }
                onStatusToast?.('Đã sao chép nội dung đã chọn.');
              } catch { onStatusToast?.('Không sao chép được. Anh thử nhấn giữ và chọn Sao chép của Android.'); }
            }} className="rounded-xl bg-slate-700 px-3 py-2 text-[10px] font-black text-white">
              <Bookmark className="mr-1 inline h-3.5 w-3.5" /> Sao chép
            </button>
            <button type="button" onClick={() => {
              const text = selectedWebText;
              setSelectedWebText(null);
              setShowWebSettings(false); setShowHistory(false); setMenuOpen(false);
              runSearch(`https://translate.google.com/?sl=auto&tl=vi&text=${encodeURIComponent(text)}&op=translate`);
            }} className="rounded-xl bg-emerald-600 px-3 py-2 text-[10px] font-black text-white">
              <Languages className="mr-1 inline h-3.5 w-3.5" /> Dịch tiếng Việt
            </button>
            <button type="button" onClick={() => {
              const text = selectedWebText;
              setSelectedWebText(null);
              window.dispatchEvent(new CustomEvent('vl-web-text-to-assistant', { detail: { text } }));
              onStatusToast?.('Đã chuyển nội dung sang Trợ lý AI. Anh có thể kiểm tra rồi gửi.');
            }} className="rounded-xl bg-fuchsia-600 px-3 py-2 text-[10px] font-black text-white">
              <Sparkles className="mr-1 inline h-3.5 w-3.5" /> Gửi Trợ lý AI
            </button>
          </div>
        </div>
      )}
      {detectedMediaCandidates.length > 0 && (
        <div className="mx-2.5 my-1 rounded-2xl border border-white/65 bg-gradient-to-br from-blue-500/15 via-indigo-500/15 to-violet-500/20 p-3 shrink-0 shadow-[0_8px_24px_rgba(59,76,190,0.12)] backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="text-xs font-black">NGUỒN MEDIA CÓ THỂ TẢI</div>
            <button type="button" onClick={() => setDetectedMediaCandidates([])} aria-label="Đóng danh sách nguồn tải" className="rounded-lg p-1"><X className="h-4 w-4" /></button>
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {detectedMediaCandidates.map((item) => (
              <div key={item.url} className="flex items-center gap-2 rounded-xl border border-white/50 bg-white/60 dark:bg-slate-900/35 px-2.5 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-extrabold">{item.label}{item.kind === 'audio' ? ' · Audio' : ''}</div>
                  <div className="text-[10px] app-text-muted truncate">{item.fileName}</div>
                  <div className="text-[9px] app-text-muted">{item.mime || 'Tệp media trực tiếp'} · Dung lượng do máy chủ xác định</div>
                </div>
                <button type="button" onClick={() => void handleDownloadDetectedMedia(item)} className="shrink-0 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-md">Tải xuống</button>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[9px] app-text-muted">Chỉ hiện các URL tệp trực tiếp mà trang công khai và cho phép tải; không trích xuất luồng YouTube/DRM.</p>
        </div>
      )}
      {pendingDownloadUrl && (
        <div className="mx-2.5 my-1 rounded-2xl border border-white/65 bg-gradient-to-r from-blue-500/15 via-indigo-500/15 to-violet-500/20 px-3 py-2.5 flex items-center gap-2 shrink-0 shadow-[0_8px_24px_rgba(59,76,190,0.12)] backdrop-blur-xl">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-black">Bạn vừa dán một liên kết</div>
            <div className="text-[10px] app-text-muted truncate">{pendingDownloadUrl}</div>
            <div className="text-[10px] app-text-muted">Chỉ tải trực tiếp khi trang cung cấp URL tệp media công khai, không DRM. Dùng “Quét nguồn tải được” để xem các tệp MP4/MP3 mà trang công khai.</div>
          </div>
          <div className="flex flex-col gap-1 shrink-0">
            {/(^|\\.)youtube\\.com|youtu\\.be|googlevideo\\.com/i.test(pendingDownloadUrl) ? (
              <span className="max-w-32 text-[9px] font-semibold text-amber-700 dark:text-amber-300">YouTube không có URL tệp tải trực tiếp trong trang này.</span>
            ) : (
              <>
                <button type="button" onClick={() => void handleSendToExternalDownloader('audio')} className="rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-md">Chuyển link MP3</button>
                <button type="button" onClick={() => void handleSendToExternalDownloader('video')} className="rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-md">Chuyển link MP4</button>
                <button type="button" onClick={() => void handleDownloadPastedUrl()} className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-md">Tải tệp trực tiếp</button>
              </>
            )}
          </div>
          <button type="button" onClick={() => setPendingDownloadUrl(null)} aria-label="Đóng thông báo tải" className="rounded-lg p-1"><X className="h-4 w-4" /></button>
        </div>
      )}

      {pendingImageUrl && (
        <div className="mx-2.5 my-1 rounded-xl border border-violet-300/60 bg-violet-50/90 dark:bg-violet-950/40 px-3 py-2.5 flex items-center gap-2 shrink-0">
          <img src={pendingImageUrl} alt="Ảnh đã chọn trên trang web" className="h-12 w-12 rounded-lg object-cover bg-white" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-black">Ảnh trên trang web</div>
            <div className="text-[10px] app-text-muted truncate">Lưu vào máy hoặc chuyển sang tạo đơn.</div>
          </div>
          <button type="button" onClick={() => void handleSaveSelectedImage()} className="rounded-xl bg-violet-600 px-2.5 py-2 text-[10px] font-black text-white">Tải ảnh xuống</button>
          <button type="button" onClick={handleSendImageToOrder} className="rounded-xl bg-sky-600 px-2.5 py-2 text-[10px] font-black text-white">Tạo đơn</button>
          <button type="button" onClick={() => setPendingImageUrl(null)} aria-label="Đóng ảnh đã chọn" className="rounded-lg p-1"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* 4. Marketplace tabs appear only for an identified product search. */}
      {!compactChrome && showProductSearchControls && !showHistory && (
        <div className="px-2.5 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-white/25 bg-white/20 dark:bg-slate-900/20 shrink-0">
          {BUILTIN_SOURCES.filter((s) => s.id !== 'more' && (!s.isEcommerce || enabledBuiltinMarketplaces.includes(s.id))).map((src) => {
            const active = activeTab.source === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => handleSelectSource(src.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold shrink-0 transition cursor-pointer border ${
                  active
                    ? `bg-gradient-to-r ${src.accentClass} text-white border-transparent shadow-md`
                    : 'bg-white/55 dark:bg-slate-800/55 border-white/50 hover:bg-white/80'
                }`}
              >
                {src.label}
              </button>
            );
          })}
          {enabledCustomSources.map((cs) => {
            const active = activeTab.source === cs.id;
            return (
              <button
                key={cs.id}
                type="button"
                onClick={() => handleSelectSource(cs.id)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold shrink-0 transition cursor-pointer border ${
                  active
                    ? 'bg-gradient-to-r from-teal-500 to-cyan-600 text-white border-transparent shadow-md'
                    : 'bg-white/55 dark:bg-slate-800/55 border-white/50 hover:bg-white/80'
                }`}
              >
                {cs.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleSelectSource('more')}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold shrink-0 transition cursor-pointer border flex items-center gap-1 ${
              activeTab.source === 'more'
                ? 'bg-gradient-to-r from-teal-500 to-emerald-600 text-white border-transparent shadow-md'
                : 'bg-white/45 dark:bg-slate-800/45 border-dashed border-slate-400/60 hover:bg-white/75'
            }`}
          >
            <Plus className="w-3 h-3" />
            Mở rộng
          </button>
          <button
            type="button"
            onClick={() => setDismissedProductControlsQuery(activeTab.query)}
            aria-label="Ẩn bộ lọc và sàn"
            title="Ẩn hai hàng bộ lọc"
            className="shrink-0 rounded-xl border border-white/50 bg-white/55 dark:bg-slate-800/55 px-2 py-1.5 text-slate-600 dark:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Dedicated Open App button for active E-Commerce platform */}
      {!compactChrome && activeEcommerceMeta && (
        <div className="px-2.5 py-1.5 bg-white/35 dark:bg-slate-900/40 border-b border-white/25 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] font-bold truncate">
            Sàn {activeEcommerceMeta.label}
            {activeTab.query ? `: "${activeTab.query}"` : ''}
          </span>
          <button
            type="button"
            onClick={() =>
              void nativeOpenOfficialAppOrWeb(
                buildPlatformSearchUrl(
                  activeEcommerceMeta.id,
                  activeTab.query,
                  activeTab.filters,
                  customSources
                ),
                activeEcommerceMeta.packageName
              )
            }
            className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold text-white bg-gradient-to-r ${activeEcommerceMeta.accentClass} shadow-sm flex items-center gap-1.5 shrink-0 cursor-pointer`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Mở app {activeEcommerceMeta.label}</span>
          </button>
        </div>
      )}

      {/* 5. Quick filter bar when a search query is active */}
      {!compactChrome && showProductSearchControls && (
        <div className="px-2.5 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-white/25 text-[10px] shrink-0">
          {sortOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => applyFilters({ sort: opt.id })}
              className={`px-2 py-1 rounded-lg font-bold shrink-0 cursor-pointer border ${
                activeTab.filters.sort === opt.id
                  ? 'bg-sky-600 text-white border-sky-500'
                  : 'bg-white/50 dark:bg-slate-800/50 border-white/40'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => applyFilters({ mallOnly: !activeTab.filters.mallOnly })}
            className={`px-2 py-1 rounded-lg font-bold shrink-0 cursor-pointer border ${
              activeTab.filters.mallOnly
                ? 'bg-rose-600 text-white border-rose-500'
                : 'bg-white/50 dark:bg-slate-800/50 border-white/40'
            }`}
          >
            Chính hãng / Mall
          </button>
          {[200_000, 500_000, 1_000_000].map((cap) => (
            <button
              key={cap}
              type="button"
              onClick={() =>
                applyFilters({
                  maxPrice: activeTab.filters.maxPrice === cap ? undefined : cap,
                  minPrice: undefined,
                })
              }
              className={`px-2 py-1 rounded-lg font-bold shrink-0 cursor-pointer border ${
                activeTab.filters.maxPrice === cap
                  ? 'bg-violet-600 text-white border-violet-500'
                  : 'bg-white/50 dark:bg-slate-800/50 border-white/40'
              }`}
            >
              ≤ {formatCompactVnd(cap)}
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              runSearch(activeTab.query, {
                source: 'all',
                compareMode: !activeTab.compareMode,
              })
            }
            className={`px-2 py-1 rounded-lg font-bold shrink-0 cursor-pointer border flex items-center gap-1 ${
              activeTab.compareMode && activeTab.source === 'all'
                ? 'bg-amber-500 text-white border-amber-400'
                : 'bg-white/50 dark:bg-slate-800/50 border-white/40'
            }`}
          >
            <Scale className="w-3 h-3" />
            So sánh sàn
          </button>
          {activeFilterChips.length > 0 && (
            <button
              type="button"
              onClick={() => applyFilters({}, true)}
              className="px-2 py-1 rounded-lg font-bold text-rose-600 dark:text-rose-300 underline shrink-0 cursor-pointer"
            >
              Xóa lọc
            </button>
          )}
        </div>
      )}

      {/* Progress hairline for native WebView */}
      {useNativeWv && nativeProgress > 0 && nativeProgress < 100 && (
        <div className="h-0.5 w-full bg-sky-100 overflow-hidden shrink-0">
          <div
            className="h-full bg-gradient-to-r from-sky-500 via-cyan-400 to-violet-500 transition-all duration-150"
            style={{ width: `${nativeProgress}%` }}
          />
        </div>
      )}

      {/* Non-fatal WebView notice (CAPTCHA, login wall, or official app link) */}
      {nativeAlert && !nativeAlert.fatal && !showHistory && (
        <div className="px-3 py-2 bg-amber-500/20 border-b border-amber-400/50 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
            <span className="font-bold leading-snug">{nativeAlert.message}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {currentPackageHint && (
              <button
                type="button"
                onClick={() => void nativeOpenOfficialAppOrWeb(nativeAlert.url || currentExternalUrl, currentPackageHint)}
                className="btn-glass-3d px-2.5 py-1 text-[10px] font-extrabold cursor-pointer"
              >
                Mở bằng app chính thức
              </button>
            )}
            <button
              type="button"
              onClick={() => void nativeOpenExternalUrl(nativeAlert.url || currentExternalUrl)}
              className="btn-glass-secondary px-2 py-1 text-[10px] font-bold cursor-pointer"
            >
              Trình duyệt ngoài
            </button>
            <button
              type="button"
              onClick={() => setNativeAlert(null)}
              aria-label="Đóng thông báo"
              className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* 6. Main content viewport */}
      <div onScroll={onContentScroll} className="flex flex-col flex-1 min-h-0 overflow-y-auto relative bg-white/35 dark:bg-slate-950/35">
        {/* Offline recovery state */}
        {!isOnline ? (
          <div className="p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[260px]">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-300">
              <WifiOff className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-extrabold">Không có kết nối Internet</p>
              <p className="text-xs app-text-muted">
                Vui lòng bật Wi-Fi hoặc dữ liệu di động rồi bấm tải lại trang.
              </p>
            </div>
            <button
              type="button"
              onClick={handleReload}
              className="btn-glass-3d px-4 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Tải lại
            </button>
          </div>
        ) : showHistory ? (
          /* Search History Panel */
          <div className="p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wide flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-600" />
                Lịch sử tìm kiếm ({displayedHistory.length})
              </h3>
              {displayedHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearBrowserHistoryStorage();
                    setHistory([]);
                    setVisitHistory([]);
                    if (useNativeWv) void nativeSaveBrowserState('visits', []);
                  }}
                  className="text-[11px] font-bold text-rose-600 dark:text-rose-300 flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Xóa lịch sử
                </button>
              )}
            </div>
            {displayedHistory.length === 0 ? (
              <p className="text-xs app-text-muted py-8 text-center">
                Chưa có lịch sử tìm kiếm nào.
              </p>
            ) : (
              <div className="space-y-1.5">
                {displayedHistory.map((item) => (
                  <div
                    key={item.id}
                    className="app-card-muted px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowHistory(false);
                        const historyUrl = item.url ? looksLikeDirectUrl(item.url) : null;
                        if (historyUrl) {
                          openPageInternally(historyUrl, item.title || item.query, item.source);
                        } else {
                          runSearch(item.query, { source: item.source });
                        }
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <p className="text-xs font-bold truncate">{item.query}</p>
                      <p className="text-[10px] app-text-muted truncate">
                        {getSourceLabel(item.source, customSources)} ·{' '}
                        {new Date(item.timestamp).toLocaleString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: '2-digit',
                        })}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (item.id.startsWith('visit-')) {
                          const nextVisits = visitHistory.filter((entry) => entry.id !== item.id);
                          setVisitHistory(nextVisits);
                          void nativeSaveBrowserState('visits', nextVisits);
                        } else {
                          const next = history.filter((entry) => entry.id !== item.id);
                          setHistory(next);
                          saveBrowserHistory(next);
                        }
                      }}
                      aria-label="Xóa mục lịch sử"
                      className="p-1 rounded-lg hover:bg-rose-500/15 text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : nativeAlert && nativeAlert.fatal ? (
          /* Fatal Native WebView Error / SSL Certificate Rejection */
          <div className="p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[260px]">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                nativeAlert.kind === 'ssl_error'
                  ? 'bg-rose-500/20 text-rose-600 dark:text-rose-300'
                  : 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
              }`}
            >
              {nativeAlert.kind === 'ssl_error' ? (
                <ShieldAlert className="w-6 h-6" />
              ) : (
                <AlertTriangle className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1 max-w-sm">
              <p className="text-sm font-extrabold">
                {nativeAlert.kind === 'ssl_error'
                  ? 'Kết nối không an toàn (HTTPS)'
                  : 'Không thể tải trang trong WebView'}
              </p>
              <p className="text-xs app-text-muted">{nativeAlert.message}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {nativeAlert.kind !== 'ssl_error' && (
                <button
                  type="button"
                  onClick={handleReload}
                  className="btn-glass-3d px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Tải lại
                </button>
              )}
              {nativeAlert.kind !== 'ssl_error' && currentPackageHint && (
                <button
                  type="button"
                  onClick={() =>
                    void nativeOpenOfficialAppOrWeb(nativeAlert.url || currentExternalUrl, currentPackageHint)
                  }
                  className="btn-glass-secondary px-3 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Mở bằng ứng dụng chính thức
                </button>
              )}
              {nativeAlert.kind !== 'ssl_error' && (
                <button
                  type="button"
                  onClick={() => void nativeOpenExternalUrl(nativeAlert.url || currentExternalUrl)}
                  className="btn-glass-secondary px-3 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Mở trình duyệt ngoài
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleGoBack()}
                className="btn-glass-secondary px-3 py-2 text-xs font-bold cursor-pointer"
              >
                Quay lại
              </button>
            </div>
          </div>
        ) : activeTab.source === 'more' ? (
          /* Tab 8: Extensible Custom Sources Manager */
          <div className="p-3 space-y-3">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wide flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-teal-600" />
                Mở rộng sàn & website tìm kiếm
              </h3>
              <p className="text-[11px] app-text-muted mt-0.5">
                Bật các nguồn gợi ý hoặc thêm bất kỳ website HTTPS nào để hiện thành tab riêng.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {customSources.map((cs) => (
                <div
                  key={cs.id}
                  className="app-card-muted px-3 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold truncate">{cs.name}</p>
                    <p className="text-[10px] app-text-muted truncate">{cs.domain}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!cs.builtin && (
                      <button
                        type="button"
                        onClick={() => { setEditingSourceId(cs.id); setNewSourceName(cs.name); setNewSourceTemplate(cs.searchUrlTemplate); setNewSourceError(null); }}
                        className="rounded-lg px-2 py-1 text-[10px] font-extrabold bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-200"
                      >
                        Sửa
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const updated = customSources.map((x) =>
                          x.id === cs.id ? { ...x, enabled: !x.enabled } : x
                        );
                        setCustomSources(updated);
                        saveCustomBrowserSources(updated);
                      }}
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-extrabold cursor-pointer ${
                        cs.enabled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/70 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-white/50'
                      }`}
                    >
                      {cs.enabled ? 'Đang bật' : 'Thêm tab'}
                    </button>
                    {!cs.builtin && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = customSources.filter((x) => x.id !== cs.id);
                          setCustomSources(updated);
                          saveCustomBrowserSources(updated);
                          if (editingSourceId === cs.id) { setEditingSourceId(null); setNewSourceName(''); setNewSourceTemplate(''); }
                        }}
                        aria-label={`Xóa nguồn ${cs.name}`}
                        className="p-1 rounded-lg text-rose-600 hover:bg-rose-500/15 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddCustomSource} className="app-card-muted p-3 space-y-2">
              <p className="text-xs font-extrabold">{editingSourceId ? 'Cập nhật website / sàn (HTTPS)' : 'Thêm website / sàn tùy chỉnh (HTTPS)'}</p>
              <input
                type="text"
                value={newSourceName}
                onChange={(e) => setNewSourceName(e.target.value)}
                placeholder="Tên hiển thị (vd: Alibaba, 1688, Vật Giá)"
                className="w-full rounded-xl bg-white/80 dark:bg-slate-900/70 border border-white/60 px-3 py-1.5 text-xs outline-none"
              />
              <input
                type="text"
                value={newSourceTemplate}
                onChange={(e) => setNewSourceTemplate(e.target.value)}
                placeholder="Mẫu URL tìm kiếm (vd: https://example.com/search?q={query})"
                className="w-full rounded-xl bg-white/80 dark:bg-slate-900/70 border border-white/60 px-3 py-1.5 text-xs outline-none"
              />
              {newSourceError && (
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-300">
                  {newSourceError}
                </p>
              )}
              <button
                type="submit"
                className="btn-glass-3d px-3.5 py-1.5 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                {editingSourceId ? '✓' : <Plus className="w-3.5 h-3.5" />}
                {editingSourceId ? 'Lưu cập nhật sàn' : 'Thêm sàn vào danh sách'}
              </button>
              {editingSourceId && (
                <button
                  type="button"
                  onClick={() => { setEditingSourceId(null); setNewSourceName(''); setNewSourceTemplate(''); setNewSourceError(null); }}
                  className="ml-2 rounded-xl bg-slate-200 dark:bg-slate-700 px-3 py-1.5 text-xs font-bold"
                >
                  Hủy sửa
                </button>
              )}
            </form>
          </div>
        ) : activeTab.videoId ? (
          /* Inline YouTube Video Player */
          <div className="p-3 space-y-2.5">
            <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black shadow-lg">
              <iframe
                key={`${activeTab.videoId}-${activeTab.reloadNonce}`}
                src={`https://www.youtube-nocookie.com/embed/${activeTab.videoId}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}&rel=0&playsinline=1`}
                title={activeTab.pageTitle}
                data-vl-assistant-youtube-player="true"
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold min-w-0 flex-1 line-clamp-2">
                {activeTab.pageTitle}
              </p>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleGoBack()}
                  className="btn-glass-secondary px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Đóng video
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void nativeOpenOfficialAppOrWeb(
                      `https://www.youtube.com/watch?v=${activeTab.videoId}`,
                      'com.google.android.youtube'
                    )
                  }
                  className="btn-glass-secondary px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Mở trên YouTube
                </button>
              </div>
            </div>
          </div>
         ) : readerMode ? (
          <div className="flex-1 min-h-0 overflow-y-auto bg-white dark:bg-slate-950 px-4 py-4">
            <div className="max-w-3xl mx-auto space-y-3">
              <p className="text-[10px] font-black uppercase tracking-wider text-sky-600">Reader Mode</p>
              <h2 className="text-lg font-black leading-tight">{readerTitle}</h2>
              <article className="whitespace-pre-wrap text-sm leading-7 text-slate-800 dark:text-slate-100">{readerText}</article>
            </div>
          </div>
        ) : activeTab.pageUrl ? (
          /* Embedded Webpage View (Native Android WebView slot OR Web preview iframe / honest fallback) */
          <div className="flex flex-col flex-1 min-h-0">
            {useNativeWv ? (
              <div
                ref={viewportRef}
                className="flex-1 min-h-0 w-full bg-white flex items-center justify-center"
              >
                <p className="text-xs text-slate-500 font-semibold">
                  Đang tải {extractDomainFromUrl(activeTab.pageUrl)}...
                </p>
              </div>
            ) : isKnownIframeBlockedUrl(activeTab.pageUrl) ? (
              <div className="flex-1 p-5 flex flex-col items-center justify-center text-center gap-3 min-h-[280px]">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-500/25 to-violet-500/25 border border-white/60 flex items-center justify-center">
                  <Store className="w-6 h-6 text-sky-700 dark:text-sky-300" />
                </div>
                <div className="space-y-1 max-w-md">
                  <p className="text-sm font-extrabold">
                    {extractDomainFromUrl(activeTab.pageUrl)} chặn nhúng khung Web (iframe)
                  </p>
                  <p className="text-xs app-text-muted leading-relaxed">
                    Trên bản xem trước trình duyệt web, nền tảng này gửi chính sách bảo mật chặn
                    nhúng trong iframe. Khi chạy bằng <strong>APK Android</strong>, trang sẽ mở trực
                    tiếp trong <strong>Android WebView nội bộ</strong> có hỗ trợ cookie & đăng nhập.
                  </p>
                  {activeFilterChips.length > 0 && (
                    <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300 pt-1">
                      Bộ lọc đã gắn sẵn vào URL: {activeFilterChips.join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {currentPackageHint && (
                    <button
                      type="button"
                      onClick={() =>
                        void nativeOpenOfficialAppOrWeb(activeTab.pageUrl!, currentPackageHint)
                      }
                      className="btn-glass-3d px-3.5 py-2 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      {`Mở app ${getSourceLabel(activeTab.source, customSources)}`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void nativeOpenExternalUrl(activeTab.pageUrl!)}
                    className="btn-glass-secondary px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Mở bằng trình duyệt ngoài
                  </button>
                  <button
                    type="button"
                    onClick={handleReload}
                    className="btn-glass-secondary px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Tải lại
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-[320px] relative bg-white">
                <iframe
                  key={`${activeTab.pageUrl}-${activeTab.reloadNonce}`}
                  src={activeTab.pageUrl}
                  title={activeTab.pageTitle}
                  onLoad={() => setIframeLoading(false)}
                  onError={() => setIframeLoading(false)}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="w-full h-full min-h-[340px] border-0"
                />
                <div className="px-3 py-1.5 bg-slate-900/75 text-white text-[10px] flex items-center justify-between gap-2">
                  <span className="truncate">
                    Nếu trang hiển thị trắng do chặn nhúng, bấm mở ngoài.
                  </span>
                  <button
                    type="button"
                    onClick={() => void nativeOpenExternalUrl(activeTab.pageUrl!)}
                    className="font-bold underline shrink-0 cursor-pointer"
                  >
                    Mở ngoài
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : !activeTab.query ? (
          /* Home Screen of Mini Browser */
          <div className="p-3.5 space-y-3.5">
            <div className="app-card-muted p-3 space-y-1">
              <p className="text-xs font-extrabold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-300" />
                Trung tâm tìm kiếm đa sàn nội bộ
              </p>
              <p className="text-[11px] app-text-muted leading-relaxed">
                Gõ từ khóa, nhập URL, bấm micro hoặc ra lệnh trực tiếp cho Trợ lý. Mọi kết quả đều
                dùng tìm kiếm thật và liên kết công khai chính thức — không tạo sản phẩm hay giá giả.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-75">Trang web đã ghim</p>
                <span className="text-[10px] app-text-muted">{speedDialShortcuts.length}/24</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {speedDialShortcuts.map((shortcut) => (
                  <div key={shortcut.id} className="group relative min-w-0">
                    <button
                      type="button"
                      onClick={() => openPageInternally(shortcut.url, shortcut.title)}
                      title={shortcut.url}
                      className="flex min-h-[82px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-white/65 bg-gradient-to-br from-white/80 via-sky-50/75 to-violet-100/75 px-1.5 py-2 text-center shadow-[0_5px_14px_rgba(59,76,190,.12)] backdrop-blur-xl active:scale-[.97]"
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/80 bg-gradient-to-br from-blue-500 via-indigo-600 to-violet-600 text-lg font-black text-white shadow-[0_4px_10px_rgba(59,76,190,.3)]">
                        {shortcut.title.trim().charAt(0).toLocaleUpperCase()}
                      </span>
                      <span className="w-full truncate text-[10px] font-extrabold">{shortcut.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSpeedDialShortcut(shortcut.id)}
                      aria-label={`Bỏ ghim ${shortcut.title}`}
                      title="Bỏ ghim"
                      className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-white bg-rose-600 text-white shadow-md"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={openSpeedDialForm}
                  disabled={speedDialShortcuts.length >= 24}
                  className="flex min-h-[82px] flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-indigo-300/80 bg-gradient-to-br from-white/55 to-violet-100/60 px-1.5 py-2 text-indigo-700 shadow-sm disabled:opacity-40"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/80 bg-white/75 shadow-inner"><Plus className="h-6 w-6" /></span>
                  <span className="text-[10px] font-extrabold">Thêm trang</span>
                </button>
              </div>
              {speedDialFormOpen && (
                <div className="rounded-2xl border border-indigo-200/80 bg-white/85 p-3 shadow-lg backdrop-blur-xl">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-black">Ghim trang web</p>
                    <button type="button" onClick={() => setSpeedDialFormOpen(false)} aria-label="Đóng form ghim trang" className="rounded-full p-1 text-slate-500"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="space-y-2">
                    <input value={speedDialTitle} onChange={(event) => setSpeedDialTitle(event.target.value)} maxLength={48} placeholder="Tên trang (ví dụ: YouTube)" aria-label="Tên trang web ghim" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-400" />
                    <input value={speedDialUrl} onChange={(event) => setSpeedDialUrl(event.target.value)} inputMode="url" placeholder="https://example.com" aria-label="Địa chỉ trang web ghim" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-indigo-400" />
                    {speedDialError && <p role="alert" className="text-[10px] font-semibold text-rose-600">{speedDialError}</p>}
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setSpeedDialFormOpen(false)} className="rounded-xl bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-600">Hủy</button>
                      <button type="button" onClick={handleAddSpeedDialShortcut} className="rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-3 py-2 text-[11px] font-extrabold text-white shadow-md">Ghim trang</button>
                    </div>
                  </div>
                </div>
              )}
            </div>


            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-75">
                Gợi ý tìm nhanh
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_SEARCH_QUERIES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() =>
                      runSearch(q, {
                        source: activeTab.source === 'more' ? 'all' : activeTab.source,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-white/65 dark:bg-slate-800/65 hover:bg-white border border-white/60 text-[11px] font-bold cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-75">
                Mở nhanh sàn chính thức
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {visiblePlatformShortcuts.map((p) => {
                  const homeUrl = buildPlatformSearchUrl(p.id, '', DEFAULT_BROWSER_FILTERS, customSources);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => openPageInternally(homeUrl, p.name, p.id)}
                      className={`rounded-2xl p-2.5 text-left text-white bg-gradient-to-br ${p.accentClass} shadow-md hover:brightness-105 transition cursor-pointer`}
                    >
                      <p className="text-xs font-extrabold truncate">{p.name}</p>
                      <p className="text-[10px] opacity-85 truncate">{p.domain}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {history.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-75">
                    Tìm gần đây
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowHistory(true)}
                    className="text-[10px] font-bold text-sky-700 dark:text-sky-300 underline cursor-pointer"
                  >
                    Xem tất cả
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {history.slice(0, 6).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        const historyUrl = h.url ? looksLikeDirectUrl(h.url) : null;
                        if (historyUrl) openPageInternally(historyUrl, h.title || h.query, h.source);
                        else runSearch(h.query, { source: h.source });
                      }}
                      className="px-2.5 py-1 rounded-xl bg-white/50 dark:bg-slate-900/45 border border-white/40 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Clock className="w-3 h-3 opacity-60" />
                      <span className="truncate max-w-[160px]">{h.query}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Query Results for Tabs: Tất cả / Web / YouTube */
          <div className="p-3 space-y-3">
            {/* Loading indicator */}
            {activeTab.loadingSearch && (
              <div className="app-card-muted p-3 flex items-center gap-2 text-xs font-bold">
                <RotateCw className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
                <span>
                  Đang tìm kết quả thực tế cho &ldquo;{activeTab.query}&rdquo;...
                </span>
              </div>
            )}

            {/* Honest API fallback notice */}
            {activeTab.searchError && (
              <div className="app-card-muted p-3 border border-amber-400/50 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold flex-1 min-w-0">{activeTab.searchError}</span>
                <button
                  type="button"
                  onClick={handleReload}
                  className="btn-glass-secondary px-2.5 py-1 text-[10px] font-bold cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            )}

            {/* Transparent Multi-Platform Comparison Panel (when Compare mode is ON in tab Tất cả) */}
            {activeTab.source === 'all' && activeTab.compareMode && (
              <div className="app-card-muted p-3 border border-amber-400/60 bg-amber-500/10 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold flex items-center gap-1.5">
                      <Scale className="w-3.5 h-3.5 text-amber-600" />
                      Đối chiếu nhanh đa sàn: &ldquo;{activeTab.query}&rdquo;
                    </p>
                    <p className="text-[10px] app-text-muted mt-0.5 leading-relaxed">
                      Ứng dụng hiện mở trang tìm kiếm công khai chính thức (chưa tích hợp API báo
                      giá trực tiếp của sàn), vì vậy không tạo bảng giá giả. Chạm từng sàn để đối
                      chiếu giá thật theo cùng bộ lọc.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateTab(activeTab.id, (prev) => ({ ...prev, compareMode: false }))}
                    className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    aria-label="Đóng khung đối chiếu"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {activeFilterChips.length > 0 && (
                  <p className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                    Đang áp dụng: {activeFilterChips.join(' · ')}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {visiblePlatformShortcuts.map((p) => {
                    const url = buildPlatformSearchUrl(p.id, activeTab.query, activeTab.filters, customSources);
                    return (
                      <div
                        key={p.id}
                        className="rounded-xl bg-white/75 dark:bg-slate-900/65 border border-white/60 px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold truncate">{p.name}</p>
                          <p className="text-[10px] app-text-muted truncate">Trang tìm kiếm thật</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSelectSource(p.id)}
                            className="btn-glass-3d px-2.5 py-1 text-[10px] font-extrabold cursor-pointer"
                          >
                            Xem tab
                          </button>
                          <button
                            type="button"
                            onClick={() => void nativeOpenOfficialAppOrWeb(url, p.packageName)}
                            className="p-1.5 rounded-lg bg-white/70 dark:bg-slate-800 border border-white/50 cursor-pointer"
                            title={`Mở ${p.name}`}
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quick e-commerce source switchers in Tab Tất cả */}
            {activeTab.source === 'all' && !activeTab.compareMode && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-80">
                    Mở tìm kiếm trực tiếp trên sàn
                  </p>
                  <span className="text-[10px] app-text-muted">Liên kết công khai</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {visiblePlatformShortcuts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectSource(p.id)}
                      className={`rounded-2xl p-2.5 text-left text-white bg-gradient-to-br ${p.accentClass} shadow-md hover:brightness-105 transition cursor-pointer`}
                    >
                      <p className="text-xs font-extrabold truncate">{p.name}</p>
                      <p className="text-[10px] opacity-90 truncate">
                        Tìm &ldquo;{activeTab.query}&rdquo;
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Web results (for Tab Tất cả and Tab Web) */}
            {(activeTab.source === 'all' || activeTab.source === 'web') && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-80 flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5 text-sky-600" />
                    Kết quả Web thực tế
                    {activeTab.webResults.length > 0 ? ` (${activeTab.webResults.length})` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openPageInternally(
                        buildPlatformSearchUrl('web', activeTab.query, activeTab.filters, customSources),
                        `Google: ${activeTab.query}`,
                        'web'
                      )
                    }
                    className="text-[10px] font-extrabold text-sky-700 dark:text-sky-300 underline cursor-pointer"
                  >
                    Mở trang Google
                  </button>
                </div>

                {activeTab.webSummary && (
                  <div className="app-card-muted p-2.5 text-xs leading-relaxed border border-sky-300/40 space-y-2">
                    <p>{activeTab.webSummary}</p>
                    <div className="flex items-center gap-2 pt-1 border-t border-white/30">
                      <button
                        type="button"
                        onClick={() => {
                          const src = activeTab.webResults?.[0]?.domain;
                          const suffix = src ? ` Nguồn tham khảo: ${src}.` : '';
                          speakVietnamese(`${activeTab.webSummary || ''}${suffix}`, {
                            enabled: true,
                            interrupt: true,
                          });
                        }}
                        className="btn-glass-3d min-h-[28px] px-2.5 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Đọc kết quả</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => stopAllSpeech()}
                        className="btn-glass-3d min-h-[28px] px-2.5 text-[11px] font-bold cursor-pointer"
                      >
                        Dừng đọc
                      </button>
                    </div>
                  </div>
                )}

                {activeTab.webNotice && !activeTab.loadingSearch && (
                  <p className="text-[11px] app-text-muted app-card-muted p-2.5">
                    {activeTab.webNotice}
                  </p>
                )}

                {activeTab.source === 'all'
                  ? groupedWebByPlatform.map((group) => (
                      <div key={group.key} className="space-y-1.5">
                        <p className="text-[10px] font-extrabold uppercase opacity-65">
                          {group.label} ({group.items.length})
                        </p>
                        {group.items.map((item, idx) => (
                          <div
                            key={`${item.url}-${idx}`}
                            className="app-card-muted px-3 py-2 flex items-center justify-between gap-2 hover:bg-white/75 dark:hover:bg-slate-800/70 transition"
                          >
                            <button
                              type="button"
                              onClick={() => openPageInternally(item.url, item.title, activeTab.source)}
                              className="text-left min-w-0 flex-1 cursor-pointer"
                            >
                              <p className="text-xs font-extrabold text-sky-800 dark:text-sky-200 line-clamp-1">
                                {item.title}
                              </p>
                              <p className="text-[10px] app-text-muted truncate">{item.domain}</p>
                            </button>
                            <button
                              type="button"
                              onClick={() => void nativeOpenExternalUrl(item.url)}
                              aria-label={`Mở ngoài ${item.title}`}
                              className="p-1.5 rounded-lg hover:bg-white/60 shrink-0 cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ))
                  : activeTab.webResults.map((item, idx) => (
                      <div
                        key={`${item.url}-${idx}`}
                        className="app-card-muted px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-white/75 dark:hover:bg-slate-800/70 transition"
                      >
                        <button
                          type="button"
                          onClick={() => openPageInternally(item.url, item.title, 'web')}
                          className="text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <p className="text-xs font-extrabold text-sky-800 dark:text-sky-200 line-clamp-2">
                            {idx + 1}. {item.title}
                          </p>
                          <p className="text-[10px] app-text-muted truncate mt-0.5">{item.domain}</p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void nativeOpenExternalUrl(item.url)}
                          aria-label={`Mở ngoài ${item.title}`}
                          className="p-1.5 rounded-lg hover:bg-white/60 shrink-0 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                        </button>
                      </div>
                    ))}
              </div>
            )}

            {/* YouTube video results (for Tab Tất cả and Tab YouTube) */}
            {(activeTab.source === 'all' || activeTab.source === 'youtube') && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wide opacity-80 flex items-center gap-1">
                    <Play className="w-3.5 h-3.5 text-red-600" />
                    Video YouTube
                    {activeTab.youtubeResults.length > 0
                      ? ` (${activeTab.youtubeResults.length})`
                      : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openPageInternally(
                        buildPlatformSearchUrl('youtube', activeTab.query, activeTab.filters, customSources),
                        `YouTube: ${activeTab.query}`,
                        'youtube'
                      )
                    }
                    className="text-[10px] font-extrabold text-red-600 dark:text-red-300 underline cursor-pointer"
                  >
                    Mở trang YouTube
                  </button>
                </div>

                {activeTab.youtubeResults.length === 0 && !activeTab.loadingSearch ? (
                  <p className="text-[11px] app-text-muted app-card-muted p-2.5">
                    Chưa lấy được danh sách video YouTube cho từ khóa này. Bạn có thể bấm &ldquo;Mở
                    trang YouTube&rdquo; ở trên.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(activeTab.source === 'all'
                      ? activeTab.youtubeResults.slice(0, 4)
                      : activeTab.youtubeResults
                    ).map((vid) => (
                      <button
                        key={vid.videoId}
                        type="button"
                        onClick={() => openPageInternally(vid.watchUrl, vid.title, 'youtube')}
                        className="app-card-muted overflow-hidden text-left flex gap-2.5 p-2 hover:bg-white/80 dark:hover:bg-slate-800/75 transition cursor-pointer"
                      >
                        <div className="relative w-28 h-16 rounded-xl overflow-hidden bg-slate-900 shrink-0">
                          <img
                            src={vid.thumbnailUrl}
                            alt={vid.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                            <Play className="w-5 h-5 text-white fill-white drop-shadow" />
                          </span>
                        </div>
                        <div className="min-w-0 flex-1 py-0.5">
                          <p className="text-[11px] font-extrabold line-clamp-2 leading-snug">
                            {vid.title}
                          </p>
                          <p className="text-[10px] app-text-muted truncate mt-1">{vid.channel}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {readerOptionsOpen && (
        <div className="shrink-0 mx-2 mb-1 rounded-xl border border-sky-300/50 bg-white/95 dark:bg-slate-900/95 p-2 shadow-lg flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-black">GIỌNG ĐỌC</span>
          <button type="button" onClick={() => { setReaderPersona('gentle_girl'); setReaderOptionsOpen(false); }} className={`rounded-lg px-2 py-1 text-[10px] font-bold ${readerPersona === 'gentle_girl' ? 'bg-sky-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>Nữ nhẹ</button>
          <button type="button" onClick={() => { setReaderPersona('northern_standard'); setReaderOptionsOpen(false); }} className={`rounded-lg px-2 py-1 text-[10px] font-bold ${readerPersona === 'northern_standard' ? 'bg-sky-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>Miền Bắc</button>
          <span className="text-[10px] font-black ml-1">TỐC ĐỘ</span>
          {[0.8, 1, 1.2, 1.4, 1.6].map((rate) => <button key={rate} type="button" onClick={() => { setReaderSpeed(rate); readerRateRef.current = rate; setReaderOptionsOpen(false); }} className={`rounded-lg px-2 py-1 text-[10px] font-bold ${readerSpeed === rate ? 'bg-sky-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>{rate.toFixed(1)}x</button>)}
        </div>
      )}
      {/* Keep this slot mounted: hiding the dock must not resize the native WebView viewport. */}
      <div
        aria-hidden={hideBottomActions || undefined}
        className={`vl-web-bottom-actions shrink-0 grid grid-cols-5 gap-1 border-t border-white/40 bg-white/90 dark:bg-slate-950/90 px-2 py-2 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] ${hideBottomActions ? 'invisible pointer-events-none' : ''}`}
      >
        <button type="button" onClick={() => void handleGoBack()} disabled={!useNativeWv && !activeTab.pageUrl && activeTab.navIndex <= 0} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold disabled:opacity-35"><ArrowLeft className="w-4 h-4" /><span>Quay lại</span></button>
        {readerMode ? <>
          <button type="button" onClick={() => void handleReadPage()} onContextMenu={(e) => { e.preventDefault(); setReaderOptionsOpen((v) => !v); }} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold"><Pause className="w-4 h-4" /><span>{readerPlaying ? 'Tạm dừng' : 'Tiếp tục'}</span></button>
          <button type="button" onClick={handleReaderSpeed} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold"><Gauge className="w-4 h-4" /><span>{readerSpeed.toFixed(1)}x</span></button>
          <button type="button" onClick={handleStopReader} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold text-rose-600"><X className="w-4 h-4" /><span>Tắt</span></button>
        </> : <>
          <button type="button" onClick={() => void handleReadPage()} onContextMenu={(e) => { e.preventDefault(); setReaderOptionsOpen((v) => !v); }} disabled={!activeTab.pageUrl} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold disabled:opacity-35"><BookOpen className="w-4 h-4" /><span>Đọc/Nghe</span></button>
          <button type="button" onClick={() => void handleSaveHighestResolutionImage()} disabled={!activeTab.pageUrl} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold disabled:opacity-35"><ImageIcon className="w-4 h-4" /><span>Lưu hình</span></button>
          <button type="button" onClick={handleCycleTab} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold"><Plus className="w-4 h-4" /><span>Tab</span></button>
        </>}
        <button type="button" onClick={() => { setShowHistory(false); setShowWebSettings((v) => !v); }} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[10px] font-bold"><MoreVertical className="w-4 h-4" /><span>Menu</span></button>
      </div>
    </section>
  );
});

AssistantMiniBrowser.displayName = 'AssistantMiniBrowser';
                                
