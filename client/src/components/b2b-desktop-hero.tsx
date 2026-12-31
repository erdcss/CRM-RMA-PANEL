import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { DEFAULT_HERO_GRADIENT, DESKTOP_HERO_READY_IMAGE, type DesktopHero, type HeroGradient } from "@shared/desktop-hero";
import { b2bCategoryImage, type HomeBanner } from "@/lib/b2b-categories";

type HeroSlide = { id: string; image: string; title: string; gradient: HeroGradient; showButtons: boolean; href: string | null };
export type HeroBackdrop = { gradients: HeroGradient[]; index: number };

/** Shown until the admin adds the first hero banner. */
const READY_SLIDE: HeroSlide = {
  id: "ready", image: DESKTOP_HERO_READY_IMAGE,
  title: "Toptan alışverişin güvenilir adresi. Evden hırdavata yüzlerce ürün, koliyle.",
  gradient: DEFAULT_HERO_GRADIENT, showButtons: true, href: null,
};

async function loadDesktopHero(): Promise<DesktopHero> {
  const response = await fetch("/api/public/desktop-hero", { cache: "no-store" });
  if (!response.ok) throw new Error("Üst alan yüklenemedi");
  return response.json();
}

function useDesktopViewport() {
  const query = "(min-width: 768px)";
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return matches;
}

/** Slide state shared by the page header and the hero, so both change colour together. */
export function useDesktopHero(linkOf: (banner: HomeBanner) => string | null) {
  const desktop = useDesktopViewport();
  const { data, isPending } = useQuery({
    queryKey: ["/api/public/desktop-hero"],
    queryFn: loadDesktopHero,
    enabled: desktop,
    staleTime: 15_000,
    retry: 1,
  });
  const [position, setPosition] = useState({ index: 0, direction: 1 });
  const [ready, setReady] = useState<ReadonlySet<string>>(() => new Set());

  const custom = (data?.banners || []).flatMap((banner): HeroSlide[] => {
    const image = b2bCategoryImage(banner.imageId, 1600);
    return image ? [{
      id: banner.id, image, title: banner.title || "Çalışkan B2B kampanya görseli", gradient: banner.gradient,
      showButtons: banner.showButtons, href: linkOf(banner),
    }] : [];
  });
  const slides = custom.length ? custom : [READY_SLIDE];
  const loading = desktop && isPending;
  const visible = desktop && (loading || data?.enabled === true);
  const index = Math.min(position.index, slides.length - 1);

  // Fetch each following artwork before it is needed; a slide never opens half loaded.
  const pending = visible && !loading ? slides.map(slide => slide.image).filter(image => !ready.has(image)).join("\n") : "";
  useEffect(() => {
    if (!pending) return;
    let active = true;
    (async () => {
      for (const src of pending.split("\n")) {
        const image = new Image();
        image.src = src;
        const ok = await image.decode().then(() => true, () => false);
        if (!active) return;
        if (ok) setReady(current => current.has(src) ? current : new Set(current).add(src));
      }
    })();
    return () => { active = false; };
  }, [pending]);

  const go = useCallback((next: number, direction?: number) => setPosition(current => ({
    index: next, direction: direction ?? (next >= current.index ? 1 : -1),
  })), []);

  return {
    visible, loading, slides, index, direction: position.direction, ready, go,
    autoPlay: data?.autoPlay !== false, intervalMs: Math.max(2500, data?.intervalMs || 5000),
    backdrop: visible ? { gradients: slides.map(slide => slide.gradient), index } satisfies HeroBackdrop : undefined,
  };
}

/** One layer per slide; only opacity changes, so colours melt into each other. */
export function HeroBackdropLayers({ backdrop, floor = false }: { backdrop: HeroBackdrop; floor?: boolean }) {
  return <div aria-hidden="true" className="absolute inset-0">
    {backdrop.gradients.map((gradient, i) => (
      <div key={i} className="absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none"
        style={{
          opacity: i === backdrop.index ? 1 : 0,
          // The base runs sideways only, so the header above continues it without a seam.
          background: `${floor ? `linear-gradient(180deg,transparent 60%,${gradient.floor}),` : ""}linear-gradient(90deg,${gradient.from},${gradient.to})`,
        }} />
    ))}
  </div>;
}

const heroButton = "flex h-[clamp(38px,3.9cqw,64px)] items-center whitespace-nowrap rounded-full px-[clamp(16px,2.1cqw,36px)] text-[clamp(13px,1.2cqw,20px)] font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

export function B2BDesktopHero({ hero, showFlash, paused }: { hero: ReturnType<typeof useDesktopHero>; showFlash: boolean; paused: boolean }) {
  const { slides, index, direction, ready, go, loading, autoPlay, intervalMs, backdrop } = hero;
  const reduceMotion = useReducedMotion();
  const [playing, setPlaying] = useState(true);
  const [held, setHeld] = useState(false);
  const slide = slides[index];
  const multiple = slides.length > 1;
  const running = multiple && autoPlay && playing && !held && !paused && !reduceMotion;
  // Failed or still loading artwork is skipped instead of showing an empty area.
  const nextReady = (step: number) => {
    for (let offset = 1; offset < slides.length; offset++) {
      const candidate = (index + step * offset + slides.length * offset) % slides.length;
      if (ready.has(slides[candidate].image)) return candidate;
    }
    return index;
  };
  const upcoming = nextReady(1);

  useEffect(() => {
    if (!running || upcoming === index) return;
    let timer = 0;
    const schedule = () => { timer = window.setTimeout(() => { if (document.hidden) schedule(); else go(upcoming, 1); }, intervalMs); };
    schedule();
    return () => window.clearTimeout(timer);
  }, [running, upcoming, index, intervalMs, go]);

  if (!backdrop) return null;
  const image = <img src={slide.image} alt={slide.title} fetchPriority="high" decoding="async" draggable={false} className="block h-full w-full object-contain" />;
  const step = (amount: number) => { const next = nextReady(amount); if (next !== index) go(next, amount); };
  const control = "flex h-9 w-9 items-center justify-center rounded-full text-black hover:bg-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-black";

  return (
    <section aria-label="Öne çıkan kampanyalar" aria-roledescription={multiple ? "carousel" : undefined}
      data-testid="b2b-desktop-hero"
      className="relative hidden w-full overflow-hidden md:block"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={event => { if (event.target.matches(":focus-visible")) setHeld(true); }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false); }}>
      <HeroBackdropLayers backdrop={backdrop} floor />
      {/* Always 12:5 so the artwork is never cropped; short windows get a smaller frame. */}
      <div className="relative mx-auto aspect-[12/5] w-full max-w-[calc((100dvh-96px)*2.4)] [container-type:inline-size]">
        {loading ? null : <AnimatePresence initial={false} custom={direction}>
          <motion.div key={slide.id} custom={direction} className="absolute inset-0"
            variants={{
              enter: (way: number) => reduceMotion ? { opacity: 0 } : { opacity: 0, x: way > 0 ? "9%" : "-9%", scale: 0.97 },
              center: { opacity: 1, x: "0%", scale: 1 },
              exit: (way: number) => reduceMotion ? { opacity: 0 } : { opacity: 0, x: way > 0 ? "-9%" : "9%", scale: 0.97 },
            }}
            initial="enter" animate="center" exit="exit"
            transition={{ duration: reduceMotion ? 0 : 0.7, ease: [0.22, 1, 0.36, 1] }}>
            {slide.href ? <a href={slide.href} className="block h-full w-full focus-visible:outline focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-black">{image}</a> : image}
            {slide.showButtons ? <div className="absolute bottom-[11.5%] left-[3.33%] flex gap-[clamp(8px,0.85cqw,14px)]">
              <button type="button" className={heroButton + " bg-[#0b0b0c] text-white hover:bg-[#2a2a2d]"}
                onClick={() => document.getElementById("urunler")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" })}>Ürünleri keşfet</button>
              {showFlash ? <Link href="/kampanyalar" className={heroButton + " border-2 border-[#0b0b0c] text-[#0b0b0c] hover:bg-black/10"}>Flash fiyatlar</Link> : null}
            </div> : null}
          </motion.div>
        </AnimatePresence>}
      </div>
      {multiple && !loading ? <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/75 px-1.5 py-0.5 backdrop-blur">
        <button type="button" aria-label="Önceki banner" className={control} onClick={() => step(-1)}><ChevronLeft className="h-5 w-5" /></button>
        {slides.map((item, i) => <button key={item.id} type="button" aria-label={`Banner ${i + 1}: ${item.title}`} aria-current={i === index}
          disabled={!ready.has(item.image)} onClick={() => go(i)} className="flex h-9 items-center px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-black">
          <span className={`block h-2.5 rounded-full transition-all duration-300 ${i === index ? "w-7 bg-black" : "w-2.5 bg-black/35"}`} />
        </button>)}
        <button type="button" aria-label="Sonraki banner" className={control} onClick={() => step(1)}><ChevronRight className="h-5 w-5" /></button>
        {autoPlay && !reduceMotion ? <button type="button" aria-label={playing ? "Otomatik geçişi duraklat" : "Otomatik geçişi başlat"} className={control} onClick={() => setPlaying(value => !value)}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button> : null}
      </div> : null}
    </section>
  );
}
