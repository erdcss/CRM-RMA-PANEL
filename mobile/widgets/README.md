# Çalışkan B2B iOS Ana Ekran Araç Takımları

- Yeni Gelen Ürünler: son 24 saatte yayınlanan herkese açık B2B ürünleri.
- Flash Ürünler: stokta ve süresi dolmamış flash kampanya ürünleri.
- Günün Fırsatları: mevcut admin ana sayfa özel ürün seçimi; boşsa aktif flash ürünleri. Görseller yalnızca B2B alan adından veya katalogdaki data:image verisinden alınır.
- Sipariş Takibi: onaylı müşteri, Ayarlar bölümünden izin verirse ödenmiş siparişlerin hazırlanıyor/yolda/teslim toplamları. Hesap adı, sipariş numarası, fiyat, erişim anahtarı paylaşılmaz; oturum kapanınca özet silinir ve 60 dakika sonra geçerliliğini kaybeder. Uygulama açıkken 5 dakikalık yenileme, WidgetKit'te sistemin planladığı yenileme.

## Native TestFlight derlemesi

Expo SDK 54 korunur. Normal Codemagic iOS/TestFlight akışları değişmez. Yeni `caliskan-b2b-widget-testflight` akışı yalnız manuel/API başlatılır ve herkese açık App Store yayını yapmaz.

Apple Developer > Certificates, Identifiers & Profiles:
1. App Groups altında `group.com.caliskangroup.rma.widgets` oluştur.
2. Mevcut `com.caliskangroup.rma` kimliğinde App Groups aç ve grubu ata; diğer yetkileri koru.
3. Yeni explicit App ID `com.caliskangroup.rma.widgets` oluştur, aynı App Group'u ata.
4. Her iki kimlik için aynı geçerli Apple Distribution sertifikasıyla yeni App Store provisioning profilleri üret. Önceki ana uygulama profilini hemen silme.
5. Codemagic > Code signing identities kısmına her iki güncel profili yükle/fetch et.

Akış, imzalama profillerinin App Group yetkisini kontrol eder, Expo prebuild sonrası Xcode widget uzantısını oluşturur, imzalı IPA içinde uzantı kimliği ve build numarasını doğrular. TestFlight işleminden sonra fiziksel iPhone'da her widget boyutunu, tıklama yönlendirmelerini, hesap değişimini, veri yenileme/izin kapatma ve ağ kesintisini test et. Bu native değişiklik OTA veya Railway deploy ile telefona gelemez.

Not: Bu ekranda ticari fiyatlar gösterilmez. Yönetim için mevcut ana sayfa ve flash kampanya ayarları kullanılır. Ayrı yönetim paneli eklenmemiştir. iOS arka plan yenilemesi kesin zaman garantisi vermez.
