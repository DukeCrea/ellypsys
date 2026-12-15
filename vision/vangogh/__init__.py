"""Van Gogh Vivo — proceso de visión y servidor local."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
OBRAS = RAIZ / "obras"
MODELOS = RAIZ / "models"
WEB_DIST = RAIZ / "web" / "dist"
CONFIG = RAIZ / "config.json"
OBRA = "noche-estrellada"
