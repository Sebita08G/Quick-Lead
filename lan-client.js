(function () {
  'use strict';
  let socket=null, playerId=null, isHost=false, playerName='Jugador', started=false;
  let latestPlayers=[], latestWorld=[], poseTimer=0, worldTimer=0;
  const status=(message)=>{const el=document.getElementById('multi-status');if(el)el.textContent=message;};
  const safeSend=(data)=>{if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data));};
  function renderActors(){
    if(!window.__CS)return;
    const merged=new Map();
    for(const a of latestWorld)merged.set(String(a.id),a);
    for(const a of latestPlayers)merged.set(String(a.id),a);
    window.__CS.applyNetworkActors(Array.from(merged.values()),playerId);
  }
  function connect(id,name,host){
    if(socket)socket.close();
    playerId=String(id);playerName=name||'Jugador';isHost=!!host;started=false;
    if(window.__CS)window.__CS.setNetworkName(playerName);
    const wsUrl=(location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?id='+encodeURIComponent(playerId);
    socket=new WebSocket(wsUrl);
    socket.addEventListener('open',()=>{
      status('Conectado en tiempo real como '+playerName+'.');
      safeSend({type:'ping',at:Date.now()});
    });
    socket.addEventListener('message',(event)=>{
      let msg;try{msg=JSON.parse(event.data);}catch(_){return;}
      if(msg.type==='welcome'){
        status('Conectado a «'+msg.room.name+'». Esperando al anfitrión.');
      }else if(msg.type==='room'){
        const d=msg.room;
        if(d){
          const title=document.getElementById('lobby-title');
          const desc=document.getElementById('lobby-description');
          const players=document.getElementById('lobby-players');
          if(title)title.textContent=d.name;
          if(desc)desc.textContent=(d.mode==='teams'?'Equipos':'Todos contra todos')+' · '+d.players.length+'/'+d.maxPlayers+' jugadores';
          if(players)players.innerHTML=d.players.map(p=>'<div class="player-entry">'+String(p.name).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))+(p.host?' <b>(ANFITRIÓN)</b>':'')+(p.connected?'':' <b>(DESCONECTADO)</b>')+'</div>').join('');
        }
      }else if(msg.type==='players'){
        latestPlayers=Array.isArray(msg.players)?msg.players:[];
        renderActors();
      }else if(msg.type==='world'){
        if(!isHost){latestWorld=Array.isArray(msg.actors)?msg.actors:[];renderActors();}
      }else if(msg.type==='start'){
        if(!started){
          started=true;
          if(window.__CS)window.__CS.startNetworkMatch(false,msg.room&&msg.room.maxPlayers,msg.room&&msg.room.mode==='teams',msg.room&&msg.room.players&&msg.room.players.length);
          status('Partida iniciada. Haz clic sobre el juego para capturar el ratón.');
        }
      }else if(msg.type==='back'){
        started=false;latestWorld=[];latestPlayers=[];
        if(window.__CS)window.__CS.goTitle();
      }
    });
    socket.addEventListener('close',()=>{
      if(isHost)status('La sala se ha cerrado.');
      else status('Se perdió la conexión con el anfitrión.');
      if(poseTimer)clearInterval(poseTimer);
      if(worldTimer)clearInterval(worldTimer);
      poseTimer=worldTimer=0;
    });
    socket.addEventListener('error',()=>status('No se pudo establecer WebSocket. Comprueba el firewall y el puerto 3000.'));
    if(poseTimer)clearInterval(poseTimer);
    if(worldTimer)clearInterval(worldTimer);
    poseTimer=setInterval(()=>{
      if(!window.__CS||!started||!socket||socket.readyState!==WebSocket.OPEN)return;
      safeSend({type:'pose',state:window.__CS.getNetworkPose()});
    },50);
    if(isHost){
      worldTimer=setInterval(()=>{
        if(!window.__CS||!started||!socket||socket.readyState!==WebSocket.OPEN)return;
        safeSend({type:'world',actors:window.__CS.getNetworkWorld()});
      },50);
    }
  }
  function start(){
    if(!isHost){status('Solo el anfitrión puede iniciar la partida.');return;}
    if(!socket||socket.readyState!==WebSocket.OPEN){status('Aún no hay conexión WebSocket.');return;}
    started=true;
    safeSend({type:'start'});
    if(window.__CS)window.__CS.startNetworkMatch(true,document.getElementById('room-capacity').value,
      document.querySelector('#room-mode .opt.sel')?.dataset.roomMode==='teams',
      document.querySelectorAll('#lobby-players .player-entry').length);
    status('Partida iniciada. Haz clic sobre el juego para capturar el ratón.');
  }
  function leave(){
    if(socket){socket.close();socket=null;}
    if(poseTimer)clearInterval(poseTimer);
    if(worldTimer)clearInterval(worldTimer);
    poseTimer=worldTimer=0;started=false;latestPlayers=[];latestWorld=[];
    if(window.__CS)window.__CS.applyNetworkActors([],playerId);
  }
  window.QuickLeadLAN={connect,start,leave};
})();