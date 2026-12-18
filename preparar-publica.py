"""Arma la versión pública del sitio (rama «publica»): solo la portada, sin las páginas de actividades, socios ni tienda.
Uso, desde la carpeta de main:  python preparar-publica.py ../CLUB-ROCA-publica
Copia lo que está guardado en main (último commit) y saca lo que todavía no se publica."""
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote

ACTIVIDADES = r"futbol-infantil|futbol-femenino|arqueria|taekwondo|pileta"
ARCHIVOS = ["index.html", "CNAME", "app.js", "telefonos.js", "contador.js", "styles.css", "manifest.webmanifest", "service-worker.js"]
# La única conexión permitida con la base: el contador de visitas (contador.js y su permiso en index.html).
PERMITIDO = "https://skcbwurgsxtchsbqlwyt.supabase.co"
PROHIBIDO = re.compile(rf"(?:socios|directivos|tienda|turnos)[\w-]*\.(?:html|js)|supabase|(?:{ACTIVIDADES})\.html", re.I)


def git(*args, carpeta="."):
    return subprocess.run(["git", "-C", str(carpeta), *args], check=True, capture_output=True).stdout


def main():
    destino = Path(sys.argv[1]).resolve()
    if git("branch", "--show-current", carpeta=destino).decode().strip() != "publica":
        sys.exit("La carpeta de destino no está en la rama «publica»: no se tocó nada.")

    archivos = {nombre: git("show", f"main:{nombre}") for nombre in ARCHIVOS}
    texto = archivos["index.html"].decode("utf-8").replace("\r\n", "\n")
    texto = re.sub(r"[ \t]*<!-- <article.*?</article> -->\n", "", texto, flags=re.S)
    texto = re.sub(r'[ \t]*<div class="program-grid".*?</div>\n', "", texto, flags=re.S)
    texto = re.sub(rf'[ \t]*<a [^>]*href="(?:socios|directivos|tienda|turnos|{ACTIVIDADES})\.html"[^>]*>.*?</a>\n', "", texto)
    # Sin las otras páginas el menú no hace falta: para moverse están las solapitas.
    texto, menus = re.subn(r'[ \t]*<nav class="page-menu".*?</nav>\n', "", texto, flags=re.S)
    if menus != 1:
        sys.exit("Cambió el menú de la portada: hay que revisar este programa. No se tocó nada.")
    archivos["index.html"] = texto.encode("utf-8")
    sw = archivos["service-worker.js"].decode("utf-8")
    sw = re.sub(rf'  "\./(?:(?:socios|directivos|tienda|turnos)[\w-]*\.(?:html|js)|(?:{ACTIVIDADES})\.html)",\r?\n', "", sw)
    sw = re.sub(r'  "\./fotos/(?:carnet-[\w-]+\.png|gorra\.jpeg|taekwondo(?: 2)?\.jpg)",\r?\n', "", sw)
    sw = re.sub(r'(CACHE_NAME = "club-roca-v\d+)"', r'\1-publica"', sw)
    archivos["service-worker.js"] = sw.encode("utf-8")

    for nombre, datos in archivos.items():
        if PROHIBIDO.search(datos.decode("utf-8").replace(PERMITIDO, "")):
            sys.exit(f"Quedó una mención a socios o a la tienda en {nombre}: no se tocó nada.")

    # Solo las fotos y los videos que usa la portada.
    todo = "\n".join(datos.decode("utf-8") for datos in archivos.values())
    usadas = {unquote(ruta) for ruta in re.findall(r'["\'(](?:\./|/)?(fotos/[^"\')]+)', todo)}
    en_main = set(git("-c", "core.quotepath=false", "ls-tree", "-r", "--name-only", "main").decode("utf-8").splitlines())
    if usadas - en_main:
        sys.exit(f"Faltan en main: {sorted(usadas - en_main)}. No se tocó nada.")
    for ruta in usadas:
        archivos[ruta] = git("show", f"main:{ruta}")

    for ruta in git("-c", "core.quotepath=false", "ls-files", carpeta=destino).decode("utf-8").splitlines():
        if ruta not in archivos:
            (destino / ruta).unlink(missing_ok=True)
    for ruta, datos in archivos.items():
        (destino / ruta).parent.mkdir(parents=True, exist_ok=True)
        (destino / ruta).write_bytes(datos)
    print(f"Listo: {len(archivos)} archivos, {sum(map(len, archivos.values())) / 1e6:.0f} MB")


main()
