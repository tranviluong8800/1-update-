import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Clipboard } from '@capacitor/clipboard';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { normalizeVNPhone } from './format';
import { assertNativeBusinessRecordArrays } from './businessDataValidation';
import {
  audioTaskManager,
  classifySpeechError,
  VoiceMicStage,
} from '../services/audioTaskManager';

export interface InstalledAppInfo {
  profileId?: string;
  profileLabel?: string;
  isClone?: boolean;
  packageName: string;
  name: string;
  isSystem: boolean;
  installed: boolean;
  selected: boolean;
  category: 'social' | 'bank' | 'system' | 'business' | 'delivery' | 'weather' | 'calendar' | 'alarm';
  iconBase64?: string;
}

export interface NativeNotificationEvent {
  uniqueKey?: string;
  profileId?: string;
  notifId?: number;
  postTime?: number;
  packageName: string;
  appName: string;
  sender: string;
  message: string;
  logLine?: string;
  spokenByNative?: boolean;
  assistantWorkOverlayShown?: boolean;
}

export interface PermissionStatusesResult {
  notifications: boolean;
  notificationListener: boolean;
  postNotifications: boolean;
  microphone: boolean;
  background247: boolean;
  batteryUnrestricted: boolean;
  lockScreen: boolean;
  overlay: boolean;
  gps: boolean;
  gpsPermanentlyDenied?: boolean;
  installedApps: boolean;
  contactsAndSms: boolean;
}

export interface DefaultAssistantStatus {
  isDefault: boolean;
  roleAvailable: boolean;
  roleHeld: boolean;
  assistantSetting: string;
  voiceInteractionSetting: string;
  manufacturer: string;
  brand: string;
  model: string;
  androidVersion: string;
  sdkInt: number;
  isHonorOrHuawei: boolean;
  micGranted: boolean;
  batteryIgnored: boolean;
  overlayGranted: boolean;
  notificationListenerEnabled: boolean;
}

export interface BackgroundAssistantStatusSnapshot {
  enabled: boolean;
  assistantEnabled: boolean;
  wakeMicEnabled: boolean;
  lockScreenEnabled: boolean;
  micPaused: boolean;
  inPocketPaused: boolean;
  micPermissionGranted: boolean;
  serviceRunning: boolean;
  assistantOverlayVisible?: boolean;
  assistantBubbleSessionActive?: boolean;
  micFgsActive: boolean;
  audioRecordHealthy: boolean;
  audioRecordError: string;
  wakeLoopMonitoring: boolean;
  /** True while the single AudioRecord capture worker is still alive, including shutdown. */
  audioMonitorThreadAlive?: boolean;
  waitingForWakeWord: boolean;
  notificationPermissionGranted: boolean;
  notificationListenerConnected: boolean;
  customWakeWord: string;
  activeEngineMode: string;
  activeEngineDetail: string;
  kwsAvailable: boolean;
  kwsStatusReason: string;
  dspHardwareSupported: boolean;
  lastWakeTriggerAtMs: number;
  lastWakeTranscript: string;
  reason?: string;
  timestamp?: number;
  ok?: boolean;
}

export interface OfflineKwsTestResult {
  ok: boolean;
  detected?: boolean;
  audioReceived?: boolean;
  peakDb?: number;
  transcript?: string;
  code?: string;
  message: string;
  detail?: string;
}

export interface AdaptiveVoiceTransitionEntry {
  ts: number;
  mode: string;
  reason: string;
}

export interface AdaptiveVoiceDiagnosticsSnapshot {
  sdkInt: number;
  manufacturer: string;
  model: string;
  device: string;
  isHonorOrHuawei: boolean;
  recordAudioGranted: boolean;
  isDefaultAssistant: boolean;
  voiceInteractionServiceConnected: boolean;
  soundTriggerApiPresent: boolean;
  soundTriggerManagerAvailable: boolean;
  soundTriggerModulesCount: number;
  soundTriggerProbeError: string;
  captureAudioHotwordGranted: boolean;
  manageSoundTriggerGranted: boolean;
  bindHotwordDetectionServiceGranted: boolean;
  dspHardwareSupported: boolean;
  audioRecordMinBufferBytes: number;
  audioRecordProbeOk: boolean;
  audioRecordProbeError: string;
  kwsAvailable: boolean;
  kwsStatusReason: string;
  kwsEngineDetail: string;
  activeEngineMode: string;
  activeEngineDetail: string;
  backgroundToggleEnabled: boolean;
  serviceRunning: boolean;
  micFgsActive: boolean;
  inPocketPaused: boolean;
  notificationListenerConnected: boolean;
  transitionHistory: AdaptiveVoiceTransitionEntry[];
  audioRecordHealthy?: boolean;
  audioRecordDisabled?: boolean;
  audioRecordError?: string;
  audioRecordReadSuccessCount?: number;
  audioRecordZeroReadCount?: number;
  audioRecordReadErrorCount?: number;
  audioRecordOpenCount?: number;
  audioRecordActiveSource?: string;
  wakeAudioRecordActive?: boolean;
  wakeLoopMonitoring?: boolean;
  wakeListeningActuallyReady?: boolean;
  offlineKwsDiagnostics?: {
    available?: boolean;
    engineDetail?: string;
    statusReason?: string;
    audioFramesFed?: number;
    recognitionResults?: number;
    wakeMatches?: number;
    feedErrors?: number;
    lastHypothesis?: string;
    lastFeedError?: string;
  };
  summaryNote: string;
  error?: string;
}

export interface NativeVideoTrackInfo {
  groupIndex: number;
  trackIndex: number;
  type: number;
  typeLabel: 'audio' | 'text' | 'video' | 'other';
  supported: boolean;
  selected: boolean;
  label: string;
  language: string;
  mimeType: string;
  codecs: string;
  width: number;
  height: number;
  frameRate: number;
  bitrate: number;
  channelCount: number;
}

export interface NativeVideoTracksResult {
  available: boolean;
  reason?: string;
  error?: string;
  tracks: NativeVideoTrackInfo[];
  videoWidth?: number;
  videoHeight?: number;
  pixelRatio?: number;
  positionMs?: number;
  durationMs?: number;
  playing?: boolean;
  playbackSpeed?: number;
}

export interface NativeGoogleDrivePlugin {
  saveAccessToken(options: { token: string; expiresInSeconds: number; accountUid: string }): Promise<{ saved: boolean; expiresAt?: number; accountUid?: string }>;
  getAccessToken(): Promise<{ token: string; valid: boolean; expiresAt: number; accountUid: string }>;
  clearAccessToken(): Promise<{ cleared: boolean }>;
  request(options: { url: string; method?: string; contentType?: string; body?: string }): Promise<{ status: number; ok: boolean; body: string; contentType?: string; error?: string }>;
}

let nativeVideoSurfaceGeneration = Date.now();

export function nextNativeVideoSurfaceGeneration(): number {
  nativeVideoSurfaceGeneration = Math.max(Date.now(), nativeVideoSurfaceGeneration + 1);
  return nativeVideoSurfaceGeneration;
}

let nativeVideoSurfaceLayoutGeneration = Date.now();

export function nextNativeVideoSurfaceLayoutGeneration(): number {
  nativeVideoSurfaceLayoutGeneration = Math.max(Date.now(), nativeVideoSurfaceLayoutGeneration + 1);
  return nativeVideoSurfaceLayoutGeneration;
}

export interface CommunicationFeatureDiagnosticsSnapshot {
  ok: boolean;
  timestampMs?: number;
  notificationAccessGranted?: boolean;
  notificationListenerConnected?: boolean;
  notificationReaderEnabled?: boolean;
  notificationTtsEnabled?: boolean;
  notificationReadMode?: string;
  notificationTtsInitialized?: boolean;
  notificationTtsInitializing?: boolean;
  notificationTtsSpeaking?: boolean;
  notificationTtsQueueSize?: number;
  unansweredReminderEnabled?: boolean;
  proactiveAssistantEnabled?: boolean;
  unansweredMessageEnabled?: boolean;
  repeatReminderEnabled?: boolean;
  respectDeviceDnd?: boolean;
  microphonePermissionGranted?: boolean;
  audioCoordinatorCreated?: boolean;
  assistantMicMode?: string;
  assistantCommandMicBusy?: boolean;
  assistantSpeechActive?: boolean;
  assistantNativeTtsReady?: boolean;
  assistantTtsError?: string;
  recentMicEvents?: string[];
  unansweredReminderWork?: Array<{ id: string; state: string; attempt: number }>;
  workManagerQueryError?: string;
  voiceDiagnostics?: Record<string, unknown>;
  voiceDiagnosticsError?: string;
  error?: string;
}

export interface ViLuongBridgePlugin {
  notifyWebUiReady: () => Promise<{ ready: boolean }>;
  consumePendingLocalVideo?: () => Promise<{ available: boolean; uri?: string; title?: string; mimeType?: string }>;
  showAppLiveUpdateNotice?: (options: { title?: string; message: string; severity?: string; durationMs?: number }) => Promise<{ posted: boolean; supported?: boolean }>;
  cancelAppLiveUpdateNotice?: () => Promise<{ cancelled: boolean }>;
  openNativeShell?: (options: { uid: string }) => Promise<{ opened: boolean }>;
  consumePendingNativeShellTab?: () => Promise<{ tab?: string }>;
  shareDiagnosticText?: (options: { title?: string; text: string }) => Promise<{ shared: boolean; error?: string }>;
  exportLogcatToFile?: () => Promise<{ saved: boolean; fileName?: string; path?: string; lineCount?: number; bytes?: number; error?: string }>;
  syncWeatherWidgetApiKey?: (options: { apiKey: string }) => Promise<{ ok: boolean }>;
  getWeatherWidgetStyle?: () => Promise<{ ok: boolean; style?: number; widgetCount?: number }>;
  setWeatherWidgetStyle?: (options: { style: number }) => Promise<{ ok: boolean; style?: number; widgetCount?: number }>;
  syncWeatherWidgetWeather?: (options: { city: string; condition: string; tempC: number; tempMaxC?: number | null; tempMinC?: number | null; weatherCode?: number }) => Promise<{ ok: boolean; synced?: boolean; reason?: string }>;
  syncWeatherWidgetReminder?: (options: { text: string }) => Promise<{ ok: boolean }>;
  setWeatherAlertSchedule?: (options: { enabled: boolean; locationLabel?: string; lat?: number; lon?: number }) => Promise<{ ok: boolean; scheduled?: boolean }>;
  setHourlyAnnouncementSchedule?: (options: { hours: number[] }) => Promise<{ ok: boolean; scheduled?: boolean; selectedCount?: number }>;
  requestNotificationAccess: () => Promise<{ granted: boolean; opened?: boolean }>;
  isNotificationAccessEnabled: () => Promise<{ enabled: boolean }>;
  requestPostNotificationsPermission: () => Promise<{ granted: boolean }>;
  requestLocationPermission: () => Promise<{ granted: boolean; permanentlyDenied?: boolean }>;
  openAppSettings: () => Promise<{ opened: boolean }>;
  requestContactsAndSmsPermissions: () => Promise<{ granted: boolean }>;
  pickDeviceContact: () => Promise<{ selected: boolean; name?: string; phone?: string; cancelled?: boolean; empty?: boolean; error?: string }>;
  getPermissionStatuses: () => Promise<PermissionStatusesResult>;
  requestOverlayPermission: () => Promise<{ granted: boolean; opened?: boolean; usedFallback?: boolean }>;
  isOverlayPermissionGranted: () => Promise<{ granted: boolean }>;
  isBatteryOptimizationIgnored: () => Promise<{ ignored: boolean }>;
  isMicrophoneGranted: () => Promise<{ granted: boolean }>;
  requestMicrophonePermission: () => Promise<{ granted: boolean }>;
  setMonitoredPackages: (options: { packages: string[] }) => Promise<{ ok: boolean; count: number }>;
  getInstalledApps: () => Promise<{ apps: InstalledAppInfo[]; profileCount?: number; currentProfileId?: string; profileScanNote?: string }>;
  getInstalledAppInfo?: (options: { packageName: string; profileId?: string }) => Promise<InstalledAppInfo & { found?: boolean }>;
  requestIgnoreBatteryOptimization: () => Promise<{
    requested: boolean;
    opened?: boolean;
    ignored?: boolean;
    usedFallback?: boolean;
  }>;
  openBatteryOptimizationSettings: () => Promise<{
    opened: boolean;
    target?: string;
    ignored?: boolean;
  }>;
  isDeviceLocked: () => Promise<{ locked: boolean }>;
  requestBiometricUnlockForOrders: () => Promise<{ unlocked: boolean }>;
  setLockScreenAssistantConfig: (options: {
    enabled: boolean;
    assistantEnabled?: boolean;
    lockScreenEnabled?: boolean;
    wakeMicEnabled?: boolean;
    micPaused?: boolean;
    tingSoundEnabled?: boolean;
    pocketDetectionEnabled?: boolean;
    sensitivityBoost?: number;
    minNoiseDb?: number;
    silenceTimeoutMs?: number;
    customWakeWord?: string;
  }) => Promise<{
    ok: boolean;
    assistantEnabled?: boolean;
    lockScreenEnabled?: boolean;
    wakeMicEnabled?: boolean;
    micPaused?: boolean;
    tingSoundEnabled?: boolean;
    pocketDetectionEnabled?: boolean;
    inPocketPaused?: boolean;
    silenceTimeoutMs?: number;
    customWakeWord?: string;
  }>;
  getAssistantRuntimeConfig: () => Promise<{
    assistantEnabled: boolean;
    lockScreenEnabled: boolean;
    wakeMicEnabled: boolean;
    micPaused: boolean;
    tingSoundEnabled: boolean;
    pocketDetectionEnabled: boolean;
    inPocketPaused: boolean;
    proximitySupported: boolean;
    sensitivityBoost: number;
    minNoiseDb: number;
    silenceTimeoutMs: number;
    customWakeWord: string;
    serviceRunning: boolean;
  }>;
  isProximitySensorSupported: () => Promise<{
    supported: boolean;
    enabled: boolean;
    inPocket: boolean;
  }>;
  setPocketDetectionConfig: (options: { enabled: boolean }) => Promise<{
    supported: boolean;
    enabled: boolean;
    inPocket: boolean;
    message?: string;
  }>;
  getPocketDetectionState: () => Promise<{
    supported: boolean;
    enabled: boolean;
    inPocket: boolean;
  }>;
  startNativeMusicPlayback?: (options: {
    tracksJson: string;
    startIndex: number;
    volume: number;
  }) => Promise<{ ok: boolean; service?: string; error?: string }>;
  openNativeVideoPlayer?: (options: {
    url: string; title: string; artist?: string; mimeType?: string; generation?: number;
  }) => Promise<{ ok: boolean; player?: string; sourceStaged?: boolean; sourceBytes?: number; sourceUri?: string; error?: string }>;
  pickLocalVideoFromStorage?: () => Promise<{ opened: boolean; cancelled?: boolean; title?: string; mimeType?: string; error?: string }>;
  getAppLifecycleState?: () => Promise<{ appInForeground?: boolean; backgroundPlaybackServiceActive?: boolean }>;
  setWebViewMediaPlaybackActive?: (options: { playing: boolean }) => Promise<{ ok: boolean; active?: boolean; gesturePolicyApplied?: boolean }>;
  getBrowserBackgroundMediaEnabled?: () => Promise<{ ok: boolean; enabled?: boolean }>;
  setBrowserBackgroundMediaEnabled?: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled?: boolean }>;
  startNativeYouTubePlayer?: (options: { videoId: string; autoplay?: boolean; volume?: number; muted?: boolean; playbackRate?: number; startSeconds?: number; generation?: number }) => Promise<{ ok: boolean; player?: string; surface?: string; error?: string }>;
  controlNativeYouTubePlayer?: (options: { action: 'play' | 'pause' | 'stop' | 'seek' | 'volume' | 'mute' | 'unmute' | 'rate' | 'quality'; value?: number; quality?: string }) => Promise<{ ok: boolean; error?: string }>;
  updateNativeYouTubeSurfaceBounds?: (options: { x: number; y: number; width: number; height: number; visible: boolean; generation?: number; pixelRatio?: number }) => Promise<{ ok: boolean; visible?: boolean; stale?: boolean; error?: string }>;
  stopNativeYouTubePlayer?: (options?: { generation?: number }) => Promise<{ ok: boolean; stale?: boolean }>;
  updateNativeVideoSurfaceBounds?: (options: {
    x: number; y: number; width: number; height: number; visible: boolean; generation?: number; pixelRatio?: number;
  }) => Promise<{ ok: boolean; visible?: boolean; stale?: boolean; error?: string }>;
  controlNativeMusicPlayback?: (options: {
    action: 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'seek' | 'volume' | 'duck' | 'unduck' | 'speed' | 'repeatVideo';
    positionMs?: number;
    volume?: number;
    byUser?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  controlNativeVideoPlayback?: (options: {
    action: 'play' | 'pause' | 'stop' | 'seek' | 'volume' | 'duck' | 'unduck' | 'speed' | 'repeatVideo';
    positionMs?: number;
    volume?: number;
    byUser?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  getNativeVideoPlaybackState?: () => Promise<{
    active?: boolean;
    trackId?: string;
    title?: string;
    artist?: string;
    audioPreviewUrl?: string;
    playing?: boolean;
    wantsPlay?: boolean;
    loading?: boolean;
    positionMs?: number;
    durationMs?: number;
    index?: number;
    queueJson?: string;
    error?: string;
    channel?: 'video';
    playbackState?: number;
    playbackStateName?: string;
  }>;
  getNativeMusicPlaybackState?: () => Promise<{
    active?: boolean;
    trackId?: string;
    title?: string;
    artist?: string;
    audioPreviewUrl?: string;
    playing?: boolean;
    wantsPlay?: boolean;
    loading?: boolean;
    positionMs?: number;
    durationMs?: number;
    index?: number;
    queueJson?: string;
    error?: string;
    channel?: 'music' | 'video';
    playbackState?: number;
    playbackStateName?: string;
  }>;
  updateMediaSession: (options: {
    title: string;
    artist?: string;
    channel?: 'music' | 'video';
    playing: boolean;
    loading?: boolean;
    positionMs?: number;
    durationMs?: number;
    hasNext?: boolean;
    hasPrevious?: boolean;
    artworkUrl?: string;
  }) => Promise<{ ok: boolean }>;
  clearMediaSession: () => Promise<{ cleared: boolean }>;
  showLockScreenOverlay: (options: { visible: boolean }) => Promise<{ shown: boolean }>;
  showFloatingBubble: (options: {
    visible?: boolean;
    label?: string;
    trigger?: string;
    remainder?: string;
  }) => Promise<{
    shown: boolean;
    sessionId?: number;
    overlayGranted?: boolean;
    permissionRequired?: boolean;
  }>;
  acknowledgeNativeVoiceCommand: (options: { sessionId: number }) => Promise<{ ok: boolean }>;
  updateFloatingBubbleState: (options: {
    sessionId?: number;
    state: 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';
    text?: string;
  }) => Promise<{ ok: boolean }>;
  dismissFloatingBubble: (options?: { sessionId?: number }) => Promise<{ dismissed: boolean }>;
  getFloatingBubbleState: () => Promise<{
    visible: boolean;
    active: boolean;
    sessionId: number;
    state: string;
    text: string;
    overlayGranted: boolean;
    serviceRunning: boolean;
    micFgsActive: boolean;
  }>;
  openAppByPackage: (options: { packageName: string }) => Promise<{ opened: boolean; error?: string }>;
  openAppByName: (options: { appName: string }) => Promise<{ opened: boolean; error?: string; packageName?: string }>;
  setFlashlight: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled: boolean; error?: string }>;
  setRingerMode: (options: { mode: 'normal' | 'vibrate' | 'silent' }) => Promise<{ ok: boolean; mode?: string; permissionRequired?: boolean; error?: string }>;
  requestRingerPolicyAccess: () => Promise<{ opened: boolean }>;
  openWifiPanel: () => Promise<{ opened: boolean }>;
  openBluetoothSettings: () => Promise<{ opened: boolean }>;
  openSystemSettings: (options: { screen: string }) => Promise<{ opened: boolean; error?: string }>;
  getSystemVolume: (options: { stream: 'media' | 'ring' | 'notification' | 'alarm' | 'call' }) => Promise<{ ok: boolean; value?: number; index?: number; max?: number; error?: string }>;
  setSystemVolume: (options: { stream: 'media' | 'ring' | 'notification' | 'alarm' | 'call'; value: number }) => Promise<{ ok: boolean; value?: number; index?: number; max?: number; error?: string }>;
  enterVideoPictureInPicture?: (options?: { nativeMedia3?: boolean }) => Promise<{ entered: boolean; error?: string }>;
  setVideoPictureInPictureEligible?: (options: { eligible: boolean }) => Promise<{ ok: boolean }>;
  showNativeVideoOverlay?: () => Promise<{ shown: boolean; permissionRequired?: boolean; error?: string }>;
  setImmersiveVideoMode: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled?: boolean; error?: string }>;
  setVideoOrientation: (options: { mode: 'landscape' | 'auto' }) => Promise<{ ok: boolean; mode?: string; error?: string }> ;
  setMediaFullscreenActive: (options: { active: boolean }) => Promise<{ ok: boolean; active?: boolean }>;
  getVideoScreenBrightness: () => Promise<{ ok: boolean; value?: number }>;
  setVideoScreenBrightness: (options: { value: number }) => Promise<{ ok: boolean; error?: string }>;
  setVideoKeepScreenOn?: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled?: boolean; error?: string }>;
  getNativeVideoTracks?: () => Promise<NativeVideoTracksResult>;
  setNativeVideoTrack?: (options: { trackType: number; groupIndex: number; trackIndex: number }) => Promise<{ ok: boolean; error?: string }>;
  captureNativeVideoFrame?: () => Promise<{ saved: boolean; fileName?: string; uri?: string; path?: string; error?: string }>;
  setNativeVideoSubtitleStyle?: (options: { fontSize: number; textColor: string; backgroundColor: string }) => Promise<{ ok: boolean; error?: string }>;
  setNativeVideoResizeMode?: (options: { mode: 'fit' | 'fill' | 'stretch' | 'original' }) => Promise<{ ok: boolean; mode?: string; error?: string }>;
  setNativeVideoDecoderMode?: (options: { mode: 'auto' | 'hardware' | 'software' }) => Promise<{ ok: boolean; mode?: string; appliesOnNextMedia3Session?: boolean; error?: string }>;
  setDeviceAlarm: (options: { hour: number; minute: number; message?: string; dayOffset?: number; weekday?: number }) => Promise<{ ok: boolean; requested?: boolean; dayOffset?: number; dateSpecificSupported?: boolean; fallbackOpened?: boolean; error?: string }>;
  setDeviceTimer: (options: { seconds: number; message?: string }) => Promise<{ ok: boolean; requested?: boolean; fallbackOpened?: boolean; error?: string }>;
  openCalendarEvent: (options: { title: string; startAt: number; endAt: number; description?: string; allDay?: boolean }) => Promise<{ opened: boolean; error?: string }>;
  openClockScreen: (options: { screen: 'alarms' | 'timers' | 'stopwatch' }) => Promise<{ opened: boolean }>;
  getWifiStatus: () => Promise<{ supported: boolean; enabled: boolean; state?: number; error?: string }>;
  openHomeScreen: () => Promise<{ opened: boolean; error?: string }>;
  openSmsComposer: (options: { phone: string; message: string }) => Promise<{ opened: boolean; error?: string }>;
  openZaloChat: (options: { phone: string }) => Promise<{ opened: boolean }>;
  findAndCallContact: (options: {
    query: string;
    fallbackPhone?: string;
  }) => Promise<{
    called: boolean;
    found?: boolean;
    name?: string;
    phone?: string;
    hasPermission?: boolean;
  }>;
  lookupContactPhone: (options: {
    query: string;
    fallbackPhone?: string;
  }) => Promise<{
    found: boolean;
    name: string;
    phone: string;
    hasPermission: boolean;
  }>;
  requestWriteContactsPermission?: () => Promise<{ granted: boolean }>;
  syncCustomerToPhoneContacts?: (options: { name: string; phone: string; address?: string }) => Promise<{
    created: boolean;
    alreadyExists?: boolean;
    contactName?: string;
    permissionRequired?: boolean;
    invalid?: boolean;
    message?: string;
    error?: string;
  }>;
  sendSms: (options: { phone: string; message: string }) => Promise<{ sent: boolean; composerOpened?: boolean; error?: string }>;
  startWakeWordService: () => Promise<{ active: boolean }>;
  stopWakeWordService: () => Promise<{ active: boolean }>;
  getBackgroundAssistantStatus: () => Promise<BackgroundAssistantStatusSnapshot>;
  setBackgroundAssistantEnabled: (options: {
    enabled: boolean;
    reason?: string;
  }) => Promise<BackgroundAssistantStatusSnapshot>;
  setNotificationReaderEnabled?: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled: boolean; assistantEnabled?: boolean }>;
  getQuickSettingsFeatureStates?: () => Promise<{ assistantEnabled: boolean; notificationReaderEnabled: boolean; notificationAccessGranted: boolean }>;
  getCommunicationFeatureDiagnostics?: () => Promise<CommunicationFeatureDiagnosticsSnapshot>;
  getAdaptiveVoiceDiagnostics: () => Promise<AdaptiveVoiceDiagnosticsSnapshot>;
  testOfflineKws: () => Promise<OfflineKwsTestResult>;
  stopOfflineKwsTest: () => Promise<{ ok: boolean; stopping: boolean }>;
  setProactiveNotificationConfig: (options: { enabled: boolean; voiceEnabled: boolean; quietHoursEnabled: boolean; quietStartHour: number; quietEndHour: number; bankTransferEnabled?: boolean; depositDebtEnabled?: boolean; missedCallEnabled?: boolean; unansweredMessageEnabled?: boolean; unansweredMessageReminderEnabled?: boolean; repeatUnansweredMessageReminderEnabled?: boolean; respectDeviceDoNotDisturb?: boolean; messagePackagesCsv?: string }) => Promise<{ ok: boolean; enabled: boolean; voiceEnabled: boolean; quietHoursEnabled: boolean }>;
  cancelUnansweredMessageReminder?: (options: { notificationKey: string }) => Promise<{ ok: boolean }>;
  getBluetoothStatus: () => Promise<{
    supported: boolean;
    enabled: boolean;
    permissionGranted: boolean;
    requiresConnectPermission?: boolean;
    error?: string;
  }>;
  requestEnableBluetooth: () => Promise<{
    supported: boolean;
    enabled: boolean;
    requested: boolean;
    cancelled?: boolean;
    permissionRequired?: boolean;
    error?: string;
  }>;
  getFirebaseAuthDiagnostics: () => Promise<{
    applicationId: string;
    pluginClassPresent: boolean;
    pluginRegisteredInBridge?: boolean;
    googleServicesConfigured: boolean;
    defaultWebClientIdPresent: boolean;
    firebaseAppInitialized: boolean;
    androidProjectId?: string;
    googlePlayServicesStatus?: number;
    googlePlayServicesStatusText?: string;
    googlePlayServicesResolvable?: boolean;
  }>;
  getInternetConnectivity?: () => Promise<{
    supported: boolean;
    hasActiveNetwork: boolean;
    hasInternetCapability: boolean;
    validated: boolean;
    wifi: boolean;
    cellular: boolean;
    connected: boolean;
    error?: string;
  }>;
  scanBluetoothPrinters: () => Promise<{ devices: Array<{ name: string; address: string }> }>;
  printEscPos: (options: { address: string; text: string; escPosBase64?: string }) => Promise<{ printed: boolean }>;
  scanWifiPrinters: () => Promise<{
    supported: boolean;
    printers: Array<{ name: string; ip: string; port: number; serviceType?: string }>;
    error?: string;
  }>;
  testWifiPrinter: (options: { ip: string; port?: number }) => Promise<{
    reachable: boolean;
    latencyMs?: number;
    error?: string;
  }>;
  printOverWifi: (options: {
    ip: string;
    port?: number;
    escPosBase64?: string;
    text?: string;
    copies?: number;
  }) => Promise<{ printed: boolean; error?: string }>;
  printWithAndroidPrintManager: (options: {
    title?: string;
    html?: string;
    imageBase64?: string;
    paperSize?: string;
    orientation?: 'portrait' | 'landscape';
  }) => Promise<{ started: boolean; error?: string }>;
  saveBinaryFileToDevice: (options: {
    fileName: string;
    base64: string;
    mimeType?: string;
    collection?: 'downloads' | 'images';
  }) => Promise<{ saved: boolean; path?: string; error?: string }>;
  downloadDirectMediaUrl: (options: { url: string; fileName: string; mediaType?: 'image' | 'media'; referer?: string }) => Promise<{ started: boolean; downloadId?: number; fileName?: string; error?: string }>;
  sendMediaUrlToExternalDownloader?: (options: { url: string; mediaType: 'audio' | 'video' }) => Promise<{ opened: boolean; target?: string; error?: string }>; 
  openWebDownloads?: () => Promise<{ opened: boolean; error?: string }>;
  openAppNotificationDetails: () => Promise<{ opened: boolean }>;
  isGpsEnabled: () => Promise<{ enabled: boolean }>;
  openLocationSettings: () => Promise<{ opened: boolean }>;
  getCurrentGpsLocation: () => Promise<{
    ok: boolean;
    lat?: number;
    lon?: number;
    accuracy?: number;
    permissionDenied?: boolean;
    message?: string;
  }>;
  openGoogleMapsDirections: (options: {
    originLat?: number;
    originLon?: number;
    originQuery?: string;
    destLat?: number;
    destLon?: number;
    destQuery?: string;
    travelMode?: 'driving' | 'bike' | 'foot' | 'bicycling' | 'walking';
    url?: string;
  }) => Promise<{ opened: boolean; url?: string }>;
  openExternalUrl: (options: { url: string }) => Promise<{ opened: boolean }>;
  startNativeSpeechRecognition: () => Promise<{
    started: boolean;
    unavailable?: boolean;
    permissionDenied?: boolean;
    sessionId?: number;
    errorMessage?: string;
  }>;
  stopNativeSpeechRecognition: (options?: { sessionId?: number }) => Promise<{ stopped: boolean; staleSession?: boolean }>;
  saveSecureApiKeys: (options: { payload: string }) => Promise<{ saved: boolean; encrypted: boolean }>;
  loadSecureApiKeys: () => Promise<{ payload: string; encrypted: boolean; decryptFailed?: boolean }>;
  saveSecureServiceApiKeys: (options: { payload: string }) => Promise<{ saved: boolean; encrypted: boolean }>;
  loadSecureServiceApiKeys: () => Promise<{ payload: string; encrypted: boolean; decryptFailed?: boolean }>;
  clearSecureApiKeys: () => Promise<{ cleared: boolean }>;
  requestAddQuickSettingsTile: () => Promise<{ requested: boolean; message?: string }>;
  replayLastNotificationTenTimes: (options?: {
    fallbackText?: string;
  }) => Promise<{ started: boolean }>;
  syncNotificationTtsConfig: (options: {
    enabled: boolean;
    volume: number;
    persona: string;
    speechRate?: number;
    shareSpeechRateWithNotifications?: boolean;
    readDuringDnd?: boolean;
    readMode?: string;
    customPitch?: number;
    nativeVoiceName?: string;
    ttsEngine?: string;
  }) => Promise<{ ok: boolean; volume?: number; dndActive?: boolean }>;
  getNotificationTtsConfig: () => Promise<{
    hasSavedConfig: boolean;
    volume: number;
    enabled: boolean;
    persona: string;
    speechRate: number;
    shareSpeechRateWithNotifications: boolean;
    readDuringDnd: boolean;
    readMode?: string;
    customPitch?: number;
    nativeVoiceName?: string;
    ttsEngine?: string;
  }>;
  getNativeTtsVoices: () => Promise<{
    ready: boolean;
    currentEngine: string;
    preferredEngine: string;
    activeVoiceName: string;
    selectedVoiceName: string;
    customPitch: number;
    effectivePitch: number;
    effectiveRate: number;
    engines: Array<{ name: string; label: string }>;
    voices: Array<{
      name: string;
      locale: string;
      quality: number;
      networkRequired: boolean;
      isVietnamese: boolean;
    }>;
  }>;
  setNativeTtsVoiceConfig: (options: {
    customPitch?: number;
    nativeVoiceName?: string;
    ttsEngine?: string;
  }) => Promise<{
    ok: boolean;
    customPitch?: number;
    nativeVoiceName?: string;
    ttsEngine?: string;
  }>;
  getRecentNativeNotifications: () => Promise<{
    items: Array<{
      uniqueKey: string;
      profileId?: string;
      notifId: number;
      postTime: number;
      packageName: string;
      appName: string;
      sender: string;
      message: string;
      logLine: string;
      timestamp: number;
      assistantWorkBackgroundHandled?: boolean;
      dndSuppressedAtArrival?: boolean;
    }>;
  }>;
  speakNotificationTts?: (options: { text: string; interruptReplayBatch?: boolean }) => Promise<{ queued: boolean; reason?: string }>;
  speakNativeTts: (options: {
    text: string;
    interrupt?: boolean;
    volume?: number;
    persona?: string;
    speechRate?: number;
    customPitch?: number;
    nativeVoiceName?: string;
    ttsEngine?: string;
    token?: string;
  }) => Promise<{ spoken: boolean }>;
  stopNativeSpeech: () => Promise<{ stopped: boolean }>;
  stopNotificationSpeechOnly: () => Promise<{ stopped: boolean }>;
  stopAssistantSpeechOnly: () => Promise<{ stopped: boolean }>;
  setNotificationPlaybackPaused: (options: { paused: boolean }) => Promise<{ paused: boolean }>;
  setJsTtsSpeaking: (options: { speaking: boolean }) => Promise<{ ok: boolean }>;
  getAudioCoordinatorState: () => Promise<{
    audioState?: string;
    micMode: string;
    commandMicBusy: boolean;
    nativeTtsSpeaking: boolean;
    jsTtsSpeaking: boolean;
    ttsReady?: boolean;
    lastTtsError?: string;
    notificationQueueSize: number;
    assistantQueueSize: number;
    notificationListenerConnected: boolean;
  }>;
  resolveYouTubeTrack: (options: { query: string; limit?: number }) => Promise<{
    ok: boolean;
    items: Array<{
      videoId: string;
      title: string;
      artist: string;
      thumbnailUrl?: string;
      externalUrl?: string;
    }>;
    error?: string;
  }>;
  resolveYouTubeRelatedPage?: (options: { query: string; limit?: number; continuationToken?: string }) => Promise<{
    ok: boolean;
    items: Array<{
      videoId: string;
      title: string;
      artist: string;
      thumbnailUrl?: string;
      externalUrl?: string;
    }>;
    nextPageToken?: string | null;
    error?: string;
  }>;
  getBrowserState?: (options: { stateKey: string }) => Promise<{ found: boolean; payloadJson?: string; updatedAt?: number; error?: string }>;
  saveBrowserState?: (options: { stateKey: string; payloadJson: string }) => Promise<{ ok: boolean; updatedAt?: number; error?: string }>;
  deleteBrowserState?: (options: { stateKey: string }) => Promise<{ ok: boolean; deleted?: boolean; error?: string }>;
  fetchPublicWebUrl?: (options: { url: string; timeoutMs?: number }) => Promise<{
    ok: boolean;
    status: number;
    finalUrl: string;
    contentType: string;
    body: string;
    error?: string;
  }>;
  openYouTubeMedia: (options: {
    videoId?: string;
    query?: string;
    url?: string;
  }) => Promise<{ opened: boolean; method?: string; pendingUnlock?: boolean }>;
  isDefaultAssistant: () => Promise<DefaultAssistantStatus>;
  requestDefaultAssistantRole: () => Promise<{
    isDefault: boolean;
    opened: boolean;
    alreadyDefault?: boolean;
    cancelled?: boolean;
    usedSettingsScreen?: boolean;
  }>;
  openDefaultAssistantSettings: () => Promise<{ opened: boolean; isDefault: boolean }>;
  openHonorBackgroundSettings: () => Promise<{ opened: boolean; target?: string }>;
  openEmbeddedBrowser?: (options: {
    url: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }) => Promise<{ opened: boolean }>;
  setEmbeddedBrowserBounds?: (options: {
    x: number;
    y: number;
    width: number;
    height: number;
    visible: boolean;
  }) => Promise<{ ok: boolean }>;
  setEmbeddedBrowserFullscreen?: (options: { enabled: boolean }) => Promise<{ ok: boolean }>;
  goBackEmbeddedBrowser?: () => Promise<{ navigated: boolean }>;
  goForwardEmbeddedBrowser?: () => Promise<{ ok: boolean }>;
  reloadEmbeddedBrowser?: () => Promise<{ ok: boolean }>;
  stopEmbeddedBrowserLoading?: () => Promise<{ ok: boolean }>;
  setEmbeddedBrowserDesktopMode?: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled?: boolean }>;
  setEmbeddedBrowserAdBlockEnabled?: (options: { enabled: boolean }) => Promise<{ ok: boolean; enabled?: boolean }>;
  getCurrentEmbeddedVideoUrl?: () => Promise<{ url?: string }>;
  evaluateEmbeddedBrowserJavaScript?: (options: { script: string }) => Promise<{ value?: string; ok?: boolean }>;
  translateWebTexts?: (options: { texts: string[] }) => Promise<{ ok?: boolean; translated?: string[]; translatedCount?: number; error?: string }>;
  translateEmbeddedBrowserPage?: (options: { url: string }) => Promise<{ ok: boolean; message?: string }>;
  restoreEmbeddedBrowserTranslation?: (options: { url?: string }) => Promise<{ ok: boolean; message?: string }>;
  cancelEmbeddedBrowserTranslation?: () => Promise<{ ok: boolean }>;
  filterBrowserResults?: (options: { resultsJson: string; filtersJson: string }) => Promise<{ ok: boolean; resultsJson?: string; count?: number; error?: string }>;
  getBrowserDownloadHistory?: () => Promise<{ ok: boolean; itemsJson?: string; error?: string }>;
  syncBrowserTabs?: (options: { activeTabId: string; tabsJson: string }) => Promise<{ ok: boolean; activeTabId?: string; tabCount?: number; error?: string }>;
  syncBrowserBookmarks?: (options: { bookmarksJson: string }) => Promise<{ ok: boolean; count?: number; error?: string }>;
  syncBrowserCustomSources?: (options: { sourcesJson: string }) => Promise<{ ok: boolean; count?: number; error?: string }>;
  resolveAssistantBrowserCommand?: (options: { rawText: string; browserOpen: boolean; currentQuery: string; currentSource: string; customSourcesJson: string }) => Promise<{ handled: boolean; actionJson?: string; error?: string }>;
  closeEmbeddedBrowser?: () => Promise<{ closed: boolean }>;
  pauseEmbeddedBrowserMedia?: () => Promise<{ paused: boolean }>;
  openOfficialAppOrWeb?: (options: {
    packageName?: string;
    url: string;
  }) => Promise<{ opened: boolean }>;
  setSystemBarAppearance?: (options: {
    statusBarColor: string;
    navigationBarColor: string;
    darkIcons: boolean;
  }) => Promise<{ ok: boolean }>;
  addListener: (
    eventName:
      | 'nativeNotification'
      | 'machinePaymentAlertAction'
      | 'nativeVoiceCommand'
      | 'nativeAssistantLocalReply'
      | 'floatingBubbleState'
      | 'nativeTtsState'
      | 'permissionsMayHaveChanged'
      | 'embeddedBrowserEvent'
      | 'videoPipModeChanged'
      | 'nativeVideoActivityActive'
      | 'incomingLocalVideo'
      | 'lockScreenWake'
      | 'deviceLockState'
      | 'ambientNoiseDb'
      | 'pocketStateChanged'
      | 'mediaSessionAction'
      | 'systemMediaVolumeChanged'
      | 'nativeMusicState'
      | 'nativeMediaState'
      | 'nativeYouTubeState'
      | 'nativeSpeechResult'
      | 'nativeSpeechError'
      | 'nativeSpeechEnd'
      | 'nativeSpeechState'
      | 'assistantBackgroundStateChanged'
      | 'quickSettingsFeatureStateChanged',
    listenerFunc: (data: any) => void
  ) => Promise<PluginListenerHandle>;
}

const ViLuongBridge = Capacitor.isNativePlatform()
  ? registerPlugin<ViLuongBridgePlugin>('ViLuongBridge')
  : null;

const NativeGoogleDrive = Capacitor.isNativePlatform()
  ? registerPlugin<NativeGoogleDrivePlugin>('NativeGoogleDrive')
  : null;

const NativeDataMigration = Capacitor.isNativePlatform() ? registerPlugin<NativeDataMigrationPlugin>('NativeDataMigration') : null;

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function nativeShowAppLiveUpdateNotice(options: { title?: string; message: string; severity?: string; durationMs?: number }): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.showAppLiveUpdateNotice) return false;
  try {
    const result = await ViLuongBridge.showAppLiveUpdateNotice(options);
    return Boolean(result?.posted);
  } catch {
    return false;
  }
}

export async function nativeCancelAppLiveUpdateNotice(): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.cancelAppLiveUpdateNotice) return;
  try { await ViLuongBridge.cancelAppLiveUpdateNotice(); } catch { /* Keep UI notice dismissal safe. */ }
}

export interface NativeDatabaseBackupPlugin {
  sharePreMigrationDatabaseBackup: () => Promise<{
    captured: boolean;
    shared: boolean;
    schemaVersion?: number;
    fileName?: string;
    archiveSha256?: string;
    tables?: string;
    error?: string;
  }>;
}

const NativeDatabaseBackup = Capacitor.isNativePlatform()
  ? registerPlugin<NativeDatabaseBackupPlugin>('NativeDatabaseBackup')
  : null;

export async function nativeSharePreMigrationDatabaseBackup() {
  if (!isNativeAndroid() || !NativeDatabaseBackup) {
    return { captured: false, shared: false, error: 'Chức năng chỉ khả dụng trong APK Android.' };
  }
  try {
    return await NativeDatabaseBackup.sharePreMigrationDatabaseBackup();
  } catch (error) {
    return {
      captured: false,
      shared: false,
      error: error instanceof Error ? error.message : 'Không thể chia sẻ bản sao DB.',
    };
  }
}

export interface NativeDataMigrationPlugin {
  syncLocalStorageToRoom: (options: { uid: string; records: { vl_orders: string; vl_customers: string; vl_inventory: string }; replaceExisting?: boolean }) => Promise<{ synced: boolean; orderCount: number; customerCount: number; inventoryCount: number }>;
  syncRoomToLocalStorage: (options: { uid: string }) => Promise<{
    records: { vl_orders: Array<Record<string, unknown>>; vl_customers: Array<Record<string, unknown>>; vl_inventory: Array<Record<string, unknown>> };
    orderCount: number;
    customerCount: number;
    inventoryCount: number;
    businessSnapshotReady: boolean;
    businessDeletedIds: { orders: string[]; customers: string[]; inventory: string[] };
  }>;
  getNativeBusinessSnapshot: (options: { uid: string }) => Promise<{
    uid: string;
    orders: Array<Record<string, unknown>>;
    customers: Array<Record<string, unknown>>;
    inventory: Array<Record<string, unknown>>;
  }>;
  applyNativeBusinessDelta: (options: { uid: string; delta: {
    orders: { upserts: Array<Record<string, unknown>>; deletes: Array<{id:string;expectedVersion?:number}> };
    customers: { upserts: Array<Record<string, unknown>>; deletes: Array<{id:string;expectedVersion?:number}> };
    inventory: { upserts: Array<Record<string, unknown>>; deletes: Array<{id:string;expectedVersion?:number}> };
  } }) => Promise<{
    uid: string;
    applied?: boolean;
    conflict?: boolean;
    message?: string;
    conflicts?: Array<Record<string, unknown>>;
    conflictCount?: number;
    orders?: Array<Record<string, unknown>>;
    customers?: Array<Record<string, unknown>>;
    inventory?: Array<Record<string, unknown>>;
  }>;
  saveNativeOrder: (options: { uid: string; record: Record<string, unknown> }) => Promise<{ saved: boolean; record?: Record<string, unknown> }>;
  recordNativeOrderPayment: (options: { uid: string; orderId: string; receipt: Record<string, unknown> }) => Promise<{ saved: boolean; record: Record<string, unknown> }>;
  deleteNativeOrder: (options: { uid: string; id: string; expectedVersion?: number }) => Promise<{ deleted: boolean; id: string }>;
  saveNativeCustomer: (options: { uid: string; record: Record<string, unknown> }) => Promise<{ saved: boolean; record?: Record<string, unknown> }>;
  deleteNativeCustomer: (options: { uid: string; id: string; expectedVersion?: number }) => Promise<{ deleted: boolean; id: string }>;
  saveNativeInventoryItem: (options: { uid: string; record: Record<string, unknown> }) => Promise<{ saved: boolean; record?: Record<string, unknown> }>;
  deleteNativeInventoryItem: (options: { uid: string; id: string; expectedVersion?: number }) => Promise<{ deleted: boolean; id: string }>;
}

export async function nativeConsumePendingNativeShellTab(): Promise<string> {
  if (!isNativeAndroid() || !ViLuongBridge?.consumePendingNativeShellTab) return '';
  const result = await ViLuongBridge.consumePendingNativeShellTab();
  const tab = String(result?.tab || '');
  return ['orders', 'web', 'assistant', 'notifications', 'history', 'settings'].includes(tab) ? tab : '';
}

export async function nativeOpenNativeShell(uid: string, records: {
  vl_orders: unknown[]; vl_customers: unknown[]; vl_inventory: unknown[];
}): Promise<boolean> {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !ViLuongBridge?.openNativeShell) return false;
  // Publish the latest React lists before mounting Compose. Room stores the complete
  // UID-scoped datasets, so deletions made in React are not resurrected in Native UI.
  const synced = await nativeSyncBusinessRecordsToRoom(normalizedUid, records, true);
  if (!synced) throw new Error('Không đồng bộ được dữ liệu bán hàng vào Room; Native Shell chưa được mở.');
  const result = await ViLuongBridge.openNativeShell({ uid: normalizedUid });
  return Boolean(result?.opened);
}

export async function nativeReadBusinessRecordsFromRoom(uid: string) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.syncRoomToLocalStorage({ uid: normalizedUid });
}

export async function nativeSyncBusinessRecordsToRoom(uid: string, records: {
  vl_orders: unknown[]; vl_customers: unknown[]; vl_inventory: unknown[];
}, replaceExisting = false): Promise<boolean> {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return false;
  // Never serialize a null/missing business collection as "null": Native may
  // interpret that payload as an empty array during an authoritative Room replace.
  assertNativeBusinessRecordArrays(records);
  const result = await NativeDataMigration.syncLocalStorageToRoom({
    uid: normalizedUid,
    records: {
      vl_orders: JSON.stringify(records.vl_orders),
      vl_customers: JSON.stringify(records.vl_customers),
      vl_inventory: JSON.stringify(records.vl_inventory),
    },
    replaceExisting,
  });
  return Boolean(result?.synced);
}

/** Native-authoritative sales CRUD. These methods preserve the React UI and execute business rules in Room. */
export async function nativeGetBusinessSnapshotFromRoom(uid: string) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.getNativeBusinessSnapshot({ uid: normalizedUid });
}

export async function nativeApplyBusinessDelta(uid: string, delta: {
  orders: { upserts: Array<Record<string, unknown>>; deletes: Array<{id:string;expectedVersion?:number}> };
  customers: { upserts: Array<Record<string, unknown>>; deletes: Array<{id:string;expectedVersion?:number}> };
  inventory: { upserts: Array<Record<string, unknown>>; deletes: Array<{id:string;expectedVersion?:number}> };
}) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.applyNativeBusinessDelta({ uid: normalizedUid, delta });
}

export async function nativeSaveOrderToRoom(uid: string, record: Record<string, unknown>) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.saveNativeOrder({ uid: normalizedUid, record });
}

export async function nativeRecordOrderPaymentInRoom(uid: string, orderId: string, receipt: Record<string, unknown>) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.recordNativeOrderPayment({ uid: normalizedUid, orderId, receipt });
}

export async function nativeDeleteOrderFromRoom(uid: string, id: string, expectedVersion?: number) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.deleteNativeOrder({
    uid: normalizedUid,
    id,
    ...(Number.isFinite(expectedVersion) ? { expectedVersion } : {}),
  });
}

export async function nativeSaveCustomerToRoom(uid: string, record: Record<string, unknown>) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.saveNativeCustomer({ uid: normalizedUid, record });
}

export async function nativeDeleteCustomerFromRoom(uid: string, id: string, expectedVersion?: number) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.deleteNativeCustomer({
    uid: normalizedUid,
    id,
    ...(Number.isFinite(expectedVersion) ? { expectedVersion } : {}),
  });
}

export async function nativeSaveInventoryItemToRoom(uid: string, record: Record<string, unknown>) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.saveNativeInventoryItem({ uid: normalizedUid, record });
}

export async function nativeDeleteInventoryItemFromRoom(uid: string, id: string, expectedVersion?: number) {
  const normalizedUid = String(uid || '').trim();
  if (!isNativeAndroid() || !normalizedUid || !NativeDataMigration) return null;
  return NativeDataMigration.deleteNativeInventoryItem({
    uid: normalizedUid,
    id,
    ...(Number.isFinite(expectedVersion) ? { expectedVersion } : {}),
  });
}

/** Tell native startup that React has rendered its first frame and completed app readiness. */
export async function nativeNotifyWebUiReady(): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.notifyWebUiReady) return false;
  try {
    const result = await ViLuongBridge.notifyWebUiReady();
    return Boolean(result?.ready);
  } catch {
    return false;
  }
}

export function getBridge(): ViLuongBridgePlugin | null {
  return ViLuongBridge;
}

export interface BrowserSpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void;
  onerror: (ev?: { error?: string; message?: string }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
}

export type SpeechRecConstructor = new () => BrowserSpeechRecLike;

export function getBrowserSpeechRecCtor(): SpeechRecConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecConstructor;
    webkitSpeechRecognition?: SpeechRecConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function mapAndroidSpeechErrorCode(code: number): string {
  switch (code) {
    case 9: // ERROR_INSUFFICIENT_PERMISSIONS
      return 'not-allowed';
    case 6: // ERROR_SPEECH_TIMEOUT
    case 7: // ERROR_NO_MATCH
      return 'no-speech';
    case 3: // ERROR_AUDIO
      return 'audio-capture';
    case 5: // ERROR_CLIENT
    case 8: // ERROR_RECOGNIZER_BUSY
      return 'aborted';
    case 12: // ERROR_LANGUAGE_NOT_SUPPORTED
    case 13: // ERROR_LANGUAGE_UNAVAILABLE
      return 'language-not-supported';
    case 1: // ERROR_NETWORK_TIMEOUT
    case 2: // ERROR_NETWORK
    case 4: // ERROR_SERVER
    case 10: // ERROR_TOO_MANY_REQUESTS
    case 11: // ERROR_SERVER_DISCONNECTED
    default:
      return 'network';
  }
}

export function createUnifiedSpeechRecCtor(): SpeechRecConstructor | null {
  if (isNativeAndroid() && ViLuongBridge?.startNativeSpeechRecognition) {
    return class NativeSpeechRecognizerWrapper implements BrowserSpeechRecLike {
      lang = 'vi-VN';
      continuous = false;
      interimResults = true;
      onresult: BrowserSpeechRecLike['onresult'] = () => {};
      onerror: BrowserSpeechRecLike['onerror'] = () => {};
      onend: BrowserSpeechRecLike['onend'] = () => {};

      private handles: PluginListenerHandle[] = [];
      private stopped = false;
      private startInFlight = false;
      private activeSessionId: number | null = null;
      // Android has already released the recognizer when it emits a final result.
      // TabAssistant calls stop() synchronously from onresult; do not send a second
      // native stop that can race the next follow-up recognition session.
      private finalResultReceived = false;

      async start() {
        this.stopped = false;
        this.startInFlight = true;
        this.activeSessionId = null;
        this.finalResultReceived = false;
        this.cleanupHandles();
        audioTaskManager.setVoiceMicStage('MIC_STARTED');
        if (!ViLuongBridge) {
          this.startInFlight = false;
          const classified = classifySpeechError({ webError: 'service-not-allowed' });
          audioTaskManager.recordSpeechError(classified);
          this.onerror({ error: classified.webError, message: classified.message });
          this.onend();
          return;
        }
        try {
          const h1 = await ViLuongBridge.addListener(
            'nativeSpeechResult',
            (data: { sessionId?: number; text?: string; isFinal?: boolean }) => {
              if (this.stopped) return;
              if (
                this.activeSessionId !== null &&
                data?.sessionId != null &&
                data.sessionId !== this.activeSessionId
              ) {
                return;
              }
              const transcript = data?.text || '';
              if (!transcript) return;
              if (data?.isFinal) this.finalResultReceived = true;
              audioTaskManager.setVoiceMicStage('SPEECH_RECOGNIZED');
              this.onresult({
                resultIndex: 0,
                results: {
                  length: 1,
                  0: {
                    isFinal: Boolean(data?.isFinal),
                    0: { transcript },
                  },
                },
              });
            }
          );
          if (this.stopped) {
            void h1.remove().catch(() => {});
            this.startInFlight = false;
            return;
          }
          const h2 = await ViLuongBridge.addListener(
            'nativeSpeechError',
            (data: { sessionId?: number; code?: number; message?: string; unavailable?: boolean }) => {
              if (this.stopped) return;
              if (
                this.activeSessionId !== null &&
                data?.sessionId != null &&
                data.sessionId !== this.activeSessionId
              ) {
                return;
              }
              this.cleanupHandles();
              this.activeSessionId = null;
              const code = Number(data?.code ?? 0);
              const classified = classifySpeechError({
                androidCode: code,
                unavailable: Boolean(data?.unavailable),
                message: data?.message,
              });
              audioTaskManager.recordSpeechError(classified);
              this.onerror({
                error: classified.webError,
                message: data?.message || classified.message,
              });
              this.onend();
            }
          );
          if (this.stopped) {
            void h1.remove().catch(() => {});
            void h2.remove().catch(() => {});
            this.startInFlight = false;
            return;
          }
          const h3 = await ViLuongBridge.addListener(
            'nativeSpeechEnd',
            (data: { sessionId?: number }) => {
              if (this.stopped) return;
              if (
                this.activeSessionId !== null &&
                data?.sessionId != null &&
                data.sessionId !== this.activeSessionId
              ) {
                return;
              }
              this.cleanupHandles();
              this.activeSessionId = null;
              if (audioTaskManager.getVoiceMicStage() !== 'ERROR') {
                audioTaskManager.setVoiceMicStage('IDLE');
              }
              this.onend();
            }
          );
          const h4 = await ViLuongBridge.addListener(
            'nativeSpeechState',
            (data: {
              stage?: string;
              sessionId?: number;
              code?: number;
              text?: string;
              message?: string;
              unavailable?: boolean;
            }) => {
              if (this.stopped) return;
              if (
                this.activeSessionId !== null &&
                data?.sessionId != null &&
                data.sessionId !== this.activeSessionId
              ) {
                return;
              }
              const st = String(data?.stage || '').toLowerCase();
              if (st === 'mic_started' && this.activeSessionId === null && data?.sessionId != null) {
                this.activeSessionId = data.sessionId;
              }
              const stageMap: Record<string, VoiceMicStage> = {
                mic_started: 'MIC_STARTED',
                started: 'MIC_LISTENING',
                audio_received: 'MIC_AUDIO_RECEIVED',
                partial: 'SPEECH_RECOGNIZED',
                final: 'SPEECH_RECOGNIZED',
                stopped: 'IDLE',
              };
              if (st === 'error') {
                // The dedicated nativeSpeechError event (or the start() result) owns
                // error delivery. Do not record the same failure twice from diagnostics.
                return;
              }
              if (stageMap[st]) {
                audioTaskManager.setVoiceMicStage(stageMap[st]);
              }
            }
          );
          if (this.stopped) {
            void h1.remove().catch(() => {});
            void h2.remove().catch(() => {});
            void h3.remove().catch(() => {});
            void h4.remove().catch(() => {});
            this.startInFlight = false;
            return;
          }
          this.handles = [h1, h2, h3, h4];

          const res = await ViLuongBridge.startNativeSpeechRecognition();
          this.startInFlight = false;
          if (res?.sessionId != null) {
            this.activeSessionId = res.sessionId;
          }
          if (this.stopped) {
            this.cleanupHandles();
            audioTaskManager.setVoiceMicStage('IDLE');
            if (res?.started) {
              void ViLuongBridge.stopNativeSpeechRecognition?.(
                res.sessionId != null ? { sessionId: res.sessionId } : undefined
              ).catch(() => {});
            }
            return;
          }
          if (!res?.started) {
            this.cleanupHandles();
            const classified = classifySpeechError({
              unavailable: Boolean(res?.unavailable),
              webError: res?.permissionDenied
                ? 'not-allowed'
                : res?.unavailable
                  ? 'unavailable'
                  : 'service-not-allowed',
              message: res?.errorMessage,
            });
            audioTaskManager.recordSpeechError(classified);
            this.onerror({
              error: classified.webError,
              message: res?.errorMessage || classified.message,
            });
            this.onend();
          }
        } catch {
          this.startInFlight = false;
          this.cleanupHandles();
          if (!this.stopped) {
            const classified = classifySpeechError({ webError: 'service-not-allowed' });
            audioTaskManager.recordSpeechError(classified);
            this.onerror({ error: classified.webError, message: classified.message });
            this.onend();
          }
        }
      }

      stop() {
        const sessionId = this.activeSessionId;
        const shouldStopNative = !this.finalResultReceived && (this.startInFlight || sessionId !== null);
        this.stopped = true;
        this.activeSessionId = null;
        this.cleanupHandles();
        audioTaskManager.setVoiceMicStage('IDLE');
        if (shouldStopNative) {
          ViLuongBridge?.stopNativeSpeechRecognition?.(
            sessionId !== null ? { sessionId } : undefined
          ).catch(() => {});
        }
      }

      private cleanupHandles() {
        this.handles.forEach((h) => {
          void h.remove().catch(() => {});
        });
        this.handles = [];
      }
    };
  }

  return getBrowserSpeechRecCtor();
}

export async function nativePickDeviceContact(): Promise<{
  selected: boolean;
  name?: string;
  phone?: string;
  cancelled?: boolean;
  empty?: boolean;
  error?: string;
} | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.pickDeviceContact) return null;
  try {
    return await ViLuongBridge.pickDeviceContact();
  } catch (error) {
    return { selected: false, error: error instanceof Error ? error.message : 'Không mở được danh bạ thiết bị.' };
  }
}

export async function nativeLookupContactPhone(
  query: string,
  fallbackPhone = ''
): Promise<{
  found: boolean;
  name: string;
  phone: string;
  hasPermission: boolean;
} | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.lookupContactPhone) return null;
  try {
    return await ViLuongBridge.lookupContactPhone({ query, fallbackPhone });
  } catch {
    return null;
  }
}

export async function nativeGetRecentNotifications() {
  if (!isNativeAndroid() || !ViLuongBridge?.getRecentNativeNotifications) return [];
  try {
    const result = await ViLuongBridge.getRecentNativeNotifications();
    return Array.isArray(result?.items) ? result.items : [];
  } catch (error) {
    console.warn('[VL-NOTIFICATION-HISTORY] Could not read native notification history', error);
    return [];
  }
}

export async function nativeRequestWriteContactsPermission(): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.requestWriteContactsPermission) return false;
  try {
    const result = await ViLuongBridge.requestWriteContactsPermission();
    return Boolean(result?.granted);
  } catch {
    return false;
  }
}

export async function nativeSyncCustomerToPhoneContacts(name: string, phone: string, address = '') {
  if (!isNativeAndroid() || !ViLuongBridge?.syncCustomerToPhoneContacts) {
    return { created: false, error: 'Tính năng chỉ hỗ trợ trên ứng dụng Android.' };
  }
  try {
    return await ViLuongBridge.syncCustomerToPhoneContacts({ name, phone, address });
  } catch (error) {
    return { created: false, error: error instanceof Error ? error.message : 'Không thể đồng bộ danh bạ.' };
  }
}

export async function nativeCallPhone(phone: string, contactName = ''): Promise<boolean> {
  const cleanPhone = (phone || '').trim();
  const normalizedPhone = normalizeVNPhone(cleanPhone);
  const candidateDigits = normalizedPhone.replace(/[^\d]/g, '') || cleanPhone.replace(/[^\d]/g, '');
  const hasValidPhoneDigits = candidateDigits.length >= 8;
  const safeDialNumber = normalizedPhone || (hasValidPhoneDigits ? cleanPhone.replace(/[^\d+]/g, '') : '');

  if (isNativeAndroid() && ViLuongBridge?.findAndCallContact) {
    try {
      const lookupQuery = (contactName || '').trim() || safeDialNumber;
      if (!lookupQuery && !safeDialNumber) return false;
      const res = await ViLuongBridge.findAndCallContact({
        query: lookupQuery,
        fallbackPhone: safeDialNumber,
      });
      if (res?.called) return true;
    } catch {
      // Fallback below
    }
  }
  if (!safeDialNumber || safeDialNumber.replace(/[^\d]/g, '').length < 8) {
    return false;
  }
  const a = document.createElement('a');
  a.href = `tel:${safeDialNumber}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}

export async function nativeOpenZalo(phone: string): Promise<boolean> {
  const clean = normalizeVNPhone(phone).replace(/[^\d]/g, '');
  if (!clean || clean.length < 10) return false;

  // Trên APK native: chỉ mở Zalo trực tiếp. Không fallback sang trình duyệt,
  // vì trang trung gian zalo.me có thể bị ROM chuyển nhầm sang App Market.
  if (isNativeAndroid()) {
    if (!ViLuongBridge?.openZaloChat) return false;
    try {
      const res = await ViLuongBridge.openZaloChat({ phone: clean });
      return Boolean(res?.opened);
    } catch {
      return false;
    }
  }

  // Bản web/preview vẫn dùng link hồ sơ chuẩn theo số điện thoại.
  return await nativeOpenExternalUrl(`https://zalo.me/${clean}`);
}

export async function nativeSetFlashlight(enabled: boolean): Promise<{ ok: boolean; enabled?: boolean; permissionRequired?: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setFlashlight) return { ok: false, error: 'Chức năng chỉ hỗ trợ trên Android.' };
  try { return await ViLuongBridge.setFlashlight({ enabled }); }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Không điều khiển được đèn pin.' }; }
}

export async function nativeSetRingerMode(mode: 'normal' | 'vibrate' | 'silent'): Promise<{ ok: boolean; mode?: string; permissionRequired?: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setRingerMode) return { ok: false, error: 'Chức năng chỉ hỗ trợ trên Android.' };
  try { return await ViLuongBridge.setRingerMode({ mode }); }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Không đổi được chế độ chuông.' }; }
}

export async function nativeRequestRingerPolicyAccess() {
  if (!isNativeAndroid() || !ViLuongBridge?.requestRingerPolicyAccess) return false;
  try { return (await ViLuongBridge.requestRingerPolicyAccess()).opened; } catch { return false; }
}

export async function nativeOpenWifiPanel() {
  if (!isNativeAndroid() || !ViLuongBridge?.openWifiPanel) return false;
  try { return (await ViLuongBridge.openWifiPanel()).opened; } catch { return false; }
}

export async function nativeGetWifiStatus() {
  if (!isNativeAndroid() || !ViLuongBridge?.getWifiStatus) return null;
  try { return await ViLuongBridge.getWifiStatus(); } catch { return null; }
}

export async function nativeOpenHomeScreen() {
  if (!isNativeAndroid() || !ViLuongBridge?.openHomeScreen) return false;
  try { return Boolean((await ViLuongBridge.openHomeScreen()).opened); } catch { return false; }
}

export async function nativeOpenBluetoothSettings() {
  if (!isNativeAndroid() || !ViLuongBridge?.openBluetoothSettings) return false;
  try { return (await ViLuongBridge.openBluetoothSettings()).opened; } catch { return false; }
}

export async function nativeOpenSystemSettings(screen: string): Promise<{ opened: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.openSystemSettings) {
    return { opened: false, error: 'Chức năng cài đặt hệ thống chỉ hỗ trợ trên Android.' };
  }
  try { return await ViLuongBridge.openSystemSettings({ screen }); }
  catch (e) { return { opened: false, error: e instanceof Error ? e.message : 'Không mở được trang Cài đặt.' }; }
}

export async function nativeGetSystemVolume(stream: 'media' | 'ring' | 'notification' | 'alarm' | 'call') {
  if (!isNativeAndroid() || !ViLuongBridge?.getSystemVolume) return null;
  try { return await ViLuongBridge.getSystemVolume({ stream }); } catch { return null; }
}

export async function nativeSetSystemVolume(
  stream: 'media' | 'ring' | 'notification' | 'alarm' | 'call', value: number
): Promise<{ ok: boolean; value?: number; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setSystemVolume) {
    return { ok: false, error: 'Điều khiển âm lượng hệ thống chỉ hỗ trợ trên Android.' };
  }
  try { return await ViLuongBridge.setSystemVolume({ stream, value: Math.max(0, Math.min(100, Math.round(value))) }); }
  catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Không điều chỉnh được âm lượng hệ thống.' }; }
}

export async function nativeSetDeviceAlarm(options: {
  hour: number; minute: number; message?: string; dayOffset?: number; weekday?: number;
}) {
  if (!isNativeAndroid() || !ViLuongBridge?.setDeviceAlarm) {
    return { ok: false, requested: false, error: 'Đặt báo thức cần ứng dụng Android.' };
  }
  try { return await ViLuongBridge.setDeviceAlarm(options); }
  catch (e) { return { ok: false, requested: false, error: e instanceof Error ? e.message : 'Không gửi được lệnh đặt báo thức.' }; }
}

export async function nativeSetDeviceTimer(options: { seconds: number; message?: string }) {
  if (!isNativeAndroid() || !ViLuongBridge?.setDeviceTimer) {
    return { ok: false, requested: false, error: 'Hẹn giờ cần ứng dụng Android.' };
  }
  try { return await ViLuongBridge.setDeviceTimer(options); }
  catch (e) { return { ok: false, requested: false, error: e instanceof Error ? e.message : 'Không gửi được lệnh hẹn giờ.' }; }
}


export async function nativeOpenCalendarEvent(options: { title: string; startAt: number; endAt: number; description?: string; allDay?: boolean }) {
  if (!isNativeAndroid() || !ViLuongBridge?.openCalendarEvent) return { opened: false, error: 'Tạo sự kiện lịch cần ứng dụng Android.' };
  try { return await ViLuongBridge.openCalendarEvent(options); } catch (e) { return { opened: false, error: e instanceof Error ? e.message : 'Không mở được lịch.' }; }
}
export async function nativeOpenClockScreen(screen: 'alarms' | 'timers' | 'stopwatch') {
  if (!isNativeAndroid() || !ViLuongBridge?.openClockScreen) return false;
  try { return Boolean((await ViLuongBridge.openClockScreen({ screen })).opened); } catch { return false; }
}

export async function nativeOpenSmsComposer(phone: string, message: string) {
  if (!isNativeAndroid() || !ViLuongBridge?.openSmsComposer) return { opened: false, error: 'Chức năng chỉ hỗ trợ trên Android.' };
  try { return await ViLuongBridge.openSmsComposer({ phone, message }); }
  catch (e) { return { opened: false, error: e instanceof Error ? e.message : 'Không mở được trình soạn SMS.' }; }
}

export async function nativeOpenApp(
  appName: string
): Promise<{ opened: boolean; note: string }> {
  const clean = (appName || '').trim();
  const lower = clean.toLowerCase();
  const pkgMap: Array<{ keywords: string[]; pkg: string; label: string; web: string }> = [
    { keywords: ['youtube music', 'yt music', 'ytmusic'], pkg: 'com.google.android.apps.youtube.music', label: 'YouTube Music', web: 'https://music.youtube.com' },
    { keywords: ['zalo'], pkg: 'com.zing.zalo', label: 'Zalo', web: 'https://chat.zalo.me' },
    { keywords: ['messenger'], pkg: 'com.facebook.orca', label: 'Messenger', web: 'https://www.messenger.com' },
    { keywords: ['facebook', 'fb'], pkg: 'com.facebook.katana', label: 'Facebook', web: 'https://www.facebook.com' },
    { keywords: ['youtube'], pkg: 'com.google.android.youtube', label: 'YouTube', web: 'https://www.youtube.com' },
    { keywords: ['tiktok'], pkg: 'com.ss.android.ugc.trill', label: 'TikTok', web: 'https://www.tiktok.com' },
    { keywords: ['google maps', 'maps', 'bản đồ', 'ban do'], pkg: 'com.google.android.apps.maps', label: 'Google Maps', web: 'https://maps.google.com' },
    { keywords: ['vietcombank', 'vcb'], pkg: 'com.VCB', label: 'VCB Digibank', web: 'https://vcbdigibank.vietcombank.com.vn' },
    { keywords: ['mbbank', 'mb bank'], pkg: 'com.mbmobile', label: 'MB Bank', web: 'https://mbbank.com.vn' },
    { keywords: ['techcombank', 'tcb'], pkg: 'vn.com.techcombank.bb.app', label: 'Techcombank', web: 'https://techcombank.com' },
    { keywords: ['momo'], pkg: 'com.mservice.momotransfer', label: 'MoMo', web: 'https://momo.vn' },
  ];

  const matched = pkgMap.find((m) => m.keywords.some((k) => lower.includes(k)));
  if (isNativeAndroid() && ViLuongBridge?.openAppByPackage && matched) {
    try {
      const res = await ViLuongBridge.openAppByPackage({ packageName: matched.pkg });
      if (res?.opened) {
        return { opened: true, note: `Đã mở ứng dụng ${matched.label}` };
      }
    } catch {
      // Fallback below
    }
  }

  if (isNativeAndroid() && ViLuongBridge?.openAppByName && clean) {
    try {
      const result = await ViLuongBridge.openAppByName({ appName: clean });
      if (result?.opened) return { opened: true, note: `Đã mở ứng dụng ${clean}.` };
      if (result?.error) return { opened: false, note: `Không mở được ${clean}: ${result.error}` };
    } catch (e) {
      return { opened: false, note: `Không mở được ${clean}: ${e instanceof Error ? e.message : 'Android từ chối thao tác.'}` };
    }
  }
  if (matched) {
    await nativeOpenExternalUrl(matched.web);
    return { opened: true, note: `Đang mở ${matched.label}` };
  }
  return { opened: false, note: `Chưa tìm thấy ứng dụng "${clean}" trên thiết bị.` };
}

export async function nativeGetCurrentGpsLocation(): Promise<{
  ok: boolean;
  lat?: number;
  lon?: number;
  accuracy?: number;
  permissionDenied?: boolean;
  message?: string;
} | null> {
  if (!ViLuongBridge?.getCurrentGpsLocation) return null;
  try {
    return await ViLuongBridge.getCurrentGpsLocation();
  } catch {
    return null;
  }
}

export async function nativeGetCurrentGps(): Promise<{
  ok: boolean;
  lat?: number;
  lon?: number;
  accuracy?: number;
  permissionDenied?: boolean;
  gpsDisabled?: boolean;
  message?: string;
}> {
  if (isNativeAndroid()) {
    const enabled = await nativeIsGpsEnabled();
    if (enabled === false) {
      return {
        ok: false,
        gpsDisabled: true,
        message: 'GPS / Vị trí trên điện thoại đang tắt. Anh vui lòng bật Vị trí để định vị.',
      };
    }

    try {
      const perms = await Geolocation.checkPermissions();
      if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
          return {
            ok: false,
            permissionDenied: true,
            message: 'Chưa cấp quyền Vị trí (GPS) cho ứng dụng.',
          };
        }
      }
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 15000,
      });
      if (pos?.coords) {
        return {
          ok: true,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
      }
    } catch {
      // Fallback to native Android LocationManager plugin
    }

    const nativeLoc = await nativeGetCurrentGpsLocation();
    if (nativeLoc) return nativeLoc;
  }

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            ok: true,
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          });
        },
        (err) => {
          resolve({
            ok: false,
            permissionDenied: err.code === 1,
            message:
              err.code === 1
                ? 'Trình duyệt hoặc máy chưa cấp quyền Vị trí (GPS).'
                : 'Không bắt được tín hiệu GPS lúc này.',
          });
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
      );
    });
  }

  return { ok: false, message: 'Thiết bị không hỗ trợ định vị GPS.' };
}

export async function nativeIsGpsEnabled(): Promise<boolean | null> {
  if (!ViLuongBridge?.isGpsEnabled) return null;
  try {
    const res = await ViLuongBridge.isGpsEnabled();
    return Boolean(res?.enabled);
  } catch {
    return null;
  }
}

export async function nativeOpenLocationSettings(): Promise<boolean> {
  if (!ViLuongBridge?.openLocationSettings) return false;
  try {
    const res = await ViLuongBridge.openLocationSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function nativeOpenAppSettings(): Promise<boolean> {
  if (!ViLuongBridge?.openAppSettings) return false;
  try {
    const res = await ViLuongBridge.openAppSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export interface OpenGoogleMapsOptions {
  origin?: string;
  originLat?: number;
  originLon?: number;
  destination?: string;
  destLat?: number;
  destLon?: number;
  destQuery?: string;
  travelMode?: 'driving' | 'bike' | 'foot' | 'bicycling' | 'walking';
}

export function buildGoogleMapsDirectionsUrl(options: OpenGoogleMapsOptions): string {
  const rawDestText = (options.destination || options.destQuery || '').trim();
  const dest =
    options.destLat != null && options.destLon != null
      ? `${options.destLat},${options.destLon}`
      : encodeURIComponent(rawDestText);
  const rawOriginText = (options.origin || '').trim();
  const origin =
    options.originLat != null && options.originLon != null
      ? `&origin=${options.originLat},${options.originLon}`
      : rawOriginText
        ? `&origin=${encodeURIComponent(rawOriginText)}`
        : '';
  const mode =
    options.travelMode === 'bike' || options.travelMode === 'bicycling'
      ? 'bicycling'
      : options.travelMode === 'foot' || options.travelMode === 'walking'
        ? 'walking'
        : 'driving';
  return `https://www.google.com/maps/dir/?api=1${origin}&destination=${dest}&travelmode=${mode}`;
}

export interface OpenGoogleMapsResult {
  opened: boolean;
  copied: boolean;
  url: string;
  method?: 'app' | 'browser' | 'location' | 'clipboard';
  message: string;
}

export async function openGoogleMaps(
  options: OpenGoogleMapsOptions
): Promise<OpenGoogleMapsResult> {
  const url = buildGoogleMapsDirectionsUrl(options);
  const destMissing =
    options.destLat == null &&
    options.destLon == null &&
    !(options.destination || options.destQuery || '').trim();

  if (destMissing) {
    return {
      opened: false,
      copied: false,
      url,
      message: 'Chưa có địa chỉ khách hàng để chỉ đường.',
    };
  }

  // 1. Try @capacitor/app openUrl if available at runtime, plus native Google Maps Android Intent
  try {
    const capAppAny = CapacitorApp as unknown as {
      openUrl?: (opts: { url: string }) => Promise<{ completed?: boolean } | void>;
    };
    if (typeof capAppAny?.openUrl === 'function') {
      await capAppAny.openUrl({ url });
      return {
        opened: true,
        copied: false,
        url,
        method: 'app',
        message: 'Đang mở chỉ đường trong Google Maps...',
      };
    }
  } catch {
    // Continue to native Intent / Browser
  }

  if (isNativeAndroid() && ViLuongBridge?.openGoogleMapsDirections) {
    try {
      const res = await ViLuongBridge.openGoogleMapsDirections({
        originLat: options.originLat,
        originLon: options.originLon,
        originQuery: options.origin,
        destLat: options.destLat,
        destLon: options.destLon,
        destQuery: options.destination || options.destQuery,
        travelMode: options.travelMode || 'driving',
        url,
      });
      if (res?.opened) {
        return {
          opened: true,
          copied: false,
          url,
          method: 'app',
          message: 'Đang mở chỉ đường trong Google Maps...',
        };
      }
    } catch {
      // Continue to Browser.open
    }
  }

  // 2. Try @capacitor/browser
  try {
    await Browser.open({ url });
    return {
      opened: true,
      copied: false,
      url,
      method: 'browser',
      message: 'Đang mở chỉ đường Google Maps trong trình duyệt...',
    };
  } catch {
    // Continue to location.href
  }

  // 3. Fallback location.href (no window.open)
  try {
    if (typeof window !== 'undefined' && window.location) {
      window.location.href = url;
      return {
        opened: true,
        copied: false,
        url,
        method: 'location',
        message: 'Đang chuyển tới Google Maps...',
      };
    }
  } catch {
    // Continue to Clipboard fallback
  }

  // 4. All open attempts failed -> copy URL to clipboard + notify
  let copied = false;
  try {
    await Clipboard.write({ string: url });
    copied = true;
  } catch {
    try {
      await navigator.clipboard?.writeText(url);
      copied = true;
    } catch {
      copied = false;
    }
  }

  return {
    opened: false,
    copied,
    url,
    method: 'clipboard',
    message: copied
      ? 'Không mở được Google Maps trực tiếp — đã sao chép link chỉ đường vào bộ nhớ tạm để anh dán mở.'
      : 'Không thể mở Google Maps lúc này. Anh kiểm tra trình duyệt hoặc cài đặt ứng dụng Google Maps.',
  };
}

export async function nativeOpenGoogleMapsDirections(options: {
  originLat?: number;
  originLon?: number;
  originQuery?: string;
  destLat?: number;
  destLon?: number;
  destQuery?: string;
  travelMode?: 'driving' | 'bike' | 'foot';
}): Promise<boolean> {
  const res = await openGoogleMaps(options);
  return res.opened;
}

export async function nativeOpenExternalUrl(url: string): Promise<boolean> {
  const safe = (url || '').trim();
  if (!safe.startsWith('https://') && !safe.startsWith('http://')) return false;
  if (isNativeAndroid() && ViLuongBridge?.openExternalUrl) {
    try {
      const res = await ViLuongBridge.openExternalUrl({ url: safe });
      if (res?.opened) return true;
    } catch {
      // Fallback below
    }
  }
  try {
    await Browser.open({ url: safe });
    return true;
  } catch {
    if (typeof window !== 'undefined') {
      window.location.href = safe;
      return true;
    }
    return false;
  }
}

export async function nativeSetMonitoredPackages(packages: string[]): Promise<void> {
  if (!ViLuongBridge?.setMonitoredPackages) return;
  try {
    await ViLuongBridge.setMonitoredPackages({ packages });
  } catch {
    // Ignore on preview/older native shells
  }
}

export async function nativeReplayLastNotificationTenTimes(
  fallbackText?: string
): Promise<boolean> {
  if (!ViLuongBridge?.replayLastNotificationTenTimes) return false;
  try {
    const res = await ViLuongBridge.replayLastNotificationTenTimes({ fallbackText });
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

export async function nativeSyncNotificationTtsConfig(options: {
  enabled: boolean;
  volume: number;
  persona: string;
  speechRate?: number;
  shareSpeechRateWithNotifications?: boolean;
  readDuringDnd?: boolean;
  readMode?: string;
  customPitch?: number;
  nativeVoiceName?: string;
  ttsEngine?: string;
}): Promise<{ ok: boolean; volume?: number; dndActive?: boolean } | null> {
  if (!ViLuongBridge?.syncNotificationTtsConfig) return null;
  try {
    return await ViLuongBridge.syncNotificationTtsConfig(options);
  } catch {
    return null;
  }
}

export async function nativeGetNotificationTtsConfig(): Promise<{
  hasSavedConfig: boolean;
  volume: number;
  enabled: boolean;
  persona: string;
  speechRate: number;
  shareSpeechRateWithNotifications: boolean;
  readDuringDnd: boolean;
  readMode?: string;
  customPitch?: number;
  nativeVoiceName?: string;
  ttsEngine?: string;
} | null> {
  if (!ViLuongBridge?.getNotificationTtsConfig) return null;
  try {
    return await ViLuongBridge.getNotificationTtsConfig();
  } catch {
    return null;
  }
}

export async function nativeGetNativeTtsVoices() {
  if (!isNativeAndroid() || !ViLuongBridge?.getNativeTtsVoices) return null;
  try {
    return await ViLuongBridge.getNativeTtsVoices();
  } catch {
    return null;
  }
}

export async function nativeSetNativeTtsVoiceConfig(options: {
  customPitch?: number;
  nativeVoiceName?: string;
  ttsEngine?: string;
}) {
  if (!isNativeAndroid() || !ViLuongBridge?.setNativeTtsVoiceConfig) return null;
  try {
    return await ViLuongBridge.setNativeTtsVoiceConfig(options);
  } catch {
    return null;
  }
}

export async function nativeGetBluetoothStatus(): Promise<{
  supported: boolean;
  enabled: boolean;
  permissionGranted: boolean;
  requiresConnectPermission?: boolean;
  error?: string;
} | null> {
  if (!ViLuongBridge?.getBluetoothStatus) return null;
  try {
    return await ViLuongBridge.getBluetoothStatus();
  } catch {
    return null;
  }
}

export async function nativeRequestEnableBluetooth(): Promise<{
  supported: boolean;
  enabled: boolean;
  requested: boolean;
  cancelled?: boolean;
  permissionRequired?: boolean;
  error?: string;
} | null> {
  if (!ViLuongBridge?.requestEnableBluetooth) return null;
  try {
    return await ViLuongBridge.requestEnableBluetooth();
  } catch (err) {
    return {
      supported: true,
      enabled: false,
      requested: false,
      error: err instanceof Error ? err.message : 'Không yêu cầu được bật Bluetooth',
    };
  }
}

export async function nativeSaveGoogleDriveAccessToken(
  token: string,
  expiresInSeconds: number,
  accountUid: string
): Promise<boolean> {
  if (!isNativeAndroid() || !NativeGoogleDrive) return false;
  try {
    const result = await NativeGoogleDrive.saveAccessToken({ token, expiresInSeconds, accountUid });
    return Boolean(result?.saved);
  } catch {
    return false;
  }
}

export async function nativeGetGoogleDriveAccessToken(): Promise<{
  token: string;
  valid: boolean;
  expiresAt: number;
  accountUid: string;
} | null> {
  if (!isNativeAndroid() || !NativeGoogleDrive) return null;
  try {
    return await NativeGoogleDrive.getAccessToken();
  } catch {
    return null;
  }
}

export async function nativeClearGoogleDriveAccessToken(): Promise<boolean> {
  if (!isNativeAndroid() || !NativeGoogleDrive) return false;
  try {
    return Boolean((await NativeGoogleDrive.clearAccessToken()).cleared);
  } catch {
    return false;
  }
}

export async function nativeGoogleDriveRequest(options: {
  url: string;
  method?: string;
  contentType?: string;
  body?: string;
}): Promise<{ status: number; ok: boolean; body: string; contentType?: string; error?: string } | null> {
  if (!isNativeAndroid() || !NativeGoogleDrive) return null;
  try {
    return await NativeGoogleDrive.request(options);
  } catch (error) {
    return {
      status: 0,
      ok: false,
      body: '',
      error: error instanceof Error ? error.message : 'Không gửi được yêu cầu Google Drive Native.',
    };
  }
}

export async function nativeGoogleCalendarRequest(options: {
  url: string;
  method?: string;
  contentType?: string;
  body?: string;
}): Promise<{ status: number; ok: boolean; body: string; contentType?: string; error?: string } | null> {
  if (!isNativeAndroid() || !NativeGoogleDrive) return null;
  try {
    return await NativeGoogleDrive.request(options);
  } catch (error) {
    return {
      status: 0,
      ok: false,
      body: '',
      error: error instanceof Error ? error.message : 'Không gửi được yêu cầu Google Calendar Native.',
    };
  }
}

export async function nativeGooglePeopleRequest(options: {
  url: string;
  method?: string;
  contentType?: string;
  body?: string;
}): Promise<{ status: number; ok: boolean; body: string; contentType?: string; error?: string } | null> {
  if (!isNativeAndroid() || !NativeGoogleDrive) return null;
  try {
    return await NativeGoogleDrive.request(options);
  } catch (error) {
    return {
      status: 0,
      ok: false,
      body: '',
      error: error instanceof Error ? error.message : 'Không gửi được yêu cầu Google Contacts Native.',
    };
  }
}

export async function nativeGetFirebaseAuthDiagnostics() {
  if (!ViLuongBridge?.getFirebaseAuthDiagnostics) return null;
  try {
    return await ViLuongBridge.getFirebaseAuthDiagnostics();
  } catch {
    return null;
  }
}

export async function nativeGetInternetConnectivity() {
  if (!isNativeAndroid() || !ViLuongBridge?.getInternetConnectivity) return null;
  try {
    return await ViLuongBridge.getInternetConnectivity();
  } catch {
    return null;
  }
}

export async function nativeGetInstalledAppInfo(
  packageName: string,
  profileId?: string
): Promise<InstalledAppInfo | null> {
  const cleanPackage = String(packageName || '').trim();
  if (!cleanPackage || !ViLuongBridge?.getInstalledAppInfo) return null;
  try {
    const result = await ViLuongBridge.getInstalledAppInfo({
      packageName: cleanPackage,
      profileId,
    });
    if (!result || !result.packageName) return null;
    return {
      profileId: String(result.profileId || profileId || '0'),
      profileLabel: result.profileLabel,
      isClone: Boolean(result.isClone),
      packageName: String(result.packageName),
      name: String(result.name || result.packageName),
      isSystem: Boolean(result.isSystem),
      installed: result.installed !== false,
      selected: false,
      category: result.category || 'business',
      iconBase64: result.iconBase64,
    };
  } catch {
    return null;
  }
}

export async function nativeGetRecentNativeNotifications() {
  if (!ViLuongBridge?.getRecentNativeNotifications) return [];
  try {
    const res = await ViLuongBridge.getRecentNativeNotifications();
    return Array.isArray(res?.items) ? res.items : [];
  } catch {
    return [];
  }
}

export async function nativeSpeakNativeTts(
  text: string,
  interrupt = true,
  options?: {
    volume?: number;
    persona?: string;
    speechRate?: number;
    customPitch?: number;
    nativeVoiceName?: string;
    ttsEngine?: string;
    token?: string;
  }
): Promise<boolean> {
  if (!ViLuongBridge?.speakNativeTts) return false;
  try {
    const res = await ViLuongBridge.speakNativeTts({
      text,
      interrupt,
      volume: options?.volume,
      persona: options?.persona,
      speechRate: options?.speechRate,
      customPitch: options?.customPitch,
      nativeVoiceName: options?.nativeVoiceName,
      ttsEngine: options?.ttsEngine,
      token: options?.token,
    });
    return Boolean(res?.spoken);
  } catch {
    return false;
  }
}

export async function nativeStopNativeSpeech(): Promise<void> {
  if (!ViLuongBridge?.stopNativeSpeech) return;
  try {
    await ViLuongBridge.stopNativeSpeech();
  } catch {
    // Ignore on web preview
  }
}

export function nativeSetJsTtsSpeaking(speaking: boolean): void {
  if (!ViLuongBridge?.setJsTtsSpeaking) return;
  void ViLuongBridge.setJsTtsSpeaking({ speaking }).catch(() => {});
}

export async function nativeGetAudioCoordinatorState() {
  if (!ViLuongBridge?.getAudioCoordinatorState) return null;
  try {
    return await ViLuongBridge.getAudioCoordinatorState();
  } catch {
    return null;
  }
}

export async function nativeGetDefaultAssistantStatus(): Promise<DefaultAssistantStatus | null> {
  if (!ViLuongBridge?.isDefaultAssistant) return null;
  try {
    return await ViLuongBridge.isDefaultAssistant();
  } catch {
    return null;
  }
}

export async function nativeRequestDefaultAssistantRole(): Promise<{
  isDefault: boolean;
  opened: boolean;
  alreadyDefault?: boolean;
  cancelled?: boolean;
  usedSettingsScreen?: boolean;
} | null> {
  if (!ViLuongBridge?.requestDefaultAssistantRole) return null;
  try {
    return await ViLuongBridge.requestDefaultAssistantRole();
  } catch {
    return null;
  }
}

export async function nativeOpenDefaultAssistantSettings(): Promise<{
  opened: boolean;
  isDefault: boolean;
} | null> {
  if (!ViLuongBridge?.openDefaultAssistantSettings) return null;
  try {
    return await ViLuongBridge.openDefaultAssistantSettings();
  } catch {
    return null;
  }
}

export async function nativeOpenHonorBackgroundSettings(): Promise<{
  opened: boolean;
  target?: string;
} | null> {
  if (!ViLuongBridge?.openHonorBackgroundSettings) return null;
  try {
    return await ViLuongBridge.openHonorBackgroundSettings();
  } catch {
    return null;
  }
}

export async function nativeOpenBatteryOptimizationSettings(): Promise<{
  opened: boolean;
  target?: string;
  ignored?: boolean;
} | null> {
  if (!ViLuongBridge?.openBatteryOptimizationSettings) return null;
  try {
    return await ViLuongBridge.openBatteryOptimizationSettings();
  } catch {
    return null;
  }
}

export function nativeUpdateFloatingBubbleState(
  state: 'idle' | 'listening' | 'thinking' | 'speaking' | 'error',
  text = '',
  sessionId?: number
): void {
  if (!isNativeAndroid() || !ViLuongBridge?.updateFloatingBubbleState) return;
  void ViLuongBridge.updateFloatingBubbleState({ state, text, sessionId }).catch(() => {});
}

export function nativeAcknowledgeVoiceCommand(sessionId: number): void {
  if (!isNativeAndroid() || !ViLuongBridge?.acknowledgeNativeVoiceCommand) return;
  void ViLuongBridge.acknowledgeNativeVoiceCommand({ sessionId }).catch(() => {});
}

export function nativeDismissFloatingBubble(sessionId?: number): void {
  if (!isNativeAndroid() || !ViLuongBridge?.dismissFloatingBubble) return;
  void ViLuongBridge.dismissFloatingBubble(sessionId != null ? { sessionId } : {}).catch(() => {});
}

export async function nativeStopNotificationSpeechOnly(): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.stopNotificationSpeechOnly) return;
  try {
    await ViLuongBridge.stopNotificationSpeechOnly();
  } catch {
    // Ignore
  }
}

export async function nativeStopAssistantSpeechOnly(): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.stopAssistantSpeechOnly) return;
  try {
    await ViLuongBridge.stopAssistantSpeechOnly();
  } catch {
    // Ignore
  }
}

export async function nativeSetNotificationPlaybackPaused(paused: boolean): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.setNotificationPlaybackPaused) return;
  try {
    await ViLuongBridge.setNotificationPlaybackPaused({ paused });
  } catch {
    // Ignore
  }
}

export interface EmbeddedBrowserEventPayload {
  event:
    | 'started'
    | 'finished'
    | 'progress'
    | 'title'
    | 'shown'
    | 'error'
    | 'ssl_error'
    | 'blocked_or_captcha'
    | 'login_required'
    | 'app_link'
    | 'fullscreen_enter'
    | 'fullscreen_exit'
    | 'scroll'
    | 'tab_swipe'
    | 'browser_edge_back'
    | 'browser_vertical_swipe'
    | 'image_long_press'
    | 'text_long_press'
    | 'download_started'
    | 'download_error';
  url?: string;
  title?: string;
  progress?: number;
  scrollY?: number;
  canGoBack?: boolean;
  canGoForward?: boolean;
  visible?: boolean;
  errorCode?: number;
  description?: string;
  packageHint?: string;
  direction?: 'next' | 'previous' | 'up' | 'down';
  selectedText?: string;
}

export function supportsNativeEmbeddedBrowser(): boolean {
  return isNativeAndroid() && Boolean(ViLuongBridge?.openEmbeddedBrowser);
}

export async function nativeOpenEmbeddedBrowser(options: {
  url: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pixelRatio?: number;
}): Promise<boolean> {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.openEmbeddedBrowser) return false;
  try {
    const res = await ViLuongBridge.openEmbeddedBrowser(options);
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export function nativeSetEmbeddedBrowserBounds(options: {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  pixelRatio?: number;
}): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.setEmbeddedBrowserBounds) return;
  void ViLuongBridge.setEmbeddedBrowserBounds(options).catch(() => {});
}

export function nativeSetEmbeddedBrowserFullscreen(enabled: boolean): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.setEmbeddedBrowserFullscreen) return;
  void ViLuongBridge.setEmbeddedBrowserFullscreen({ enabled }).catch(() => {});
}

export async function nativeGoBackEmbeddedBrowser(): Promise<boolean> {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.goBackEmbeddedBrowser) return false;
  try {
    const res = await ViLuongBridge.goBackEmbeddedBrowser();
    return Boolean(res?.navigated);
  } catch {
    return false;
  }
}

export function nativeGoForwardEmbeddedBrowser(): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.goForwardEmbeddedBrowser) return;
  void ViLuongBridge.goForwardEmbeddedBrowser().catch(() => {});
}

export async function nativeTranslateWebTexts(texts: string[]): Promise<{
  ok: boolean;
  translated: string[];
  translatedCount: number;
  error?: string;
} | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.translateWebTexts || !Array.isArray(texts) || !texts.length) return null;
  try {
    const result = await ViLuongBridge.translateWebTexts({ texts });
    return {
      ok: Boolean(result?.ok),
      translated: Array.isArray(result?.translated) ? result.translated : [],
      translatedCount: Number(result?.translatedCount || 0),
      error: result?.error,
    };
  } catch (error) {
    return {
      ok: false,
      translated: [],
      translatedCount: 0,
      error: error instanceof Error ? error.message : 'Không gọi được dịch vụ dịch native.',
    };
  }
}

export async function nativeResolveAssistantBrowserCommand(
  rawText: string,
  context: { browserOpen: boolean; currentQuery: string; currentSource: string; customSources?: unknown[] }
): Promise<Record<string, unknown> | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.resolveAssistantBrowserCommand) return null;
  try {
    const result = await ViLuongBridge.resolveAssistantBrowserCommand({
      rawText,
      browserOpen: context.browserOpen,
      currentQuery: context.currentQuery,
      currentSource: context.currentSource,
      customSourcesJson: JSON.stringify(context.customSources || []),
    });
    if (!result?.handled || typeof result.actionJson !== 'string' || !result.actionJson) return null;
    const action = JSON.parse(result.actionJson);
    return action && typeof action === 'object' && !Array.isArray(action) ? action as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function nativeSyncBrowserBookmarks(bookmarks: unknown[]): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.syncBrowserBookmarks || !Array.isArray(bookmarks)) return false;
  try {
    const bookmarksJson = JSON.stringify(bookmarks);
    if (!bookmarksJson || bookmarksJson.length > 512 * 1024) return false;
    return Boolean((await ViLuongBridge.syncBrowserBookmarks({ bookmarksJson }))?.ok);
  } catch { return false; }
}

export async function nativeSyncBrowserCustomSources(sources: unknown[]): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.syncBrowserCustomSources || !Array.isArray(sources)) return false;
  try {
    const sourcesJson = JSON.stringify(sources);
    if (!sourcesJson || sourcesJson.length > 512 * 1024) return false;
    return Boolean((await ViLuongBridge.syncBrowserCustomSources({ sourcesJson }))?.ok);
  } catch { return false; }
}

export async function nativeSyncBrowserTabs(activeTabId: string, tabs: unknown[]): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.syncBrowserTabs || !Array.isArray(tabs)) return false;
  try {
    const tabsJson = JSON.stringify(tabs);
    if (!tabsJson || tabsJson.length > 1024 * 1024) return false;
    const result = await ViLuongBridge.syncBrowserTabs({ activeTabId, tabsJson });
    return Boolean(result?.ok);
  } catch { return false; }
}

export async function nativeGetBrowserDownloadHistory(): Promise<Array<Record<string, unknown>>> {
  if (!isNativeAndroid() || !ViLuongBridge?.getBrowserDownloadHistory) return [];
  try {
    const result = await ViLuongBridge.getBrowserDownloadHistory();
    if (!result?.ok || typeof result.itemsJson !== 'string') return [];
    const items = JSON.parse(result.itemsJson);
    return Array.isArray(items) ? items : [];
  } catch { return []; }
}

export async function nativeFilterBrowserResults<T>(
  results: T[],
  filters: { sort?: string; minPrice?: number; maxPrice?: number; mallOnly?: boolean }
): Promise<T[]> {
  if (!isNativeAndroid() || !ViLuongBridge?.filterBrowserResults || !Array.isArray(results) || !results.length) return results;
  try {
    const result = await ViLuongBridge.filterBrowserResults({
      resultsJson: JSON.stringify(results),
      filtersJson: JSON.stringify(filters || {}),
    });
    if (!result?.ok || typeof result.resultsJson !== 'string') return results;
    const filtered = JSON.parse(result.resultsJson);
    return Array.isArray(filtered) ? filtered as T[] : results;
  } catch {
    return results;
  }
}

export async function nativeTranslateEmbeddedBrowserPage(url: string): Promise<{ ok: boolean; message: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.translateEmbeddedBrowserPage || !/^https?:\/\//i.test(url)) {
    return { ok: false, message: 'Dịch trang native chỉ khả dụng trong APK Android.' };
  }
  try {
    const result = await ViLuongBridge.translateEmbeddedBrowserPage({ url });
    return { ok: Boolean(result?.ok), message: String(result?.message || '') };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Không gọi được dịch vụ dịch trang native.' };
  }
}

export async function nativeRestoreEmbeddedBrowserTranslation(url?: string): Promise<{ ok: boolean; message: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.restoreEmbeddedBrowserTranslation) {
    return { ok: false, message: 'Khôi phục bản dịch native không khả dụng.' };
  }
  try {
    const result = await ViLuongBridge.restoreEmbeddedBrowserTranslation(url ? { url } : {});
    return { ok: Boolean(result?.ok), message: String(result?.message || '') };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Không khôi phục được nội dung gốc.' };
  }
}

export function nativeCancelEmbeddedBrowserTranslation(): void {
  if (!isNativeAndroid() || !ViLuongBridge?.cancelEmbeddedBrowserTranslation) return;
  void ViLuongBridge.cancelEmbeddedBrowserTranslation().catch(() => {});
}

export async function nativeEvaluateEmbeddedBrowserJavaScript(script: string): Promise<string> {
  if (!isNativeAndroid() || !ViLuongBridge?.evaluateEmbeddedBrowserJavaScript || !script) return '';
  try {
    const result = await ViLuongBridge.evaluateEmbeddedBrowserJavaScript({ script });
    return typeof result?.value === 'string' ? result.value : '';
  } catch { return ''; }
}

export async function nativeGetCurrentEmbeddedVideoUrl(): Promise<string> {
  if (!isNativeAndroid() || !ViLuongBridge?.getCurrentEmbeddedVideoUrl) return '';
  try {
    const result = await ViLuongBridge.getCurrentEmbeddedVideoUrl();
    return typeof result.url === 'string' && /^https?:\/\//i.test(result.url) ? result.url : '';
  } catch {
    return '';
  }
}

export async function nativeSetEmbeddedBrowserAdBlockEnabled(enabled: boolean): Promise<{ ok: boolean; enabled?: boolean }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setEmbeddedBrowserAdBlockEnabled) {
    return { ok: false };
  }
  try {
    return await ViLuongBridge.setEmbeddedBrowserAdBlockEnabled({ enabled });
  } catch {
    return { ok: false };
  }
}

export async function nativeSetEmbeddedBrowserDesktopMode(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.setEmbeddedBrowserDesktopMode) return false;
  try {
    const result = await ViLuongBridge.setEmbeddedBrowserDesktopMode({ enabled });
    return Boolean(result.ok);
  } catch {
    return false;
  }
}

export function nativeStopEmbeddedBrowserLoading(): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.stopEmbeddedBrowserLoading) return;
  void ViLuongBridge.stopEmbeddedBrowserLoading().catch(() => {});
}

export function nativeReloadEmbeddedBrowser(): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.reloadEmbeddedBrowser) return;
  void ViLuongBridge.reloadEmbeddedBrowser().catch(() => {});
}

export function nativeCloseEmbeddedBrowser(): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.closeEmbeddedBrowser) return;
  void ViLuongBridge.closeEmbeddedBrowser().catch(() => {});
}

export function nativePauseEmbeddedBrowserMedia(): void {
  if (!supportsNativeEmbeddedBrowser() || !ViLuongBridge?.pauseEmbeddedBrowserMedia) return;
  void ViLuongBridge.pauseEmbeddedBrowserMedia().catch(() => {});
}

export async function nativeOpenOfficialAppOrWeb(
  url: string,
  packageName?: string
): Promise<boolean> {
  const safe = (url || '').trim();
  if (!safe.startsWith('https://') && !safe.startsWith('http://')) return false;
  if (isNativeAndroid() && ViLuongBridge?.openOfficialAppOrWeb) {
    try {
      const res = await ViLuongBridge.openOfficialAppOrWeb({ packageName, url: safe });
      if (res?.opened) return true;
    } catch {
      // Fallback below
    }
  }
  return nativeOpenExternalUrl(safe);
}

export async function nativeResolveYouTubeTrack(
  query: string,
  limit = 5
): Promise<{
  ok: boolean;
  items: Array<{
    videoId: string;
    title: string;
    artist: string;
    thumbnailUrl?: string;
    externalUrl?: string;
  }>;
  error?: string;
}> {
  const clean = (query || '').trim();
  if (!clean || !isNativeAndroid() || !ViLuongBridge?.resolveYouTubeTrack) {
    return { ok: false, items: [] };
  }
  try {
    const res = await ViLuongBridge.resolveYouTubeTrack({ query: clean, limit });
    return {
      ok: Boolean(res?.ok),
      items: Array.isArray(res?.items) ? res.items : [],
      error: res?.error,
    };
  } catch {
    return { ok: false, items: [] };
  }
}

export async function nativeResolveYouTubeRelatedPage(
  query: string,
  continuationToken?: string | null,
  limit = 20
): Promise<{
  ok: boolean;
  items: Array<{
    videoId: string;
    title: string;
    artist: string;
    thumbnailUrl?: string;
    externalUrl?: string;
  }>;
  nextPageToken: string | null;
  error?: string;
}> {
  const clean = String(query || '').trim();
  const safeLimit = Math.max(1, Math.min(25, Math.floor(limit) || 20));
  if (!clean || !isNativeAndroid() || !ViLuongBridge?.resolveYouTubeRelatedPage) {
    return { ok: false, items: [], nextPageToken: null, error: 'Native YouTube continuation is unavailable.' };
  }
  try {
    const result = await ViLuongBridge.resolveYouTubeRelatedPage({
      query: clean,
      limit: safeLimit,
      continuationToken: continuationToken || undefined,
    });
    return {
      ok: Boolean(result?.ok),
      items: Array.isArray(result?.items) ? result.items : [],
      nextPageToken: typeof result?.nextPageToken === 'string' && result.nextPageToken
        ? result.nextPageToken : null,
      error: result?.error,
    };
  } catch (error) {
    return {
      ok: false,
      items: [],
      nextPageToken: null,
      error: error instanceof Error ? error.message : 'Native YouTube continuation request failed.',
    };
  }
}

export async function nativeGetBrowserState(stateKey: string): Promise<{ found: boolean; payloadJson: string; updatedAt: number; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.getBrowserState) return { found: false, payloadJson: '', updatedAt: 0 };
  try {
    const result = await ViLuongBridge.getBrowserState({ stateKey });
    return { found: Boolean(result?.found), payloadJson: String(result?.payloadJson || ''), updatedAt: Number(result?.updatedAt || 0), error: result?.error };
  } catch (error) {
    return { found: false, payloadJson: '', updatedAt: 0, error: error instanceof Error ? error.message : 'Không đọc được dữ liệu trình duyệt từ Room.' };
  }
}

export async function nativeSaveBrowserState(stateKey: string, payload: unknown): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.saveBrowserState) return false;
  try {
    const payloadJson = typeof payload === 'string' ? payload : JSON.stringify(payload);
    if (!payloadJson || payloadJson.length > 2 * 1024 * 1024) return false;
    const result = await ViLuongBridge.saveBrowserState({ stateKey, payloadJson });
    return Boolean(result?.ok);
  } catch { return false; }
}

export async function nativeDeleteBrowserState(stateKey: string): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.deleteBrowserState) return false;
  try { return Boolean((await ViLuongBridge.deleteBrowserState({ stateKey }))?.ok); }
  catch { return false; }
}

export async function nativeFetchPublicWebUrl(
  url: string,
  timeoutMs = 8000
): Promise<{
  ok: boolean;
  status: number;
  finalUrl: string;
  contentType: string;
  body: string;
  error?: string;
}> {
  const safe = (url || '').trim();
  if (!safe.startsWith('https://') && !safe.startsWith('http://')) {
    return {
      ok: false,
      status: 0,
      finalUrl: safe,
      contentType: '',
      body: '',
      error: 'URL không hợp lệ.',
    };
  }
  if (!isNativeAndroid() || !ViLuongBridge?.fetchPublicWebUrl) {
    return {
      ok: false,
      status: 0,
      finalUrl: safe,
      contentType: '',
      body: '',
      error: 'Cầu nối mạng native chưa sẵn sàng.',
    };
  }
  try {
    const res = await ViLuongBridge.fetchPublicWebUrl({ url: safe, timeoutMs });
    return {
      ok: Boolean(res?.ok),
      status: Number(res?.status || 0),
      finalUrl: String(res?.finalUrl || safe),
      contentType: String(res?.contentType || ''),
      body: String(res?.body || ''),
      error: res?.error,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: safe,
      contentType: '',
      body: '',
      error: err instanceof Error ? err.message : 'Lỗi gọi cầu nối mạng native.',
    };
  }
}

export async function nativeOpenYouTubeMedia(options: {
  videoId?: string;
  query?: string;
  url?: string;
}): Promise<{ opened: boolean; pendingUnlock: boolean }> {
  if (!isNativeAndroid() || !ViLuongBridge?.openYouTubeMedia) {
    return { opened: false, pendingUnlock: false };
  }
  try {
    const res = await ViLuongBridge.openYouTubeMedia(options);
    return { opened: Boolean(res?.opened), pendingUnlock: Boolean(res?.pendingUnlock) };
  } catch {
    return { opened: false, pendingUnlock: false };
  }
}

export function getSystemBarPaletteForTheme(theme?: string): {
  statusBarColor: string;
  navigationBarColor: string;
  darkIcons: boolean;
} {
  switch (theme) {
    case 'cobalt':
    case 'frosted':
    case 'metallic-cobalt':
      return {
        statusBarColor: theme === 'metallic-cobalt' ? '#071A4A' : '#1E1B4B',
        navigationBarColor: theme === 'metallic-cobalt' ? '#031337' : '#0F172A',
        darkIcons: false,
      };
    case 'white':
      return {
        statusBarColor: '#F3E8FF',
        navigationBarColor: '#FFFFFF',
        darkIcons: true,
      };
    case 'slate-glass':
      return {
        statusBarColor: '#6F859B',
        navigationBarColor: '#7B92A8',
        darkIcons: false,
      };
    case 'sky':
      return {
        statusBarColor: '#DDD6FE',
        navigationBarColor: '#F8FAFC',
        darkIcons: true,
      };
    case 'liquid':
    default:
      return {
        statusBarColor: '#EDE9FE',
        navigationBarColor: '#F0F9FF',
        darkIcons: true,
      };
  }
}

export function nativeSyncSystemBarTheme(theme?: string): void {
  const palette = getSystemBarPaletteForTheme(theme);
  if (typeof document !== 'undefined') {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', palette.statusBarColor);
  }
  if (!isNativeAndroid() || !ViLuongBridge?.setSystemBarAppearance) {
    return;
  }
  void ViLuongBridge.setSystemBarAppearance(palette).catch(() => {});
}

export async function nativeGetAssistantRuntimeConfig() {
  if (!isNativeAndroid() || !ViLuongBridge?.getAssistantRuntimeConfig) return null;
  try {
    return await ViLuongBridge.getAssistantRuntimeConfig();
  } catch {
    return null;
  }
}

export async function nativeSetAssistantSwitchConfig(options: {
  assistantEnabled: boolean;
  lockScreenEnabled: boolean;
  wakeMicEnabled: boolean;
  micPaused: boolean;
  tingSoundEnabled: boolean;
  pocketDetectionEnabled: boolean;
  sensitivityBoost?: number;
  minNoiseDb?: number;
  silenceTimeoutMs?: number;
  customWakeWord?: string;
}) {
  if (!isNativeAndroid() || !ViLuongBridge?.setLockScreenAssistantConfig) return null;
  try {
    return await ViLuongBridge.setLockScreenAssistantConfig({
      enabled: options.lockScreenEnabled,
      ...options,
    });
  } catch {
    return null;
  }
}

export async function nativeGetPocketDetectionState() {
  if (!isNativeAndroid() || !ViLuongBridge?.getPocketDetectionState) {
    return { supported: false, enabled: false, inPocket: false };
  }
  try {
    return await ViLuongBridge.getPocketDetectionState();
  } catch {
    return { supported: false, enabled: false, inPocket: false };
  }
}

export async function nativeSetPocketDetectionConfig(enabled: boolean) {
  if (!isNativeAndroid() || !ViLuongBridge?.setPocketDetectionConfig) {
    return {
      supported: false,
      enabled: false,
      inPocket: false,
      message: 'Cảm biến tiệm cận chỉ hoạt động trên thiết bị Android thật có cài APK.',
    };
  }
  try {
    return await ViLuongBridge.setPocketDetectionConfig({ enabled });
  } catch {
    return { supported: false, enabled: false, inPocket: false };
  }
}

export interface NativeMusicPlaybackSnapshot {
  active?: boolean;
  /** True only while NativeMusicPlaybackService exists in this app process. */
  serviceRunning?: boolean;
  trackId?: string;
  title?: string;
  artist?: string;
  audioPreviewUrl?: string;
  playing?: boolean;
  wantsPlay?: boolean;
  loading?: boolean;
  positionMs?: number;
  durationMs?: number;
  index?: number;
  queueJson?: string;
  byUser?: boolean;
  userPaused?: boolean;
  explicitlyStopped?: boolean;
  stoppedTrackId?: string;
  error?: string;
  channel?: 'music' | 'video';
  playbackState?: number;
  playbackStateName?: string;
}

// Serialize Native Music start/stop/transport commands. A delayed previous
// start must never overtake a newer track selection or a Stop command.
let nativeMusicOperationQueue: Promise<void> = Promise.resolve();
function runNativeMusicOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = nativeMusicOperationQueue.then(operation, operation);
  nativeMusicOperationQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function nativeStartMusicPlayback(options: {
  tracks: Array<{ id: string; title: string; artist: string; fullTrackAudioUrl: string; mediaMimeType?: string; durationSec: number }>;
  startIndex: number;
  volume: number;
}): Promise<{ ok: boolean; error?: string }> {
  return runNativeMusicOperation(async () => {
    if (!isNativeAndroid() || !ViLuongBridge?.startNativeMusicPlayback) {
      return { ok: false, error: 'Native player chỉ có trên Android.' };
    }
    try {
      // A_START atomically replaces the service queue and prepareCurrent()
      // clears and releases the previous Media3 media source. Sending a separate STOP first used
      // to start a foreground service with an empty queue, then immediately
      // race a second foreground-service start for the new queue.
      const res = await ViLuongBridge.startNativeMusicPlayback({
        tracksJson: JSON.stringify(options.tracks),
        startIndex: options.startIndex,
        volume: options.volume,
      });
      if (!res?.ok) return { ok: false, error: res?.error || 'Android không nhận lệnh phát nhạc.' };
      const started = await waitForNativeMediaReady('music', options.tracks[options.startIndex]?.id);
      return started.ok ? { ok: true } : { ok: false, error: started.error };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Không khởi chạy được Native Music Player.' };
    }
  });
}

export async function nativeControlMusicPlayback(
  action: 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'seek' | 'volume' | 'duck' | 'unduck' | 'speed' | 'repeatVideo',
  options: { positionMs?: number; volume?: number; byUser?: boolean } = {}
): Promise<boolean> {
  return runNativeMusicOperation(async () => {
    if (!isNativeAndroid() || !ViLuongBridge?.controlNativeMusicPlayback) return false;
    try {
      const result = await ViLuongBridge.controlNativeMusicPlayback({ action, ...options });
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  });
}

let nativeVideoOperationQueue: Promise<void> = Promise.resolve();
function runNativeVideoOperation<T>(operation: () => Promise<T>): Promise<T> {
  const result = nativeVideoOperationQueue.then(operation, operation);
  nativeVideoOperationQueue = result.then(() => undefined, () => undefined);
  return result;
}

export async function nativeControlVideoPlayback(
  action: 'play' | 'pause' | 'stop' | 'seek' | 'volume' | 'duck' | 'unduck' | 'speed' | 'repeatVideo',
  options: { positionMs?: number; volume?: number; byUser?: boolean } = {}
): Promise<boolean> {
  return runNativeVideoOperation(async () => {
    if (!isNativeAndroid() || !ViLuongBridge?.controlNativeVideoPlayback) return false;
    try {
      const result = await ViLuongBridge.controlNativeVideoPlayback({ action, ...options });
      return Boolean(result?.ok);
    } catch {
      return false;
    }
  });
}

export async function nativeConsumePendingLocalVideo(): Promise<{ available: boolean; uri?: string; title?: string; mimeType?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.consumePendingLocalVideo) {
    return { available: false };
  }
  try {
    return await ViLuongBridge.consumePendingLocalVideo();
  } catch {
    return { available: false };
  }
}

export async function nativePickLocalVideoFromStorage(): Promise<{ opened: boolean; cancelled?: boolean; title?: string; mimeType?: string; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.pickLocalVideoFromStorage) {
    return { opened: false, error: 'Bộ chọn video trong bộ nhớ chỉ có trên APK Android.' };
  }
  try {
    return await ViLuongBridge.pickLocalVideoFromStorage();
  } catch (error) {
    return {
      opened: false,
      error: error instanceof Error ? error.message : 'Không mở được bộ chọn video trong bộ nhớ.',
    };
  }
}

export async function nativeOpenVideoPlayer(options: {
  url: string; title: string; artist?: string; mimeType?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.openNativeVideoPlayer) {
    return { ok: false, error: 'Trình phát Media3 native chỉ khả dụng trong APK Android.' };
  }
  try {
    const result = await ViLuongBridge.openNativeVideoPlayer({ ...options, generation: nextNativeVideoSurfaceGeneration() });
    if (!result?.ok) return { ok: false, error: result?.error || 'Android không nhận lệnh mở video.' };
    // Local content:// documents are staged to app-private file:// cache by the
    // native bridge. Wait for the exact resolved URI, not the now-obsolete provider URI.
    const expectedPlaybackUri = result.sourceUri || options.url;
    const started = await waitForNativeMediaReady('video', undefined, expectedPlaybackUri);
    return started.ok ? { ok: true } : { ok: false, error: started.error };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Không mở được video bằng Media3.' };
  }
}

export async function nativeIsAppInForeground(): Promise<boolean | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getAppLifecycleState) return null;
  try {
    const state = await ViLuongBridge.getAppLifecycleState();
    return typeof state?.appInForeground === 'boolean' ? state.appInForeground : null;
  } catch {
    return null;
  }
}

export async function nativeGetBrowserBackgroundMediaEnabled(): Promise<boolean | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getBrowserBackgroundMediaEnabled) return null;
  try {
    const result = await ViLuongBridge.getBrowserBackgroundMediaEnabled();
    return result?.ok ? Boolean(result.enabled) : null;
  } catch (error) {
    console.warn('[VLWebViewMedia] Could not read background media preference:', error);
    return null;
  }
}

export async function nativeSetBrowserBackgroundMediaEnabled(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.setBrowserBackgroundMediaEnabled) return false;
  try {
    const result = await ViLuongBridge.setBrowserBackgroundMediaEnabled({ enabled });
    return Boolean(result?.ok);
  } catch (error) {
    console.warn('[VLWebViewMedia] Could not update background media preference:', error);
    return false;
  }
}

export async function nativeSetWebViewMediaPlaybackActive(playing: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  if (!ViLuongBridge?.setWebViewMediaPlaybackActive) return false;
  try {
    const result = await ViLuongBridge.setWebViewMediaPlaybackActive({ playing });
    return Boolean(result?.ok && (!playing || result.gesturePolicyApplied === true));
  } catch (error) {
    console.warn('[VLWebViewMedia] Could not update background playback state:', error);
    return false;
  }
}

export async function nativeStartYouTubePlayer(options: { videoId: string; autoplay?: boolean; volume?: number; muted?: boolean; playbackRate?: number; startSeconds?: number }): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.startNativeYouTubePlayer) return { ok: false, error: 'Native YouTube chỉ khả dụng trong APK Android.' };
  try {
    const result = await ViLuongBridge.startNativeYouTubePlayer({ ...options, generation: nextNativeVideoSurfaceGeneration() });
    return { ok: Boolean(result?.ok), error: result?.error };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Không khởi chạy được YouTube Native WebView.' };
  }
}

export async function nativeControlYouTubePlayer(action: 'play' | 'pause' | 'stop' | 'seek' | 'volume' | 'mute' | 'unmute' | 'rate' | 'quality', options: { value?: number; quality?: string } = {}): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.controlNativeYouTubePlayer) return false;
  try { return Boolean((await ViLuongBridge.controlNativeYouTubePlayer({ action, ...options }))?.ok); }
  catch { return false; }
}

export async function nativeSetYouTubeSurfaceBounds(options: { x: number; y: number; width: number; height: number; visible: boolean; generation?: number; pixelRatio?: number }): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.updateNativeYouTubeSurfaceBounds) return false;
  try { return Boolean((await ViLuongBridge.updateNativeYouTubeSurfaceBounds({ ...options, generation: options.generation ?? nextNativeVideoSurfaceLayoutGeneration() }))?.ok); }
  catch { return false; }
}

export async function nativeStopYouTubePlayer(): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.stopNativeYouTubePlayer) return;
  try { await ViLuongBridge.stopNativeYouTubePlayer({ generation: nextNativeVideoSurfaceGeneration() }); } catch { /* Native teardown is best effort. */ }
}

export async function nativeSetVideoSurfaceBounds(options: {
  x: number; y: number; width: number; height: number; visible: boolean; generation?: number; pixelRatio?: number;
}): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.updateNativeVideoSurfaceBounds) return false;
  try {
    const result = await ViLuongBridge.updateNativeVideoSurfaceBounds({ ...options, generation: options.generation ?? nextNativeVideoSurfaceLayoutGeneration() });
    return Boolean(result?.ok);
  } catch {
    return false;
  }
}

export async function nativeGetMusicPlaybackState(): Promise<NativeMusicPlaybackSnapshot | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getNativeMusicPlaybackState) return null;
  try {
    return await ViLuongBridge.getNativeMusicPlaybackState();
  } catch {
    return null;
  }
}

export async function nativeGetVideoPlaybackState(): Promise<NativeMusicPlaybackSnapshot | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getNativeVideoPlaybackState) return null;
  try {
    return await ViLuongBridge.getNativeVideoPlaybackState();
  } catch {
    return null;
  }
}

async function waitForNativeMediaReady(
  channel: 'music' | 'video',
  expectedTrackId?: string,
  expectedSourceUrl?: string,
  timeoutMs = 12000,
): Promise<{ ok: boolean; error?: string }> {
  const startedAt = Date.now();
  let latest: NativeMusicPlaybackSnapshot | null = null;
  while (Date.now() - startedAt < timeoutMs) {
    latest = channel === 'video'
      ? await nativeGetVideoPlaybackState()
      : await nativeGetMusicPlaybackState();
    const matching = Boolean(latest?.active && latest.channel === channel
      && (!expectedTrackId || latest.trackId === expectedTrackId)
      && (!expectedSourceUrl || latest.audioPreviewUrl === expectedSourceUrl));
    if (matching && latest?.error) return { ok: false, error: latest.error };
    if (matching && latest?.playbackStateName === 'READY' && latest.wantsPlay) {
      return { ok: true };
    }
    if (matching && latest?.playbackStateName === 'ENDED') {
      return { ok: false, error: 'Media3 đã kết thúc nguồn trước khi xác nhận phát.' };
    }
    await new Promise((resolve) => window.setTimeout(resolve, 250));
  }
  const state = latest?.playbackStateName || 'không xác định';
  const details = latest?.error ? ' · ' + latest.error : '';
  return {
    ok: false,
    error: 'Media3 chưa xác nhận phát ' + channel + ' sau 12 giây (trạng thái ' + state + '). Kiểm tra URL, MIME, mạng hoặc bộ giải mã.' + details,
  };
}

export async function nativeUpdateMediaSession(options: {
  title: string;
  artist?: string;
  channel?: 'music' | 'video';
  playing: boolean;
  loading?: boolean;
  positionMs?: number;
  durationMs?: number;
  hasNext?: boolean;
  hasPrevious?: boolean;
  artworkUrl?: string;
}): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.updateMediaSession) return false;
  try {
    const result = await ViLuongBridge.updateMediaSession(options);
    return Boolean(result?.ok);
  } catch (error) {
    console.warn('[VLMediaSession] Could not publish video session:', error);
    return false;
  }
}

export function nativeClearMediaSession() {
  if (!isNativeAndroid() || !ViLuongBridge?.clearMediaSession) return;
  void ViLuongBridge.clearMediaSession().catch(() => {});
}

export async function nativeScanWifiPrinters() {
  if (!isNativeAndroid() || !ViLuongBridge?.scanWifiPrinters) {
    return {
      supported: false,
      printers: [] as Array<{ name: string; ip: string; port: number; serviceType?: string }>,
      error: 'Quét mDNS Wi-Fi hoạt động trong APK Android; trên trình duyệt bạn có thể nhập IP trực tiếp hoặc in qua trình duyệt.',
    };
  }
  try {
    return await ViLuongBridge.scanWifiPrinters();
  } catch (err) {
    return {
      supported: false,
      printers: [],
      error: err instanceof Error ? err.message : 'Lỗi quét máy in Wi-Fi.',
    };
  }
}

export async function nativeTestWifiPrinter(ip: string, port = 9100) {
  if (!isNativeAndroid() || !ViLuongBridge?.testWifiPrinter) {
    return {
      reachable: false,
      error: 'Kiểm tra kết nối TCP máy in Wi-Fi trực tiếp chỉ khả dụng trên APK Android.',
    };
  }
  try {
    return await ViLuongBridge.testWifiPrinter({ ip, port });
  } catch (err) {
    return {
      reachable: false,
      error: err instanceof Error ? err.message : 'Không kiểm tra được kết nối máy in Wi-Fi.',
    };
  }
}

export async function nativePrintOverWifi(options: {
  ip: string;
  port?: number;
  escPosBase64?: string;
  text?: string;
  copies?: number;
}) {
  if (!isNativeAndroid() || !ViLuongBridge?.printOverWifi) {
    return {
      printed: false,
      error: 'In RAW TCP qua IP máy in Wi-Fi chỉ hoạt động trong APK Android.',
    };
  }
  try {
    return await ViLuongBridge.printOverWifi(options);
  } catch (err) {
    return {
      printed: false,
      error: err instanceof Error ? err.message : 'Lỗi gửi lệnh in tới máy in Wi-Fi.',
    };
  }
}

export async function nativePrintWithAndroidPrintManager(options: {
  title?: string;
  html?: string;
  imageBase64?: string;
  paperSize?: string;
  orientation?: 'portrait' | 'landscape';
}) {
  if (!isNativeAndroid() || !ViLuongBridge?.printWithAndroidPrintManager) {
    return {
      started: false,
      error: 'Android PrintManager chỉ khả dụng trong APK Android.',
    };
  }
  try {
    return await ViLuongBridge.printWithAndroidPrintManager(options);
  } catch (err) {
    return {
      started: false,
      error: err instanceof Error ? err.message : 'Không mở được trình in hệ thống Android.',
    };
  }
}

export async function nativeSaveBinaryFileToDevice(options: {
  fileName: string;
  base64: string;
  mimeType?: string;
  collection?: 'downloads' | 'images';
}) {
  if (!isNativeAndroid() || !ViLuongBridge?.saveBinaryFileToDevice) {
    return { saved: false, error: 'Chưa kết nối cầu nối lưu file Android.' };
  }
  try {
    return await ViLuongBridge.saveBinaryFileToDevice(options);
  } catch (err) {
    return {
      saved: false,
      error: err instanceof Error ? err.message : 'Không thể lưu file vào máy.',
    };
  }
}

export function nativeSetVideoPictureInPictureEligible(eligible: boolean): void {
  if (!isNativeAndroid() || !ViLuongBridge?.setVideoPictureInPictureEligible) return;
  void ViLuongBridge.setVideoPictureInPictureEligible({ eligible }).catch(() => {});
}

export async function nativeEnterVideoPictureInPicture(nativeMedia3 = false): Promise<{ entered: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.enterVideoPictureInPicture) {
    return { entered: false, error: 'PiP video chỉ khả dụng trong APK Android.' };
  }
  try {
    return await ViLuongBridge.enterVideoPictureInPicture({ nativeMedia3 });
  } catch (error) {
    return { entered: false, error: error instanceof Error ? error.message : 'Không mở được cửa sổ video nổi.' };
  }
}

export async function nativeShowVideoOverlay(): Promise<{ shown: boolean; permissionRequired?: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.showNativeVideoOverlay) {
    return { shown: false, error: 'Cửa sổ video nổi native chỉ khả dụng trong APK Android.' };
  }
  try {
    const permission = await ViLuongBridge.isOverlayPermissionGranted();
    if (!permission.granted) {
      const request = await ViLuongBridge.requestOverlayPermission();
      return {
        shown: false,
        permissionRequired: true,
        error: request.opened
          ? 'Hãy bật quyền Hiển thị trên ứng dụng khác cho VĨ LƯƠNG BUSINESS, sau đó bấm nút nổi video lần nữa.'
          : 'Chưa mở được trang cấp quyền Hiển thị trên ứng dụng khác.',
      };
    }
    return await ViLuongBridge.showNativeVideoOverlay();
  } catch (error) {
    return { shown: false, error: error instanceof Error ? error.message : 'Không mở được mini-player nổi.' };
  }
}

export async function nativeSetMediaFullscreenActive(active: boolean): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.setMediaFullscreenActive) return;
  try { await ViLuongBridge.setMediaFullscreenActive({ active }); } catch { /* React overlay still covers in-app controls */ }
}

export async function nativeGetVideoScreenBrightness(): Promise<number | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getVideoScreenBrightness) return null;
  try { const result = await ViLuongBridge.getVideoScreenBrightness(); return result.ok && Number.isFinite(result.value) ? Math.max(1, Math.min(100, Number(result.value))) : null; } catch { return null; }
}

export async function nativeSetVideoScreenBrightness(value: number): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.setVideoScreenBrightness) return;
  try { await ViLuongBridge.setVideoScreenBrightness({ value: Math.round(value) }); } catch { /* CSS brightness remains as a web fallback */ }
}

export async function nativeSetVideoKeepScreenOn(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.setVideoKeepScreenOn) return false;
  try {
    const result = await ViLuongBridge.setVideoKeepScreenOn({ enabled });
    return result?.ok === true;
  } catch { return false; }
}

export async function nativeGetVideoTracks(): Promise<NativeVideoTracksResult> {
  if (!isNativeAndroid() || !ViLuongBridge?.getNativeVideoTracks) {
    return { available: false, tracks: [], reason: 'Thiết bị hiện tại không có cầu nối Media3 native.' };
  }
  try {
    const result = await ViLuongBridge.getNativeVideoTracks();
    return { ...result, tracks: Array.isArray(result.tracks) ? result.tracks : [] };
  } catch (error) {
    return { available: false, tracks: [], error: error instanceof Error ? error.message : 'Không đọc được track video.' };
  }
}

export async function nativeSetVideoTrack(options: { trackType: number; groupIndex: number; trackIndex: number }): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setNativeVideoTrack) return { ok: false, error: 'Đổi track chỉ hỗ trợ nguồn Media3 native.' };
  try { return await ViLuongBridge.setNativeVideoTrack(options); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'Không đổi được track.' }; }
}

export async function nativeCaptureVideoFrame(): Promise<{ saved: boolean; fileName?: string; uri?: string; path?: string; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.captureNativeVideoFrame) return { saved: false, error: 'Chụp khung hình hiện chỉ hỗ trợ Media3 native trên Android.' };
  try { return await ViLuongBridge.captureNativeVideoFrame(); }
  catch (error) { return { saved: false, error: error instanceof Error ? error.message : 'Không chụp được khung hình.' }; }
}

export async function nativeSetVideoResizeMode(mode: 'fit' | 'fill' | 'stretch' | 'original'): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setNativeVideoResizeMode) {
    return { ok: false, error: 'Tùy chọn tỷ lệ Media3 chỉ hỗ trợ Android native.' };
  }
  try { return await ViLuongBridge.setNativeVideoResizeMode({ mode }); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'Không đổi được tỷ lệ video.' }; }
}

export async function nativeSetVideoSubtitleStyle(options: { fontSize: number; textColor: 'white' | 'yellow' | 'cyan'; backgroundColor: 'transparent' | 'black' | 'blue' }): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setNativeVideoSubtitleStyle) {
    return { ok: false, error: 'Chỉnh kiểu phụ đề chỉ hỗ trợ video Media3 native.' };
  }
  try { return await ViLuongBridge.setNativeVideoSubtitleStyle(options); }
  catch (error) { return { ok: false, error: error instanceof Error ? error.message : 'Không đổi được kiểu phụ đề.' }; }
}

export async function nativeSetVideoDecoderMode(mode: 'auto' | 'hardware' | 'software'): Promise<{ ok: boolean; appliesOnNextMedia3Session?: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.setNativeVideoDecoderMode) return { ok: false, error: 'Chọn bộ giải mã chỉ có trên Media3 native Android.' };
  try {
    const result = await ViLuongBridge.setNativeVideoDecoderMode({ mode });
    return { ok: result.ok, appliesOnNextMedia3Session: result.appliesOnNextMedia3Session, error: result.error };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Không lưu được chế độ giải mã.' };
  }
}

export async function nativeSetImmersiveVideoMode(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  if (!ViLuongBridge?.setImmersiveVideoMode) return false;
  try {
    const result = await ViLuongBridge.setImmersiveVideoMode({ enabled });
    return result?.ok === true;
  } catch {
    return false;
  }
}

export async function nativeSetVideoOrientation(mode: 'landscape' | 'auto'): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  if (!ViLuongBridge?.setVideoOrientation) return false;
  try {
    const result = await ViLuongBridge.setVideoOrientation({ mode });
    return result?.ok === true;
  } catch {
    return false;
  }
}

export async function nativeOpenWebDownloads(): Promise<{ opened: boolean; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.openWebDownloads) {
    return { opened: false, error: 'Trình quản lý tải xuống chỉ khả dụng trong APK Android.' };
  }
  try {
    return await ViLuongBridge.openWebDownloads();
  } catch (error) {
    return { opened: false, error: error instanceof Error ? error.message : 'Không mở được trình quản lý tải xuống.' };
  }
}

export async function nativeDownloadDirectMediaUrl(options: { url: string; fileName: string; mediaType?: 'image' | 'media'; referer?: string }) {
  if (!isNativeAndroid() || !ViLuongBridge?.downloadDirectMediaUrl) {
    return { started: false, error: 'Tải media trực tiếp chỉ khả dụng trong APK Android.' };
  }
  try {
    return await ViLuongBridge.downloadDirectMediaUrl(options);
  } catch (error) {
    return { started: false, error: error instanceof Error ? error.message : 'Không thể bắt đầu tải media.' };
  }
}

export async function nativeSendMediaUrlToExternalDownloader(options: { url: string; mediaType: 'audio' | 'video' }): Promise<{ opened: boolean; target?: string; error?: string }> {
  if (!isNativeAndroid() || !ViLuongBridge?.sendMediaUrlToExternalDownloader) {
    return { opened: false, error: 'Chuyển liên kết sang ứng dụng tải ngoài chỉ khả dụng trong APK Android.' };
  }
  try {
    return await ViLuongBridge.sendMediaUrlToExternalDownloader(options);
  } catch (error) {
    return { opened: false, error: error instanceof Error ? error.message : 'Không mở được ứng dụng tải ngoài.' };
  }
}

export async function nativeGetBackgroundAssistantStatus(): Promise<BackgroundAssistantStatusSnapshot | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getBackgroundAssistantStatus) return null;
  try {
    return await ViLuongBridge.getBackgroundAssistantStatus();
  } catch {
    return null;
  }
}

export async function nativeSetBackgroundAssistantEnabled(
  enabled: boolean,
  reason = 'ui_toggle'
): Promise<BackgroundAssistantStatusSnapshot | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.setBackgroundAssistantEnabled) return null;
  try {
    return await ViLuongBridge.setBackgroundAssistantEnabled({ enabled, reason });
  } catch {
    return null;
  }
}

export async function nativeGetCommunicationFeatureDiagnostics(): Promise<CommunicationFeatureDiagnosticsSnapshot | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getCommunicationFeatureDiagnostics) return null;
  try {
    return await ViLuongBridge.getCommunicationFeatureDiagnostics();
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Không đọc được chẩn đoán ba phân hệ.',
    };
  }
}

export async function nativeGetAdaptiveVoiceDiagnostics(): Promise<AdaptiveVoiceDiagnosticsSnapshot | null> {
  if (!isNativeAndroid() || !ViLuongBridge?.getAdaptiveVoiceDiagnostics) return null;
  try {
    const [rawValue, backgroundValue] = await Promise.all([
      ViLuongBridge.getAdaptiveVoiceDiagnostics(),
      ViLuongBridge.getBackgroundAssistantStatus().catch(() => null),
    ]);
    const backgroundStatus = backgroundValue as (BackgroundAssistantStatusSnapshot & {
      activeEngineReason?: string;
    }) | null;
    // Native Java uses activeEngineReason/transitionLog, while the UI model
    // uses activeEngineDetail/transitionHistory. Normalize both here so the
    // diagnostic screen never prints "undefined" or silently drops transitions.
    const raw = rawValue as AdaptiveVoiceDiagnosticsSnapshot & {
      activeEngineReason?: string;
      transitionLog?: Array<{ timestamp?: number; fromMode?: string; toMode?: string; reason?: string }>;
      roleAssistantHeld?: boolean;
      voiceInteractionServiceActive?: boolean;
      offlineKwsAvailable?: boolean;
      offlineKwsStatusReason?: string;
      offlineKwsEngineDetail?: string;
      dspHotwordUsableByThisApp?: boolean;
    };
    const transitionHistory = Array.isArray(raw.transitionHistory) && raw.transitionHistory.length > 0
      ? raw.transitionHistory
      : (raw.transitionLog || []).map((entry) => ({
          ts: Number(entry.timestamp || 0),
          mode: String(entry.toMode || entry.fromMode || 'UNKNOWN'),
          reason: String(entry.reason || ''),
        }));
    return {
      ...raw,
      activeEngineDetail: raw.activeEngineDetail || raw.activeEngineReason || backgroundStatus?.activeEngineDetail || backgroundStatus?.activeEngineReason || '',
      transitionHistory,
      backgroundToggleEnabled: backgroundStatus?.enabled ?? raw.backgroundToggleEnabled ?? false,
      serviceRunning: backgroundStatus?.serviceRunning ?? raw.serviceRunning ?? false,
      micFgsActive: backgroundStatus?.micFgsActive ?? raw.micFgsActive ?? false,
      audioRecordHealthy: raw.audioRecordHealthy ?? backgroundStatus?.audioRecordHealthy ?? false,
      audioRecordError: raw.audioRecordError || backgroundStatus?.audioRecordError || '',
      wakeLoopMonitoring: raw.wakeLoopMonitoring ?? backgroundStatus?.wakeLoopMonitoring ?? false,
      wakeListeningActuallyReady: raw.wakeListeningActuallyReady ?? backgroundStatus?.waitingForWakeWord ?? false,
      isDefaultAssistant: raw.isDefaultAssistant ?? raw.roleAssistantHeld ?? false,
      voiceInteractionServiceConnected: raw.voiceInteractionServiceConnected ?? raw.voiceInteractionServiceActive ?? false,
      kwsAvailable: raw.kwsAvailable ?? raw.offlineKwsAvailable ?? false,
      kwsStatusReason: raw.kwsStatusReason || raw.offlineKwsStatusReason || '',
      kwsEngineDetail: raw.kwsEngineDetail || raw.offlineKwsEngineDetail || '',
      dspHardwareSupported: raw.dspHardwareSupported ?? raw.dspHotwordUsableByThisApp ?? false,
      summaryNote: raw.summaryNote || backgroundStatus?.activeEngineDetail || backgroundStatus?.activeEngineReason || '',
    };
  } catch {
    return null;
  }
}

export async function nativeTestOfflineKws(): Promise<OfflineKwsTestResult> {
  if (!isNativeAndroid() || !ViLuongBridge?.testOfflineKws) {
    return { ok: false, code: 'NOT_NATIVE', message: 'Bài nghe thử Vosk chỉ chạy trong APK Android.' };
  }
  try {
    return await ViLuongBridge.testOfflineKws();
  } catch (error) {
    return { ok: false, code: 'BRIDGE_ERROR', message: error instanceof Error ? error.message : 'Không gọi được bài nghe thử Vosk.' };
  }
}

export async function nativeStopOfflineKwsTest(): Promise<void> {
  if (!isNativeAndroid() || !ViLuongBridge?.stopOfflineKwsTest) return;
  try { await ViLuongBridge.stopOfflineKwsTest(); } catch { /* ignore */ }
}

export async function nativeSetNotificationReaderEnabled(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid() || !ViLuongBridge?.setNotificationReaderEnabled) return false;
  try {
    const result = await ViLuongBridge.setNotificationReaderEnabled({ enabled });
    return Boolean(result?.ok && result.enabled === enabled);
  } catch {
    return false;
  }
}

export function addAssistantBackgroundStateListener(
  callback: (status: BackgroundAssistantStatusSnapshot) => void
): () => void {
  if (!isNativeAndroid() || !ViLuongBridge?.addListener) {
    return () => {};
  }
  let active = true;
  let handle: PluginListenerHandle | null = null;
  void ViLuongBridge.addListener('assistantBackgroundStateChanged', (data) => {
    if (!active || !data) return;
    callback(data as BackgroundAssistantStatusSnapshot);
  })
    .then((h) => {
      if (!active) {
        void h.remove().catch(() => {});
      } else {
        handle = h;
      }
    })
    .catch(() => {});
  return () => {
    active = false;
    void handle?.remove().catch(() => {});
  };
}


