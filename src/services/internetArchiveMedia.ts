export type ArchiveMediaKind = 'music' | 'movie';
export interface ArchiveMediaFile { name?: string; format?: string; source?: string; size?: string | number; length?: string | number; private?: string | boolean; }
const LICENSE_REUSE_PATTERNS = [
 /creativecommons\.org\/publicdomain\/(?:mark|zero)\//i,
 /creativecommons\.org\/licenses\/cc0\//i,
 /creativecommons\.org\/licenses\/by\/[0-9.]+\/?$/i,
 /creativecommons\.org\/licenses\/by-sa\/[0-9.]+\/?$/i,
 /creativecommons\.org\/licenses\/by-nd\/[0-9.]+\/?$/i,
];
export function isCommerciallyReusableArchiveLicense(raw: unknown): boolean {
 const license=String(raw||'').trim();
 if(!/^https?:\/\//i.test(license)) return false;
 if(/creativecommons\.org\/licenses\/(?:by-nc|by-nc-sa|by-nc-nd)\//i.test(license)) return false;
 return LICENSE_REUSE_PATTERNS.some((pattern)=>pattern.test(license));
}
export function parseArchiveDuration(raw: unknown): number|undefined {
 if(typeof raw==='number'&&Number.isFinite(raw)&&raw>0) return Math.round(raw);
 const value=String(raw||'').trim();
 if(!value) return undefined;
 if(/^\d+(?:\.\d+)?$/.test(value)){const n=Number(value);return Number.isFinite(n)&&n>0?Math.round(n):undefined;}
 if(!/^\d{1,3}:\d{1,2}:\d{1,2}(?:\.\d+)?$/.test(value)) return undefined;
 const p=value.split(':').map(Number); const n=p[0]*3600+p[1]*60+p[2];
 return Number.isFinite(n)&&n>0?Math.round(n):undefined;
}
function ext(name:string):string{return name.toLowerCase().split('?')[0].split('.').pop()||'';}
export function selectArchiveMediaFile(files:ArchiveMediaFile[],kind:ArchiveMediaKind):ArchiveMediaFile|null{
 const priorities=kind==='music'?['mp3','m4a','ogg','flac','wav','aac']:['mp4','m4v','webm','mov'];
 const candidates=(Array.isArray(files)?files:[]).filter((f)=>{
  const name=String(f?.name||'');
  if(!name||name.startsWith('_')||/(?:_meta\.xml|_files\.xml|thumb|poster|sample|\.torrent)$/i.test(name))return false;
  if(f.private===true||String(f.private||'')==='true'||String(f.source||'').toLowerCase()==='metadata')return false;
  const size=Number(f.size||0); return !Number.isFinite(size)||size>0;
 });
 for(const extension of priorities){const found=candidates.find((f)=>ext(String(f.name||''))===extension);if(found)return found;}
 return null;
}
export function buildArchiveDownloadUrl(id:string,name:string):string{
 return 'https://archive.org/download/'+encodeURIComponent(id)+'/'+encodeURIComponent(name);
}
export function archiveMediaMimeType(name:string):string{
 const map:Record<string,string>={mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',flac:'audio/flac',wav:'audio/wav',aac:'audio/aac',mp4:'video/mp4',m4v:'video/x-m4v',webm:'video/webm',mov:'video/quicktime'};
 return map[ext(name)]||'application/octet-stream';
}
