import { useEffect, useState } from 'react';

const videoInputs = async (): Promise<MediaDeviceInfo[]> => {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
};

/**
 * Đổi sang camera kế tiếp (trước <-> sau trên điện thoại, hoặc camera khác trên máy tính) và trả về track mới.
 * Track cũ được dừng trước vì nhiều máy không mở được hai camera cùng lúc; nếu mở camera mới lỗi thì mở lại camera cũ.
 * Trả về null nếu chỉ có một camera. Nơi gọi tự gắn track mới vào luồng / kết nối.
 */
export const openNextCamera = async (
  current: MediaStreamTrack | null,
  constraints: MediaTrackConstraints = {}
): Promise<MediaStreamTrack | null> => {
  const devices = (await videoInputs()).filter((d) => d.deviceId);
  if (devices.length < 2) return null;
  const currentId = current?.getSettings().deviceId;
  const index = devices.findIndex((d) => d.deviceId === currentId);
  const next = devices[(index + 1) % devices.length];
  const { facingMode: _ignored, ...base } = constraints; // facingMode làm deviceId bị bỏ qua
  const open = async (deviceId: string) =>
    (await navigator.mediaDevices.getUserMedia({ video: { ...base, deviceId: { exact: deviceId } }, audio: false })).getVideoTracks()[0];

  current?.stop();
  try {
    return await open(next.deviceId);
  } catch (err) {
    if (currentId) {
      try { await open(currentId); } catch { /* nơi gọi sẽ báo lỗi */ }
    }
    throw err;
  }
};

/** Máy có từ 2 camera trở lên không (tính lại khi luồng đổi hoặc cắm / rút camera). */
export const useHasMultipleCameras = (...deps: unknown[]): boolean => {
  const [multiple, setMultiple] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => videoInputs().then((list) => alive && setMultiple(list.length > 1)).catch(() => {});
    void check();
    navigator.mediaDevices?.addEventListener?.('devicechange', check);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', check);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return multiple;
};
