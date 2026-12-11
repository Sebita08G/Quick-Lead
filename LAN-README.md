# Quick Lead - Multijugador LAN (base de conexión)

## Requisitos

- **Anfitrión:** Windows, Node.js LTS instalado y permiso del Firewall de Windows para conexiones entrantes al puerto TCP 3000.
- **Clientes:** navegador moderno; no necesitan Node.js.
- Todos los ordenadores deben estar en la misma red local y el router no debe tener activado el aislamiento entre clientes Wi-Fi.

## Iniciar el servidor

1. En el ordenador anfitrión, descomprime el proyecto.
2. Haz doble clic en `start-server.bat`.
3. La primera vez se instalará Socket.IO con `npm install`.
4. Se abrirá la página de creación de sala en el navegador.
5. La consola mostrará las direcciones IPv4 detectadas. Comparte con los clientes la IPv4 de la red que estáis usando, no la dirección pública.
6. Mantén abierta la ventana de consola durante toda la sesión.

## Unirse

1. El cliente abre `lan.html` desde la web de Quick Lead o desde su copia del proyecto.
2. Introduce su nombre y la IPv4 del anfitrión.
3. Quick Lead lo redirige a `http://IP-DEL-ANFITRION:3000/lan.html` y se incorpora a la lista de jugadores.

## Estado de esta implementación

Esta primera fase implementa el servidor LAN local, la entrada por IP, la conexión Socket.IO y la lista de jugadores conectados. **Todavía no sincroniza la partida 3D**: movimiento, disparos, impactos, vidas, bots, marcador y temporizador siguen siendo locales. Esa integración es una fase posterior y no debe confundirse con una partida multijugador terminada.

El modo individual original permanece separado y sin cambios en su lógica.
