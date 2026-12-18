-- =====================================================================
-- 05_make_admin.sql — İlk panel kullanıcısını admin yapma
-- =====================================================================
-- Authentication > Users ekranından kullanıcıyı oluşturduktan sonra
-- aşağıdaki e-posta adresini o kullanıcının adresiyle değiştirip
-- çalıştırın. Yeni kullanıcılar otomatik olarak 'staff' rolüyle
-- oluşturulur; kullanıcı yönetimi ekranını yalnızca admin görür.
-- =====================================================================

insert into public.user_roles (user_id, role)
select u.id, 'admin'
from auth.users u
where lower(u.email) = lower('BURAYA-ADMIN-E-POSTASI@ornek.com')
on conflict (user_id)
do update set
  role = 'admin',
  updated_at = now();

-- Kontrol: e-posta bulunduysa bir satır 'admin' olarak görünür
select u.email, r.role
from auth.users u
join public.user_roles r on r.user_id = u.id
order by u.email;
