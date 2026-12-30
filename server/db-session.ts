/**
 * Kapanan bir sunucunun yarım bıraktığı sorgu veritabanında takılı kalmasın.
 * Takılı kalan sorgu tablo kilidini bırakmaz; yeni açılan sunucunun tablo komutları
 * onun arkasında bekler ve panel açılamaz. Bu oturum ayarlarıyla Postgres,
 * karşı taraf kaybolduğunda bağlantıyı kendisi kapatır.
 */
export const SESSION_SAFETY_SQL = [
  "SET client_connection_check_interval = '10s'",
  "SET tcp_user_timeout = '30s'",
  "SET tcp_keepalives_idle = 30",
  "SET tcp_keepalives_interval = 10",
  "SET tcp_keepalives_count = 3",
];

export async function applySessionSafety(client: { query: (sql: string) => Promise<unknown> }) {
  for (const sql of SESSION_SAFETY_SQL) {
    // Desteklenmeyen bir ayar bağlantıyı asla düşürmemeli.
    try { await client.query(sql); }
    catch (error) { console.warn(`Veritabanı oturum ayarı uygulanamadı (${sql}):`, (error as Error).message); }
  }
}
