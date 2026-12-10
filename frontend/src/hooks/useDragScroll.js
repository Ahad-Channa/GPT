import { useEffect, useState } from 'react';

const DRAG_THRESHOLD = 5; // px, below this it is still a click

/**
 * Slides a horizontal row with the mouse: drag it, or use the wheel.
 * Touch screens keep their native swipe. Use the returned function as the row's ref.
 */
export default function useDragScroll() {
  const [row, setRow] = useState(null);

  useEffect(() => {
    if (!row) return undefined;
    let drag = null;
    let swallowClick = false;
    const overflows = () => row.scrollWidth > row.clientWidth + 1;

    const down = (e) => {
      swallowClick = false;
      if (e.pointerType !== 'mouse' || e.button !== 0 || !overflows()) return;
      drag = { x: e.clientX, left: row.scrollLeft, moved: false };
    };
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < DRAG_THRESHOLD) return;
      drag.moved = true;
      row.classList.add('dragging');
      row.scrollLeft = drag.left - dx;
    };
    const up = () => {
      if (!drag) return;
      swallowClick = drag.moved; // releasing after a drag must not select a tab
      drag = null;
      row.classList.remove('dragging');
    };
    const click = (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const wheel = (e) => {
      if (!overflows() || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const end = row.scrollWidth - row.clientWidth;
      // At either end the page scrolls on as usual.
      if ((e.deltaY < 0 && row.scrollLeft <= 0) || (e.deltaY > 0 && row.scrollLeft >= end - 1)) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    };

    row.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    row.addEventListener('click', click, true);
    row.addEventListener('wheel', wheel, { passive: false });
    return () => {
      row.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      row.removeEventListener('click', click, true);
      row.removeEventListener('wheel', wheel);
    };
  }, [row]);

  return setRow;
}
