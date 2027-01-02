import {
  isNativeAndroid,
  nativeOpenApp,
  nativeOpenExternalUrl,
  nativeOpenYouTubeMedia,
  nativeResolveYouTubeTrack,
  nativeResolveYouTubeRelatedPage,
} from '../utils/capacitorBridge';
import { getApiBaseUrl, resolveApiUrl } from '../utils/aiDiagnostics';
import { loadServiceApiKeys } from './serviceKeys';
import { searchInternetArchiveMedia } from './internetArchiveMedia';

export type MediaItemKind = 'music' | 'movie';
export type MediaSourceId = 'youtube' | 'youtube_music' | 'itunes_preview' | 'external_search' | 'direct_stream' | 'internet_archive';

export interface MediaExternalOption {
  id: 'youtube' | 'youtube_music' | 'zing_mp3' | 'nhaccuatui' | 'browser' | 'internet_archive';
  label: string;
  url: string;
  androidAppQuery?: string;
}

export interface MediaTrackItem {
  id: string;
  kind: MediaItemKind;
  title: string;
  artist: string;
  sourceId: MediaSourceId;
  sourceLabel: string;
  thumbnailUrl?: string;
  /** True ONLY when an actual audio stream URL or verified YouTube videoId exists. */
  playableInApp: boolean;
  /** True when only a search results link is available (never fake "Now Playing"). */
  isSearchOnly: boolean;
  /** Verified YouTube 11-char videoId returned from YouTube Data API v3 or server search. */
  youtubeVideoId?: string;
  /** Verified direct legal audio stream (e.g. Apple iTunes 30-second AAC preview). */
  audioPreviewUrl?: string;
  /** Authorized full-length audio stream URL; never an Apple/iTunes preview. */
  fullTrackAudioUrl?: string;
  /** Direct HTTP(S) stream or Android content:// / file:// video URI; never a YouTube watch page. */
  directPlaybackUrl?: string;
  /** Optional source MIME type used by Media3 for direct streams. */
  mediaMimeType?: string;
  /** Verified rights metadata for public archive streams. */
  licenseUrl?: string;
  /** Real reported duration in seconds (undefined if unknown — never hardcode fake 4:00). */
  durationSec?: number;
  externalUrl: string;
  externalOptions: MediaExternalOption[];
}

export interface MediaSearchResult {
  ok: boolean;
  query: string;
  kind: MediaItemKind;
  items: MediaTrackItem[];
  playableItems: MediaTrackItem[];
  fallbackSearchUrl: string;
  externalOptions: MediaExternalOption[];
  note: string;
}

const VALID_YT_ID = /^[a-zA-Z0-9_-]{11}$/;

export function buildOfficialExternalOptions(
  query: string,
  kind: MediaItemKind,
  youtubeVideoId?: string
): MediaExternalOption[] {
  const cleanQ = encodeURIComponent(query.trim());
  const ytUrl =
    youtubeVideoId && VALID_YT_ID.test(youtubeVideoId)
      ? `https://www.youtube.com/watch?v=${youtubeVideoId}`
      : `https://www.youtube.com/results?search_query=${cleanQ}`;
  const ytMusicUrl =
    youtubeVideoId && VALID_YT_ID.test(youtubeVideoId)
      ? `https://music.youtube.com/watch?v=${youtubeVideoId}`
      : `https://music.youtube.com/search?q=${cleanQ}`;

  const options: MediaExternalOption[] = [
    {
      id: 'youtube',
      label: 'YouTube',
      url: ytUrl,
      androidAppQuery: 'youtube',
    },
  ];

  if (kind === 'music') {
    options.push({
      id: 'youtube_music',
      label: 'YouTube Music',
      url: ytMusicUrl,
    });
    options.push({
      id: 'zing_mp3',
      label: 'Zing MP3 (Web)',
      url: `https://zingmp3.vn/tim-kiem/tat-ca?q=${cleanQ}`,
    });
    options.push({
      id: 'nhaccuatui',
      label: 'Nhaccuatui',
      url: `https://www.nhaccuatui.com/tim-kiem?q=${cleanQ}`,
    });
  }

  options.push({
    id: 'browser',
    label: 'Trình duyệt',
    url:
      kind === 'movie' && !youtubeVideoId
        ? `https://www.google.com/search?q=${encodeURIComponent(`xem phim ${query.trim()} chính thức`)}`
        : ytUrl,
  });

  return options;
}

export async function openMediaExternalOptionWithStatus(
  option: MediaExternalOption
): Promise<{ opened: boolean; pendingUnlock: boolean }> {
  if (!option?.url) return { opened: false, pendingUnlock: false };
  // YouTube Music is never force-launched as a separate Android app.
  // An explicit user tap may open its HTTPS page in the browser below.
  if (isNativeAndroid() && option.id === 'youtube') {
    const vidMatch = option.url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    const qMatch = option.url.match(/[?&](?:search_query|q)=([^&]+)/);
    const videoId = vidMatch?.[1] || '';
    let query = '';
    if (qMatch?.[1]) {
      try {
        query = decodeURIComponent(qMatch[1]);
      } catch {
        query = qMatch[1];
      }
    }
    const nativeResult = await nativeOpenYouTubeMedia({
      videoId: videoId || undefined,
      query: query || undefined,
      url: option.url,
    });
    if (nativeResult.opened) return nativeResult;
  }
  if (option.url.startsWith('https://') || option.url.startsWith('http://')) {
    const opened = await nativeOpenExternalUrl(option.url);
    if (opened) return { opened: true, pendingUnlock: false };
  }
  if (option.androidAppQuery) {
    const res = await nativeOpenApp(option.androidAppQuery);
    return { opened: Boolean(res.opened), pendingUnlock: false };
  }
  return { opened: false, pendingUnlock: false };
}

export async function openMediaExternalOption(option: MediaExternalOption): Promise<boolean> {
  const result = await openMediaExternalOptionWithStatus(option);
  return result.opened;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 10000): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function searchYouTubeDataApi(
  query: string,
  kind: MediaItemKind,
  limit = 6
): Promise<MediaTrackItem[]> {
  const ytKey = loadServiceApiKeys().youtube.trim();
  if (!ytKey) return [];

  const q = kind === 'movie' && !/phim|movie|trailer|full/i.test(query) ? `${query} phim` : query;
  const videoCategoryParam = kind === 'music' ? '&videoCategoryId=10' : '';
  const url =
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=${limit}` +
    `${videoCategoryParam}&q=${encodeURIComponent(q)}&key=${encodeURIComponent(ytKey)}`;

  const data = await fetchJsonWithTimeout<{
    items?: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        channelTitle?: string;
        thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } };
      };
    }>;
  }>(url, kind === 'movie' ? 6500 : 10000);

  if (!data?.items?.length) return [];

  const results: MediaTrackItem[] = [];
  for (const item of data.items) {
    const vid = item.id?.videoId?.trim() || '';
    if (!VALID_YT_ID.test(vid)) continue;
    const title = decodeHtmlEntities(item.snippet?.title || query);
    const artist = decodeHtmlEntities(item.snippet?.channelTitle || 'YouTube');
    const thumb =
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      item.snippet?.thumbnails?.default?.url;
    results.push({
      id: `yt-${vid}`,
      kind,
      title,
      artist,
      sourceId: 'youtube',
      sourceLabel: 'YouTube (Chính thức)',
      thumbnailUrl: thumb,
      playableInApp: true,
      isSearchOnly: false,
      youtubeVideoId: vid,
      externalUrl: `https://www.youtube.com/watch?v=${vid}`,
      externalOptions: buildOfficialExternalOptions(title, kind, vid),
    });
  }
  return results;
}

export interface YouTubeRelatedPage {
  items: MediaTrackItem[];
  nextPageToken: string | null;
  error?: string;
}

/** Fetch the next real YouTube search page for the current movie/topic. */
export async function searchYouTubeRelatedPage(
  query: string,
  pageToken?: string | null,
  limit = 20
): Promise<YouTubeRelatedPage> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { items: [], nextPageToken: null };

  // Related videos must follow the current title/channel literally. Do not
  // append "phim": the current item can be music, OST, documentary or any video.
  // Android uses YouTube's real InnerTube continuation state, never a fake page number.
  const relatedQuery = cleanQuery;

  if (isNativeAndroid() && (!pageToken || pageToken.trim().startsWith('{'))) {
    const nativePage = await nativeResolveYouTubeRelatedPage(relatedQuery, pageToken, limit);
    const nativeItems: MediaTrackItem[] = nativePage.items
      .filter((item) => Boolean(item.videoId && VALID_YT_ID.test(item.videoId)))
      .map((item) => {
        const videoId = item.videoId.trim();
        const title = decodeHtmlEntities(item.title || cleanQuery);
        const artist = decodeHtmlEntities(item.artist || 'YouTube');
        return {
          id: `yt-${videoId}`,
          kind: 'movie' as const,
          title,
          artist,
          sourceId: 'youtube' as const,
          sourceLabel: 'YouTube (Trực tiếp)',
          thumbnailUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          playableInApp: true,
          isSearchOnly: false,
          youtubeVideoId: videoId,
          externalUrl: item.externalUrl || `https://www.youtube.com/watch?v=${videoId}`,
          externalOptions: buildOfficialExternalOptions(title, 'movie', videoId),
        };
      });
    if (nativeItems.length > 0 || nativePage.nextPageToken) {
      return {
        items: nativeItems,
        nextPageToken: nativePage.nextPageToken,
        error: nativePage.error,
      };
    }

    // Keep the official Data API as a fallback for deployments that configured
    // its key. A native opaque state is not a Data API pageToken, so don't pass
    // that state to Google's v3 endpoint.
    if (!loadServiceApiKeys().youtube.trim()) {
      if (nativePage.error) throw new Error(nativePage.error);
      return { items: [], nextPageToken: null };
    }
  }

  const ytKey = loadServiceApiKeys().youtube.trim();
  if (!ytKey) return { items: [], nextPageToken: null };
  const isNativeContinuationState = Boolean(pageToken && pageToken.trim().startsWith('{'));
  const tokenParam = pageToken && !isNativeContinuationState
    ? `&pageToken=${encodeURIComponent(pageToken)}`
    : '';
  const url =
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=${Math.max(1, Math.min(25, limit))}` +
    `${tokenParam}&q=${encodeURIComponent(relatedQuery)}&key=${encodeURIComponent(ytKey)}`;
  const data = await fetchJsonWithTimeout<{
    nextPageToken?: string;
    items?: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        channelTitle?: string;
        thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } };
      };
    }>;
  }>(url, 10000);
  const items: MediaTrackItem[] = [];
  for (const item of data?.items || []) {
    const videoId = item.id?.videoId?.trim() || '';
    if (!VALID_YT_ID.test(videoId)) continue;
    const title = decodeHtmlEntities(item.snippet?.title || cleanQuery);
    const artist = decodeHtmlEntities(item.snippet?.channelTitle || 'YouTube');
    const thumbnailUrl = item.snippet?.thumbnails?.high?.url
      || item.snippet?.thumbnails?.medium?.url
      || item.snippet?.thumbnails?.default?.url;
    items.push({
      id: `yt-${videoId}`,
      kind: 'movie',
      title,
      artist,
      sourceId: 'youtube',
      sourceLabel: 'YouTube (Chính thức)',
      thumbnailUrl,
      playableInApp: true,
      isSearchOnly: false,
      youtubeVideoId: videoId,
      externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      externalOptions: buildOfficialExternalOptions(title, 'movie', videoId),
    });
  }
  return { items, nextPageToken: data?.nextPageToken || null };
}

async function searchYouTubeFirst(
  rawQuery: string,
  kind: MediaItemKind,
  limit = 6
): Promise<MediaTrackItem[]> {
  const query = kind === 'movie' && !/phim|movie|trailer|full/i.test(rawQuery)
    ? `${rawQuery} phim`
    : rawQuery;

  // On Android, prefer the official Data API whenever a key is configured:
  // videoEmbeddable=true excludes many search hits which can only show a thumbnail
  // and an "Xem trên YouTube" button inside an IFrame. The native InnerTube resolver
  // remains the fallback when the Data API is unavailable, so no feature is removed.
  if (isNativeAndroid()) {
    const youtubeKeyConfigured = Boolean(loadServiceApiKeys().youtube.trim());
    if (youtubeKeyConfigured) {
      try {
        const embeddableTracks = await searchYouTubeDataApi(query, kind, limit);
        if (embeddableTracks.length > 0) return embeddableTracks;
        // A successful empty embeddable search is not permission to fall back to
        // unfiltered native results; continue with the other legal media providers.
        return [];
      } catch (error) {
        console.warn('[VL-YT-SEARCH] official embeddable search failed; trying native resolver', error);
      }
    }
    const nativeYt = await nativeResolveYouTubeTrack(query, limit);
    if (nativeYt.ok && nativeYt.items.length > 0) {
      const nativeTracks = nativeYt.items
        .filter((item) => Boolean(item.videoId && VALID_YT_ID.test(item.videoId)))
        .map((item): MediaTrackItem => {
          const videoId = String(item.videoId).trim();
          const title = decodeHtmlEntities(item.title || rawQuery);
          const artist = decodeHtmlEntities(item.artist || 'YouTube');
          return {
            id: `yt-native-${videoId}`,
            kind,
            title,
            artist,
            sourceId: 'youtube',
            sourceLabel: 'YouTube (Trực tiếp)',
            thumbnailUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            playableInApp: true,
            isSearchOnly: false,
            youtubeVideoId: videoId,
            externalUrl: item.externalUrl || `https://www.youtube.com/watch?v=${videoId}`,
            externalOptions: buildOfficialExternalOptions(title, kind, videoId),
          };
        });
      if (nativeTracks.length > 0) return nativeTracks;
    }
  }

  return searchYouTubeDataApi(query, kind, limit);
}

async function searchBackendMediaEndpoint(
  query: string,
  kind: MediaItemKind,
  limit = 6
): Promise<MediaTrackItem[]> {
  if (isNativeAndroid() && !getApiBaseUrl()) return [];
  const url = resolveApiUrl(
    `/api/media/search?q=${encodeURIComponent(query)}&kind=${encodeURIComponent(kind)}&limit=${limit}&platform=${isNativeAndroid() ? 'android' : 'web'}`
  );
  const data = await fetchJsonWithTimeout<{
    ok?: boolean;
    items?: Array<{
      id: string;
      kind: MediaItemKind;
      title: string;
      artist: string;
      sourceId: MediaSourceId;
      sourceLabel: string;
      thumbnailUrl?: string;
      youtubeVideoId?: string;
      audioPreviewUrl?: string;
      /** Authorized full-length music stream; distinct from preview URLs. */
      fullTrackAudioUrl?: string;
      /** Verified direct MP4/HLS/DASH URL, when the backend has rights to provide it. */
      directPlaybackUrl?: string;
      mediaMimeType?: string;
      durationSec?: number;
      externalUrl: string;
    }>;
  }>(url, 11000);

  if (!data?.ok || !Array.isArray(data.items)) return [];

  return data.items
    .filter((item) => {
      const hasYt = Boolean(item.youtubeVideoId && VALID_YT_ID.test(item.youtubeVideoId));
      const hasAudio = Boolean((item.audioPreviewUrl && /^https?:\/\//i.test(item.audioPreviewUrl)) || (item.fullTrackAudioUrl && /^https?:\/\//i.test(item.fullTrackAudioUrl)));
      const hasDirectVideo = Boolean(
        kind === 'movie' && item.directPlaybackUrl && /^https?:\/\//i.test(item.directPlaybackUrl)
      );
      return hasYt || hasAudio || hasDirectVideo;
    })
    .map((item) => ({
      ...item,
      title: decodeHtmlEntities(item.title),
      artist: decodeHtmlEntities(item.artist),
      playableInApp: true,
      isSearchOnly: false,
      externalOptions: item.sourceId === 'internet_archive'
        ? [{ id: 'internet_archive', label: 'Internet Archive · Giấy phép', url: item.externalUrl }, ...buildOfficialExternalOptions(item.title, item.kind, item.youtubeVideoId)]
        : buildOfficialExternalOptions(item.title, item.kind, item.youtubeVideoId),
    }));
}

/**
 * Legal public Apple iTunes Search API (returns real 30-second AAC audio preview URLs & artwork).
 * Always transparently labeled as a 30s legal preview so users are never misled.
 */
async function searchItunesMusicPreviews(query: string, limit = 6): Promise<MediaTrackItem[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    query
  )}&media=music&entity=song&country=vn&limit=${limit}`;

  const data = await fetchJsonWithTimeout<{
    results?: Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      previewUrl?: string;
      artworkUrl100?: string;
      trackViewUrl?: string;
    }>;
  }>(url, 9000);

  if (!data?.results?.length) return [];

  return data.results
    .filter((r) => Boolean(r.previewUrl && r.previewUrl.startsWith('https://') && r.trackName))
    .map((r) => {
      const title = String(r.trackName).trim();
      const artist = String(r.artistName || 'Nghệ sĩ').trim();
      const artwork = r.artworkUrl100
        ? r.artworkUrl100.replace('100x100bb', '300x300bb')
        : undefined;
      return {
        id: `itunes-${r.trackId || Math.random().toString(36).slice(2)}`,
        kind: 'music' as const,
        title,
        artist,
        sourceId: 'itunes_preview' as const,
        sourceLabel: 'Apple Music · Nghe thử 30s',
        thumbnailUrl: artwork,
        playableInApp: true,
        isSearchOnly: false,
        audioPreviewUrl: r.previewUrl,
        externalUrl: r.trackViewUrl || `https://music.youtube.com/search?q=${encodeURIComponent(`${title} ${artist}`)}`,
        externalOptions: buildOfficialExternalOptions(`${title} ${artist}`, 'music'),
      };
    });
}

/**
 * Searches real, legal media sources only. Never fabricates URLs or guesses video IDs.
 * On Android, music is played only when a real direct audio URL is available to the
 * in-app native music service. YouTube video IDs are not audio stream URLs.
 * Apple's iTunes fallback is clearly labeled as a 30-second preview.
 */
/**
 * Build a Media3 track only from an explicit direct media URL supplied by the user
 * or a trusted source. YouTube watch/embed URLs are intentionally excluded: they
 * must stay on YouTube's official IFrame player and are not ExoPlayer stream URLs.
 */
export function createDirectVideoTrack(rawUrl: string): MediaTrackItem | null {
  const candidate = String(rawUrl || "").trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:")
        || !parsed.hostname || parsed.username || parsed.password) return null;
    const extension = parsed.pathname.toLowerCase().match(/\.(mp4|m4v|mov|webm|m3u8|mpd)$/)?.[1];
    if (!extension) return null;
    const mimeByExtension: Record<string, string> = {
      mp4: "video/mp4",
      m4v: "video/x-m4v",
      mov: "video/quicktime",
      webm: "video/webm",
      m3u8: "application/x-mpegURL",
      mpd: "application/dash+xml",
    };
    const directUrl = parsed.toString();
    const lastSegment = parsed.pathname.split("/").filter(Boolean).pop() || "Video trực tiếp";
    let title = lastSegment;
    try { title = decodeURIComponent(lastSegment); } catch { /* Keep the encoded filename. */ }
    title = decodeHtmlEntities(title.replace(/\.[^.]+$/, "")) || "Video trực tiếp";
    const externalOptions: MediaExternalOption[] = [{
      id: "browser",
      label: "Mở nguồn gốc",
      url: directUrl,
    }];
    return {
      id: `direct-video-${encodeURIComponent(parsed.hostname + parsed.pathname).slice(0, 120)}`,
      kind: "movie",
      title,
      artist: parsed.hostname,
      sourceId: "direct_stream",
      sourceLabel: "Video trực tiếp · Native Media3",
      playableInApp: true,
      isSearchOnly: false,
      directPlaybackUrl: directUrl,
      mediaMimeType: mimeByExtension[extension],
      externalUrl: directUrl,
      externalOptions,
    };
  } catch {
    return null;
  }
}

export async function searchLegalMedia(
  rawQuery: string,
  kind: MediaItemKind = 'music',
  limit = 6,
  options?: { forceYouTubeVideo?: boolean }
): Promise<MediaSearchResult> {
  const query = rawQuery.trim();
  const resolvedExternalOptions = buildOfficialExternalOptions(query || (kind === 'movie' ? 'phim mới' : 'nhạc việt'), kind);
  // Keep official external destinations available only as user-selected alternatives.
  const externalOptions = isNativeAndroid() && kind === 'music'
    ? [...resolvedExternalOptions.filter((option) => option.id === 'youtube_music'), ...resolvedExternalOptions.filter((option) => option.id !== 'youtube_music')]
    : resolvedExternalOptions;
  const fallbackSearchUrl = externalOptions[0].url;

  if (!query) {
    return {
      ok: false,
      query: '',
      kind,
      items: [],
      playableItems: [],
      fallbackSearchUrl,
      externalOptions,
      note: 'Vui lòng nói hoặc nhập tên bài hát hoặc bộ phim cần tìm.',
    };
  }

  // Explicit song-title playback must resolve a verified YouTube video ID first.
  // Do not select an unrelated direct-audio/Archive result or launch YouTube's home/search screen.
  if (options?.forceYouTubeVideo) {
    const youtubeItems = await searchYouTubeFirst(query, kind, limit);
    const youtubeOptions = youtubeItems[0]?.externalOptions
      || buildOfficialExternalOptions(query, kind);
    return {
      ok: youtubeItems.length > 0,
      query,
      kind,
      items: youtubeItems,
      playableItems: youtubeItems,
      fallbackSearchUrl: youtubeItems[0]?.externalUrl || youtubeOptions[0].url,
      externalOptions: youtubeOptions,
      note: youtubeItems.length > 0
        ? `Đã tìm thấy video YouTube cụ thể cho "${query}". Đang mở trực tiếp video đó.`
        : `Không tìm được mã video YouTube hợp lệ cho "${query}". Không mở trang chủ hoặc trang tìm kiếm thay thế.`,
    };
  }

  if (kind === 'movie') {
    const directVideo = createDirectVideoTrack(query);
    if (directVideo) {
      return {
        ok: true,
        query,
        kind,
        items: [directVideo],
        playableItems: [directVideo],
        fallbackSearchUrl: directVideo.externalUrl,
        externalOptions: directVideo.externalOptions,
        note: 'Đã nhận diện URL video trực tiếp. Video sẽ mở bằng Native Media3; hỗ trợ MP4, HLS và DASH nếu nguồn không khóa DRM.',
      };
    }

    // Voice movie commands must search YouTube first and immediately hand the
    // verified video ID to the existing in-app player. Licensed archive/backend
    // results remain fallback sources only when YouTube has no embeddable match.
    const youtubeItems = await searchYouTubeFirst(query, kind, limit);
    if (youtubeItems.length > 0) {
      const first = youtubeItems[0];
      return {
        ok: true,
        query,
        kind,
        items: youtubeItems,
        playableItems: youtubeItems,
        fallbackSearchUrl: first.externalUrl,
        externalOptions: first.externalOptions,
        note: `Tìm thấy ${youtubeItems.length} video YouTube phù hợp cho "${query}". Đang mở trực tiếp trong trình phát của tab Web.`,
      };
    }
  }

  let items: MediaTrackItem[] = [];

  // Android must not depend on VITE_API_BASE_URL or a separately deployed server.
  // Query Internet Archive's public JSON APIs directly, then give verified files to Media3.
  if (isNativeAndroid()) {
    const archiveTracks = await searchInternetArchiveMedia(query, kind, limit);
    if (archiveTracks.length > 0) {
      items = archiveTracks.map((track) => ({
        ...track,
        externalOptions: [
          { id: 'internet_archive' as const, label: 'Internet Archive · Giấy phép', url: track.externalUrl },
          ...buildOfficialExternalOptions(track.title, kind),
        ],
      }));
    }
  }

  if (items.length === 0 && isNativeAndroid() && kind === 'music') {
    // 1) Prefer a separately identified, authorized full-length audio stream.
    // Only these tracks are routed to NativeMusicPlaybackService / Media3.
    const backendItems = await searchBackendMediaEndpoint(query, kind, limit);
    const nativeFullTracks = backendItems.filter((item) => Boolean(
      item.fullTrackAudioUrl &&
      /^https?:\/\//i.test(item.fullTrackAudioUrl)
    ));

    if (nativeFullTracks.length > 0) {
      items = nativeFullTracks;
    }

    // YouTube IDs are page/video references, not direct audio streams. Do not
    // route them to an Android IFrame mini-player or label them as background
    // playback. If no authorized full-track URL exists, return search-only so
    // the user can explicitly choose an external YouTube destination.
    // Deliberately do not fall back to iTunes 30-second previews on Android.
  } else if (items.length === 0) {
    // Backend/YouTube fallback only when no licensed direct Archive source was found.
    items = await searchBackendMediaEndpoint(query, kind, limit);

    // Preserve the official YouTube Data API as fallback.
    if (items.length === 0) {
      items = await searchYouTubeDataApi(query, kind, limit);
    }

    // iTunes 30-second previews are forbidden for this app's music playback.
    // Never query or enqueue preview URLs as a fallback.
  }

  // Android music fallback: search the official, embeddable YouTube catalogue
  // when no authorized direct full-track stream was found. Keep these results
  // search-only: a YouTube video ID is NOT an audio URL and must never be sent
  // to NativeMusicPlaybackService. The user can open the verified YouTube item
  // in the existing in-app Web player (foreground playback, not background).
  let androidYouTubeMusicFallback: MediaTrackItem[] = [];
  if (isNativeAndroid() && kind === 'music' && items.length === 0) {
    androidYouTubeMusicFallback = await searchYouTubeFirst(query, 'music', limit);
    // Verified YouTube IDs can play through the official visible IFrame inside
    // LiquidMediaPlayer. They are never passed to NativeMusicPlaybackService/Media3
    // and are not advertised as unrestricted background audio.
    if (androidYouTubeMusicFallback.length > 0) {
      items = androidYouTubeMusicFallback.map((track) => ({
        ...track,
        playableInApp: true,
        isSearchOnly: false,
      }));
    }
  }

  const playableItems = items.filter((i) => i.playableInApp);
  if (playableItems.length > 0) {
    const first = playableItems[0];
    const sourceNote =
      first.sourceId === 'internet_archive'
        ? `Tìm thấy ${playableItems.length} nguồn ${kind === 'movie' ? 'video' : 'nhạc'} có giấy phép CC/Public Domain từ Internet Archive. Android phát URL trực tiếp bằng Native Media3.`
        : first.sourceId === 'itunes_preview'
        ? isNativeAndroid()
          ? `Tìm thấy ${playableItems.length} bản nghe thử hợp lệ (30 giây) từ Apple Music. Nhạc đang phát qua Media3 và có điều khiển Play/Pause/Stop trong thông báo.`
          : `Tìm thấy ${playableItems.length} bản nghe thử hợp lệ (30 giây) từ Apple Music cho "${query}". Để phát bản đầy đủ trong app, bấm "Mở bằng YouTube".`
        : `Tìm thấy ${playableItems.length} kết quả ${kind === 'movie' ? 'video/phim' : 'nhạc'} từ ${first.sourceLabel} cho "${query}".`;
    return {
      ok: true,
      query,
      kind,
      items: playableItems,
      playableItems,
      fallbackSearchUrl: first.externalUrl,
      externalOptions: first.externalOptions,
      note: sourceNote,
    };
  }

  // When a verified YouTube result exists, expose its exact official watch URL
  // instead of a generic search URL. It is deliberately not an audio stream.
  const youtubeFallback = androidYouTubeMusicFallback[0];
  const fallbackOptions = youtubeFallback
    ? buildOfficialExternalOptions(youtubeFallback.title, 'music', youtubeFallback.youtubeVideoId)
    : externalOptions;

  // Honest search-only fallback — NEVER mark playableInApp = true!
  const searchOnlyItem: MediaTrackItem = {
    id: `search-${Date.now()}`,
    kind,
    title: query,
    artist: kind === 'movie' ? 'Kết quả tìm kiếm phim' : 'Kết quả tìm kiếm nhạc',
    sourceId: 'external_search',
    sourceLabel: 'Chỉ liên kết tìm kiếm (YouTube)',
    playableInApp: false,
    isSearchOnly: true,
    externalUrl: fallbackOptions[0]?.url || fallbackSearchUrl,
    externalOptions: fallbackOptions,
  };

  return {
    ok: false,
    query,
    kind,
    items: [searchOnlyItem],
    playableItems: [],
    fallbackSearchUrl: fallbackOptions[0]?.url || fallbackSearchUrl,
    externalOptions: fallbackOptions,
    note: isNativeAndroid() && kind === 'music'
      ? youtubeFallback
        ? `Đã tìm thấy "${youtubeFallback.title}". Bài hát sẽ phát trong trình phát nhạc tích hợp khi ứng dụng đang mở; phát nền phụ thuộc giới hạn của YouTube.`
        : `Chưa tìm thấy luồng âm thanh được phép phát trực tiếp trong ứng dụng cho "${query}". Em không tự chuyển sang YouTube Music; anh có thể chọn nguồn ngoài nếu muốn.`
      : `Chưa lấy được nguồn phát trực tiếp trong app cho "${query}". Có thể mở kết quả tìm kiếm trên YouTube / trình duyệt chính thức.`,
  };
}
