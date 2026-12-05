/**
 * Mengambil IP asli klien di belakang Cloudflare Tunnel + nginx.
 * Urutan: CF-Connecting-IP (diset Cloudflare, tidak bisa dipalsukan klien
 * lewat tunnel), lalu req.ip (sudah memperhitungkan X-Forwarded-For karena
 * "trust proxy"), lalu alamat socket. Prefix IPv4-mapped "::ffff:" dibuang.
 */
export const normalizeIp = (ip) => {
    if (!ip) return null;
    const value = String(ip).split(',')[0].trim();
    return value.startsWith('::ffff:') ? value.slice(7) : value;
};

export const getClientIp = (req) => {
    if (!req) return null;
    const cfIp = typeof req.get === 'function' ? req.get('CF-Connecting-IP') : null;
    return normalizeIp(cfIp || req.ip || req.socket?.remoteAddress);
};
