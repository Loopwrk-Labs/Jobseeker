-- Izbačeni: "Nivo" column (Head/Senior, Mid, …) so excluded roles can be filtered and learned from.
ALTER TABLE excluded ADD COLUMN level TEXT;
UPDATE excluded SET level = CASE json_extract(job_json, '$.level') WHEN 'head' THEN 'Head/Senior' WHEN 'mid' THEN 'Mid' END
  WHERE level IS NULL AND job_json IS NOT NULL AND json_valid(job_json);
UPDATE excluded SET level = CASE
    WHEN lower(title) LIKE '%head%' OR lower(title) LIKE '%director%' OR lower(title) LIKE '%vp%' OR lower(title) LIKE '%vice president%' OR lower(title) LIKE '%chief%' OR lower(title) LIKE '%senior%' OR lower(title) LIKE '%lead%' OR lower(title) LIKE '%principal%' THEN 'Head/Senior'
    ELSE 'Mid' END
  WHERE level IS NULL AND title IS NOT NULL AND trim(title) <> '';
