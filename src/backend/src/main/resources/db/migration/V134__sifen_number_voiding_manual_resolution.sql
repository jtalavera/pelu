-- HU-80: an administrator can declare a REJECTED "inutilización de numeración" resolved outside the
-- app (reported through SIFEN's own portal, or not applicable — test data). The record keeps who
-- did it, when and why; it is never sent to SIFEN. Status RESOLVED_MANUALLY is a new value of the
-- existing VARCHAR(30) status column, so no constraint changes.
ALTER TABLE sifen_number_voiding_events ADD
    resolved_at            DATETIME2     NULL,
    resolved_by            NVARCHAR(200) NULL,
    resolution_reason_code VARCHAR(30)   NULL,
    resolution_detail      NVARCHAR(500) NULL;
