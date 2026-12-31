import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** One-line horizontal rail: swipe or scroll on touch, arrows on desktop when there is more to see. */
export function B2BScrollRail({ children, className = "", label = "kategoriler", trackRef }: { children: ReactNode; className?: string; label?: string; trackRef?: RefObject<HTMLDivElement> }) {
  const ownTrack = useRef<HTMLDivElement>(null);
  const track = trackRef ?? ownTrack;
  const [edges, setEdges] = useState({ start: true, end: true });
  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const start = el.scrollLeft <= 4;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    setEdges(current => current.start === start && current.end === end ? current : { start, end });
  }, []);
  useEffect(() => {
    measure();
    const el = track.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, children]);

  const move = (direction: -1 | 1) => {
    const el = track.current;
    if (!el) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.68, behavior: calm ? "auto" : "smooth" });
  };
  const arrow = "absolute top-[calc(50%-4px)] z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-950 shadow-lg transition hover:border-[#ffcc00] hover:bg-[#ffcc00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-950 md:flex";

  return (
    <div className="relative">
      <div ref={track} onScroll={measure}
        className={`flex w-full min-w-0 flex-nowrap overflow-x-auto overscroll-x-contain snap-x snap-proximity [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
        {children}
      </div>
      {!edges.start && <button type="button" aria-label={`Önceki ${label}`} className={arrow + " -left-4"} onClick={() => move(-1)}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>}
      {!edges.end && <button type="button" aria-label={`Sonraki ${label}`} className={arrow + " -right-4"} onClick={() => move(1)}><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>}
    </div>
  );
}
