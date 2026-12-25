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
| `08_roles_permissions.sql` | Kurucu admin ve personel kısıtlamaları (aşağıda) |
| `09_no_show_status.sql` | "Öğrenci gelmedi" ders durumu: ders paket hakkından düşer ve öğretmen hakedişine girer |
| `10_institution_settings.sql` | Kurum ayarları: kurum adı / telefon / adres (makbuz başlığı), tahsilat tolerans ve yaklaşan süresi, eğitim yılı başlangıç ayı |

## Sıfırdan kurulum

SQL Editor'de her dosyayı ayrı sorgu olarak, sırayla çalıştırın:
`01` → `02` → `03` → `04` → (Auth'ta kullanıcı oluşturun) → `05` → `07` → `08` → `09` → `10` → `06`.
Ardından `manage-user` Edge Function'ını güncelleyin (aşağıda).

## Mevcut kuruluma personel kartlarını ekleme

Kurulumu daha önce yapılmış bir projede yalnızca `07_staff_members.sql`
çalıştırılır, ardından `06_verify_setup.sql` ile 13. satır kontrol edilir.
Mevcut personel ödemelerindeki kişiler (ad + görev) personel kartına
dönüştürülür; maaş ve maaş günü en son "Maaş" ödemesinden alınır. Hiçbir
kayıt silinmez, `staff_payments` erişim kuralları değişmez.

## Rol ve yetki düzeni (`08_roles_permissions.sql`)

| | Kurucu Admin | Admin | Personel |
|---|---|---|---|
| Öğrenci, ders grubu, ders programı, ders durumu | ✓ | ✓ | ✓ (öğrenci pasife alma / silme hariç) |
| Paketler, öğretmenler | ✓ | ✓ | Yalnız görüntüler; hakediş oranı, ödeme günü ve CV görünmez |
| Öğrenci tahsilatları | ✓ | ✓ | ✓ |
| Finans, Raporlar, Personeller | ✓ | ✓ | ✗ |
| Kullanıcı yönetimi | ✓ | Personel ekler, personelin şifresini yeniler | ✗ |
| Admin atama / kaldırma, admin hesabı açma, başka adminin şifresi | ✓ | ✗ | ✗ |

- İlk çalıştırmada en eski admin **kurucu** olur. Kurucu yetkisi Kullanıcı
  Yönetimi'ndeki "Kurucu Yap" ile başka bir admine devredilir. Kimse kendi
  rolünü ve kurucunun rolünü değiştiremez.
- Kısıtlamalar veritabanı düzeyindedir: personel finans tablolarını (ek gelir,
  gider, öğretmen ve personel ödemeleri, hakediş kayıtları) okuyamaz; paket,
  branş ve öğretmen kayıtlarını değiştiremez. Öğrenci / öğretmen silme ve
  ayrılış hesaplaşması fonksiyonları yalnız admin içindir. Öğretmen CV'leri
  (`teacher-cvs`) yalnız admin tarafından açılabilir; öğretmen fotoğraf / CV
  yükleme ve silme yalnız admindir, fotoğraflar personele açıktır.
- Bilinen sınır: öğretmenin hakediş oranı personel arayüzünde gizlidir ama
  `teachers` tablosunun bir sütunudur; veritabanı düzeyinde sütun gizleme
  backend aşamasına bırakılmıştır.
- Hiçbir kayıt silinmez; dosya tekrar çalıştırılabilir. `06_verify_setup.sql`
  14. satır `TAMAM` olmalıdır.
- `05_make_admin.sql` 08'den sonra çalıştırılırsa ve henüz kurucu yoksa 08'i
  bir kez daha çalıştırın.

### Edge Function güncellemesi

`supabase/functions/manage-user/index.ts` güncellendi: admin hesabı açmak ve
başka bir adminin şifresini değiştirmek yalnız kurucuya açıktır. 08'den sonra
Supabase Dashboard → Edge Functions → `manage-user` → kodu bu dosyanın içeriğiyle
değiştirip Deploy edin (CLI ile: `supabase functions deploy manage-user`).
Güncellenmezse bu iki işlemde eski davranış sürer.

## `panel-guncellemeleri` kurulumundan geçiş

O dalın kurulumu (01, 02_frontend_compat, 03, 04) yapılmış bir projede yalnızca
şunlar gerekir:

1. `02_post_dump_migrations.sql`
2. `07_staff_members.sql`
3. `08_roles_permissions.sql` ve Edge Function güncellemesi
4. `09_no_show_status.sql`
5. `10_institution_settings.sql`
6. `06_verify_setup.sql` — 16 satırın hepsi `TAMAM` olmalı

Örnek veriler korunur. `02_frontend_compat.sql`'in verdiği tahsilat silme
yetkisi bu adımda kaldırılır; teslim sürümünde tahsilatlar silinmez, gerekçeyle
iptal edilir.

## Notlar

- Tüm dosyalar SQL Editor'ün komutları ayrı ayrı çalıştırmasına uygundur ve
  tekrar çalıştırılabilir.
- `06_verify_setup.sql`'deki "Örnek veriler" satırı ilk kurulumdaki kayıt
  sayılarını kontrol eder; panelden kayıt ekledikten sonra `EKSİK` görünmesi
  normaldir.
- `manage-user` Edge Function'ı 08 ile birlikte güncellenmelidir (yukarıda).
- Teslim sürümündeki "Maximum update depth exceeded" hatası (Ders Grupları,
  grup seçilmeden açılınca) bu dalda düzeltilmiştir.

## Doğrulama (yerel Supabase, PostgreSQL 17.6)

- Sıfırdan kurulum ve `panel-guncellemeleri` kurulumundan geçiş, her komut ayrı
  bağlantıda çalıştırılarak denendi; ikinci kez çalıştırma dahil hatasız.
- Tüm sayfalar ve sekmeler gerçek girişle açıldı.
- 22 yazma senaryosu geçti: öğretmen (fotoğraf/CV), öğrenci, ders planı ve
  hakediş, tahsilat ekleme/güncelleme/iptal (denetim kaydı), ders grubu ekleme
  ve silme, finans kayıtları, öğrenci ve öğretmen güvenli silme kuralları,
  Edge Function ile kullanıcı yönetimi.
- `staff` rolü kullanıcı yönetimine ve denetim kayıtlarına erişemedi.
