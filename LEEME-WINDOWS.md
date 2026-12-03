# Fábrica de YouTube en Windows (local con Gemini / Antigravity)

Esta edición usa **Gemini en Antigravity** y render local en Windows.
`panel/instalar.sh` es solo para la VPS Ubuntu: en Windows NO se usa.

## Instalar (una vez, en PowerShell)
    winget install Python.Python.3.11
    winget install OpenJS.NodeJS.LTS
    winget install Gyan.FFmpeg
    winget install Google.Chrome

Cierra y abre PowerShell para que cojan el PATH. Comprueba: `python --version` (3.11+), `node --version`, `ffmpeg -version`.

## Arrancar
1. Trabaja en `e:\proyectos\Fabrica`.
2. Edita `iniciar-windows.bat` para elegir la voz y haz doble clic.
3. Se abre http://127.0.0.1:8521: crea la contraseña y pega las claves de voz (ElevenLabs, Fish o Cartesia). Vast.ai no hace falta.
4. Para crear o continuar un vídeo, pídeselo directamente a **Gemini en Antigravity** indicando la idea o la carpeta `videos/<nombre>/`.

## Voces en español (por API)
Con ElevenLabs o Fish, el selector «Voz» del panel muestra las voces de TU cuenta, las que hablan español primero.
Pruébalo antes: `python herramientas\voz.py voces-api es-ES` (con la clave puesta) y debe listar nombres e ids.
ElevenLabs: las voces añadidas a tu cuenta (como Dan Dan) salen en la lista; con eleven_multilingual_v2 cualquiera habla español.
Fish: salen las tuyas y las públicas en español más valoradas. Si una voz no sale, pega su id en `--voz <id>`.

## Probar el render (hazlo antes de crear shorts)
    python herramientas\probar-render.py
Comprueba Node, ffmpeg, Chrome y GPU; renderiza una escena de prueba de 20 s y dice si usó GPU o CPU y cuánto tardó.

## Sonido (7 GB)
La biblioteca de música/efectos NO viene en el zip. Sin ella los vídeos salen sin música ni efectos.
Con la carpeta ya bajada: `python herramientas\biblioteca.py preparar <origen> sonidos` y, si la pones en otro sitio, `set FABRICA_SONIDOS=...`.

## Render con tu RX 9060 XT
Chrome usa la tarjeta con `--browser-gpu`; si no llega a ella cae a CPU solo (más lento, mismo resultado). Verás "GPU" o "CPU" en el registro.
Si falla con la tarjeta, prueba el render en CPU. HyperFrames se descarga con npm la primera vez.

## Sin verificar
- Los IDs de voz de ElevenLabs (`VOCES_EL`) están escritos de memoria: usa un voice_id de tu cuenta.
- Con Fish los tiempos de palabra son aproximados.
- El ritmo (`atempo`) está calibrado para Cartesia.

## Antigravity (Gemini)

- El panel web en `http://127.0.0.1:8521` sirve como tablero para ver vídeos, previsualizar renders y gestionar claves de voz.
- La dirección de cada short la hace **Gemini en Antigravity** siguiendo `.agents/skills/short-animado/SKILL.md` y los cinco perfiles especializados de `.codex/agents/` (`verificador`, `constructor-plato`, `montador-acto`, `sonidista`, `critico`) mediante subagentes.
