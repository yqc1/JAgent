"""One local job per isolated Python process. No endpoints, shell commands or user scripts."""

import csv
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import sys

# The process is invoked with -I. Only the application's bundled code goes on sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
ROOT = Path.cwd()
WIRE = sys.stdout
sys.stdout = sys.stderr  # libraries may write banners or terminal control codes at any time


def emit(event):
    WIRE.write(json.dumps(event, ensure_ascii=True, allow_nan=False, separators=(",", ":")) + "\n")
    WIRE.flush()


def progress(phase, done, total, metrics=None):
    emit({"phase": phase, "done": done, "total": total, "metrics": metrics})


def offline(event, args):
    # Guard against accidental dependency downloads and telemetry. This is not a sandbox for untrusted code.
    if event in ("socket.connect", "socket.getaddrinfo", "socket.gethostbyname", "socket.sendto"):
        raise PermissionError("offline")


def runtime():
    os.environ.update(YOLO_OFFLINE="true", YOLO_AUTOINSTALL="false", YOLO_VERBOSE="false",
                      YOLO_CONFIG_DIR=str(ROOT / "settings"), MPLCONFIGDIR=str(ROOT / "plot"),
                      OMP_NUM_THREADS="2", MKL_NUM_THREADS="2", OPENBLAS_NUM_THREADS="2",
                      OPENCV_FFMPEG_CAPTURE_OPTIONS="protocol_whitelist;file", WANDB_MODE="disabled",
                      COMET_MODE="DISABLED", MPLBACKEND="Agg")
    sys.addaudithook(offline)
    import torch
    import ultralytics
    import cv2
    from ultralytics import settings
    settings.update({k: False for k in ("sync", "hub", "clearml", "comet", "dvc", "mlflow",
                                        "neptune", "raytune", "tensorboard", "wandb") if k in settings})
    torch.set_num_threads(2)
    cv2.setNumThreads(1)
    return {"version": ultralytics.__version__, "torch": str(torch.__version__),
            "python": sys.version.split()[0], "cuda": torch.cuda.is_available()}


def load(weight, fingerprint):
    from ultralytics import YOLO
    from dataset import require, validate_names
    path = Path(weight)
    require(path.suffix == ".pt" and path.is_file() and not path.is_symlink(), "请选择已确认来源的 .pt 权重")
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024**2), b""):
            h.update(chunk)
    require(h.hexdigest() == fingerprint, "权重文件已改变，请重新导入并确认来源")
    model = YOLO(str(path))
    require(model.task == "detect", "只支持 YOLO 目标检测模型")
    validate_names(model.names)
    return model


def number(value):
    if value is None or value == "":
        return None
    n = float(value)
    return round(n, 6) if math.isfinite(n) else None


def scores(row):
    row = {k.strip(): v for k, v in row.items()}
    return {"map50": number(row.get("metrics/mAP50(B)")), "map": number(row.get("metrics/mAP50-95(B)")),
            "precision": number(row.get("metrics/precision(B)")), "recall": number(row.get("metrics/recall(B)")),
            "loss": number(row.get("train/box_loss"))}


def train(job, model):
    from dataset import prepare, require
    # Never pass a user's YAML, previously generated cache, or arbitrary training overrides downstream.
    info = prepare(job["data"], ROOT / "copy", progress)
    require(info["digest"] == job["dataDigest"], "数据集内容已改变，请重新导入")
    cfg = job["config"]
    epochs = cfg["epochs"]
    freeze = cfg["freeze"]
    require(0 <= freeze < len(model.model.model), "冻结层数须小于模型层数")
    require(cfg["device"] in ("cpu", "cuda:0"), "仅支持本机 CPU 或第一块 CUDA 设备")
    progress("train", 0, epochs)

    def update(trainer):
        progress("train", min(epochs, int(trainer.epoch) + 1), epochs, scores(trainer.metrics or {}))

    model.add_callback("on_fit_epoch_end", update)
    model.train(data=str(ROOT / "copy" / "data.yaml"), project=str(ROOT), name="fit", exist_ok=False,
                epochs=epochs, batch=cfg["batch"], imgsz=cfg["size"], device=cfg["device"], workers=0,
                optimizer="AdamW", lr0=cfg["lr"], freeze=freeze or None, amp=False, cache=False, plots=False,
                patience=0, val=True, save=True, verbose=False, resume=False, close_mosaic=0)
    run = ROOT / "fit"
    with (run / "results.csv").open(encoding="utf-8-sig") as f:
        history = [scores(row) for row in csv.DictReader(f)]
    require(len(history) == epochs, "训练提前结束，未发布不完整的权重")
    for tag in ("best", "last"):
        path = run / "weights" / (tag + ".pt")
        require(path.is_file() and not path.is_symlink(), "训练完成但未找到有效权重")
        shutil.move(str(path), ROOT / (tag + ".pt"))
    return {"metrics": history}


def detect(job, model):
    import cv2
    from dataset import require, validate_names
    media = Path(job["media"])
    with media.open("rb") as stream:
        head = stream.read(16)
    require((head[4:8] == b"ftyp" and media.suffix in (".mp4", ".mov"))
            or (head[:4] == b"\x1aE\xdf\xa3" and media.suffix == ".webm"),
            "请选择实际的 MP4、WebM 或 MOV 视频")
    cap = cv2.VideoCapture(str(media), cv2.CAP_FFMPEG)
    try:
        require(cap.isOpened(), "视频无法解码，建议转为 H.264 MP4 或 VP9 WebM")
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps = cap.get(cv2.CAP_PROP_FPS)
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        require(1 <= fps <= 240 and total > 0 and total / fps <= 3600
                and min(width, height) > 0 and width * height <= 4096 * 2160,
                "无法读取视频信息，或视频超过 1 小时、4K 或 240 fps")
        step = max(math.ceil(total / 1800), 1 if job["sampling"] == "dense" else max(1, round(fps)))
        estimated = math.ceil(total / step)
        frames = []
        index = 0
        progress("detect", 0, estimated)
        while cap.grab():
            require(index <= total + 1, "视频帧数与元信息不符，请先转码")
            if index % step == 0:
                ok, frame = cap.retrieve()
                require(ok and frame.shape[:2] == (height, width), "视频帧无法读取或画面尺寸变化")
                ms = round(cap.get(cv2.CAP_PROP_POS_MSEC))
                require(0 <= ms <= 3_600_000 and (not frames or ms > frames[-1]["ms"]),
                        "视频缺少递增时间戳，请转为恒定帧率视频")
                boxes = model.predict(frame, conf=0.10, iou=0.45, imgsz=640, device=job["device"],
                                      max_det=100, verbose=False, save=False)[0].boxes
                detections = []
                for x0, y0, x1, y1, p, label in boxes.data.tolist():
                    detections.append([int(label), round(p, 6), round(x0), round(y0), round(x1), round(y1)])
                frames.append({"ms": ms, "boxes": detections})
                require(len(frames) <= 1800, "视频采样超限")
                if len(frames) == 1 or len(frames) % 4 == 0:
                    progress("detect", len(frames), estimated)
            index += 1
        require(frames and index == total, "视频提前结束或帧数不一致，请转码后重试")
        duration = max(round(total * 1000 / fps), frames[-1]["ms"] + 1)
        require(duration <= 3_600_000, "视频时长超出限制")
        return {"width": width, "height": height, "fps": round(fps, 5), "stride": step,
                "durationMs": duration, "frames": frames, "names": validate_names(model.names)}
    finally:
        cap.release()


def main():
    job = json.load(sys.stdin)
    op = job["op"]
    try:
        from dataset import Invalid, prepare, validate_names
    except Exception:
        emit({"error": "视觉环境需要 PyYAML 和 Pillow，请核对所选 Python 环境"})
        return 1
    error = "请检查数据集的 YAML、ZIP、图片或标注文件"
    try:
        if op == "dataset":
            result = prepare(job["source"], ROOT / "data", progress)
        else:
            error = "无法加载视觉环境，请安装匹配的 PyTorch、Ultralytics、OpenCV 和 torchvision"
            engine = runtime()
            if op == "probe":
                result = engine
            else:
                if job.get("device", job.get("config", {}).get("device")) == "cuda:0" and not engine["cuda"]:
                    raise Invalid("当前环境没有可用的 CUDA 设备，请选择 CPU")
                error = "无法加载权重，请检查模型格式与 Ultralytics 版本"
                model = load(job["weight"], job["digest"])
                if op == "weight":
                    result = {"names": validate_names(model.names)}
                elif op == "train":
                    error = "训练失败，请核对数据、权重、设备、磁盘空间和批量大小"
                    result = train(job, model)
                elif op == "detect":
                    error = "检测失败，请核对视频编码及模型兼容性"
                    result = detect(job, model)
                else:
                    raise Invalid("未知的视觉操作")
        (ROOT / "result.json").write_text(json.dumps(result, ensure_ascii=False, allow_nan=False,
                                                   separators=(",", ":")), encoding="utf-8")
        emit({"ready": True})
        return 0
    except Invalid as e:
        emit({"error": str(e)})
    except Exception as e:
        if isinstance(e, MemoryError) or "out of memory" in str(e).lower():
            error = "内存或显存不足，请降低批量、输入尺寸或改用 CPU"
        emit({"error": error, "type": type(e).__name__})
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
