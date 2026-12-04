/**
 * NSIS 模板本地校验脚本
 *
 * Tauri 打包时会先把 Handlebars 占位符渲染成真实数据，再交给 makensis 编译。
 * 非 Windows 环境无法直接运行 makensis，因此本脚本用一组与 tauri-bundler 输出等价的
 * 示例数据渲染 installer.nsi，再对渲染结果做静态检查：
 *   1. 占位符是否全部替换
 *   2. !macro / !if / Function 块是否配对
 *   3. 自定义页面与其回调函数是否都有定义
 *   4. $(langString) 引用是否都已声明
 *   5. 非注释行引号是否成对
 * 这里只用于提前暴露构建期错误，最终产物仍以 Windows CI 上 makensis 的编译结果为准。
 *
 * @changelog
 * | 版本   | 变更说明                     | 关联                                         |
 * | v1.0.0 | 初始实现：模板渲染与静态检查   | REQ: 20261204-Windows安装包自定义 TECH: 方案C |
 * /@changelog
 *
 * @author hhhuilli
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const nsisDir = join(root, "src-tauri/windows/nsis");
const outDir = join(root, "src-tauri/target/nsis-preview");

// 与 tauri.conf.json 对应的示例值
const data = {
  compression: "lzma",
  signed_plugins_path: "",
  additional_plugins_path: join(outDir, "plugins"),
  installer_hooks: join(nsisDir, "hooks.nsh"),
  manufacturer: "LanisMD",
  product_name: "LanisMD",
  version: "4.1.7",
  version_with_build: "4.1.7.0",
  homepage: "https://github.com/lh1159689533/LanisMD",
  install_mode: "currentUser",
  license: "",
  installer_icon: join(root, "src-tauri/icons/icon.ico"),
  sidebar_image: "",
  header_image: "",
  uninstaller_icon: join(root, "src-tauri/icons/icon.ico"),
  uninstaller_header_image: "",
  main_binary_name: "lanismd",
  main_binary_path: join(outDir, "lanismd.exe"),
  bundle_id: "com.lanis.md",
  copyright: "Copyright (c) LanisMD",
  out_file: join(outDir, "LanisMD_4.1.7_x64-setup.exe"),
  arch: "x64",
  allow_downgrades: "false",
  display_language_selector: "false",
  install_webview2_mode: "downloadBootstrapper",
  webview2_installer_args: "",
  webview2_bootstrapper_path: "",
  webview2_installer_path: "",
  minimum_webview2_version: "",
  uninstaller_sign_cmd: "",
  estimated_size: "45000",
  start_menu_folder: "",
};

// NSIS 中表示双引号与反斜杠的转义
const QUOTE = String.fromCharCode(36, 92, 34);
const SLASH = String.fromCharCode(92);
const EXE = QUOTE + "$INSTDIR" + SLASH + "${MAINBINARYNAME}.exe" + QUOTE;

const assocLine = (ext) =>
  [
    '       !insertmacro APP_ASSOCIATE "' + ext + '"',
    '"Markdown Document"',
    '"LanisMD Markdown Document"',
    '"' + EXE + ',0"',
    '"Open with ${PRODUCTNAME}"',
    '"' + EXE + " " + QUOTE + "%1" + QUOTE + '"',
  ].join(" ");

const blocks = {
  languages: () =>
    [
      '!insertmacro MUI_LANGUAGE "SimpChinese"',
      'LangString choowHowToInstall 0 ""',
      '!insertmacro MUI_LANGUAGE "English"',
      'LangString choowHowToInstall 0 ""',
    ].join("\n"),
  language_files: () => '  !include "SimpChinese.nsh"',
  resources_dirs: () => "",
  resources: () => "",
  binaries: () => '    File /a "/oname=lanismd-cli.exe" "/tmp/lanismd-cli.exe"',
  resources_ancestors: () => "",
  deep_link_protocols: () => "",
  file_associations: () => ["md", "markdown", "mdx"].map(assocLine).join("\n"),
};

// 按 tauri-bundler 的 Handlebars 语义渲染模板
function render(template) {
  let out = template;

  out = out.replace(/\{\{#if\s+(\w+)\}\}([\s\S]*?)(\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g, (raw, key, yes, extra, no) => {
    const value = data[key];
    const truthy = value !== "" && value !== undefined && value !== null;
    return truthy ? yes : no || "";
  });

  // 逐个处理 each 块，支持嵌套（如 file_associations 内层再遍历扩展名）
  let cursor = out.search(/\{\{#each\s+\w+/);
  while (cursor >= 0) {
    const open = /^\{\{#each\s+(\w+)/.exec(out.slice(cursor));
    const name = open[1];
    const bodyStart = out.indexOf("}}", cursor) + 2;
    let depth = 1;
    let scan = bodyStart;
    let bodyEnd = -1;
    let blockEnd = -1;
    while (depth > 0) {
      const nextOpen = out.indexOf("{{#each " + name, scan);
      const nextAny = out.indexOf("{{#each", scan);
      const nextClose = out.indexOf("{{/each}}", scan);
      if (nextClose < 0) throw new Error("each 块未闭合: " + name);
      if (nextAny >= 0 && nextAny < nextClose) {
        depth += 1;
        scan = nextAny + 7;
        continue;
      }
      depth -= 1;
      if (depth === 0) {
        bodyEnd = nextClose;
        blockEnd = nextClose + "{{/each}}".length;
      } else {
        scan = nextClose + 9;
      }
      if (nextOpen >= 0 && nextOpen > nextClose) {
        // 同级嵌套由 depth 计数处理，这里只推进扫描位置
        scan = nextClose + 9;
      }
    }
    // 先渲染块体内部的嵌套 each，再展开本层
    const inner = out.slice(bodyStart, bodyEnd);
    if (!(name in blocks)) throw new Error("未处理的 each 块: " + name);
    out = out.slice(0, cursor) + blocks[name](inner) + out.slice(blockEnd);
    cursor = out.search(/\{\{#each\s+\w+/);
  }

  out = out.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (raw, key) => (key in data ? String(data[key]) : raw));
  return out;
}

function main() {
  const template = readFileSync(join(nsisDir, "installer.nsi"), "utf8");
  const rendered = render(template);
  mkdirSync(outDir, { recursive: true });
  const renderedPath = join(outDir, "installer.rendered.nsi");
  writeFileSync(renderedPath, rendered, "utf8");

  const ui = readFileSync(join(nsisDir, "lanis-ui.nsh"), "utf8");
  const hooks = readFileSync(join(nsisDir, "hooks.nsh"), "utf8");
  const all = rendered + "\n" + ui + "\n" + hooks;
  const lines = all.split("\n");
  const problems = [];

  for (const [index, line] of lines.entries()) {
    if (line.includes("{{")) problems.push("第 " + (index + 1) + " 行存在未替换的占位符: " + line.trim());
  }

    checkDepth(lines, /^\s*Function\s+\S+/, /^\s*FunctionEnd\b/, "Function", problems);
  checkDepth(lines, /^\s*Section\s+/, /^\s*SectionEnd\b/, "Section", problems);
  checkDepth(lines, /^\s*!(if|ifdef|ifndef|ifmacrodef)[\s(]/, /^\s*!endif\b/, "!if", problems);
  // 宏必须在行首定义，缩进的 !macro 只是宏体内的展开指令
  checkDepth(lines.filter((line) => !/^\s+/.test(line)), /^!macro\s+\S+/, /^!macroend\b/, "!macro", problems);

  // 自定义页面的显示回调与离开回调都必须存在
  const required = Array.from(rendered.matchAll(/^\s*Page\s+custom\s+(\S+)(?:\s+(\S+))?/gm), (m) => m[1]);
  for (const match of rendered.matchAll(/^\s*Page\s+custom\s+\S+\s+(\S+)/gm)) required.push(match[1]);
  required.push("LanisUI.InstFilesShow", ".onInstFailed");
  // MUI2 内置的 .onGUIInit / .onUserAbort 不能重复定义，必须通过自定义钩子接入
  for (const hook of ["MUI_CUSTOMFUNCTION_GUIINIT", "MUI_CUSTOMFUNCTION_ABORT"]) {
    const match = rendered.match(new RegExp("^!define " + hook + " (\\S+)", "m"));
    if (!match) {
      problems.push("模板缺少 " + hook + " 定义");
      continue;
    }
    required.push(match[1]);
  }
  for (const reserved of [".onGUIInit", ".onUserAbort"]) {
    if (new RegExp("^\\s*Function\\s+" + reserved.replace(".", "\\.") + "\\s*$", "m").test(ui)) {
      problems.push("不应重复定义 MUI2 已占用的 " + reserved);
    }
  }
  for (const name of required) {
    const pattern = new RegExp("^\\s*Function\\s+" + escapeRe(name) + "\\s*$", "m");
    if (!pattern.test(all)) problems.push("缺少函数定义: " + name);
  }

  // Tauri 内置语言文件提供的字符串，本仓库不重复声明
  const builtin = new Set([
    "unableToUninstall",
    "deleteAppData",
    "silentDowngrades",
    "webview2Downloading",
    "webview2DownloadSuccess",
    "webview2DownloadError",
    "webview2AbortError",
    "installingWebview2",
    "webview2InstallSuccess",
    "webview2InstallError",
  ]);
  const defined = new Set(Array.from(all.matchAll(/^\s*LangString\s+(\w+)/gm), (m) => m[1]));
  for (const ref of new Set(Array.from(all.matchAll(/\$\((\w+)\)/g), (m) => m[1]))) {
    if (!defined.has(ref) && !builtin.has(ref)) problems.push("未声明的语言字符串: $(" + ref + ")");
  }

  for (const [index, line] of lines.entries()) {
    const text = stripComment(line);
    if (text === "") continue;
    if (!quotesBalanced(text)) problems.push("第 " + (index + 1) + " 行引号不成对: " + text.trim());
  }

  if (problems.length > 0) {
    console.error("[nsis] 静态检查未通过：");
    for (const item of problems) console.error("  - " + item);
    process.exitCode = 1;
    return;
  }
  console.log("[nsis] 静态检查通过，渲染结果: " + renderedPath);
}

// 去掉行内注释（引号外的分号起始）
function stripComment(line) {
  let inQuote = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ";" && !inQuote) return line.slice(0, i);
  }
  return line;
}

// 统计引号是否成对，允许 NSIS 的 "" 表示单个引号
function quotesBalanced(text) {
  let open = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '"') continue;
    if (open && text[i + 1] === '"') {
      i += 1;
      continue;
    }
    open = !open;
  }
  return !open;
}

function checkDepth(lines, openRe, closeRe, label, problems) {
  let depth = 0;
  for (const line of lines) {
    if (closeRe.test(line)) depth -= 1;
    else if (openRe.test(line)) depth += 1;
  }
  if (depth !== 0) problems.push(label + " 块未配对，差值 " + depth);
}

function escapeRe(text) {
  return text.replace(/[.*+?^${]()|[\]\\]/g, "\\$&");
}

main();