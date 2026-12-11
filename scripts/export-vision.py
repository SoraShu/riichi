# /// script
# requires-python = ">=3.11,<3.12"
# dependencies = ["ultralytics==8.3.162", "torch==2.7.1", "torchvision==0.22.1", "onnx==1.17.0", "numpy==1.26.4", "opencv-python-headless==4.11.0.86"]
# [tool.uv]
# # Ultralytics requests the desktop wheel. Both wheels provide the same cv2 module.
# exclude-dependencies = ["opencv-python"]
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download-r2.pytorch.org/whl/cpu"
# explicit = true
# [tool.uv.sources]
# torch = [{ index = "pytorch-cpu", marker = "sys_platform != 'darwin'" }]
# torchvision = [{ index = "pytorch-cpu", marker = "sys_platform != 'darwin'" }]
# ///
"""Export the verified Mahjong-YOLO checkpoint to a static 640px ONNX graph."""
import json
import sys
from pathlib import Path

import onnx
from ultralytics import YOLO

source = Path(sys.argv[1])
model = YOLO(source)
labels = [model.names[i] for i in range(len(model.names))]
tiles = {f"{n}{s}" for s in "mps" for n in range(10)} | {f"{n}z" for n in range(1, 8)}
assert len(labels) == 38 and set(labels) == tiles | {"UNKNOWN"}, labels
out = Path(model.export(format="onnx", imgsz=640, opset=17, dynamic=False,
                        simplify=False, nms=False, device="cpu", batch=1))
graph = onnx.load(out)
def shape(value):
    return [d.dim_value for d in value.type.tensor_type.shape.dim]
assert shape(graph.graph.input[0]) == [1, 3, 640, 640]
assert shape(graph.graph.output[0]) == [1, 4 + len(labels), 8400]
(source.parent / "labels.json").write_text(json.dumps(labels), encoding="utf-8")
# Training paths and the export timestamp are not needed for inference.
del graph.metadata_props[:]
onnx.save(graph, out)
