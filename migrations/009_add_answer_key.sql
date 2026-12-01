ALTER TABLE item_verification_question
    ADD COLUMN answer_key VARCHAR(500) NULL AFTER question_text;
