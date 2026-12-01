-- Document types (SIP-008): names are unique per user ignoring case ("Invoice" = "invoice").
DROP INDEX ux_document_type_user_name;
DROP INDEX ux_document_type_system_name;
CREATE UNIQUE INDEX ux_document_type_user_name ON document_type (user_id, name COLLATE NOCASE);
CREATE UNIQUE INDEX ux_document_type_system_name ON document_type (name COLLATE NOCASE) WHERE user_id IS NULL;
-- "In use" checks and document counts per type.
CREATE INDEX idx_document_type ON document (document_type_id);
