const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
let room = null;
const clients = new Map();
const sockets = new Map();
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
    'Access-Control-Allow-Methods':'GET,POST,OPTIONS,DELETE', 'Access-Control-Allow-Headers':'Content-Type', 'Cache-Control':'no-store' });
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
  return { name:room.name, hostName:room.hostName, mode:room.mode, maxPlayers:room.maxPlayers, started:room.started,
    players:Array.from(clients.values()).map(p => ({id:p.id,name:p.name,host:p.host,connected:!!sockets.get(p.id)})) };
}
function wsFrame(value) {
  const payload = Buffer.from(JSON.stringify(value));
  let header;
  if (payload.length < 126) { header = Buffer.from([0x81, payload.length]); }
  else if (payload.length < 65536) { header = Buffer.alloc(4); header[0]=0x81; header[1]=126; header.writeUInt16BE(payload.length,2); }
  else { header = Buffer.alloc(10); header[0]=0x81; header[1]=127; header.writeBigUInt64BE(BigInt(payload.length),2); }
  return Buffer.concat([header,payload]);
}
function wsSend(id, value) {
  const socket = sockets.get(id);
  if (socket && !socket.destroyed) socket.write(wsFrame(value));
}
function broadcast(value, except) {
  for (const id of sockets.keys()) if (id !== except) wsSend(id,value);
}
function publishRoom() { broadcast({type:'room',room:roomInfo()}); }
function removeClient(id) {
  const player=clients.get(id);
  sockets.delete(id);
  if (!player) return;
  if (player.host) {
    for (const socket of sockets.values()) socket.end();
    sockets.clear(); clients.clear(); room=null;
    return;
  }
  clients.delete(id);
  publishRoom();
  broadcast({type:'player-left',id});
}
function handleWsMessage(id, raw) {
  let msg; try { msg=JSON.parse(raw); } catch { return; }
  const player=clients.get(id); if (!player || !room) return;
  if (msg.type==='pose' && msg.state && typeof msg.state==='object') {
    player.state = {
      x:Number(msg.state.x)||0, y:Number(msg.state.y)||0, z:Number(msg.state.z)||0,
      yaw:Number(msg.state.yaw)||0, pitch:Number(msg.state.pitch)||0,
      speed:Math.min(20,Math.max(0,Number(msg.state.speed)||0)),
      crouch:!!msg.state.crouch, aim:!!msg.state.aim, run:!!msg.state.run,
      alive:msg.state.alive!==false, hp:Math.max(0,Math.min(3,Number(msg.state.hp)||0)),
      kills:Math.max(0,Number(msg.state.kills)||0), deaths:Math.max(0,Number(msg.state.deaths)||0)
    };
    broadcast({type:'players',players:Array.from(clients.values()).filter(p=>p.state).map(p=>({id:p.id,name:p.name,host:p.host,team:p.team||0,...p.state}))});
  } else if (msg.type==='world' && player.host && Array.isArray(msg.actors)) {
    const remote=Array.from(clients.values()).filter(p=>!p.host && p.state).map(p=>({id:p.id,name:p.name,team:p.team||0,...p.state}));
    const ids=new Set(msg.actors.map(a=>String(a.id)));
    broadcast({type:'world',actors:msg.actors.concat(remote.filter(p=>!ids.has(String(p.id))))});
  } else if (msg.type==='start' && player.host) {
    room.started=true;
    broadcast({type:'start',room:roomInfo()});
    publishRoom();
  } else if (msg.type==='back' && player.host) {
    room.started=false;
    broadcast({type:'back'});
    publishRoom();
  } else if (msg.type==='ping') wsSend(id,{type:'pong',at:msg.at});
}
const mime = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.json':'application/json' };

const server = http.createServer(async (req,res) => {
  if (req.method === 'OPTIONS') return send(res,204,{});
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/health') return send(res,200,{ok:true,ips:getIPv4(),websocket:true});
  if (url.pathname === '/api/room' && req.method === 'GET') {
    return room ? send(res,200,roomInfo()) : send(res,404,{error:'No hay ninguna sala abierta en este anfitrión.'});
  }
  if (url.pathname === '/api/room' && req.method === 'POST') {
    if (room) return send(res,409,{error:'Ya existe una sala abierta en este servidor.'});
    try {
      const body = await readBody(req);
      const hostName = String(body.hostName || 'Jugador').trim().slice(0,18) || 'Jugador';
      room = { name:String(body.name || ('Sala de ' + hostName)).trim().slice(0,24), hostName,
        mode:body.mode === 'teams' ? 'teams' : 'ffa', maxPlayers:Math.max(2,Math.min(10,Number(body.maxPlayers)||6)), started:false };
      clients.clear(); clients.set('host',{id:'host',name:hostName,host:true,team:0});
      const info = roomInfo(); info.ips = getIPv4(); info.clientId='host';
      return send(res,201,info);
    } catch (e) { return send(res,400,{error:e.message}); }
  }
  if (url.pathname === '/api/join' && req.method === 'POST') {
    if (!room) return send(res,404,{error:'No hay ninguna sala abierta.'});
    if (room.started) return send(res,409,{error:'La partida ya ha comenzado.'});
    try {
      const body = await readBody(req);
      if (clients.size >= room.maxPlayers) return send(res,409,{error:'La sala está llena.'});
      const name = String(body.name || 'Jugador').trim().slice(0,18) || 'Jugador';
      const id = String(nextId++);
      clients.set(id,{id,name,host:false,team:clients.size%2});
      const info=roomInfo(); info.clientId=id;
      publishRoom();
      return send(res,200,info);
    } catch (e) { return send(res,400,{error:e.message}); }
  }
  if (url.pathname === '/api/room' && req.method === 'DELETE') {
    for (const socket of sockets.values()) socket.end();
    sockets.clear(); clients.clear(); room = null;
    return send(res,200,{ok:true});
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return send(res,400,{error:'Ruta no válida'}); }
  const file = pathname === '/' ? path.join(ROOT,'index.html') : path.resolve(ROOT, '.' + pathname);
  if (!file.startsWith(ROOT + path.sep)) return send(res,403,{error:'Prohibido'});
  fs.readFile(file,(err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200,{'Content-Type':mime[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store'});
    res.end(data);
  });
});

server.on('upgrade',(req,socket) => {
  const url=new URL(req.url,'http://localhost');
  const id=url.searchParams.get('id');
  const key=req.headers['sec-websocket-key'];
  if (url.pathname!=='/ws' || !key || !room || !clients.has(id) || sockets.has(id)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
  }
  const accept=crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  sockets.set(id,socket);
  socket.write(wsFrame({type:'welcome',id,room:roomInfo()}));
  publishRoom();
  let buffer=Buffer.alloc(0);
  socket.on('data',chunk=>{
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length>=2){
      const opcode=buffer[0]&0x0f, masked=!!(buffer[1]&0x80);
      let len=buffer[1]&0x7f, offset=2;
      if(len===126){if(buffer.length<4)break;len=buffer.readUInt16BE(2);offset=4;}
      else if(len===127){if(buffer.length<10)break;const big=buffer.readBigUInt64BE(2);if(big>65536n){socket.destroy();return;}len=Number(big);offset=10;}
      if(!masked || buffer.length<offset+4+len)break;
      const mask=buffer.subarray(offset,offset+4);offset+=4;
      const payload=Buffer.from(buffer.subarray(offset,offset+len));
      for(let i=0;i<payload.length;i++)payload[i]^=mask[i%4];
      buffer=buffer.subarray(offset+len);
      if(opcode===8){socket.end();return;}
      if(opcode===9){socket.write(Buffer.from([0x8a,payload.length,...payload]));continue;}
      if(opcode===1)handleWsMessage(id,payload.toString('utf8'));
    }
  });
  socket.on('close',()=>removeClient(id));
  socket.on('error',()=>removeClient(id));
});

server.listen(PORT,'0.0.0.0',() => {
  console.log('\nQUICK LEAD - servidor LAN iniciado');
  console.log('Equipo anfitrión: http://localhost:' + PORT);
  console.log('Direcciones IPv4 detectadas:');
  const ips = getIPv4();
  if (!ips.length) console.log('  No se detectaron interfaces IPv4 externas.');
  ips.forEach(item => console.log('  ' + item.address + ' (' + item.interface + ')'));
  console.log('\nServidor HTTP + WebSocket activo. Mantén esta ventana abierta. Ctrl+C para detener.\n');
});
