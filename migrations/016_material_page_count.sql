-- Pages in an uploaded file: 1 for a photo, the PDF's page count, 0 when a PDF could not be
-- read. NULL until counted; the server counts stored PDFs when it starts.
ALTER TABLE material_pages ADD COLUMN page_count INTEGER;
