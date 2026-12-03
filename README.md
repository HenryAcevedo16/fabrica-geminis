# Fábrica de YouTube

Shorts animados con IA mientras duermes. Escribes una idea (o eliges un nicho y te la propone), y la fábrica investiga la
historia, escribe el guion, pone la voz, monta las escenas 3D, elige música y efectos y te deja el vídeo vertical de menos
de 60 s listo para Shorts, TikTok y Reels, con su descripción y sus créditos.

## Qué necesitas

- Una **VPS con Ubuntu 24.04**: una KVM 2 de Hostinger va sobrada (2 núcleos, 8 GB).
- **Gemini en Antigravity**: es el director de cada vídeo.
- Una clave de **Cartesia**, **ElevenLabs** o **Fish Audio** (la voz).
- Una cuenta de **Vast.ai** con saldo (opcional; en Windows se renderiza en tu propia GPU).

La música y los efectos no piden nada: la fábrica trae su propia biblioteca de sonido (unos mil temas instrumentales y
unos ocho mil efectos, con licencias Creative Commons que permiten monetizar) y Gemini elige de ahí en cada vídeo. La
atribución va sola en la descripción.

## Instalar (una línea)

En la consola web de tu VPS (en Hostinger: **VPS → Consola web**, como root), pega:

```bash
curl -fsSL https://recursos.skilio.com/fabrica-youtube/instalar.sh | bash
```

El instalador y el código se pueden leer antes de lanzarlos: están en esa misma carpeta (`instalar.sh` y
`fabrica-de-youtube.tar.gz`, que deja ahí `panel/empaquetar.py`). Tarda unos 7 minutos (la biblioteca de sonido son 6,6 GB). Al terminar te da un enlace: ábrelo, crea tu contraseña y el panel te guía por lo demás (conectar
Codex con el comando de terminal `codex login`, y pegar las claves de Cartesia y Vast.ai).

## Después

| Orden (en la consola de la VPS) | Qué hace |
|---|---|
| `fabrica estado` | Cómo está el panel |
| `fabrica enlace` | El enlace para crear la contraseña, si lo perdiste |
| `fabrica actualizar` | Baja la última versión (tus vídeos, claves y ajustes no se tocan) |
| `fabrica reiniciar` | Reinicia el panel (los vídeos en marcha siguen) |
| `fabrica registro` | Lo último que ha pasado |

## Cómo está hecho

- `panel/`: el panel web (Python estándar y HTML/CSS/JS sin compilar) y su instalador.
- `fabrica.py` / **Antigravity**: sigue `.agents/skills/short-animado/SKILL.md` para dirigir cada vídeo con Gemini.
- `formato/BIBLIA.md`: lo que hace que el formato funcione (guion, imagen, sonido) y la lista de comprobación.
- `motor/`: el motor de render (three.js sobre HyperFrames): mundos 3D de dibujos, personajes, cámara y subtítulos.
- `herramientas/`: la voz (Cartesia), el sonido (la biblioteca, `sonidos/`), las fotos de comprobación, las máquinas de
  Vast.ai, la mezcla y los idiomas (57 acentos de 40 idiomas, cada uno con su narrador nativo).

## Créditos

three.js (MIT), las tipografías Nunito y Noto Sans (SIL OFL 1.1), las banderas de flag-icons (MIT) y los iconos de marca de
Simple Icons (CC0) y de cada servicio. Las marcas son de sus dueños. Detalle en `motor/CREDITOS.md`.
