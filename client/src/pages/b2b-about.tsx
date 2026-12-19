import { useEffect, useRef } from "react";
import { Link } from "wouter";
import {
  ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, Boxes, Building2,
  CheckCircle2, ClipboardList, Headphones, MapPin, PackageCheck, Store,
  Truck, Zap, ShoppingBag, Monitor, Wrench, Plug, ShoppingCart, Utensils,
} from "lucide-react";
import { B2BHeader } from "@/components/b2b-header";
import { B2BFooter } from "@/components/b2b-footer";
import istocPhoto from "@/assets/about/istoc.webp";
import supplyVisual from "@/assets/about/supply.webp";
import "./b2b-about.css";

const strengths = [
  { icon: Boxes, title: "Stoklu çalışma", description: "Ürün ihtiyaçlarınızı stoklarımızdan ve tedarik ağımızdan karşılamak için planlı çalışıyoruz." },
  { icon: Zap, title: "Hızlı tedarik", description: "Siparişin hazırlanmasından sevkiyata kadar süreci hızlandırarak işinizin kesintisiz devam etmesini hedefliyoruz." },
  { icon: BadgeCheck, title: "Fiyat güvencesi", description: "Onaylanan teklif ve sipariş koşullarına bağlı fiyat garantisiyle alımınızı güvenle planlamanıza yardımcı oluyoruz." },
  { icon: Headphones, title: "Kesintisiz iletişim", description: "Ürün tedarikinden son tüketiciye ulaşana kadar ihtiyaç duyduğunuz iletişimi ve desteği sürdürüyoruz." },
];

const audiences = [
  { icon: Monitor, title: "Elektronik mağazaları", description: "Elektronik ve küçük ev aletleri satan işletmeler." },
  { icon: Utensils, title: "Züccaciye mağazaları", description: "Mutfak ve ev yaşam ürünleri sunan mağazalar." },
  { icon: Wrench, title: "Nalbur ve hırdavatçılar", description: "Günlük teknik ihtiyaçları karşılayan perakendeciler." },
  { icon: Plug, title: "Elektrik malzemecileri", description: "Elektrik ürünleri ve aksesuarları satan işletmeler." },
  { icon: ShoppingCart, title: "E-ticaret işletmeleri", description: "Dijital mağazasını ve ürün yelpazesini büyüten satıcılar." },
  { icon: Store, title: "Market ve perakendeciler", description: "Raflarını doğru ürünlerle doldurmak isteyen işletmeler." },
];

const journey = [
  { icon: ClipboardList, title: "İhtiyacınızı belirleyin", description: "Kataloğumuzdaki ürünleri, koli içi adetleri ve işletmenize uygun seçenekleri keşfedin." },
  { icon: PackageCheck, title: "Siparişinizi oluşturun", description: "Ürünlerinizi seçin; stok ve sipariş koşulları doğrultusunda hazırlık sürecini başlatalım." },
  { icon: Truck, title: "Sevkiyatı takip edin", description: "Siparişinizin hazırlanması ve teslimat sürecinde iletişimde kalalım." },
  { icon: Headphones, title: "Birlikte devam edelim", description: "Satış sonrası ihtiyaçlarınızı paylaşın; yeni tedariklerinizi ve işinizi birlikte planlayalım." },
];

export default function B2BAboutPage() {
  const pageRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.title = "Hakkımızda · Çalışkan B2B | İşletmelere toptan tedarik";
    const root = pageRef.current;
    if (!root) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const elements = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    let observer: IntersectionObserver | undefined;
    const revealAll = () => {
      observer?.disconnect();
      elements.forEach((element) => element.classList.remove("about-awaiting"));
    };
    const activate = () => {
      revealAll();
      if (reducedMotion.matches || !("IntersectionObserver" in window)) return;
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.remove("about-awaiting");
            observer?.unobserve(entry.target);
          }
        }
      }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });
      for (const element of elements) {
        // Keep immediately visible and previously scrolled content readable.
        if (element.getBoundingClientRect().top > window.innerHeight - 24) {
          element.classList.add("about-awaiting");
          observer.observe(element);
        }
      }
    };
    activate();
    const onPreferenceChange = () => reducedMotion.matches ? revealAll() : activate();
    reducedMotion.addEventListener?.("change", onPreferenceChange);

    let frame = 0;
    const updateProgress = () => {
      frame = 0;
      const rect = root.getBoundingClientRect();
      const available = Math.max(1, rect.height - window.innerHeight);
      const value = Math.max(0, Math.min(1, -rect.top / available));
      if (progressRef.current) progressRef.current.style.transform = "scaleX(" + value + ")";
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(updateProgress); };
    const scroller = root.closest(".b2b-site");
    scroller?.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    schedule();
    return () => {
      revealAll();
      reducedMotion.removeEventListener?.("change", onPreferenceChange);
      scroller?.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return <div className="min-h-screen bg-white text-[#151515]">
    <B2BHeader />
    <main id="main-content" className="cb-about" ref={pageRef}>
      <div className="cb-about-progress" aria-hidden="true"><div ref={progressRef} /></div>

      <section className="cb-about-hero" aria-labelledby="about-title">
        <div className="cb-about-shell cb-about-hero-grid">
          <div className="cb-about-hero-copy">
            <p className="cb-about-kicker cb-about-enter"><MapPin size={16} aria-hidden="true"/> İstanbul · İSTOÇ Ticaret Merkezi</p>
            <h1 id="about-title" className="cb-about-enter">Ticaretin kalbinden,<br/> <em>işinizin geleceğine.</em></h1>
            <p className="cb-about-intro cb-about-enter">Çalışkan B2B, işletmelerin toptan ürün tedarikini kolaylaştıran, stoklu çalışma ile dijital ticareti bir araya getiren iş ortağınızdır.</p>
            <div className="cb-about-actions cb-about-enter">
              <Link href="/kayit-ol" className="cb-about-button cb-about-button-primary">İşletme hesabı oluştur <ArrowUpRight size={19} aria-hidden="true"/></Link>
              <a className="cb-about-button cb-about-button-ghost" href="#biz-kimiz">Bizi tanıyın <ArrowDown size={18} aria-hidden="true"/></a>
            </div>
          </div>
          <figure className="cb-about-hero-image cb-about-enter">
            <img src={istocPhoto} width="738" height="415" alt="İstanbul İSTOÇ Ticaret Merkezi'nin havadan görünümü" decoding="async" fetchPriority="high"/>
            <figcaption><span className="cb-about-photo-pin"><MapPin size={20} aria-hidden="true"/></span><span><strong>İSTOÇ</strong><small>İstanbul’un ticaret merkezi</small></span></figcaption>
          </figure>
        </div>
        <div className="cb-about-shell cb-about-hero-foot">
          <span><span className="cb-about-yellow-dot"/> İşletmeden işletmeye toptan tedarik</span>
          <nav aria-label="Hakkımızda bölümleri"><a href="#tedarik">Ne yapıyoruz?</a><a href="#sektorler">Kimlere hizmet veriyoruz?</a><a href="#surec">Tedarik süreci <ArrowDown size={15} aria-hidden="true"/></a></nav>
        </div>
      </section>

      <section id="biz-kimiz" className="cb-about-shell cb-about-section cb-about-story" aria-labelledby="about-story-title">
        <div data-reveal="up">
          <p className="cb-about-kicker cb-about-kicker-dark">Biz kimiz?</p>
          <h2 id="about-story-title">Sadece ürün değil,<br/> <span>işinize değer</span> katıyoruz.</h2>
        </div>
        <div className="cb-about-story-text" data-reveal="up">
          <p>İstanbul İSTOÇ Ticaret Merkezi'nde faaliyet gösteren Çalışkan B2B olarak, özellikle elektrikli ev aletleri başta olmak üzere elektronik, elektrik, hırdavat ve ev yaşam ürünlerinde işletmelere toptan tedarik sağlıyoruz.</p>
          <p>Geleneksel toptan ticaretin saha deneyimini dijital bir platformla buluşturuyoruz. Amacımız işletmenizin ihtiyaç duyduğu ürünleri kolayca bulmasını, stoklarını planlamasını ve tedarik sürecini güvenle yönetmesini sağlamak.</p>
          <Link className="cb-about-text-link" href="/kategoriler">Ürün kategorilerimizi keşfedin <ArrowRight size={19} aria-hidden="true"/></Link>
        </div>
      </section>

      <section className="cb-about-supply" id="tedarik" aria-labelledby="about-supply-title">
        <div className="cb-about-shell cb-about-section">
          <div className="cb-about-supply-top">
            <div data-reveal="up">
              <p className="cb-about-kicker">Ne yapıyoruz?</p>
              <h2 id="about-supply-title">Tedarikin her adımında<br/> <em>yanınızdayız.</em></h2>
              <p className="cb-about-supply-intro">İşletmelerin ihtiyaçlarını doğru ürün, planlı stok, fiyat güvencesi ve hızlı tedarik anlayışıyla buluşturuyoruz.</p>
            </div>
            <figure className="cb-about-supply-visual" data-reveal="scale">
              <img src={supplyVisual} width="1100" height="826" alt="Toptan ürünler, koliler ve sevkiyat sürecini temsil eden minyatür marka illüstrasyonu" loading="lazy" decoding="async"/>
              <figcaption>Çalışkan B2B · tedarik konsepti</figcaption>
            </figure>
          </div>
          <div className="cb-about-strength-grid">
            {strengths.map(({ icon: Icon, title, description }, index) => <article key={title} className="cb-about-strength" data-reveal="up" style={{ transitionDelay: (index % 2) * 65 + "ms" }}>
              <span className="cb-about-strength-icon"><Icon size={28} strokeWidth={1.7} aria-hidden="true"/></span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section id="sektorler" className="cb-about-shell cb-about-section" aria-labelledby="about-audience-title">
        <div className="cb-about-audience-head" data-reveal="up">
          <div><p className="cb-about-kicker cb-about-kicker-dark">Kimlere hizmet veriyoruz?</p>
            <h2 id="about-audience-title">Farklı sektörler.<br/> <span>Ortak hedef: büyümek.</span></h2></div>
          <p>Yerel mağazalardan dijital satış yapan işletmelere kadar, yeniden satış amacıyla toptan ürün alan ticari iş ortaklarının yanındayız.</p>
        </div>
        <div className="cb-about-audience-grid">
          {audiences.map(({ icon: Icon, title, description }, index) => <article className="cb-about-audience" key={title} data-reveal="up" style={{ transitionDelay: (index % 3) * 65 + "ms" }}>
            <Icon size={31} strokeWidth={1.65} aria-hidden="true"/>
            <div><h3>{title}</h3><p>{description}</p></div>
          </article>)}
        </div>
      </section>

      <section className="cb-about-journey" id="surec" aria-labelledby="about-journey-title">
        <div className="cb-about-shell cb-about-section cb-about-journey-grid">
          <div data-reveal="up">
            <p className="cb-about-kicker cb-about-kicker-dark">Nasıl çalışıyoruz?</p>
            <h2 id="about-journey-title">İHTİYAÇTAN<br className="cb-about-desktop-break"/> <span>TESLİMATA.</span></h2>
            <p className="cb-about-story-text">Her siparişte daha anlaşılır, daha düzenli bir tedarik deneyimi.</p>
            <Link href="/kategoriler" className="cb-about-button cb-about-button-black">Kataloğa göz at <ArrowUpRight size={19} aria-hidden="true"/></Link>
          </div>
          <ol className="cb-about-timeline">
            {journey.map(({ icon: Icon, title, description }) => <li data-reveal="up" key={title}>
              <span className="cb-about-timeline-icon"><Icon size={25} aria-hidden="true"/></span>
              <div><h3>{title}</h3><p>{description}</p></div>
            </li>)}
          </ol>
        </div>
      </section>

      <section className="cb-about-shell cb-about-section cb-about-why" aria-labelledby="about-why-title">
        <div data-reveal="up">
          <p className="cb-about-kicker cb-about-kicker-dark">Neden Çalışkan?</p>
          <h2 id="about-why-title">Bugünün tedariği.<br/> <span>Yarının iş ortaklığı.</span></h2>
          <p>İşinizi yalnızca bir sipariş olarak görmüyoruz. İhtiyaçlarınızı anlama, sürdürülebilir iş ilişkileri kurma ve dijital ticaretle birlikte büyüme anlayışıyla çalışıyoruz.</p>
        </div>
        <div className="cb-about-values" data-reveal="up">
          <div><CheckCircle2 size={26} aria-hidden="true"/><span><strong>Güven</strong><small>Açık iletişim ve anlaşılır sipariş koşulları.</small></span></div>
          <div><Building2 size={26} aria-hidden="true"/><span><strong>İşletme odağı</strong><small>Toptan alım ve ticari ihtiyaçlara uygun çözümler.</small></span></div>
          <div><ShoppingBag size={26} aria-hidden="true"/><span><strong>Dijital kolaylık</strong><small>Ürün keşfi, sipariş ve hesap takibi bir arada.</small></span></div>
        </div>
      </section>

      <section className="cb-about-shell cb-about-cta-wrap" aria-labelledby="about-cta-title">
        <div className="cb-about-cta" data-reveal="up">
          <div>
            <p className="cb-about-kicker cb-about-kicker-dark">Birlikte büyüyelim</p>
            <h2 id="about-cta-title">Bir sonraki adımı<br/> birlikte atalım.</h2>
            <p>Çalışkan B2B ile işletmenizin toptan tedarik yolculuğuna başlayın.</p>
          </div>
          <div className="cb-about-actions">
            <Link href="/kayit-ol" className="cb-about-button cb-about-button-black">İşletme hesabı oluştur <ArrowUpRight size={19} aria-hidden="true"/></Link>
            <Link href="/iletisim" className="cb-about-button cb-about-button-outline-dark">Bizimle iletişime geç <ArrowRight size={19} aria-hidden="true"/></Link>
          </div>
        </div>
      </section>
    </main>
    <B2BFooter />
  </div>;
}
