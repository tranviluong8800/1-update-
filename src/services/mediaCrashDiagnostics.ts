import { showCapsuleNotice } from './toastBus';

function errorParts(error: unknown): { name: string; message: string; stack: string } {
  if (error instanceof Error) {
    return {
      name: error.name || 'Error',
      message: error.message || 'Không có message',
      stack: typeof error.stack === 'string' ? error.stack : '',
    };
  }
  let message = '';
  try { message = typeof error === 'string' ? error : JSON.stringify(error); }
  catch { message = String(error); }
  return { name: 'UnknownError', message: message || 'Không có message', stack: '' };
}

export function isMediaPlaybackError(value: unknown): boolean {
  const parts = errorParts(value);
  const text = parts.name + ' ' + parts.message + ' ' + parts.stack + ' ' + String(value || '');
  return /video|media|youtube|tabweb|liquidmediaplayer|mediaplayerstore|iframe_api|usevideoplayerengine/i.test(text);
}

export function reportMediaPlaybackError(error: unknown, context: string): void {
  try {
    const parts = errorParts(error);
    const stackLines = parts.stack.split('\n').map((line) => line.trim()).filter(Boolean);
    const nearestFrame = stackLines.find((line) => /:\d+:\d+/.test(line)) || stackLines[0] || 'Không có stacktrace/file:line';
    const details = [
      'Exception: ' + parts.name,
      'Message: ' + parts.message,
      'Context: ' + context,
      'File/line gần nhất: ' + nearestFrame,
      parts.stack ? 'Stacktrace:\n' + parts.stack.slice(0, 7000) : 'Stacktrace: unavailable',
    ].join('\n');
    console.error('[VL-MEDIA-ERROR]', details);
    showCapsuleNotice({
      severity: 'error',
      title: 'Đã chặn lỗi trình phát media',
      message: parts.name + ': ' + parts.message + '. Ứng dụng giữ nguyên phiên; anh có thể thử lại trong tab Web.',
      details,
      durationMs: 12000,
    });
  } catch {
    // Diagnostics must never throw into the media caller.
  }
}
