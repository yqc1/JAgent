"""Import a bounded, local-only YOLO detection dataset without evaluating dataset instructions."""

import hashlib
import io
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import stat
import warnings
import zipfile

import yaml
from PIL import Image


class Invalid(Exception):
    """Safe, developer-authored error for the desktop. Never include a filename or raw exception."""


def require(ok, message):
    if not ok:
        raise Invalid(message)


def validate_names(names):
    if isinstance(names, dict):
        require(set(names) == set(range(len(names))) and all(type(k) is int for k in names),
                "类别编号必须从 0 连续递增")
        names = list(names[i] for i in range(len(names)))
    require(isinstance(names, list) and 1 <= len(names) <= 512, "请在 data.yaml 中声明 1 至 512 个类别")
    require(all(isinstance(x, str) and x == x.strip() and re.fullmatch(r"[\w -]{1,48}", x)
                for x in names), "类别名请使用 1 至 48 个中英文、数字、空格、连字符或下划线")
    require(len(set(names)) == len(names), "请移除重复的类别名")
    return names


def local_path(value):
    require(isinstance(value, str), "请使用本地相对路径")
    value = value.removeprefix("./").removesuffix("/")
    parts = value.split("/")
    require(len(parts) <= 12 and len(value) <= 500 and all(
        p not in ("", ".", "..") and p[-1] not in ". " and not re.search(r'[\\:\0-\x1f]', p)
        for p in parts), "数据集包含绝对路径、上级路径或不支持的文件名")
    return PurePosixPath(value)


def config(raw):
    require(len(raw) <= 128 * 1024, "data.yaml 超过 128 KiB")
    # Only one shallow mapping, simple sequences and scalar class names. Never honor a download hook.
    class LocalLoader(yaml.SafeLoader):
        depth = 0

        def compose_node(self, parent, index):
            require(self.depth < 6 and not self.check_event(yaml.AliasEvent), "数据集配置过深或使用了 YAML 引用")
            self.depth += 1
            result = super().compose_node(parent, index)
            self.depth -= 1
            return result

        def construct_mapping(self, node, deep=False):
            value = super().construct_mapping(node, deep)
            require(len(value) == len(node.value), "data.yaml 有重复的属性")
            return value

    value = yaml.load(raw, Loader=LocalLoader)
    require(isinstance(value, dict) and set(value) <= {"path", "train", "val", "test", "names", "nc"},
            "data.yaml 只支持本地检测划分和类别，请移除下载指令及额外配置")
    require(value.get("path", ".") in (".", "./", ""), "请使用以 data.yaml 所在目录为根的相对路径")
    names = validate_names(value.get("names"))
    require(value.get("nc", len(names)) == len(names), "nc 与类别数不一致")
    if value.get("test"):
        local_path(value["test"])
    layout = {}
    for group in ("train", "val"):
        source = local_path(value.get(group))
        valid = (group,) if group == "train" else ("val", "valid")
        require(source.parts in [(p, "images") for p in valid] + [("images", p) for p in valid],
                "请使用 images/train、images/val 或 train/images、valid/images")
        labels = PurePosixPath(*("labels" if p == "images" else p for p in source.parts))
        layout[group] = (source, labels)
    return names, layout


def inspect_label(raw, size):
    require(len(raw) <= 512 * 1024, "单个标注文件超过 512 KiB")
    lines = [s.split() for s in raw.decode("utf-8-sig").splitlines() if s.strip()]
    require(len(lines) <= 2000, "每张图片最多支持 2000 个框")
    unique = set()
    for row in lines:
        require(len(row) == 5 and re.fullmatch("[0-9]{1,4}", row[0]) and int(row[0]) < size,
                "标注应为 类别编号 x中心 y中心 宽 高，类别须在范围内")
        try:
            x, y, w, h = [float(v) for v in row[1:]]
        except ValueError:
            raise Invalid("标注坐标必须是数字") from None
        require(all(math.isfinite(v) and 0 <= v <= 1 for v in (x, y, w, h)) and w > 0 and h > 0
                and w / 2 <= min(x, 1-x) + 1e-5 and h / 2 <= min(y, 1-y) + 1e-5,
                "检测框越界，请使用相对图片宽高归一化的中心点和尺寸")
        unique.add((int(row[0]), x, y, w, h))
    require(len(unique) == len(lines), "同一张图片含重复标注框")
    return len(lines)


def entries(folder, archive):
    if archive:
        for item in archive.infolist():
            name = local_path(item.filename)
            mode = (item.external_attr >> 16) & 0o170000
            require(mode in (0, stat.S_IFDIR, stat.S_IFREG) and not item.flag_bits & 1,
                    "不支持链接、设备文件或加密 ZIP")
            require(item.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                    "ZIP 请使用普通存储或 Deflate 压缩")
            yield name, None if item.is_dir() else item, item.file_size
    else:
        def fail(_):
            raise Invalid("无法完整读取数据集目录")
        for parent, folders, files in os.walk(folder, onerror=fail, followlinks=False):
            for entry in folders + files:
                file = Path(parent, entry)
                name = local_path(file.relative_to(folder).as_posix())
                meta = file.lstat()
                require(not (getattr(meta, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)
                        and (stat.S_ISDIR(meta.st_mode) or stat.S_ISREG(meta.st_mode) and meta.st_nlink == 1),
                        "请移除数据集中的链接、联接点或特殊文件")
                yield name, None if stat.S_ISDIR(meta.st_mode) else file, meta.st_size


def prepare(source, target, progress):
    source = Path(source)
    require(not source.is_symlink() and not getattr(source, "is_junction", lambda: False)(),
            "请直接选择数据集目录或 ZIP")
    if source.is_dir():
        return _import(source, None, target, progress)
    require(source.is_file() and source.stat().st_size <= 2 * 1024**3, "ZIP 超过 2 GiB 或无法读取")
    with zipfile.ZipFile(source) as archive:
        return _import(None, archive, target, progress)


def _import(folder, archive, target, progress):
    files, keys, headers = {}, set(), []
    total = 0
    for index, (name, item, length) in enumerate(entries(folder, archive)):
        total += length
        require(index < 25000 and total <= 2 * 1024**3 and length <= 24 * 1024**2,
                "导入上限为 25000 项、单文件 24 MiB、解压后合计 2 GiB")
        key = str(name).casefold()
        require(key not in keys, "目录或 ZIP 中存在重名项")
        keys.add(key)
        if item is None:
            continue
        if name.name in ("data.yaml", "data.yml", "dataset.yaml"):
            headers.append(name)
        # Caches, scripts, arbitrary extra files and test data never enter the managed dataset.
        files[name] = (item, length)
    require(len(headers) == 1, "请在数据集中提供且只提供一个 data.yaml")

    def read(name):
        item, length = files[name]
        if not archive:
            require(item.resolve(strict=True).is_relative_to(folder.resolve(strict=True))
                    and not item.is_symlink(), "数据集包含越界路径")
        with (archive.open(item) if archive else item.open("rb")) as stream:
            raw = stream.read(length + 1)
        require(len(raw) == length, "数据集读取期间发生变化")
        return raw

    header = headers[0]
    names, layout = config(read(header))
    manifest = json.dumps({"train": "images/train", "val": "images/val", "names": names},
                          ensure_ascii=False, separators=(",", ":")).encode()
    digest = hashlib.sha256(manifest)
    target.mkdir(parents=True, exist_ok=False)
    (target / "data.yaml").write_bytes(manifest)
    seen = set()
    result = {"names": names, "boxes": 0, "empty": 0, "missing": 0}
    for group, (images, labels) in layout.items():
        images, labels = header.parent / images, header.parent / labels
        photos = sorted(p for p in files if p.is_relative_to(images) and p.suffix.lower() in (".jpg", ".jpeg", ".png"))
        annotations = {p for p in files if p.is_relative_to(labels) and p.suffix.lower() == ".txt"}
        require(photos, "训练和验证划分都必须有 JPG 或 PNG 图片")
        result[group] = len(photos)
        (target / "images" / group).mkdir(parents=True)
        (target / "labels" / group).mkdir(parents=True)
        boxes = 0
        stems = set()
        for i, photo in enumerate(photos):
            if i % 25 == 0:
                progress("trainSet" if group == "train" else "valSet", i, len(photos))
            ann = (labels / photo.relative_to(images)).with_suffix(".txt")
            require(ann not in stems, "同一图片名对应多个标注")
            stems.add(ann)
            if ann not in annotations:
                result["missing"] += 1
                text = b""
            else:
                annotations.remove(ann)
                text = read(ann)
            count = inspect_label(text, len(names))
            boxes += count
            if not count:
                result["empty"] += 1
            raw = read(photo)
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(raw)) as image:
                    kind = "PNG" if photo.suffix.lower() == ".png" else "JPEG"
                    require(image.format == kind and min(image.size) >= 10 and image.width * image.height <= 24_000_000
                            and getattr(image, "n_frames", 1) == 1, "图片损坏、格式不符或尺寸超限")
                    image.load()
            key = hashlib.sha256(raw).digest()
            require(key not in seen, "存在内容完全相同的重复图片，请检查训练集和验证集的划分")
            seen.add(key)
            digest.update(group.encode() + key + hashlib.sha256(text).digest())
            new = f"{i:06d}"
            (target / "images" / group / (new + photo.suffix.lower())).write_bytes(raw)
            (target / "labels" / group / (new + ".txt")).write_bytes(text)
        require(not annotations, "有标注找不到对应的图片")
        require(boxes > 0, "训练和验证划分都需要有效的检测框")
        result["boxes"] += boxes
    return {**result, "digest": digest.hexdigest()}
