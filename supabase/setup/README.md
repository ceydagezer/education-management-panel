# Teslim sürümü — yeni Supabase projesine kurulum

Bu dal (`teslim-surumu`), projenin teslimden önceki son halidir
(`supabase-integration`, 6 Ekim 2026, commit `ecc025a`). Kod değiştirilmeden
bağımsız bir Supabase projesine bağlanmıştır. Hiçbir dosya gerçek kurum verisi
içermez.

| Dosya | İçerik |
|---|---|
| `01_schema.sql` | `supabase/schema.sql` dökümü (SQL Editor'e uyarlanmış): 21 tablo, 11 view, fonksiyonlar, trigger'lar, RLS |
| `02_post_dump_migrations.sql` | Dökümden sonraki 6, 8, 9 ve 10 Ekim migration'ları (tahsilat iptali, öğretmene fazla ödeme, öğretmen güvenli silme, öğrenci silme kontrolleri) |
| `03_auth_storage.sql` | `auth.users` → profil/rol trigger'ı, `teacher-photos` ve `teacher-cvs` bucket'ları ve erişim politikaları |
| `04_seed.sql` | Kurgusal örnek veriler (tek, bölünmez bir işlem) |
| `04b_reset_sample_data.sql` | Örnek verileri temizler |
| `05_make_admin.sql` | İlk kullanıcıyı admin yapma |
| `06_verify_setup.sql` | Kurulum kontrol listesi (hiçbir şeyi değiştirmez) |
| `07_staff_members.sql` | Personel kartları: personeller bir kez tanımlanır, ödemeler karta bağlanır; maaş bilgileri yalnız admin'e açık |

## Sıfırdan kurulum

SQL Editor'de her dosyayı ayrı sorgu olarak, sırayla çalıştırın:
`01` → `02` → `03` → `04` → (Auth'ta kullanıcı oluşturun) → `05` → `07` → `06`.

## Mevcut kuruluma personel kartlarını ekleme

Kurulumu daha önce yapılmış bir projede yalnızca `07_staff_members.sql`
çalıştırılır, ardından `06_verify_setup.sql` ile 13. satır kontrol edilir.
Mevcut personel ödemelerindeki kişiler (ad + görev) personel kartına
dönüştürülür; maaş ve maaş günü en son "Maaş" ödemesinden alınır. Hiçbir
kayıt silinmez, `staff_payments` erişim kuralları değişmez.

## `panel-guncellemeleri` kurulumundan geçiş

O dalın kurulumu (01, 02_frontend_compat, 03, 04) yapılmış bir projede yalnızca
şunlar gerekir:

1. `02_post_dump_migrations.sql`
2. `07_staff_members.sql`
3. `06_verify_setup.sql` — 13 satırın hepsi `TAMAM` olmalı

Örnek veriler korunur. `02_frontend_compat.sql`'in verdiği tahsilat silme
yetkisi bu adımda kaldırılır; teslim sürümünde tahsilatlar silinmez, gerekçeyle
iptal edilir.

## Notlar

- Tüm dosyalar SQL Editor'ün komutları ayrı ayrı çalıştırmasına uygundur ve
  tekrar çalıştırılabilir.
- `06_verify_setup.sql`'deki "Örnek veriler" satırı ilk kurulumdaki kayıt
  sayılarını kontrol eder; panelden kayıt ekledikten sonra `EKSİK` görünmesi
  normaldir.
- `manage-user` Edge Function'ı diğer dalla aynıdır; ayrıca yüklemek gerekmez.
- Bilinen hata (teslim sürümünde vardı, burada düzeltilmedi): Ders Grupları
  sayfası grup seçilmeden açıldığında tarayıcı konsolunda "Maximum update depth
  exceeded" uyarısı oluşur. Düzeltmesi `panel-guncellemeleri` dalında vardır.

## Doğrulama (yerel Supabase, PostgreSQL 17.6)

- Sıfırdan kurulum ve `panel-guncellemeleri` kurulumundan geçiş, her komut ayrı
  bağlantıda çalıştırılarak denendi; ikinci kez çalıştırma dahil hatasız.
- Tüm sayfalar ve sekmeler gerçek girişle açıldı.
- 22 yazma senaryosu geçti: öğretmen (fotoğraf/CV), öğrenci, ders planı ve
  hakediş, tahsilat ekleme/güncelleme/iptal (denetim kaydı), ders grubu ekleme
  ve silme, finans kayıtları, öğrenci ve öğretmen güvenli silme kuralları,
  Edge Function ile kullanıcı yönetimi.
- `staff` rolü kullanıcı yönetimine ve denetim kayıtlarına erişemedi.
