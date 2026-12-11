'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const { Server } = require('socket.io');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const MAX_PLAYERS = 10;
const ROOM = 'quick-lead-lan';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};
const allowedFiles = new Set([
  'index.html', 'lan.html', 'style.css', 'script.js', 'lan.css', 'lan.js',
  'LEEME.txt', 'README.md', 'frontpage.png'
]);

let hostId = null;
let roomInfo = null;
const players = new Map();

function getLocalIPv4() {
  const result = [];
  const interfaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const item of entries || []) {
      if (item.family === 'IPv4' && !item.internal) {
        result.push({ name, address: item.address });
      }
    }
  }
  return result;
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const normalized = path.normalize(relative);
  const first = normalized.split(path.sep)[0];

  if (normalized.startsWith('..') || path.isAbsolute(normalized) ||
      !(allowedFiles.has(normalized) || normalized.startsWith('lib' + path.sep))) {
    res.writeHead(404);
    return res.end('Not found');
  }

  const filePath = path.join(ROOT, normalized);
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(error.code === 'ENOENT' ? 404 : 500);
      return res.end(error.code === 'ENOENT' ? 'Not found' : 'Server error');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
});

const io = new Server(server, {
  maxHttpBufferSize: 1e5,
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    const expected = 'http://' + req.headers.host;
    callback(null, !origin || origin === expected);
  }
});

io.use((socket, next) => {
  const auth = socket.handshake.auth || {};
  const name = String(auth.name || '').trim().replace(/[<>]/g, '').slice(0, 18);
  const role = auth.role === 'host' ? 'host' : 'client';
  const room = auth.room || {};
  if (!name) return next(new Error('Escribe un nombre de jugador.'));
  socket.data.playerName = name;
  socket.data.role = role;
  socket.data.room = { name: String(room.roomName || '').trim().replace(/[<>]/g, '').slice(0, 24), teams: room.teams === true };
  next();
});

function sendLobby() {
  io.to(ROOM).emit('lobby:update', {
    hostConnected: Boolean(hostId),
    room: roomInfo,
    players: Array.from(players.values()).map(p => ({
      id: p.id,
      name: p.name,
      role: p.role
    })),
    maxPlayers: MAX_PLAYERS
  });
}

io.on('connection', socket => {
  const role = socket.data.role;

  if (role === 'host') {
    if (hostId && hostId !== socket.id) {
      socket.emit('lobby:error', 'Ya existe un anfitrión conectado a este servidor.');
      socket.disconnect(true);
      return;
    }
    hostId = socket.id;
    roomInfo = { name: socket.data.room.name || ('Sala de ' + socket.data.playerName), teams: socket.data.room.teams };
  } else if (!hostId) {
    socket.emit('lobby:error', 'El anfitrión todavía no ha abierto su sala.');
    socket.disconnect(true);
    return;
  }

  if (players.size >= MAX_PLAYERS) {
    socket.emit('lobby:error', 'La sala está llena.');
    if (role === 'host') hostId = null;
    socket.disconnect(true);
    return;
  }

  const player = {
    id: socket.id,
    name: socket.data.playerName,
    role
  };
  players.set(socket.id, player);
  socket.join(ROOM);
  socket.emit('lobby:ready', { role, hostName: players.get(hostId)?.name || '', room: roomInfo });
  sendLobby();

  socket.on('disconnect', () => {
    players.delete(socket.id);
    if (hostId === socket.id) {
      hostId = null;
      roomInfo = null;
      io.to(ROOM).emit('lobby:closed', 'El anfitrión ha cerrado el servidor.');
      for (const id of Array.from(players.keys())) {
        const peer = io.sockets.sockets.get(id);
        if (peer && id !== socket.id) peer.disconnect(true);
      }
      players.clear();
    }
    sendLobby();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\nQUICK LEAD - SERVIDOR LAN');
  console.log('Puerto: ' + PORT);
  console.log('Abre en este ordenador: http://localhost:' + PORT + '/lan.html?role=host');
  console.log('\nDirecciones de esta red:');
  const ips = getLocalIPv4();
  if (!ips.length) console.log('No se detectaron direcciones IPv4 locales.');
  for (const item of ips) console.log('  ' + item.name + ': http://' + item.address + ':' + PORT + '/lan.html');
  console.log('\nMantén esta ventana abierta mientras se juega.\n');
  if (process.platform === 'win32') {
    exec('start "" "http://localhost:' + PORT + '/lan.html?role=host"');
  }
});
