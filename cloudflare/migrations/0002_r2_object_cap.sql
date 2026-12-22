ALTER TABLE upload_usage
ADD COLUMN objects_used INTEGER NOT NULL DEFAULT 0 CHECK (objects_used >= 0);
