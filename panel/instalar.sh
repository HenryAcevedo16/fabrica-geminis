#!/usr/bin/env bash
# =============================================================================
#  La Fábrica de YouTube: el estudio de shorts que trabaja mientras duermes. Instalador para una VPS con Ubuntu 24.04.
#
#  Se pega UNA línea en la consola del servidor (como root) y deja el panel montado, con HTTPS y su contraseña:
#
#      curl -fsSL https://recursos.skilio.com/fabrica-youtube/instalar.sh | bash
#
#  El código viene en un paquete que está junto a este instalador, en la carpeta de su página
#  (fabrica-de-youtube.tar.gz, con su VERSION dentro). Lo deja ahí panel/empaquetar.py. La biblioteca de sonido (la música
#  y los efectos de los que elige Codex, unos 7 GB) viene aparte (sonidos.tar, de herramientas/biblioteca.py) y se guarda
#  en datos/: solo se baja la primera vez y cuando cambia.
#
#  Al terminar imprime un enlace: se abre en el navegador, se crea la contraseña y el panel guía el resto (Codex,
#  Cartesia, vast.ai). Se puede volver a lanzar cuantas veces haga falta: no repite lo hecho y NO toca los datos
#  (vídeos, claves, cuenta de Codex, ajustes).
#
#  Variables (casi nunca hacen falta):
#      NOCTURNO_ORIGEN=https://...         la carpeta de donde se bajan el paquete y este instalador
#      NOCTURNO_SONIDOS=https://...        la carpeta de donde se baja la biblioteca de sonido
#      NOCTURNO_REPO=usuario/repositorio   en vez del paquete, el código de un repositorio de GitHub (NOCTURNO_RAMA=main)
#      NOCTURNO_DOMINIO=midominio.com      el nombre por el que se entra (por defecto el de la máquina: en Hostinger,
#                                          srvXXXXXX.hstgr.cloud ya apunta aquí y vale para el certificado)
#      NOCTURNO_CORREO=yo@ejemplo.com      para los avisos de caducidad del certificado
#      NOCTURNO_SIN_TLS=1                  sin certificado (solo para probar)
#      NOCTURNO_SIN_SERVICIO=1             en un contenedor sin systemd (para probar el instalador): arranca el panel a mano y
#                                          se salta el servidor web, el certificado y el cortafuegos
#
#  ESTADO (20-11-2026): escrito a partir del instalador del estudio de vídeo (as-video-studio/instalar.sh, probado en
#  Hostinger), probado en un contenedor Ubuntu 24.04 y en una KVM 2 de Hostinger recién reinstalada (panel/DESPLIEGUE.md).
# =============================================================================
set -euo pipefail

ORIGEN="${NOCTURNO_ORIGEN:-https://recursos.skilio.com/fabrica-youtube}"
ORIGEN="${ORIGEN%/}"
SONIDOS="${NOCTURNO_SONIDOS:-https://recursos.skilio.com/fabrica-sonidos}"
SONIDOS="${SONIDOS%/}"
REPO="${NOCTURNO_REPO:-}"
RAMA="${NOCTURNO_RAMA:-main}"
RAIZ="/opt/fabrica-youtube"
USUARIO="fabrica"
PUERTO=8420
DOMINIO="${NOCTURNO_DOMINIO:-}"
CORREO="${NOCTURNO_CORREO:-}"
REGISTRO="/var/log/fabrica-youtube-instalacion.log"

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo /tmp)"
LOCAL=0
[ -f "$AQUI/servidor.py" ] && [ -f "$AQUI/../fabrica.py" ] && LOCAL=1

if [ -t 1 ]; then N=$'\033[0m'; B=$'\033[1m'; V=$'\033[32m'; R=$'\033[31m'; A=$'\033[33m'; G=$'\033[90m'; else N=""; B=""; V=""; R=""; A=""; G=""; fi
TOTAL=12; NUM=0
paso()  { NUM=$((NUM + 1)); printf '\n%s[%2d/%d]%s %s%s%s\n' "$G" "$NUM" "$TOTAL" "$N" "$B" "$*" "$N"; }
bien()  { printf '        %s✓%s %s\n' "$V" "$N" "$*"; }
nota()  { printf '        %s·%s %s\n' "$G" "$N" "$*"; }
aviso() { printf '        %s!%s %s\n' "$A" "$N" "$*"; }
fallo() { printf '\n%s ✗ %s%s\n   Lo que ha pasado está en %s\n\n' "$R" "$*" "$N" "$REGISTRO"; exit 1; }

# En una VPS recién creada, Ubuntu hace sus actualizaciones automáticas en los primeros minutos: dos apt a la vez se pisan
# (la caché de paquetes acaba corrupta). Se paran sus temporizadores mientras dura esto, se espera a que acabe lo que ya
# corre, y cada apt espera al anterior.
apt_espera() {
  local i
  for i in $(seq 1 180); do
    if ! pgrep -f '(^|/)(apt-get|apt|dpkg|unattended-upgrade)( |$)' >/dev/null \
       && ! fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock /var/cache/apt/archives/lock >/dev/null 2>&1; then
      return 0
    fi
    [ "$i" = 1 ] && nota "esperando a que el sistema termine sus actualizaciones..."
    sleep 5
  done
  fallo "El sistema lleva 15 minutos actualizándose y no suelta apt. Reinicia la VPS y vuelve a lanzar esto."
}
apt_() { apt_espera; apt-get -o DPkg::Lock::Timeout=600 "$@"; }
node_mayor() { command -v node >/dev/null && node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

touch "$REGISTRO" && chmod 600 "$REGISTRO"
exec > >(tee -a "$REGISTRO") 2>&1
# needrestart (el que avisa de qué servicios reiniciar tras apt) no pinta nada aquí: llenaba la pantalla de avisos
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a NEEDRESTART_SUSPEND=1

printf '\n%s  La Fábrica de YouTube%s · el estudio de shorts que trabaja mientras duermes\n' "$B" "$N"

# -------------------------------------------------------------------------------------------------------- 1
paso "Comprobando la máquina"
[ "$(id -u)" -eq 0 ] || fallo "Hay que ser root. En la consola de la VPS, entra como root."
. /etc/os-release 2>/dev/null || fallo "No reconozco este sistema."
# una imagen mínima (un contenedor) puede venir sin Python ni curl: se ponen antes de comprobar nada
if ! command -v python3 >/dev/null || ! command -v curl >/dev/null; then
  { apt_ update -qq && apt_ install -y -qq python3 curl ca-certificates >/dev/null; } || fallo "No se pudo instalar Python ni curl."
fi
case "${ID:-}:${VERSION_ID:-}" in
  ubuntu:24.04) bien "Ubuntu $VERSION_ID" ;;
  ubuntu:*) aviso "Ubuntu $VERSION_ID no está probado (lo probado es 24.04). Sigo." ;;
  *) fallo "Esto necesita Ubuntu 24.04 (aquí hay ${PRETTY_NAME:-otra cosa}). En el panel de Hostinger: Sistema operativo → Ubuntu 24.04." ;;
esac
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' || fallo "Hace falta Python 3.11 o más nuevo."
[ "$(uname -m)" = "x86_64" ] || fallo "Hace falta un procesador x86_64."
MEM=$(( $(awk '/MemTotal/{print $2}' /proc/meminfo) / 1024 / 1024 ))
LIBRE=$(( $(df -Pk / | awk 'NR==2{print $4}') / 1024 / 1024 ))
bien "$(nproc) núcleos, ${MEM} GB de memoria, ${LIBRE} GB libres"
[ "$MEM" -ge 3 ] || fallo "Con ${MEM} GB no llega: hacen falta 4 GB como mínimo (el plan KVM 2 trae 8)."
[ "$LIBRE" -ge 20 ] || [ -f "$RAIZ/datos/sonidos/sonido.db" ] \
  || fallo "Quedan ${LIBRE} GB libres y hacen falta 20 (la biblioteca de sonido ocupa unos 7)."
curl -fsS --max-time 15 -o /dev/null https://deb.nodesource.com/ || fallo "Esta máquina no llega a internet."
[ -n "$DOMINIO" ] || DOMINIO="$(hostname -f 2>/dev/null || hostname)"
bien "Se servirá en: $DOMINIO"

# -------------------------------------------------------------------------------------------------------- 2
paso "Lo básico (un par de minutos)"
if command -v systemctl >/dev/null && [ -d /run/systemd/system ]; then
  systemctl stop apt-daily.timer apt-daily-upgrade.timer >/dev/null 2>&1 || true
  trap 'systemctl start apt-daily.timer apt-daily-upgrade.timer >/dev/null 2>&1 || true' EXIT
  systemctl stop apt-daily.service >/dev/null 2>&1 || true
fi
apt_ update -qq
apt_ install -y -qq python3 python-is-python3 python3-numpy ffmpeg git curl ca-certificates gnupg nginx certbot python3-certbot-nginx ufw fonts-dejavu-core openssh-client sudo rsync psmisc >/dev/null 2>>"$REGISTRO" \
  || fallo "No se pudo instalar lo básico."
bien "Python, ffmpeg, git, nginx y certbot"

# -------------------------------------------------------------------------------------------------------- 3
paso "Node y el CLI de Codex"
# Node 22 de NodeSource (el de Ubuntu 24.04 es el 18 y viene sin npm). Su script hace su propio apt-get update: si se
# pisa con otro apt no siempre lo dice, así que se comprueba la versión y se reintenta.
for intento in 1 2 3; do
  [ "$(node_mayor)" -ge 20 ] && command -v npm >/dev/null && break
  apt_espera
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >>"$REGISTRO" 2>&1 || true
  apt_ install -y -qq nodejs >>"$REGISTRO" 2>&1 || true
  [ "$intento" = 3 ] || sleep 5
done
[ "$(node_mayor)" -ge 20 ] && command -v npm >/dev/null || fallo "No se pudo instalar Node 20 o más nuevo (hay $(node -v 2>/dev/null || echo ninguno))."
bien "Node $(node -v)"
npm install -g --no-fund --no-audit @openai/codex >>"$REGISTRO" 2>&1 || fallo "No se pudo instalar el CLI de Codex."
bien "Codex CLI $(codex --version 2>/dev/null | head -1)"

# -------------------------------------------------------------------------------------------------------- 4
paso "El navegador (para las fotos de comprobación de las escenas)"
if ! command -v google-chrome-stable >/dev/null; then
  curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  apt_ install -y -qq /tmp/chrome.deb >/dev/null || fallo "No se pudo instalar Chrome."
  rm -f /tmp/chrome.deb
fi
bien "$(google-chrome-stable --version | sed 's/[[:space:]]*$//')"

# -------------------------------------------------------------------------------------------------------- 5
paso "El usuario del servicio y sus carpetas"
id "$USUARIO" >/dev/null 2>&1 || useradd --system --home-dir "$RAIZ/home" --create-home --shell /bin/bash "$USUARIO"
mkdir -p "$RAIZ"/{app,datos/videos,datos/panel,datos/manos,home/.ssh}
chmod 700 "$RAIZ/datos" "$RAIZ/home/.ssh"
bien "$RAIZ (el código en app/, lo tuyo en datos/)"

# -------------------------------------------------------------------------------------------------------- 6
paso "El código"
if [ "$LOCAL" = 1 ]; then
  rsync -a --delete --exclude videos --exclude sonidos --exclude biblioteca --exclude 'panel/datos' --exclude claves.env \
    --exclude '__pycache__' "$AQUI/../" "$RAIZ/app/" 2>/dev/null \
    || cp -a "$AQUI/../." "$RAIZ/app/"
  bien "Copiado desde $AQUI/.."
elif [ -n "$REPO" ]; then
  if [ -d "$RAIZ/app/.git" ]; then git -C "$RAIZ/app" fetch -q origin "$RAMA" && git -C "$RAIZ/app" reset -q --hard "origin/$RAMA"
  else rm -rf "$RAIZ/app" && git clone -q --depth 1 -b "$RAMA" "https://github.com/$REPO.git" "$RAIZ/app"; fi
  bien "$(git -C "$RAIZ/app" log -1 --format='%h %s' | cut -c1-70)"
else
  nota "bajando de ${ORIGEN#*://}..."
  PAQ="$(mktemp -d)"
  curl -fsSL --retry 3 --max-time 300 -o "$PAQ/codigo.tar.gz" "$ORIGEN/fabrica-de-youtube.tar.gz" \
    || fallo "No se pudo bajar el código de $ORIGEN/fabrica-de-youtube.tar.gz."
  mkdir -p "$PAQ/app" && tar -xzf "$PAQ/codigo.tar.gz" -C "$PAQ/app" && [ -f "$PAQ/app/fabrica.py" ] \
    || fallo "El paquete del código ha llegado roto. Vuelve a lanzar esto."
  # se sincroniza encima, sin borrar la carpeta: un vídeo en marcha trabaja desde ella
  mkdir -p "$RAIZ/app"
  rsync -a --delete --exclude videos --exclude sonidos --exclude 'panel/datos' --exclude claves.env --exclude cupo.jsonl \
    --exclude '__pycache__' "$PAQ/app/" "$RAIZ/app/"
  rm -rf "$PAQ"
  bien "Versión $(cat "$RAIZ/app/VERSION" 2>/dev/null || echo 'sin número')"
fi
# Lo del usuario vive en datos/ y la fábrica lo encuentra donde lo busca: actualizar reemplaza app/ y no toca nada de esto
rm -rf "$RAIZ/app/videos"; ln -sfn "$RAIZ/datos/videos" "$RAIZ/app/videos"
touch "$RAIZ/datos/claves.env"; chmod 600 "$RAIZ/datos/claves.env"; ln -sfn "$RAIZ/datos/claves.env" "$RAIZ/app/claves.env"
ln -sfn "$RAIZ/datos/manos" "$RAIZ/home/.fabrica-shorts"
[ -f "$RAIZ/app/cupo.jsonl" ] || ln -sfn "$RAIZ/datos/cupo.jsonl" "$RAIZ/app/cupo.jsonl"

# -------------------------------------------------------------------------------------------------------- 7
paso "La biblioteca de sonido (la música y los efectos)"
SON="$RAIZ/datos/sonidos"
QUIERO="$(curl -fsSL --max-time 30 "$SONIDOS/sonidos.version" 2>/dev/null | head -1 || true)"
TENGO="$(head -1 "$SON/VERSION" 2>/dev/null || true)"
if [ -z "$QUIERO" ]; then
  if [ -f "$SON/sonido.db" ]; then bien "$TENGO (no se pudo mirar si hay una más nueva)"
  else aviso "No se pudo bajar la biblioteca de sonido: los vídeos saldrían sin música. Vuelve a lanzar esto."; fi
elif [ "$QUIERO" = "$TENGO" ] && [ -f "$SON/sonido.db" ]; then
  bien "$TENGO (ya estaba)"
else
  # Son casi 7 GB de una tirada, y una conexión así se corta a veces (el 20-11-2026, en una KVM 2 recién instalada, a los
  # 3,4 GB: «transfer closed»). Por eso se baja a un fichero que sigue donde se quedó, y no a un tar en tubería, que obliga
  # a empezar de cero: reintenta solo, y si aun así falla, volver a lanzar esto también sigue desde ahí. La versión, el
  # ETag y el tamaño dicen si lo bajado a medias es de esta misma biblioteca; If-Range lo comprueba en el servidor.
  gb() { printf '%d,%d GB' $(( $1 / 1000000000 )) $(( $1 % 1000000000 / 100000000 )); }
  CAB="$(curl -fsSIL --max-time 30 "$SONIDOS/sonidos.tar" | tr -d '\r' || true)"
  TAM="$(printf '%s\n' "$CAB" | awk 'tolower($1) == "content-length:" {print $2}' | tail -1)"
  ETAG="$(printf '%s\n' "$CAB" | awk 'tolower($1) == "etag:" {print $2}' | tail -1)"
  [ -n "$TAM" ] || fallo "No se pudo bajar la biblioteca de sonido (el servidor no contesta). Vuelve a lanzar esto."
  TAR="$RAIZ/datos/sonidos.tar.parte"
  CLAVE="$QUIERO | $ETAG | $TAM"
  [ "$(cat "$TAR.version" 2>/dev/null)" = "$CLAVE" ] || rm -f "$TAR"
  printf '%s\n' "$CLAVE" > "$TAR.version"
  tengo() { stat -c %s "$TAR" 2>/dev/null || echo 0; }
  rm -rf "$SON.nueva"   # lo que dejó a medias una instalación anterior
  # hace falta sitio para lo que falta del tar y para sacarlo entero, más un margen
  HUECO=$(( $(df -Pk "$RAIZ/datos" | awk 'NR==2{print $4}') * 1024 ))
  [ "$HUECO" -ge $(( TAM - $(tengo) + TAM + 1000000000 )) ] \
    || fallo "No hay sitio para la biblioteca de sonido: quedan $(gb "$HUECO") y hacen falta $(gb $(( TAM - $(tengo) + TAM + 1000000000 )))."
  if [ "$(tengo)" -gt 0 ]; then nota "sigo la descarga de antes: van $(gb "$(tengo)") de $(gb "$TAM")..."
  else nota "bajando $(gb "$TAM") (solo la primera vez y cuando cambia)..."; fi
  for intento in $(seq 1 30); do
    [ "$(tengo)" -ge "$TAM" ] && break
    ANTES="$(tengo)"
    # --speed-limit/--speed-time: una conexión que se queda colgada (menos de 50 kB/s durante un minuto) se corta y se sigue
    if curl -fsSL -C - ${ETAG:+-H "If-Range: $ETAG"} --connect-timeout 20 --speed-limit 50000 --speed-time 60 \
         -o "$TAR" "$SONIDOS/sonidos.tar" 2>>"$REGISTRO"; then
      continue
    else
      ERR=$?
    fi
    # 33: el servidor no quiso seguir desde ahí (la biblioteca cambió mientras tanto): se empieza de cero
    [ "$ERR" = 33 ] && rm -f "$TAR"
    echo "sonidos.tar: curl salió con $ERR en el intento $intento, con $(tengo) de $TAM bytes" >>"$REGISTRO"
    [ "$intento" = 30 ] && break
    if [ "$(tengo)" -gt "$ANTES" ]; then nota "se cortó a los $(gb "$(tengo)"): sigo desde ahí..."; sleep 3
    else sleep 10; fi
  done
  [ "$(tengo)" = "$TAM" ] \
    || { [ "$(tengo)" -gt "$TAM" ] && rm -f "$TAR"; fallo "No se pudo bajar la biblioteca de sonido (van $(gb "$(tengo)") de $(gb "$TAM")). Vuelve a lanzar esto: sigue desde ahí."; }
  rm -rf "$SON.nueva" && mkdir -p "$SON.nueva"
  if ! { tar -x -f "$TAR" -C "$SON.nueva" 2>>"$REGISTRO" && [ -f "$SON.nueva/sonido.db" ]; }; then
    rm -rf "$SON.nueva" "$TAR" "$TAR.version"
    fallo "La biblioteca de sonido ha llegado rota. Vuelve a lanzar esto (se baja otra vez)."
  fi
  rm -f "$TAR" "$TAR.version"
  rm -rf "$SON.vieja"; if [ -d "$SON" ]; then mv "$SON" "$SON.vieja"; fi
  mv "$SON.nueva" "$SON" && rm -rf "$SON.vieja"
  bien "$(head -1 "$SON/VERSION")"
fi
ln -sfn "$SON" "$RAIZ/app/sonidos"

# -------------------------------------------------------------------------------------------------------- 7
paso "La llave para entrar en las GPU alquiladas"
if [ -f "$RAIZ/home/.ssh/vast_ed25519" ]; then
  LLAVE="Ya estaba: no se cambia (si ya está dada de alta en vast.ai, sigue valiendo)."
else
  ssh-keygen -q -t ed25519 -N "" -C "fabrica@$DOMINIO" -f "$RAIZ/home/.ssh/vast_ed25519"
  LLAVE="Creada. El panel la da de alta en tu cuenta de vast.ai cuando pongas la clave."
fi
chown -R "$USUARIO:$USUARIO" "$RAIZ"
bien "$LLAVE"

# -------------------------------------------------------------------------------------------------------- 8
paso "El servicio"
cat > /etc/systemd/system/fabrica-youtube.service <<EOF
[Unit]
Description=La Fábrica de YouTube, el panel de la fábrica de shorts
After=network-online.target
Wants=network-online.target

[Service]
User=$USUARIO
WorkingDirectory=$RAIZ/app
Environment=HOME=$RAIZ/home
Environment=NOCTURNO_DATOS=$RAIZ/datos/panel
Environment=NOCTURNO_DETRAS_DE_PROXY=1
Environment=NOCTURNO_URL_PUBLICA=https://$DOMINIO
Environment=PYTHONUTF8=1
ExecStart=/usr/bin/python3 $RAIZ/app/panel/servidor.py --host 127.0.0.1 --puerto $PUERTO
Restart=always
RestartSec=3
# Solo se para el panel: las producciones en marcha (fabrica.py lanzar) siguen aunque el panel se reinicie o se actualice
KillMode=process
NoNewPrivileges=true
# Sin PrivateTmp: con él, al reiniciar el panel systemd borra el /tmp privado del servicio, y ahí tiene el CLI de Codex la
# carpeta de trabajo de cada producción en marcha: seguía viva pero ya no podía ejecutar ni una orden (20-11-2026)
PrivateTmp=false

[Install]
WantedBy=multi-user.target
EOF
if [ "${NOCTURNO_SIN_SERVICIO:-0}" = 1 ]; then
  pkill -f "panel/servidor.py --host 127.0.0.1 --puerto $PUERTO" 2>/dev/null || true
  sudo -u "$USUARIO" env HOME="$RAIZ/home" NOCTURNO_DATOS="$RAIZ/datos/panel" NOCTURNO_DETRAS_DE_PROXY=1 PYTHONUTF8=1 \
    nohup python3 "$RAIZ/app/panel/servidor.py" --host 127.0.0.1 --puerto "$PUERTO" > /var/log/fabrica-youtube.log 2>&1 &
  sleep 3
  curl -fsS -o /dev/null "http://127.0.0.1:$PUERTO/api/sesion" || fallo "El panel no arranca: /var/log/fabrica-youtube.log"
  bien "En marcha sin systemd (puerto $PUERTO)"
else
  systemctl daemon-reload
  systemctl enable -q fabrica-youtube
  systemctl restart fabrica-youtube
  sleep 2
  systemctl is-active -q fabrica-youtube || fallo "El panel no arranca: journalctl -u fabrica-youtube -n 50"
  bien "En marcha (puerto $PUERTO, solo por dentro)"
fi

# -------------------------------------------------------------------------------------------------------- 9
paso "El servidor web y el certificado"
if [ "${NOCTURNO_SIN_SERVICIO:-0}" = 1 ]; then
  nota "sin servicio: ni servidor web ni certificado (prueba en un contenedor)"
else
cat > /etc/nginx/sites-available/fabrica-youtube <<EOF
server {
    listen 80;
    server_name $DOMINIO;
    client_max_body_size 5m;
    location /api/eventos {
        proxy_pass http://127.0.0.1:$PUERTO;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_read_timeout 1h;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    location / {
        proxy_pass http://127.0.0.1:$PUERTO;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 300s;
    }
}
EOF
ln -sfn /etc/nginx/sites-available/fabrica-youtube /etc/nginx/sites-enabled/fabrica-youtube
rm -f /etc/nginx/sites-enabled/default
nginx -t -q && systemctl reload nginx
if [ "${NOCTURNO_SIN_TLS:-0}" != 1 ]; then
  if certbot --nginx -d "$DOMINIO" --non-interactive --agree-tos --redirect ${CORREO:+-m "$CORREO"} ${CORREO:---register-unsafely-without-email} >/dev/null 2>&1; then
    bien "HTTPS con Let's Encrypt"
  else
    aviso "No se pudo pedir el certificado para $DOMINIO (¿apunta aquí ese nombre?). Sigue en http; vuelve a lanzar esto cuando apunte."
  fi
fi
fi

# -------------------------------------------------------------------------------------------------------- 10
paso "El cortafuegos"
if [ "${NOCTURNO_SIN_SERVICIO:-0}" = 1 ]; then
  nota "sin servicio: el cortafuegos no se toca"
else
  ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  bien "Abiertos solo 22, 80 y 443"
fi

# -------------------------------------------------------------------------------------------------------- 11
paso "La orden fabrica"
# se actualiza de donde se instaló: del repositorio si se pidió así, si no de la carpeta de la página
if [ -n "$REPO" ]; then ACTUALIZA="curl -fsSL https://raw.githubusercontent.com/$REPO/$RAMA/panel/instalar.sh | NOCTURNO_REPO=$REPO bash"
else ACTUALIZA="curl -fsSL $ORIGEN/instalar.sh | NOCTURNO_ORIGEN=$ORIGEN bash"; fi
# Se escribe aparte y se cambia de golpe: al actualizar, quien lanza este instalador es la propia orden `fabrica`, y si se
# reescribe encima mientras corre, bash sigue leyéndola por donde iba y acaba con un «syntax error» (salió el 21-11-2026 al
# añadir una orden nueva: todo quedaba bien, pero parecía que había fallado)
cat > /usr/local/bin/fabrica.nueva <<EOF
#!/usr/bin/env bash
# fabrica estado | enlace | clave | actualizar | reiniciar | registro
case "\${1:-estado}" in
  estado) systemctl --no-pager status fabrica-youtube | head -5; sudo -u $USUARIO HOME=$RAIZ/home python3 $RAIZ/app/fabrica.py estado ;;
  enlace) sudo -u $USUARIO NOCTURNO_DATOS=$RAIZ/datos/panel python3 -c "import sys; sys.path.insert(0, '$RAIZ/app/panel'); from cuentas import Acceso; a = Acceso(); print('Ya tienes contraseña: entra en https://$DOMINIO' if a.configurado else 'https://$DOMINIO')" ;;
  clave) sudo -u $USUARIO NOCTURNO_DATOS=$RAIZ/datos/panel python3 -c "import sys; sys.path.insert(0, '$RAIZ/app/panel'); from cuentas import Acceso; Acceso().olvida()" && systemctl restart fabrica-youtube && echo "Contraseña borrada y sesiones cerradas (los vídeos en marcha siguen). Abre https://$DOMINIO y crea una nueva." ;;
  actualizar) $ACTUALIZA ;;
  reiniciar) systemctl restart fabrica-youtube && echo "Reiniciado (los vídeos en marcha siguen)" ;;
  registro) journalctl -u fabrica-youtube -n 80 --no-pager ;;
  *) echo "fabrica estado | enlace | clave | actualizar | reiniciar | registro" ;;
esac
EOF
chmod 755 /usr/local/bin/fabrica.nueva
mv -f /usr/local/bin/fabrica.nueva /usr/local/bin/fabrica
ENLACE="$(/usr/local/bin/fabrica enlace)"
PROTO=https; [ "${NOCTURNO_SIN_TLS:-0}" = 1 ] && PROTO=http

if [ "${ENLACE#Ya tienes}" != "$ENLACE" ]; then
  # al actualizar: la contraseña ya está creada
  printf '\n%s  Listo.%s Ya tienes contraseña: entra en %s%s://%s%s\n\n' "$V$B" "$N" "$B" "$PROTO" "$DOMINIO" "$N"
else
  printf '\n%s  Listo.%s Abre este enlace en tu navegador para crear tu contraseña y conectar tus cuentas:\n\n      %s%s%s\n\n' "$V$B" "$N" "$B" "${ENLACE/https:/$PROTO:}" "$N"
  printf '  %sLa primera vez que lo abras te pide crear la contraseña. Para volver a verlo: fabrica enlace%s\n\n' "$G" "$N"
fi
