// Menarik pendaftar baru harian tiap aplikasi dari Markaz (/api/user-daily) untuk tab "Pendaftar" di Spill.
// API key dari MARKAZ_API_KEY (Vercel), atau yang disimpan admin lewat tab "API Markaz" (POST): terenkripsi di tabel kunci_markaz,
// hanya server (CRON_SECRET) yang bisa membukanya. Key tidak pernah dikirim balik ke browser.
// Boleh dipanggil anggota aktif Spill (diverifikasi dengan sesi login Supabase pemanggil).
const crypto = require("crypto");
const SB_URL = "https://qkkeeifefgmzkzdawpzr.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFra2VlaWZlZmdtemt6ZGF3cHpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIwMjEyMzQsImV4cCI6MjEwNzU5NzIzNH0.mZue4Yx778SLzIlMb8-fpdNktMCrFOUd6IdAxeANpSk";
const MARKAZ = "https://markaz.cerehub.id/api/user-daily";
const APLIKASI = [
  ["cerebrum", "Cerebrum"], ["jadiasn", "JadiASN"], ["jadibumn", "JadiBUMN"], ["jadipolisi", "JadiPolisi"], ["jadiprajurit", "JadiPrajurit"],
  ["jadibeasiswa", "JadiBeasiswa"], ["jadiojk", "JadiOJK"], ["jadisekdin", "JadiSekdin"], ["jagotpa", "JagoTPA"], ["toeflacademy", "TOEFL Academy"],
  ["jadipcpm", "JadiPCPM"], ["jadippg", "JadiPPG"], ["jadipppk", "JadiPPPK"], ["jagoukp", "JagoUKP"], ["psikoteskerja", "Psikotes Kerja"],
];
const wib = (offsetHari = 0) => new Date(Date.now() + 7 * 3600e3 + offsetHari * 864e5).toISOString().slice(0, 10);

const rahasia = () => crypto.createHash("sha256").update("markaz:" + process.env.CRON_SECRET).digest();
function kunciTutup(teks) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", rahasia(), iv);
  const isi = Buffer.concat([c.update(teks, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), isi]).toString("base64");
}
function kunciBuka(data) {
  try {
    const b = Buffer.from(data, "base64"), d = crypto.createDecipheriv("aes-256-gcm", rahasia(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch (e) { return null; }
}
const tarik = async (slug, kunci, dari, sampai) => {
  const r = await fetch(`${MARKAZ}?platform=${slug}&start_date=${dari}&end_date=${sampai}`, { headers: { Authorization: kunci } });
  const j = await r.json();
  if (!r.ok || !j.status || j.code !== 200) throw new Error(j.message || ("HTTP " + r.status));
  return j.data;
};

module.exports = async (req, res) => {
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Gunakan GET atau POST" });
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Perlu login" });
  const kunci = process.env.MARKAZ_API_KEY || process.env.markaz_api_key; // nama di Vercel sempat tertulis huruf kecil
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
    if (!u.ok) return res.status(401).json({ error: "Sesi tidak valid" });
    const user = await u.json();
    const m = await fetch(`${SB_URL}/rest/v1/members?user_id=eq.${user.id}&select=id,aktif,is_admin`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
    const [saya] = await m.json();
    if (!saya || !saya.aktif) return res.status(403).json({ error: "Hanya anggota aktif" });
    const tabel = `${SB_URL}/rest/v1/kunci_markaz`, sbHead = { apikey: SB_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // Simpan key baru: dicoba dulu ke Markaz, baru disimpan.
    if (req.method === "POST") {
      if (!saya.is_admin) return res.status(403).json({ error: "Hanya admin" });
      if (!process.env.CRON_SECRET) return res.status(503).json({ error: "CRON_SECRET belum diisi di Vercel" });
      const { slug, key } = req.body || {};
      if (slug !== "semua" && !APLIKASI.some(a => a[0] === slug)) return res.status(400).json({ error: "Aplikasi tidak dikenal" });
      const baru = String(key || "").trim();
      if (!/^[\x21-\x7e][\x20-\x7e]{6,500}$/.test(baru)) return res.status(400).json({ error: "Format API key tidak sesuai" });
      try { await tarik(slug === "semua" ? APLIKASI[0][0] : slug, baru, wib(0), wib(0)); }
      catch (e) { return res.status(400).json({ error: "Markaz menolak key ini: " + e.message + ". Key lama tetap dipakai." }); }
      const s = await fetch(tabel, { method: "POST", headers: { ...sbHead, Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ slug, isi: kunciTutup(baru), diubah: new Date().toISOString() }) });
      if (!s.ok) throw new Error("Gagal menyimpan key");
      // Key untuk semua aplikasi menggantikan key khusus yang lama.
      if (slug === "semua") await fetch(`${tabel}?slug=neq.semua`, { method: "DELETE", headers: sbHead });
      return res.status(200).json({ ok: true });
    }

    const t = await fetch(`${tabel}?select=slug,isi`, { headers: sbHead });
    const simpan = {};
    (t.ok ? await t.json() : []).forEach(x => { const k = kunciBuka(x.isi); if (k) simpan[x.slug] = k; });

    // Rentang: ?dari=YYYY-MM-DD&sampai=YYYY-MM-DD (maks. 366 hari, batas Markaz), atau ?hari=N untuk N hari terakhir.
    const tgl = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !isNaN(Date.parse(v));
    let dari, sampai;
    if (req.query.dari || req.query.sampai) {
      if (!tgl(req.query.dari) || !tgl(req.query.sampai)) return res.status(400).json({ error: "Format tanggal harus YYYY-MM-DD" });
      dari = req.query.dari; sampai = req.query.sampai;
      if (dari > sampai) return res.status(400).json({ error: "Tanggal awal tidak boleh setelah tanggal akhir" });
      if ((Date.parse(sampai) - Date.parse(dari)) / 864e5 > 365) return res.status(400).json({ error: "Rentang maksimal 366 hari" });
    } else {
      const hari = Math.min(Math.max(parseInt(req.query.hari, 10) || 14, 1), 60);
      dari = wib(-(hari - 1)); sampai = wib(0);
    }
    const hasil = [];
    // Markaz meminta satu permintaan pada satu waktu (bukan paralel).
    for (const [slug, nama] of APLIKASI) {
      try {
        const k = simpan[slug] || simpan.semua || kunci;
        if (!k) throw new Error("API key belum diisi");
        const data = await tarik(slug, k, dari, sampai);
        hasil.push({ slug, nama, total: data.total, harian: data.daily });
      } catch (e) {
        hasil.push({ slug, nama, galat: String(e.message || e) });
      }
    }
    // Ada yang gagal = jangan di-cache, supaya key yang baru disimpan langsung terasa.
    res.setHeader("Cache-Control", hasil.some(h => h.galat) ? "no-store" : "private, max-age=300");
    res.status(200).json({ dari, sampai, aplikasi: hasil });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
