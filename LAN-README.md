# Quick Lead - Multijugador LAN

## Crear una sala

1. En el ordenador anfitrión, instala Node.js LTS y descomprime el proyecto.
2. Ejecuta `start-server.bat`. El servidor se inicia en el puerto TCP 3000 y abre la pantalla de creación.
3. Escribe el nombre de la sala, el nombre del anfitrión y selecciona el modo: todos contra todos o por equipos.
4. Pulsa **CREAR SALA** y deja abierta la consola mientras dure la sesión.
5. Comparte con los demás jugadores la IPv4 local que aparece en la consola.

El Firewall de Windows debe permitir conexiones entrantes de Node.js por el puerto 3000.

## Unirse a una sala

1. Abre Quick Lead y selecciona Multijugador.
2. Escribe tu nombre y la IPv4 del anfitrión.
3. Pulsa **BUSCAR SALA**. Si existe una sala abierta en esa dirección, se mostrará su nombre, IP, modo y jugadores conectados.

## Cómo funciona la búsqueda

Esta versión funciona únicamente dentro de la misma red local. No existe un listado global automático: cada jugador consulta una sala introduciendo la IP del anfitrión. El navegador no puede descubrir por sí solo todos los equipos de la red.

## Estado

Esta fase incorpora creación de salas, selección del modo, consulta por IP y visualización de los datos de la sala y sus jugadores. **Todavía no sincroniza la partida 3D**: movimiento, disparos, impactos, vidas, bots, marcador y temporizador siguen siendo locales. La integración del combate online será una fase posterior.
