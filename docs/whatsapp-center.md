# WhatsApp Merkezi — ilk aşama
Mevcut yönetici oturumu, PostgreSQL, kampanya ve başvuru otomasyonları korunur. Yeni panel: /whatsapp-kampanyalar (WhatsApp Merkezi).
## Kurulum
Yalnızca mevcut admin/API Railway servisinde sunucu değişkenleri:
- WHATSAPP_ACCESS_TOKEN (kalıcı sistem kullanıcısı tokenı; gizli)
- WHATSAPP_PHONE_NUMBER_ID (kayıtlı üretim numarasının ID'si)
- WHATSAPP_APP_SECRET (Meta App Settings Basic; gizli)
- WHATSAPP_WEBHOOK_VERIFY_TOKEN (uzun rastgele değer; gizli)
- WHATSAPP_GRAPH_VERSION (Meta uygulamasıyla uyumlu; mevcut varsayılan v24.0)
- DATABASE_URL (mevcut PostgreSQL bağlantısı)
Asla token/secret commit etmeyin, istemci VITE_ değişkeni kullanmayın. Mevcut worker'lar bu değişkenleri paylaşır; token eklemeden önce çalışan/pending kampanyaları ve WHATSAPP_MARKETING_WELCOME_TEMPLATE/WHATSAPP_APPROVAL_TEMPLATE_NAME ayarlarını inceleyin. Bu PR yeni otomatik gönderim başlatmaz.
Meta callback: https://<admin-api-domain>/api/webhooks/whatsapp ; verify token sunucu değeriyle aynı. Meta dashboard'da messages alanına abone olun ve ilgili WhatsApp işletme hesabının uygulama webhook aboneliğini doğrulayın. Gerçek gelen olaylar için Meta'nın yayın ve izin gerekliliklerini tamamlayın.
## Test
npx tsx --test server/b2b-whatsapp-inbox-helpers.test.ts
npm run build
Canlıdan önce: kimliksiz admin API 401, yetkisiz 403, HMAC imzasız POST 403, doğru challenge 200, başka sender ID yok sayılır, yinelenen wamid tek satır, 24 saat dışı yanıt 409, gerçek test mesajı + durum bildirimi.
## Sınırlar
İlk aşama yalnızca yapılandırılmış tek gönderici, metin cevapları, medya türü göstergeleri, son 200 görüşme/mesaj, polling ve bağlantı kontrolü. Eski sohbetler, coexistence/embedded signup, medya dosyası indirme, yeni AI ve ürün otomasyonları yoktur. Teslim durumları asenkron; belirsiz istek tekrar otomatik gönderilmez. Mesaj/receipt tabloları için işletmenin KVKK saklama ve silme süresi canlıya geçmeden belirlenmelidir. Admin yetkisi dışında erişim yoktur. Mevcut pazarlama izinleri ve gönderim kuralları değişmemiştir.
