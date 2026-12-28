import { stripAccentsLower } from './assistantEngine';

export function isSensitiveBusinessQuery(text: string): boolean {
  const n = stripAccentsLower(text);
  return ['don hang','len don','tao don','xem don','doanh thu','loi nhuan','so quy','tien','cong no','con no','khach hang','khach ','bao nhieu','ban duoc','ton kho','kho may','bao cao','hoa don','phieu ban','xuat pdf','in phieu','thong bao','tin nhan','zalo','messenger','ngan hang','chuyen khoan','giao dich','so dien thoai','goi cho','goi dien','nhan tin','cai dat','sao luu','api','xoa '].some((term) => n.includes(term));
}

export function getSafeLockScreenAnswer(text: string): string | null {
  const n = stripAccentsLower(text);
  if (n.includes('may gio') || n.includes('gio roi') || n.includes('bao nhieu gio')) {
    const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    return 'Bây giờ là ' + nowStr + ' anh Lương nhé.';
  }
  if (n.includes('ngay may') || n.includes('thu may') || n.includes('hom nay ngay')) {
    const dateStr = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    return 'Hôm nay là ' + dateStr + '.';
  }
  return null;
}
