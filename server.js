import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { cloudStore, handle } from './lib/http.js';

let store = cloudStore();
if (!process.env.SUPABASE_URL && !process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(process.env.LOCAL_DATABASE || 'scenarios.sqlite');
  database.exec('CREATE TABLE IF NOT EXISTS scenarios (id TEXT PRIMARY KEY, workload TEXT NOT NULL)');
  const insert = database.prepare('INSERT INTO scenarios VALUES (?, ?)');
  const select = database.prepare('SELECT workload FROM scenarios WHERE id = ?');
  store = {
    save: (id, workload) => insert.run(id, JSON.stringify(workload)),
    get: id => JSON.parse(select.get(id)?.workload || 'null')
  };
}

const assets = {
  '/dm.woff2': ['dm.woff2', 'font/woff2'],
  '/app.js': ['app.js', 'text/javascript'],
  '/styles.css': ['styles.css', 'text/css']
};
const port = Number(process.env.PORT || 3000);
createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, 'http://localhost:' + port);
    if (url.pathname === '/health' || url.pathname.startsWith('/api/')) {
      const request = new Request(url, {
        method: incoming.method, headers: incoming.headers,
        ...(incoming.method === 'POST' ? { body: Readable.toWeb(incoming), duplex: 'half' } : {})
      });
      const response = await handle(request, store);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const isPage = ['/', '/rules', '/compare'].includes(url.pathname) || url.pathname.startsWith('/scenario/');
    const asset = isPage ? ['index.html', 'text/html'] : assets[url.pathname];
    if (!asset || incoming.method !== 'GET') {
      outgoing.writeHead(404).end('Not found');
      return;
    }
    const [file, type] = asset;
    const content = await readFile(new URL('./public/' + file, import.meta.url));
    outgoing.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(content);
  } catch (error) {
    console.error(error.message);
    outgoing.writeHead(500).end('Server error');
  }
}).listen(port, '127.0.0.1', () => console.log('CloudWise is running at http://localhost:' + port));
