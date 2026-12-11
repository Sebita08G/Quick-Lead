(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const role = params.get('role');
  const isHostPage = role === 'host' &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '::1');

  const hostFields = document.getElementById('host-fields');
  const clientFields = document.getElementById('client-fields');
  const lobbyPanel = document.getElementById('lobby-panel');
  const nameInput = document.getElementById(isHostPage ? 'player-name' : 'player-name-client');
  const connectButton = document.getElementById(isHostPage ? 'connect-button' : 'connect-button-client');
  const errorEl = document.getElementById('error');

  hostFields.hidden = !isHostPage;
  clientFields.hidden = isHostPage;
  nameInput.value = sessionStorage.getItem('quickLeadName') || (isHostPage ? 'Anfitrión' : '');

  function showError(message) {
    errorEl.textContent = message;
  }

  function validIPv4(value) {
    const parts = value.split('.');
    return parts.length === 4 && parts.every(part =>
      /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
  }

  connectButton.addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (!name) return showError('Escribe tu nombre.');
    if (name.length > 18) return showError('El nombre admite hasta 18 caracteres.');
    sessionStorage.setItem('quickLeadName', name);

    if (isHostPage) {
      const roomName = document.getElementById('room-name').value.trim() || 'Sala de ' + name;
      const teams = document.getElementById('room-mode').value === 'teams';
      connectToServer('host', name, { roomName, teams });
      return;
    }

    const ip = document.getElementById('host-ip').value.trim();
    if (!validIPv4(ip)) return showError('Introduce una IPv4 válida, por ejemplo 192.168.1.25.');
    location.href = 'http://' + ip + ':3000/lan.html?role=client&name=' + encodeURIComponent(name);
  });

  function connectToServer(connectionRole, name, room) {
    if (typeof window.io !== 'function') {
      return showError('No se pudo cargar Socket.IO. Comprueba que has abierto la página desde el servidor del anfitrión.');
    }

    connectButton.disabled = true;
    connectButton.textContent = connectionRole === 'host' ? 'CREANDO SALA...' : 'BUSCANDO SALA...';

    const socket = window.io({
      auth: { role: connectionRole, name, room: room || undefined },
      reconnection: true,
      reconnectionAttempts: 5,
      timeout: 5000
    });

    socket.on('connect', () => {
      document.getElementById('connect-panel').hidden = true;
      lobbyPanel.hidden = false;
      document.getElementById('status-text').textContent =
        connectionRole === 'host' ? 'Sala creada correctamente' : 'Te has unido a la sala';
    });

    socket.on('lobby:ready', data => renderRoom(data.room));
    socket.on('lobby:update', data => {
      if (data.room) renderRoom(data.room);
      const list = document.getElementById('player-list');
      list.replaceChildren();
      for (const player of data.players) {
        const item = document.createElement('li');
        item.textContent = player.name;
        if (player.role === 'host') item.classList.add('host');
        list.appendChild(item);
      }
      document.getElementById('player-count').textContent = data.players.length + '/' + data.maxPlayers;
      document.getElementById('room-player-count').textContent =
        'Jugadores: ' + data.players.length + '/' + data.maxPlayers;
    });

    socket.on('lobby:error', message => {
      lobbyPanel.hidden = true;
      document.getElementById('connect-panel').hidden = false;
      connectButton.disabled = false;
      connectButton.textContent = connectionRole === 'host' ? 'CREAR SALA' : 'BUSCAR SALA';
      showError(message);
    });

    socket.on('lobby:closed', message => {
      document.getElementById('status-text').textContent = message;
      document.querySelector('.dot').style.background = '#ff5555';
    });

    socket.on('connect_error', error => {
      connectButton.disabled = false;
      connectButton.textContent = connectionRole === 'host' ? 'CREAR SALA' : 'BUSCAR SALA';
      showError(error.message || 'No se pudo conectar. Comprueba la IP y el firewall del anfitrión.');
    });
  }

  function renderRoom(room) {
    if (!room) return;
    document.getElementById('room-title').textContent = room.name;
    document.getElementById('room-address').textContent = 'IP del anfitrión: ' + location.hostname;
    document.getElementById('room-mode-label').textContent =
      'Modo: ' + (room.teams ? 'Por equipos (ALFA / OMEGA)' : 'Todos contra todos');
  }

  if (role === 'client') {
    const name = params.get('name') || '';
    if (name) {
      nameInput.value = name;
      connectToServer('client', name);
    }
  }
})();