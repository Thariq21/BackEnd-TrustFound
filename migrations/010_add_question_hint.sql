-- Kisi-kisi (petunjuk) untuk membantu pengklaim menjawab pertanyaan verifikasi.
-- Ditampilkan ke pengklaim; jangan berisi jawaban. Aman dijalankan ulang.
ALTER TABLE item_verification_question
    ADD COLUMN IF NOT EXISTS hint VARCHAR(255) NULL AFTER answer_key;
