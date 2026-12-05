import express from 'express';
import { registerUser, loginUser, loginAdmin, refreshSession } from '../controllers/authController.js';
import { protect } from '../middleware/authMiddleware.js';
import { validate, registerValidation } from '../middleware/validation.js';

const router = express.Router();

// Rute untuk Mahasiswa (User)
router.post('/register', registerValidation, validate, registerUser);
router.post('/login', loginUser);

// Rute untuk Admin (Admin BEM)
router.post('/admin/login', loginAdmin);

// Perpanjang sesi (dipanggil frontend saat pengguna masih aktif)
router.post('/refresh', protect, refreshSession);

export default router;