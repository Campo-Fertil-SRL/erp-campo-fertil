"""FB-502: arma ~/.config/rclone/rclone.conf a partir del secreto RCLONE_CONF, tolerando lo que se cuela al copiarlo a mano
desde la consola del VPS: comillas «tipográficas», espacios invisibles, saltos de línea de Windows, la línea del token cortada
en dos, la falta del encabezado [gdrive] o el texto entero en base64 (`base64 -w0 /root/.config/rclone/rclone.conf`).
Nunca muestra el contenido (tiene la clave del Drive): solo dice qué está mal."""
import base64, json, os, re, sys

texto = os.environ.get("RCLONE_CONF", "")
plano = re.sub(r"\s", "", texto)
if plano and "[" not in plano and re.fullmatch(r"[A-Za-z0-9+/=]+", plano):
    try:
        texto = base64.b64decode(plano).decode("utf-8")
    except Exception:
        sys.exit("::error::RCLONE_CONF parece base64 pero no se pudo leer")
for raro, bien in {"\ufeff": "", "\r": "", "\u00a0": " ", "\u200b": "", "\u201c": '"', "\u201d": '"', "\u201e": '"',
                   "\u2033": '"', "\u2018": "'", "\u2019": "'"}.items():
    texto = texto.replace(raro, bien)
lineas = [l.strip() for l in texto.split("\n") if l.strip()]
# La línea del token puede haber quedado partida: se juntan las líneas siguientes hasta cerrar la llave
unidas = []
for l in lineas:
    if unidas and unidas[-1].startswith("token") and unidas[-1].count("{") > unidas[-1].count("}"):
        unidas[-1] += l
    else:
        unidas.append(l)
if not any(l.startswith("[") for l in unidas):
    unidas.insert(0, "[gdrive]")
if "[gdrive]" not in unidas:
    sys.exit("::error::RCLONE_CONF no tiene la sección [gdrive]")
token = next((l.split("=", 1)[1].strip() for l in unidas if re.match(r"token\s*=", l)), None)
if token is None:
    sys.exit("::error::RCLONE_CONF no tiene la línea «token = {…}»")
try:
    json.loads(token)
except ValueError:
    sys.exit("::error::La línea «token» de RCLONE_CONF está incompleta: volver a copiarla entera, de { a }")
destino = os.path.expanduser("~/.config/rclone/rclone.conf")
os.makedirs(os.path.dirname(destino), exist_ok=True)
with open(os.open(destino, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
    f.write("\n".join(unidas) + "\n")
print("[ERP] Configuración del Drive lista")
