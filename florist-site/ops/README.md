# Playbook operator florist CMS

Ini template operator, **bukan tindakan produksi yang telah dilakukan**. Jalankan hanya setelah persetujuan dan inventaris; jangan mengubah deployment, database, grant global, volume, routing, atau service FlowFE/Barcode. Target yang diketahui: VPS Linux AMD64, 1 vCPU/2 GB, PostgreSQL 16 existing `flowfe-db-1`, database baru `florist`, role terpisah yang diusulkan `florist_app`, port loopback 3001 jika kosong. Nama container tidak membuktikan host, network, port, atau hak akses; verifikasi. Jangan menjalankan Compose database root atau membuat database server baru.

Semua `<...>` adalah nilai yang harus ditentukan operator. Jalankan perintah Compose dari release `florist-site`, dengan project florist tersendiri. Jangan masukkan rahasia dalam argumen, shell history, log, repo, image, atau output `compose config`. Gunakan secret manager/editor aman dan file di luar repo dengan mode `0600`; akses Docker daemon/inspect dapat mengungkap environment. Setiap tahap yang mengubah keadaan memerlukan persetujuan. Jika acceptance gagal, berhenti.

## 1. Preflight: inventaris host dan kapasitas

**Perintah:**
```sh
uname -m
free -h
df -h
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
ss -ltn
docker inspect flowfe-db-1 --format '{{json .NetworkSettings.Networks}}'
```
Administrator DB memeriksa `SHOW max_connections;` dan `SELECT count(*) FROM pg_stat_activity;` pada server existing. Inventarisasi proxy, domain/TLS, network, service, port, backup dan alert; ukur headroom RAM, disk dan koneksi termasuk migrasi, backup dan cleanup.

**Output diharapkan:** `x86_64`, server PostgreSQL 16 dan port/network teridentifikasi, 3001 kosong. **Acceptance:** kapasitas cukup untuk pool aplikasi maksimal lima koneksi plus job sementara tanpa mengganggu service lain. **Risiko:** build dan kompresi menimbulkan peak pada host kecil. **Rollback:** tidak ada perubahan; tunda deployment atau pilih port/build host lain jika tidak aman.

## 2. Verifikasi backup FlowFE

**Perintah:** operator FlowFE menjalankan prosedur backup dan verifikasi restore existing yang telah disetujui pemilik; perintah dan lokasi bukti ditentukan pemilik, jangan mengganti atau menebak prosedurnya:
```sh
<perintah-verifikasi-backup-existing-milik-operator-flowfe>
```
Minta bukti waktu backup terbaru, cakupan, integritas, lokasi aman, serta keberhasilan uji restore sesuai kebijakan pemilik sebelum perubahan apa pun pada infrastruktur bersama. Jangan membaca rahasia atau mengubah job, volume, database, maupun service FlowFE.

**Output diharapkan:** bukti verifikasi backup dan restore yang disetujui pemilik FlowFE. **Acceptance:** pemilik secara eksplisit mengonfirmasi backup yang memadai dan dapat dipulihkan sebelum tahap DB/network/proxy. **Risiko:** kesalahan pada infrastruktur bersama dapat berdampak pada FlowFE. **Rollback:** tidak ada perubahan pada tahap ini; **berhenti** bila bukti atau persetujuan tidak tersedia.

## 3. Provisioning database

**Perintah:** administrator PostgreSQL berwenang terlebih dahulu memeriksa identitas host dan konflik nama, lalu dalam sesi `psql` administratif interaktif:
```sql
SELECT version(), current_database(), current_user, inet_server_addr(), inet_server_port();
SELECT rolname FROM pg_roles WHERE rolname = 'florist_app';
SELECT datname FROM pg_database WHERE datname = 'florist';
CREATE ROLE florist_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\password florist_app
CREATE DATABASE florist OWNER florist_app;
```
`\password` meminta password tanpa menulis SQL password ke history; gunakan input rahasia aman. Jika nama ada, berhenti dan selidiki. Administrator mengaudit membership dan hak efektif, termasuk `PUBLIC`, pada database lain. Jangan mengubah grant global/shared server untuk memaksakan isolasi; jika least privilege tidak dapat dibuktikan, berhenti dan minta solusi administrator. Perubahan firewall, `pg_hba.conf`, TLS atau network hanya oleh administrator sesuai kebijakan; jangan membuka PostgreSQL publik.

**Output diharapkan:** identitas PG 16 cocok, nama belum ada, lalu `CREATE ROLE` dan `CREATE DATABASE`. **Acceptance:** role hanya memiliki akses yang diperlukan ke florist, bukan privilege administratif atau akses efektif ke DB aplikasi lain. **Risiko:** grant atau target salah membahayakan aplikasi lain. **Rollback:** sebelum dipakai, administrator dapat menghapus hanya role/database florist yang baru dibuat setelah verifikasi; jangan menyentuh resource lain.

## 4. Network dan isolasi

**Perintah:**
```sh
export FLORIST_DB_NETWORK='<network-db-terverifikasi>'
docker network inspect "$FLORIST_DB_NETWORK"
ss -ltn
```
Pastikan network existing benar dan disetujui administrator, port 3001 bebas, dan hanya jalur yang diperlukan dapat mencapai DB dan aplikasi. Jangan membuka PostgreSQL publik atau mengubah network shared sepihak. `localhost` di container bukan host DB.

**Output diharapkan:** network sesuai inventaris dan port 3001 bebas. **Acceptance:** jalur DB, proxy dan pembatasan bridge disetujui dan terverifikasi. **Risiko:** akses bridge atau pengguna lokal dapat melewati bind loopback. **Rollback:** jangan sambungkan florist jika batas akses belum aman; batalkan hanya perubahan network florist yang disetujui.

## 5. Environment dan resource florist

**Perintah:**
```sh
export FLORIST_IMAGE='<image-florist>:<release>'
export FLORIST_OPS_IMAGE='<image-ops-florist>:<release>'
export FLORIST_ENV_FILE='<path-absolut-env-florist>'
export FLORIST_MEDIA_HOST_DIR='<path-absolut-media-florist>'
export FLORIST_PORT=3001
docker compose -p florist-cms ps
stat -c '%a %U %G %n' "$FLORIST_ENV_FILE"
```
Pastikan project `florist-cms` tidak dipakai pihak lain. Sediakan media persisten di luar release, dengan write UID/GID container 1000 setelah memperhitungkan rootless/user namespace. Operator membuat env privat melalui kanal aman: `DATABASE_URL` menuju `florist_app`/`florist`, host/port yang benar dan dapat dicapai dari container, dengan `connection_limit=5&pool_timeout=10`; `APP_ORIGIN` origin HTTPS tepat tanpa path. Encode komponen URL bila perlu. `TRUST_PROXY=1` hanya setelah proxy dan pencegahan bypass diverifikasi. Gunakan TLS sesuai kebijakan administrator; Compose menetapkan path media dalam container.

**Output diharapkan:** mode `600`, owner dan network benar. **Acceptance:** jalur DB diizinkan, env hanya dapat dibaca pihak berwenang, tidak ada kredensial di repo. **Risiko:** inspect Docker dan log dapat membocorkan env. **Rollback:** rotasi kredensial yang terekspos melalui administrator; jangan mencetak env saat diagnosis.

## 6. Build release

**Perintah:** di builder AMD64, atau buildx dengan dukungan lintas arsitektur:
```sh
docker buildx build --platform linux/amd64 --load --target runtime --secret id=database_url,src='<file-url-fixture-aman>' -t "$FLORIST_IMAGE" .
docker buildx build --platform linux/amd64 --load --target ops -t "$FLORIST_OPS_IMAGE" .
```
Gunakan fixture PostgreSQL florist **kosong, terisolasi, termigrasi**, dapat dijangkau builder, bukan production atau FlowFE. Buat file URL fixture secara aman dengan mode `0600`, lalu hapus sesuai kebijakan. `next build` dapat membaca DB dan menyimpan hasil prerender ke image; fixture tidak boleh berisi data sensitif. Transfer image tepercaya, catat digest dan audit dependency/base image.

Pada uji Colima dengan driver BuildKit `docker-container`, menempelkan container builder ke network fixture saja tidak membuat executor build dapat menyelesaikan nama database. Uji lokal berhasil dengan builder sementara khusus fixture yang memakai driver option `network=<network-fixture>`, entitlement `network.host` dan opsi build `--network host --allow network.host`. Entitlement tersebut memperluas akses jaringan proses build: gunakan hanya pada builder terisolasi yang dipercaya dan disetujui, dengan database fixture kosong; jangan gunakan koneksi database produksi atau menerapkannya pada builder bersama. Alternatifnya, operator menyediakan jalur jaringan fixture yang aman sesuai konfigurasi builder mereka. Hapus hanya builder dan network uji milik sendiri setelah selesai.

**Output diharapkan:** dua image AMD64 berhasil dibuat. **Acceptance:** digest tercatat dan image bebas rahasia/data produksi. **Risiko:** build bisa memerlukan lebih dari 0,5–1 GiB tambahan; builder `localhost` berbeda dari host DB. **Rollback:** buang hanya image release/fixture florist yang jelas milik sendiri; pertahankan release aktif.

### Backup florist pra-migrasi

**Perintah:** untuk instalasi florist existing, siapkan environment dan jalankan job pada lampiran backup sebelum migrasi:
```sh
ops/docker-backup.sh
```
Untuk instalasi pertama, pastikan DB dan media florist baru benar-benar kosong. Simpan release/static site dan route sebelumnya dengan prosedur pemiliknya.

**Output diharapkan:** identitas backup, checksum ciphertext dan bukti verifikasi, atau bukti instalasi kosong. **Acceptance:** backup pra-deploy off-site tersedia dan prosedur restore pernah diuji. **Risiko:** snapshot saat writer aktif tidak konsisten. **Rollback:** bila backup gagal, pulihkan service florist yang dihentikan, investigasi dan jangan migrasi.

## 7. Verifikasi target dan migrasi

**Perintah:** melalui koneksi yang sama dengan `DATABASE_URL`, tanpa menampilkan URL/password, jalankan pada klien yang disetujui administrator:
```sql
SELECT current_database(), current_user, inet_server_addr(), inet_server_port();
```
Hanya jika hasil cocok dengan `florist`, `florist_app`, host dan port inventaris:
```sh
docker compose -p florist-cms --profile ops run --rm ops npm run db:deploy
```
Tinjau migrasi dan kompatibilitas release lama; gunakan expand-only selama cutover.

**Output diharapkan:** identitas tepat dan migrasi selesai. **Acceptance:** hanya schema florist berubah; backup tersedia untuk database yang sudah berisi data. **Risiko:** target salah merusak database lain; migrasi mungkin tidak kompatibel dengan versi lama. **Rollback:** berhenti pada mismatch/error; jangan downgrade spekulatif, gunakan pemulihan pasangan tahap 14 bila diperlukan.

### Bootstrap admin satu kali

**Perintah:**
```sh
read -r -p 'Email admin: ' ADMIN_EMAIL
read -r -s -p 'Password admin: ' ADMIN_PASSWORD; printf '\n'
export ADMIN_EMAIL ADMIN_PASSWORD
docker compose -p florist-cms --profile ops run --rm -e ADMIN_EMAIL -e ADMIN_PASSWORD ops npm run admin:bootstrap
unset ADMIN_EMAIL ADMIN_PASSWORD
```
Jalankan secara interaktif dalam shell tepercaya tanpa tracing atau perekaman terminal; input password tidak di-echo dan perintah tidak memuat nilainya. Environment tetap dapat dibaca oleh pihak berwenang pada host/Docker. Jangan simpan password bootstrap dalam env runtime permanen. Password minimum 12 karakter dan maksimum 72 byte UTF-8.

**Output diharapkan:** `Admin berhasil dibuat.` **Acceptance:** akun yang disetujui dapat login; duplikat ditolak. **Risiko:** operator Docker dapat melihat environment; CLI gagal bila secret tidak diteruskan. **Rollback:** nonaktifkan akun atau rotasi password melalui prosedur disetujui; jangan membuat default account.

## 8. Mulai instance

**Perintah:**
```sh
docker compose -p florist-cms up -d florist
docker compose -p florist-cms ps
```
Tepat satu instance; pastikan bind loopback efektif dan bridge tidak dapat dicapai klien tak tepercaya.

**Output diharapkan:** container florist berjalan. **Acceptance:** satu instance pada port dan volume yang dipilih, service lain sehat. **Risiko:** Docker `unhealthy` tidak otomatis di-restart. **Rollback:** `docker compose -p florist-cms stop florist`; jangan gunakan `down -v` atau prune.

## 9. Health lokal

**Perintah:**
```sh
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/api/health/live"
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/api/health/ready"
```
**Output diharapkan:** JSON generik HTTP 200; readiness mengembalikan 503 jika query DB atau pemeriksaan akses direktori media gagal. Liveness tidak memeriksa DB. Keduanya `no-store`. **Acceptance:** service, DB dan media terjangkau; lakukan upload dan baca gambar nyata saat smoke test karena pemeriksaan permission tidak membuktikan write berhasil. **Risiko:** health bukan bukti proxy, backup, atau seluruh alur sehat. **Rollback:** hentikan hanya container florist dan selidiki sebelum routing.

## 10. Nginx

**Perintah:** operator proxy menyesuaikan `ops/nginx.conf.example` sebagai domain terpisah dengan sertifikat yang telah tersedia, lalu:
```sh
sudo nginx -t
sudo systemctl reload nginx
```
Jangan menimpa route existing. Proxy harus menimpa `X-Real-IP` dengan alamat peer tepercaya; aplikasi mengabaikan `X-Forwarded-For`. Bila ada CDN/load balancer, atur real-IP dan cegah bypass sebelum `TRUST_PROXY=1`. Blokir `/api/health/` dari publik seperti template.

**Output diharapkan:** validasi konfigurasi sukses dan reload tanpa error. **Acceptance:** route florist terpisah dan aplikasi existing tetap sehat. **Risiko:** reload proxy shared dapat memengaruhi route lain. **Rollback:** kembalikan hanya konfigurasi route florist yang terdokumentasi dan reload setelah validasi.

## 11. DNS dan SSL

**Perintah:** setelah operator menyediakan sertifikat dan DNS florist melalui prosedur yang disetujui:
```sh
dig +short '<domain-florist>'
curl --fail --silent --show-error -I 'https://<domain-florist>/'
```
Pastikan DNS menunjuk endpoint yang disetujui dan sertifikat berlaku untuk domain tersebut; jangan mengubah record atau sertifikat FlowFE. Uji bypass dan spoof header dari luar.

**Output diharapkan:** alamat yang diinventarisasi dan respons HTTPS tanpa error sertifikat. **Acceptance:** DNS, TLS, headers, route florist dan service lain sehat. **Risiko:** propagasi DNS dan kesalahan sertifikat dapat memutus akses. **Rollback:** kembalikan hanya record/route florist sesuai prosedur operator, pertahankan release sebelumnya.

## 12. Smoke test alur

**Perintah:**
```sh
docker compose -p florist-cms ps
docker compose -p florist-cms logs --tail=100 florist
docker compose -p florist-cms --profile ops run --rm ops npm run cleanup
```
Dengan data yang disetujui, uji login, kategori/produk draft, preview privat, publish, upload dan gambar, edit draft, unpublish, profil dan landing; cek mobile/desktop, keyboard, dan akses anonim. Jadwalkan cleanup hanya melalui satu unit service dan timer systemd florist yang ditentukan, dengan lock anti-overlap dan alert; stop service harus secara sinkron menghentikan job Compose `ops`. Larang scheduler cleanup lain dan writer eksternal. Jangan menjalankan cleanup manual bersamaan dengan backup. Pantau kapasitas, DB, logs, health, backup dan cleanup.

**Output diharapkan:** draft hanya di preview; published dan gambar benar di publik. **Acceptance:** alur, monitoring dan service lain sehat sebelum go-live. **Risiko:** ISR 60 detik stale-while-revalidate dipicu request, bukan jaminan konten baru dalam 60 detik; invalidasi dapat gagal setelah commit, jadi periksa status sebelum mengulang. **Rollback:** hentikan scheduler florist dan kembalikan route/release sesuai tahap 14.

## 13. Uji beban terbatas

**Perintah:** hanya terhadap fixture yang diotorisasi, bukan produksi tanpa persetujuan eksplisit:
```sh
BASE_URL='https://<origin-fixture>' VUS=2 DURATION=30s k6 run ops/storefront.k6.js
```
Pantau CPU, RAM, disk, koneksi DB dan dampak service lain; hentikan jika headroom tidak aman. Skenario ini hanya membaca halaman publik, bukan upload atau alur admin.

**Output diharapkan:** ringkasan k6 dan threshold skrip lulus. **Acceptance:** hasil dan kondisi host dicatat, tanpa dampak service lain; angka fixture bukan kapasitas produksi. **Risiko:** beban pada server bersama mengganggu FlowFE. **Rollback:** hentikan k6 segera; tidak ada perubahan data yang perlu dikembalikan.

## 14. Monitoring dan rollback

**Perintah:**
```sh
docker compose -p florist-cms ps
docker compose -p florist-cms logs --tail=100 florist
```
Aktifkan alert health, disk, RAM, CPU, koneksi DB, cleanup, backup dan service existing. Siapkan backup florist dan uji restore pada lampiran; pertahankan release sebelumnya. Untuk rollback ikuti lampiran pemulihan, dengan persetujuan atas potensi kehilangan data.

**Output diharapkan:** service sehat, log tanpa kegagalan yang belum ditangani dan alert diuji. **Acceptance:** pemilik on-call, backup off-site, retensi dan restore fixture tersedia sebelum go-live. **Risiko:** monitoring saja tidak membuktikan backup dapat dipulihkan. **Rollback:** hentikan hanya florist dan scheduler-nya, kembalikan release/route florist atau pulihkan pasangan DB/media sesuai lampiran; jangan mengubah FlowFE.

## Lampiran: backup harian florist

**Perintah:** pada host, dengan environment privat yang disiapkan scheduler:
```sh
ops/docker-backup.sh
```
Set `PGHOST`, `PGPORT` jika perlu, `PGDATABASE=florist`, `PGUSER=florist_app`, `FLORIST_CLEANUP_TIMER`, `FLORIST_CLEANUP_SERVICE`, `FLORIST_MEDIA_HOST_DIR`, `BACKUP_WORK_DIR`, `BACKUP_REMOTE`, dan `AGE_RECIPIENT`. Unit timer/service berbeda dan bernama florist; direktori media harus cocok dengan bind container. Script menghentikan timer, cleanup dan satu container berlabel project `florist-cms`/service `florist`, lalu menghidupkan kembali yang sebelumnya aktif melalui trap. Script menolak snapshot jika container `ops` masih berjalan atau ada container app tambahan; cegah job `ops` baru dan semua writer lain selama snapshot. Host memerlukan systemd, flock, Docker, PostgreSQL client, tar, sha256sum, age dan rclone; gunakan `.pgpass` mode `0600` atau secret manager.

Dump custom DB dan arsip media diambil sebagai satu set, dienkripsi age, diunggah off-site dan ciphertext dibaca kembali untuk checksum. Scratch plaintext harus filesystem terenkripsi privat dengan ruang memadai; kunci restore disimpan terpisah dari host produksi. Jadwalkan retensi terpisah tujuh harian dan empat mingguan hanya pada prefix florist, dengan alert kegagalan, restart, checksum atau backup lebih tua 24 jam; jangan hapus backup valid terakhir.

**Output diharapkan:** backup harian terverifikasi, salinan mingguan Senin, aplikasi/timer sebelumnya aktif kembali. **Acceptance:** backup off-site dapat diakses dan job/alert diuji, semua writer terhenti saat snapshot. **Risiko:** checksum bukan bukti restore; RPO 24 jam bergantung keberhasilan job. **Rollback:** jika gagal, pastikan service kembali aktif, pertahankan backup lama dan investigasi. `ops/backup.sh` khusus systemd bukan untuk Compose.

## Lampiran: restore fixture bulanan

**Perintah:** bandingkan checksum ciphertext dengan catatan tepercaya terpisah, lalu pada lingkungan terisolasi:
```sh
age -d -i '<identity-restore>' -o '<bundle-tar-terisolasi>' '<backup-tar-age>'
export FIXTURE_CONTAINER='<container-florist-fixture>'
export FIXTURE_DATABASE='<database-florist-fixture>'
export FIXTURE_USER='<role-florist-fixture>'
export FIXTURE_MEDIA_DIR='<direktori-absolut-fixture-kosong>'
export FIXTURE_BUNDLE='<path-absolut-bundle-terdekripsi>'
export FIXTURE_CONFIRM="${FIXTURE_CONTAINER}:${FIXTURE_DATABASE}:${FIXTURE_USER}"
ops/docker-restore-fixture.sh
```
Container PostgreSQL fixture yang sedang berjalan harus bernama `florist-fixture-*` dan berlabel `florist.fixture=true`; nama DB/role harus `florist_fixture_*`, DB dan media kosong. Bundle terdekripsi dan media fixture harus berada pada storage terenkripsi; host memerlukan python3, container memerlukan psql/pg_restore dan autentikasi fixture pada Unix socket `/var/run/postgresql`. Script memeriksa anggota arsip dan checksum; hanya proses bundle tepercaya, tanpa hak root dan tanpa akses ke production. Restore gagal dapat meninggalkan fixture parsial: buang dan buat ulang fixture. Jalankan release kompatibel terhadap fixture dan cocokkan record, halaman, gambar serta waktu pemulihan; hapus fixture sesuai kebijakan data sensitif.

**Output diharapkan:** checksum dan restore sukses, contoh halaman/gambar cocok. **Acceptance:** uji bulanan membuktikan pasangan DB/media dapat dipulihkan. **Risiko:** checksum bersama arsip bukan autentikasi dan target salah berbahaya. **Rollback:** berhenti pada mismatch, isolasi fixture dan investigasi; jangan restore ke FlowFE.

## Lampiran: rollback dan pemulihan insiden

**Perintah:** setelah persetujuan dan konfirmasi project:
```sh
docker compose -p florist-cms stop florist
```
Hentikan scheduler cleanup florist dan tunggu job aktif. Jika skema terbukti kompatibel, kembalikan image dan route florist ke release terdokumentasi, mulai satu instance dan validasi. Jika tidak kompatibel, pulihkan DB **dan** media bersama dari set pra-deploy ke target florist bersih menggunakan prosedur restore terkontrol setara uji fixture; operator menyetujui kehilangan perubahan sejak backup. Verifikasi host, DB, role dan volume secara independen sebelum restore. Mulai aplikasi dan scheduler setelah validasi.

**Output diharapkan:** release sehat, halaman/media cocok, route lain tetap sehat. **Acceptance:** schema kompatibel atau pasangan backup tervalidasi; waktu pemulihan dicatat. **Risiko:** downgrade spekulatif atau target salah merusak data; target RTO satu jam bukan jaminan. **Rollback:** jika validasi gagal, pertahankan florist offline dan backup utuh, eskalasi; jangan memulihkan database/volume FlowFE.

## Keterbatasan verifikasi

Uji lokal Colima ARM64 dengan emulasi AMD64 berhasil membangun image runtime Linux AMD64 sebesar 116.569.125 byte dan image ops sebesar 622.180.137 byte. Durasi build berurutan masing-masing 241 detik dan 137 detik pada fixture lokal; ini bukan pengukuran VPS. Migrasi, bootstrap, Compose, health, alur katalog dan media, HTTP 409, restart/recreate, serta restore database/media ke container fixture diuji. ISR diuji dengan jam proses fixture yang dimajukan 65 detik; request pertama menerima stale dan request berikutnya konten baru. Direktori development utama, URL fixture pada filesystem runtime, dan URL di history image tidak ditemukan dalam pemeriksaan terbatas; itu bukan audit seluruh layer atau bukti image bebas semua rahasia.

Backup `ops/docker-backup.sh` yang bergantung pada systemd, enkripsi age, rclone off-site, retensi dan alert belum diuji end-to-end di Docker. Docker, jaringan PostgreSQL bersama, Nginx, TLS, permission volume, k6, backup FlowFE dan kapasitas pada VPS target juga belum diverifikasi. Operator wajib menjalankan acceptance pada fixture/host yang sesuai sebelum produksi. Estimasi awal, bukan pengukuran VPS: Next idle 150–350 MiB, build tambahan 0,5–1 GiB, PostgreSQL 20–80 MiB bergantung workload, dan disk aplikasi di luar DB/media/backup. Ukur aktual dan tunda bila headroom tidak aman.
