-- TrustFound.sql already defines answer_key for fresh installs, so this must
-- be a no-op there and only add the column on databases created earlier.
ALTER TABLE item_verification_question
    ADD COLUMN IF NOT EXISTS answer_key VARCHAR(500) NULL AFTER question_text;
