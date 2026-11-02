-- Track when word-audio Forvo files were post-processed with ffmpeg.
ALTER TABLE media ADD COLUMN cleaned_at INTEGER;
