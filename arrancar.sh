#!/usr/bin/env bash
# Instalación inicial y visor local. Las siguientes ejecuciones no necesitan red.
set -euo pipefail
raiz="$(cd "$(dirname "$0")" && pwd)"
py="$raiz/vision/.venv/bin/python"
if [[ ! -x "$py" || "$raiz/vision/uv.lock" -nt "$raiz/vision/.venv/.instalado" ]]; then
  (cd "$raiz/vision" && uv sync --frozen --python 3.12 && touch .venv/.instalado)
fi
case "${1:-}" in
  preparar-obras|preparar-modelos|camaras) exec "$py" -m vangogh "$@" ;;
esac
if [[ ! -d "$raiz/web/node_modules" ]]; then
  (cd "$raiz/web" && npm ci --no-fund --no-audit)
fi
if [[ ! -f "$raiz/web/dist/index.html" ]] || [[ -n "$(find "$raiz/web/src" "$raiz/web/index.html" -newer "$raiz/web/dist/index.html" -print -quit)" ]]; then
  (cd "$raiz/web" && npm run build)
fi
if [[ ! -f "$raiz/obras/indice.json" ]]; then
  "$py" -m vangogh preparar-obras
fi
case " $* " in
  *" --simulate "*|*" --sin-camara "*|*" --help "*) ;;
  *) if [[ ! -f "$raiz/models/rf-detr-nano.pth" || ! -f "$raiz/models/face_detection_yunet_2023mar.onnx" ]]; then
       "$py" -m vangogh preparar-modelos
     fi ;;
esac
exec "$py" -m vangogh iniciar "$@"
