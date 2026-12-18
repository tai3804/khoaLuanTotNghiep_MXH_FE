import { useMemo, useSyncExternalStore } from 'react';
import { chatService } from './chatService';
import { mediaService, preloadImage } from './mediaService';

/**
 * Hàng đợi gửi ảnh / video / tệp / tin thoại trong chat, nằm ngoài các component:
 *  - chạy bất đồng bộ, đóng/thu nhỏ khung chat hay chuyển trang không làm dừng;
 *  - tệp được lưu trong IndexedDB, tải lại trang sẽ tự gửi tiếp (xem resume);
 *  - mọi nơi hiển thị (khung chat, chỉ báo) đọc cùng một trạng thái.
 */
export type UploadKind = 'IMAGE' | 'VIDEO' | 'FILE' | 'AUDIO';
export type UploadStage = 'uploading' | 'sending' | 'failed';

export interface ChatUpload {
  id: string;
  userId: string;
  conversationId: string;
  kind: UploadKind;
  name: string;
  size: number;
  createdAt: number;
  stage: UploadStage;
  /** blob: để hiển thị ngay trên máy (ảnh / video / thoại) */
  previewUrl?: string;
  /** đường dẫn trên máy chủ sau khi tải lên xong, trước khi tin nhắn được tạo */
  fileUrl?: string;
}

export interface UploadSentEvent {
  uploadId: string;
  conversationId: string;
  kind: UploadKind;
  name: string;
  size: number;
  fileUrl: string;
  messageId?: string;
}

// ---------- lưu tệp chờ gửi (IndexedDB) ----------
const DB_NAME = 'kltn-chat-uploads';
const STORE = 'uploads';

interface StoredUpload {
  id: string;
  userId: string;
  conversationId: string;
  kind: UploadKind;
  name: string;
  size: number;
  createdAt: number;
  fileUrl?: string;
  file: Blob;
}

const openDb = (): Promise<IDBDatabase | null> =>
  new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null); // trình duyệt chặn IndexedDB: vẫn gửi bình thường, chỉ không giữ được khi tải lại trang
    }
  });

const withStore = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
};

const dbPut = (rec: StoredUpload) => withStore('readwrite', (s) => s.put(rec));
const dbDelete = (id: string) => withStore('readwrite', (s) => s.delete(id));
const dbAll = async (): Promise<StoredUpload[]> => (await withStore<StoredUpload[]>('readonly', (s) => s.getAll())) || [];

// ---------- trạng thái ----------
let uploads: ChatUpload[] = [];
const files = new Map<string, Blob>();
const aborters = new Map<string, AbortController>();
const running = new Set<string>();
const progress = new Map<string, number>();

const listeners = new Set<() => void>();
const progressListeners = new Set<() => void>();
const sentListeners = new Set<(e: UploadSentEvent) => void>();
let notifier: ((upload: ChatUpload, reason?: string) => void) | null = null;
let resumedFor: string | null = null;

const emit = () => listeners.forEach((l) => l());
const emitProgress = () => progressListeners.forEach((l) => l());

const patch = (id: string, fields: Partial<ChatUpload>) => {
  uploads = uploads.map((u) => (u.id === id ? { ...u, ...fields } : u));
  emit();
};

const setProgress = (id: string, pct: number) => {
  if (progress.get(id) === pct) return;
  progress.set(id, pct);
  emitProgress();
};

const remove = (id: string) => {
  const u = uploads.find((x) => x.id === id);
  if (u?.previewUrl) URL.revokeObjectURL(u.previewUrl);
  uploads = uploads.filter((x) => x.id !== id);
  files.delete(id);
  aborters.delete(id);
  progress.delete(id);
  void dbDelete(id);
  emit();
  emitProgress();
};

const isCancelled = (err: any) => err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError';

const run = async (id: string) => {
  const upload = uploads.find((u) => u.id === id);
  const file = files.get(id);
  if (!upload || !file || running.has(id)) return;
  running.add(id);
  const controller = new AbortController();
  aborters.set(id, controller);
  patch(id, { stage: upload.fileUrl ? 'sending' : 'uploading' });

  try {
    let fileUrl = upload.fileUrl;
    if (!fileUrl) {
      setProgress(id, 0);
      let last = -1;
      const uploaded = await mediaService.uploadMedia(
        file as File,
        'chats',
        (pct) => {
          // tối đa 95% cho tới khi máy chủ xử lý xong
          const shown = Math.min(95, pct);
          if (shown - last >= 2) {
            last = shown;
            setProgress(id, shown);
          }
        },
        controller.signal,
      );
      if (!uploaded?.fileUrl) throw new Error('missing file url');
      fileUrl = uploaded.fileUrl;
      setProgress(id, 100);
      patch(id, { fileUrl, stage: 'sending' });
      // nhớ đã tải lên xong để lần gửi lại không tải lại tệp
      void dbPut({ ...toStored(upload, file), fileUrl });
    }

    const res = await chatService.sendFileMessage(upload.conversationId, fileUrl, upload.name, upload.kind);
    const messageId = res && (res.messageId || res.id) ? String(res.messageId || res.id) : undefined;
    // tải sẵn ảnh thật để chuyển từ ảnh xem trước (blob) sang ảnh trên máy chủ không bị chớp
    if (upload.kind === 'IMAGE') await preloadImage(mediaService.getMediaUrl(fileUrl));
    const event: UploadSentEvent = {
      uploadId: id,
      conversationId: upload.conversationId,
      kind: upload.kind,
      name: upload.name,
      size: upload.size,
      fileUrl,
      messageId,
    };
    sentListeners.forEach((l) => l(event));
    remove(id);
  } catch (err: any) {
    if (isCancelled(err)) return; // do người dùng hủy, đã được gỡ khỏi hàng đợi
    patch(id, { stage: 'failed' });
    notifier?.(uploads.find((u) => u.id === id) || upload, err?.response?.data?.message);
  } finally {
    running.delete(id);
    aborters.delete(id);
  }
};

const toStored = (u: ChatUpload, file: Blob): StoredUpload => ({
  id: u.id,
  userId: u.userId,
  conversationId: u.conversationId,
  kind: u.kind,
  name: u.name,
  size: u.size,
  createdAt: u.createdAt,
  fileUrl: u.fileUrl,
  file,
});

const newId = () => `up-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const chatUploads = {
  enqueue(input: { userId: string; conversationId: string; file: File; kind: UploadKind }): string {
    const { userId, conversationId, file, kind } = input;
    const upload: ChatUpload = {
      id: newId(),
      userId,
      conversationId,
      kind,
      name: file.name,
      size: file.size,
      createdAt: Date.now(),
      stage: 'uploading',
      previewUrl: kind === 'FILE' ? undefined : URL.createObjectURL(file),
    };
    files.set(upload.id, file);
    progress.set(upload.id, 0);
    uploads = [...uploads, upload];
    emit();
    void dbPut(toStored(upload, file));
    void run(upload.id);
    return upload.id;
  },

  /** Gửi lại tệp bị lỗi (nếu đã tải lên xong thì chỉ gửi lại tin nhắn). */
  retry(id: string) {
    void run(id);
  },

  /** Hủy tệp đang tải lên hoặc đã lỗi; tệp đã tải xong và đang tạo tin nhắn thì không hủy được. */
  cancel(id: string) {
    const u = uploads.find((x) => x.id === id);
    if (!u || (u.stage === 'sending' && running.has(id))) return;
    aborters.get(id)?.abort();
    remove(id);
  },

  /** Sau khi tải lại trang: nạp các tệp chưa gửi xong của người dùng này và gửi tiếp. */
  async resume(userId: string) {
    if (resumedFor === userId) return;
    resumedFor = userId;
    const stored = (await dbAll()).filter((r) => r.userId === userId && !uploads.some((u) => u.id === r.id));
    stored.sort((a, b) => a.createdAt - b.createdAt);
    if (resumedFor !== userId || !stored.length) return;
    const restored: ChatUpload[] = stored.map((r) => {
      files.set(r.id, r.file);
      progress.set(r.id, 0);
      return {
        id: r.id,
        userId: r.userId,
        conversationId: r.conversationId,
        kind: r.kind,
        name: r.name,
        size: r.size,
        createdAt: r.createdAt,
        stage: r.fileUrl ? 'sending' : 'uploading',
        fileUrl: r.fileUrl,
        previewUrl: r.kind === 'FILE' ? undefined : URL.createObjectURL(r.file),
      } as ChatUpload;
    });
    uploads = [...uploads, ...restored];
    emit();
    restored.forEach((u) => void run(u.id));
  },

  /** Đăng xuất: bỏ hẳn trạng thái trong bộ nhớ (tệp đã lưu vẫn còn cho lần đăng nhập sau của đúng tài khoản). */
  reset() {
    uploads.forEach((u) => {
      aborters.get(u.id)?.abort();
      if (u.previewUrl) URL.revokeObjectURL(u.previewUrl);
    });
    uploads = [];
    files.clear();
    progress.clear();
    resumedFor = null;
    emit();
    emitProgress();
  },

  onSent(listener: (e: UploadSentEvent) => void) {
    sentListeners.add(listener);
    return () => {
      sentListeners.delete(listener);
    };
  },

  setNotifier(fn: ((upload: ChatUpload, reason?: string) => void) | null) {
    notifier = fn;
  },
};

// ---------- hook cho giao diện ----------
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const subscribeProgress = (l: () => void) => {
  progressListeners.add(l);
  return () => {
    progressListeners.delete(l);
  };
};

/** Các tệp đang gửi của một cuộc trò chuyện (danh sách chỉ đổi khi thêm / bớt / đổi trạng thái, không đổi theo từng % tiến độ). */
export const useChatUploads = (conversationId?: string | null, userId?: string | null): ChatUpload[] => {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return useMemo(
    () => (conversationId ? all.filter((u) => u.conversationId === conversationId && (!userId || u.userId === String(userId))) : []),
    [all, conversationId, userId],
  );
};

export const useChatUpload = (id?: string): ChatUpload | undefined => {
  const all = useSyncExternalStore(subscribe, () => uploads);
  return id ? all.find((u) => u.id === id) : undefined;
};

export const useUploadProgress = (id?: string): number =>
  useSyncExternalStore(subscribeProgress, () => (id ? progress.get(id) ?? 0 : 0));
