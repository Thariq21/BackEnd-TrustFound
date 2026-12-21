import express from 'express';
import { getSaranKategori } from '../controllers/kategoriSaranController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Dipakai form Lapor Barang (butuh login, sama seperti POST /api/items)
router.post('/saran', protect, getSaranKategori);

export default router;
