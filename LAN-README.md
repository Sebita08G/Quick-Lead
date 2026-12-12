# QUICK LEAD - Multijugador LAN (versión experimental)

## Requisitos
- Node.js instalado en el ordenador anfitrión.
- Todos los participantes conectados a la misma red local.
- Permitir Node.js en el Firewall de Windows para redes privadas.
- Los clientes solo necesitan un navegador moderno; no necesitan instalar Node.js.

## Iniciar una sala
1. Descarga el repositorio completo en el ordenador anfitrión.
2. Instala Node.js desde https://nodejs.org/.
3. Ejecuta `iniciar-servidor.bat`.
4. Se abrirá Quick Lead en `http://localhost:3000`.
5. Entra en JUGAR > MULTIJUGADOR, introduce tu nombre y crea una sala.
6. Comparte la IPv4 LAN mostrada en la consola del servidor.
7. Los demás jugadores entran en JUGAR > MULTIJUGADOR, escriben esa IPv4 y pulsan CONECTAR.
8. Cuando estén dentro, el anfitrión pulsa INICIAR PARTIDA.

El puerto TCP predeterminado es 3000. Mantén abierta la consola del servidor durante toda la sesión.

## Qué incluye esta versión de prueba
- Servidor HTTP y WebSocket sin dependencias externas.
- Creación de sala, conexión directa por IPv4 y lista de participantes en tiempo real.
- Límite de plazas y bloqueo de nuevas entradas cuando comienza la partida.
- El anfitrión puede iniciar la partida para todos.
- Los jugadores remotos aparecen en el escenario y se actualizan sus posiciones, orientación y estado básico.
- El anfitrión mantiene los bots que caben en las plazas restantes.
- Si el anfitrión cierra la conexión, la sala se cierra; si sale un cliente, se elimina de la lista.

## Limitaciones conocidas: todavía NO es el multijugador final
Esta entrega sirve para probar la conexión LAN, el lobby, el inicio conjunto y la replicación visual básica. Aún falta sincronizar como una única simulación:
- Disparos, balas, impactos, daño, regeneración y cuchillo.
- Muertes, reapariciones, invulnerabilidad y efectos de combate.
- Marcador, feed de eliminaciones, temporizador y pantalla de resultados compartidos.
- IA de bots y colisiones con jugadores remotos.
- Pausa, revancha y reconexión coordinadas.
- Interpolación de movimiento, validación de estado y protección contra estados falsificados.

La búsqueda automática de salas LAN tampoco está incluida: introduce la IPv4 del anfitrión manualmente. Esta versión no debe considerarse completa ni competitiva hasta implementar y probar esas partes.

## Prueba recomendada
Prueba primero con dos ordenadores conectados a la misma Wi-Fi o Ethernet. Si no conecta, revisa el permiso de Node.js en el Firewall de Windows y comprueba que ambos equipos usan la misma red local.
