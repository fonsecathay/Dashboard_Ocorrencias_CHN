CREATE POLICY "Triage photos can be uploaded"
ON storage.objects
FOR INSERT
TO public
WITH CHECK (bucket_id = 'triage-photos' AND name LIKE 'uploads/%');

CREATE POLICY "Triage photos can be viewed"
ON storage.objects
FOR SELECT
TO public
USING (bucket_id = 'triage-photos' AND name LIKE 'uploads/%');