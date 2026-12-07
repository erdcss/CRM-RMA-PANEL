export const SALES_AGREEMENT_VERSION = "2026-12-07-v1";
export const SALES_AGREEMENT_TITLE = "B2B Mesafeli Satış Sözleşmesi";
export const SALES_AGREEMENT_SECTIONS: {title:string;paragraphs:string[]}[] = [
  { title: "Taraflar, platform ve kapsam", paragraphs: [
    "Bu metin, Çalışkan B2B (b2b.ecalisgan.com) üzerinden kurulan mesafeli ticari mal alım-satım işlemleri için genel sözleşme şartlarını açıklar. Platform, işletmelerin toptan ürünleri inceleyip sipariş verebildiği bir dijital satış kanalıdır.",
    "Somut işlemde satıcı, ürün/sipariş detayında ve ilgili ticari faturada gösterilen satıcıdır; alıcı, siparişi veren kayıtlı işletme hesabıdır. Satıcının resmî unvanı, kayıtlı adresi, vergi ve iletişim bilgileri işlem belgelerindeki kayıtlarla birlikte değerlendirilir. Platformda üçüncü taraf satıcı varsa satıcıya özgü şartlar ayrıca gösterilir.",
    "Alıcı, işletme adına sipariş vermeye yetkili olduğunu ve üyelik/fatura bilgilerinin doğru olduğunu kabul eder. Bu metin, taraflar arasında ayrıca imzalanan özel bir ticari sözleşmenin açıkça düzenlediği hususları değiştirmez."
  ]},
  { title: "Ürünler ve siparişin oluşumu", paragraphs: [
    "Ürün cinsi, koli içi adet, sipariş miktarı, birim/toplam tutar, KDV, varsa kargo ve diğer masraflar sipariş onayından önce ekranda gösterilir. Onaylanan sipariş özeti, tarafların işlem kayıtlarının parçasıdır.",
    "Sipariş talebinin gönderilmesi tek başına stok ve teslimat garantisi oluşturmaz. Satıcı tarafından kabul/teyit edilmesi ve seçilen ödeme yöntemine göre ödeme durumunun doğrulanmasıyla sipariş işleme alınır. Stok veya fiyat hatasında alıcı bilgilendirilerek mutabakat aranır."
  ]},
  { title: "Ödeme ve faturalandırma", paragraphs: [
    "Kartlı ödeme seçeneği sunulduğunda ödeme bilgileri ilgili yetkili ödeme hizmeti sağlayıcısının güvenli ekranında işlenir. Havale/EFT ile ödemede yalnızca sipariş için bildirilen hesap ve açıklama bilgileri geçerlidir. Ödemenin gerçekleştirildiği, ödeme hizmeti sağlayıcısının veya bankanın teyidiyle belirlenir.",
    "Havale/EFT seçildiğinde sipariş özetinde gösterilen iskonto uygulanır. Ödenecek tutar ve indirim, sipariş kaydında saklanır.",
    "Ödeme alınmadan teslim edilmesi ayrıca kararlaştırılmamış ürünlerde sevkiyat, ödeme ve stok teyidine bağlıdır. Vergi ve fatura bilgileri işletme hesabında doğrulanmalı; satıcı faturayı yürürlükteki mevzuata uygun düzenlemelidir."
  ]},
  { title: "Teslimat ve nakliye", paragraphs: [
    "Teslim şekli, taşıyıcı/ambar veya mağazadan teslim alma seçeneği, tahmini termin ve taşıma bedeli sipariş adımında gösterilen koşullara ve ayrıca yazılı mutabakata göre belirlenir.",
    "Stokta bulunmayan ancak siparişe açık ürünlerde tedarik ve teslim süresi değişebilir. Teslimat koşulları sipariş teyidinde bildirilir; tedarik edilemeyen ürünler için uygulanabilir iade ve geri ödeme hakları saklıdır.",
    "Alıcı teslimat adresi ve yetkili teslim alacak kişi bilgilerinin doğruluğundan sorumludur. Hasar, eksiklik veya yanlış ürün halinde teslim tutanağı tutulması ve gecikmeden destek birimine bildirim yapılması değerlendirmeyi kolaylaştırır; kanuni hakları kendiliğinden ortadan kaldırmaz."
  ]},
  { title: "İptal, iade, ayıp ve uyuşmazlık", paragraphs: [
    "Ticari amaçla işletmeler arasında yapılan alımlarda ayıpsız ürünün koşulsuz iade edilmesi otomatik bir hak değildir; iade/iptal koşulları siparişe ilişkin ticari anlaşma ve yürürlükteki mevzuata göre değerlendirilir. Ayıplı veya sözleşmeye aykırı mallarla ilgili alıcının kanuni hakları saklıdır.",
    "İptal, teslimat, ayıp ve iade başvuruları /destek üzerinden sipariş numarası ve açıklama ile iletilebilir. İadeye ilişkin ayrıntılar /teslimat-iade sayfasında açıklanır.",
    "İşlemin hukuken tüketici işlemi sayıldığı istisnai hallerde emredici tüketici hakları ve bilgilendirme yükümlülükleri öncelikle uygulanır. Ticari uyuşmazlıklarda uygulanabilir Türk mevzuatı ve taraflar arasındaki özel yetki hükümleri dikkate alınır."
  ]},
  { title: "İletişim ve kayıtların saklanması", paragraphs: [
    "Platform: Çalışkan B2B — https://b2b.ecalisgan.com. Sipariş ve sözleşme talepleriniz için /iletisim veya /destek sayfalarını kullanabilirsiniz.",
    "Sipariş, ödeme doğrulama ve fatura kayıtları ilgili ticari yükümlülükler ile kişisel veri mevzuatına uygun sürelerde tutulur. Kişisel verilerin işlenmesi /gizlilik-politikasi sayfasında açıklanır."
  ]}
];
export const SALES_AGREEMENT_TEXT = SALES_AGREEMENT_SECTIONS.map((section,i)=>(i+1)+". "+section.title+"\n"+section.paragraphs.join("\n\n")).join("\n\n");
