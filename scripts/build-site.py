"""Assemble the deployable directory, including offline artwork and cache manifest."""
import gzip
import hashlib
import json
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from xml.etree import ElementTree as ET

from fontTools import subset
from fontTools.ttLib import TTFont

BUILD = Path(".build")
WEB = Path("web")
FONT_BASE = "https://raw.githubusercontent.com/notofonts/noto-cjk/f8d157532fbfaeda587e826d4cd5b21a49186f7c/"
FONTS = [
    ("Sans", "Regular", "2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b"),
    ("Serif", "Bold", "8af07d4b6c2e82bcc72a30e066eaf295f11b9424f4aad2eaa9fe0e9c3b38fc73"),
]


def font_source(family, weight, checksum):
    cache = BUILD / "fonts" / (family.lower() + ".otf")
    if cache.exists() and hashlib.sha256(cache.read_bytes()).hexdigest() == checksum:
        return cache
    url = f"{FONT_BASE}{family}/OTF/SimplifiedChinese/Noto{family}CJKsc-{weight}.otf"
    with urlopen(url, timeout=90) as response:
        data = response.read()
    if hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError(f"Font checksum mismatch: {url}")
    cache.parent.mkdir(exist_ok=True)
    cache.write_bytes(data)
    return cache


def build_fonts(assets):
    # Both faces need every UI character, including characters in dynamic labels.
    chars = "".join(chr(i) for i in range(32, 127))
    for path in sorted(WEB.iterdir()):
        if path.suffix in {".html", ".js", ".css"}:
            chars += path.read_text(encoding="utf-8")
    for family, weight, digest in FONTS:
        with TTFont(font_source(family, weight, digest), recalcTimestamp=False) as font:
            options = subset.Options()
            options.hinting = False
            options.layout_features = []
            options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14, 16, 17]
            cutter = subset.Subsetter(options=options)
            cutter.populate(text=chars)
            cutter.subset(font)
            name = "Riichi " + family
            full = name + " " + weight
            ps = name.replace(" ", "") + "-" + weight
            records = {1: name, 2: weight, 3: full + " subset", 4: full, 6: ps, 16: name, 17: weight}
            for record in font["name"].names:
                if record.nameID in records:
                    record.string = records[record.nameID].encode(record.getEncoding())
            cff = font["CFF "].cff
            top = cff[0]
            cff.fontNames[0] = ps
            top.FamilyName, top.FullName = name, full
            for fd in top.FDArray:
                fd.FontName = ps + "-" + fd.FontName.rsplit("-", 1)[-1]
            font.flavor = "woff2"
            font.save(assets / ("ui-" + family.lower() + ".woff2"))


# Omit default SVG paint attributes and round coordinates to five decimals.
# This keeps the original compact tile faces when rebuilding the shared sprite.
SVG_DEFAULTS = {
    "fill": "#000000", "fill-opacity": "1", "fill-rule": "nonzero", "opacity": "1",
    "stroke": "none", "stroke-opacity": "1", "stroke-linecap": "butt", "stroke-linejoin": "miter",
    "stroke-miterlimit": "4", "stroke-dasharray": "none", "stroke-dashoffset": "0",
}
SVG_GEOMETRY = {"transform", "d", "x", "y", "cx", "cy", "width", "height", "r", "rx", "ry"}
SVG_NUMBER = re.compile(r"[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?")


def compact_number(match):
    number = round(float(match[0]), 5)
    return f"{number:.5f}".rstrip("0").rstrip(".") if number else "0"


def build_tiles(output):
    sources = BUILD / "agari/web/src/lib/assets/tiles"
    sprite = ET.Element("svg", xmlns="http://www.w3.org/2000/svg")
    sprite.append(ET.Comment("Tile art by FluffyStuff, CC0 1.0. https://github.com/FluffyStuff/riichi-mahjong-tiles"))
    names = {}
    for suit, prefix in [("m", "Man"), ("p", "Pin"), ("s", "Sou")]:
        for n in range(1, 10):
            names[f"{n}{suit}"] = f"{prefix}{n}"
        names["0" + suit] = prefix + "5-Dora"
    for i, name in enumerate(["Ton", "Nan", "Shaa", "Pei", "Haku", "Hatsu", "Chun"], 1):
        names[f"{i}z"] = name

    for code, name in names.items():
        symbol = ET.SubElement(sprite, "symbol", id="t" + code, viewBox="0 0 300 400", fill="#000", stroke="none")
        if name == "Haku":
            for x, y, w, h, r, stroke in [("58","81","184","238","9","12"), ("71","94","158","212","4","3")]:
                ET.SubElement(symbol, "rect", x=x, y=y, width=w, height=h, rx=r, fill="none",
                              stroke="#1f4b6d", attrib={"stroke-width": stroke})
            continue
        # The final layer is the tile face. The earlier layer is the background.
        layer = ET.parse(sources / (name + ".svg")).getroot().findall("{*}g")[-1]
        href_key = "{http://www.w3.org/1999/xlink}href"
        refs = {n.get(href_key)[1:] for n in layer.iter() if n.get(href_key)}
        for n in layer.iter():
            n.tag = n.tag.split("}")[-1]
            attrs = {k: SVG_NUMBER.sub(compact_number, v) for k, v in n.attrib.items()
                     if k in SVG_GEOMETRY and not (n.tag == "use" and k in {"width", "height"})}
            for declaration in n.get("style", "").split(";"):
                key, sep, value = declaration.partition(":")
                if sep and SVG_DEFAULTS.get(key) != value:
                    attrs[key] = value
            if n.get("id") in refs:
                attrs["id"] = f"t{code}-{n.get('id')}"
            if n.get(href_key):
                attrs["href"] = f"#t{code}-{n.get(href_key)[1:]}"
            n.attrib = attrs
            n.text = n.tail = None
        symbol.append(layer)
    ET.ElementTree(sprite).write(output, encoding="utf-8")


def package(site):
    shutil.copytree(WEB, site)
    vision = site / "vision"
    vision.mkdir()
    # The build cache may also contain binaries from older runtime versions.
    for name in ("hand.onnx", "labels.json", "ort.wasm.min.js", "ort-wasm-simd.wasm",
                 "model-license.txt", "ort-license.txt", "ort-notices.txt", "ultralytics-license.txt"):
        src = BUILD / "vision/package" / name
        if src.suffix in {".onnx", ".wasm"}:
            (vision / (src.name + ".gz")).write_bytes(gzip.compress(src.read_bytes(), compresslevel=9, mtime=0))
        else:
            shutil.copy2(src, vision / src.name)
    shutil.copytree(BUILD / "pkg", site / "pkg", dirs_exist_ok=True)
    build_fonts(site / "assets")
    build_tiles(site / "assets/tiles.svg")
    template = Path("scripts/sw.js.in").read_text(encoding="utf-8")
    files = sorted(p for p in site.rglob("*") if p.is_file() and p.name != "sw.js")
    urls = ["./" + p.relative_to(site).as_posix() for p in files]
    digest = hashlib.sha256(template.encode())
    for url, path in zip(urls, files):
        digest.update(url.encode() + b"\0" + hashlib.sha256(path.read_bytes()).digest())
    worker = template.replace("__BUILD_ID__", digest.hexdigest()[:16]).replace("__ASSETS__", json.dumps(urls, indent=2))
    (site / "sw.js").write_text(worker, encoding="utf-8")


if __name__ == "__main__":
    with TemporaryDirectory(dir=BUILD) as tmp:
        stage = Path(tmp) / "site"
        package(stage)
        dist = Path("dist")
        previous = Path(tmp) / "previous"
        if dist.exists():
            dist.rename(previous)
        try:
            stage.rename(dist)
        except OSError:
            if previous.exists():
                previous.rename(dist)
            raise
    print("Built dist/")
