// Menarik pendaftar baru harian tiap aplikasi dari Markaz (/api/user-daily) untuk tab "Pendaftar" di Spill.
// API key Markaz hanya ada di environment variable MARKAZ_API_KEY (Vercel), tidak pernah dikirim ke browser.
// Boleh dipanggil anggota aktif Spill (diverifikasi dengan sesi login Supabase pemanggil).
const SB_URL = "https://qkkeeifefgmzkzdawpzr.supabase.co";
const SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFra2VlaWZlZmdtemt6ZGF3cHpyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIwMjEyMzQsImV4cCI6MjEwNzU5NzIzNH0.mZue4Yx778SLzIlMb8-fpdNktMCrFOUd6IdAxeANpSk";
const MARKAZ = "https://markaz.cerehub.id/api/user-daily";
const APLIKASI = [
  ["cerebrum", "Cerebrum"], ["jadiasn", "JadiASN"], ["jadibumn", "JadiBUMN"], ["jadipolisi", "JadiPolisi"], ["jadiprajurit", "JadiPrajurit"],
  ["jadibeasiswa", "JadiBeasiswa"], ["jadiojk", "JadiOJK"], ["jadisekdin", "JadiSekdin"], ["jagotpa", "JagoTPA"], ["toeflacademy", "TOEFL Academy"],
  ["jadipcpm", "JadiPCPM"], ["jadippg", "JadiPPG"], ["jadipppk", "JadiPPPK"], ["jagoukp", "JagoUKP"], ["psikoteskerja", "Psikotes Kerja"],
];
const wib = (offsetHari = 0) => new Date(Date.now() + 7 * 3600e3 + offsetHari * 864e5).toISOString().slice(0, 10);

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Gunakan GET" });
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Perlu login" });
  const kunci = process.env.MARKAZ_API_KEY || process.env.markaz_api_key; // nama di Vercel sempat tertulis huruf kecil
  if (!kunci) return res.status(503).json({ error: "MARKAZ_API_KEY belum diisi di Vercel" });
  try {
    const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
    if (!u.ok) return res.status(401).json({ error: "Sesi tidak valid" });
    const user = await u.json();
    const m = await fetch(`${SB_URL}/rest/v1/members?user_id=eq.${user.id}&select=id,aktif`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` } });
    const [saya] = await m.json();
    if (!saya || !saya.aktif) return res.status(403).json({ error: "Hanya anggota aktif" });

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
        const r = await fetch(`${MARKAZ}?platform=${slug}&start_date=${dari}&end_date=${sampai}`, { headers: { Authorization: kunci } });
        const j = await r.json();
        if (!r.ok || !j.status || j.code !== 200) { hasil.push({ slug, nama, galat: j.message || ("HTTP " + r.status) }); continue; }
        hasil.push({ slug, nama, total: j.data.total, harian: j.data.daily });
      } catch (e) {
        hasil.push({ slug, nama, galat: String(e.message || e) });
      }
    }
    res.setHeader("Cache-Control", "private, max-age=300");
    res.status(200).json({ dari, sampai, aplikasi: hasil });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
