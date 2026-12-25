import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {securityHeaders} from './headers.mjs';
import {siteFiles as files} from './files.mjs';

const assets = new Map();
for (const path of Object.keys(files)) assets.set(path, await readFile(new URL('../' + path, import.meta.url)));
const headers = securityHeaders(assets.get('index.html'));
http.createServer((req,res) => {
  const path = req.url.split('?')[0].slice(1) || 'index.html';
  if (!assets.has(path)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, {...headers, 'Content-Type':files[path], 'Cache-Control':'no-store'});
  res.end(assets.get(path));
}).listen(Number(process.env.PORT || 4173), '127.0.0.1');
