-- Run once for existing OpenAI vaults before enabling optional names.
-- Only the former single-key default is unambiguous. Keep custom and multi-key vaults intact.
UPDATE api_keys AS k
LEFT JOIN api_keys AS other
  ON other.user_id = k.user_id AND other.provider = k.provider AND other.id <> k.id
SET k.label = 'API Key 1'
WHERE k.provider = 'openai' AND CAST(k.label AS BINARY) = 'Default' AND other.id IS NULL;
