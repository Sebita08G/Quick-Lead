const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.use(express.static(__dirname));
app.get('/health', (_req,res)=>res.json({ok:true,rooms:rooms.size}));
app.get('/api/rooms', (_req,res)=>res.json([...rooms.values()].map(publicRoom)));

function code() {
  const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out='';
  do { out=Array.from({length:5},()=>chars[Math.floor(Math.random()*chars.length)]).join(''); } while(rooms.has(out));
  return out;
}
function publicPlayers(room) {
  return [...room.players.values()].map(p=>({playerId:p.id,name:p.name,slot:p.slot}));
}
function roomState(room) {
  io.to(room.code).emit('roomState',{players:publicPlayers(room),maxPlayers:room.maxPlayers,teams:room.teams,started:room.started});
  broadcastRooms();
}
function publicRoom(room) {
  const host=room.players.get(room.host);
  return {code:room.code,hostName:host?.name||'Anfitrión',players:room.players.size,maxPlayers:room.maxPlayers,teams:room.teams,started:room.started};
}
function broadcastRooms() { io.emit('roomsList',[...rooms.values()].map(publicRoom)); }
function cleanRoom(room) {
  if (!room.players.size) { rooms.delete(room.code); broadcastRooms(); }
}

io.on('connection', socket => {
  socket.on('listRooms',()=>socket.emit('roomsList',[...rooms.values()].map(publicRoom)));
  socket.on('createRoom', data => {
    const name=String(data?.name||'').replace(/[<>"'&]/g,'').trim().slice(0,16);
    const maxPlayers=Math.max(2,Math.min(10,Number(data?.maxPlayers)||6));
    if (!name) return socket.emit('networkError','Escribe un nombre válido.');
    const room={code:code(),host:socket.id,maxPlayers,teams:!!data.teams,started:false,players:new Map()};
    room.players.set(socket.id,{id:socket.id,name,slot:0,state:null});
    rooms.set(room.code,room); socket.join(room.code); socket.data.room=room.code;
    socket.emit('roomCreated',{code:room.code,playerId:socket.id,players:publicPlayers(room)});
    roomState(room);
  });
  socket.on('joinRoom', data => {
    const room=rooms.get(String(data?.code||'').trim().toUpperCase());
    const name=String(data?.name||'').trim().slice(0,16);
    if (!name) return socket.emit('networkError','Escribe un nombre válido.');
    if (!room) return socket.emit('networkError','No existe esa sala.');
    if (room.started) return socket.emit('networkError','La partida ya ha comenzado.');
    if (room.players.size>=room.maxPlayers) return socket.emit('networkError','La sala está completa.');
    const used=new Set([...room.players.values()].map(p=>p.slot));
    let slot=0; while(used.has(slot)) slot++;
    room.players.set(socket.id,{id:socket.id,name,slot,state:null});
    socket.join(room.code); socket.data.room=room.code;
    socket.emit('roomJoined',{code:room.code,playerId:socket.id,slot,players:publicPlayers(room)});
    roomState(room);
  });
  socket.on('startGame',()=>{
    const room=rooms.get(socket.data.room);
    if (!room || room.host!==socket.id || room.started) return;
    room.started=true;
    console.log('[LAN] Inicio de sala',room.code,'jugadores:',room.players.size);
    io.to(room.code).emit('gameStarted',{players:publicPlayers(room),maxPlayers:room.maxPlayers,teams:room.teams});
    roomState(room);
  });
  socket.on('hitRemote',data=>{
    const room=rooms.get(socket.data.room);
    const attacker=room?.players.get(socket.id);
    const victim=room?.players.get(String(data?.victimId||''));
    if (!room || !room.started || !attacker || !victim || victim.id===attacker.id) return;
    io.to(room.code).emit('remoteHit',{attackerId:attacker.id,victimId:victim.id,head:!!data.head});
  });
  socket.on('playerState',data=>{
    const room=rooms.get(socket.data.room), player=room?.players.get(socket.id);
    if (!room || !room.started || !player || !data?.state) return;
    const s=data.state;
    player.state={
      x:Number(s.x)||0,y:Number(s.y)||0,z:Number(s.z)||0,yaw:Number(s.yaw)||0,
      hp:Math.max(0,Math.min(3,Number(s.hp)||0)),alive:!!s.alive,
      speed:Math.max(0,Math.min(20,Number(s.speed)||0)),run:!!s.run,
      crouch:Math.max(0,Math.min(1,Number(s.crouch)||0)),aim:!!s.aim,
      pitch:Math.max(-1.5,Math.min(1.5,Number(s.pitch)||0)),stab:Number(s.stab)
    };
    socket.to(room.code).emit('playerState',{playerId:socket.id,state:{...player.state,name:player.name}});
  });
  socket.on('disconnect',()=>{
    const room=rooms.get(socket.data.room); if (!room) return;
    room.players.delete(socket.id);
    if (room.host===socket.id) {
      const next=room.players.values().next().value;
      if (next) room.host=next.id;
      else { cleanRoom(room); return; }
    }
    roomState(room);
    cleanRoom(room);
  });
});

server.listen(PORT,'0.0.0.0',()=>console.log('Quick Lead LAN server: http://localhost:'+PORT));
