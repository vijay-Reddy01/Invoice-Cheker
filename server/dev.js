// Local server (and usable on any Node host). No dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleExtract } from './extract.js';

try { process.loadEnvFile(); } catch { /* no .env file */ }

const root = fileURLToPath(new URL('../public', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.png': 'image/png' };

createServer(async (req, res) => {
  const send = (status, type, content) => { res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff' }); res.end(content); };
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/api/extract' && req.method === 'POST') {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4_500_000) return send(413, types['.json'], '{"error":"File must be under 3 MB."}');
        chunks.push(chunk);
      }
      const result = await handleExtract(JSON.parse(Buffer.concat(chunks).toString()));
      return send(result.status, types['.json'], JSON.stringify(result.body));
    }
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!file.startsWith(root + sep)) return send(403, 'text/plain', 'Forbidden');
    send(200, types[extname(file)] || 'application/octet-stream', await readFile(file));
  } catch (error) {
    if (error.code === 'ENOENT') return send(404, 'text/plain', 'Not found');
    console.error(error);
    send(500, types['.json'], '{"error":"Server error"}');
  }
}).listen(process.env.PORT || 3000, () => console.log(`http://localhost:${process.env.PORT || 3000}`));
