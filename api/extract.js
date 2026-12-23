import { handleExtract } from '../server/extract.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const result = await handleExtract(req.body);
  return res.status(result.status).json(result.body);
}
