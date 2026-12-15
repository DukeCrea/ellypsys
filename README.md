# ELLYPSYS · Galería interactiva

[Entrar en la galería](https://ellypsys.vercel.app/)

Elige una obra en la barra superior o usa las flechas del teclado. Puedes cambiar de artista sin reiniciar la cámara. En la web, **Obra completa** muestra todo el lienzo y **Ampliar** vuelve a llenar la pantalla.

| Obra | Interacción |
|---|---|
| [La noche estrellada · Vincent van Gogh](https://ellypsys.vercel.app/?obra=noche-estrellada) | Cada rostro enciende una estrella. A partir de la segunda persona, también se mueven el ciprés, las colinas y las copas de los árboles, y se iluminan las ventanas. |
| [El jardín de las delicias · El Bosco](https://ellypsys.vercel.app/?obra=el-bosco) | Cada visitante mueve una esfera de cristal que amplía detalles del tríptico. |
| [Una tarde de domingo en la isla de la Grande Jatte · Georges Seurat](https://ellypsys.vercel.app/?obra=seurat) | Cada visitante guía una mariposa con alas de puntos de color. |

## Compartir la obra

En la versión pública, **Activar cámara** solicita permiso para detectar rostros en el propio navegador. Usa la cámara frontal del dispositivo y no solicita audio. La esquina superior derecha muestra la imagen en espejo con un marco de color y un número temporal por rostro. El recuadro permanece al cambiar de obra y desaparece al salir. Cada pestaña tiene su propio cielo. La opción **Probar sin cámara** simula dos visitantes y permite arrastrar la segunda estrella, esfera o mariposa. **Salir** detiene la cámara. Para ver el paisaje completo en el teléfono, gira la pantalla en horizontal.

El despliegue de Vercel parte de la raíz del repositorio. El comando `npm ci --prefix web && npm run build:publico --prefix web` compila la versión independiente en `web/dist-publico`. Solo se publica ese directorio. Las tres pinturas, sus campos de pinceladas y el detector se incluyen en `web/share`. La instalación local utiliza otro directorio de salida y mantiene el seguimiento de cuerpos de la DJI.

## Encender en este Mac

1. Conecta la DJI por USB y selecciona el modo webcam en la cámara.
2. Abre Terminal en la carpeta ELLYPSYS. Si estás en otra carpeta, escribe `cd ~/orca/projects/ELLYPSYS`.
3. Ejecuta `./arrancar.sh`. Acepta el permiso de cámara de macOS si aparece. Chrome abre una ventana a pantalla completa.
4. Si necesitas volver al visor con el programa ya en marcha, abre [la dirección local](http://127.0.0.1:8766/).

Para terminar, pulsa **⌘ Q** en la ventana de la instalación y **Control C** en la Terminal que ejecuta el programa. Cerrar solo el navegador deja el proceso de cámara activo. Si arrancaste desde el chat, puedes pedir que se detenga.

## Primera instalación en otro Mac

Instala [Chrome](https://www.google.com/chrome/), [Node.js LTS](https://nodejs.org/), [uv](https://docs.astral.sh/uv/getting-started/installation/) y las herramientas de Apple con `xcode-select --install`. Estas últimas permiten consultar la lista de cámaras sin abrirlas. Copia la carpeta del proyecto y ejecuta `./arrancar.sh` con internet la primera vez. El programa prepara Python 3.12 y el visor, descarga la obra y los modelos y abre la ventana. El original en alta resolución de Wikimedia ronda los 696 MB y tarda varios minutos. Si la descarga se interrumpe, repite el comando.

Una vez completada la instalación, se usan los archivos locales. Para preparar los recursos por separado, ejecuta `./arrancar.sh preparar-obras` y `./arrancar.sh preparar-modelos`. El segundo verifica las sumas SHA-256 de los dos modelos.

## Controles

| Tecla | Acción |
|---|---|
| F | Pantalla completa en una pestaña normal |
| C | Mostrar u ocultar el recuadro de la cámara |
| M | Invertir el espejo de la cámara y de las posiciones |
| D | Ver rendimiento, latencia, señal y número de personas |
| R | Reiniciar los colores temporales |
| P | Inspeccionar el campo de pinceladas |
| V | Alternar entre la obra y la prueba de fluido con su misma paleta |
| ← / → | Cambiar de obra |
| N | Pasar a la siguiente obra |

## Cámara y pruebas

- `./arrancar.sh camaras` lista los dispositivos. Para seleccionar un índice concreto, por ejemplo el 2, usa `./arrancar.sh --camara 2`.
- `./arrancar.sh --sin-camara` muestra el cielo vacío.
- `./arrancar.sh --simulate 5` permite ensayar con cinco visitantes ficticios.
- `./arrancar.sh --video "/ruta/al/archivo.mp4"` usa un vídeo local en bucle.

Detén el proceso anterior antes de arrancar otro. Si la DJI se desconecta, el cuadro sigue animado y se reintenta la conexión. Comprueba en sala que vuelve la señal al reconectar el USB y que el seguimiento se mantiene cuando dos personas se tapan por completo.

## Ajustes

Edita `config.json` con el programa detenido. `camara.nombre_contiene` selecciona OsmoPocket por nombre aunque cambie su número. `camara.indice` tiene prioridad si se indica un número. Ancho, alto y fps son los valores solicitados al dispositivo, que puede entregar otra orientación o resolución. `resolucion_analisis` limita el lado largo del fotograma de análisis. El modelo es RF-DETR Nano y `seguidor` acepta `bytetrack` o `botsort`. En este Mac se usa la GPU Apple M5 mediante MPS.

`velocidad` controla el movimiento del cielo. `recuadro_ancho` es la fracción del ancho de pantalla, limitada en vertical para no tapar el cuadro. `espejo` cambia el sentido horizontal y `max_personas` permite hasta 16 visitantes. El visor extrae los colores de la pintura. Los centros y halos proceden de cuatro estrellas de la misma reproducción. `modo_inicial` se deja en `obra`. `intensidad` regula la respuesta del paisaje y el empuje del fluido. La tinta y la disipación corresponden al modo fluido. El cambio de obra es manual.

## Privacidad y medición

YuNet localiza caras y RF-DETR detecta personas. El seguimiento emplea identificadores temporales, sin identificar a nadie por su nombre ni crear perfiles faciales. Si no se ve la cara, se enmarca la parte superior del cuerpo. La aplicación procesa las imágenes en memoria y solo sirve datos por 127.0.0.1. El recuadro se recibe también cuando se oculta con C. El panel D mide desde la entrega del fotograma por OpenCV hasta la recepción de los datos en el navegador. El tiempo del sensor, el filtrado posterior y la pantalla quedan fuera de esa cifra.

Los créditos y licencias están en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
