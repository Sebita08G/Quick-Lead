(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const role = params.get('role');
  const nameInput = document.getElementById('player-name');
  const ipInput = document.getElementById('host-ip');
  const clientFields = document.getElementById('client-fields');
  const connectPanel = document.getElementById('connect-panel');
  const lobbyPanel = document.getElementById('lobby-panel');
  const errorEl = document.getElementById('error');
  const connectButton = document.getElementById('connect-button');
  const isHostPage = role === 'host' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.hostname === '::1');

  clientFields.hidden = isHostPage;
  if (isHostPage) {
    nameInput.value = sessionStorage.getItem('quickLeadName') || 'Anfitrión';
    connectButton.textContent = 'CREAR SALA';
  } else {
    nameInput.value = sessionStorage.getItem('quickLeadName') || '';
  }

  function validIPv4(value) {
    const parts = value.split('.');
    return parts.length === 4 && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
  }

  function showError(message) {
    errorEl.textContent = message;
  }

  connectButton.addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (!name) return showError('Escribe tu nombre.');
    if (name.length > 18) return showError('El nombre admite hasta 18 caracteres.');
    sessionStorage.setItem('quickLeadName', name);

    if (isHostPage) {
      connectToServer('host', name);
      return;
    }

    const ip = ipInput.value.trim();
    if (!validIPv4(ip)) return showError('Introduce una dirección IPv4 válida, por ejemplo 192.168.1.25.');
    location.href = 'http://' + ip + ':3000/lan.html?role=client&name=' + encodeURIComponent(name);
  });

  function connectToServer(connectionRole, name) {
    if (typeof window.io !== 'function') {
      return showError('No se pudo cargar Socket.IO. Comprueba que has abierto esta página desde el servidor del anfitrión.');
    }

    connectButton.disabled = true;
    connectButton.textContent = 'CONECTANDO...';
    const socket = window.io({
      auth: { role: connectionRole, name },
      reconnection: true,
      reconnectionAttempts: 5,
      timeout: 5000
    });

    socket.on('connect', () => {
      connectPanel.hidden = true;
      lobbyPanel.hidden = false;
      document.getElementById('status-text').textContent = 'Conectado al servidor LAN';
      document.getElementById('server-address').textContent = 'Servidor: ' + location.host;
    });

    socket.on('lobby:ready', data => {
      document.getElementById('status-text').textContent =
        data.role === 'host' ? 'Sala creada. Esperando jugadores...' : 'Conectado. Esperando al anfitrión...';
    });

    socket.on('lobby:update', data => {
      const list = document.getElementById('player-list');
      list.replaceChildren();
      for (const player of data.players) {
        const item = document.createElement('li');
        item.textContent = player.name;
        if (player.role === 'host') item.classList.add('host');
        list.appendChild(item);
      }
      document.getElementById('player-count').textContent = data.players.length + '/' + data.maxPlayers;
    });

    socket.on('lobby:error', message => {
      connectPanel.hidden = false;
      lobbyPanel.hidden = true;
      connectButton.disabled = false;
      showError(message);
    });
    socket.on('lobby:closed', message => {
      document.getElementById('status-text').textContent = message;
      document.querySelector('.dot').style.background = '#ff5555';
    });
    socket.on('connect_error', error => {
      connectButton.disabled = false;
      connectButton.textContent = isHostPage ? 'CREAR SALA' : 'CONECTAR';
      showError(error.message || 'No se pudo conectar. Comprueba la IP y el firewall del anfitrión.');
    });
  }

  if (role === 'client') {
    const name = params.get('name') || '';
    if (name) {
      nameInput.value = name;
      connectToServer('client', name);
    }
  }
})();
