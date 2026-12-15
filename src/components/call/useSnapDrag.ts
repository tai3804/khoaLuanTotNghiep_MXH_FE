import { useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';

// Kéo thả một phần tử đã neo vào góc (position: absolute/fixed + class neo theo góc). Thả ra thì hít vào góc gần nhất.
// Dùng chung cho ô camera của mình trong cuộc gọi và cửa sổ cuộc gọi thu nhỏ.
export type SnapCorner = 'tl' | 'tr' | 'bl' | 'br';

export interface DragBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startLeft: number;
  startTop: number;
  anchorLeft: number;
  anchorTop: number;
  width: number;
  height: number;
  bounds: DragBounds;
  moved: boolean;
}

interface Options {
  initialCorner: SnapCorner;
  /** Vùng cho phép kéo (toạ độ màn hình). Gọi lúc bắt đầu kéo nên luôn đúng với kích thước hiện tại. */
  getBounds: (el: HTMLElement) => DragBounds;
  /** Chạm nhẹ (không kéo) vào phần tử. */
  onTap?: () => void;
  /** Phần tử con không được bắt đầu cú kéo (nút bấm...). */
  ignoreSelector?: string;
  /** Quãng di chuyển (px) tối thiểu để tính là kéo chứ không phải chạm. */
  slop?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Đưa phần tử về đúng vị trí neo CSS của góc hiện tại, nhưng chạy mượt từ vị trí (fromLeft, fromTop) đang thấy trên màn hình.
const settle = (el: HTMLElement, fromLeft: number, fromTop: number) => {
  el.style.transition = 'none';
  el.style.transform = 'none';
  if (prefersReducedMotion()) return;
  const anchor = el.getBoundingClientRect();
  el.style.transform = `translate3d(${fromLeft - anchor.left}px, ${fromTop - anchor.top}px, 0)`;
  void el.offsetWidth; // chốt vị trí xuất phát trước khi bật transition
  el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
  el.style.transform = 'translate3d(0, 0, 0)';
};

export function useSnapDrag<T extends HTMLElement>({ initialCorner, getBounds, onTap, ignoreSelector, slop = 6 }: Options) {
  const ref = useRef<T>(null);
  const [corner, setCorner] = useState<SnapCorner>(initialCorner);
  const drag = useRef<DragState | null>(null);
  const flip = useRef<{ left: number; top: number } | null>(null);
  const getBoundsRef = useRef(getBounds);
  getBoundsRef.current = getBounds;
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;

  // Đổi góc: React đã áp class neo mới, ở đây chỉ làm mượt đoạn trượt từ chỗ vừa thả sang góc mới.
  useLayoutEffect(() => {
    const el = ref.current;
    const from = flip.current;
    if (el && from) settle(el, from.left, from.top);
    flip.current = null;
  }, [corner]);

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    const el = ref.current;
    if (!el || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (ignoreSelector && (event.target as HTMLElement).closest(ignoreSelector)) return;
    const visual = el.getBoundingClientRect(); // có thể đang giữa chừng một đoạn trượt
    el.style.transition = 'none';
    el.style.transform = 'none';
    const anchor = el.getBoundingClientRect();
    el.style.transform = `translate3d(${visual.left - anchor.left}px, ${visual.top - anchor.top}px, 0)`;
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLeft: visual.left,
      startTop: visual.top,
      anchorLeft: anchor.left,
      anchorTop: anchor.top,
      width: visual.width,
      height: visual.height,
      bounds: getBoundsRef.current(el),
      moved: false,
    };
    el.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const el = ref.current;
    const state = drag.current;
    if (!el || !state || event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved) {
      if (Math.hypot(dx, dy) < slop) return; // còn trong vùng "chạm", chưa coi là kéo
      state.moved = true;
    }
    const left = clamp(state.startLeft + dx, state.bounds.left, state.bounds.right - state.width);
    const top = clamp(state.startTop + dy, state.bounds.top, state.bounds.bottom - state.height);
    el.style.transform = `translate3d(${left - state.anchorLeft}px, ${top - state.anchorTop}px, 0)`;
  };

  const finish = (event: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
    const el = ref.current;
    const state = drag.current;
    if (!el || !state || event.pointerId !== state.pointerId) return;
    drag.current = null;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);

    if (!state.moved) {
      // Chạm nhẹ: trả về đúng chỗ cũ rồi báo "tap" (trừ khi bị hệ thống huỷ)
      el.style.transition = 'none';
      el.style.transform = 'none';
      if (!cancelled) onTapRef.current?.();
      return;
    }

    const rect = el.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const midX = (state.bounds.left + state.bounds.right) / 2;
    const midY = (state.bounds.top + state.bounds.bottom) / 2;
    const next = `${centerY < midY ? 't' : 'b'}${centerX < midX ? 'l' : 'r'}` as SnapCorner;
    if (next === corner) {
      settle(el, rect.left, rect.top);
    } else {
      flip.current = { left: rect.left, top: rect.top };
      setCorner(next);
    }
  };

  // Bàn phím (thay thế cho thao tác kéo): phím mũi tên chuyển phần tử sang góc kế bên
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return; // phím bấm trên nút con thì để nút tự xử lý
    const el = ref.current;
    if (!el) return;
    const vertical = corner[0];
    const horizontal = corner[1];
    let next: SnapCorner;
    switch (event.key) {
      case 'ArrowUp': next = `t${horizontal}` as SnapCorner; break;
      case 'ArrowDown': next = `b${horizontal}` as SnapCorner; break;
      case 'ArrowLeft': next = `${vertical}l` as SnapCorner; break;
      case 'ArrowRight': next = `${vertical}r` as SnapCorner; break;
      default: return;
    }
    event.preventDefault();
    if (next === corner) return;
    const rect = el.getBoundingClientRect();
    flip.current = { left: rect.left, top: rect.top };
    setCorner(next);
  };

  return {
    ref,
    corner,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: React.PointerEvent<HTMLElement>) => finish(event, false),
      onPointerCancel: (event: React.PointerEvent<HTMLElement>) => finish(event, true),
      onKeyDown,
    },
  };
}
