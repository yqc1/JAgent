# 在 JAgent 会话里使用 YOLO

当前源码版桌面端的个人工作区支持本机目标检测。已有权重时，从输入框旁的 **YOLO** 开始。需要微调时，打开 **视觉工作台**。普通聊天无需 Python。

![真实会话中的检测框与时间筛选](images/vision-chat.png)

## 连接本机环境

在独立的 Python 环境中安装依赖。下面以 Windows PowerShell 和 CPU 为例。CUDA 用户需自行选择匹配的 PyTorch 环境。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install ultralytics torch torchvision opencv-python pyyaml pillow
```

点「选择 Python」，选择这个环境的解释器。点「导入 .pt」，选择可信的 Ultralytics 目标检测权重。确认文件来源和 SHA-256 后再加载。解释器、依赖和 .pt 都可能执行代码，独立进程不提供安全沙箱。JAgent 不随包提供环境或模型。分发和商用前请核对[模型与软件授权](https://www.ultralytics.com/license)及[检查点安全说明](https://github.com/pytorch/pytorch/security/policy)。

## 从视频提问

1. 在会话中接入权重，添加本机视频并点「本地检测」。支持 MP4、WebM、MOV，最多 64 MiB、1 小时、1,800 个采样帧。优先使用恒定帧率的 H.264 MP4 或 VP9 WebM。解码失败、时长或帧数不一致时请先转码。
2. 选择类别、最低置信度和同帧最少目标数。点击时间点查看检测框，可对照原画、标记漏检或误检。标记用于本地复核，不会自行修改训练标签。对同一视频用多版权重检测后，可切换记录对比。
3. 点「引用检测结果」后查看摘要，发送前可移除。只向选定的对话模型提供本轮问题、权重短指纹、类别、阈值、计数条件、时长、采样数、峰值、匹配帧数和最早 64 个匹配时刻及框数。类别名也会共享。不要在问题里粘贴敏感信息。
4. 该轮主 Agent 仅能读取选定摘要，员工派工、终端及其他工具关闭。后续提问如需同一结果，重新引用。新会话需重新接入。历史「查看检测」恢复当时筛选，切换权重不会重算历史。

视频、数据集、检测记录和权重副本留在本机工作区。工作台删除只清理受管理副本和相关检测及标记，保留原始文件、已发送的聊天与摘要。由你选择的外部环境须自行信任。

## 用自己的标注微调

在「数据集」导入目录或 ZIP。使用一个本地 data.yaml，例如下列结构，类别顺序应与标注一致。

```yaml
train: images/train
val: images/val
names: [car, truck]
```

图片用 JPG 或 PNG，对应标签位于 labels/train 和 labels/val，同一相对路径、同名 .txt。每行是从零开始的类别编号和归一化的中心 x、中心 y、宽、高。缺失标签视为背景，训练前检查数量。请移除下载命令、外部路径与无关配置。数据集总量最多 2 GiB，单文件最多 24 MiB。

在「训练与权重」选择数据集和基础权重，调整轮数、输入尺寸、批量、AdamW 初始学习率、冻结层和设备。确认后启动，支持停止。完成后独立保存 best.pt 与 last.pt。点「验证 best.pt」，选择视频再检测，确认效果后带回会话。置信度滑块仅筛选已有结果，改变学习率等训练参数需重新训练。

## 实测和复现

Windows CPU 上用 Python 3.13.13、Ultralytics 8.4.268、PyTorch 2.16.0 测试。用 [COCO8](https://docs.ultralytics.com/datasets/detect/coco8/) 的 4 张训练图和 4 张验证图，保留原标签及类别顺序，将配置改为上述本地布局。以 YOLO11s、160 像素、批量 2 跑 1 轮，保存两份权重并用 best.pt 重新检测 75 帧。这项测试验证训练与回测流程，不能推断生产精度。

使用**原始 YOLO11s**（指纹 85a76fe86dd8）检查[停车场片段](../design/reviews/vision-parking.webm)，筛选 car 并要求同帧至少两个框。50% 时匹配 00:03.360 和 00:03.440，60% 时仅剩 00:03.440。DeepSeek 根据这次筛选摘要返回该时刻和两个框。单帧框数不能当成跨帧去重车流量。不同运行环境可能影响边缘检测。

在 desktop 目录运行以下命令，路径替换为自己的可信文件。第一项不调用语言模型。第二项需要已构建的 Java 服务和桌面端，以及测试环境变量 JAGENT_ALLOW_DEEPSEEK_TEST=1 和 DEEPSEEK_API_KEY。仅显式设置 JAGENT_VISION_SEND=1 时发送公开片段的检测摘要，可能产生费用。

```text
npm run test:vision:live -- <python> <yolo11n.pt> <dataset.zip> <yolo11s.pt>
npm run test:vision:desktop -- <python> <yolo11s.pt> <dataset.zip>
```

截图和片段来自 [Intel IoT DevKit](https://github.com/intel-iot-devkit/sample-videos/blob/master/car-detection.mp4)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。截取 14.40 至 20.40 秒、移除音轨、转码，界面叠加本机检测结果。详见[设计与来源](../design/reviews/vision-v1.md)。
