const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
let room = null;
const clients = new Map();
let nextId = 1;

function getIPv4() {
  const found = [];
  for (const [iface, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) found.push({ interface: iface, address: entry.address });
    }
  }
  return found;
}
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Access-Control-Allow-Origin':'*',
    'Access-Control-Allow-Methods':'GET,POST,OPTIONS', 'Access-Control-Allow-Headers':'Content-Type', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > 8192) reject(new Error('Solicitud demasiado grande')); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('JSON no válido')); } });
    req.on('error', reject);
  });
}
function roomInfo() {
  if (!room) return null;
  return { name:room.name, hostName:room.hostName, mode:room.mode, maxPlayers:room.maxPlayers,
    players:Array.from(clients.values()).map(p => ({name:p.name,host:p.host})) };
}
const mime = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.json':'application/json' };

const server = http.createServer(async (req,res) => {
  if (req.method === 'OPTIONS') return send(res,204,{});
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/health') return send(res,200,{ok:true,ips:getIPv4()});
  if (url.pathname === '/api/room' && req.method === 'GET') {
    return room ? send(res,200,roomInfo()) : send(res,404,{error:'No hay ninguna sala abierta en este anfitrión.'});
  }
  if (url.pathname === '/api/room' && req.method === 'POST') {
    if (room) return send(res,409,{error:'Ya existe una sala abierta en este servidor.'});
    try {
      const body = await readBody(req);
      const hostName = String(body.hostName || 'Jugador').trim().slice(0,18) || 'Jugador';
      room = { name:String(body.name || ('Sala de ' + hostName)).trim().slice(0,24), hostName,
        mode:body.mode === 'teams' ? 'teams' : 'ffa', maxPlayers:Math.max(2,Math.min(10,Number(body.maxPlayers)||6)) };
      clients.clear(); clients.set('host',{id:'host',name:hostName,host:true});
      return send(res,201,roomInfo());
    } catch (e) { return send(res,400,{error:e.message}); }
  }
  if (url.pathname === '/api/join' && req.method === 'POST') {
    if (!room) return send(res,404,{error:'No hay ninguna sala abierta.'});
    try {
      const body = await readBody(req);
      if (clients.size >= room.maxPlayers) return send(res,409,{error:'La sala está llena.'});
      const name = String(body.name || 'Jugador').trim().slice(0,18) || 'Jugador';
      const id = String(nextId++);
      clients.set(id,{id,name,host:false});
      return send(res,200,roomInfo());
    } catch (e) { return send(res,400,{error:e.message}); }
  }
  if (url.pathname === '/api/room' && req.method === 'DELETE') {
    room = null; clients.clear(); return send(res,200,{ok:true});
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return send(res,400,{error:'Ruta no válida'}); }
  const requested = path.resolve(ROOT, '.' + pathname);
  if (!requested.startsWith(ROOT + path.sep) && requested !== path.join(ROOT,'index.html')) return send(res,403,{error:'Prohibido'});
  const file = pathname === '/' ? path.join(ROOT,'index.html') : requested;
  fs.readFile(file,(err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream'});
    res.end(data);
  });
});
server.listen(PORT,'0.0.0.0',() => {
  console.log('\nQUICK LEAD - servidor LAN iniciado');
  console.log('Equipo anfitrión: http://localhost:' + PORT);
  console.log('Direcciones IPv4 detectadas:');
  const ips = getIPv4();
  if (!ips.length) console.log('  No se detectaron interfaces IPv4 externas.');
  ips.forEach(item => console.log('  ' + item.address + ' (' + item.interface + ')'));
  console.log('\nMantén esta ventana abierta mientras alojas la sala. Ctrl+C para detener.\n');
});
