/**
 * Internationalization, mirroring the original (apps/web/src/i18n):
 * default locale "en" (gt.config.json), locales [de es fr ja ko pl
 * pt-BR ru sv zh], native language names verbatim from
 * packages/client-runtime/src/locales.ts, language setting default
 * "en" (packages/contracts/src/settings.ts) with a "system" option
 * resolved like resolveLocale (Traditional Chinese exact-match only).
 *
 * Deviations: NSH exposes no OS language list, so "system" resolves
 * to English. Only en + zh catalogs ship (zh wording taken from the
 * original translations/zh.json where the English source matches,
 * otherwise translated in matching terminology); the other listed
 * locales fall back to English text. Keys are the English source
 * strings, like gt-react source messages.
 */
import { signal, Storage } from "nsh";

export const DEFAULT_LOCALE = "en";
export const SYSTEM_LANGUAGE = "system";
export const SUPPORTED_LOCALES: readonly string[] = [
  "en", "de", "es", "fr", "ja", "ko", "pl", "pt-BR", "ru", "sv", "zh",
];

const NATIVE_LANGUAGE_NAMES: Record<string, string> = {
  "en": "English",
  "de": "Deutsch",
  "es": "Español",
  "fr": "Français",
  "ja": "日本語",
  "ko": "한국어",
  "pl": "Polski",
  "pt-BR": "Português (Brasil)",
  "ru": "Русский",
  "sv": "Svenska",
  "zh": "中文（简体）",
};

export function nativeLanguageName(locale: string): string {
  return NATIVE_LANGUAGE_NAMES[locale] ?? locale;
}

const TRADITIONAL_CHINESE = /^zh-(hant|tw|hk|mo)\b/;

function matchSupportedLocale(tag: string): string | undefined {
  const normalized = tag.trim().toLowerCase().replace(/_/g, "-");
  const language = normalized.split("-")[0];
  const base = normalized.split(/-[0-9a-z](?=-|$)/)[0];
  const exact = SUPPORTED_LOCALES.find((locale) => {
    const candidate = locale.toLowerCase();
    return candidate === normalized || candidate === base;
  });
  if (exact || TRADITIONAL_CHINESE.test(normalized)) return exact;
  return SUPPORTED_LOCALES.find((locale) => locale.toLowerCase() === language);
}

/** Saved setting + system tags -> catalog locale ("system"/unknown follow the system list). */
export function resolveLocaleSetting(
  setting: string,
  systemLocales: readonly string[] = [],
): string {
  if (SUPPORTED_LOCALES.includes(setting)) return setting;
  for (const tag of systemLocales) {
    const match = matchSupportedLocale(tag);
    if (match) return match;
  }
  return DEFAULT_LOCALE;
}

/** The selected language setting ("system", a supported locale, default "en"). */
export const languageSetting = signal<string>(DEFAULT_LOCALE);

export function resolvedLocale(): string {
  return resolveLocaleSetting(languageSetting(), []);
}

export const LANGUAGE_STORAGE_KEY = "t1code-nsh.language.v1";

export async function loadLanguageSetting(): Promise<string> {
  try {
    const raw = await Storage.getItem(LANGUAGE_STORAGE_KEY);
    if (raw && (raw === SYSTEM_LANGUAGE || SUPPORTED_LOCALES.includes(raw))) {
      return raw;
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT_LOCALE;
}

export function setLanguageSetting(value: string): void {
  languageSetting.set(value);
  void Storage.setItem(LANGUAGE_STORAGE_KEY, value).catch(() => {});
}

const ZH: Record<string, string> = {
  "(empty directory)": "（空目录）",
  "(empty response)": "（无回复）",
  "About": "主题",
  "Access": "访问权限",
  "Add project": "添加项目",
  "Add project script": "添加项目脚本",
  "Add provider": "添加提供方",
  "Adjust the contrast of colors and borders across the interface.": "调整界面颜色和边框的对比度。",
  "Agents": "智能体",
  "Allow once": "允许一次",
  "Allow session": "允许本次会话",
  "Always allow this session": "本次会话始终允许",
  "Appearance": "外观",
  "Approve": "批准",
  "Approved for session": "本次会话已批准",
  "Approved once": "已批准一次",
  "Archived threads": "已归档会话",
  "Artwork": "背景图",
  "Ask anything. @ files, $ skills, / commands": "想问什么都可以。@ 引用文件，$ 使用技能，/ 输入命令",
  "Attach file": "添加附件",
  "Auto-accept edits": "自动接受编辑",
  "Bars": "条形",
  "Blue-orange": "蓝橙色",
  "Bots": "机器人",
  "Browser": "浏览器",
  "Changes": "改动",
  "Chat": "聊天",
  "Chat width": "聊天宽度",
  "Close model picker": "关闭模型选择器",
  "Close panel": "关闭面板",
  "Close settings": "关闭设置",
  "Close settings backdrop": "关闭设置背景",
  "Code": "代码",
  "Code blocks, diffs, and file previews.": "代码块、差异和文件预览。",
  "Code blocks, diffs, file previews, and the terminal.": "代码块、差异、文件预览和终端。",
  "Code font": "代码字体",
  "Collapse": "收起",
  "Collapse pull requests": "收起拉取请求",
  "Comfortable": "适中",
  "Commit": "提交",
  "Connection": "连接",
  "Connections": "连接",
  "Contrast": "对比度",
  "Copy message": "复制消息",
  "Decline": "拒绝",
  "Default": "默认",
  "Demo file tree (loading real files…)": "演示文件树（正在加载真实文件…）",
  "Demo patch (loading git diff…)": "演示补丁（正在加载 git diff…)",
  "Demo reply": "演示回复",
  "Desktop hosts only: the web target": "仅桌面端支持：Web 目标",
  "Dev": "开发版",
  "Dev artwork": "开发版背景图",
  "Devices": "设备",
  "Diagnostics": "诊断",
  "Dictate": "语音输入",
  "Diff": "差异",
  "Diff colors": "差异颜色",
  "Diffs": "差异",
  "Edited file": "已编辑文件",
  "Editing file": "正在编辑文件",
  "Effort display": "推理强度显示",
  "Environment identification": "环境标识",
  "Everything outside code blocks and the terminal.": "代码块和终端以外的界面。",
  "Expand": "展开",
  "Expand pull requests": "展开拉取请求",
  "Files": "文件",
  "Font smoothing": "字体平滑",
  "Fork thread": "分叉会话",
  "Full": "全宽",
  "Full access": "完全访问",
  "General": "通用",
  "Glass opacity": "毛玻璃不透明度",
  "HTML preview surface (demo page).": "HTML 预览界面（演示页）。",
  "HTML preview width": "HTML 预览宽度",
  "High": "高",
  "Higher values make menus, dialogs, and the composer more solid.": "数值越高，菜单、对话框和输入框越不透明。",
  "History": "历史记录",
  "Indigo": "靛蓝色",
  "Input requested": "已请求输入",
  "Interface font": "界面字体",
  "Interface size": "界面字号",
  "Keep branch and worktree controls below the composer after a thread starts.": "会话开始后，仍在输入框下方显示分支和工作树控件。",
  "Keep composer context": "保留输入框上下文",
  "Keep composer context visible in active threads": "在活跃会话中保持输入框上下文可见",
  "Keybindings": "快捷键",
  "Labs": "实验功能",
  "Let HTML previews in a chat grow wider than its messages, which stay centered.": "让聊天中的 HTML 预览比消息更宽，消息仍保持居中。",
  "Listed files": "已列出文件",
  "Listing files": "正在列出文件",
  "Loading models…": "正在加载模型…",
  "Maintenance": "维护",
  "Model picker": "模型选择器",
  "Models unavailable": "模型不可用",
  "Monospace font": "等宽字体",
  "New panel tab": "新建面板标签页",
  "New thread": "新建会话",
  "Nightly artwork": "Nightly 背景图",
  "None": "无",
  "Not implemented yet — this milestone only wires the Appearance settings. Everything else on this page is a visual placeholder.": "尚未实现 — 本里程碑仅接入外观设置。本页其余内容均为视觉占位。",
  "Off": "关闭",
  "Only the box you write prompts in. Mono works well here.": "仅用于输入提示词的文本框，适合使用等宽字体。",
  "Open diff": "打开差异",
  "Open in editor": "在编辑器中打开",
  "Open panel": "打开面板",
  "OpenCode unavailable: {reason}": "OpenCode 不可用：{reason}",
  "OpenCode · connected": "OpenCode · 已连接",
  "OpenCode · connecting…": "OpenCode · 正在连接…",
  "Orange": "橙色",
  "Packages": "软件包",
  "Panel animation duration": "面板动画时长",
  "Panel animations": "面板动画",
  "Permission mode": "权限模式",
  "Preview": "预览",
  "Projects": "项目",
  "Prompt font": "提示词字体",
  "Providers": "智能体提供方",
  "Ran command": "已运行命令",
  "Read file": "已读取文件",
  "Reading file": "正在读取文件",
  "Red-green": "红绿色",
  "Refresh": "刷新",
  "Release": "正式版",
  "Render math": "渲染数学公式",
  "Replay (dev) · offline": "Replay (dev) · 离线",
  "Resize panel": "调整面板大小",
  "Restore defaults": "恢复默认设置",
  "Rose": "玫红色",
  "Run commands": "运行命令",
  "Running command": "正在运行命令",
  "Scheduled tasks": "定时任务",
  "Search": "搜索",
  "Search models...": "搜索模型…",
  "Searched": "已搜索",
  "Searching": "正在搜索",
  "Secrets": "凭据",
  "Send message": "发送消息",
  "Separate fonts": "分别设置字体",
  "Server unavailable — replay models work offline.{reasonSuffix}": "服务器不可用 — Replay 模型可离线使用。{reasonSuffix}",
  "Set how fast panels open and close.": "设置面板展开与收起的速度。",
  "Set how wide messages and the composer can grow on large screens.": "设置大屏幕上消息和输入框的最大宽度。",
  "Set the prompt, code, and terminal fonts separately instead of one monospace font.": "分别设置提示词、代码和终端字体，而非共用一种等宽字体。",
  "Settings": "设置",
  "Settled": "已搞定",
  "Shell in a PTY (python broker) — resize follows the pane": "PTY 中的 Shell（python broker）— 大小随面板变化",
  "Shell unavailable on this target — run the desktop app (nsh run) for a PTY terminal": "此目标无 Shell — 请运行桌面端应用（nsh run）以使用 PTY 终端",
  "Shell unavailable on this target.": "此目标无 Shell。",
  "Show Dev or Nightly artwork in the sidebar header.": "在侧边栏顶部显示开发版或 Nightly 背景图。",
  "Show reasoning effort in the composer as its name, such as High, or as bars.": "在输入框中用名称（如 High）或条形显示推理强度。",
  "Snap-shot": "快照",
  "Source control": "版本控制",
  "Star a model to pin it here.": "将模型标记为收藏以固定在此处。",
  "Start a chat first so the OpenCode server is running, then reopen this picker.": "请先发送一条消息启动 OpenCode 服务器，然后重新打开此选择器。",
  "Stop generation": "停止生成",
  "Stopping": "正在停止",
  "Stopping…": "正在停止…",
  "Stored only: panel animation duration follows the animation setting in the original; NSH has no global panel-transition duration.": "仅存储：面板动画时长遵循原版的动画设置；NSH 没有全局面板过渡时长。",
  "Supervised": "需审批",
  "Teal": "蓝绿色",
  "Terminal": "终端",
  "Terminal font": "终端字体",
  "Terminal output, independent from code blocks and diffs.": "终端输出，与代码块和差异视图独立设置。",
  "The HTML preview width setting caps this surface when the panel is wider than the chat column.": "当面板宽于聊天列时，HTML 预览宽度设置会限制此界面的宽度。",
  "Thinking": "正在思考",
  "Thought": "已思考",
  "Threads": "会话",
  "Toggle right panel": "切换右侧面板",
  "Toggle sidebar": "切换侧边栏",
  "Toggle terminal drawer": "切换终端抽屉",
  "Toggle thread details": "切换会话详情",
  "Tool call": "工具调用",
  "Tools": "工具",
  "Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.": "在消息和 Markdown 预览中排版 LaTeX 数学公式，如 $x^2$ 或 \\[x^2\\]。输入框中 TeX 源码保持可编辑。",
  "Undo": "撤销",
  "Untitled thread": "未命名会话",
  "Usage": "用量",
  "Use thinner grayscale text smoothing instead of the macOS default.": "使用更细的灰度文字平滑，替代 macOS 默认效果。",
  "Version pill": "版本标签",
  "Voice": "语音",
  "Wide": "宽",
  "Word": "文字",
  "Working…": "处理中…",
  "Worktrees": "工作树",
  "Wrap code": "代码换行",
  "Wrap code, diffs, and file previews by default": "默认对代码、差异和文件预览自动换行",
  "Wrap long lines in code blocks, diffs, and file previews by default.": "默认对代码块、差异和文件预览中的长行自动换行。",
  "Writing file": "正在写入文件",
  "Wrote file": "已写入文件",
  "cannot spawn processes, so no PTY here.": "无法启动进程，这里没有 PTY。",
  "vs origin/main": "对比 origin/main",
  "vs {base}": "对比 {base}",
  "{count} changed files": "{count} 个已更改文件",
  "Panel animation duration, interface font size and font smoothing are stored, but NSH has no global switch for them yet. Custom theme import/editor from the original is not ported — accent presets above cover the built-in color choices.": "面板动画时长、界面字号和字体平滑仅作存储，但 NSH 尚无全局开关。原版的自定义主题导入/编辑器未移植 — 上方强调色预设覆盖了内置配色。",
  "Search models": "搜索模型",
  "Favorite {label}": "收藏 {label}",
  "Display": "显示",
  "Language": "语言",
  "Colors & themes": "颜色与主题",
  "Interface": "界面",
  "Typography": "字体排版",
  "System": "跟随系统",
  "Light": "浅色",
  "Dark": "深色",
  "Approval": "待批准",
  "Declined": "已拒绝",
  "Done": "完成",
  "Expired": "已过期",
  "Favorites": "收藏",
  "Search settings": "搜索设置",
  "Waiting for approval": "等待批准",
  "System default follows your browser or OS language.": "系统默认跟随浏览器或操作系统的语言。",
};

/** Translate an English source string; {name} placeholders interpolate from vars. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = resolvedLocale() === "zh" ? (ZH[key] ?? key) : key;
  if (vars) {
    for (const name of Object.keys(vars)) {
      s = s.split(`{${name}}`).join(String(vars[name]));
    }
  }
  return s;
}
