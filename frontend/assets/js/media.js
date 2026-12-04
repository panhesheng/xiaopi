import { get, post, uploadFile, uuid } from "./api.js";
import { requireLogin } from "./auth.js";
import { loadMeta, state } from "./state.js";
import { $, $$, esc, fmtBytes, toast } from "./ui.js";

const CONFIG = {
  audio_convert: {
    title: "音频转换",
    desc: "支持将音频文件转换为 MP3、WAV、FLAC 等格式",
    source: "audio",
    accept: ".mp3,.wav,.flac,.aac,.m4a,.wma,.ogg,.aiff,.awb",
    targets: ["mp3", "wav", "flac", "aac", "m4a", "wma", "ogg", "aiff", "awb"],
  },
  video_convert: {
    title: "视频转换",
    desc: "支持将视频文件转换为 MP4、AVI、MKV 等格式",
    source: "video",
    accept: ".mp4,.avi,.mkv,.mov,.webm,.flv,.wmv,.3gp",
    targets: ["mp4", "avi", "mkv", "mov", "webm", "flv", "wmv", "3gp"],
  },
  video_to_audio: {
    title: "视频转音频",
    desc: "从视频中提取音频，转换为 MP3、WAV 等格式",
    source: "video",
    accept: ".mp4,.avi,.mkv,.mov,.webm,.flv,.wmv,.3gp",
    targets: ["mp3", "wav", "flac", "aac", "m4a", "wma", "ogg", "aiff", "awb"],
  },
  av_merge: {
    title: "音视频合并",
    desc: "将视频和音频合成为一个完整的视频文件",
    source: "video",
    second: "audio",
    accept: ".mp4,.avi,.mkv,.mov,.webm,.flv,.wmv,.3gp",
    secondAccept: ".mp3,.wav,.flac,.aac,.m4a,.wma,.ogg,.aiff,.awb",
    targets: ["mp4"],
  },
  video_compress: {
    title: "视频压缩",
    desc: "压缩视频文件大小，节省存储空间",
    source: "video",
    accept: ".mp4,.avi,.mkv,.mov,.webm,.flv,.wmv,.3gp",
    targets: ["mp4"],
  },
};

const local = {
  tool: "audio_convert",
  asset: null,
  second: null,
  target: "mp3",
  quality: "efficient",
  task: null,
  timer: null,
  uploading: false,
};

function config() {
  return CONFIG[local.tool];
}

function price() {
  const row = (state.meta?.pricing || []).find(
    (item) => item.tool_code === local.tool && item.item_code === "task"
  );
  return row ? Number(row.unit_price) : 0;
}

function renderPage(root) {
  const cfg = config();
  root.innerHTML = `
    <div class="media-tool">
      <div>
        <h1>媒体工具箱</h1>
        <p class="lede">基于服务端 FFmpeg 处理，不上传第三方；处理完成后在任务中下载。</p>
        <div class="media-tabs">
          ${Object.entries(CONFIG)
            .map(
              ([key, item]) =>
                `<button class="${key === local.tool ? "on" : ""}" data-media-tab="${key}">${esc(item.title)}</button>`
            )
            .join("")}
        </div>
        <div class="media-head">
          <h2>${esc(cfg.title)}</h2>
          <p>${esc(cfg.desc)}</p>
          <div class="media-cost">消耗积分：<b>${price()}</b> 积分 / 次</div>
        </div>

        <div class="media-card" data-main-drop>
          <div class="media-card-title">${cfg.second ? "选择视频文件" : "选择文件"}</div>
          <div class="media-drop">
            <div class="plus">＋</div>
            <div>${local.asset ? esc(local.asset.file_name) : "点击选择文件"}</div>
            <div class="media-hint">${esc(cfg.accept.replaceAll(",", " "))}</div>
          </div>
          <input type="file" class="hidden" accept="${cfg.accept}" data-main-file>
        </div>

        ${
          cfg.second
            ? `<div class="media-card" data-second-drop>
                <div class="media-card-title">选择音频文件</div>
                <div class="media-drop">
                  <div class="plus">＋</div>
                  <div>${local.second ? esc(local.second.file_name) : "点击选择音频文件"}</div>
                  <div class="media-hint">${esc(cfg.secondAccept.replaceAll(",", " "))}</div>
                </div>
                <input type="file" class="hidden" accept="${cfg.secondAccept}" data-second-file>
              </div>`
            : ""
        }

        <div class="media-card">
          <div class="media-card-title">${local.tool === "video_compress" ? "选择压缩质量" : "选择目标格式"}</div>
          ${
            local.tool === "video_compress"
              ? `<div class="quality-grid">
                  ${[
                    ["efficient", "高效压缩", "H.265 + CRF，压缩到原体积 30%-50%"],
                    ["fast", "快速压缩", "H.264 固定比特率，适合精确控制大小"],
                    ["light", "轻度压缩", "H.264 默认设置，保留原分辨率"],
                  ]
                    .map(
                      ([key, title, tip]) =>
                        `<button class="quality ${local.quality === key ? "on" : ""}" data-quality="${key}">
                          <b>${title}</b><span>${tip}</span>
                        </button>`
                    )
                    .join("")}
                </div>`
              : `<div class="media-targets">
                  ${cfg.targets
                    .map(
                      (fmt) =>
                        `<button class="${local.target === fmt ? "on" : ""}" data-target="${fmt}">${fmt}</button>`
                    )
                    .join("")}
                </div>`
          }
        </div>

        <button class="btn primary media-start" data-media-start disabled>开始处理</button>
        <div class="media-status" data-media-status></div>
        <div data-media-result></div>
      </div>
      <aside>
        <div class="panel">
          <div class="panel-h"><h3>处理说明</h3></div>
          <div class="panel-b" style="font-size:12px;color:var(--ink-2);line-height:1.85">
            <div>· 文件只在服务端临时处理，输出保存到对象存储。</div>
            <div>· 音频/视频格式转换保持原内容，不经过大模型。</div>
            <div>· 视频压缩使用 FFmpeg 编码，耗时与视频长度有关。</div>
            <div>· 每次处理按「工具价格」扣除积分，失败自动退回。</div>
          </div>
        </div>
      </aside>
    </div>`;
}

function updateStart(root) {
  const button = $("[data-media-start]", root);
  if (!button) return;
  const needSecond = Boolean(config().second);
  button.disabled = !local.asset || (needSecond && !local.second) || Boolean(local.task && ["queued", "running", "submitting"].includes(local.task.status));
}

async function upload(root, file, second = false) {
  if (!requireLogin()) return;
  local.uploading = true;
  const status = $("[data-media-status]", root);
  status.textContent = `正在上传 ${file.name}…`;
  try {
    const uploadInfo = await uploadFile(file, (progress) => {
      status.textContent = `正在上传 ${file.name}… ${progress}%`;
    });
    if (second) local.second = uploadInfo;
    else local.asset = uploadInfo;
    status.textContent = "";
    renderPage(root);
    bind(root);
  } catch (err) {
    status.textContent = "";
    toast(err.message, "err");
  } finally {
    local.uploading = false;
  }
}

async function start(root) {
  if (!local.asset || local.uploading) return;
  if (!requireLogin()) return;
  const button = $("[data-media-start]", root);
  button.disabled = true;
  button.textContent = "正在创建任务…";
  try {
    const task = await post("/media/tasks", {
      client_request_id: uuid(),
      tool_code: local.tool,
      asset_id: local.asset.id,
      second_asset_id: local.second?.id || "",
      target_format: config().targets.includes(local.target) ? local.target : config().targets[0],
      quality: local.quality,
    });
    local.task = task;
    $("[data-media-status]", root).textContent = `任务已创建，预扣 ${task.estimated_credit_cost} 积分`;
    poll(root, task.task_id);
  } catch (err) {
    button.disabled = false;
    button.textContent = "开始处理";
    toast(err.message, "err");
  }
}

function poll(root, taskId) {
  clearInterval(local.timer);
  const tick = async () => {
    try {
      const task = await get(`/asr/tasks/${taskId}`);
      local.task = task;
      $("[data-media-status]", root).textContent = `${task.status_label} · ${task.progress}%`;
      if (["succeeded", "failed", "timeout", "canceled"].includes(task.status)) {
        clearInterval(local.timer);
        if (task.status === "succeeded") {
          await showResult(root, task);
        } else {
          $("[data-media-status]", root).textContent = task.error_message || "处理失败，积分已退回";
          toast(task.error_message || "处理失败，积分已退回", "err");
          const button = $("[data-media-start]", root);
          if (button) {
            button.disabled = false;
            button.textContent = "开始处理";
          }
        }
      }
    } catch {
      /* keep polling */
    }
  };
  local.timer = setInterval(tick, 1200);
  tick();
}

async function showResult(root, task) {
  const box = $("[data-media-result]", root);
  try {
    const info = await get(`/files/${task.output_asset_id}/play-url`);
    const url = info.url;
    const isVideo = !["audio_convert", "video_to_audio"].includes(local.tool);
    box.innerHTML = `
      <div class="media-card media-result">
        <div class="media-card-title">处理完成</div>
        <div class="media-output">
          ${isVideo ? `<video controls src="${esc(url)}"></video>` : `<audio controls src="${esc(url)}"></audio>`}
          <div class="grow">
            <div class="nm">${esc(task.name || "处理结果")}</div>
            <a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener" download>下载文件</a>
          </div>
        </div>
      </div>`;
    $("[data-media-status]", root).textContent = "处理完成";
  } catch (err) {
    box.innerHTML = `<div class="alert err">结果读取失败：${esc(err.message)}</div>`;
  }
}

function bind(root) {
  $$("[data-media-tab]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      clearInterval(local.timer);
      local.tool = btn.dataset.mediaTab;
      local.asset = null;
      local.second = null;
      local.target = config().targets[0];
      local.task = null;
      renderPage(root);
      bind(root);
    })
  );
  $$("[data-target]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      local.target = btn.dataset.target;
      $$("[data-target]", root).forEach((x) => x.classList.toggle("on", x === btn));
    })
  );
  $$("[data-quality]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      local.quality = btn.dataset.quality;
      $$("[data-quality]", root).forEach((x) => x.classList.toggle("on", x === btn));
    })
  );
  const mainDrop = $("[data-main-drop]", root);
  const mainFile = $("[data-main-file]", root);
  mainDrop?.addEventListener("click", () => {
    if (requireLogin()) mainFile.click();
  });
  mainFile?.addEventListener("change", () => {
    if (mainFile.files?.[0]) upload(root, mainFile.files[0]);
  });
  const secondDrop = $("[data-second-drop]", root);
  const secondFile = $("[data-second-file]", root);
  secondDrop?.addEventListener("click", () => {
    if (requireLogin()) secondFile.click();
  });
  secondFile?.addEventListener("change", () => {
    if (secondFile.files?.[0]) upload(root, secondFile.files[0], true);
  });
  $("[data-media-start]", root)?.addEventListener("click", () => start(root));
  updateStart(root);
}

export async function render(container) {
  clearInterval(local.timer);
  await loadMeta();
  local.tool = "audio_convert";
  local.asset = null;
  local.second = null;
  local.target = config().targets[0];
  local.quality = "efficient";
  local.task = null;
  renderPage(container);
  bind(container);
}

export function stop() {
  clearInterval(local.timer);
  local.timer = null;
}
