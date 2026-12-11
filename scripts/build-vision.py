"""Fetch pinned inputs and package a browser-local WASM detector."""
import hashlib
import json
import os
import shutil
import subprocess
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

CACHE = Path(".build/vision")
PACKAGE = CACHE / "package"
MODEL = "https://raw.githubusercontent.com/nikmomo/Mahjong-YOLO/28ffceed232ad95fd019c47a6c51ae7c78791a0e/"
ORT = "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/"
WEIGHTS_SHA = "ea35d50b9568fc67277538038e7c456b3f29ebd65e1de7bd141e5a1d3a9d0ff1"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fetch(name, url, checksum):
    path = CACHE / name
    if path.is_file() and digest(path) == checksum:
        return path
    with TemporaryDirectory(dir=CACHE) as tmp:
        part = Path(tmp) / name
        with urlopen(url, timeout=120) as response, part.open("wb") as out:
            shutil.copyfileobj(response, out)
        if digest(part) != checksum:
            raise ValueError(f"Unexpected checksum for {name}")
        part.replace(path)
    return path


def export_model():
    exporter = Path("scripts/export-vision.py")
    key = WEIGHTS_SHA + digest(exporter)
    stamp = CACHE / "export.json"
    outputs = [PACKAGE / "hand.onnx", PACKAGE / "labels.json"]
    if stamp.is_file() and all(p.is_file() for p in outputs):
        if json.loads(stamp.read_text()) == [key, *map(digest, outputs)]:
            return
    pt = fetch("yolo11n_best.pt", MODEL + "trained_models_v2/yolo11n_best.pt", WEIGHTS_SHA)
    with TemporaryDirectory(dir=CACHE) as tmp:
        src = Path(tmp) / pt.name
        shutil.copyfile(pt, src)
        env = dict(os.environ, YOLO_CONFIG_DIR=str((CACHE / "yolo-config").resolve()), YOLO_AUTOINSTALL="false")
        subprocess.run(["uv", "run", "--no-project", "--python", "3.11", "--script", exporter, src],
                       env=env, check=True)
        src.with_suffix(".onnx").replace(outputs[0])
        (src.parent / "labels.json").replace(outputs[1])
    stamp.write_text(json.dumps([key, *map(digest, outputs)]))


PACKAGE.mkdir(parents=True, exist_ok=True)
export_model()
archive = fetch("ort.tgz", "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.22.0.tgz",
                "e293551f9d36d003e293d0f2937fee7b3dfdcef76d71d1449b55e2d4157c7aea")
with tarfile.open(archive, "r:gz") as tar:
    for name in ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]:
        with tar.extractfile("package/dist/" + name) as src, (PACKAGE / name).open("wb") as dest:
            shutil.copyfileobj(src, dest)
for name, url, checksum in [
    ("model-license.txt", MODEL+"LICENSE", "0902daf1b9bf23e87c1d2cdfe6b5a76c8a717477f25af6a8af34bd2d087fab29"),
    ("ort-license.txt", ORT+"LICENSE", "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"),
    ("ort-notices.txt", ORT+"ThirdPartyNotices.txt", "e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc"),
    ("ultralytics-license.txt", "https://raw.githubusercontent.com/ultralytics/ultralytics/v8.3.162/LICENSE",
     "0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0"),
]:
    shutil.copyfile(fetch(name, url, checksum), PACKAGE / name)
