// ============================================================================
// RINGKASAN PERUBAHAN (baca ini dulu sebelum menelusuri kode di bawah)
// ============================================================================
// == VERSI SEBELUMNYA (MASTER_SISWA + NILAI berbasis No Induk) ==
// 🆕 BARU     : getSiswa, simpanNilai, cariIdentitasSiswa, ambilSiswaPerKelas,
//               ambilPetaNilai, ambilSemuaNilai, upsertNilai, upsertAbsensi,
//               ambilPetaAbsensi
// 🆕 DIUBAH   : getDataGuruAdmin, getSiswaWaliKelas, simpanDatabaseWaliKelas,
//               backendSimpanAbsensiWaliKelas, getDaftarSiswaPerKelas,
//               ambilDaftarSiswaPerKelas, hitungPeringkatKelas, getPeringkatKelas,
//               doGet (digabung, dulu ada 2 fungsi doGet — bug lama, sekarang 1 saja)
// ❌ DIHAPUS  : pastikanKolomWaliKelas, 1 duplikat fungsi getUrlAplikasiWeb
//
// == VERSI INI (CP hemat baris + arsip semester + optimasi baca) ==
// 🆕 BARU     : cariCapaianUmum, upsertCapaianUmum (sheet CP_MAPEL baru — CP
//               kini 1 baris per kelompok kelas, bukan 1 baris per siswa),
//               arsipkanSemester (tombol admin, pindahkan NILAI/ABSENSI lama
//               ke NILAI_ARSIP/ABSENSI_ARSIP), bersihkanCapaianLamaDariNilai
//               (jalankan manual 1x untuk hapus baris CP lama yg sudah kadung
//               ada di NILAI dari sebelum sheet CP_MAPEL ini dibuat)
// 🆕 DIUBAH   : simpanCapaianUmum (upsert 1 baris ke CP_MAPEL, bukan broadcast
//               ke NILAI per siswa), getSiswa (CP dari CP_MAPEL),
//               getStructureRaporSiswa (CP dari CP_MAPEL; terima parameter
//               opsional semuaNilaiCache), ambilSemuaNilai & ambilPetaAbsensi
//               (sekarang gabung sheet aktif + arsip), downloadPdfMassalSatuKelas
//               (baca NILAI sekali di awal, dipakai ulang utk semua siswa —
//               dulu baca ulang per siswa, lambat kalau siswa/baris banyak)
// 🆕 DIPERBAIKI: upsertNilai & upsertAbsensi dibungkus LockService — mencegah
//               race condition saat TP1/TP2/TP3/NR disimpan hampir bersamaan
//               dari FormNilai.html (penyebab nilai kadang tertimpa/hilang)
//               simpanCapaianUmum — pencocokan guru/mapel/kelas sekarang pecah
//               dulu per "|" (kelompok per mapel) baru per "," di dalamnya,
//               supaya guru yang mengampu >1 mapel tidak salah sasaran kelas
//
// == FASE 2 — JEJAK AUDIT (siapa mengubah, bukan cuma kapan) ==
// 🆕 DIUBAH   : upsertNilai, upsertAbsensi, upsertCapaianUmum (tambah param
//               diubahOleh + kolom baru "Diubah Oleh"), simpanNilai,
//               simpanCapaianUmum, backendSimpanAbsensiWaliKelas (terima &
//               teruskan diubahOleh dari FormNilai.html)
// ⚠️ PENTING  : sheet NILAI/ABSENSI/CP_MAPEL yang SUDAH ADA perlu ditambah
//               header "Diubah Oleh" MANUAL di kolom kosong berikutnya:
//               NILAI → kolom H1, ABSENSI → kolom I1, CP_MAPEL → kolom G1
//               (baris data lama biarkan kosong di kolom itu, aman)
//
// TIDAK BERUBAH SAMA SEKALI: checkLogin, loadFormNilai, loadAdmin, loadLogin,
//               getUserData, getUserDataByRow, addUser, editUser, deleteUser,
//               getGrafikGuruPerKelas, JALANKAN_HALAMAN_CETAK, ambilVariabelSetting,
//               ambilPredikatNilai, hitungKenaikanKelas
//
// SHEET YANG WAJIB ADA (dibuat manual, pakai IMPORTRANGE):
//   - MASTER_SISWA   (identitas siswa aktif, dari DATA AKTIF)
//   - ARSIP_SISWA    (identitas semua siswa termasuk mutasi/lulus, dari DATABASE)
// SHEET YANG DIBUAT OTOMATIS OLEH SCRIPT (tidak perlu bikin manual):
//   - NILAI          (nilai TP/NR semester berjalan, format panjang, kunci No Induk)
//   - ABSENSI        (absensi wali kelas semester berjalan, kunci No Induk)
//   - CP_MAPEL       (capaian umum, 1 baris per kelompok kelas per mapel)
//   - NILAI_ARSIP    (dibuat otomatis saat pertama kali arsipkanSemester() dipanggil)
//   - ABSENSI_ARSIP  (dibuat otomatis saat pertama kali arsipkanSemester() dipanggil)
// ============================================================================

const SHEET_GURU          = "Guru_Mapel";
const SHEET_MASTER        = "MASTER_SISWA";
const SHEET_NILAI         = "NILAI";
const SHEET_ARSIP         = "ARSIP_SISWA";
const SHEET_ABSENSI       = "ABSENSI";
const SHEET_CP            = "CP_MAPEL";        // 🆕 CP disimpan 1 baris per kelompok kelas
const SHEET_NILAI_ARSIP   = "NILAI_ARSIP";     // 🆕 arsip nilai semester lama
const SHEET_ABSENSI_ARSIP = "ABSENSI_ARSIP";   // 🆕 arsip absensi semester lama
const SHEET_PERINGKAT_ARSIP = "PERINGKAT_ARSIP"; // 🆕 snapshot peringkat permanen per semester
const SHEET_NILAI_HARIAN = "NILAI_HARIAN"; // 🆕 sheet terpisah khusus nilai harian (formatif)
const SHEET_STATUS_SUSULAN = "STATUS_UJIAN_SUSULAN"; // 🆕 catatan siswa tidak ikut ujian + tenggat susulan

// ============================================================================
// ROUTING HALAMAN WEB APP
// ============================================================================

// 🆕 DIUBAH — digabung dari 2 fungsi doGet yang dulu terpisah (yang kedua
// menimpa yang pertama sehingga menu Admin sempat tidak bisa diakses)
function doGet(e) {
  if (e.parameter.page === 'cetak') {
    const template = HtmlService.createTemplateFromFile("TemplateRapor");
    template.kelasSiswa = e.parameter.kelas || "";
    template.noInduk = e.parameter.nis || "";
    template.semesterPilih = e.parameter.semester || "";
    template.tahunPilih = e.parameter.tahun || "";
    return template.evaluate()
        .setTitle("Lembar Cetak Rapor")
        .addMetaTag('viewport', 'width=device-width, initial-scale=1')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  if (e.parameter.admin === "true") {
    return HtmlService.createHtmlOutputFromFile("Admin").setTitle("Admin Dashboard");
  }
  return HtmlService.createHtmlOutputFromFile("Login").setTitle("Form Input Nilai");
}

// Letakkan ini di Code.gs untuk melayani pembukaan halaman cetak rapor
// (tidak diubah — helper lama, tetap dipertahankan meski jarang dipakai langsung)
function JALANKAN_HALAMAN_CETAK(kelas, nis) {
  const template = HtmlService.createTemplateFromFile("TemplateRapor");
  return template.evaluate()
      .setTitle("Cetak Rapor - " + nis)
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Fungsi pembantu untuk membuat link halaman cetak rapor dinamis (tidak diubah)
function getUrlAplikasiWeb() {
  return ScriptApp.getService().getUrl();
}
function ambilUrlResmiAplikasi() {
  return ScriptApp.getService().getUrl();
}

// ============================================================================
// LOGIN & LOADER HALAMAN (tidak diubah sama sekali)
// ============================================================================

function checkLogin(username, password) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_GURU);
  const data = sheet.getDataRange().getValues();

  const header = data[0];
  const idxUsername = header.indexOf("Username");
  const idxPassword = header.indexOf("Password");
  const idxNama     = header.indexOf("Nama Guru");
  const idxMapel    = header.indexOf("Mata Pelajaran");
  const idxKelas    = header.indexOf("Kelas Yang Diampu");
  const idxRole     = header.indexOf("Role");
  const idxWali     = header.indexOf("Wali Kelas Di");

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idxUsername]).trim() === String(username).trim() &&
        String(data[i][idxPassword]).trim() === String(password).trim()) {

      let rawKelas = data[i][idxKelas] ? String(data[i][idxKelas]).trim() : "";
      let rawRoles = data[i][idxRole] ? String(data[i][idxRole]).trim() : "Guru";
      let waliKelasRaw = data[i][idxWali] ? String(data[i][idxWali]).trim() : "";

      let waliKelasDiSini = waliKelasRaw.replace(/[\[\]\"]/g, "").trim();
      let rolesArray = rawRoles.split(",").map(r => r.trim());

      return {
        success: true,
        nama: data[i][idxNama],
        role: rawRoles,
        mapel: data[i][idxMapel] ? String(data[i][idxMapel]).trim() : "",
        kelas: rawKelas,
        roles: rolesArray,
        waliKelasDi: waliKelasDiSini
      };
    }
  }

  return { success: false, message: "Username atau Password Salah!" };
}

function loadFormNilai() {
  return HtmlService.createHtmlOutputFromFile("FormNilai").getContent();
}
function loadAdmin() {
  return HtmlService.createHtmlOutputFromFile("Admin").getContent();
}
function loadLogin() {
  return HtmlService.createHtmlOutputFromFile("Login").getContent();
}

// ============================================================================
// 🆕 BARU — HELPER INTI: baca MASTER_SISWA / NILAI / ABSENSI
// Semua fungsi lain di bawah bergantung pada helper-helper ini.
// ============================================================================

// Ambil daftar siswa 1 kelas dari MASTER_SISWA (menggantikan getSheetByName(kelas))
function ambilSiswaPerKelas(kelas) {
  const ss = SpreadsheetApp.getActive();
  const sheetMaster = ss.getSheetByName(SHEET_MASTER);
  if (!sheetMaster) return [];

  const data = sheetMaster.getDataRange().getValues();
  const header = data[0]; // NO, NAMA, KELAS, NO INDUK, NISN, NAMA AYAH
  const idxNo      = header.indexOf("NO");
  const idxNama    = header.indexOf("NAMA");
  const idxKelas   = header.indexOf("KELAS");
  const idxNoInduk = header.indexOf("NO INDUK");
  const idxNisn    = header.indexOf("NISN");
  const idxAyah    = header.indexOf("NAMA AYAH");

  return data.slice(1)
    .filter(r => r[idxNama] && String(r[idxKelas]).trim().toLowerCase() === String(kelas).trim().toLowerCase())
    .map(r => ({
      no: r[idxNo],
      nama: r[idxNama],
      kelas: r[idxKelas],
      noInduk: String(r[idxNoInduk]).trim(),
      nisn: r[idxNisn],
      namaAyah: r[idxAyah]
    }))
    // 🆕 BARU — urutkan abjad nama (A-Z), sama seperti pola absen guru yang
    // sudah dipakai sekolah. Berlaku otomatis di semua tempat yang memanggil
    // fungsi ini: Input Nilai, Wali Kelas, Peringkat, Legger, cetak massal, dst.
    .sort((a, b) => String(a.nama).localeCompare(String(b.nama), 'id', { sensitivity: 'base' }));
}

// Cari identitas 1 siswa: coba MASTER_SISWA (aktif) dulu, fallback ARSIP_SISWA (mutasi/lulus)
function cariIdentitasSiswa(noInduk) {
  const ss = SpreadsheetApp.getActive();
  const targetNoInduk = String(noInduk).trim();

  const sheetMaster = ss.getSheetByName(SHEET_MASTER);
  if (sheetMaster) {
    const data = sheetMaster.getDataRange().getValues();
    const header = data[0];
    const idxNoInduk = header.indexOf("NO INDUK");
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idxNoInduk]).trim() === targetNoInduk) {
        return { ditemukan: true, sumber: "aktif", header: header, row: data[i] };
      }
    }
  }

  const sheetArsip = ss.getSheetByName(SHEET_ARSIP);
  if (sheetArsip) {
    const data = sheetArsip.getDataRange().getValues();
    const header = data[0];
    const idxNoInduk = header.indexOf("NO INDUK");
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][idxNoInduk]).trim() === targetNoInduk) {
        return { ditemukan: true, sumber: "arsip", header: header, row: data[i] };
      }
    }
  }

  return { ditemukan: false };
}

// Baca seluruh sheet NILAI (+ NILAI_ARSIP kalau ada) sekali jadi array object
// 🆕 DIUBAH — sekarang gabung NILAI (data aktif/berjalan) + NILAI_ARSIP (semester
// yang sudah diarsipkan lewat arsipkanSemester()), supaya cetak ulang rapor
// semester lama tetap bisa baca datanya walau sudah dipindah dari NILAI.
function ambilSemuaNilai() {
  const ss = SpreadsheetApp.getActive();
  let hasil = [];
  [SHEET_NILAI, SHEET_NILAI_ARSIP].forEach(namaSheet => {
    const sheet = ss.getSheetByName(namaSheet);
    if (sheet && sheet.getLastRow() > 1) {
      const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
      hasil = hasil.concat(rows.map(r => ({ noInduk: String(r[0]).trim(), mapel: r[1], jenis: r[2], semester: r[3], tahun: r[4], nilai: r[5] })));
    }
  });
  return hasil;
}

// Peta cepat "noInduk|jenis" -> nilai, untuk 1 mapel + semester/tahun tertentu
function ambilPetaNilai(mapel, semester, tahunAjaran) {
  const peta = {};
  ambilSemuaNilai().forEach(r => {
    if (String(r.mapel).trim() === String(mapel).trim() &&
        normalisasiSemester(r.semester) === normalisasiSemester(semester) &&
        String(r.tahun).trim() === String(tahunAjaran).trim()) {
      peta[r.noInduk + "|" + String(r.jenis).trim()] = r.nilai;
    }
  });
  return peta;
}

// Upsert (update kalau ada, tambah kalau belum ada) ke sheet NILAI
// 🆕 DIPERBAIKI: dibungkus LockService supaya aman kalau beberapa pemanggilan
// (TP1, TP2, TP3, NR) jalan hampir bersamaan dari FormNilai.html — mencegah
// 2 proses menulis di baris yang sama sehingga salah satu tertimpa.
// 🆕 DIUBAH — tambah parameter diubahOleh (nama guru yang menyimpan), disimpan
// di kolom ke-8 "Diubah Oleh". Sheet NILAI yang SUDAH ADA perlu ditambah header
// "Diubah Oleh" secara manual di kolom H1 (lihat catatan di ringkasan atas file).
function upsertNilai(entries, diubahOleh) {
  // entries: [{noInduk, mapel, jenis, nilai}]
  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // tunggu maks 30 detik giliran menulis
  try {
    const ss = SpreadsheetApp.getActive();
    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const pengubah = diubahOleh || "-";

    let sheetNilai = ss.getSheetByName(SHEET_NILAI);
    if (!sheetNilai) {
      sheetNilai = ss.insertSheet(SHEET_NILAI);
      sheetNilai.appendRow(["No Induk", "Mapel", "Jenis", "Semester", "Tahun Ajaran", "Nilai", "Terakhir Diubah", "Diubah Oleh"]);
    }

    const lastRow = sheetNilai.getLastRow();
    const petaBaris = {};
    if (lastRow > 1) {
      sheetNilai.getRange(2, 1, lastRow - 1, 5).getValues().forEach((row, i) => {
        petaBaris[row.map(String).join("|")] = i + 2;
      });
    }

    const now = new Date();
    const barisBaru = [];

    entries.forEach(entry => {
      const kunci = [entry.noInduk, entry.mapel, entry.jenis, semesterAktif, tahunAjaranAktif].join("|");
      if (petaBaris[kunci]) {
        const baris = petaBaris[kunci];
        sheetNilai.getRange(baris, 6).setValue(entry.nilai);
        sheetNilai.getRange(baris, 7).setValue(now);
        sheetNilai.getRange(baris, 8).setValue(pengubah);
      } else {
        barisBaru.push([entry.noInduk, entry.mapel, entry.jenis, semesterAktif, tahunAjaranAktif, entry.nilai, now, pengubah]);
      }
    });

    if (barisBaru.length > 0) {
      sheetNilai.getRange(sheetNilai.getLastRow() + 1, 1, barisBaru.length, 8).setValues(barisBaru);
    }

    return { semester: semesterAktif, tahun: tahunAjaranAktif };
  } finally {
    lock.releaseLock();
  }
}

// Peta absensi "noInduk" -> {sakit, izin, alpa, catatan}, untuk semester/tahun tertentu
// 🆕 DIUBAH — gabung ABSENSI (aktif) + ABSENSI_ARSIP (arsip), sama seperti ambilSemuaNilai
function ambilPetaAbsensi(semester, tahunAjaran) {
  const ss = SpreadsheetApp.getActive();
  const peta = {};
  [SHEET_ABSENSI, SHEET_ABSENSI_ARSIP].forEach(namaSheet => {
    const sheet = ss.getSheetByName(namaSheet);
    if (!sheet || sheet.getLastRow() < 2) return;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues().forEach(row => {
      const [noInduk, semesterRow, tahunRow, sakit, izin, alpa, catatan] = row;
      if (normalisasiSemester(semesterRow) === normalisasiSemester(semester) && String(tahunRow).trim() === String(tahunAjaran).trim()) {
        peta[String(noInduk).trim()] = { sakit, izin, alpa, catatan };
      }
    });
  });
  return peta;
}

// Upsert absensi ke sheet ABSENSI
// 🆕 DIPERBAIKI: dibungkus LockService, alasan sama seperti upsertNilai()
// 🆕 DIUBAH — tambah parameter diubahOleh, disimpan di kolom ke-9 "Diubah Oleh".
// Sheet ABSENSI yang SUDAH ADA perlu ditambah header "Diubah Oleh" manual di I1.
function upsertAbsensi(entries, diubahOleh) {
  // entries: [{noInduk, sakit, izin, alpa, catatan}]
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActive();
    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const pengubah = diubahOleh || "-";

    let sheet = ss.getSheetByName(SHEET_ABSENSI);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_ABSENSI);
      sheet.appendRow(["No Induk", "Semester", "Tahun Ajaran", "Sakit", "Izin", "Alpa", "Catatan", "Terakhir Diubah", "Diubah Oleh"]);
    }

    const lastRow = sheet.getLastRow();
    const petaBaris = {};
    if (lastRow > 1) {
      sheet.getRange(2, 1, lastRow - 1, 3).getValues().forEach((row, i) => {
        petaBaris[row.map(String).join("|")] = i + 2;
      });
    }

    const now = new Date();
    const barisBaru = [];
    let totalTersimpan = 0;

    entries.forEach(entry => {
      const kunci = [entry.noInduk, semesterAktif, tahunAjaranAktif].join("|");
      if (petaBaris[kunci]) {
        const baris = petaBaris[kunci];
        sheet.getRange(baris, 4, 1, 4).setValues([[entry.sakit, entry.izin, entry.alpa, entry.catatan]]);
        sheet.getRange(baris, 8).setValue(now);
        sheet.getRange(baris, 9).setValue(pengubah);
      } else {
        barisBaru.push([entry.noInduk, semesterAktif, tahunAjaranAktif, entry.sakit, entry.izin, entry.alpa, entry.catatan, now, pengubah]);
      }
      totalTersimpan++;
    });

    if (barisBaru.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, barisBaru.length, 9).setValues(barisBaru);
    }

    return totalTersimpan;
  } finally {
    lock.releaseLock();
  }
}

// 🆕 BARU — cari teks CP untuk 1 mapel + kelas siswa, dari CP_MAPEL (bukan NILAI lagi)
function cariCapaianUmum(mapel, kelas, semester, tahunAjaran) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_CP);
  if (!sheet || sheet.getLastRow() < 2) return "";

  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  const kelasCari = String(kelas).trim().toLowerCase();

  for (const row of rows) {
    const [mapelRow, kelasCakupan, semesterRow, tahunRow, capaian] = row;
    if (String(mapelRow).trim() === String(mapel).trim() &&
        normalisasiSemester(semesterRow) === normalisasiSemester(semester) &&
        String(tahunRow).trim() === String(tahunAjaran).trim()) {
      const daftarKelas = String(kelasCakupan).split(",").map(k => k.trim().toLowerCase());
      if (daftarKelas.includes(kelasCari)) return capaian;
    }
  }
  return "";
}

// 🆕 BARU — simpan/update 1 baris CP untuk 1 kelompok kelas sekaligus (bukan per siswa)
function upsertCapaianUmum(mapel, daftarKelas, capaianText, diubahOleh) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActive();
    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const kelasCakupan = daftarKelas.slice().sort().join(",");
    const pengubah = diubahOleh || "-";

    let sheet = ss.getSheetByName(SHEET_CP);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_CP);
      sheet.appendRow(["Mapel", "Kelas Cakupan", "Semester", "Tahun Ajaran", "Capaian", "Terakhir Diubah", "Diubah Oleh"]);
    }

    const lastRow = sheet.getLastRow();
    let barisDitemukan = -1;
    if (lastRow > 1) {
      const data = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
      for (let i = 0; i < data.length; i++) {
        const [mapelRow, kelasRow, semesterRow, tahunRow] = data[i];
        if (String(mapelRow).trim() === String(mapel).trim() &&
            String(kelasRow).trim() === kelasCakupan &&
            normalisasiSemester(semesterRow) === normalisasiSemester(semesterAktif) &&
            String(tahunRow).trim() === String(tahunAjaranAktif).trim()) {
          barisDitemukan = i + 2;
          break;
        }
      }
    }

    const now = new Date();
    if (barisDitemukan !== -1) {
      sheet.getRange(barisDitemukan, 5).setValue(capaianText);
      sheet.getRange(barisDitemukan, 6).setValue(now);
      sheet.getRange(barisDitemukan, 7).setValue(pengubah);
    } else {
      sheet.appendRow([mapel, kelasCakupan, semesterAktif, tahunAjaranAktif, capaianText, now, pengubah]);
    }
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// INPUT NILAI OLEH GURU MAPEL
// ============================================================================

// 🆕 BARU (menggantikan getSiswa lama yang baca getSheetByName(kelas))
// PENTING: FormNilai.html perlu diubah 1 baris:
//   dari  .getSiswa(kelas);   menjadi   .getSiswa(kelas, mapel);
function getSiswa(kelas, mapel) {
  if (!kelas) throw new Error("❌ Nama kelas tidak dikirim.");

  const siswaKelas = ambilSiswaPerKelas(kelas);
  if (siswaKelas.length === 0) {
    throw new Error(`❌ Kelas "${kelas}" tidak ditemukan atau kosong di ${SHEET_MASTER}.`);
  }

  // 🆕 tambah kolom virtual Remedial di akhir
  const header = ["NO", "NAMA", "KELAS", "NO INDUK", "NISN", "NAMA AYAH",
    `${mapel} TP1`, `${mapel} TP2`, `${mapel} TP3`, `${mapel} NR`, `${mapel} Capaian Umum`, `${mapel} Remedial`];

  const semesterAktif    = ambilVariabelSetting("semester") || "1";
  const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
  const petaNilai = ambilPetaNilai(mapel, semesterAktif, tahunAjaranAktif);
  // 🆕 CP diambil sekali per kelas (bukan per siswa) dari CP_MAPEL — sama untuk 1 kelas
  const capaianKelas = cariCapaianUmum(mapel, kelas, semesterAktif, tahunAjaranAktif);

  const data = siswaKelas.map(s => [
    s.no, s.nama, s.kelas, s.noInduk, s.nisn, s.namaAyah,
    petaNilai[s.noInduk + "|TP1"]       ?? "",
    petaNilai[s.noInduk + "|TP2"]       ?? "",
    petaNilai[s.noInduk + "|TP3"]       ?? "",
    petaNilai[s.noInduk + "|NR"]        ?? "",
    capaianKelas,
    petaNilai[s.noInduk + "|Remedial"]  ?? ""
  ]);

  // 🆕 status "tidak ikut ujian" per siswa untuk mapel ini — dianggap "selesai"
  // otomatis begitu nilainya sudah terisi di NILAI (dicek dari petaNilai yang
  // sudah kita punya di atas), tidak perlu kolom "selesai" terpisah.
  const sheetSusulan = SpreadsheetApp.getActive().getSheetByName(SHEET_STATUS_SUSULAN);
  const statusSusulan = {};
  if (sheetSusulan && sheetSusulan.getLastRow() > 1) {
    sheetSusulan.getRange(2, 1, sheetSusulan.getLastRow() - 1, 6).getValues().forEach(row => {
      const [noIndukRow, mapelRow, jenisRow, semesterRow, tahunRow, tenggat] = row;
      if (String(mapelRow).trim() !== String(mapel).trim()) return;
      if (normalisasiSemester(semesterRow) !== normalisasiSemester(semesterAktif)) return;
      if (String(tahunRow).trim() !== String(tahunAjaranAktif).trim()) return;

      const noIndukBersih = String(noIndukRow).trim();
      const jenisBersih = String(jenisRow).trim();
      const sudahAdaNilai = (petaNilai[noIndukBersih + "|" + jenisBersih] ?? "") !== "";
      if (sudahAdaNilai) return; // sudah diisi (susulan sudah dikerjakan) — tidak perlu tampil lagi

      if (!statusSusulan[noIndukBersih]) statusSusulan[noIndukBersih] = {};
      statusSusulan[noIndukBersih][jenisBersih] = {
        batasWaktu: tenggat ? Utilities.formatDate(new Date(tenggat), Session.getScriptTimeZone(), "yyyy-MM-dd") : ""
      };
    });
  }

  return { header: header, data: data, kkm: ambilKkmMapel(mapel) || 0, statusSusulan: statusSusulan };
}

// 🆕 BARU (menggantikan simpanNilai lama yang tulis ke sheet posisi baris)
// Signature TETAP SAMA (kelas, mapel, tp, nilaiArray) — simpan() di FormNilai.html
// TIDAK PERLU diubah sama sekali.
// 🆕 DIUBAH — tambah parameter diubahOleh (opsional; kalau tidak dikirim dari
// FormNilai.html, tetap jalan seperti biasa, cuma kolom "Diubah Oleh" kosong "-")
function simpanNilai(kelas, mapel, tp, nilaiArray, diubahOleh) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    const entries = [];
    for (let i = 0; i < nilaiArray.length; i++) {
      const siswa = siswaKelas[i];
      if (!siswa) continue;
      entries.push({ noInduk: siswa.noInduk, mapel: mapel, jenis: tp, nilai: nilaiArray[i] });
    }
    upsertNilai(entries, diubahOleh);
    return "✅ Nilai berhasil disimpan.";
  } catch (e) {
    return "❌ Gagal menyimpan nilai: " + e.message;
  }
}

// 🆕 DIUBAH — dulu tulis teks CP ke kolom di tiap sheet kelas, sekarang upsert ke NILAI
function simpanCapaianUmum(kelasTerpilih, mapel, capaianText, diubahOleh) {
  try {
    const ss = SpreadsheetApp.getActive();

    const tingkatTerpilih = kelasTerpilih.replace(/[^0-9]/g, '');
    if (!tingkatTerpilih) {
      return ` ❌ Gagal mendeteksi tingkatan dari kelas "${kelasTerpilih}".`;
    }

    const sheetGuru = ss.getSheetByName(SHEET_GURU);
    const dataGuru = sheetGuru.getDataRange().getValues();
    let daftarKelasGuru = [];

    // 🆕 DIPERBAIKI — dulu cuma cek dataGuru[i][4] === mapel (match utuh 1 sel).
    // Kalau guru mengampu >1 mapel, sel Mata Pelajaran & Kelas Yang Diampu berisi
    // beberapa kelompok dipisah "|" (misal "Matematika|IPA" & "7a,7b|8a,8b").
    // Sekarang dipecah dulu per "|" (cari index mapel yang cocok), BARU dipecah
    // per "," di dalam kelompok itu saja — konsisten dengan logika dropdown kelas
    // di FormNilai.html, supaya kelas mapel lain tidak ikut tercampur.
    for (let i = 1; i < dataGuru.length; i++) {
      const daftarMapelGuru = String(dataGuru[i][4] || "").split("|").map(m => m.trim());
      const daftarKelasPerMapel = String(dataGuru[i][5] || "").split("|").map(k => k.trim());

      const idxMapel = daftarMapelGuru.findIndex(m => m === String(mapel).trim());
      if (idxMapel === -1) continue;

      const kelasUntukMapelIni = (daftarKelasPerMapel[idxMapel] || "")
        .split(",").map(k => k.trim().toLowerCase()).filter(Boolean);

      if (kelasUntukMapelIni.includes(kelasTerpilih.toLowerCase())) {
        daftarKelasGuru = kelasUntukMapelIni;
        break;
      }
    }

    if (daftarKelasGuru.length === 0) {
      daftarKelasGuru = [kelasTerpilih.toLowerCase()];
    }

    const kelasTargetSatuTingkat = daftarKelasGuru.filter(kelas => {
      const tingkat = kelas.replace(/[^0-9]/g, '');
      return tingkat === tingkatTerpilih;
    });

    let listBerhasil = [];
    let listGagal = [];
    let kelasValid = [];

    kelasTargetSatuTingkat.forEach(namaKelas => {
      const siswaKelas = ambilSiswaPerKelas(namaKelas);
      if (siswaKelas.length === 0) {
        listGagal.push(namaKelas + " (kelas tidak ditemukan/kosong)");
        return;
      }
      kelasValid.push(namaKelas);
      listBerhasil.push(namaKelas);
    });

    // 🆕 1 baris saja untuk seluruh kelompok kelas — bukan 1 baris per siswa
    if (kelasValid.length > 0) upsertCapaianUmum(mapel, kelasValid, capaianText, diubahOleh);

    let pesanHasil = ` ✅ CP berhasil disimpan ke kelas: ${listBerhasil.join(", ")}.`;
    if (listGagal.length > 0) {
      pesanHasil += ` ⚠️ Gagal pada: ${listGagal.join(", ")}.`;
    }
    return pesanHasil;

  } catch (e) {
    Logger.log("Gagal menyimpan Capaian Umum Tingkat: " + e.message);
    return " ❌ Gagal menyimpan Capaian Kompetensi Umum: " + e.message;
  }
}

// ============================================================================
// 🆕 BARU — NILAI HARIAN (formatif) → otomatis dirata-rata jadi TP1
// ============================================================================
// 🆕 DIUBAH — sekarang disimpan di sheet TERSENDIRI (NILAI_HARIAN), bukan
// dicampur ke NILAI. Setiap tambah/ubah/hapus 1 entri, TP1 di sheet NILAI
// (jenis "TP1" biasa) otomatis dihitung ulang & disimpan — jadi getSiswa,
// rapor, legger, dst TETAP baca "TP1" dari NILAI seperti biasa, tidak perlu
// tahu soal NILAI_HARIAN sama sekali.

// Baca seluruh sheet NILAI_HARIAN sekali jadi array object
function ambilSemuaNilaiHarian() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NILAI_HARIAN);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
  return rows.map(r => ({ noInduk: String(r[0]).trim(), mapel: r[1], sesi: r[2], semester: r[3], tahun: r[4], nilai: r[5] }));
}

// Upsert 1 entri nilai harian (bikin sheet+header kalau belum ada)
function upsertSatuNilaiHarian(noInduk, mapel, sesi, nilai, diubahOleh) {
  const ss = SpreadsheetApp.getActive();
  const semesterAktif = ambilVariabelSetting("semester") || "1";
  const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

  let sheet = ss.getSheetByName(SHEET_NILAI_HARIAN);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NILAI_HARIAN);
    sheet.appendRow(["No Induk", "Mapel", "Sesi", "Semester", "Tahun Ajaran", "Nilai", "Terakhir Diubah", "Diubah Oleh"]);
  }

  const lastRow = sheet.getLastRow();
  let barisDitemukan = -1;
  if (lastRow > 1) {
    const data = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(noInduk).trim() &&
          String(data[i][1]).trim() === String(mapel).trim() &&
          String(data[i][2]).trim() === String(sesi).trim() &&
          normalisasiSemester(data[i][3]) === normalisasiSemester(semesterAktif) &&
          String(data[i][4]).trim() === String(tahunAjaranAktif).trim()) {
        barisDitemukan = i + 2;
        break;
      }
    }
  }

  const now = new Date();
  if (barisDitemukan !== -1) {
    sheet.getRange(barisDitemukan, 6).setValue(nilai);
    sheet.getRange(barisDitemukan, 7).setValue(now);
    sheet.getRange(barisDitemukan, 8).setValue(diubahOleh || "-");
  } else {
    sheet.appendRow([noInduk, mapel, sesi, semesterAktif, tahunAjaranAktif, nilai, now, diubahOleh || "-"]);
  }
}

// Hapus 1 entri nilai harian. Return true kalau ketemu & terhapus.
function hapusSatuNilaiHarian(noInduk, mapel, sesi) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NILAI_HARIAN);
  if (!sheet || sheet.getLastRow() < 2) return false;

  const semesterAktif = ambilVariabelSetting("semester") || "1";
  const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(noInduk).trim() &&
        String(data[i][1]).trim() === String(mapel).trim() &&
        String(data[i][2]).trim() === String(sesi).trim() &&
        normalisasiSemester(data[i][3]) === normalisasiSemester(semesterAktif) &&
        String(data[i][4]).trim() === String(tahunAjaranAktif).trim()) {
      sheet.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

// Hitung ulang rata-rata semua sesi harian milik 1 siswa+mapel, simpan sebagai TP1
function _perbaruiTp1DariHarian(noInduk, mapel, diubahOleh) {
  const semesterAktif = ambilVariabelSetting("semester") || "1";
  const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

  const daftarHarian = ambilSemuaNilaiHarian().filter(r =>
    r.noInduk === String(noInduk).trim() &&
    String(r.mapel).trim() === String(mapel).trim() &&
    normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
    String(r.tahun).trim() === String(tahunAjaranAktif).trim()
  );

  const rataRata = daftarHarian.length > 0
    ? daftarHarian.reduce((s, x) => s + (Number(x.nilai) || 0), 0) / daftarHarian.length
    : 0;
  const tp1Baru = Number(rataRata.toFixed(2));

  upsertNilai([{ noInduk: noInduk, mapel: mapel, jenis: "TP1", nilai: tp1Baru }], diubahOleh);
  return tp1Baru;
}

// Ambil daftar nilai harian 1 siswa untuk 1 mapel (semester aktif), + rata-ratanya
function ambilNilaiHarianSiswa(noInduk, mapel) {
  try {
    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

    const daftarHarian = ambilSemuaNilaiHarian().filter(r =>
      r.noInduk === String(noInduk).trim() &&
      String(r.mapel).trim() === String(mapel).trim() &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim()
    ).map(r => ({ jenis: r.sesi, nilai: Number(r.nilai) || 0 }))
     .sort((a, b) => Number(String(a.jenis).replace("Harian", "")) - Number(String(b.jenis).replace("Harian", "")));

    const rataRata = daftarHarian.length > 0
      ? daftarHarian.reduce((s, x) => s + x.nilai, 0) / daftarHarian.length
      : 0;

    const identitas = cariIdentitasSiswa(noInduk);
    const idxNama = identitas.ditemukan ? identitas.header.indexOf("NAMA") : -1;
    const nama = idxNama !== -1 ? identitas.row[idxNama] : "-";

    return {
      success: true,
      nama: nama,
      noInduk: noInduk,
      mapel: mapel,
      daftarHarian: daftarHarian,
      rataRata: Number(rataRata.toFixed(2))
    };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  }
}

// Tambah 1 entri nilai harian baru (nomor urut otomatis lanjut dari yang terakhir)
function tambahNilaiHarian(noInduk, mapel, nilai, diubahOleh) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (nilai === "" || nilai === null || isNaN(nilai) || Number(nilai) < 0 || Number(nilai) > 100) {
      return { success: false, message: "Nilai harus berupa angka 0-100." };
    }

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

    const nomorTerbesar = ambilSemuaNilaiHarian()
      .filter(r =>
        r.noInduk === String(noInduk).trim() &&
        String(r.mapel).trim() === String(mapel).trim() &&
        normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
        String(r.tahun).trim() === String(tahunAjaranAktif).trim()
      )
      .reduce((max, r) => Math.max(max, Number(String(r.sesi).trim().replace("Harian", "")) || 0), 0);

    const sesiBaru = "Harian" + (nomorTerbesar + 1);
    upsertSatuNilaiHarian(noInduk, mapel, sesiBaru, Number(nilai), diubahOleh);
    const tp1Baru = _perbaruiTp1DariHarian(noInduk, mapel, diubahOleh);

    return { success: true, jenisBaru: sesiBaru, tp1Baru: tp1Baru };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// Ubah nilai 1 entri harian yang sudah ada (misal salah ketik)
function editNilaiHarian(noInduk, mapel, jenisHarian, nilaiBaru, diubahOleh) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (nilaiBaru === "" || nilaiBaru === null || isNaN(nilaiBaru) || Number(nilaiBaru) < 0 || Number(nilaiBaru) > 100) {
      return { success: false, message: "Nilai harus berupa angka 0-100." };
    }
    upsertSatuNilaiHarian(noInduk, mapel, jenisHarian, Number(nilaiBaru), diubahOleh);
    const tp1Baru = _perbaruiTp1DariHarian(noInduk, mapel, diubahOleh);
    return { success: true, tp1Baru: tp1Baru };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// Hapus 1 entri harian (misal salah input, tidak jadi dipakai)
function hapusNilaiHarian(noInduk, mapel, jenisHarian, diubahOleh) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ketemu = hapusSatuNilaiHarian(noInduk, mapel, jenisHarian);
    if (!ketemu) return { success: false, message: "Data nilai harian tidak ditemukan (mungkin sudah dihapus)." };

    const tp1Baru = _perbaruiTp1DariHarian(noInduk, mapel, diubahOleh);
    return { success: true, tp1Baru: tp1Baru };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// 🆕 BARU — daftar tanggal/sesi yang sudah pernah diisi untuk kelas+mapel ini,
// supaya guru bisa pilih mau lanjutkan sesi lama atau buat sesi baru.
function getDaftarTanggalHarianKelas(kelas, mapel) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) return [];
    const noIndukSet = new Set(siswaKelas.map(s => s.noInduk));

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

    const daftarSesi = ambilSemuaNilaiHarian().filter(r =>
      String(r.mapel).trim() === String(mapel).trim() &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim() &&
      noIndukSet.has(r.noInduk)
    ).map(r => String(r.sesi).trim());

    return Array.from(new Set(daftarSesi)).sort().reverse();
  } catch (e) {
    return [];
  }
}

// 🆕 BARU — ambil daftar siswa 1 kelas + nilai harian mereka untuk 1 sesi/tanggal
// tertentu (kosong kalau sesi itu belum pernah diisi untuk siswa itu)
function getSiswaHarianBatch(kelas, mapel, sesi) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) {
      return { success: false, message: "Kelas " + kelas + " tidak ditemukan atau kosong." };
    }

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

    const nilaiSesiIni = ambilSemuaNilaiHarian().filter(r =>
      String(r.mapel).trim() === String(mapel).trim() &&
      String(r.sesi).trim() === String(sesi).trim() &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim()
    );

    const data = siswaKelas.map(s => {
      const entry = nilaiSesiIni.find(r => r.noInduk === s.noInduk);
      return { noInduk: s.noInduk, nama: s.nama, nilai: entry ? entry.nilai : "" };
    });

    return { success: true, data: data };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  }
}

// 🆕 BARU — simpan nilai harian 1 sesi/tanggal untuk SEMUA siswa sekaligus
// (mirip simpanNilai untuk TP1/TP2/TP3), lalu TP1 tiap siswa dihitung ulang.
function simpanNilaiHarianBatch(kelas, mapel, sesi, nilaiArray, diubahOleh) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (!sesi) return "❌ Tanggal/sesi penilaian belum dipilih.";
    const siswaKelas = ambilSiswaPerKelas(kelas);

    let jumlahTersimpan = 0;
    for (let i = 0; i < nilaiArray.length; i++) {
      const siswa = siswaKelas[i];
      if (!siswa) continue;
      const nilai = nilaiArray[i];
      if (nilai === "" || nilai === null || isNaN(nilai)) continue; // lewati yang kosong, tidak wajib semua diisi
      upsertSatuNilaiHarian(siswa.noInduk, mapel, sesi, Number(nilai), diubahOleh);
      _perbaruiTp1DariHarian(siswa.noInduk, mapel, diubahOleh);
      jumlahTersimpan++;
    }

    return `✅ Nilai harian sesi ${sesi} tersimpan untuk ${jumlahTersimpan} siswa. TP1 masing-masing otomatis diperbarui.`;
  } catch (e) {
    return "❌ Gagal menyimpan: " + e.toString();
  } finally {
    lock.releaseLock();
  }
}

// 🆕 BARU — daftar ringkas nilai harian 1 kelas x 1 mapel, untuk tabel di
// menu "Nilai Harian" (bukan modal per-siswa). Dipakai supaya guru bisa lihat
// rekapnya dalam bentuk tabel, sebelum klik "Kelola" untuk 1 siswa tertentu.
function getDaftarNilaiHarianKelas(kelas, mapel) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) {
      return { success: false, message: "Kelas " + kelas + " tidak ditemukan atau kosong." };
    }

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const semuaHarian = ambilSemuaNilaiHarian().filter(r =>
      String(r.mapel).trim() === String(mapel).trim() &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim()
    );

    const data = siswaKelas.map(s => {
      const milikSiswa = semuaHarian.filter(r => r.noInduk === s.noInduk);
      const rataRata = milikSiswa.length > 0
        ? milikSiswa.reduce((sum, r) => sum + (Number(r.nilai) || 0), 0) / milikSiswa.length
        : 0;
      return {
        nama: s.nama,
        noInduk: s.noInduk,
        jumlahSesi: milikSiswa.length,
        rataRata: milikSiswa.length > 0 ? Number(rataRata.toFixed(2)) : "-"
      };
    });

    return { success: true, data: data };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  }
}

// ============================================================================
// 🆕 BARU — STATUS UJIAN SUSULAN (siswa tidak ikut ujian, beda dari "kosong biasa")
// ============================================================================
// Ide dasarnya: kolom nilai kosong itu ambigu — bisa berarti "guru belum
// sempat input" ATAU "siswa memang tidak ikut ujian". Sistem lama tidak bisa
// membedakan. Sekarang guru bisa menandai eksplisit "Tidak Ikut Ujian" supaya
// tercatat di sheet terpisah — dan admin bisa pantau + atur tenggat susulan
// dari Dashboard, tanpa perlu menunggu laporan lisan/tertulis.

// Guru menandai 1 siswa "tidak ikut ujian" utk 1 TP (TP2/TP3). Idempotent —
// kalau sudah pernah ditandai, cuma perbarui siapa/kapan terakhir ditandai.
function tandaiTidakIkutUjian(noInduk, mapel, jenis, diubahOleh) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActive();
    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";

    let sheet = ss.getSheetByName(SHEET_STATUS_SUSULAN);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_STATUS_SUSULAN);
      sheet.appendRow(["No Induk", "Mapel", "Jenis", "Semester", "Tahun Ajaran", "Tenggat Waktu", "Ditandai Oleh", "Tanggal Ditandai"]);
    }

    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const data = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
      for (let i = 0; i < data.length; i++) {
        if (String(data[i][0]).trim() === String(noInduk).trim() &&
            String(data[i][1]).trim() === String(mapel).trim() &&
            String(data[i][2]).trim() === String(jenis).trim() &&
            normalisasiSemester(data[i][3]) === normalisasiSemester(semesterAktif) &&
            String(data[i][4]).trim() === String(tahunAjaranAktif).trim()) {
          // Sudah pernah ditandai — cukup perbarui siapa & kapan
          sheet.getRange(i + 2, 7).setValue(diubahOleh || "-");
          sheet.getRange(i + 2, 8).setValue(new Date());
          return { success: true, message: "Sudah ditandai sebelumnya, catatan diperbarui." };
        }
      }
    }

    sheet.appendRow([noInduk, mapel, jenis, semesterAktif, tahunAjaranAktif, "", diubahOleh || "-", new Date()]);
    return { success: true, message: "✅ Ditandai tidak ikut ujian." };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// Batalkan tanda (misal guru salah klik, atau ternyata siswa ikut ujian)
function batalkanTandaiTidakIkut(noInduk, mapel, jenis) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_STATUS_SUSULAN);
    if (!sheet || sheet.getLastRow() < 2) return { success: true };

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();

    for (let i = 0; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(noInduk).trim() &&
          String(data[i][1]).trim() === String(mapel).trim() &&
          String(data[i][2]).trim() === String(jenis).trim() &&
          normalisasiSemester(data[i][3]) === normalisasiSemester(semesterAktif) &&
          String(data[i][4]).trim() === String(tahunAjaranAktif).trim()) {
        sheet.deleteRow(i + 2);
        return { success: true };
      }
    }
    return { success: true };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  } finally {
    lock.releaseLock();
  }
}

// Ambil map "noInduk|jenis" -> true untuk kelas+mapel tertentu (dipakai getSiswa
// supaya checkbox "Tidak Ikut Ujian" otomatis tercentang kalau memang sudah ditandai)
function ambilPetaTandaTidakIkut(mapel, semester, tahun) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_STATUS_SUSULAN);
  const peta = {};
  if (!sheet || sheet.getLastRow() < 2) return peta;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues().forEach(row => {
    const [noInduk, mapelRow, jenis, semesterRow, tahunRow] = row;
    if (String(mapelRow).trim() === String(mapel).trim() &&
        normalisasiSemester(semesterRow) === normalisasiSemester(semester) &&
        String(tahunRow).trim() === String(tahun).trim()) {
      peta[String(noInduk).trim() + "|" + String(jenis).trim()] = true;
    }
  });
  return peta;
}

// 🆕 Admin mengatur/ubah tenggat waktu susulan (manual per siswa, sesuai keputusan kamu)
function aturTenggatSusulan(noInduk, mapel, jenis, semester, tahun, tenggatBaru) {
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_STATUS_SUSULAN);
    if (!sheet || sheet.getLastRow() < 2) return "❌ Data tidak ditemukan.";

    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(noInduk).trim() &&
          String(data[i][1]).trim() === String(mapel).trim() &&
          String(data[i][2]).trim() === String(jenis).trim() &&
          normalisasiSemester(data[i][3]) === normalisasiSemester(semester) &&
          String(data[i][4]).trim() === String(tahun).trim()) {
        sheet.getRange(i + 2, 6).setValue(tenggatBaru);
        return "✅ Tenggat waktu susulan disimpan: " + tenggatBaru;
      }
    }
    return "❌ Data tidak ditemukan.";
  } catch (e) {
    return "❌ Eror: " + e.toString();
  }
}

// 🆕 Panel Admin: daftar SEMUA siswa yang masih menunggu ujian susulan (sudah
// ditandai, tapi NILAI-nya belum terisi juga). Kalau nilainya sudah masuk lewat
// input biasa, otomatis hilang dari daftar ini (dianggap selesai).
function ambilDaftarMenungguSusulan() {
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_STATUS_SUSULAN);
    if (!sheet || sheet.getLastRow() < 2) return [];

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const semuaNilai = ambilSemuaNilai();
    const hariIni = new Date();
    hariIni.setHours(0, 0, 0, 0);

    const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
    const hasil = [];

    data.forEach(row => {
      const [noInduk, mapel, jenis, semesterRow, tahunRow, tenggat, ditandaiOleh, tglDitandai] = row;
      if (normalisasiSemester(semesterRow) !== normalisasiSemester(semesterAktif) ||
          String(tahunRow).trim() !== String(tahunAjaranAktif).trim()) return;

      // Kalau nilainya sudah terisi di NILAI, berarti susulan sudah selesai — skip
      const sudahAdaNilai = semuaNilai.some(r =>
        r.noInduk === String(noInduk).trim() &&
        String(r.mapel).trim() === String(mapel).trim() &&
        String(r.jenis).trim() === String(jenis).trim() &&
        normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
        String(r.tahun).trim() === String(tahunAjaranAktif).trim() &&
        r.nilai !== "" && r.nilai !== null
      );
      if (sudahAdaNilai) return;

      const identitas = cariIdentitasSiswa(noInduk);
      const idxNama = identitas.ditemukan ? identitas.header.indexOf("NAMA") : -1;
      const idxKelas = identitas.ditemukan ? identitas.header.indexOf("KELAS") : -1;

      let statusLabel = "Menunggu Susulan";
      if (tenggat) {
        const tglTenggat = new Date(tenggat);
        tglTenggat.setHours(0, 0, 0, 0);
        if (tglTenggat < hariIni) statusLabel = "Terlambat";
      } else {
        statusLabel = "Menunggu Susulan (tenggat belum diatur)";
      }

      hasil.push({
        noInduk: noInduk,
        nama: identitas.ditemukan ? identitas.row[idxNama] : "-",
        kelas: identitas.ditemukan ? identitas.row[idxKelas] : "-",
        mapel: mapel,
        jenis: jenis,
        tenggat: tenggat ? Utilities.formatDate(new Date(tenggat), Session.getScriptTimeZone(), "yyyy-MM-dd") : "",
        ditandaiOleh: ditandaiOleh,
        status: statusLabel
      });
    });

    return hasil;
  } catch (e) {
    return [];
  }
}

// ============================================================================
// 🆕 BARU — REMEDIAL (perbaikan nilai untuk mapel yang belum capai KKM)
// ============================================================================

// Ambil KKM 1 mapel — dipakai FRONTEND untuk tahu kapan kolom Remedial perlu
// ditampilkan. Memakai batas atas kategori "Kurang" di SETTING_PREDIKAT
// (kolom C), sama seperti yang sudah dipakai evaluasiSyaratKenaikan().
function ambilKkmMapel(namaMapel) {
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("SETTING_PREDIKAT");
    if (!sheet) return 0;
    const data = sheet.getDataRange().getValues();
    const cleanMapel = String(namaMapel).trim().toLowerCase();

    let rowSetting = null;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim().toLowerCase() === cleanMapel) { rowSetting = data[i]; break; }
    }
    if (!rowSetting) {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim().toLowerCase() === "default") { rowSetting = data[i]; break; }
      }
    }
    if (!rowSetting) return 0;
    return Number(rowSetting[2]) || 0; // batas atas kategori "Kurang" (kolom C)
  } catch (e) { return 0; }
}

// Simpan nilai remedial untuk 1 siswa + 1 mapel (semester aktif). Nilai ini
// otomatis menggantikan NR asli di rapor & pengecekan KKM (lihat getStructureRaporSiswa).
function simpanRemedial(noInduk, mapel, nilaiRemedial, diubahOleh) {
  try {
    if (nilaiRemedial === "" || nilaiRemedial === null || isNaN(nilaiRemedial) || Number(nilaiRemedial) < 0 || Number(nilaiRemedial) > 100) {
      return "❌ Nilai remedial harus berupa angka 0-100.";
    }
    upsertNilai([{ noInduk: noInduk, mapel: mapel, jenis: "Remedial", nilai: Number(nilaiRemedial) }], diubahOleh);
    return "✅ Nilai remedial berhasil disimpan, dan akan dipakai sebagai nilai final mapel ini di rapor.";
  } catch (e) {
    return "❌ Gagal menyimpan remedial: " + e.toString();
  }
}

// ============================================================================
// ADMIN DASHBOARD
// ============================================================================

// 🆕 DIUBAH — dulu cek keberadaan kolom di sheet kelas, sekarang cek entri di NILAI
function getDataGuruAdmin() {
  const sheetGuru = SpreadsheetApp.getActive().getSheetByName(SHEET_GURU);
  const data = sheetGuru.getDataRange().getValues();
  const hasil = [];

  const semesterAktif = ambilVariabelSetting("semester") || "1";
  const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
  const semuaNilai = ambilSemuaNilai();

  for (let i = 1; i < data.length; i++) {
    const nama = data[i][1];
    const username = data[i][2];
    const mapel = data[i][4];
    const kelasList = String(data[i][5] || "").split(",").map(k => k.trim()).filter(Boolean);

    let statusPerKelas = [];

    kelasList.forEach(kelas => {
      const siswaKelas = ambilSiswaPerKelas(kelas);
      if (siswaKelas.length === 0) {
        statusPerKelas.push(`${kelas}: ❌ (kelas tidak ditemukan/kosong)`);
        return;
      }
      const setNoInduk = new Set(siswaKelas.map(s => s.noInduk));
      const totalSiswaKelas = siswaKelas.length;
      // 🆕 DIUBAH — dulu cuma cek "ada minimal 1 siswa terisi" (bisa nyesatkan,
      // kelihatan ✅ padahal baru 1 dari 30 siswa). Sekarang tampilkan hitungan
      // pasti: berapa dari berapa siswa yang sudah terisi per TP.
      const status = ["TP1", "TP2", "TP3"].map(tp => {
        const jumlahTerisi = semuaNilai.filter(r =>
          String(r.mapel).trim() === String(mapel).trim() &&
          String(r.jenis).trim() === tp &&
          normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
          String(r.tahun).trim() === String(tahunAjaranAktif).trim() &&
          setNoInduk.has(r.noInduk) &&
          r.nilai !== "" && r.nilai !== null
        ).length;
        const tanda = jumlahTerisi === totalSiswaKelas ? "✅" : (jumlahTerisi === 0 ? "❌" : "⚠️");
        return `${tp} ${tanda}${jumlahTerisi}/${totalSiswaKelas}`;
      }).join(", ");
      statusPerKelas.push(`${kelas}: ${status}`);
    });

    hasil.push({ nama, username, mapel, kelas: kelasList, status: statusPerKelas.join(" | ") });
  }

  return hasil;
}

function getGrafikGuruPerKelas() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_GURU);
  const data = sheet.getDataRange().getValues();
  const kelasCount = {};

  for (let i = 1; i < data.length; i++) {
    const kelasList = String(data[i][5] || "").split(",").map(k => k.trim());
    kelasList.forEach(kelas => {
      kelasCount[kelas] = (kelasCount[kelas] || 0) + 1;
    });
  }

  const result = [["Kelas", "Jumlah Guru"]];
  for (const k in kelasCount) result.push([k, kelasCount[k]]);
  return result;
}

// 🆕 DIUBAH — ambil dari MASTER_SISWA, bukan getSheetByName(kelas)
function getDaftarSiswaPerKelas(kelas) {
  try {
    return ambilSiswaPerKelas(kelas).map(s => ({ noInduk: s.noInduk, nama: s.nama }));
  } catch (e) {
    return [];
  }
}

// 🆕 DIUBAH — sama seperti di atas, versi dengan struktur balikan { success, data }
function ambilDaftarSiswaPerKelas(kelas) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) {
      return { success: false, message: "Kelas '" + kelas + "' tidak ditemukan atau kosong di " + SHEET_MASTER + "!" };
    }
    return {
      success: true,
      data: siswaKelas.map(s => ({ nama: s.nama, nisn: s.nisn || "-", noInduk: s.noInduk }))
    };
  } catch (e) {
    return { success: false, message: "Eror saat mengambil daftar kelas: " + e.toString() };
  }
}

// ============================================================================
// MANAJEMEN AKUN GURU (tidak diubah — semua operasi di sheet Guru_Mapel)
// ============================================================================

const USER_SHEET_NAME = "Guru_Mapel";

function getUserData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(USER_SHEET_NAME);

  if (!sheet || sheet.getLastRow() < 1) {
    return { users: [], header: ["No", "Nama Guru", "Username", "Password", "Mata Pelajaran", "Kelas Yang Diampu", "Role"] };
  }

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();

  return { users: values.slice(1), header: values[0] };
}

function getUserDataByRow(rowIndex) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(USER_SHEET_NAME);
  return sheet.getRange(rowIndex, 1, 1, 7).getValues()[0];
}

function addUser(userData) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(USER_SHEET_NAME);
    const no = '';
    const dataToAdd = [no, userData[2], userData[0], userData[1], userData[4], userData[5], userData[3]];
    sheet.appendRow(dataToAdd);
    return "✅ Pengguna baru berhasil ditambahkan.";
  } catch (e) {
    Logger.log(e);
    return `❌ Gagal menambahkan pengguna: ${e.message}`;
  }
}

function editUser(rowIndex, userData) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(USER_SHEET_NAME);
    const currentNo = sheet.getRange(rowIndex, 1).getValue();
    const dataToEdit = [currentNo, userData[2], userData[0], userData[1], userData[4], userData[5], userData[3]];
    sheet.getRange(rowIndex, 1, 1, dataToEdit.length).setValues([dataToEdit]);
    return `✅ Data pengguna di baris ${rowIndex} berhasil diubah.`;
  } catch (e) {
    Logger.log(e);
    return `❌ Gagal mengubah data pengguna: ${e.message}`;
  }
}

function deleteUser(rowIndex) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(USER_SHEET_NAME);
    sheet.deleteRow(rowIndex);
    return `✅ Pengguna di baris ${rowIndex} berhasil dihapus.`;
  } catch (e) {
    Logger.log(e);
    return `❌ Gagal menghapus pengguna: ${e.message}`;
  }
}

// ============================================================================
// WALI KELAS — ABSENSI & CATATAN
// ============================================================================
// (fungsi pastikanKolomWaliKelas yang lama DIHAPUS — tidak perlu lagi karena
//  sheet ABSENSI sekarang punya struktur kolom tetap, dibuat otomatis)

// 🆕 DIUBAH — ambil dari MASTER_SISWA + ABSENSI, bukan getSheetByName(kelas)
function getSiswaWaliKelas(kelas) {
  const siswaKelas = ambilSiswaPerKelas(kelas);
  if (siswaKelas.length === 0) {
    return { success: false, message: "Kelas " + kelas + " tidak ditemukan atau kosong." };
  }

  const semesterAktif = ambilVariabelSetting("semester") || "1";
  const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
  const petaAbsensi = ambilPetaAbsensi(semesterAktif, tahunAjaranAktif);

  const header = ["NO", "NAMA", "KELAS", "NO INDUK", "NISN", "NAMA AYAH", "Sakit", "Izin", "Alpa", "Catatan Wali Kelas"];
  const data = siswaKelas.map(s => {
    const absen = petaAbsensi[s.noInduk] || {};
    return [s.no, s.nama, s.kelas, s.noInduk, s.nisn, s.namaAyah,
      absen.sakit ?? 0, absen.izin ?? 0, absen.alpa ?? 0, absen.catatan ?? ""];
  });

  return { success: true, header: header, data: data };
}

// 🆕 DIUBAH — upsert ke ABSENSI berdasarkan No Induk (posisi array i tetap
// dipetakan lewat urutan ambilSiswaPerKelas, sama seperti simpanNilai)
function simpanDatabaseWaliKelas(kelas, dataAbsensi) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    const entries = [];
    for (let i = 0; i < dataAbsensi.Sakit.length; i++) {
      const siswa = siswaKelas[i];
      if (!siswa) continue;
      entries.push({
        noInduk: siswa.noInduk,
        sakit: dataAbsensi.Sakit[i],
        izin: dataAbsensi.Izin[i],
        alpa: dataAbsensi.Alpa[i],
        catatan: dataAbsensi.Catatan[i]
      });
    }
    upsertAbsensi(entries);
    return "Data Wali Kelas Berhasil Disimpan!";
  } catch (e) {
    return "❌ Gagal menyimpan data wali kelas: " + e.message;
  }
}

// 🆕 DIUBAH — versi lain dari simpan absensi (dipanggil dengan noInduk eksplisit
// per item, jadi lebih aman — tidak bergantung urutan array)
// 🆕 DIPERBAIKI — ditambah pengaman: kalau array yang dikirim dari frontend
// kosong (misal karena ada perubahan struktur HTML yang lupa disesuaikan),
// kembalikan pesan ERROR yang jujur, bukan pesan "sukses" untuk 0 siswa.
function backendSimpanAbsensiWaliKelas(namaKelas, arrayDataAbsensi, diubahOleh) {
  try {
    if (!arrayDataAbsensi || arrayDataAbsensi.length === 0) {
      return "⚠️ Tidak ada data yang terkirim untuk disimpan (0 siswa). Coba muat ulang halaman ini dan isi ulang.";
    }
    const entries = arrayDataAbsensi.map(item => ({
      noInduk: item.noInduk,
      sakit: Number(item.sakit) || 0,
      izin: Number(item.izin) || 0,
      alpa: Number(item.alpa) || 0,
      catatan: item.catatan || ""
    }));
    const total = upsertAbsensi(entries, diubahOleh);
    return "Alhamdulillah, Sukses! Berhasil menyimpan data absensi & catatan untuk " + total + " siswa.";
  } catch (error) {
    return "Terjadi kesalahan di backend: " + error.toString();
  }
}

// ============================================================================
// PERINGKAT KELAS & KENAIKAN KELAS
// ============================================================================

// 🆕 DIUBAH — rata-rata NR dihitung dari NILAI (jenis "NR"), bukan kolom sheet kelas
// 🆕 DIUBAH — terima semesterOverride/tahunOverride (opsional). Kalau tidak
// dikirim, tetap pakai semester/tahun aktif seperti sebelumnya (kompatibel).
// ============================================================================
// 🆕 BARU — SNAPSHOT PERINGKAT PERMANEN (dipanggil dari arsipkanSemester)
// ============================================================================

// Hitung & simpan peringkat SEMUA siswa SEMUA kelas untuk 1 semester+tahun,
// sebagai catatan permanen. Dipanggil dari arsipkanSemester() SEBELUM NILAI
// dikosongkan. Sekali tersimpan, hasil ini tidak lagi ikut berubah walau
// siswa pindah kelas/keluar setelahnya — persis seperti rapor yang sudah dicetak.
function simpanPeringkatArsipSemuaKelas(semester, tahun) {
  const ss = SpreadsheetApp.getActive();
  const sheetMaster = ss.getSheetByName(SHEET_MASTER);
  if (!sheetMaster) return 0;

  const dataMaster = sheetMaster.getDataRange().getValues();
  const headerMaster = dataMaster[0];
  const idxKelas = headerMaster.indexOf("KELAS");
  if (idxKelas === -1) return 0;

  const daftarKelas = Array.from(new Set(dataMaster.slice(1).map(r => String(r[idxKelas]).trim()).filter(Boolean)));

  const semuaNilaiNR = ambilSemuaNilai().filter(r =>
    r.jenis === "NR" &&
    normalisasiSemester(r.semester) === normalisasiSemester(semester) &&
    String(r.tahun).trim() === String(tahun).trim()
  );

  let sheetArsip = ss.getSheetByName(SHEET_PERINGKAT_ARSIP);
  if (!sheetArsip) {
    sheetArsip = ss.insertSheet(SHEET_PERINGKAT_ARSIP);
    sheetArsip.appendRow(["No Induk", "Nama", "Kelas", "Semester", "Tahun Ajaran", "Peringkat", "Total Siswa", "Terakhir Diubah"]);
  }

  const now = new Date();
  const barisBaru = [];

  daftarKelas.forEach(kelas => {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) return;

    const daftarSkor = siswaKelas.map(s => {
      let total = 0, jumlahMapel = 0;
      semuaNilaiNR.filter(r => r.noInduk === s.noInduk).forEach(r => {
        const nilai = Number(r.nilai) || 0;
        if (nilai > 0) { total += nilai; jumlahMapel++; }
      });
      return { noInduk: s.noInduk, nama: s.nama, skor: jumlahMapel > 0 ? total / jumlahMapel : 0 };
    });

    daftarSkor.sort((a, b) => b.skor - a.skor);

    daftarSkor.forEach((s, idx) => {
      barisBaru.push([s.noInduk, s.nama, kelas, semester, tahun, idx + 1, daftarSkor.length, now]);
    });
  });

  if (barisBaru.length > 0) {
    sheetArsip.getRange(sheetArsip.getLastRow() + 1, 1, barisBaru.length, 8).setValues(barisBaru);
  }

  return barisBaru.length;
}

// Cari snapshot peringkat yang SUDAH dibekukan untuk 1 siswa di 1 semester.
// Kalau ketemu, ini yang dipakai (fakta permanen). Kalau belum ada snapshot
// (misal semester masih berjalan, belum diarsipkan), getStructureRaporSiswa
// akan fallback ke hitungPeringkatKelas() seperti biasa (peringkat "hidup").
function cariPeringkatArsip(noInduk, semester, tahun) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_PERINGKAT_ARSIP);
  if (!sheet || sheet.getLastRow() < 2) return null;

  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  for (const row of rows) {
    const [noIndukRow, , , semesterRow, tahunRow, peringkat, total] = row;
    if (String(noIndukRow).trim() === String(noInduk).trim() &&
        normalisasiSemester(semesterRow) === normalisasiSemester(semester) &&
        String(tahunRow).trim() === String(tahun).trim()) {
      return { peringkat: peringkat, totalSiswa: total };
    }
  }
  return null;
}

function hitungPeringkatKelas(namaSheetKelas, noIndukSiswa, semesterOverride, tahunOverride) {
  try {
    const siswaKelas = ambilSiswaPerKelas(namaSheetKelas);
    if (siswaKelas.length === 0) return { peringkat: "-", totalSiswa: 0 };

    const semesterAktif = semesterOverride || ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = tahunOverride || ambilVariabelSetting("tahun_pelajaran") || "";
    const semuaNilaiNR = ambilSemuaNilai().filter(r =>
      r.jenis === "NR" &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim()
    );

    const daftarTotalNilai = siswaKelas.map(s => {
      let total = 0, jumlahMapel = 0;
      semuaNilaiNR.filter(r => r.noInduk === s.noInduk).forEach(r => {
        const nilai = Number(r.nilai) || 0;
        if (nilai > 0) { total += nilai; jumlahMapel++; }
      });
      return { noInduk: s.noInduk, skor: jumlahMapel > 0 ? total / jumlahMapel : 0 };
    });

    daftarTotalNilai.sort((a, b) => b.skor - a.skor);

    let peringkatSiswa = -1;
    for (let k = 0; k < daftarTotalNilai.length; k++) {
      if (daftarTotalNilai[k].noInduk === String(noIndukSiswa).trim()) { peringkatSiswa = k + 1; break; }
    }

    return { peringkat: peringkatSiswa !== -1 ? peringkatSiswa : "-", totalSiswa: daftarTotalNilai.length };
  } catch (e) {
    return { peringkat: "-", totalSiswa: 0 };
  }
}

// 🆕 DIUBAH — versi untuk tampilan 10 besar (dipakai di halaman wali kelas)
function getPeringkatKelas(kelasBinaan) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelasBinaan);
    if (siswaKelas.length === 0) {
      return { success: false, message: "Kelas " + kelasBinaan.toUpperCase() + " tidak ditemukan atau kosong.", data: [] };
    }

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const semuaNilaiNR = ambilSemuaNilai().filter(r =>
      r.jenis === "NR" &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim()
    );

    const mapelSet = new Set(semuaNilaiNR.map(r => r.mapel));
    const totalSemuaMapel = mapelSet.size || 1;

    const listPeringkat = siswaKelas.map(s => {
      let totalNilai = 0;
      semuaNilaiNR.filter(r => r.noInduk === s.noInduk).forEach(r => { totalNilai += Number(r.nilai) || 0; });
      return { nama: s.nama, nis: s.noInduk, skor: totalNilai / totalSemuaMapel };
    });

    listPeringkat.sort((a, b) => b.skor - a.skor);
    return { success: true, data: listPeringkat.slice(0, 10) };
  } catch (err) {
    return { success: false, message: "Terjadi kesalahan di server: " + err.toString(), data: [] };
  }
}

// 🆕 BARU — Evaluasi syarat kenaikan kelas SELAIN peringkat: KKM per mapel +
// batas maksimal ketidakhadiran (kalau diatur). Ini dipakai bersama hasil
// hitungKenaikanKelas() (berbasis peringkat) — kalau ADA SATU SAJA syarat di
// sini tidak terpenuhi, keputusan akhirnya "TIDAK NAIK", mengalahkan hasil
// peringkat. Mudah ditambah kriteria baru nanti: tinggal tambah pengecekan
// baru di dalam fungsi ini, push alasan ke alasanTidakNaik kalau tidak lolos.
function evaluasiSyaratKenaikan(listNilaiMapel, absensi) {
  const alasanTidakNaik = [];

  // Syarat 1 (WAJIB): setiap mapel harus di atas KKM. "KKM" di sini memakai
  // rentang predikat "Kurang" yang SUDAH ada di sheet SETTING_PREDIKAT per
  // mapel (kolom B-C) — jadi tidak perlu kolom KKM baru, tinggal pakai yang
  // sudah dipakai untuk cetak predikat capaian.
  listNilaiMapel.forEach(m => {
    const predikat = ambilPredikatNilai(m.mapel, m.nilai);
    if (predikat === "Kurang") {
      alasanTidakNaik.push(`Nilai ${String(m.mapel).toUpperCase()} (${m.nilai}) belum mencapai KKM`);
    }
  });

  // Syarat 2 (OPSIONAL): batas maksimal ketidakhadiran tanpa keterangan (Alpa).
  // Cuma aktif kalau kunci "maks_alpa_kenaikan" diisi di SETTING_PREDIKAT —
  // kalau kosong/belum diisi, syarat ini dilewati (tidak memblokir kenaikan).
  const batasAlpaRaw = ambilVariabelSetting("maks_alpa_kenaikan");
  if (batasAlpaRaw) {
    const batasAlpa = Number(batasAlpaRaw);
    const totalAlpa = Number(absensi.alpa) || 0;
    if (!isNaN(batasAlpa) && totalAlpa > batasAlpa) {
      alasanTidakNaik.push(`Ketidakhadiran tanpa keterangan (${totalAlpa} hari) melebihi batas maksimal (${batasAlpa} hari)`);
    }
  }

  return { layakNaik: alasanTidakNaik.length === 0, alasanTidakNaik: alasanTidakNaik };
}

function hitungKenaikanKelas(kelasSekarang, peringkat) {
  try {
    if (peringkat === "-") return "Belum dapat ditentukan";

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("ATURAN_KENAIKAN");
    if (!sheet) return "Naik ke Kelas Selanjutnya";

    const data = sheet.getDataRange().getValues();
    const pgt = Number(peringkat);

    for (let i = 1; i < data.length; i++) {
      let klsSkarangSheet = String(data[i][0]).trim().toLowerCase();
      let pMin = Number(data[i][1]);
      let pMax = Number(data[i][2]);
      let ketNaik = String(data[i][3]).trim();

      if (klsSkarangSheet === String(kelasSekarang).trim().toLowerCase() && pgt >= pMin && pgt <= pMax) {
        return ketNaik;
      }
    }
    return "Naik ke Kelas Selanjutnya";
  } catch (e) { return "Naik ke Kelas Selanjutnya"; }
}

// ============================================================================
// SETTING & PREDIKAT (tidak diubah — tidak bergantung sheet per kelas)
// ============================================================================

// 🆕 BARU — samakan format semester sebelum dibandingkan. "2", "2 (Genap)",
// "Semester 2" dianggap SAMA (cukup cocok angkanya) — supaya dropdown pilih
// semester di Admin (yang cuma berisi angka) tetap cocok dengan data NILAI
// yang tersimpan dengan teks lengkap dari SETTING_PREDIKAT (mis. "2 (Genap)").
function normalisasiSemester(semester) {
  const cocok = String(semester || "").match(/[12]/);
  return cocok ? cocok[0] : String(semester || "").trim();
}

function ambilVariabelSetting(kunci) {
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("SETTING_PREDIKAT");
    if (!sheet) return "";
    const data = sheet.getDataRange().getValues();
    for (let i = 0; i < data.length; i++) {
      if (data[i][11] && String(data[i][11]).trim().toLowerCase() === kunci.toLowerCase()) {
        return String(data[i][12]).trim();
      }
    }
    return "";
  } catch (e) { return ""; }
}

// 🆕 BARU — kebalikan dari ambilVariabelSetting: tulis/update 1 pasangan
// kunci-nilai di kolom L/M sheet SETTING_PREDIKAT. Kalau kuncinya belum ada,
// otomatis ditambahkan sebagai baris baru.
function simpanVariabelSetting(kunci, nilai) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("SETTING_PREDIKAT");
  if (!sheet) throw new Error("Sheet SETTING_PREDIKAT tidak ditemukan.");

  const data = sheet.getDataRange().getValues();
  for (let i = 0; i < data.length; i++) {
    if (data[i][11] && String(data[i][11]).trim().toLowerCase() === String(kunci).toLowerCase()) {
      sheet.getRange(i + 1, 13).setValue(nilai);
      return;
    }
  }
  // Kunci belum ada — tambahkan baris baru (kolom L = kunci, kolom M = nilai)
  const barisBaru = Array(11).fill("");
  barisBaru.push(kunci, nilai);
  sheet.appendRow(barisBaru);
}

// 🆕 BARU — dipanggil dari Admin Dashboard untuk mengganti semester & tahun
// ajaran AKTIF (yang menentukan nilai baru masuk sebagai semester berapa).
// Ini menggantikan cara lama (edit manual sel di sheet SETTING_PREDIKAT).
function simpanSemesterAktif(semester, tahun) {
  try {
    if (!semester || !tahun) return "❌ Semester dan Tahun Ajaran wajib diisi.";
    simpanVariabelSetting("semester", semester);
    simpanVariabelSetting("tahun_pelajaran", tahun);
    return `✅ Semester aktif sekarang: Semester ${semester}, Tahun Ajaran ${tahun}. Nilai baru yang diisi guru mulai sekarang akan tercatat sebagai semester ini.`;
  } catch (e) {
    return "❌ Gagal mengubah semester aktif: " + e.toString();
  }
}

function ambilPredikatNilai(namaMapel, nilaiSiswa) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("SETTING_PREDIKAT");

    if (!sheet) {
      return nilaiSiswa >= 80 ? "Sangat Baik" : nilaiSiswa >= 70 ? "Baik" : nilaiSiswa >= 60 ? "Cukup" : "Kurang";
    }

    const data = sheet.getDataRange().getValues();
    let rowSetting = null;
    const cleanMapel = String(namaMapel).trim().toLowerCase();

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim().toLowerCase() === cleanMapel) { rowSetting = data[i]; break; }
    }
    if (!rowSetting) {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim().toLowerCase() === "default") { rowSetting = data[i]; break; }
      }
    }
    if (!rowSetting) return "Cukup";

    const skor = Number(nilaiSiswa) || 0;
    if (skor >= rowSetting[1] && skor <= rowSetting[2]) return "Kurang";
    if (skor >= rowSetting[3] && skor <= rowSetting[4]) return "Cukup";
    if (skor >= rowSetting[5] && skor <= rowSetting[6]) return "Baik";
    if (skor >= rowSetting[7] && skor <= rowSetting[8]) return "Sangat Baik";
    return "Cukup";
  } catch (e) { return "Cukup"; }
}

// ============================================================================
// CETAK RAPOR
// ============================================================================

// 🆕 DIUBAH — identitas dari cariIdentitasSiswa (otomatis fallback ke ARSIP_SISWA
// untuk siswa mutasi/lulus), nilai dari NILAI, absensi dari ABSENSI. Sekarang
// terima semesterOverride/tahunOverride supaya bisa cetak ulang rapor semester
// LALU, bukan cuma semester yang sedang aktif.
function getStructureRaporSiswa(kelas, noInduk, semuaNilaiCache, semesterOverride, tahunOverride) {
  try {
    const identitasSiswa = cariIdentitasSiswa(noInduk);
    if (!identitasSiswa.ditemukan) {
      return { success: false, message: "Siswa dengan No Induk tersebut tidak ditemukan." };
    }

    const headerIdentitas = identitasSiswa.header;
    const rowSiswa = identitasSiswa.row;
    const idxKelasIdentitas = headerIdentitas.indexOf("KELAS");
    const idxNisn = headerIdentitas.indexOf("NISN");
    const idxNoIndukIdentitas = headerIdentitas.indexOf("NO INDUK");
    const kelasSiswa = kelas || rowSiswa[idxKelasIdentitas];

    const thnAjaran = tahunOverride || ambilVariabelSetting("tahun_pelajaran") || "2026/2027";
    const smstrAktif = semesterOverride || ambilVariabelSetting("semester") || "2 (Genap)";
    const limitPeringkat = Number(ambilVariabelSetting("batasan_peringkat_rapor")) || 10;

    // 🆕 Cek dulu apakah peringkat semester ini SUDAH dibekukan permanen (arsip).
    // Kalau sudah, pakai itu (fakta tetap, tidak berubah walau roster berubah).
    // Kalau belum (semester masih berjalan), hitung langsung seperti biasa.
    const peringkatArsip = cariPeringkatArsip(noInduk, smstrAktif, thnAjaran);
    const dataPeringkat = peringkatArsip || hitungPeringkatKelas(kelasSiswa, noInduk, smstrAktif, thnAjaran);

    // 🆕 Saklar tampilkan/sembunyikan peringkat — atur di SETTING_PREDIKAT,
    // kunci "tampilkan_peringkat", isi "tidak" untuk menyembunyikan. Default
    // tetap tampil (kompatibel dengan sebelumnya) kalau kunci ini belum diisi.
    const tampilkanPeringkatSetting = String(ambilVariabelSetting("tampilkan_peringkat") || "ya").trim().toLowerCase();
    const peringkatDiaktifkan = tampilkanPeringkatSetting !== "tidak" && tampilkanPeringkatSetting !== "no";

    let peringkatTampil = "";
    if (peringkatDiaktifkan && dataPeringkat.peringkat !== "-" && dataPeringkat.peringkat <= limitPeringkat) {
      peringkatTampil = dataPeringkat.peringkat + " dari " + dataPeringkat.totalSiswa + " Siswa";
    }

    // --- Nilai per mapel, dari NILAI (+ NILAI_ARSIP kalau semuaNilaiCache tidak dioper) ---
    // 🆕 DIPINDAH ke atas (sebelum hitung kenaikan kelas) — supaya bisa dipakai
    // sebagai salah satu syarat kenaikan kelas (KKM per mapel) di bawah.
    const semuaNilai = semuaNilaiCache || ambilSemuaNilai();
    const nilaiNRSiswa = semuaNilai.filter(r =>
      r.noInduk === String(noInduk).trim() &&
      r.jenis === "NR" &&
      normalisasiSemester(r.semester) === normalisasiSemester(smstrAktif) &&
      String(r.tahun).trim() === String(thnAjaran).trim()
    );

    // 🆕 BARU — kalau ada nilai Remedial untuk mapel ini, itu yang dipakai
    // sebagai nilai FINAL (menggantikan NR asli) — baik untuk ditampilkan di
    // rapor maupun untuk pengecekan syarat KKM kenaikan kelas di bawah.
    const nilaiRemedialSiswa = semuaNilai.filter(r =>
      r.noInduk === String(noInduk).trim() &&
      r.jenis === "Remedial" &&
      normalisasiSemester(r.semester) === normalisasiSemester(smstrAktif) &&
      String(r.tahun).trim() === String(thnAjaran).trim()
    );

    const listNilaiMapel = nilaiNRSiswa.map(r => {
      const namaMapel = r.mapel;
      const entryRemedial = nilaiRemedialSiswa.find(x => String(x.mapel).trim() === String(namaMapel).trim());
      const nilaiAsli = r.nilai || 0;
      // 🆕 DIUBAH — sesuai kesepakatan: nilai final = rata-rata NR asli + remedial
      // (bukan ganti penuh lagi), supaya nilai remedial tidak harus setinggi
      // sendirian untuk bisa melewati KKM.
      const nilaiRapor = entryRemedial
        ? Number(((nilaiAsli + Number(entryRemedial.nilai)) / 2).toFixed(2))
        : nilaiAsli;
      const capaianSiswa = cariCapaianUmum(namaMapel, kelasSiswa, smstrAktif, thnAjaran);

      let deskripsiFinal = "-";
      if (capaianSiswa && capaianSiswa !== "-") {
        let predikat = ambilPredikatNilai(namaMapel, nilaiRapor);
        deskripsiFinal = `Menunjukkan penguasaan yang ${predikat} dalam hal ${capaianSiswa}`;
      }

      return {
        mapel: namaMapel,
        nilai: nilaiRapor,
        capaian: deskripsiFinal,
        // 🆕 info tambahan (opsional dipakai template): tanda kalau nilai ini
        // hasil remedial, bukan nilai asli — biar transparan kalau dicetak
        remedial: !!entryRemedial,
        nilaiSebelumRemedial: entryRemedial ? nilaiAsli : null
      };
    });

    // --- Absensi & catatan wali, dari ABSENSI ---
    // 🆕 DIPINDAH ke atas juga, alasan sama (jadi syarat kenaikan kelas)
    const petaAbsensi = ambilPetaAbsensi(smstrAktif, thnAjaran);
    const absenSiswa = petaAbsensi[String(noInduk).trim()] || {};
    const absensi = { sakit: absenSiswa.sakit || 0, izin: absenSiswa.izin || 0, alpa: absenSiswa.alpa || 0 };
    const catatanWali = absenSiswa.catatan || "";

    // 🆕 BARU — keputusan naik/tidak sekarang gabungan: peringkat (aturan lama,
    // dari ATURAN_KENAIKAN) DIGABUNG dengan syarat KKM per mapel + batas
    // ketidakhadiran (kalau diatur). Kalau ADA SATU SAJA mapel di bawah KKM,
    // atau ketidakhadiran melebihi batas, keputusan "TIDAK NAIK" ini
    // MENGALAHKAN hasil perhitungan peringkat di atas.
    let infoKenaikan = "";
    if (smstrAktif.toLowerCase().includes("2") || smstrAktif.toLowerCase().includes("genap")) {
      infoKenaikan = hitungKenaikanKelas(kelasSiswa, dataPeringkat.peringkat);

      const evaluasiSyarat = evaluasiSyaratKenaikan(listNilaiMapel, absensi);
      if (!evaluasiSyarat.layakNaik) {
        infoKenaikan = "TIDAK NAIK KELAS — " + evaluasiSyarat.alasanTidakNaik.join("; ");
      }
    }

    let faseTampil = "FASE D";
    if (String(kelasSiswa).toLowerCase().includes("7")) faseTampil = ambilVariabelSetting("fase_d_kelas_7") || "FASE D";
    if (String(kelasSiswa).toLowerCase().includes("8")) faseTampil = ambilVariabelSetting("fase_d_kelas_8") || "FASE D";
    if (String(kelasSiswa).toLowerCase().includes("9")) faseTampil = ambilVariabelSetting("fase_d_kelas_9") || "FASE D";

    // --- Pencarian TTD Wali Kelas & Kepala Sekolah (LOGIKA SAMA PERSIS SEPERTI ASLI) ---
    const dbSheet = SpreadsheetApp.getActive();
    let linkTtdWali = "";
    let namaWaliKelas = "";

    try {
      const sheetGuru = dbSheet.getSheetByName("Guru_Mapel");
      if (sheetGuru) {
        const dataGuru = sheetGuru.getDataRange().getValues();
        let kelasTarget = String(kelasSiswa).trim().toLowerCase();

        for (let g = 1; g < dataGuru.length; g++) {
          let waliKelasDi = String(dataGuru[g][7]).trim().toLowerCase();

          if (waliKelasDi === kelasTarget || waliKelasDi.startsWith(kelasTarget)) {
            namaWaliKelas = String(dataGuru[g][1]).trim();

            let rawUrl = String(dataGuru[g][8]).trim();
            if (rawUrl && rawUrl.includes("drive.google.com")) {
              let fileId = rawUrl.match(/\/d\/([a-zA-Z0-9-_]+)/) || rawUrl.match(/id=([a-zA-Z0-9-_]+)/);
              if (fileId && fileId[1]) {
                linkTtdWali = "https://lh3.googleusercontent.com/d/" + fileId[1];
              }
            }
            break;
          }
        }
      }
    } catch (e) { /* fallback error */ }

    if (!namaWaliKelas || namaWaliKelas === "Wali Kelas") {
      namaWaliKelas = "Wali Kelas " + String(kelasSiswa).toUpperCase();
    }

    let namaKepsek = "Ahmad Erfan, S.Pd.";
    let linkTtdKepsek = "";

    try {
      const sheetSetting = dbSheet.getSheetByName("SETTING_PREDIKAT");
      if (sheetSetting) {
        const dataSetting = sheetSetting.getDataRange().getValues();
        for (let s = 0; s < dataSetting.length; s++) {
          let kunci = String(dataSetting[s][11]).trim().toLowerCase();
          let nilai = String(dataSetting[s][12]).trim();

          if (kunci === "nama_kepala_sekolah") namaKepsek = nilai;
          if (kunci === "link_ttd_kepala_sekolah") {
            if (nilai.includes("drive.google.com")) {
              let fileIdKepsek = nilai.match(/\/d\/([a-zA-Z0-9-_]+)/) || nilai.match(/id=([a-zA-Z0-9-_]+)/);
              if (fileIdKepsek && fileIdKepsek[1]) {
                linkTtdKepsek = "https://lh3.googleusercontent.com/d/" + fileIdKepsek[1];
              }
            }
          }
        }
      }
    } catch (e) { /* fallback */ }

    // --- Identitas ---
    const idxNamaAyah = headerIdentitas.indexOf("NAMA AYAH");

    const identitas = {
      no: rowSiswa[0],
      nama: rowSiswa[1],
      nisn: idxNisn !== -1 ? rowSiswa[idxNisn] : "-",
      noInduk: rowSiswa[idxNoIndukIdentitas],
      namaOrangTua: idxNamaAyah !== -1 && rowSiswa[idxNamaAyah] ? rowSiswa[idxNamaAyah] : "-",
      kelas: String(kelasSiswa).toUpperCase(),
      fase: faseTampil,
      tahunPelajaran: thnAjaran,
      semester: smstrAktif,
      tanggalRapor: (function () {
        let val = ambilVariabelSetting("tanggal_rapor");
        if (val instanceof Date) {
          return Utilities.formatDate(val, Session.getScriptTimeZone(), "d MMMM yyyy");
        }
        return val || "22 Juni 2026";
      })(),
      ranking: peringkatTampil,
      kenaikan: infoKenaikan,
      namaWali: namaWaliKelas,
      ttdWali: linkTtdWali,
      namaKepsek: namaKepsek,
      ttdKepsek: linkTtdKepsek,
      // 🆕 info tambahan: kelihatan jelas kalau ini siswa arsip (mutasi/lulus)
      statusSiswa: identitasSiswa.sumber === "arsip" ? "Arsip (Mutasi/Lulus)" : "Aktif"
    };

    return { success: true, identitas: identitas, nilai: listNilaiMapel, absensi: absensi, catatanWali: catatanWali };

  } catch (error) {
    return { success: false, message: "Error: " + error.toString() };
  }
}

// 🆕 DIUBAH — terima semesterOverride/tahunOverride, diteruskan ke
// getStructureRaporSiswa supaya bisa cetak massal semester ARSIP/lampau juga.
function downloadPdfMassalSatuKelas(kelas, semesterOverride, tahunOverride) {
  try {
    if (!kelas) return { success: false, message: "Nama kelas belum dipilih!" };

    const hasilSiswa = ambilSiswaPerKelas(kelas);
    if (hasilSiswa.length === 0) {
      return { success: false, message: "Kelas " + kelas + " tidak ditemukan atau kosong." };
    }

    let kumpulanRaporData = [];
    // 🆕 baca NILAI (+ arsip) SEKALI di sini, dipakai ulang untuk semua siswa di
    // bawah — sebelumnya tiap siswa baca ulang seluruh sheet NILAI sendiri-sendiri,
    // jadi makin banyak siswa/baris NILAI, makin lambat. Sekarang cuma 1x baca.
    const semuaNilaiCache = ambilSemuaNilai();

    for (let i = 0; i < hasilSiswa.length; i++) {
      const noIndukSiswa = hasilSiswa[i].noInduk;
      if (!noIndukSiswa) continue;

      try {
        let dataRaporSiswa = getStructureRaporSiswa(kelas, noIndukSiswa, semuaNilaiCache, semesterOverride, tahunOverride);
        if (dataRaporSiswa && dataRaporSiswa.success) {
          kumpulanRaporData.push(dataRaporSiswa);
        }
      } catch (err) {
        console.log("Siswa skip: " + noIndukSiswa);
      }
    }

    if (kumpulanRaporData.length === 0) {
      return { success: false, message: "Gagal mengumpulkan data siswa kelas " + kelas };
    }

    const htmlTemplate = HtmlService.createTemplateFromFile("TemplateRaporMassal");
    htmlTemplate.kumpulanRapor = kumpulanRaporData;
    const htmlKontenUtuh = htmlTemplate.evaluate().getContent();

    return {
      success: true,
      isHtmlOnly: true,
      htmlData: htmlKontenUtuh,
      filename: "Rapor_Massal_Kelas_" + kelas.toUpperCase()
    };

  } catch (error) {
    return { success: false, message: "Eror backend: " + error.toString() };
  }
}

// ============================================================================
// 🆕 BARU — LOGIKA UNTUK FASE 3 (backend disiapkan sekarang, tampilan menyusul)
// ============================================================================

// Cek kelengkapan nilai NR per mapel untuk 1 kelas — dipakai sebagai preview
// sebelum admin klik "download PDF massal", supaya tidak cetak rapor yang
// datanya belum lengkap. Baru dipanggil dari tampilan pas Fase 3.
function previewKelengkapanKelas(kelas) {
  try {
    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) {
      return { success: false, message: "Kelas " + kelas + " tidak ditemukan atau kosong di " + SHEET_MASTER + "." };
    }

    const semesterAktif = ambilVariabelSetting("semester") || "1";
    const tahunAjaranAktif = ambilVariabelSetting("tahun_pelajaran") || "";
    const semuaNilaiNR = ambilSemuaNilai().filter(r =>
      r.jenis === "NR" &&
      normalisasiSemester(r.semester) === normalisasiSemester(semesterAktif) &&
      String(r.tahun).trim() === String(tahunAjaranAktif).trim()
    );

    // Ambil semua mapel yang seharusnya diajarkan di kelas ini (dari Guru_Mapel,
    // dengan pemecahan "|" per mapel — sama seperti perbaikan di simpanCapaianUmum)
    const sheetGuru = SpreadsheetApp.getActive().getSheetByName(SHEET_GURU);
    const dataGuru = sheetGuru.getDataRange().getValues();
    const daftarMapelKelasIni = new Set();

    for (let i = 1; i < dataGuru.length; i++) {
      const daftarMapelGuru = String(dataGuru[i][4] || "").split("|").map(m => m.trim());
      const daftarKelasPerMapel = String(dataGuru[i][5] || "").split("|").map(k => k.trim());
      daftarMapelGuru.forEach((mp, idx) => {
        if (!mp) return;
        const kelasUntukMapelIni = (daftarKelasPerMapel[idx] || "").split(",").map(k => k.trim().toLowerCase());
        if (kelasUntukMapelIni.includes(String(kelas).trim().toLowerCase())) {
          daftarMapelKelasIni.add(mp);
        }
      });
    }

    const totalSiswa = siswaKelas.length;
    const ringkasan = Array.from(daftarMapelKelasIni).map(mapel => {
      const noIndukTerisi = new Set(semuaNilaiNR.filter(r => String(r.mapel).trim() === mapel).map(r => r.noInduk));
      const jumlahTerisi = siswaKelas.filter(s => noIndukTerisi.has(s.noInduk)).length;
      return { mapel: mapel, terisi: jumlahTerisi, total: totalSiswa, lengkap: jumlahTerisi === totalSiswa };
    });

    return {
      success: true,
      kelas: kelas,
      totalSiswa: totalSiswa,
      ringkasan: ringkasan,
      semuaLengkap: ringkasan.length > 0 && ringkasan.every(r => r.lengkap)
    };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  }
}

// Riwayat lengkap nilai 1 siswa (aktif ATAU arsip/mutasi/lulus), dikelompokkan
// per semester+tahun ajaran. Dicari lewat No Induk, bukan per kelas — karena
// NILAI/NILAI_ARSIP tidak menyimpan "kelas saat itu" per baris, jadi mencari
// per siswa jauh lebih akurat dibanding coba mengelompokkan ulang per kelas
// lama (kelas siswa bisa sudah berubah sejak semester itu berjalan).
function ambilRiwayatNilaiSiswa(noInduk) {
  try {
    const identitas = cariIdentitasSiswa(noInduk);
    if (!identitas.ditemukan) {
      return { success: false, message: "Siswa dengan No Induk tersebut tidak ditemukan." };
    }

    const idxNama = identitas.header.indexOf("NAMA");
    const semuaNilai = ambilSemuaNilai().filter(r => r.noInduk === String(noInduk).trim());

    const perSemester = {};
    semuaNilai.forEach(r => {
      const kunci = (r.tahun || "-") + " · Semester " + (r.semester || "-");
      if (!perSemester[kunci]) perSemester[kunci] = [];
      perSemester[kunci].push({ mapel: r.mapel, jenis: r.jenis, nilai: r.nilai });
    });

    return {
      success: true,
      nama: identitas.row[idxNama],
      noInduk: noInduk,
      statusSiswa: identitas.sumber === "arsip" ? "Arsip (Mutasi/Lulus)" : "Aktif",
      riwayat: perSemester
    };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  }
}
// ============================================================================
// Panggil ini SETELAH semua rapor semester berjalan sudah dicetak & aman.
// Yang terjadi: seluruh baris di NILAI & ABSENSI dipindah ke NILAI_ARSIP /
// ABSENSI_ARSIP, lalu NILAI & ABSENSI dikosongkan lagi (cuma sisa header).
// Data lama TETAP bisa dibaca untuk cetak ulang rapor (lihat ambilSemuaNilai
// dan ambilPetaAbsensi yang sudah baca gabungan aktif+arsip), tapi tidak lagi
// ikut dipindai saat menyimpan nilai semester baru — jadi tabel kerja tetap
// ramping & cepat, riwayat tetap aman.
//
// Untuk memanggil dari Admin.html, tambahkan tombol lalu:
//   google.script.run.withSuccessHandler(msg => alert(msg)).arsipkanSemester();
function arsipkanSemester() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.getActive();
    let totalNilai = 0, totalAbsensi = 0;

    // 🆕 PENTING: simpan snapshot peringkat SEBELUM nilai dipindah/dikosongkan,
    // supaya peringkat semester ini "dibekukan" permanen — tidak lagi berubah
    // walau nanti ada siswa pindah/keluar dari kelasnya saat ini.
    const semesterYangDiarsipkan = ambilVariabelSetting("semester") || "1";
    const tahunYangDiarsipkan = ambilVariabelSetting("tahun_pelajaran") || "";
    const totalPeringkatDisimpan = simpanPeringkatArsipSemuaKelas(semesterYangDiarsipkan, tahunYangDiarsipkan);

    const sheetNilai = ss.getSheetByName(SHEET_NILAI);
    if (sheetNilai && sheetNilai.getLastRow() > 1) {
      const data = sheetNilai.getRange(2, 1, sheetNilai.getLastRow() - 1, 7).getValues();
      let arsip = ss.getSheetByName(SHEET_NILAI_ARSIP);
      if (!arsip) {
        arsip = ss.insertSheet(SHEET_NILAI_ARSIP);
        arsip.appendRow(["No Induk", "Mapel", "Jenis", "Semester", "Tahun Ajaran", "Nilai", "Terakhir Diubah"]);
      }
      arsip.getRange(arsip.getLastRow() + 1, 1, data.length, 7).setValues(data);
      sheetNilai.deleteRows(2, sheetNilai.getLastRow() - 1);
      totalNilai = data.length;
    }

    const sheetAbsensi = ss.getSheetByName(SHEET_ABSENSI);
    if (sheetAbsensi && sheetAbsensi.getLastRow() > 1) {
      const data = sheetAbsensi.getRange(2, 1, sheetAbsensi.getLastRow() - 1, 8).getValues();
      let arsip = ss.getSheetByName(SHEET_ABSENSI_ARSIP);
      if (!arsip) {
        arsip = ss.insertSheet(SHEET_ABSENSI_ARSIP);
        arsip.appendRow(["No Induk", "Semester", "Tahun Ajaran", "Sakit", "Izin", "Alpa", "Catatan", "Terakhir Diubah"]);
      }
      arsip.getRange(arsip.getLastRow() + 1, 1, data.length, 8).setValues(data);
      sheetAbsensi.deleteRows(2, sheetAbsensi.getLastRow() - 1);
      totalAbsensi = data.length;
    }

    return `✅ Arsip berhasil: ${totalNilai} baris nilai, ${totalAbsensi} baris absensi, dan peringkat ${totalPeringkatDisimpan} siswa (dibekukan permanen) berhasil diarsipkan. NILAI dan ABSENSI sudah dikosongkan, siap dipakai semester baru. (CP_MAPEL tidak diarsipkan otomatis — hanya beberapa baris, aman dibiarkan menumpuk per semester.)`;
  } catch (e) {
    return "❌ Gagal mengarsipkan: " + e.message;
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 🆕 BARU — PEMBERSIH SATU KALI (jalankan manual dari editor Apps Script kalau perlu)
// ============================================================================
// Menghapus baris lama berjenis "Capaian Umum" yang masih tersisa di NILAI dari
// sebelum CP dipindah ke CP_MAPEL. Jalankan SEKALI SAJA (klik ▶ Run di editor
// Apps Script, pilih fungsi ini), tidak dipanggil otomatis dari web app manapun.
function bersihkanCapaianLamaDariNilai() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(SHEET_NILAI);
  if (!sheet || sheet.getLastRow() < 2) return "Tidak ada data di NILAI.";

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  const sisa = data.filter(row => String(row[2]).trim() !== "Capaian Umum");
  const jumlahDihapus = data.length - sisa.length;

  sheet.deleteRows(2, sheet.getLastRow() - 1);
  if (sisa.length > 0) {
    sheet.getRange(2, 1, sisa.length, 7).setValues(sisa);
  }

  return `✅ Selesai. ${jumlahDihapus} baris "Capaian Umum" lama dihapus dari NILAI. Sisa ${sisa.length} baris nilai TP/NR tetap aman.`;
}

// ============================================================================
// 🆕 BARU — CETAK SEMESTER LALU (LEGGER + PILIH SEMESTER)
// ============================================================================

// Ambil semester/tahun yang SEDANG aktif — dipakai Admin.html untuk nilai
// default di dropdown pilihan semester (supaya tidak perlu diketik manual).
function ambilSemesterTahunAktif() {
  return {
    semester: ambilVariabelSetting("semester") || "1",
    tahun: ambilVariabelSetting("tahun_pelajaran") || ""
  };
}

// 🆕 BARU — ubah semester/tahun AKTIF langsung dari Admin Dashboard, supaya
// admin tidak perlu lagi buka sheet SETTING_PREDIKAT secara manual. Ini yang
// menentukan ke semester mana nilai baru tersimpan, dan kapan TTD Kepala
// Sekolah + info kenaikan kelas otomatis tampil di rapor (semester 2/genap).
function simpanSemesterAktif(semester, tahun) {
  try {
    if (!semester || !tahun) return "❌ Semester dan Tahun Ajaran wajib diisi.";

    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("SETTING_PREDIKAT");
    if (!sheet) return "❌ Sheet SETTING_PREDIKAT tidak ditemukan.";

    const data = sheet.getDataRange().getValues();
    let barisSemester = -1, barisTahun = -1;

    for (let i = 0; i < data.length; i++) {
      const kunci = String(data[i][11] || "").trim().toLowerCase();
      if (kunci === "semester") barisSemester = i + 1;
      if (kunci === "tahun_pelajaran") barisTahun = i + 1;
    }

    if (barisSemester !== -1) {
      sheet.getRange(barisSemester, 13).setValue(String(semester));
    } else {
      const baris = sheet.getLastRow() + 1;
      sheet.getRange(baris, 12).setValue("semester");
      sheet.getRange(baris, 13).setValue(String(semester));
    }

    if (barisTahun !== -1) {
      sheet.getRange(barisTahun, 13).setValue(tahun);
    } else {
      const baris = sheet.getLastRow() + 1;
      sheet.getRange(baris, 12).setValue("tahun_pelajaran");
      sheet.getRange(baris, 13).setValue(tahun);
    }

    return `✅ Semester aktif berhasil diubah menjadi Semester ${semester}, Tahun Ajaran ${tahun}. Semua input nilai baru sekarang akan tersimpan ke semester ini.`;
  } catch (e) {
    return "❌ Gagal menyimpan semester aktif: " + e.message;
  }
}

// Cetak Legger: rekap nilai NR 1 kelas x 1 semester dalam 1 tabel (gaya buku
// induk/legger sekolah). Mengembalikan HTML siap cetak (pola sama seperti
// downloadPdfMassalSatuKelas), supaya tidak perlu bikin file template baru.
function cetakLegger(kelas, semester, tahun) {
  try {
    if (!kelas) return { success: false, message: "Kelas belum dipilih." };
    if (!semester || !tahun) return { success: false, message: "Semester dan Tahun Ajaran wajib diisi." };

    const siswaKelas = ambilSiswaPerKelas(kelas);
    if (siswaKelas.length === 0) {
      return { success: false, message: "Kelas " + kelas + " tidak ditemukan atau kosong di " + SHEET_MASTER + "." };
    }

    const semuaNilai = ambilSemuaNilai().filter(r =>
      r.jenis === "NR" &&
      normalisasiSemester(r.semester) === normalisasiSemester(semester) &&
      String(r.tahun).trim() === String(tahun).trim()
    );

    // 🆕 kalau ada nilai Remedial untuk mapel+siswa itu, pakai itu sebagai
    // nilai final di legger juga — konsisten dengan yang dipakai di rapor
    const semuaRemedial = ambilSemuaNilai().filter(r =>
      r.jenis === "Remedial" &&
      normalisasiSemester(r.semester) === normalisasiSemester(semester) &&
      String(r.tahun).trim() === String(tahun).trim()
    );

    const daftarMapel = Array.from(new Set(semuaNilai.map(r => String(r.mapel).trim()))).sort();

    if (daftarMapel.length === 0) {
      return { success: false, message: "Belum ada data nilai (NR) untuk kelas " + kelas.toUpperCase() + ", semester " + semester + ", tahun " + tahun + "." };
    }

    const theadMapel = daftarMapel.map(mp => `<th>${mp}</th>`).join("");

    const tbodyRows = siswaKelas.map((s, idx) => {
      let nilaiValid = [];
      const selMapel = daftarMapel.map(mp => {
        const entry = semuaNilai.find(r => r.noInduk === s.noInduk && r.mapel === mp);
        const entryRemedial = semuaRemedial.find(r => r.noInduk === s.noInduk && r.mapel === mp);
        const nilaiAsliLegger = entry ? Number(entry.nilai) || 0 : "";
        // 🆕 DIUBAH — konsisten dengan rapor: rata-rata NR asli + remedial
        const nilai = entryRemedial && nilaiAsliLegger !== ""
          ? Number(((nilaiAsliLegger + Number(entryRemedial.nilai)) / 2).toFixed(2))
          : (entryRemedial ? Number(entryRemedial.nilai) : nilaiAsliLegger);
        if (nilai !== "") nilaiValid.push(nilai);
        const tandaR = entryRemedial ? ` <span title="Nilai setelah remedial" style="color:#b45309;">*</span>` : "";
        return `<td class="text-center">${nilai !== "" ? nilai : "-"}${tandaR}</td>`;
      }).join("");
      const rataRata = nilaiValid.length > 0 ? (nilaiValid.reduce((a, b) => a + b, 0) / nilaiValid.length).toFixed(2) : "-";
      return `<tr><td class="text-center">${idx + 1}</td><td>${s.nama}</td><td class="text-center">${s.noInduk}</td>${selMapel}<td class="text-center fw-bold">${rataRata}</td></tr>`;
    }).join("");

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Legger ${kelas.toUpperCase()}</title>
      <style>
        @page { size: A4 landscape; margin: 10mm; }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        body { font-family: Arial, sans-serif; font-size: 11px; color:#111; }
        h3 { text-align:center; margin-bottom: 2px; font-family: Arial, sans-serif; }
        p.sub { text-align:center; margin-top:0; color:#444; }
        table { width:100%; border-collapse: collapse; margin-top: 16px; }
        th, td { border: 1px solid #000; padding: 4px 6px; }
        th { background: #F3E4C4; }
        .btn-print { margin: 10px auto 4px; display:block; padding: 8px 20px; background:#1E2A4A; color:#fff; border:none; border-radius:6px; font-weight:bold; cursor:pointer; }
        @media print { .no-print { display:none; } }
      </style></head>
      <body>
        <button class="btn-print no-print" onclick="window.print()">🖨️ Cetak Legger</button>
        <h3>LEGGER / DAFTAR NILAI KELAS ${kelas.toUpperCase()}</h3>
        <p class="sub">Semester ${semester} &mdash; Tahun Ajaran ${tahun}</p>
        <table>
          <thead><tr><th>No</th><th>Nama Siswa</th><th>No Induk</th>${theadMapel}<th>Rata-Rata</th></tr></thead>
          <tbody>${tbodyRows}</tbody>
        </table>
        <p style="margin-top:6px; font-size:10px; color:#555;">* nilai setelah remedial (nilai final yang dipakai, bukan nilai sebelum perbaikan)</p>
      </body></html>`;

    return {
      success: true,
      isHtmlOnly: true,
      htmlData: html,
      filename: "Legger_" + kelas.toUpperCase() + "_Sem" + semester
    };
  } catch (e) {
    return { success: false, message: "Eror: " + e.toString() };
  }
}