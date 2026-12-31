import { useEffect, useRef, type HTMLAttributes } from 'react';

type Hold = {
  timer: number;
  x: number;
  y: number;
  node: HTMLElement;
  pointer: number;
  canSwipe: boolean;
  dragging: boolean;
};
const swipeDistance = 56;

export function useLongPress() {
  const hold = useRef<Hold>();
  const suppress = useRef<HTMLElement | null>(null);
  function cancel() {
    const pos = hold.current;
    if (!pos) return;
    hold.current = undefined;
    window.clearTimeout(pos.timer);
    if (pos.dragging) {
      pos.node.style.removeProperty('--reply-shift');
      pos.node.style.removeProperty('--reply-y');
      delete pos.node.dataset.swipe;
    }
  }
  useEffect(() => cancel, []);
  return (open: () => void, reply?: () => void): HTMLAttributes<HTMLElement> => ({
    onPointerDown(e) {
      cancel();
      suppress.current = null;
      if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button:not([data-hold-file]),input,textarea,a:not([data-hold-link]),audio,video,[role="menu"],[role="slider"],[contenteditable="true"]')) return;
      const node = e.currentTarget;
      hold.current = {
        x: e.clientX, y: e.clientY, node, pointer: e.pointerId,
        canSwipe: !!reply && e.pointerType === 'touch', dragging: false,
        timer: window.setTimeout(() => {
          suppress.current = node;
          cancel();
          open();
        }, 450),
      };
    },
    onPointerMove(e) {
      const pos = hold.current;
      if (!pos || pos.pointer !== e.pointerId) return;
      const left = pos.x - e.clientX;
      const vertical = Math.abs(e.clientY - pos.y);
      if (!pos.dragging) {
        if (Math.hypot(left, vertical) <= 10) return;
        if (!pos.canSwipe || left < 1.6 * vertical || left <= 0) return cancel();
        window.clearTimeout(pos.timer);
        pos.dragging = true;
        suppress.current = pos.node;
        pos.node.setPointerCapture?.(e.pointerId);
        pos.node.style.setProperty('--reply-y', (pos.y - pos.node.getBoundingClientRect().top) + 'px');
      }
      if (vertical > 40 || left < 0) return cancel();
      pos.node.style.setProperty('--reply-shift', -Math.min(44, left * .65) + 'px');
      pos.node.dataset.swipe = left >= swipeDistance ? 'ready' : 'drag';
    },
    onPointerUp(e) {
      const pos = hold.current;
      const sendToComposer = pos?.dragging && pos.pointer === e.pointerId &&
        pos.x - e.clientX >= swipeDistance && Math.abs(e.clientY - pos.y) <= 40;
      cancel();
      if (sendToComposer) reply?.();
    },
    onPointerCancel:cancel,
    onLostPointerCapture(e) { if (e.target === e.currentTarget) cancel(); },
    onPointerLeave() { if (!hold.current?.dragging) cancel(); },
    onContextMenu(e) {
      if ((e.target as Element).closest('input,textarea,a:not([data-hold-link]),[role="menu"]')) return;
      e.preventDefault();
      if (hold.current?.dragging || suppress.current === e.currentTarget) return;
      cancel();
      suppress.current = e.currentTarget;
      open();
    },
    onClickCapture(e) {
      if (suppress.current === e.currentTarget && e.currentTarget.contains(e.target as Node)) {
        suppress.current = null;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    style:{userSelect:'none',WebkitUserSelect:'none',WebkitTouchCallout:'none',touchAction:reply?'pan-y pinch-zoom':undefined},
  });
}
