import React, { useRef, useState } from 'react';
import { useHasMultipleCameras } from '../../utils/cameraSwitch';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  SwitchCamera,
  PhoneOff,
  Maximize2,
  Minimize2,
  Minus,
  Expand,
  Shrink,
} from 'lucide-react';
import { useCall } from '../../context/CallContext';
import type { CallParticipantView } from '../../context/CallContext';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { UserAvatar } from '../common/UserAvatar';
import { useSnapDrag } from './useSnapDrag';
import type { SnapCorner } from './useSnapDrag';

// Gắn luồng vào phần tử <video>/<audio> ngay khi phần tử xuất hiện (dùng làm callback ref).
// Thu nhỏ <-> phóng to, hay người kia bật/tắt camera, đều tạo phần tử mới mà `remoteStream` không đổi,
// nên gắn bằng useEffect([stream]) sẽ để phần tử mới không có hình/tiếng.
const attachStream = (el: HTMLMediaElement | null, stream: MediaStream | null | undefined): void => {
  if (!el || !stream) return;
  if (el.srcObject !== stream) el.srcObject = stream;
  if (el.paused) el.play().catch(() => {});
};

// Có hình thật sự để hiển thị: track còn sống, đang bật, và (với luồng từ xa) đã có dữ liệu chảy về.
// Track từ xa mới tạo ở trạng thái `muted` cho tới khi gói hình đầu tiên tới, nên chưa có hình thì hiện avatar thay vì khung đen.
const hasLiveVideo = (stream: MediaStream | null | undefined, remote: boolean): boolean =>
  !!stream && stream.getVideoTracks().some((track) => track.enabled && track.readyState === 'live' && (!remote || !track.muted));

const formatDuration = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

const STATUS_LABEL: Record<CallParticipantView['status'], string> = {
  ringing: 'Đang đổ chuông...',
  connecting: 'Đang kết nối...',
  connected: '',
};

interface CallTileProps {
  stream: MediaStream | null;
  name: string;
  avatar?: string;
  status?: CallParticipantView['status'];
  videoOff?: boolean;
  audioMuted?: boolean;
  isSelf?: boolean;
  compact?: boolean;
}

// Một ô người tham gia: hình nếu có, không thì avatar + tên (+ trạng thái "đang đổ chuông/đang kết nối")
const CallTile: React.FC<CallTileProps> = ({ stream, name, avatar, status = 'connected', videoOff, audioMuted, isSelf, compact }) => {
  const showVideo = status === 'connected' && !videoOff && hasLiveVideo(stream, !isSelf);
  const statusLabel = STATUS_LABEL[status];
  return (
    <div className="relative min-h-0 min-w-0 rounded-2xl overflow-hidden bg-[#151515] border border-white/10 flex items-center justify-center">
      {showVideo ? (
        <video
          ref={(el) => attachStream(el, stream)}
          autoPlay
          playsInline
          muted={isSelf}
          onLoadedMetadata={(event) => event.currentTarget.play().catch(() => {})}
          className={`w-full h-full object-cover ${isSelf ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="flex flex-col items-center gap-1.5 px-2 text-center">
          <div className={status !== 'connected' ? 'opacity-70' : ''}>
            <UserAvatar src={avatar} alt={name} size={compact ? 'md' : 'xl'} />
          </div>
          {!compact && <span className="max-w-full truncate text-sm font-bold text-white">{name}</span>}
          {statusLabel && (
            <span className={`flex items-center gap-1.5 text-white/70 ${compact ? 'text-[10px]' : 'text-xs'}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
              {statusLabel}
            </span>
          )}
        </div>
      )}
      {!compact && (
        <span className="absolute bottom-2 left-2 max-w-[75%] truncate rounded-md bg-black/60 px-2 py-1 text-xs font-semibold text-white backdrop-blur">
          {name}
        </span>
      )}
      {audioMuted && status === 'connected' && (
        <span
          className="absolute bottom-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-red-500/80 text-white"
          role="img"
          aria-label={`${name} đã tắt mic`}
        >
          <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      )}
    </div>
  );
};

// Ô camera của mình (cuộc gọi 1-1) kéo thả được; thả ra thì hít vào góc gần nhất. Mép trên chừa chỗ cho thanh tên/nút phía trên.
const PIP_CORNER_CLASS: Record<SnapCorner, string> = {
  tl: 'top-20 left-3 md:top-24 md:left-6',
  tr: 'top-20 right-3 md:top-24 md:right-6',
  bl: 'bottom-4 left-3 md:bottom-6 md:left-6',
  br: 'bottom-4 right-3 md:bottom-6 md:right-6',
};

// Cửa sổ thu nhỏ trôi nổi: kéo thả khắp màn hình, thả ra hít vào góc gần nhất. Góc dưới chừa chỗ cho thanh điều hướng trên điện thoại.
const MINI_CORNER_CLASS: Record<SnapCorner, string> = {
  tl: 'top-16 left-3 md:top-20 md:left-6',
  tr: 'top-16 right-3 md:top-20 md:right-6',
  bl: 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 md:bottom-6 md:left-6',
  br: 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-3 md:bottom-6 md:right-6',
};

const MINI_MAX_TILES = 4;

export const ActiveCallModal: React.FC = () => {
  const {
    callState,
    callSession,
    remoteUser,
    mediaType,
    localStream,
    remoteStream,
    remoteVideoMuted,
    callParticipants,
    participantCount,
    isAudioMuted,
    isVideoMuted,
    isScreenSharing,
    callDuration,
    isMinimized,
    endCall,
    toggleAudio,
    toggleVideo,
    switchCamera,
    toggleScreenShare,
    setIsMinimized,
  } = useCall();
  const hasMultipleCameras = useHasMultipleCameras(localStream);
  const canSwitchCamera = hasMultipleCameras && !isVideoMuted && !isScreenSharing;

  const { user } = useAuth();
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Trên điện thoại (dọc) video webcam ngang bị "object-contain" thu thành một dải nhỏ giữa nền đen,
  // nên mặc định lấp đầy khung; người dùng bấm nút ở thanh trên để về "vừa khung" (cần khi người kia chia sẻ màn hình).
  const [fillOnPhone, setFillOnPhone] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  // Ô camera của mình trong khung gọi lớn: chỉ kéo trong vùng hình, dưới thanh tên/nút
  const pip = useSnapDrag<HTMLDivElement>({
    initialCorner: 'tr',
    getBounds: () => {
      const canvas = canvasRef.current?.getBoundingClientRect();
      const headerBottom = headerRef.current?.getBoundingClientRect().bottom ?? canvas?.top ?? 0;
      if (!canvas) return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      return { left: canvas.left, top: Math.max(canvas.top, headerBottom), right: canvas.right, bottom: canvas.bottom };
    },
  });

  // Cửa sổ thu nhỏ: kéo khắp màn hình, chạm nhẹ để phóng to lại
  const mini = useSnapDrag<HTMLDivElement>({
    initialCorner: 'br',
    getBounds: () => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }),
    ignoreSelector: 'button',
    onTap: () => setIsMinimized(false),
  });

  // Toggle browser native fullscreen
  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  };

  if (callState !== 'calling' && callState !== 'connected' && callState !== 'ended') {
    return null;
  }

  const isVideo = mediaType === 'VIDEO';
  const isGroupCall = callSession?.channelType === 'GROUP';
  // Hiện hình người kia bất kể loại cuộc gọi: cuộc gọi thoại mà ai đó bật camera giữa chừng cũng phải thấy hình
  const hasRemoteVideo = hasLiveVideo(remoteStream, true) && !remoteVideoMuted;
  const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
  const showLocalPip = !isGroupCall && (isVideo || !isVideoMuted);
  const ringingCount = callParticipants.filter((participant) => participant.status === 'ringing').length;

  const selfAvatar = user?.avatar || '';
  const selfTile = { id: 'self', stream: localStream, name: 'Bạn', avatar: selfAvatar };
  const groupTiles = isGroupCall ? [selfTile, ...callParticipants] : [];
  const tileCount = groupTiles.length;
  const gridClass =
    tileCount <= 1 ? 'grid-cols-1' : tileCount === 2 ? 'grid-cols-1 md:grid-cols-2' : tileCount <= 4 ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3';

  const renderTile = (tile: (typeof groupTiles)[number], compact = false) => {
    if (tile.id === 'self') {
      return (
        <CallTile
          key="self"
          stream={localStream}
          name="Bạn"
          avatar={selfAvatar}
          isSelf
          videoOff={isVideoMuted}
          audioMuted={isAudioMuted}
          compact={compact}
        />
      );
    }
    const participant = tile as CallParticipantView;
    return (
      <CallTile
        key={participant.id}
        stream={participant.stream}
        name={participant.name}
        avatar={participant.avatar}
        status={participant.status}
        videoOff={participant.videoMuted}
        audioMuted={participant.audioMuted}
        compact={compact}
      />
    );
  };

  const cameraOffIsAlarming = isVideoMuted && isVideo; // cuộc gọi thoại: camera tắt là bình thường, không tô đỏ

  // 1. Minimized Floating PiP Mode (Allows navigating the social network while in call)
  if (isMinimized) {
    const miniTiles = groupTiles.slice(0, MINI_MAX_TILES);
    const hiddenTiles = groupTiles.length - miniTiles.length;
    return (
      <div
        ref={mini.ref}
        role="group"
        tabIndex={0}
        aria-label={`Cuộc gọi đang thu nhỏ${isGroupCall ? `, ${participantCount} người tham gia` : ''}. Chạm để mở rộng, kéo để di chuyển hoặc dùng phím mũi tên.`}
        {...mini.handlers}
        className={`fixed ${MINI_CORNER_CLASS[mini.corner]} z-[100] w-[min(18rem,calc(100vw-1.5rem))] bg-gray-900/95 border border-gray-700/60 rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl animate-fade-in motion-reduce:animate-none text-white select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
      >
        {/* Âm thanh cuộc gọi phải sống cả khi thu nhỏ; <video> bên dưới tắt tiếng để không bị tiếng đôi */}
        <audio ref={(el) => attachStream(el, remoteStream)} autoPlay playsInline className="hidden" />
        {/* Vùng hình: kéo để di chuyển, chạm nhẹ để phóng to */}
        <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden touch-none cursor-grab active:cursor-grabbing">
          {isGroupCall ? (
            <div className="grid grid-cols-2 auto-rows-fr gap-1 w-full h-full p-1 pointer-events-none">
              {miniTiles.map((tile) => renderTile(tile, true))}
            </div>
          ) : hasRemoteVideo ? (
            <video
              ref={(el) => attachStream(el, remoteStream)}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(event) => event.currentTarget.play().catch(() => {})}
              className="w-full h-full object-cover pointer-events-none"
            />
          ) : (
            <div className="flex flex-col items-center pointer-events-none">
              <UserAvatar src={remoteUser?.avatar} alt={remoteUser?.name || 'User'} size="md" />
              <span className="text-xs font-semibold mt-1 truncate max-w-[150px]">{remoteUser?.name}</span>
            </div>
          )}

          {/* Top overlay in PiP */}
          <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 text-[11px] bg-black/50 px-2 py-1 rounded-full backdrop-blur-md">
            <span className="text-green-400 font-mono font-medium">
              {callState === 'connected' ? formatDuration(callDuration) : 'Đang kết nối...'}
            </span>
            {isGroupCall && (
              <span className="text-white/80">
                · {participantCount} người{hiddenTiles > 0 ? ` (+${hiddenTiles})` : ''}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            className="absolute top-1 right-1 flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/70 hover:text-blue-400 transition cursor-pointer backdrop-blur-md"
            title="Mở rộng"
            aria-label="Mở rộng cuộc gọi"
          >
            <Maximize2 className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Bottom control bar in PiP */}
        <div className="flex items-center justify-around px-3 py-2 bg-gray-800/80">
          <button
            type="button"
            onClick={toggleAudio}
            className={`flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-full transition cursor-pointer ${
              isAudioMuted ? 'bg-red-500/20 text-red-400' : 'bg-gray-700/60 text-white hover:bg-gray-600'
            }`}
            title={isAudioMuted ? 'Bật Mic' : 'Tắt Mic'}
            aria-label={isAudioMuted ? 'Bật mic' : 'Tắt mic'}
            aria-pressed={isAudioMuted}
          >
            {isAudioMuted ? <MicOff className="w-4 h-4" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={toggleVideo}
            className={`flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-full transition cursor-pointer ${
              cameraOffIsAlarming ? 'bg-red-500/20 text-red-400' : 'bg-gray-700/60 text-white hover:bg-gray-600'
            }`}
            title={isVideoMuted ? 'Bật Camera' : 'Tắt Camera'}
            aria-label={isVideoMuted ? 'Bật camera' : 'Tắt camera'}
            aria-pressed={isVideoMuted}
          >
            {isVideoMuted ? <VideoOff className="w-4 h-4" aria-hidden="true" /> : <Video className="w-4 h-4" aria-hidden="true" />}
          </button>
          {canSwitchCamera && (
            <button
              type="button"
              onClick={switchCamera}
              className="flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-full bg-gray-700/60 text-white hover:bg-gray-600 transition cursor-pointer"
              title="Lật camera"
              aria-label="Lật camera"
            >
              <SwitchCamera className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={endCall}
            className="flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-full bg-red-500 hover:bg-red-600 text-white transition cursor-pointer"
            title={isGroupCall ? 'Rời cuộc gọi nhóm' : 'Kết thúc'}
            aria-label={isGroupCall ? 'Rời cuộc gọi nhóm' : 'Kết thúc cuộc gọi'}
          >
            <PhoneOff className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  // 2. Full Active Call Window
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md md:p-6 animate-fade-in motion-reduce:animate-none">
      <audio ref={(el) => attachStream(el, remoteStream)} autoPlay playsInline className="hidden" />
      <div
        ref={containerRef}
        className="relative w-full h-full md:max-w-4xl md:h-[88vh] bg-gradient-to-b from-gray-900 to-gray-950 md:rounded-3xl overflow-hidden shadow-2xl flex flex-col md:border border-gray-800"
      >
        {/* Top Header Bar */}
        <div ref={headerRef} className="absolute top-0 left-0 right-0 z-20 flex items-center justify-between p-4 md:p-6 bg-gradient-to-b from-black/80 via-black/30 to-transparent">
          <div className="flex items-center space-x-3 min-w-0">
            <UserAvatar src={remoteUser?.avatar} alt={remoteUser?.name || 'User'} size="sm" />
            <div className="min-w-0">
              <h4 className="text-white font-bold text-sm md:text-base leading-tight truncate">
                {remoteUser?.name}
              </h4>
              <p className="text-xs font-mono text-gray-300">
                {callState === 'calling' && 'Đang đổ chuông...'}
                {callState === 'connected' && (
                  <span className="text-green-400 font-semibold">{formatDuration(callDuration)}</span>
                )}
                {callState === 'ended' && <span className="text-red-400">Cuộc gọi kết thúc</span>}
                {isGroupCall && callState !== 'ended' && (
                  <span aria-live="polite">
                    {` · ${participantCount} người tham gia`}
                    {ringingCount > 0 && ` · ${ringingCount} đang đổ chuông`}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 text-white/80">
            <button
              type="button"
              onClick={() => setIsMinimized(true)}
              className="flex h-11 w-11 md:h-10 md:w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition cursor-pointer backdrop-blur-md"
              title="Thu nhỏ thành cửa sổ nổi"
              aria-label="Thu nhỏ thành cửa sổ nổi"
            >
              <Minus className="w-4 h-4" aria-hidden="true" />
            </button>
            {/* Chỉ trên điện thoại: đổi giữa lấp đầy khung (có thể cắt hai bên) và vừa khung (thấy đủ hình) */}
            {!isGroupCall && hasRemoteVideo && (
              <button
                type="button"
                onClick={() => setFillOnPhone((v) => !v)}
                className="md:hidden flex h-11 w-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition cursor-pointer backdrop-blur-md"
                title={fillOnPhone ? 'Hiện đủ hình' : 'Lấp đầy màn hình'}
                aria-label={fillOnPhone ? 'Hiện đủ hình' : 'Lấp đầy màn hình'}
                aria-pressed={fillOnPhone}
              >
                {fillOnPhone ? <Shrink className="w-4 h-4" aria-hidden="true" /> : <Expand className="w-4 h-4" aria-hidden="true" />}
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleFullscreen}
              className="max-md:hidden flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition cursor-pointer backdrop-blur-md"
              title={isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
              aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" aria-hidden="true" /> : <Maximize2 className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {/* Main Video / Audio Canvas */}
        <div ref={canvasRef} className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden">
          {isGroupCall ? (
            <div className={`grid ${gridClass} auto-rows-fr gap-2 w-full h-full p-3 pt-[4.5rem] md:p-5 md:pt-24 [@media(max-height:500px)]:p-2 [@media(max-height:500px)]:pt-[4.25rem]`}>
              {groupTiles.map((tile) => renderTile(tile))}
            </div>
          ) : hasRemoteVideo ? (
            <video
              ref={(el) => attachStream(el, remoteStream)}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(event) => event.currentTarget.play().catch(() => {})}
              className={`w-full h-full bg-black ${fillOnPhone ? 'object-cover md:object-contain' : 'object-contain'}`}
            />
          ) : (
            // Audio-only or Camera-off Avatar View
            <div className="flex flex-col items-center justify-center text-center p-6 select-none">
              <div className="relative mb-6">
                {callState === 'connected' && (
                  <div className="absolute -inset-4 rounded-full border-2 border-blue-500/30 animate-pulse motion-reduce:animate-none" />
                )}
                <UserAvatar
                  src={remoteUser?.avatar}
                  alt={remoteUser?.name || 'User'}
                  size="xl"
                  className="w-32 h-32 md:w-40 md:h-40 rounded-full ring-4 ring-blue-500/50 shadow-2xl object-cover relative z-10"
                />
              </div>
              <h3 className="text-xl md:text-2xl font-bold text-white mb-2">
                {remoteUser?.name}
              </h3>
              <p className="text-sm text-gray-400 font-medium">
                {callState === 'calling' && (isEn ? 'Ringing...' : 'Đang đổ chuông...')}
                {callState === 'connected' && (isEn ? 'On call' : 'Đang trong cuộc gọi')}
                {callState === 'ended' && (isEn ? 'Call ended' : 'Cuộc gọi đã kết thúc')}
              </p>
            </div>
          )}

          {/* Local Camera Preview (Picture-in-Picture): kéo thả, thả ra hít vào góc gần nhất */}
          {showLocalPip && (
            <div
              ref={pip.ref}
              role="group"
              tabIndex={0}
              aria-label="Khung camera của bạn. Kéo để di chuyển hoặc dùng phím mũi tên."
              {...pip.handlers}
              className={`absolute ${PIP_CORNER_CLASS[pip.corner]} w-36 aspect-[3/4] md:w-44 md:aspect-video rounded-2xl overflow-hidden shadow-2xl border-2 border-white/20 bg-gray-900 z-20 backdrop-blur-md touch-none select-none cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-blue-400`}
            >
              {!isVideoMuted && localStream ? (
                <video
                  ref={(el) => attachStream(el, localStream)}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(event) => event.currentTarget.play().catch(() => {})}
                  className="w-full h-full object-cover scale-x-[-1] pointer-events-none"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gray-800 text-gray-400 text-xs font-semibold">
                  <VideoOff className="w-5 h-5 mr-1" aria-hidden="true" />
                  <span>Cam tắt</span>
                </div>
              )}
              {isScreenSharing && (
                <span className="absolute top-1 left-1 bg-blue-600 text-[9px] px-1.5 py-0.5 rounded font-bold text-white">
                  Màn hình
                </span>
              )}
            </div>
          )}
        </div>

        {/* Bottom Action Controls Dock */}
        <div className="relative z-20 p-4 md:p-6 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex items-center justify-center space-x-3 md:space-x-5">
          {/* Mute Mic Toggle */}
          <button
            type="button"
            onClick={toggleAudio}
            className={`p-4 rounded-full transition duration-200 cursor-pointer shadow-lg ${
              isAudioMuted
                ? 'bg-red-500/30 text-red-400 border border-red-500/50 hover:bg-red-500/40'
                : 'bg-white/15 text-white hover:bg-white/25 backdrop-blur-md'
            }`}
            title={isAudioMuted ? 'Bật Mic' : 'Tắt Mic'}
            aria-label={isAudioMuted ? 'Bật mic' : 'Tắt mic'}
            aria-pressed={isAudioMuted}
          >
            {isAudioMuted ? <MicOff className="w-6 h-6" aria-hidden="true" /> : <Mic className="w-6 h-6" aria-hidden="true" />}
          </button>

          {/* Camera toggle: luôn có, kể cả cuộc gọi thoại/nhóm (bật camera giữa cuộc gọi) */}
          <button
            type="button"
            onClick={toggleVideo}
            className={`p-4 rounded-full transition duration-200 cursor-pointer shadow-lg ${
              cameraOffIsAlarming
                ? 'bg-red-500/30 text-red-400 border border-red-500/50 hover:bg-red-500/40'
                : 'bg-white/15 text-white hover:bg-white/25 backdrop-blur-md'
            }`}
            title={isVideoMuted ? 'Bật Camera' : 'Tắt Camera'}
            aria-label={isVideoMuted ? 'Bật camera' : 'Tắt camera'}
            aria-pressed={isVideoMuted}
          >
            {isVideoMuted ? <VideoOff className="w-6 h-6" aria-hidden="true" /> : <Video className="w-6 h-6" aria-hidden="true" />}
          </button>

          {canSwitchCamera && (
            <button
              type="button"
              onClick={switchCamera}
              className="p-4 rounded-full transition duration-200 cursor-pointer shadow-lg bg-white/15 text-white hover:bg-white/25 backdrop-blur-md"
              title="Lật camera"
              aria-label="Lật camera"
            >
              <SwitchCamera className="w-6 h-6" aria-hidden="true" />
            </button>
          )}

          {/* Screen Sharing Toggle: ẩn trên thiết bị không hỗ trợ (điện thoại) */}
          {canShareScreen && (
            <button
              type="button"
              onClick={toggleScreenShare}
              className={`p-4 rounded-full transition duration-200 cursor-pointer shadow-lg ${
                isScreenSharing
                  ? 'bg-blue-600 text-white shadow-blue-500/50'
                  : 'bg-white/15 text-white hover:bg-white/25 backdrop-blur-md'
              }`}
              title={isScreenSharing ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
              aria-label={isScreenSharing ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
              aria-pressed={isScreenSharing}
            >
              <Monitor className="w-6 h-6" aria-hidden="true" />
            </button>
          )}

          {/* End Call Button */}
          <button
            type="button"
            onClick={endCall}
            className="p-4 rounded-full bg-red-600 hover:bg-red-700 active:scale-95 motion-reduce:active:scale-100 text-white transition duration-200 cursor-pointer shadow-xl shadow-red-600/40"
            title={isGroupCall ? 'Rời cuộc gọi nhóm' : 'Kết thúc cuộc gọi'}
            aria-label={isGroupCall ? 'Rời cuộc gọi nhóm' : 'Kết thúc cuộc gọi'}
          >
            <PhoneOff className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
