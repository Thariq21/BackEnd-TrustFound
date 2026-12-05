import db from '../../config/db_mysql.js';

// Kolom DATETIME disimpan dalam UTC; laporan dihitung per bulan waktu Jakarta.
const WIB = (column) => `CONVERT_TZ(${column}, '+00:00', '+07:00')`;

// Tanggal laporan barang (found_date / lost_date bertipe DATE, sudah waktu lokal).
const ITEM_REPORT_DATE = 'COALESCE(fi.found_date, li.lost_date)';

const ITEM_JOINS = `
    LEFT JOIN found_item fi ON fi.item_id = i.item_id
    LEFT JOIN lost_item li ON li.item_id = i.item_id
`;

// endDate inklusif: gunakan batas "< hari berikutnya" agar data pada tanggal
// terakhir (jam berapa pun) ikut terhitung.
const RANGE_PARAMS = (startDate, endDate) => [startDate, endDate];
const DATETIME_IN_RANGE = (column) =>
    `${WIB(column)} >= ? AND ${WIB(column)} < DATE_ADD(?, INTERVAL 1 DAY)`;

const emptyMonth = (month) => ({
    month,
    found_reports: 0,
    lost_reports: 0,
    total_reports: 0,
    claims_submitted: 0,
    claims_approved: 0,
    claims_rejected: 0,
    handovers: 0,
    donated: 0,
});

const Report = {
    // 1. Barang temuan yang dilaporkan pada periode ini (laporan ditolak tidak dihitung)
    getFoundItemsReport: async (startDate, endDate) => {
        const query = `
            SELECT
                DATE_FORMAT(fi.found_date, '%Y-%m-%d') as date,
                i.name as item_name,
                c.name as category,
                fi.found_location,
                i.status,
                COALESCE(u.full_name, 'Admin BEM') as reporter_name,
                COALESCE(u.nim, '-') as reporter_nim
            FROM item i
            JOIN found_item fi ON fi.item_id = i.item_id
            LEFT JOIN category c ON i.category_id = c.category_id
            LEFT JOIN general_user u ON i.finder_nim = u.nim
            WHERE i.report_type = 'found'
            AND i.report_review_status <> 'rejected'
            AND fi.found_date BETWEEN ? AND ?
            ORDER BY fi.found_date ASC
        `;
        const [rows] = await db.execute(query, RANGE_PARAMS(startDate, endDate));
        return rows;
    },

    // 2. Barang yang sudah diserahterimakan (status klaim CLAIMED) pada periode ini
    getClaimedItemsReport: async (startDate, endDate) => {
        const query = `
            SELECT
                DATE_FORMAT(${WIB('cl.processed_at')}, '%Y-%m-%d') as date,
                i.name as item_name,
                u.full_name as claimer_name,
                u.nim as claimer_nim,
                a.full_name as validator_name
            FROM claim cl
            JOIN item i ON cl.item_id = i.item_id
            JOIN general_user u ON cl.claimer_nim = u.nim
            LEFT JOIN admin a ON cl.validator_nip = a.nip
            WHERE cl.status = 'claimed'
            AND cl.processed_at IS NOT NULL
            AND ${DATETIME_IN_RANGE('cl.processed_at')}
            ORDER BY cl.processed_at ASC
        `;
        const [rows] = await db.execute(query, RANGE_PARAMS(startDate, endDate));
        return rows;
    },

    // 3. Barang didonasikan/diarsipkan.
    // Belum ada kolom donated_at, jadi dipakai tanggal ditemukan sebagai acuan periode.
    getDonatedItemsReport: async (startDate, endDate) => {
        const query = `
            SELECT
                DATE_FORMAT(fi.found_date, '%Y-%m-%d') as found_date,
                i.name as item_name,
                c.name as category,
                i.description
            FROM item i
            JOIN found_item fi ON fi.item_id = i.item_id
            LEFT JOIN category c ON i.category_id = c.category_id
            WHERE i.report_type = 'found'
            AND i.status = 'donated'
            AND fi.found_date BETWEEN ? AND ?
            ORDER BY fi.found_date ASC
        `;
        const [rows] = await db.execute(query, RANGE_PARAMS(startDate, endDate));
        return rows;
    },

    // 4. Ringkasan per bulan dalam satu tahun (untuk grafik dasbor & Laporan Tahunan)
    getMonthlySummary: async (year) => {
        const months = Array.from({ length: 12 }, (_, index) => emptyMonth(index + 1));

        const [itemRows] = await db.execute(
            `SELECT
                MONTH(${ITEM_REPORT_DATE}) AS month,
                SUM(i.report_type = 'found') AS found_reports,
                SUM(i.report_type = 'lost') AS lost_reports,
                SUM(i.status = 'donated') AS donated
             FROM item i
             ${ITEM_JOINS}
             WHERE YEAR(${ITEM_REPORT_DATE}) = ?
               AND i.report_review_status <> 'rejected'
             GROUP BY MONTH(${ITEM_REPORT_DATE})`,
            [year]
        );

        const [claimRows] = await db.execute(
            `SELECT
                MONTH(${WIB('create_at')}) AS month,
                COUNT(*) AS claims_submitted,
                SUM(status IN ('verified', 'scheduled', 'claimed')) AS claims_approved,
                SUM(status = 'rejected') AS claims_rejected
             FROM claim
             WHERE YEAR(${WIB('create_at')}) = ?
             GROUP BY MONTH(${WIB('create_at')})`,
            [year]
        );

        const [handoverRows] = await db.execute(
            `SELECT MONTH(${WIB('processed_at')}) AS month, COUNT(*) AS handovers
             FROM claim
             WHERE status = 'claimed' AND processed_at IS NOT NULL
               AND YEAR(${WIB('processed_at')}) = ?
             GROUP BY MONTH(${WIB('processed_at')})`,
            [year]
        );

        const merge = (rows) => {
            for (const row of rows) {
                const target = months[Number(row.month) - 1];
                if (!target) continue;
                for (const [key, value] of Object.entries(row)) {
                    if (key !== 'month') target[key] = Number(value || 0);
                }
            }
        };
        merge(itemRows);
        merge(claimRows);
        merge(handoverRows);
        for (const month of months) {
            month.total_reports = month.found_reports + month.lost_reports;
        }
        return months;
    },

    // 5. Distribusi kategori barang yang dilaporkan dalam satu periode
    getCategoryBreakdown: async (startDate, endDate) => {
        const [rows] = await db.execute(
            `SELECT
                COALESCE(c.name, 'Tanpa kategori') AS category,
                COUNT(*) AS total,
                SUM(i.status = 'claimed') AS claimed,
                SUM(i.status = 'donated') AS donated
             FROM item i
             ${ITEM_JOINS}
             LEFT JOIN category c ON c.category_id = i.category_id
             WHERE ${ITEM_REPORT_DATE} BETWEEN ? AND ?
               AND i.report_review_status <> 'rejected'
             GROUP BY c.name
             ORDER BY total DESC`,
            RANGE_PARAMS(startDate, endDate)
        );
        return rows.map((row) => ({
            category: row.category,
            total: Number(row.total || 0),
            claimed: Number(row.claimed || 0),
            donated: Number(row.donated || 0),
        }));
    },

    // 6. Rata-rata waktu serah-terima (jam) untuk klaim yang selesai pada periode ini
    getAverageHandoverHours: async (startDate, endDate) => {
        const [rows] = await db.execute(
            `SELECT AVG(TIMESTAMPDIFF(HOUR, create_at, processed_at)) AS avg_hours
             FROM claim
             WHERE status = 'claimed' AND processed_at IS NOT NULL
               AND ${DATETIME_IN_RANGE('processed_at')}`,
            RANGE_PARAMS(startDate, endDate)
        );
        const value = rows[0]?.avg_hours;
        return value === null || value === undefined ? null : Number(Number(value).toFixed(1));
    },
};

export default Report;
