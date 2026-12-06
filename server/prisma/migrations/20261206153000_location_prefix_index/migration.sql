CREATE INDEX "GeoLocation_lower_name_prefix_idx" ON "GeoLocation" (lower("name") text_pattern_ops);
