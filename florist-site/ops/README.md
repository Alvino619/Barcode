# Playbook operator florist CMS

Ini template operator, **bukan tindakan produksi yang telah dilakukan**. Jalankan hanya setelah persetujuan dan inventaris; jangan mengubah deployment, database, grant global, volume, routing, atau service FlowFE/Barcode. Target yang diketahui: VPS Linux AMD64, 1 vCPU/2 GB, PostgreSQL 16 existing `flowfe-db-1`, database baru `florist`, role terpisah yang diusulkan `florist_app`, port loopback 3001 jika kosong. Nama container tidak membuktikan host, network, port, atau hak akses; verifikasi. Jangan menjalankan Compose database root atau membuat database server baru.

Semua `<...>` adalah nilai yang harus ditentukan operator. Jalankan perintah Compose dari release `florist-site`, dengan project florist tersendiri. Jangan masukkan rahasia dalam argumen, shell history, log, repo, image, atau output `compose config`. Gunakan secret manager/editor aman dan file di luar repo dengan mode `0600`; akses Docker daemon/inspect dapat mengungkap environment. Setiap tahap yang mengubah keadaan memerlukan persetujuan. Jika acceptance gagal, berhenti.

## Rilis pertama v1.1.0: deploy manual terkontrol

**Gunakan prosedur ini, bukan `ops/deploy.sh`, untuk rilis pertama v1.1.0.** Script deploy otomatis dan rollback-nya belum diuji end-to-end dan bukan jalur rilis pertama. Bagian bernomor dan lampiran di bawah adalah referensi/inventaris, bukan urutan perintah alternatif; jika bertentangan, prosedur manual ini yang berlaku. Ini hanya untuk instalasi existing, bukan provisioning. Tidak ada perubahan schema atau migrasi database produksi, termasuk saat rollback.

### Gerbang persetujuan dan inventaris

Sebelum perubahan apa pun, dapatkan persetujuan pemilik florist dan FlowFE, jendela downtime, akses host yang benar, dan bukti backup serta restore FlowFE sesuai bagian 2. Inventarisasi secara independen host AMD64, daemon Docker lokal, project `florist-cms`, satu container service `florist`, port, proxy, network, bind media, env, scheduler cleanup serta semua writer DB/media, termasuk job di luar Compose. Identifikasi revisi dan image runtime **dan ops** v1.0.0 yang benar dari metadata deployment existing; catat image ID/digest immutable dan pastikan keduanya masih tersedia lokal. Jangan menimpa tag v1.0.0 atau hapus image lama. Verifikasi Compose lama dan file env yang akan disimpan memang konfigurasi container aktif; jangan tampilkan `docker inspect` lengkap atau env di terminal/log.

Administrator DB harus membuktikan secara read-only bahwa schema existing kompatibel dengan v1.1.0 **dan** v1.0.0 berdasarkan schema/migration history dan kebutuhan kedua release, tanpa menerapkan migrasi. Identitas database saja dan health bukan bukti kompatibilitas. Secara independen cocokkan host/server, database `florist`, role `florist_app`, TLS dan hak akses koneksi backup dengan koneksi `DATABASE_URL` runtime; jangan cetak URL atau password. Misalnya administrator menjalankan query berikut melalui masing-masing koneksi yang telah diautentikasi secara aman dan membandingkan hasilnya dengan inventaris:

```sql
SELECT current_database(), current_user, inet_server_addr(), inet_server_port();
```

Berhenti jika identitas, kompatibilitas, cakupan backup, image lama, konfigurasi aktif, kewenangan, kapasitas, isolasi fixture, atau writer belum diketahui/terbukti. Backup yang gagal, tidak lengkap, belum dibaca kembali, atau belum berhasil di-restore ke fixture **bukan** backup yang dapat diterima. Jangan lanjut dengan asumsi.

Di shell Bash tepercaya pada VPS, tanpa `set -x`, verifikasi target yang diketahui berikut terhadap inventaris sebelum dipakai; placeholder lain adalah prasyarat yang harus ditentukan operator, bukan nilai yang telah diverifikasi. Semua path harus absolut, env dan scratch di luar repo, scratch privat di filesystem terenkripsi. Simpan secret melalui secret manager/editor aman, `.pgpass` mode `0600`, dan kebijakan TLS; jangan gunakan password dalam argumen atau history:

```bash
umask 077
export REPO=/opt/florist/source
export DEPLOY_REPO_URL='<origin-tepat-yang-disetujui-tanpa-kredensial>'
export DEPLOY_BRANCH='<branch-yang-disetujui>'
export DEPLOY_COMMIT='<SHA-commit-v1.1.0-penuh-yang-disetujui>'
export FLORIST_ENV_FILE=/opt/florist/config/florist.env
export FLORIST_MEDIA_HOST_DIR=/opt/florist/media
export FLORIST_DB_NETWORK=florist_network
export FLORIST_PORT=3001
export FLORIST_CLEANUP_TIMER='<unit-florist>.timer'
export FLORIST_CLEANUP_SERVICE='<unit-florist>.service'
export BACKUP_WORK_DIR='<scratch-terenkripsi-privat-mode-700>'
export BACKUP_REMOTE='<rclone-remote>:<prefix-khusus-florist>'
export AGE_RECIPIENT='<age-public-recipient>'
export PGHOST='<host-db-terverifikasi>' PGPORT='<port-db>' PGDATABASE=florist PGUSER=florist_app
unset PGPASSWORD
cd "$REPO"
test "$(git rev-parse --show-toplevel)" = "$REPO"
test "$(git remote get-url origin)" = "$DEPLOY_REPO_URL"
test "$(git symbolic-ref --short HEAD)" = "$DEPLOY_BRANCH"
test -z "$(git status --porcelain --untracked-files=normal)"
```

Setiap perintah yang gagal menghentikan prosedur; jangan lanjut hanya karena shell interaktif tidak berhenti otomatis. Pastikan path canonical di luar repo, env regular non-symlink mode `0600` milik operator, media existing non-symlink dan scratch mode `0700` milik operator. Catat status timer semula dan cegah semua scheduler/writer baru selama backup sampai cutover selesai. Siapkan downtime pada ingress/writer florist dengan prosedur pemilik yang disetujui; jangan ubah FlowFE. Cegah container ops atau writer lain berjalan kembali. Backup script sementara menghentikan app dan timer lalu menghidupkan kembali yang sebelumnya aktif: isolasi writer harus tetap berlaku setelah script selesai agar snapshot tetap menjadi titik rollback yang konsisten.

### Backup dan verifikasi restore sebelum pull

Di checkout **v1.0.0 yang sedang aktif**, siapkan direktori snapshot baru di scratch terenkripsi. Variabel image lama harus menunjuk ID immutable yang telah dibuktikan, bukan tebakan tag; config harus cocok dengan deployment aktif. Simpan kedua file Compose lama, env runtime, `/opt/florist/config/compose.env` existing, settings, commit dan kedua image; arsip mengandung secret. Jika `compose.env` tidak ada atau belum dapat diverifikasi, berhenti. Jangan menampilkan isinya. Pastikan file hasil salin lengkap dan konsisten dengan konfigurasi aktif sebelum enkripsi.

```bash
export OLD_RUNTIME_IMAGE='<image-ID-runtime-v1.0.0-terverifikasi>'
export OLD_OPS_IMAGE='<image-ID-ops-v1.0.0-terverifikasi>'
docker image inspect "$OLD_RUNTIME_IMAGE" >/dev/null
docker image inspect "$OLD_OPS_IMAGE" >/dev/null
SNAPSHOT=$(mktemp -d "$BACKUP_WORK_DIR/manual-config.XXXXXXXX")
cp "$REPO/florist-site/compose.yaml" "$SNAPSHOT/compose.yaml"
cp "$REPO/florist-site/compose.production.yaml" "$SNAPSHOT/compose.production.yaml"
cp "$FLORIST_ENV_FILE" "$SNAPSHOT/runtime.env"
cp /opt/florist/config/compose.env "$SNAPSHOT/compose.env"
printf '%s\n%s\n%s\n' "$(git -C "$REPO" rev-parse HEAD)" "$OLD_RUNTIME_IMAGE" "$OLD_OPS_IMAGE" > "$SNAPSHOT/release.txt"
printf 'export FLORIST_MEDIA_HOST_DIR=%q\nexport FLORIST_DB_NETWORK=%q\nexport FLORIST_PORT=%q\n' "$FLORIST_MEDIA_HOST_DIR" "$FLORIST_DB_NETWORK" "$FLORIST_PORT" > "$SNAPSHOT/settings.env"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)-${SNAPSHOT##*.}
tar -C "$SNAPSHOT" -cf - compose.yaml compose.production.yaml runtime.env compose.env release.txt settings.env | age -r "$AGE_RECIPIENT" -o "$SNAPSHOT/config.tar.age"
CONFIG_HASH=$(sha256sum "$SNAPSHOT/config.tar.age" | cut -d ' ' -f 1)
CONFIG_REMOTE="$BACKUP_REMOTE/deploy-config/manual-$STAMP.tar.age"
rclone copyto --immutable "$SNAPSHOT/config.tar.age" "$CONFIG_REMOTE"
test "$(rclone cat "$CONFIG_REMOTE" | sha256sum | cut -d ' ' -f 1)" = "$CONFIG_HASH"
```

Catat `CONFIG_REMOTE`, `CONFIG_HASH`, commit dan image ID pada catatan tepercaya terpisah; verifikasi dekripsi dan kelengkapan config dalam scratch terenkripsi privat dengan identity restore yang disimpan terpisah. Pertahankan plaintext snapshot hanya selama diperlukan untuk rollback yang disetujui; hapus aman sesuai kebijakan setelahnya.

Jalankan kontrak backup existing dari checkout aktif setelah memastikan script tersebut versi yang disetujui dan tersedia. Jika belum tersedia, **berhenti**, jangan membuat script pengganti atau menyalin script tak terlacak ke checkout:

```bash
cd "$REPO/florist-site"
ops/docker-backup.sh
```

Script mensyaratkan satu container app, bind media yang cocok, unit cleanup loaded, koneksi DB dan scratch yang benar; ia membuat dump custom + media bersama, mengenkripsi, mengunggah `daily/florist-<timestamp>.tar.age`, dan membaca ulang ciphertext untuk SHA-256. Simpan timestamp, lokasi dan hash yang dicetak pada catatan tepercaya terpisah. Keberhasilan upload bukan bukti restore. Jika script gagal atau restart app/timer gagal, hentikan deploy dan pulihkan hanya keadaan florist sesuai persetujuan; jangan anggap backup lengkap.

Pada host/daemon fixture terisolasi tanpa akses produksi, ambil ciphertext backup yang baru dibuat melalui kanal disetujui, cocokkan SHA-256 dengan catatan tepercaya terpisah, lalu dekripsi di storage terenkripsi. Siapkan PostgreSQL fixture berjalan dengan container bernama `florist-fixture-*`, label `florist.fixture=true`, DB dan role kosong bernama `florist_fixture_*`, autentikasi socket lokal, media kosong dan release fixture yang kompatibel. Gunakan salinan tepercaya script `ops/docker-restore-fixture.sh` dari release yang disetujui:

```bash
sha256sum '<path-ciphertext-backup>'
# Bandingkan dengan hash tepercaya SEBELUM dekripsi; berhenti jika berbeda.
age -d -i '<identity-restore>' -o '<path-absolut-bundle-terenkripsi-storage>.tar' '<path-ciphertext-backup>'
export FIXTURE_CONTAINER='<florist-fixture-nama>'
export FIXTURE_DATABASE='<florist_fixture_database>'
export FIXTURE_USER='<florist_fixture_role>'
export FIXTURE_MEDIA_DIR='<path-absolut-media-fixture-kosong>'
export FIXTURE_BUNDLE='<path-absolut-bundle-terenkripsi-storage>.tar'
export FIXTURE_CONFIRM="${FIXTURE_CONTAINER}:${FIXTURE_DATABASE}:${FIXTURE_USER}"
ops/docker-restore-fixture.sh
```

Script memverifikasi manifest dan restore hanya fixture; setelah sukses cocokkan record, halaman dan gambar sampel terhadap sumber yang disetujui, dan catat bukti. Jika gagal, fixture dapat parsial: buang dan buat ulang, jangan restore ke produksi. Hapus plaintext/fixture secara aman sesuai kebijakan. Sebelum cutover pastikan tidak ada writer yang lolos sejak snapshot; bila ada, backup dan restore verification harus diulang.

### Pull dan siapkan image

Pada VPS, setelah backup/restore lulus, ulangi pemeriksaan origin, branch dan checkout bersih di atas. Fetch dan periksa commit serta cakupan perubahan sebelum pull; berhenti bila branch bergerak, pull mengubah apa pun di luar `florist-site`, atau schema Prisma/migrations berubah. Pemeriksaan diff bukan pengganti verifikasi kompatibilitas schema secara independen. Jangan reset checkout.

```bash
cd "$REPO"
git fetch --no-tags origin "$DEPLOY_BRANCH"
test "$(git rev-parse 'FETCH_HEAD^{commit}')" = "$DEPLOY_COMMIT"
git merge-base --is-ancestor HEAD "$DEPLOY_COMMIT"
test -z "$(git diff --name-only HEAD "$DEPLOY_COMMIT" -- . ':(exclude)florist-site')"
git diff --quiet HEAD "$DEPLOY_COMMIT" -- florist-site/prisma/schema.prisma florist-site/prisma/migrations
git pull --ff-only --no-tags origin "$DEPLOY_BRANCH"
test "$(git rev-parse HEAD)" = "$DEPLOY_COMMIT"
```

Pilih **satu** jalur build. Kedua jalur menghasilkan tag tepat `florist-runtime:1.1.0` dan `florist-ops:1.1.0`, tanpa secret atau koneksi database saat build. Periksa tag pada daemon yang tepat segera sebelum build atau load; jangan overwrite tag yang sudah dipakai. Cegah operasi Docker lain yang dapat membuat tag tersebut selama pemeriksaan sampai build/load selesai. Perintah berikut gagal tertutup jika daftar image tidak dapat dibaca atau salah satu tag sudah ada; jalankan pada VPS sebelum jalur A, atau pada Mac sebelum build jalur B dan kembali pada VPS sebelum `docker load`:

```bash
TAGS=$(docker image ls --format '{{.Repository}}:{{.Tag}}') || { echo 'Tidak dapat memeriksa image; berhenti' >&2; exit 1; }
while IFS= read -r TAG; do
  case "$TAG" in
    florist-runtime:1.1.0|florist-ops:1.1.0)
      echo 'Tag release sudah ada; berhenti dan investigasi' >&2
      exit 1 ;;
  esac
done <<< "$TAGS"
```

Pastikan daemon Docker tepercaya dan lokal; bila status daemon atau eksklusivitas tidak pasti, berhenti.

**A. Build VPS:** hanya bila operator membuktikan headroom CPU/RAM/disk memadai untuk build, backup, Docker daemon dan FlowFE, serta dukungan cgroup v2 yang benar-benar menegakkan limit. Contoh ambang awal bukan jaminan: minimal 1 GiB `MemAvailable` dan 5 GiB bebas masing-masing pada filesystem repo, scratch dan Docker; estimasi kebutuhan aktual harus lebih besar jika diperlukan. Jika headroom tidak aman, cgroup tidak dapat dibuktikan, build gagal/OOM, atau FlowFE terdampak: hentikan build, jangan cutover, gunakan jalur Mac setelah disetujui. BuildKit limit tidak membatasi daemon atau proses lain.

```bash
docker info --format '{{.CgroupVersion}}'
free -h
df -h "$REPO" "$BACKUP_WORK_DIR" "$(docker info --format '{{.DockerRootDir}}')"
# Lanjut hanya jika cgroup version 2 dan kapasitas disetujui.
BUILDER="florist-manual-$STAMP"
docker buildx inspect "$BUILDER" >/dev/null 2>&1 && echo 'Nama builder sudah dipakai; berhenti'
# Pastikan nama belum ada sebelum menjalankan perintah berikut.
printf '[worker.oci]\n  max-parallelism = 1\n' > "$SNAPSHOT/buildkitd.toml"
docker buildx create --name "$BUILDER" --driver docker-container --driver-opt memory=1536m --driver-opt cpu-period=100000 --driver-opt cpu-quota=100000 --buildkitd-config "$SNAPSHOT/buildkitd.toml"
docker buildx inspect --bootstrap "$BUILDER"
BC="buildx_buildkit_${BUILDER}0"
docker inspect --format '{{.HostConfig.Memory}} {{.HostConfig.CpuPeriod}} {{.HostConfig.CpuQuota}} {{.State.Running}}' "$BC"
docker exec "$BC" cat /etc/buildkit/buildkitd.toml
PID=$(docker inspect --format '{{.State.Pid}}' "$BC")
CG=$(awk -F: '$1 == "0" {print $3}' "/proc/$PID/cgroup")
cat "/sys/fs/cgroup${CG}/memory.max" "/sys/fs/cgroup${CG}/cpu.max"
```

Lanjut hanya jika inspect menunjukkan `1610612736 100000 100000 true`, config aktif memiliki `[worker.oci] max-parallelism = 1`, dan file cgroup host yang tepat menunjukkan `1610612736` serta `100000 100000`. Path cgroup harus benar untuk PID builder; jika tidak dapat dibaca atau berbeda, berhenti. Pantau host dan FlowFE selama dua build berurutan:

```bash
docker buildx build --builder "$BUILDER" --platform linux/amd64 --load --target runtime -t florist-runtime:1.1.0 "$REPO/florist-site"
docker buildx build --builder "$BUILDER" --platform linux/amd64 --load --target ops -t florist-ops:1.1.0 "$REPO/florist-site"
docker buildx rm "$BUILDER"
```

Jika build terhenti/gagal, hapus hanya builder sementara bernama di atas setelah investigasi; jangan prune cache/image bersama. Jika cleanup gagal, eskalasi.

**B. Build Mac AMD64 dan transfer:** pada Mac builder tepercaya, checkout origin/branch/commit yang sama, bersih, dan verifikasi `git rev-parse HEAD` sama dengan `DEPLOY_COMMIT` yang disetujui. Pastikan buildx mendukung `linux/amd64` (misalnya Colima yang sudah disetujui), kapasitas cukup dan kedua tag belum digunakan. Dari `florist-site` checkout tersebut:

```bash
docker buildx build --platform linux/amd64 --load --target runtime -t florist-runtime:1.1.0 .
docker buildx build --platform linux/amd64 --load --target ops -t florist-ops:1.1.0 .
docker image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' florist-runtime:1.1.0 florist-ops:1.1.0
docker save -o florist-1.1.0-amd64.tar florist-runtime:1.1.0 florist-ops:1.1.0
shasum -a 256 florist-1.1.0-amd64.tar
```

Kedua hasil inspect harus `linux/amd64`; catat kedua ID image dan hash tar dalam catatan autentik terpisah. Transfer tar melalui kanal aman yang disetujui ke path absolut privat VPS, dan sampaikan hash/ID melalui kanal tepercaya terpisah. Pada VPS, **sebelum load**, jalankan kembali pemeriksaan no-overwrite di atas pada daemon VPS dan cocokkan hash dengan catatan:

```bash
sha256sum '<path-absolut>/florist-1.1.0-amd64.tar'
# Bandingkan hash secara manual; berhenti jika berbeda.
docker load -i '<path-absolut>/florist-1.1.0-amd64.tar'
docker image inspect --format '{{.Os}}/{{.Architecture}} {{.Id}}' florist-runtime:1.1.0 florist-ops:1.1.0
```

Bandingkan platform dan kedua ID dengan catatan Mac; mismatch berarti berhenti. Kedua jalur: catat ID image baru dan pertahankan image v1.0.0; jangan prune atau mengganti image service lain.

### Cutover, health dan rollback

Pastikan backup/restore dan config snapshot lulus, penulis tetap diblokir, identitas/schema masih sesuai, app v1.0.0 dan mount tidak berubah, serta scheduler cleanup dan service-nya berhenti; catat status semula. Gunakan Compose release baru secara eksplisit dan validasi tanpa mencetak konfigurasi:

```bash
export FLORIST_IMAGE=florist-runtime:1.1.0 FLORIST_OPS_IMAGE=florist-ops:1.1.0
cd "$REPO/florist-site"
systemctl stop "$FLORIST_CLEANUP_TIMER"
systemctl stop "$FLORIST_CLEANUP_SERVICE"
docker compose --env-file /dev/null -p florist-cms --project-directory "$PWD" -f compose.yaml -f compose.production.yaml config --quiet
docker compose --env-file /dev/null -p florist-cms --project-directory "$PWD" -f compose.yaml -f compose.production.yaml stop florist
docker compose --env-file /dev/null -p florist-cms --project-directory "$PWD" -f compose.yaml -f compose.production.yaml up -d --no-deps --no-build --force-recreate florist
```

Jangan gunakan `down`, `-v`, `prune`, migrasi, service lain, atau restore DB produksi. Periksa tepat satu container florist, tunggu Docker health `healthy`, lalu lakukan pemeriksaan read-only:

```bash
docker compose --env-file /dev/null -p florist-cms --project-directory "$PWD" -f compose.yaml -f compose.production.yaml ps
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/api/health/live"
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/api/health/ready"
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/" >/dev/null
```

Periksa halaman/media dan route secara read-only serta kesehatan FlowFE tanpa mengubahnya. Jika gagal, rollback menggunakan snapshot berikut. Jika sehat, operator harus secara aman menyimpan tag dan settings yang telah ditinjau pada `/opt/florist/config/compose.env` serta konfigurasi scheduler permanen yang disetujui, termasuk image ops baru, lalu pastikan scheduler benar-benar menggunakan nilai tersebut. File tersebut **tidak** dimuat otomatis oleh perintah Compose dalam prosedur ini: `--env-file /dev/null` menonaktifkan pembacaan env-file default dan nilai diambil dari shell yang diekspor. Ekspor shell ini juga tidak mengubah environment systemd/scheduler. Jangan mencetak file atau secret. Hanya setelah acceptance selesai dan konfigurasi permanen diverifikasi, buka kembali writer dan mulai timer jika sebelumnya aktif. Jangan uji upload atau cleanup pada produksi.

Untuk rollback, hentikan writer dan scheduler florist; hanya jika schema tetap terbukti kompatibel dan image v1.0.0 serta config snapshot tervalidasi, ambil ciphertext config dari `CONFIG_REMOTE`, cocokkan `CONFIG_HASH` terhadap catatan terpisah dan dekripsi ke direktori kosong di scratch terenkripsi. Gunakan prosedur **Rollback manual ke v1.0.0** di bawah: arsip manual ini menyediakan `release.txt`, `settings.env`, `runtime.env` dan kedua file Compose yang diperlukan. Validasi Docker health, live, ready, halaman dan media secara read-only. Jika image/config/schema tidak terbukti atau rollback gagal, biarkan florist dan scheduler offline dan eskalasi; jangan restore produksi. Pertahankan snapshot, image lama dan backup. Git tetap pada commit baru.

## Referensi deploy otomatis v1.1.0 — belum teruji, bukan untuk rilis pertama

`ops/deploy.sh` belum diuji end-to-end dan **jangan dijalankan untuk rilis pertama v1.1.0**. Uraian berikut dipertahankan hanya sebagai referensi untuk pengujian terisolasi dan evaluasi rilis berikutnya. Script ini hanya untuk instalasi Compose `florist-cms` yang sudah berjalan, bukan provisioning awal. Script yang dijalankan harus sudah tersedia dan dipercaya pada checkout existing; jangan menambahkan file tak terlacak untuk mem-bypass pemeriksaan Git.

Sebelum menjalankan, operator wajib memastikan konfigurasi Compose dan env pada checkout benar-benar sama dengan container aktif, image lama tersedia lokal, port/network/media benar, dan identitas host, server, DB `florist` dan role `florist_app` telah diverifikasi secara independen. Nilai `PGHOST`/`PGPORT` harus menunjuk server yang sama dengan `DATABASE_URL` di env runtime; script membandingkan identitas database, role, alamat dan port yang dilihat kedua koneksi, tetapi tidak menggantikan verifikasi target independen. Gunakan `.pgpass` mode `0600` atau secret manager untuk autentikasi PostgreSQL; jangan gunakan `PGPASSWORD`, yang dihapus script. Atur TLS PostgreSQL sesuai kebijakan. Operator harus menghentikan/menonaktifkan scheduler backup lain dan mencegah deploy, job ops, writer DB/media dan perubahan konfigurasi lain selama seluruh proses; lock deploy hanya mengunci pemanggilan script ini yang menggunakan scratch yang sama. Backup harian memiliki lock terpisah. Pastikan ada salinan off-site, bukti restore fixture, kapasitas serta rencana pemulihan sebelum melanjutkan.

Sebelum persetujuan, administrator harus secara independen memverifikasi bahwa schema database existing kompatibel dengan v1.1.0 **dan** release rollback v1.0.0. Pemeriksaan identitas DB dan endpoint health pada script tidak membuktikan kompatibilitas schema. Jika kompatibilitas tidak dapat dibuktikan, berhenti; jangan menjalankan migrasi atau mengubah database produksi sebagai bagian rilis ini.

Host harus Linux AMD64, dengan Bash, Git, Docker Compose plugin dan buildx, systemd, flock, PostgreSQL client (`psql`, `pg_dump`), curl, GNU coreutils/tar, age dan rclone; daemon Docker harus lokal. Host dan builder yang lebih kecil mungkin tidak aman walaupun lolos ambang minimum script. Script menolak kurang dari 1 GiB `MemAvailable` atau kurang dari 5 GiB bebas pada masing-masing filesystem checkout, scratch dan Docker; ini bukan estimasi kebutuhan backup/media/build dan bukan bukti tidak mengganggu FlowFE. Sediakan scratch terenkripsi, privat, dimiliki operator mode `0700`, dan ruang lebih besar dari dump + media + image build. Env runtime adalah file absolut di luar repo, bukan symlink, dimiliki operator mode `0600`; media juga direktori absolut florist khusus di luar repo. Kunci age restore disimpan terpisah dari host. Docker daemon dan pengguna berhak tetap dapat membaca environment.

Deploy membuat builder BuildKit `docker-container` sementara dengan nama unik, batas memori 1536 MiB dan CPU 1 core (quota 100000/period 100000), serta `worker.oci.max-parallelism = 1`. Script melakukan bootstrap dan memeriksa limit container serta konfigurasi parallelism sebelum build, memakai builder itu secara eksplisit, dan menghapus builder tersebut pada exit; builder default dan cache builder lain tidak diubah atau di-prune. Docker/host harus mendukung penegakan cgroup limit; verifikasi dukungan tersebut dan headroom sesungguhnya sebelum deployment. Batas BuildKit tidak membatasi Docker daemon atau proses host lain dan tidak menjamin host kecil aman. Jika cleanup builder gagal atau host mati/SIGKILL, investigasi dan hapus hanya builder bernama `florist-deploy-...` yang dicatat alert setelah memastikan kepemilikannya.

Di shell operator tepercaya tanpa `set -x`, setelah nilai dan persetujuan ditentukan:
```bash
export DEPLOY_REPO_URL='<URL-origin-tepat-yang-disetujui>'
export DEPLOY_BRANCH='<branch-yang-disetujui>'
export DEPLOY_COMMIT='<SHA-1-commit-penuh-40-karakter>'
export FLORIST_OPS_IMAGE='<image-ops-existing>'
export FLORIST_ENV_FILE='<path-absolut-env-runtime-mode-600>'
export FLORIST_MEDIA_HOST_DIR='<path-absolut-media-existing>'
export FLORIST_DB_NETWORK='<network-db-existing-yang-disetujui>'
export FLORIST_PORT=3001
export PGHOST='<host-db-florist-terverifikasi>' PGPORT=5432 PGDATABASE=florist PGUSER=florist_app
export FLORIST_CLEANUP_TIMER='<unit-florist>.timer'
export FLORIST_CLEANUP_SERVICE='<unit-florist>.service'
export BACKUP_WORK_DIR='<direktori-scratch-terenkripsi-mode-700>'
export BACKUP_REMOTE='<rclone-remote>:<prefix-khusus-florist>'
export AGE_RECIPIENT='<age-public-recipient>'
# Catat apakah timer aktif; cegah scheduler lain menghidupkannya kembali.
systemctl is-active "$FLORIST_CLEANUP_TIMER" || true
systemctl stop "$FLORIST_CLEANUP_TIMER"
systemctl stop "$FLORIST_CLEANUP_SERVICE"
# Hanya setelah kompatibilitas schema existing dengan kedua release diverifikasi:
export DEPLOY_APPROVED=yes DEPLOY_SCHEMA_COMPATIBLE=yes DEPLOY_ROLLBACK_COMPATIBLE=yes
cd '<checkout>/florist-site'
ops/deploy.sh
unset DEPLOY_APPROVED DEPLOY_SCHEMA_COMPATIBLE DEPLOY_ROLLBACK_COMPATIBLE
```
Tidak ada secret dalam nilai contoh di atas. Gunakan kanal privat untuk secret; jangan mencetak `docker compose config`, env, inspect, database URL, atau output konfigurasi yang didekripsi. Simpan log backup dan checksum secara aman. `DEPLOY_COMMIT` harus tepat sama dengan tip branch remote, checkout bersih, pull fast-forward saja dan tidak boleh mengubah file di luar `florist-site`; fetch dapat gagal bila branch bergerak. Script tidak me-reset checkout bila tahap berikutnya gagal. Tag image unik mencakup commit dan token acak; kedua image dibangun lokal tanpa kredensial database pada build. Compose divalidasi tanpa mencetak konfigurasi. Script menyimpan config/container inspect terenkripsi dengan checksum dan mengunggah serta membaca ulang ciphertext off-site, lalu menjalankan `docker-backup.sh` untuk pasangan DB/media. Catat kedua identitas backup; config dan data adalah dua arsip terpisah. Snapshot config juga menyimpan metadata sensitif, termasuk environment container. Plaintext sementara ada pada scratch terenkripsi dan dihapus saat exit normal; crash keras/SIGKILL dapat meninggalkannya, sehingga operator wajib memeriksa scratch secara aman. Jangan hapus backup valid terakhir.

Script mensyaratkan timer dan service cleanup sudah berhenti, kemudian menghentikan dan hanya merecreate service `florist` (`--no-deps`, tanpa `down`, prune, volume atau service lain). Script tidak menjalankan migrasi atau restore database. Ia menunggu Docker healthy, endpoint live/ready dan respons `/`. Timer tetap berhenti: catat tag image runtime dan ops yang dicetak, perbarui konfigurasi Compose/scheduler permanen yang disetujui agar memakai kedua tag baru, lakukan acceptance yang disetujui tanpa mengubah data produksi, lalu mulai timer hanya jika sebelumnya aktif. Export di dalam script tidak mengubah shell pemanggil atau konfigurasi systemd. Ini bukan pengujian routing publik, backup restore, atau kesehatan service lain. Jika cutover/health gagal, script mencoba image dan Compose lama berdasarkan sertifikasi kompatibilitas di atas; bila rollback tidak sehat florist dan timer dibiarkan berhenti. Setelah rollback otomatis, pulihkan konfigurasi Compose/env permanen lama dari backup sebelum menjalankan Compose lagi. Rollback otomatis tidak memulihkan DB atau media. Sinyal keras, host mati atau kegagalan Docker/systemd tetap memerlukan intervensi operator.

### Rollback manual ke v1.0.0

Ini berlaku hanya bila metadata release dan digest image yang dicatat memang membuktikan release aktif sebelumnya v1.0.0, image lama masih tersedia, dan operator telah memverifikasi kompatibilitas schema. Hentikan scheduler dan writer florist; jangan sentuh FlowFE. Jika kompatibilitas schema tidak terbukti, biarkan florist offline dan eskalasi; jangan memulihkan atau mengubah database produksi dalam rilis ini. Tidak ada restore database otomatis dalam script ini.

Pada scratch terenkripsi privat, ambil arsip config off-site yang dicatat prosedur manual atau script, cocokkan SHA-256 dengan catatan tepercaya terpisah, lalu dekripsi dengan identity yang disimpan terpisah. Ekstrak hanya arsip tepercaya yang telah diverifikasi. Contoh Bash:
```bash
umask 077
mkdir '<direktori-rollback-kosong-mode-700>'
cd '<direktori-rollback-kosong-mode-700>'
age -d -i '<identity-restore>' -o config.tar '<arsip-config-terverifikasi>.tar.age'
tar -xf config.tar
mapfile -t release < release.txt
# Verifikasi release[0] adalah commit v1.0.0 yang disetujui dan kedua ID cocok dengan catatan tepercaya:
docker image inspect "${release[1]}" "${release[2]}" >/dev/null
source ./settings.env
export FLORIST_IMAGE="${release[1]}" FLORIST_OPS_IMAGE="${release[2]}"
export FLORIST_ENV_FILE="$PWD/runtime.env"
docker compose --env-file /dev/null -p florist-cms --project-directory "$PWD" -f compose.yaml -f compose.production.yaml config --quiet
docker compose --env-file /dev/null -p florist-cms --project-directory "$PWD" -f compose.yaml -f compose.production.yaml up -d --no-deps --no-build --force-recreate florist
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/api/health/live"
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/api/health/ready"
curl --fail --silent --show-error "http://127.0.0.1:${FLORIST_PORT}/" >/dev/null
```
Periksa juga Docker health, media existing secara read-only, route dan service lain; uji upload hanya pada fixture terisolasi. Hanya setelah sehat mulai kembali timer cleanup yang sebelumnya aktif sesuai persetujuan operator. Pertahankan env rollback pada path terenkripsi aman untuk operasi Compose berikutnya, atau pasang kembali pada path env permanen yang disetujui dan gunakan path itu untuk operasi berikutnya. Hapus `config.tar` dan plaintext lain yang tidak diperlukan secara aman sesuai kebijakan. Jika image, identitas atau health gagal, hentikan florist dan eskalasi. Checkout Git tetap pada commit baru; jangan gunakan reset untuk memaksa rollback.

### Uji terisolasi script deploy

Untuk uji end-to-end, gunakan VM Linux disposable dengan Docker daemon, systemd, jaringan dan filesystem sendiri, sepenuhnya terpisah dari produksi dan daemon developer bersama. Nama project tetap `florist-cms`, DB `florist`, role `florist_app`, dan unit mengandung `florist` karena backup existing mengharuskannya; **jangan** mencoba uji pada daemon yang memiliki project produksi bernama sama. VM memerlukan tool dan headroom di atas, database fixture PostgreSQL terisolasi, satu container florist existing yang sehat dan image ops lama, media dan env fixture, unit cleanup fixture loaded tetapi dihentikan, `.pgpass` fixture, origin Git dan branch fixture bersih, serta age recipient dan remote rclone fixture yang dapat dibuang. Jalankan perintah yang sama dengan path, URL, network dan credential fixture saja, ketiga persetujuan `yes`, dan commit fixture yang disetujui; jangan menggunakan data atau endpoint produksi. Pengujian macOS/Colima dari shell host tidak menjalankan systemd Linux yang dibutuhkan script; VM terpisah atau lingkungan Linux ekuivalen diperlukan. Uji kegagalan build, backup, health dan rollback hanya pada fixture ini, dan verifikasi tidak ada writer lain. Tidak ada mode bypass cek untuk uji produksi.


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

## 3. Verifikasi database existing

Administrator PostgreSQL berwenang memverifikasi secara read-only identitas host, database existing `florist`, role `florist_app`, hak efektif dan kompatibilitas schema dengan kedua release. Jika database atau role tidak ada, atau isolasi maupun kompatibilitas tidak dapat dibuktikan, berhenti. Jangan membuat database atau role, mengubah grants, menjalankan migrasi, atau mengubah server produksi untuk rilis ini.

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

Untuk deploy otomatis instalasi existing, gunakan `ops/deploy.sh` di atas: script membangun runtime dan ops secara berurutan pada builder sementara yang dibatasi. Untuk build manual di builder terpisah yang disetujui, operator harus menerapkan dan memverifikasi batas resource setara dan memakai `--builder <nama-builder-khusus>` pada kedua perintah; jangan menjalankan build tidak dibatasi pada VPS shared. Tidak perlu secret atau koneksi database saat build.
Build runtime tidak memerlukan `DATABASE_URL`, database fixture atau secret database. Jangan berikan kredensial produksi ke builder. Transfer image tepercaya, catat digest dan audit dependency/base image. Halaman utama dihasilkan saat request menggunakan database runtime; verifikasi readiness dan request halaman sebelum membuka traffic, serta pastikan cache `.next` dapat ditulis oleh container.

**Output diharapkan:** dua image AMD64 berhasil dibuat. **Acceptance:** digest tercatat dan image bebas rahasia/data produksi. **Risiko:** build dapat memerlukan lebih dari 1 GiB tambahan meskipun worker dibatasi; ukur kapasitas host. **Rollback:** buang hanya image release florist yang jelas milik sendiri; pertahankan release aktif.

### Backup florist pra-deploy

**Perintah:** untuk instalasi florist existing, siapkan environment dan jalankan job pada lampiran backup sebelum cutover:
```sh
ops/docker-backup.sh
```
Simpan release dan route sebelumnya dengan prosedur pemiliknya. Deploy ini tidak mendukung instalasi pertama.

**Output diharapkan:** identitas backup, checksum ciphertext dan bukti verifikasi. **Acceptance:** backup pra-deploy off-site tersedia dan prosedur restore pernah diuji pada fixture. **Risiko:** snapshot saat writer aktif tidak konsisten. **Rollback:** bila backup gagal, pulihkan service florist yang dihentikan, investigasi dan jangan deploy.

## 7. Verifikasi target dan schema

**Perintah:** melalui koneksi yang sama dengan `DATABASE_URL`, tanpa menampilkan URL/password, jalankan pada klien yang disetujui administrator:
```sql
SELECT current_database(), current_user, inet_server_addr(), inet_server_port();
```
Hasil harus cocok dengan `florist`, `florist_app`, host dan port inventaris. Administrator secara independen memverifikasi schema existing terhadap kedua release tanpa mengubah database. Jika identitas atau kompatibilitas tidak terbukti, berhenti. Jangan menjalankan `db:deploy` atau migrasi schema produksi untuk rilis ini.

### Akun admin existing

Gunakan akun admin existing yang disetujui untuk pemeriksaan read-only. Jangan melakukan bootstrap akun atau mengubah database produksi sebagai bagian dari rilis ini.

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
```
Pada fixture terisolasi saja, uji login, kategori/produk draft, preview privat, publish, upload dan gambar, edit draft, unpublish, profil dan landing; cek mobile/desktop, keyboard, dan akses anonim. Uji indikator perubahan belum tersimpan dan unggahan sebelum penyimpanan/publikasi. Pada produksi, batasi acceptance pada pemeriksaan read-only yang disetujui; jangan menjalankan cleanup manual atau alur yang menulis data. Scheduler cleanup existing hanya dikembalikan sesuai persetujuan operator setelah acceptance.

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
Hentikan scheduler cleanup florist dan tunggu job aktif. Jika schema terbukti kompatibel, kembalikan image dan route florist ke release terdokumentasi, mulai satu instance dan validasi. Jika kompatibilitas tidak terbukti atau validasi gagal, pertahankan florist offline dan eskalasi; jangan memulihkan atau mengubah database produksi dalam rilis ini. Restore fixture tetap terisolasi dari produksi.

**Output diharapkan:** release sehat, halaman/media cocok, route lain tetap sehat. **Acceptance:** schema kompatibel dan waktu pemulihan dicatat. **Risiko:** downgrade spekulatif atau target salah merusak data; target RTO satu jam bukan jaminan. **Rollback:** jika validasi gagal, pertahankan florist offline dan backup utuh, eskalasi; jangan memulihkan database produksi.

## Keterbatasan verifikasi

Pengukuran lokal sebelumnya dilakukan terhadap build/release terdahulu dan tidak membuktikan perilaku atau ukuran image v1.1.0. Script deploy dan rollback harus diuji pada fixture terisolasi sebelum produksi; pencatatan di sini bukan bukti deploy produksi.

Backup `ops/docker-backup.sh` yang bergantung pada systemd, enkripsi age, rclone off-site, retensi dan alert belum diuji end-to-end di Docker. Docker, jaringan PostgreSQL bersama, Nginx, TLS, permission volume, k6, backup FlowFE dan kapasitas pada VPS target juga belum diverifikasi. Operator wajib menjalankan acceptance pada fixture/host yang sesuai sebelum produksi. Estimasi awal, bukan pengukuran VPS: Next idle 150–350 MiB, build tambahan 0,5–1 GiB, PostgreSQL 20–80 MiB bergantung workload, dan disk aplikasi di luar DB/media/backup. Ukur aktual dan tunda bila headroom tidak aman.
