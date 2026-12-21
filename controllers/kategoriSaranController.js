import crypto from 'crypto';

// Layanan auto-kategori (FastAPI, LXC 106). Dibaca saat request agar bisa diganti lewat env tanpa ubah kode.
const getConfig = () => ({
    baseUrl: (process.env.AUTOKATEGORI_URL || 'http://192.168.100.51:8000').replace(/\/+$/, ''),
    timeoutMs: Number(process.env.AUTOKATEGORI_TIMEOUT_MS) || 2000,
});

const MAX_DESKRIPSI = 5000;

// @desc    Saran kategori barang dari deskripsi teks (proxy ke layanan AI auto-kategori)
// @route   POST /api/kategori/saran
// @access  Private (user login, sama seperti form lapor barang)
// Fitur ini hanya memberi saran: bila layanan AI lambat/mati, balas 503 dan form tetap bisa disubmit.
export const getSaranKategori = async (req, res) => {
    const deskripsi = typeof req.body?.deskripsi === 'string' ? req.body.deskripsi.trim() : '';
    if (!deskripsi) {
        return res.status(422).json({ status: 'error', message: 'Deskripsi barang wajib diisi.' });
    }
    if (deskripsi.length > MAX_DESKRIPSI) {
        return res.status(422).json({ status: 'error', message: `Deskripsi maksimal ${MAX_DESKRIPSI} karakter.` });
    }

    const { baseUrl, timeoutMs } = getConfig();
    const requestId = req.get('X-Request-ID') || crypto.randomUUID().replace(/-/g, '').slice(0, 12);

    try {
        const upstream = await fetch(`${baseUrl}/predict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
            body: JSON.stringify({ deskripsi }),
            signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await upstream.json().catch(() => ({}));

        // 422 dari model = deskripsi terlalu pendek/tidak valid: teruskan pesannya apa adanya.
        if (upstream.status === 422) {
            return res.status(422).json({ status: 'error', message: data.detail || 'Deskripsi tidak valid.', request_id: requestId });
        }
        if (!upstream.ok) {
            throw new Error(`upstream HTTP ${upstream.status}`);
        }

        return res.json({
            status: data.status, // 'ok' | 'tidak_yakin'
            kategori: data.kategori,
            sensitivitas: data.sensitivitas,
            confidence: data.confidence,
            kandidat: Array.isArray(data.kandidat) ? data.kandidat : [],
            request_id: requestId,
        });
    } catch (error) {
        console.error(`[kategori-saran] rid=${requestId} layanan AI tidak tersedia: ${error.message}`);
        return res.status(503).json({
            status: 'tidak_tersedia',
            message: 'Saran kategori sedang tidak tersedia. Silakan pilih kategori secara manual.',
            request_id: requestId,
        });
    }
};
