export type ArchiveMediaKind = 'music' | 'movie';
export interface ArchiveMediaFile {
  name?: string; format?: string; source?: string; size?: string | number;
  length?: string | number; private?: string | boolean;
}
export interface ArchiveMediaTrack {
  id: string; kind: ArchiveMediaKind; title: string; artist: string;
  sourceId: 'internet_archive'; sourceLabel: string; thumbnailUrl: string;
  playableInApp: true; isSearchOnly: false; fullTrackAudioUrl?: string;
  directPlaybackUrl?: string; mediaMimeType: string; durationSec?: number;
  licenseUrl: string; externalUrl: string;
}
const LICENSE_REUSE_PATTERNS = [
  /creativecommons\.org\/publicdomain\/(?:mark|zero)\//i,
  /creativecommons\.org\/licenses\/cc0\//i,
  /creativecommons\.org\/licenses\/by\/[0-9.]+\/?$/i,
  /creativecommons\.org\/licenses\/by-sa\/[0-9.]+\/?$/i,
  /creativecommons\.org\/licenses\/by-nd\/[0-9.]+\/?$/i,
];
export function isCommerciallyReusableArchiveLicense(raw: unknown): boolean {
  const license = String(raw || '').trim();
  if (!/^https?:\/\//i.test(license)) return false;
  if (/creativecommons\.org\/licenses\/(?:by-nc|by-nc-sa|by-nc-nd)\//i.test(license)) return false;
  return LICENSE_REUSE_PATTERNS.some((pattern) => pattern.test(license));
}
export function parseArchiveDuration(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  const value = String(raw || '').trim();
  if (!value) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : undefined;
  }
  if (!/^\d{1,3}:\d{1,2}:\d{1,2}(?:\.\d+)?$/.test(value)) return undefined;
  const parts = value.split(':').map(Number);
  const seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : undefined;
}
function extensionOf(name: string): string {
  return name.toLowerCase().split('?')[0].split('.').pop() || '';
}
export function selectArchiveMediaFile(files: ArchiveMediaFile[], kind: ArchiveMediaKind): ArchiveMediaFile | null {
  const priorities = kind === 'music'
    ? ['mp3', 'm4a', 'ogg', 'flac', 'wav', 'aac']
    : ['mp4', 'm4v', 'webm', 'mov'];
  const candidates = (Array.isArray(files) ? files : []).filter((file) => {
    const name = String(file?.name || '');
    if (!name || name.startsWith('_') || /(?:_meta\.xml|_files\.xml|thumb|poster|sample|\.torrent)$/i.test(name)) return false;
    if (file.private === true || String(file.private || '') === 'true') return false;
    if (String(file.source || '').toLowerCase() === 'metadata') return false;
    const size = Number(file.size || 0);
    return Number.isFinite(size) && size > 0;
  });
  for (const extension of priorities) {
    const match = candidates.find((file) => extensionOf(String(file.name || '')) === extension);
    if (match) return match;
  }
  return null;
}
export function buildArchiveDownloadUrl(identifier: string, filename: string): string {
  return 'https://archive.org/download/' + encodeURIComponent(identifier) + '/' + encodeURIComponent(filename);
}
export function archiveMediaMimeType(filename: string): string {
  const mimeTypes: Record<string, string> = {
    mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac',
    wav: 'audio/wav', aac: 'audio/aac', mp4: 'video/mp4', m4v: 'video/x-m4v',
    webm: 'video/webm', mov: 'video/quicktime',
  };
  return mimeTypes[extensionOf(filename)] || 'application/octet-stream';
}
export async function searchInternetArchiveMedia(
  rawQuery: string, kind: ArchiveMediaKind, limit = 6, fetcher: typeof fetch = fetch,
): Promise<ArchiveMediaTrack[]> {
  const query = String(rawQuery || '').trim().replace(/\s+/g, ' ').slice(0, 160);
  if (!query) return [];
  const safeTitle = query.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const terms = query.split(/\\s+/).filter((term) => term.length >= 2);
  const queries = [
    'mediatype:' + (kind === 'music' ? 'audio' : 'movies') + ' AND title:"' + safeTitle + '"',
    ...(terms.length > 1
      ? ['mediatype:' + (kind === 'music' ? 'audio' : 'movies') + ' AND title:(' + terms.map((term) => '"' + term.replace(/"/g, '') + '"').join(' AND ') + ')']
      : []),
  ];
  try {
    const found = new Map<string, { identifier?: string; title?: string; creator?: string | string[]; licenseurl?: string }>();
    for (const archiveQuery of queries) {
      const params = new URLSearchParams();
      params.set('q', archiveQuery);
      ['identifier', 'title', 'creator', 'licenseurl'].forEach((field) => params.append('fl[]', field));
      params.set('rows', String(Math.max(8, Math.min(30, limit * 4))));
      params.set('page', '1');
      params.set('output', 'json');
      params.append('sort[]', 'downloads desc');
      const response = await fetcher('https://archive.org/advancedsearch.php?' + params.toString(), {
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) continue;
      const data = await response.json() as {
        response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[]; licenseurl?: string }> };
      };
      for (const doc of data.response?.docs || []) {
        if (doc.identifier) found.set(String(doc.identifier), doc);
      }
      if (found.size >= Math.max(1, limit * 2)) break;
    }
    const docs = Array.from(found.values())
      .slice(0, Math.min(12, Math.max(1, limit * 2)));
    const docs = (data.response?.docs || []).filter((doc) => Boolean(doc.identifier))
      .slice(0, Math.min(12, Math.max(1, limit * 2)));
    const results = await Promise.all(docs.map(async (doc): Promise<ArchiveMediaTrack | null> => {
      try {
        const identifier = String(doc.identifier || '');
        const metadataResponse = await fetcher(
          'https://archive.org/metadata/' + encodeURIComponent(identifier),
          { signal: AbortSignal.timeout(9000) },
        );
        if (!metadataResponse.ok) return null;
        const record = await metadataResponse.json() as {
          metadata?: Record<string, unknown>; files?: ArchiveMediaFile[];
        };
        const metadata = record.metadata || {};
        const licenseUrl = String(metadata.licenseurl || doc.licenseurl || '');
        if (!isCommerciallyReusableArchiveLicense(licenseUrl)) return null;
        const file = selectArchiveMediaFile(record.files || [], kind);
        if (!file?.name) return null;
        const durationSec = parseArchiveDuration(file.length) ?? parseArchiveDuration(metadata.runtime);
        if (kind === 'music' && (!durationSec || durationSec < 60)) return null;
        const creatorValue = metadata.creator ?? doc.creator;
        const artist = Array.isArray(creatorValue)
          ? creatorValue.map((value) => String(value)).filter(Boolean).join(', ')
          : String(creatorValue || 'Internet Archive');
        const filename = String(file.name);
        const playbackUrl = buildArchiveDownloadUrl(identifier, filename);
        const track: ArchiveMediaTrack = {
          id: 'ia-' + identifier + '-' + encodeURIComponent(filename).slice(0, 100),
          kind, title: String(metadata.title || doc.title || query).trim(), artist,
          sourceId: 'internet_archive',
          sourceLabel: 'Internet Archive · Giấy phép CC/Public Domain',
          thumbnailUrl: 'https://archive.org/services/img/' + encodeURIComponent(identifier),
          playableInApp: true, isSearchOnly: false,
          mediaMimeType: archiveMediaMimeType(filename), durationSec, licenseUrl,
          externalUrl: 'https://archive.org/details/' + encodeURIComponent(identifier),
        };
        if (kind === 'music') track.fullTrackAudioUrl = playbackUrl;
        else track.directPlaybackUrl = playbackUrl;
        return track;
      } catch { return null; }
    }));
    return results.filter((item): item is ArchiveMediaTrack => Boolean(item)).slice(0, limit);
  } catch { return []; }
}
