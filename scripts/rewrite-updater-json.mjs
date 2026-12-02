/**
 * 重写 release 的 latest.json，修复 in-app 更新下载 403 的问题。
 *
 * 背景：tauri-apps/tauri-action@v1 生成的 latest.json 里，每个平台的 asset
 * `url` 字段是 GitHub API 地址（api.github.com/.../releases/assets/{id}）。
 * Tauri updater 下载安装包时会带上 Accept: application/octet-stream 且无认证，
 * 这类请求撞上 GitHub 未认证限流（每 IP 每小时 60 次）会返回 403 Forbidden。
 *
 * 本脚本用认证后的 GitHub API 拿到每个 asset 的公开下载直链
 * （github.com/<owner>/<repo>/releases/download/<tag>/<文件名>），
 * 把 latest.json 里的 API 地址替换成公开直链。签名 signature 保持不变，
 * 因为签名针对的是安装包内容，与下载地址无关。
 *
 * 依赖环境变量（GitHub Actions 自动注入）：
 *   - GITHUB_TOKEN：认证 token，需 contents:write 权限
 *   - GITHUB_REPOSITORY：owner/repo
 *   - RELEASE_TAG：可选，默认取最新非草稿 release 的 tag
 *
 * 用法：node scripts/rewrite-updater-json.mjs
 *
 * @changelog
 * | 版本   | 变更说明                                     | 关联                                    |
 * | v1.0.0 | 初始实现：修复 latest.json 的 asset URL       | REQ: 系统集成-自动更新 TECH: CI 发布流程 |
 * /@changelog
 *
 * @author hhhuilli
 */

import { readFileSync, writeFileSync } from 'node:fs';

const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
if (!token || !repo) {
  console.error('GITHUB_TOKEN 和 GITHUB_REPOSITORY 环境变量缺失');
  process.exit(1);
}

const [owner, name] = repo.split('/');
const api = 'https://api.github.com';
const headers = {
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'User-Agent': 'lanismd-rewrite-updater-json',
  'X-GitHub-Api-Version': '2022-11-28',
};

/** 带认证的 GitHub API 请求 */
async function gh(path, init = {}) {
  const res = await fetch(`${api}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`${init.method || 'GET'} ${path} -> ${res.status}: ${body}`);
  }
  if (res.status === 204) return null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return res.json();
  return res.arrayBuffer();
}

/** 获取目标 release 的 tag；未指定时取最新非草稿 release */
async function resolveTag() {
  if (process.env.RELEASE_TAG) return process.env.RELEASE_TAG;
  const releases = await gh(`/repos/${owner}/${name}/releases?per_page=10`);
  const latest = releases.find((r) => !r.draft);
  if (!latest) throw new Error('未找到非草稿 release');
  return latest.tag_name;
}

/**
 * 根据平台 key 和 asset 文件名，选出该平台用于 updater 的安装包文件名。
 * 平台 key 形如 darwin-aarch64 / darwin-x86_64 / windows-x86_64-msi / windows-x86_64-nsis。
 */
function pickAssetName(platformKey, assetNames) {
  const names = assetNames.filter((n) => !n.endsWith('.sig'));
  // 去掉 latest.json 等非安装包资产
  const candidates = names.filter(
    (n) => /\.(app\.tar\.gz|msi|exe|dmg)$/.test(n) && !n.startsWith('latest.json'),
  );

  if (platformKey.startsWith('darwin-')) {
    // macOS 热更新包必须是 .app.tar.gz
    const arch = platformKey.includes('aarch64') || platformKey.includes('arm64') ? 'aarch64' : 'x64';
    const tar = candidates.find((n) => n.includes(arch) && n.endsWith('.app.tar.gz'));
    return tar || null;
  }
  if (platformKey.startsWith('windows-')) {
    if (platformKey.endsWith('-nsis')) {
      return candidates.find((n) => n.endsWith('-setup.exe')) || candidates.find((n) => n.endsWith('.exe')) || null;
    }
    // 默认 Windows 走 msi
    return candidates.find((n) => n.endsWith('.msi')) || candidates.find((n) => n.endsWith('.exe')) || null;
  }
  if (platformKey.startsWith('linux-')) {
    return (
      candidates.find((n) => n.endsWith('.AppImage')) ||
      candidates.find((n) => n.endsWith('.deb')) ||
      null
    );
  }
  return null;
}

async function main() {
  const tag = await resolveTag();
  console.log(`目标 release tag: ${tag}`);

  // 拿 release 的资产列表（含 id 和 browser_download_url）
  const release = await gh(`/repos/${owner}/${name}/releases/tags/${tag}`);
  const assets = release.assets || [];
  const byId = new Map(assets.map((a) => [String(a.id), a]));
  const assetNames = assets.map((a) => a.name);
  console.log(`资产数量: ${assets.length}`);

  // 读取 tauri-action 生成的 latest.json
  const jsonPath = 'latest.json';
  const latest = JSON.parse(readFileSync(jsonPath, 'utf8'));
  const platforms = latest.platforms || {};

  let replaced = 0;
  for (const [platformKey, entry] of Object.entries(platforms)) {
    const oldUrl = entry.url || '';
    // 从旧 API 地址里解析出 asset id
    const idMatch = oldUrl.match(/releases\/assets\/(\d+)/);
    const assetId = idMatch ? idMatch[1] : null;

    let newUrl = null;
    if (assetId && byId.has(assetId)) {
      newUrl = byId.get(assetId).browser_download_url;
    } else {
      // 兜底：按命名规则匹配
      const fileName = pickAssetName(platformKey, assetNames);
      if (fileName) {
        newUrl = `https://github.com/${owner}/${name}/releases/download/${tag}/${fileName}`;
      }
    }

    if (newUrl && newUrl !== oldUrl) {
      console.log(`  [${platformKey}] ${oldUrl}`);
      console.log(`         -> ${newUrl}`);
      entry.url = newUrl;
      replaced += 1;
    }
  }

  writeFileSync(jsonPath, JSON.stringify(latest, null, 2) + '\n');
  console.log(`完成：共重写 ${replaced} 个平台的下载地址`);

  // 通过 GitHub API 替换 release 上的 latest.json 资产：
  // 「更新资产」接口只能改 name/label，不能改内容，所以必须「先删旧、再传新」。
  const latestAsset = assets.find((a) => a.name === 'latest.json');
  if (latestAsset) {
    // 1. 删除旧的 latest.json 资产
    await gh(`/repos/${owner}/${name}/releases/assets/${latestAsset.id}`, {
      method: 'DELETE',
    });
    console.log('已删除旧的 latest.json 资产');

    // 2. 上传重写后的 latest.json
    const content = readFileSync(jsonPath);
    const uploadUrl = `https://uploads.github.com/repos/${owner}/${name}/releases/${release.id}/assets?name=latest.json`;
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'lanismd-rewrite-updater-json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/octet-stream',
      },
      body: content,
    });
    if (!res.ok) {
      throw new Error(`上传 latest.json 失败 -> ${res.status}: ${await res.text()}`);
    }
    console.log('已上传重写后的 latest.json 资产');
  } else {
    console.warn('警告：release 上未找到 latest.json 资产，需手动重新上传');
  }
}

main().catch((err) => {
  console.error('重写 latest.json 失败:', err.message);
  process.exit(1);
});
