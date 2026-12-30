import { Preferences } from '@capacitor/preferences';

export interface OfflineKnowledgeEntry {
  id: string;
  question: string;
  answer: string;
  keywords: string[];
  confidence?: string;
}
export interface OfflineKnowledgePack {
  id: string;
  title: string;
  description: string;
  version: number;
  updatedAt: string;
  source: string;
  entries: OfflineKnowledgeEntry[];
}
export interface KnowledgePackMeta {
  id: string;
  title: string;
  description: string;
  version: number;
  entryCount: number;
  file: string;
  domain: string;
}
const STORAGE_PREFIX = 'vl_offline_knowledge_pack_v1_';
const RAW_BASE = 'https://raw.githubusercontent.com/tranviluong8800/1-update-/fix/video-player/public/knowledge/packs/';
export const OFFLINE_KNOWLEDGE_PACKS: KnowledgePackMeta[] = [
  { id:'bách-khoa', title:'Bách khoa tổng hợp', description:'Kiến thức nền tảng đa lĩnh vực', version:1, entryCount:3, file:'bách-khoa.json', domain:'Tổng hợp' },
  { id:'khoa-hoc-giao-duc', title:'Khoa học – giáo dục', description:'Phương pháp học và tư duy khoa học', version:1, entryCount:3, file:'khoa-hoc-giao-duc.json', domain:'Tổng hợp' },
  { id:'lich-van-hoa-viet', title:'Lịch – văn hóa Việt Nam', description:'Lịch âm, tiết khí và phong tục', version:1, entryCount:3, file:'lich-van-hoa-viet.json', domain:'Tổng hợp' },
  { id:'tu-dien-ngon-ngu', title:'Từ điển – ngôn ngữ', description:'Cách dùng từ và giao tiếp', version:1, entryCount:3, file:'tu-dien-ngon-ngu.json', domain:'Tổng hợp' },
  { id:'lich-su', title:'Lịch sử', description:'Phương pháp đọc và hiểu lịch sử', version:1, entryCount:3, file:'lich-su.json', domain:'Tổng hợp' },
  { id:'dia-ly', title:'Địa lý', description:'Địa lý tự nhiên và kinh tế', version:1, entryCount:3, file:'dia-ly.json', domain:'Tổng hợp' },
  { id:'thien-van', title:'Thiên văn', description:'Kiến thức thiên văn cơ bản', version:1, entryCount:3, file:'thien-van.json', domain:'Tổng hợp' },
  { id:'toan-hoc', title:'Toán học', description:'Toán học ứng dụng', version:1, entryCount:3, file:'toan-hoc.json', domain:'Tổng hợp' },
  { id:'vat-ly', title:'Vật lý', description:'Cơ học, nhiệt và điện cơ bản', version:1, entryCount:3, file:'vat-ly.json', domain:'Tổng hợp' },
  { id:'hoa-hoc', title:'Hóa học', description:'Hóa học nền tảng và an toàn', version:1, entryCount:3, file:'hoa-hoc.json', domain:'Tổng hợp' },
  { id:'sinh-hoc', title:'Sinh học', description:'Sinh học cơ bản', version:1, entryCount:3, file:'sinh-hoc.json', domain:'Tổng hợp' },
  { id:'suc-khoe', title:'Đời sống – sức khỏe', description:'Thông tin sức khỏe phổ thông', version:1, entryCount:3, file:'suc-khoe.json', domain:'Tổng hợp' },
  { id:'cong-nghe-dien-tu', title:'Công nghệ – điện tử', description:'Thiết bị điện tử và công nghệ số', version:1, entryCount:3, file:'cong-nghe-dien-tu.json', domain:'Tổng hợp' },
  { id:'doi-song', title:'Đời sống – kỹ năng', description:'Kỹ năng thực tế và tổ chức công việc', version:1, entryCount:3, file:'doi-song.json', domain:'Tổng hợp' },
  { id:'phap-luat', title:'Pháp luật – tài chính', description:'Kiến thức khái quát, cần kiểm tra quy định hiện hành', version:1, entryCount:3, file:'phap-luat.json', domain:'Tổng hợp' },
  { id:'may-moc-giay-da', title:'Máy móc ngành giày da', description:'Máy may, chặt, lạng, gò, mài và ép', version:1, entryCount:5, file:'may-moc-giay-da.json', domain:'Chuyên ngành' },
  { id:'ba-lo-tui-xach', title:'Ba lô – túi xách', description:'Kết cấu, công đoạn và máy chuyên dụng', version:1, entryCount:4, file:'ba-lo-tui-xach.json', domain:'Chuyên ngành' },
  { id:'vat-lieu-da-keo', title:'Vật liệu – da – keo', description:'Da, giả da, vải, chỉ và chất kết dính', version:1, entryCount:4, file:'vat-lieu-da-keo.json', domain:'Chuyên ngành' },
  { id:'quy-trinh-san-xuat', title:'Quy trình sản xuất', description:'Rập, cắt, may, lắp ráp và kiểm tra chất lượng', version:1, entryCount:3, file:'quy-trinh-san-xuat.json', domain:'Chuyên ngành' },
  { id:'bao-tri-sua-loi', title:'Bảo trì – sửa lỗi', description:'Chẩn đoán máy và phụ tùng', version:1, entryCount:4, file:'bao-tri-sua-loi.json', domain:'Chuyên ngành' },
  { id:'may-dap-in-logo', title:'Máy dập – in logo', description:'Ép nhiệt, dập nổi, dập chìm và in nhũ', version:1, entryCount:3, file:'may-dap-in-logo.json', domain:'Chuyên ngành' },
];
function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\\s]/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();
}
export async function getInstalledKnowledgePacks(): Promise<Record<string, OfflineKnowledgePack>> {
  const installed: Record<string, OfflineKnowledgePack> = {};
  for (const meta of OFFLINE_KNOWLEDGE_PACKS) {
    const saved = await Preferences.get({ key: STORAGE_PREFIX + meta.id }).catch(() => ({ value:null }));
    if (!saved.value) continue;
    try {
      const pack = JSON.parse(saved.value) as OfflineKnowledgePack;
      if (pack.id === meta.id && Array.isArray(pack.entries)) installed[meta.id] = pack;
    } catch { /* Ignore damaged cache; retain other valid packs. */ }
  }
  return installed;
}
export async function downloadOfflineKnowledgePack(meta: KnowledgePackMeta): Promise<OfflineKnowledgePack> {
  const url = RAW_BASE + encodeURIComponent(meta.file);
  const response = await fetch(url, { cache:'no-store' });
  if (!response.ok) throw new Error('Không tải được gói kiến thức (' + response.status + ').');
  const pack = await response.json() as OfflineKnowledgePack;
  if (pack.id !== meta.id || !Array.isArray(pack.entries) || pack.entries.length === 0) {
    throw new Error('Gói kiến thức không đúng cấu trúc hoặc không khớp mã gói.');
  }
  if (pack.entries.some(entry => !entry.id || !entry.question || !entry.answer || !Array.isArray(entry.keywords))) {
    throw new Error('Gói có mục kiến thức thiếu trường bắt buộc; bản đang cài được giữ nguyên.');
  }
  const serialized = JSON.stringify(pack);
  await Preferences.set({ key:STORAGE_PREFIX + meta.id, value:serialized });
  try { localStorage.setItem(STORAGE_PREFIX + meta.id, serialized); } catch { /* Preferences remains the durable copy. */ }
  return pack;
}
export function searchOfflineKnowledge(query: string): { answer:string; title:string; score:number } | null {
  const normalized = normalize(query);
  const queryTokens = [...new Set(normalized.split(' ').filter(token => token.length >= 2))];
  if (queryTokens.length < 2 || typeof localStorage === 'undefined') return null;

  const matches: Array<{ answer:string; title:string; score:number }> = [];
  for (const meta of OFFLINE_KNOWLEDGE_PACKS) {
    const raw = localStorage.getItem(STORAGE_PREFIX + meta.id);
    if (!raw) continue;
    try {
      const pack = JSON.parse(raw) as OfflineKnowledgePack;
      if (pack.id !== meta.id || !Array.isArray(pack.entries)) continue;
      for (const entry of pack.entries) {
        const question = normalize(entry.question);
        const questionTokens = [...new Set(question.split(' ').filter(token => token.length >= 2))];
        const keywords = entry.keywords.map(normalize).filter(Boolean);
        const exactQuestionMatch = normalized === question || normalized.includes(question);
        const matchedQuestionTokens = questionTokens.filter(token => queryTokens.includes(token)).length;
        const matchedKeywordPhrases = keywords.filter(keyword =>
          keyword.length >= 4 && (normalized.includes(keyword) || keyword.includes(normalized))
        );
        // A generic single word such as "keo" must never select a complete canned answer.
        if (!exactQuestionMatch && matchedQuestionTokens < 2 && matchedKeywordPhrases.length === 0) continue;
        let score = exactQuestionMatch ? 20 : matchedQuestionTokens * 4;
        score += matchedKeywordPhrases.length * 3;
        if (questionTokens.length > 0) score += matchedQuestionTokens / questionTokens.length;
        if (score >= 9) matches.push({ answer:entry.answer, title:entry.question, score });
      }
    } catch { /* Skip only the damaged pack. */ }
  }
  matches.sort((a,b)=>b.score-a.score);
  const best = matches[0];
  if (!best) return null;
  // Refuse ambiguous matches rather than returning an unrelated canned answer.
  if (matches[1] && matches[1].title !== best.title && matches[1].score >= best.score * 0.85) return null;
  return best;
}
