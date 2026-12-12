# QUICK LEAD - Servidor LAN

## Requisitos
- Windows (para el iniciador .bat).
- Node.js instalado en el ordenador que alojará la sala.
- Todos los participantes conectados a la misma red local.
- Permitir Node.js en el Firewall de Windows para redes privadas.

Los clientes solo necesitan un navegador; no necesitan instalar Node.js.

## Iniciar
1. Descarga/clona el repositorio completo.
2. Instala Node.js desde https://nodejs.org/ en el ordenador anfitrión.
3. Ejecuta `iniciar-servidor.bat`.
4. Se abrirá Quick Lead en `http://localhost:3000`.
5. Entra en JUGAR > MULTIJUGADOR y crea la sala.
6. Comparte con los demás la IPv4 LAN que aparece en la ventana del servidor. Se conectan desde JUGAR > MULTIJUGADOR introduciendo esa IPv4.

Mantén abierta la ventana de Node.js mientras la sala esté activa. El puerto predeterminado es TCP 3000.

## Estado de esta primera fase
Incluye servidor HTTP local, detección y visualización de IPv4, creación de sala, consulta de sala y registro básico de jugadores mediante conexión directa.

La lista automática de salas LAN y la sincronización del combate 3D (movimiento, disparos, impactos, vidas y marcador) todavía no están implementadas. Los navegadores normales no pueden escuchar anuncios UDP de descubrimiento LAN; necesitaremos resolver esa parte con un pequeño componente local para clientes o cambiar el mecanismo de descubrimiento.
