import PDFDocument from "pdfkit-table";
import Report from "../models/mysql/reportModel.js";

const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

const pad = (value) => String(value).padStart(2, "0");

// Tanggal hari ini di zona Asia/Jakarta (server berjalan di UTC).
const todayInJakarta = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [year, month, day] = parts.split("-").map(Number);
  return { year, month, day };
};

const lastDayOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

const formatDateIndo = (value) => {
  if (!value) return "-";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return String(value);
  return `${day} ${MONTH_NAMES[month - 1]} ${year}`;
};

const isDateString = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));

/**
 * Menentukan periode laporan bulanan.
 * Prioritas: ?month=YYYY-MM, lalu ?startDate&endDate, lalu bulan berjalan.
 */
export const resolveMonthlyPeriod = (query = {}) => {
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(String(query.month || ""));
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    if (month < 1 || month > 12) return { error: "Format bulan harus YYYY-MM" };
    return {
      startDate: `${year}-${pad(month)}-01`,
      endDate: `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
    };
  }
  if (query.month) return { error: "Format bulan harus YYYY-MM" };

  if (query.startDate || query.endDate) {
    if (!isDateString(query.startDate) || !isDateString(query.endDate) || query.startDate > query.endDate) {
      return { error: "startDate dan endDate harus berformat YYYY-MM-DD dan berurutan" };
    }
    return {
      startDate: query.startDate,
      endDate: query.endDate,
      label: `${formatDateIndo(query.startDate)} s/d ${formatDateIndo(query.endDate)}`,
    };
  }

  const { year, month } = todayInJakarta();
  return {
    startDate: `${year}-${pad(month)}-01`,
    endDate: `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`,
    label: `${MONTH_NAMES[month - 1]} ${year}`,
  };
};

export const resolveYear = (value) => {
  if (value === undefined || value === "") return todayInJakarta().year;
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return year;
};

const sumMonths = (months) =>
  months.reduce(
    (total, month) => {
      for (const [key, value] of Object.entries(month)) {
        if (key !== "month") total[key] = (total[key] || 0) + value;
      }
      return total;
    },
    {},
  );

const successRate = (approved, submitted) =>
  submitted > 0 ? Number(((approved / submitted) * 100).toFixed(1)) : 0;

const formatHours = (hours) =>
  hours === null || hours === undefined
    ? "-"
    : hours >= 24
      ? `${(hours / 24).toFixed(1)} hari`
      : `${hours} jam`;

const startPdf = (res, filename) => {
  const doc = new PDFDocument({ margin: 30, size: "A4" });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  doc.pipe(res);
  return doc;
};

const writeHeader = (doc, title, periodLabel) => {
  doc.fontSize(18).font("Helvetica-Bold").text(title, { align: "center" });
  doc.fontSize(13).font("Helvetica").text("Universitas Bakrie - UBakrie Lost & Found", { align: "center" });
  doc.moveDown();
  doc.fontSize(10).text(`Periode Laporan: ${periodLabel}`, { align: "center" });
  const today = todayInJakarta();
  doc.text(`Tanggal Cetak: ${formatDateIndo(`${today.year}-${pad(today.month)}-${pad(today.day)}`)}`, {
    align: "center",
  });
  doc.moveDown(2);
};

const writeSectionTitle = (doc, text) => {
  doc.fontSize(12).font("Helvetica-Bold").text(text, { underline: true });
  doc.moveDown(0.5);
};

const writeEmpty = (doc, text) => {
  doc.fontSize(10).font("Helvetica-Oblique").text(text);
  doc.font("Helvetica");
};

const tableOptions = (doc) => ({
  prepareHeader: () => doc.font("Helvetica-Bold").fontSize(8),
  prepareRow: () => doc.font("Helvetica").fontSize(8),
});

const writeSignature = (doc) => {
  doc.moveDown(4);
  doc.fontSize(10).font("Helvetica");
  doc.text("Jakarta, ..............................", { align: "right", width: 500 });
  doc.text("Mengetahui,", { align: "right", width: 500 });
  doc.moveDown(3);
  doc.text("( Admin BEM / Biro Kemahasiswaan )", { align: "right", width: 500 });
};

// GET /api/admin/reports/summary?year=YYYY  → data grafik dasbor (JSON)
export const getReportSummary = async (req, res) => {
  const year = resolveYear(req.query.year);
  if (!year) {
    return res.status(400).json({ status: "error", message: "Tahun tidak valid" });
  }
  try {
    const months = await Report.getMonthlySummary(year);
    const totals = sumMonths(months);
    return res.json({
      status: "success",
      data: {
        year,
        months: months.map((month) => ({ ...month, label: MONTH_NAMES[month.month - 1] })),
        totals: {
          ...totals,
          claim_success_rate_percentage: successRate(totals.claims_approved, totals.claims_submitted),
        },
      },
    });
  } catch (error) {
    console.error("Error building report summary:", error);
    return res.status(500).json({ status: "error", message: "Ringkasan laporan tidak dapat dimuat" });
  }
};

// GET /api/admin/reports/monthly?month=YYYY-MM  (atau ?startDate&endDate) → PDF
export const generateMonthlyReport = async (req, res) => {
  const period = resolveMonthlyPeriod(req.query);
  if (period.error) {
    return res.status(400).json({ status: "error", message: period.error });
  }
  const { startDate, endDate, label } = period;

  try {
    const [foundItems, claimedItems, donatedItems, categories, avgHours] = await Promise.all([
      Report.getFoundItemsReport(startDate, endDate),
      Report.getClaimedItemsReport(startDate, endDate),
      Report.getDonatedItemsReport(startDate, endDate),
      Report.getCategoryBreakdown(startDate, endDate),
      Report.getAverageHandoverHours(startDate, endDate),
    ]);

    const doc = startPdf(res, `Laporan_Bulanan_UBakrie_LostFound_${startDate}_${endDate}.pdf`);
    writeHeader(doc, "LAPORAN BULANAN LOST & FOUND", label);

    writeSectionTitle(doc, "A. RINGKASAN");
    doc.fontSize(10).font("Helvetica");
    doc.text(`Total barang temuan masuk: ${foundItems.length} barang`);
    doc.text(`Total barang diserahterimakan (CLAIMED): ${claimedItems.length} barang`);
    doc.text(`Total barang didonasikan/diarsipkan: ${donatedItems.length} barang`);
    doc.text(`Rata-rata waktu serah-terima: ${formatHours(avgHours)}`);
    doc.moveDown(2);

    writeSectionTitle(doc, "B. DETAIL BARANG TEMUAN MASUK");
    if (foundItems.length > 0) {
      await doc.table(
        {
          headers: ["Tgl", "Nama Barang", "Kategori", "Lokasi", "Status", "Pelapor (NIM)"],
          rows: foundItems.map((item) => [
            item.date,
            item.item_name,
            item.category || "-",
            item.found_location || "-",
            (item.status || "").toUpperCase(),
            `${item.reporter_name}\n(${item.reporter_nim})`,
          ]),
        },
        tableOptions(doc),
      );
    } else {
      writeEmpty(doc, "Tidak ada laporan barang temuan pada periode ini.");
    }
    doc.moveDown(2);

    writeSectionTitle(doc, "C. DETAIL BARANG DISERAHTERIMAKAN");
    if (claimedItems.length > 0) {
      await doc.table(
        {
          headers: ["Tgl Serah-Terima", "Nama Barang", "Pemilik (Pengklaim)", "NIM Pemilik", "Validator"],
          rows: claimedItems.map((item) => [
            item.date,
            item.item_name,
            item.claimer_name,
            item.claimer_nim,
            item.validator_name || "Admin BEM",
          ]),
        },
        tableOptions(doc),
      );
    } else {
      writeEmpty(doc, "Tidak ada serah-terima barang pada periode ini.");
    }
    doc.moveDown(2);

    writeSectionTitle(doc, "D. DISTRIBUSI KATEGORI");
    if (categories.length > 0) {
      await doc.table(
        {
          headers: ["Kategori", "Jumlah Laporan", "Diklaim", "Didonasikan"],
          rows: categories.map((row) => [row.category, row.total, row.claimed, row.donated]),
        },
        tableOptions(doc),
      );
    } else {
      writeEmpty(doc, "Tidak ada data kategori pada periode ini.");
    }

    if (donatedItems.length > 0) {
      doc.moveDown(2);
      writeSectionTitle(doc, "E. BARANG DIDONASIKAN (MELEWATI MASA RETENSI 90 HARI)");
      await doc.table(
        {
          headers: ["Tgl Ditemukan", "Nama Barang", "Kategori", "Deskripsi"],
          rows: donatedItems.map((item) => [
            item.found_date,
            item.item_name,
            item.category || "-",
            item.description || "-",
          ]),
        },
        tableOptions(doc),
      );
    }

    writeSignature(doc);
    doc.end();
  } catch (error) {
    console.error("Error generating monthly report:", error);
    if (!res.headersSent) {
      res.status(500).json({ status: "error", message: "Laporan bulanan tidak dapat dibuat" });
    } else {
      res.end();
    }
  }
};

// GET /api/admin/reports/annual?year=YYYY → PDF agregasi 12 laporan bulanan
export const generateAnnualReport = async (req, res) => {
  const year = resolveYear(req.query.year);
  if (!year) {
    return res.status(400).json({ status: "error", message: "Tahun tidak valid" });
  }
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;

  try {
    const [months, categories, avgHours] = await Promise.all([
      Report.getMonthlySummary(year),
      Report.getCategoryBreakdown(startDate, endDate),
      Report.getAverageHandoverHours(startDate, endDate),
    ]);
    const totals = sumMonths(months);

    const doc = startPdf(res, `Laporan_Tahunan_UBakrie_LostFound_${year}.pdf`);
    writeHeader(doc, "LAPORAN TAHUNAN LOST & FOUND", `1 Januari ${year} s/d 31 Desember ${year}`);

    writeSectionTitle(doc, "A. RINGKASAN TAHUNAN");
    doc.fontSize(10).font("Helvetica");
    doc.text(`Total laporan barang: ${totals.total_reports || 0} (temuan ${totals.found_reports || 0}, hilang ${totals.lost_reports || 0})`);
    doc.text(`Total klaim diajukan: ${totals.claims_submitted || 0}`);
    doc.text(`Klaim disetujui: ${totals.claims_approved || 0} (${successRate(totals.claims_approved, totals.claims_submitted)}%)`);
    doc.text(`Klaim ditolak: ${totals.claims_rejected || 0}`);
    doc.text(`Barang diserahterimakan: ${totals.handovers || 0}`);
    doc.text(`Barang didonasikan/diarsipkan: ${totals.donated || 0}`);
    doc.text(`Rata-rata waktu serah-terima: ${formatHours(avgHours)}`);
    doc.moveDown(2);

    writeSectionTitle(doc, "B. REKAP 12 LAPORAN BULANAN");
    await doc.table(
      {
        headers: ["Bulan", "Temuan", "Hilang", "Klaim Masuk", "Disetujui", "Ditolak", "Serah-Terima", "Donasi"],
        rows: [
          ...months.map((month) => [
            MONTH_NAMES[month.month - 1],
            month.found_reports,
            month.lost_reports,
            month.claims_submitted,
            month.claims_approved,
            month.claims_rejected,
            month.handovers,
            month.donated,
          ]),
          [
            "TOTAL",
            totals.found_reports || 0,
            totals.lost_reports || 0,
            totals.claims_submitted || 0,
            totals.claims_approved || 0,
            totals.claims_rejected || 0,
            totals.handovers || 0,
            totals.donated || 0,
          ],
        ],
      },
      tableOptions(doc),
    );
    doc.moveDown(2);

    writeSectionTitle(doc, "C. DISTRIBUSI KATEGORI");
    if (categories.length > 0) {
      await doc.table(
        {
          headers: ["Kategori", "Jumlah Laporan", "Diklaim", "Didonasikan"],
          rows: categories.map((row) => [row.category, row.total, row.claimed, row.donated]),
        },
        tableOptions(doc),
      );
    } else {
      writeEmpty(doc, "Tidak ada data kategori pada tahun ini.");
    }

    writeSignature(doc);
    doc.end();
  } catch (error) {
    console.error("Error generating annual report:", error);
    if (!res.headersSent) {
      res.status(500).json({ status: "error", message: "Laporan tahunan tidak dapat dibuat" });
    } else {
      res.end();
    }
  }
};
