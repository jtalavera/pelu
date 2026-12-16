-- HU-79: one daily break (e.g. lunch) per professional, repeated on the weekdays in days_mask
-- (bit d-1 set = weekday d, 1 = Monday .. 7 = Sunday).
IF NOT EXISTS (SELECT 1 FROM sys.objects WHERE object_id = OBJECT_ID(N'professional_breaks') AND type = N'U')
BEGIN
  CREATE TABLE professional_breaks (
    id BIGINT IDENTITY(1,1) PRIMARY KEY,
    professional_id BIGINT NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    label NVARCHAR(40) NULL,
    days_mask SMALLINT NOT NULL,
    CONSTRAINT fk_professional_breaks_professional FOREIGN KEY (professional_id) REFERENCES professionals(id),
    CONSTRAINT uq_professional_breaks_professional UNIQUE (professional_id)
  );
END;
