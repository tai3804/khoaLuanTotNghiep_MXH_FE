import { isNativeApp } from './platform';

export interface DeviceInfo {
  model?: string;
  os?: string;
  osVersion?: string;
  screen?: string;
}

let cached: Promise<DeviceInfo> | null = null;

/**
 * Thông tin thiết bị tự khai khi đăng nhập, phục vụ truy vết: mẫu máy, hệ điều hành, màn hình.
 * Trình duyệt không cho biết mẫu máy trên iPhone/Safari/máy tính; app Android và Chrome Android thì có.
 * Chỉ để tham khảo, máy chủ luôn đối chiếu thêm với User-Agent và IP.
 */
const collect = async (): Promise<DeviceInfo> => {
  const info: DeviceInfo = {};
  try {
    info.screen = `${window.screen.width}x${window.screen.height}@${window.devicePixelRatio || 1}`;
  } catch { /* bỏ qua */ }

  try {
    if (isNativeApp()) {
      const { Device } = await import('@capacitor/device');
      const d = await Device.getInfo();
      info.model = [d.manufacturer, d.model].filter(Boolean).join(' ') || undefined;
      info.os = d.operatingSystem || 'android';
      info.osVersion = d.osVersion;
      return info;
    }

    const uaData = (navigator as any).userAgentData;
    if (uaData?.getHighEntropyValues) {
      const high = await uaData.getHighEntropyValues(['model', 'platform', 'platformVersion']);
      info.model = high.model || undefined; // chỉ Chrome Android mới có
      info.os = high.platform || uaData.platform;
      info.osVersion = high.platformVersion;
    }
  } catch { /* bỏ qua, dùng suy đoán từ User-Agent bên dưới */ }

  const ua = navigator.userAgent;
  if (!info.os) {
    if (/iPhone|iPad|iPod/.test(ua)) info.os = 'iOS';
    else if (/Android/.test(ua)) info.os = 'Android';
    else if (/Windows/.test(ua)) info.os = 'Windows';
    else if (/Mac OS X/.test(ua)) info.os = 'macOS';
    else if (/Linux/.test(ua)) info.os = 'Linux';
  }
  if (!info.osVersion) {
    info.osVersion = /(?:Android|CPU (?:iPhone )?OS|Windows NT|Mac OS X) ([\d._]+)/.exec(ua)?.[1]?.replace(/_/g, '.');
  }
  if (!info.model) {
    if (/iPhone/.test(ua)) info.model = 'iPhone';
    else if (/iPad/.test(ua)) info.model = 'iPad';
    else info.model = /Android [\d.]+; ([^;)]+)/.exec(ua)?.[1]?.trim() || undefined;
  }
  return info;
};

/** Giá trị cho header X-Device-Info (JSON mã hoá URL để chỉ chứa ký tự ASCII). */
export const getDeviceInfoHeader = async (): Promise<string> => {
  if (!cached) cached = collect();
  return encodeURIComponent(JSON.stringify(await cached));
};
