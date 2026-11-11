'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * A horizontally scrolling table wrapper.
 * - Mouse: click and drag anywhere inside to pan. Clicks on links still work unless the mouse moved.
 * - Text isn't selectable by default; hold Alt to select.
 * - On mouse/trackpad screens a thin scrollbar stays pinned to the bottom of the window while the
 *   table is in view, so the scrollbar is never a long way down the page.
 * Touch scrolling is left to the browser.
 */
export function Scroller({ children, className }: { children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [overflow, setOverflow] = useState(false);

  // keep the pinned bar's width and position in step with the table
  useEffect(() => {
    const el = box.current, b = bar.current;
    if (!el || !b) return;
    const measure = () => { setWidth(el.scrollWidth); setOverflow(el.scrollWidth > el.clientWidth + 1); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild);
    let lock = false;
    const fromBox = () => { if (lock) { lock = false; return; } lock = true; b.scrollLeft = el.scrollLeft; };
    const fromBar = () => { if (lock) { lock = false; return; } lock = true; el.scrollLeft = b.scrollLeft; };
    el.addEventListener('scroll', fromBox, { passive: true }); b.addEventListener('scroll', fromBar, { passive: true });
    return () => { ro.disconnect(); el.removeEventListener('scroll', fromBox); b.removeEventListener('scroll', fromBar); };
  }, []);

  // drag to pan (mouse only)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let startX = 0, startLeft = 0, down = false, moved = false, id = -1;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.altKey) return;
      down = true; moved = false; startX = e.clientX; startLeft = el.scrollLeft; id = e.pointerId;
    };
    const onMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== id) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 5) return;
      if (!moved) { moved = true; el.setPointerCapture(id); el.classList.add('dragging'); }
      el.scrollLeft = startLeft - dx;
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== id) return;
      down = false; el.classList.remove('dragging');
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    };
    // a drag that ends over a link shouldn't open it
    const onClick = (e: MouseEvent) => { if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; } };
    const onDragStart = (e: DragEvent) => e.preventDefault();   // links and images would start a native drag
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
    el.addEventListener('click', onClick, true); el.addEventListener('dragstart', onDragStart);
    return () => {
      el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('click', onClick, true); el.removeEventListener('dragstart', onDragStart);
    };
  }, []);

  // Alt held anywhere: allow selecting text
  useEffect(() => {
    const set = (e: KeyboardEvent) => document.documentElement.classList.toggle('alt-select', e.altKey);
    const clear = () => document.documentElement.classList.remove('alt-select');
    window.addEventListener('keydown', set); window.addEventListener('keyup', set); window.addEventListener('blur', clear);
    return () => { window.removeEventListener('keydown', set); window.removeEventListener('keyup', set); window.removeEventListener('blur', clear); };
  }, []);

  return (
    <>
      <div ref={box} className={`scroller pan${className ? ' ' + className : ''}`}>{children}</div>
      <div ref={bar} className="pinbar" aria-hidden="true" hidden={!overflow}><div style={{ width }} /></div>
    </>
  );
}
