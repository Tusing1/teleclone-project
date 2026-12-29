import { useEffect } from 'react';

export const clampZoom = (value: number) => Math.max(1, Math.min(4, value));
// Preview with a compositor transform; render sharper PDF pages once fingers lift.
export function usePinchZoom(container: HTMLElement | null, zoom: number, setZoom: (zoom: number) => void) {
  useEffect(() => {
    if (!container) return;
    let initial = 0, target = zoom, anchorX = 0, anchorY = 0;
    let content: HTMLElement | null = null;
    let previous:{x:number;y:number;at:number}|undefined;
    const pointers=new Set<number>();
    let down:{x:number;y:number;at:number}|undefined;
    const press=(e:PointerEvent)=>{
      pointers.add(e.pointerId);
      if(pointers.size!==1 || !e.isPrimary || e.button!==0 ||
        (e.target as Element)?.closest?.('a,button,input,textarea,[data-highlighting]')){
        down=previous=undefined;return;
      }
      down={x:e.clientX,y:e.clientY,at:e.timeStamp};
    };
    const cancel=(e:PointerEvent)=>{pointers.delete(e.pointerId);down=previous=undefined;};
    const tap=(e:PointerEvent)=>{
      pointers.delete(e.pointerId);
      const first=down;down=undefined;
      if(!first || pointers.size || e.timeStamp-first.at>280 ||
        Math.hypot(e.clientX-first.x,e.clientY-first.y)>14){previous=undefined;return;}
      if(!previous || e.timeStamp-previous.at>340 ||
        Math.hypot(previous.x-first.x,previous.y-first.y)>32){
        previous={...first,at:e.timeStamp};return;
      }
      previous=undefined;
      const rect=container.getBoundingClientRect();
      anchorX=e.clientX-rect.left;anchorY=e.clientY-rect.top;
      target=zoom>1.05?1:2;
      apply();
    };
    const distance = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      down=previous=undefined;event.preventDefault(); initial = distance(event.touches); target = zoom;
      const box = container.getBoundingClientRect();
      anchorX = (event.touches[0].clientX + event.touches[1].clientX) / 2 - box.left;
      anchorY = (event.touches[0].clientY + event.touches[1].clientY) / 2 - box.top;
      content = container.querySelector<HTMLElement>('.react-pdf__Document');
    };
    const move = (event: TouchEvent) => {
      if (!initial || event.touches.length !== 2) return;
      event.preventDefault(); target = clampZoom(zoom * distance(event.touches) / initial);
      if (content) { content.style.transformOrigin = '0 0'; content.style.transform = `scale(${target / zoom})`; }
    };
    const finish = () => {
      if (!initial) return;
      initial = 0;
      if (content) content.style.transform = '';
      apply();
    };
    function apply(){
      if(!container)return;
      const root=container;
      const left = (container.scrollLeft + anchorX) * target / zoom - anchorX;
      const top = (container.scrollTop + anchorY) * target / zoom - anchorY;
      setZoom(target);
      requestAnimationFrame(() => { root.scrollLeft = left; root.scrollTop = top; });
    };
    container.addEventListener('pointerdown',press);
    container.addEventListener('pointerup',tap);
    container.addEventListener('pointercancel',cancel);
    container.addEventListener('touchstart', start, { passive: false });
    container.addEventListener('touchmove', move, { passive: false });
    container.addEventListener('touchend', finish); container.addEventListener('touchcancel', finish);
    return () => {
      if (content) content.style.transform = '';
      container.removeEventListener('pointerdown',press);
      container.removeEventListener('pointerup',tap);
      container.removeEventListener('pointercancel',cancel);
      container.removeEventListener('touchstart', start); container.removeEventListener('touchmove', move);
      container.removeEventListener('touchend', finish); container.removeEventListener('touchcancel', finish);
    };
  }, [container, zoom, setZoom]);
}
