import { useEffect, useRef, type HTMLAttributes } from 'react';

export function useLongPress() {
  const hold = useRef<{timer:number, x:number, y:number}>();
  const suppress = useRef<HTMLElement | null>(null);
  function cancel() {
    window.clearTimeout(hold.current?.timer);
    hold.current = undefined;
  }
  useEffect(() => cancel, []);
  return (open: () => void): HTMLAttributes<HTMLElement> => ({
    onPointerDown(e) {
      cancel();
      suppress.current = null;
      if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button:not([data-hold-file]),input,textarea,a:not([data-hold-link]),audio,video,[role="menu"]')) return;
      const node = e.currentTarget;
      hold.current = {x:e.clientX,y:e.clientY,timer:window.setTimeout(() => {
        suppress.current = node;
        cancel();
        open();
      },450)};
    },
    onPointerMove(e) {
      const pos = hold.current;
      if (pos && Math.hypot(e.clientX-pos.x,e.clientY-pos.y)>10) cancel();
    },
    onPointerUp:cancel, onPointerCancel:cancel, onPointerLeave:cancel,
    onContextMenu(e) {
      if ((e.target as Element).closest('input,textarea,a:not([data-hold-link]),[role="menu"]')) return;
      e.preventDefault();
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
    style:{userSelect:'none',WebkitUserSelect:'none',WebkitTouchCallout:'none'},
  });
}
