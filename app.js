/* =========================================================
   NFC Yoklama PWA — Son sürüm
   ========================================================= */
const DB_KEY = "yoklama_pwa_v1";
const HAFTA_SAYISI = 14;

/* ---------- Platform algılama ---------- */
const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const nfcDesteklenir = "NDEFReader" in window;

/* ---------- Veritabanı ---------- */
function defaultDB() {
  return {
    dersler: Array.from({ length: 5 }, (_, i) => ({ id: `ders_${i + 1}`, ad: `Ders ${i + 1}` })),
    ogrenciler: [],
    yoklamalar: []
  };
}
function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) { const d = defaultDB(); saveDB(d); return d; }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.dersler)) return defaultDB();
    return parsed;
  } catch (e) {
    console.error("DB okuma hatası:", e);
    return defaultDB();
  }
}
function saveDB(db) { localStorage.setItem(DB_KEY, JSON.stringify(db)); }
function initDB() { if (!localStorage.getItem(DB_KEY)) saveDB(defaultDB()); }

/* ---------- Yardımcılar ---------- */
function normalizeUid(u) { return String(u || "").replace(/[^a-fA-F0-9]/g, "").toLowerCase(); }
function uid(prefix) { return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`; }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[m]);
}
let toastTimer = null;
function showToast(msg, type = "info") {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

/* ---------- Sekme ---------- */
function switchTab(name) {
  document.querySelectorAll(".tab-panel").forEach(el =>
    el.classList.toggle("active", el.id === `panel-${name}`));
  document.querySelectorAll(".tab-btn").forEach(el =>
    el.classList.toggle("active", el.dataset.tab === name));
  if (name !== "yoklama") nfcTaramayiDurdur();
  if (name === "yoklama") renderYoklamaListesi();
  if (name === "rapor") renderRapor(document.getElementById("raporDersSelect").value);
  if (name === "ayarlar") renderDersListesi();
}

/* ---------- Select'ler ---------- */
function populateDersSelects() {
  const db = loadDB();
  ["yoklamaDersSelect", "raporDersSelect"].forEach(id => {
    const sel = document.getElementById(id);
    const prev = sel.value;
    sel.innerHTML = db.dersler.map(d =>
      `<option value="${d.id}">${escapeHtml(d.ad)}</option>`).join("");
    if (prev && db.dersler.some(d => d.id === prev)) sel.value = prev;
  });
  const hs = document.getElementById("yoklamaHaftaSelect");
  const prevH = hs.value;
  hs.innerHTML = Array.from({ length: HAFTA_SAYISI }, (_, i) =>
    `<option value="${i + 1}">Hafta ${i + 1}</option>`).join("");
  if (prevH) hs.value = prevH;
}

/* ---------- Yoklama Listesi ---------- */
function renderYoklamaListesi() {
  const db = loadDB();
  const dersId = document.getElementById("yoklamaDersSelect").value;
  const hafta = Number(document.getElementById("yoklamaHaftaSelect").value);
  const list = document.getElementById("yoklamaListesi");
  const sayac = document.getElementById("yoklamaSayac");

  if (!dersId || !hafta) {
    list.innerHTML = `<li class="empty">Ders ve hafta seçin.</li>`;
    sayac.textContent = "0 / 0";
    return;
  }
  const ogrenciler = db.ogrenciler.filter(o => o.dersId === dersId);
  if (!ogrenciler.length) {
    list.innerHTML = `<li class="empty">Bu derste kayıtlı öğrenci yok. + Öğrenci veya NFC ile ekleyin.</li>`;
    sayac.textContent = "0 / 0";
    return;
  }
  let geldiSayisi = 0;
  list.innerHTML = ogrenciler.map(o => {
    const y = db.yoklamalar.find(x =>
      x.dersId === dersId && x.ogrenciId === o.id && x.hafta === hafta);
    const geldi = y && y.durum === "geldi";
    if (geldi) geldiSayisi++;
    return `<li data-id="${o.id}">
      <span class="badge ${geldi ? 'badge-success' : 'badge-muted'}">${geldi ? '✔' : '—'}</span>
      <span class="ogr-bilgi">
        <strong>${escapeHtml(o.adSoyad)}</strong>
        <small>${escapeHtml(o.okulNo)}${o.uid ? '' : ' · UID yok'}</small>
      </span>
      <button class="${geldi ? 'btn-danger' : 'btn-primary'}" data-action="toggle" data-id="${o.id}">
        ${geldi ? 'Geri Al' : 'Geldi'}
      </button>
    </li>`;
  }).join("");
  sayac.textContent = `${geldiSayisi} / ${ogrenciler.length}`;

  list.querySelectorAll("button[data-action='toggle']").forEach(btn => {
    btn.addEventListener("click", () => {
      const ogrId = btn.dataset.id;
      const db2 = loadDB();
      const mevcut = db2.yoklamalar.find(y =>
        y.dersId === dersId && y.ogrenciId === ogrId && y.hafta === hafta);
      const yeni = mevcut && mevcut.durum === "geldi" ? "yok" : "geldi";
      yoklamaKaydet(dersId, ogrId, hafta, yeni);
      renderYoklamaListesi();
      const o = db2.ogrenciler.find(x => x.id === ogrId);
      if (o) showToast(
        `${o.adSoyad} - ${yeni === "geldi" ? "Geldi ✔" : "Geri alındı"}`,
        yeni === "geldi" ? "success" : "info");
    });
  });
}

/* ---------- Rapor ---------- */
function renderRapor(dersId) {
  const db = loadDB();
  const table = document.getElementById("raporTablo");
  table.innerHTML = "";
  if (!dersId) return;
  const ogrenciler = db.ogrenciler.filter(o => o.dersId === dersId);
  if (!ogrenciler.length) {
    table.innerHTML = `<tr><td class="empty">Bu derste kayıtlı öğrenci yok.</td></tr>`;
    return;
  }
  let html = "<thead><tr><th>Öğrenci</th><th>No</th>";
  for (let h = 1; h <= HAFTA_SAYISI; h++) html += `<th>H${h}</th>`;
  html += "<th>Toplam</th></tr></thead><tbody>";
  ogrenciler.forEach(o => {
    const kayitlar = db.yoklamalar.filter(y =>
      y.dersId === dersId && y.ogrenciId === o.id);
    let toplam = 0;
    let row = `<tr><td>${escapeHtml(o.adSoyad)}</td><td>${escapeHtml(o.okulNo)}</td>`;
    for (let h = 1; h <= HAFTA_SAYISI; h++) {
      const k = kayitlar.find(x => x.hafta === h);
      const geldi = k && k.durum === "geldi";
      if (geldi) toplam++;
      row += `<td>${geldi ? "✔" : ""}</td>`;
    }
    row += `<td><strong>${toplam}</strong></td></tr>`;
    html += row;
  });
  table.innerHTML = html + "</tbody>";
}

/* ---------- Ders Yönetimi ---------- */
function renderDersListesi() {
  const db = loadDB();
  const list = document.getElementById("dersListesi");
  list.innerHTML = db.dersler.map(d => `
    <li data-id="${d.id}">
      <input type="text" value="${escapeHtml(d.ad)}" data-action="rename" />
      <button class="btn-danger" data-action="delete">Sil</button>
    </li>`).join("") || `<li class="empty">Henüz ders yok.</li>`;

  list.querySelectorAll("input[data-action='rename']").forEach(inp => {
    inp.addEventListener("change", () => {
      const id = inp.closest("li").dataset.id;
      const db2 = loadDB();
      const d = db2.dersler.find(x => x.id === id);
      if (d) {
        d.ad = inp.value.trim() || d.ad;
        saveDB(db2);
        populateDersSelects();
        renderYoklamaListesi();
        showToast("Ders güncellendi");
      }
    });
  });
  list.querySelectorAll("button[data-action='delete']").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.closest("li").dataset.id;
      if (!confirm("Ders ve tüm kayıtları silinsin mi?")) return;
      const db2 = loadDB();
      db2.dersler = db2.dersler.filter(x => x.id !== id);
      db2.ogrenciler = db2.ogrenciler.filter(o => o.dersId !== id);
      db2.yoklamalar = db2.yoklamalar.filter(y => y.dersId !== id);
      saveDB(db2);
      renderDersListesi();
      populateDersSelects();
      renderYoklamaListesi();
      showToast("Ders silindi");
    });
  });
}

/* ---------- NFC ---------- */
let nfcAbortController = null;
let aktifDersId = null, aktifHafta = null;
let lastScanUid = null, lastScanTime = 0;

async function yoklamaBaslat() {
  const dersId = document.getElementById("yoklamaDersSelect").value;
  const hafta = Number(document.getElementById("yoklamaHaftaSelect").value);
  if (!dersId || !hafta) { showToast("Ders ve hafta seçin.", "error"); return; }

  if (!nfcDesteklenir) {
    showToast(isIOS
      ? "iPhone Web NFC desteklemez. Listedeki öğrencilere dokunarak yoklama alın."
      : "Bu tarayıcı NFC desteklemiyor. Liste üzerinden manuel yoklama alın.", "info");
    document.getElementById("yoklamaListesi").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  aktifDersId = dersId; aktifHafta = hafta;
  if (nfcAbortController) nfcAbortController.abort();
  nfcAbortController = new AbortController();
  try {
    const reader = new NDEFReader();
    await reader.scan({ signal: nfcAbortController.signal });
    reader.onreading = (e) => {
      const rawUid = e.serialNumber;
      if (!rawUid) return;
      const now = Date.now();
      if (rawUid === lastScanUid && now - lastScanTime < 3000) return;
      lastScanUid = rawUid; lastScanTime = now;
      kartOkundu(rawUid);
    };
    reader.onreadingerror = () => showToast("Kart okunamadı, tekrar deneyin.", "error");
    document.getElementById("yoklamaBtn").textContent = "Durdur";
    document.getElementById("nfcStatus").textContent = "NFC: Taranıyor...";
    showToast("NFC taraması başladı. Kart okutun.");
  } catch (err) {
    console.error("NFC hatası:", err);
    showToast("NFC başlatılamadı. İzin/NFC'yi kontrol edin.", "error");
    nfcAbortController = null;
  }
}
function nfcTaramayiDurdur() {
  if (nfcAbortController) { nfcAbortController.abort(); nfcAbortController = null; }
  const btn = document.getElementById("yoklamaBtn");
  if (btn) btn.textContent = nfcDesteklenir ? "Yoklama Al (NFC)" : "NFC Desteklenmiyor";
  const status = document.getElementById("nfcStatus");
  if (status) status.textContent = nfcDesteklenir ? "NFC: Hazır" : "NFC: Yok";
}

/* ---------- Kart Okundu ---------- */
function kartOkundu(rawUid) {
  if (!document.getElementById("kimlikModal").classList.contains("hidden")) {
    showToast("Önce açık formu tamamlayın.", "error"); return;
  }
  if (!aktifDersId || !aktifHafta) { showToast("Ders ve hafta seçin.", "error"); return; }
  const db = loadDB();
  const norm = normalizeUid(rawUid);
  if (!norm) { showToast("Geçersiz UID.", "error"); return; }
  const ogr = db.ogrenciler.find(o =>
    o.dersId === aktifDersId && o.uid && normalizeUid(o.uid) === norm);
  if (ogr) {
    const mevcut = db.yoklamalar.find(y =>
      y.dersId === aktifDersId && y.ogrenciId === ogr.id && y.hafta === aktifHafta);
    if (mevcut && mevcut.durum === "geldi") {
      showToast(`${ogr.adSoyad} zaten yoklamada.`); return;
    }
    yoklamaKaydet(aktifDersId, ogr.id, aktifHafta, "geldi");
    renderYoklamaListesi();
    showToast(`${ogr.adSoyad} - Geldi ✔`, "success");
  } else {
    kimlikTanitmaFormunuAc(rawUid, false);
  }
}
function yoklamaKaydet(dersId, ogrenciId, hafta, durum) {
  const db = loadDB();
  const m = db.yoklamalar.find(y =>
    y.dersId === dersId && y.ogrenciId === ogrenciId && y.hafta === hafta);
  if (m) m.durum = durum;
  else db.yoklamalar.push({ id: uid("yok"), dersId, ogrenciId, hafta, durum });
  saveDB(db);
}

/* ---------- Kimlik Tanıtma / Yeni Öğrenci ---------- */
let formAcikUid = null;

function kimlikTanitmaFormunuAc(rawUid, manuel) {
  const modal = document.getElementById("kimlikModal");
  if (!modal.classList.contains("hidden")) {
    showToast("Önce açık formu kapatın.", "error"); return;
  }
  formAcikUid = rawUid || "";
  document.getElementById("ocrUid").value = formAcikUid;
  document.getElementById("ocrOkulNo").value = "";
  document.getElementById("ocrAdSoyad").value = "";
  document.getElementById("kimlikBaslik").textContent =
    manuel ? "Yeni Öğrenci Ekle" : "Kimlik Tanıtma";
  document.getElementById("kimlikHint").textContent = manuel
    ? "Bilgileri girin. UID'yi boş bırakabilir veya kart numarasını yazabilirsiniz."
    : "Okutulan kart sisteme kayıtlı değil. Bilgileri girin.";
  modal.classList.remove("hidden");
}
function kimlikTanitmaFormunuKapat() {
  document.getElementById("kimlikModal").classList.add("hidden");
  formAcikUid = null;
}
function manuelOgrenciAc() {
  const dersId = document.getElementById("yoklamaDersSelect").value;
  const hafta = Number(document.getElementById("yoklamaHaftaSelect").value);
  if (!dersId || !hafta) { showToast("Önce ders ve hafta seçin.", "error"); return; }
  aktifDersId = dersId; aktifHafta = hafta;
  kimlikTanitmaFormunuAc("", true);
}

function kimlikTanitmaKaydet() {
  const okulNo = document.getElementById("ocrOkulNo").value.trim();
  const adSoyad = document.getElementById("ocrAdSoyad").value.trim();
  const uidVal = document.getElementById("ocrUid").value.trim();
  if (!okulNo || !adSoyad) {
    showToast("Okul No ve Ad Soyad zorunlu.", "error"); return;
  }
  // Okul/bölüm uyarısı
  const kurumUyari = ["ÜNİVERSİTE", "FAKÜLTE", "BÖLÜM", "MÜHENDİSLİK",
                      "ENSTİTÜ", "MYO", "PROGRAM", "YÜKSEKOKUL"];
  if (kurumUyari.some(k => adSoyad.toUpperCase().includes(k))) {
    if (!confirm("Ad Soyad alanında okul/bölüm bilgisi var gibi. Yine de kaydedilsin mi?")) return;
  }
  if (!aktifDersId || !aktifHafta) { showToast("Oturum eksik.", "error"); return; }

  const db = loadDB();
  const norm = uidVal ? normalizeUid(uidVal) : "";

  // Aynı UID zaten kayıtlı mı?
  if (norm) {
    const existingUid = db.ogrenciler.find(o =>
      o.dersId === aktifDersId && o.uid && normalizeUid(o.uid) === norm);
    if (existingUid) { showToast("Bu UID zaten kayıtlı.", "error"); return; }
  }

  // Aynı okul no + UID'siz kayıt varsa → UID'yi ona bağla (kurtarma)
  if (norm) {
    const existingNo = db.ogrenciler.find(o =>
      o.dersId === aktifDersId && o.okulNo === okulNo && !o.uid);
    if (existingNo) {
      existingNo.uid = uidVal;
      existingNo.adSoyad = adSoyad;
      const mevcutYok = db.yoklamalar.find(y =>
        y.dersId === aktifDersId && y.ogrenciId === existingNo.id && y.hafta === aktifHafta);
      if (mevcutYok) mevcutYok.durum = "geldi";
      else db.yoklamalar.push({
        id: uid("yok"), dersId: aktifDersId,
        ogrenciId: existingNo.id, hafta: aktifHafta, durum: "geldi"
      });
      saveDB(db);
      kimlikTanitmaFormunuKapat();
      renderYoklamaListesi();
      showToast(`${adSoyad} kartı mevcut kayda bağlandı.`, "success");
      return;
    }
  }

  // Aynı okul no var mı?
  const dup = db.ogrenciler.find(o =>
    o.dersId === aktifDersId && o.okulNo === okulNo);
  if (dup) { showToast("Bu okul numarası zaten kayıtlı.", "error"); return; }

  // Yeni öğrenci
  const yeniId = uid("ogr");
  db.ogrenciler.push({
    id: yeniId, dersId: aktifDersId,
    uid: uidVal || null, okulNo, adSoyad
  });
  for (let h = 1; h <= HAFTA_SAYISI; h++) {
    let durum = null;
    if (h < aktifHafta) durum = "yok";
    else if (h === aktifHafta) durum = "geldi";
    db.yoklamalar.push({
      id: uid(`yok_h${h}`), dersId: aktifDersId,
      ogrenciId: yeniId, hafta: h, durum
    });
  }
  saveDB(db);
  kimlikTanitmaFormunuKapat();
  renderYoklamaListesi();
  showToast(`${adSoyad} kaydedildi ve yoklamaya eklendi.`, "success");
}

/* ---------- OCR ---------- */
async function ensureTesseract() {
  if (window.Tesseract) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Tesseract yüklenemedi. İnternet gerekli."));
    document.head.appendChild(s);
  });
}

async function ocrIleTara() {
  const video = document.getElementById("ocrVideo");
  const canvas = document.getElementById("ocrCanvas");
  let stream = null;
  try {
    showToast("Kamera açılıyor, karta yönlendirin...");
    await ensureTesseract();
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }
    });
    video.srcObject = stream;
    video.style.display = "block";
    await video.play();
    await new Promise(r => setTimeout(r, 2500));
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);

    const worker = await Tesseract.createWorker("tur+eng");
    const { data: { text } } = await worker.recognize(canvas);
    await worker.terminate();

    const p = parseOCRText(text);
    if (p.okulNo) document.getElementById("ocrOkulNo").value = p.okulNo;
    if (p.adSoyad) document.getElementById("ocrAdSoyad").value = p.adSoyad;
    showToast(
      (p.okulNo || p.adSoyad) ? "Bilgiler dolduruldu, kontrol edin." : "Metin okunamadı. Manuel girin.",
      (p.okulNo || p.adSoyad) ? "success" : "error"
    );
  } catch (err) {
    console.error("OCR hatası:", err);
    showToast(err.message || "OCR başarısız.", "error");
  } finally {
    if (stream) stream.getTracks().forEach(t => t.stop());
    video.style.display = "none";
  }
}

/* ---------- parseOCRText (düzeltilmiş) ---------- */
function parseOCRText(text) {
  const raw = String(text || "");
  const lines = raw.split("\n").map(s => s.trim()).filter(Boolean);

  const norm = (s) => s
    .toUpperCase()
    .replace(/İ/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G")
    .replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C")
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ").trim();

  const KURUM = [
    "UNIVERSITE", "UNIVERSITESI", "UNV", "FAKULTE", "FAKULTESI",
    "BOLUM", "BOLUMU", "ANABILIM", "ANABILIMDALI",
    "YUKSEKOKUL", "YUKSEKOKULU", "MESLEK", "ENSTITU", "ENSTITUSU",
    "PROGRAM", "PROGRAMI", "EGITIM", "OGRETIM", "KAMPUS",
    "REKTORLUK", "DEKANLIK", "MYO",
    "MUHENDISLIK", "MUHENDISLIGI", "MIMARLIK", "TIP", "HUKUK",
    "IKTISAT", "ISLETME", "FEN", "EDEBIYAT", "ILAHIYAT",
    "SAGLIK", "SANAT", "SPOR", "ZIRAAT", "ORMAN", "VETERINER",
    "ILETISIM", "SOSYAL", "BILIM", "BILIMLER", "BILIMLERI",
    "TEKNOLOJI", "TEKNOLOJISI", "TASARIM",
    "OGRENCI", "KIMLIK", "KART", "KARTI", "GECERLILIK",
    "TURKIYE", "TURK", "CUMHURIYETI", "CUMHURIYET",
    "IMZA", "ADI", "SOYADI", "DOGUM", "TARIH",
    "NO", "NUMARA", "SINIF", "DONEM", "KAN", "GRUBU",
    "SERI", "YILI"
  ];
  const icerirKurum = (s) => {
    const n = " " + norm(s) + " ";
    return KURUM.some(k => n.includes(" " + k + " "));
  };

  // ---- 1) OKUL NO ----
  let okulNo = null;
  const noEtiket = raw.match(
    /(?:ogrenci[ \t]*(?:no|numarasi)?|okul[ \t]*no|numara|no)[ \t]*[:\-]?[ \t]*([0-9]{5,12})/i
  );
  if (noEtiket) okulNo = noEtiket[1];
  if (!okulNo) {
    for (const line of lines) {
      if (/\d{1,2}[.\/-]\d{1,2}[.\/-]\d{4}/.test(line)) continue; // tarih atla
      if (/SER[İI][ \t]*NO/i.test(line)) continue;                 // kart seri no atla
      const d = line.replace(/\D/g, "");
      if (d.length >= 5 && d.length <= 12) {
        if (!okulNo || d.length > okulNo.length) okulNo = d;
      }
    }
  }

  // ---- 2a) AYRI "ADI:" ve "SOYADI:" ----
  const adiM = raw.match(
    /(?:^|\n)[ \t]*AD[Iİ][ \t]*:[ \t]*([A-ZÇĞİÖŞÜa-zçğıöşü]{2,}(?:[ \t]+[A-ZÇĞİÖŞÜa-zçğıöşü]{2,})*)/
  );
  const soyadiM = raw.match(
    /(?:^|\n)[ \t]*SOYAD[Iİ][ \t]*:[ \t]*([A-ZÇĞİÖŞÜa-zçğıöşü]{2,}(?:[ \t]+[A-ZÇĞİÖŞÜa-zçğıöşü]{2,})*)/
  );
  if (adiM && soyadiM) {
    const aday = (adiM[1] + " " + soyadiM[1]).trim();
    if (!icerirKurum(aday)) return { okulNo, adSoyad: aday };
  }

  // ---- 2b) BİRLEŞİK "ADI SOYADI:" ----
  const adEtiket = raw.match(
    /(?:ad[ıi]?[ \t]*soyad[ıi]?|isim|ad[ıi])[ \t]*[:\-][ \t]*([A-ZÇĞİÖŞÜa-zçğıöşü]{2,}(?:[ \t]+[A-ZÇĞİÖŞÜa-zçğıöşü]{2,}){1,3})/i
  );
  if (adEtiket) {
    const aday = adEtiket[1].trim();
    if (!icerirKurum(aday) && aday.split(/\s+/).length >= 2) {
      return { okulNo, adSoyad: aday };
    }
  }

  // ---- 2c) Satır bazlı filtre ----
  const adaylar = lines
    .map(s => s.replace(/^[^A-Za-zÇĞİÖŞÜçğıöşü]+|[^A-Za-zÇĞİÖŞÜçğıöşü]+$/g, "").trim())
    .filter(s => {
      if (!s || s.length < 4 || s.length > 40) return false;
      if (!/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(s)) return false;
      if (/\d/.test(s)) return false;
      if (icerirKurum(s)) return false;
      const words = s.split(/\s+/).filter(Boolean);
      if (words.length < 2 || words.length > 4) return false;
      if (words.some(w => w.length < 2)) return false;
      const letters = (s.match(/[A-Za-zÇĞİÖŞÜçğıöşü]/g) || []).length;
      const nonSpace = s.replace(/\s/g, "").length;
      if (nonSpace === 0 || letters / nonSpace < 0.85) return false;
      return true;
    });

  const buyuk = adaylar.filter(s => s === s.toUpperCase() && s !== s.toLowerCase());
  const secilen = buyuk[0] || adaylar[0] || null;
  return { okulNo, adSoyad: secilen };
}

/* ---------- Veri Yönetimi ---------- */
function disaAktar() {
  const blob = new Blob([JSON.stringify(loadDB(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `yoklama_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
function sifirla() {
  if (!confirm("Tüm veriler silinecek. Emin misiniz?")) return;
  localStorage.removeItem(DB_KEY);
  initDB();
  populateDersSelects();
  renderYoklamaListesi();
  renderDersListesi();
  renderRapor(document.getElementById("raporDersSelect").value);
  showToast("Sıfırlandı.");
}

/* ---------- Olaylar ---------- */
function bindEvents() {
  document.querySelectorAll(".tab-btn").forEach(b =>
    b.addEventListener("click", () => switchTab(b.dataset.tab)));

  document.getElementById("yoklamaBtn").addEventListener("click", () =>
    nfcAbortController ? nfcTaramayiDurdur() : yoklamaBaslat());
  document.getElementById("yeniOgrenciBtn").addEventListener("click", manuelOgrenciAc);

  document.getElementById("yoklamaDersSelect").addEventListener("change", () => {
    nfcTaramayiDurdur();
    renderYoklamaListesi();
  });
  document.getElementById("yoklamaHaftaSelect").addEventListener("change", () => {
    nfcTaramayiDurdur();
    renderYoklamaListesi();
  });
  document.getElementById("raporDersSelect").addEventListener("change", e =>
    renderRapor(e.target.value));

  document.getElementById("yeniDersEkleBtn").addEventListener("click", () => {
    const inp = document.getElementById("yeniDersAd");
    const ad = inp.value.trim();
    if (!ad) { showToast("Ders adı boş olamaz.", "error"); return; }
    const db = loadDB();
    db.dersler.push({ id: uid("ders"), ad });
    saveDB(db);
    inp.value = "";
    renderDersListesi();
    populateDersSelects();
    showToast("Ders eklendi");
  });

  document.getElementById("ocrTaraBtn").addEventListener("click", ocrIleTara);
  document.getElementById("ocrKaydetBtn").addEventListener("click", kimlikTanitmaKaydet);
  document.getElementById("ocrIptalBtn").addEventListener("click", kimlikTanitmaFormunuKapat);

  document.getElementById("disaAktarBtn").addEventListener("click", disaAktar);
  document.getElementById("sifirlaBtn").addEventListener("click", sifirla);
}

/* ---------- Service Worker ---------- */
function registerSW() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js")
      .catch(err => console.warn("SW hatası:", err));
  }
}

/* ---------- Platform UI ---------- */
function platformUI() {
  if (!nfcDesteklenir) {
    const btn = document.getElementById("yoklamaBtn");
    btn.textContent = isIOS ? "NFC (iPhone'da Yok)" : "NFC Desteklenmiyor";
    btn.title = isIOS
      ? "iPhone Safari Web NFC desteklemez. Manuel listeyi kullanın."
      : "Bu tarayıcı NFC desteklemiyor. Manuel listeyi kullanın.";
    const uyari = document.getElementById("nfcUyari");
    uyari.classList.remove("hidden");
    uyari.textContent = isIOS
      ? "ℹ️ iPhone Web NFC desteklemez. Aşağıdaki listeden öğrencilere dokunarak manuel yoklama alabilirsiniz."
      : "ℹ️ Bu tarayıcı NFC desteklemiyor. Aşağıdaki listeden manuel yoklama alabilirsiniz.";
  }
}

/* ---------- Başlat ---------- */
document.addEventListener("DOMContentLoaded", () => {
  initDB();
  populateDersSelects();
  bindEvents();
  platformUI();
  renderYoklamaListesi();
  renderDersListesi();
  registerSW();
});