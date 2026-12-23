import http from 'node:http';
import {readFile} from 'node:fs/promises';
const html = await readFile(new URL('../index.html', import.meta.url));
http.createServer((req,res)=>{
 if(req.url !== '/' && req.url !== '/index.html'){res.writeHead(404);res.end();return;}
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
 res.end(html);
}).listen(4173,'127.0.0.1');
