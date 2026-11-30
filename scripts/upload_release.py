# -*- coding: utf-8 -*-
"""把 npm run dist 生成的 exe 发布到 GitHub Release（幂等：同名附件自动跳过）。

前置条件：
  1. 已执行 npm run dist，dist/ 下有 exe
  2. git remote origin 指向 GitHub 仓库
  3. Git 凭据管理器中已保存具备 push 权限的令牌（脚本自动读取，不落盘、不打印）

用法：
  python scripts/upload_release.py dist/JingDu-1.0.0-Portable.exe dist/JingDu-1.0.0-Setup.exe

仓库地址从 git remote 解析、版本号从 package.json 读取，fork 后无需改代码。
"""
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def git(*args, input_text=None):
    return subprocess.run(
        ["git"] + list(args), cwd=ROOT, input=input_text,
        capture_output=True, text=True, timeout=30,
    ).stdout.strip()


def repo_slug():
    url = git("remote", "get-url", "origin")
    m = re.search(r"github\.com[:/]([^/]+)/([^/]+?)(?:\.git)?$", url)
    if not m:
        raise RuntimeError("无法从 git remote 解析 GitHub 仓库: " + url)
    return m.group(1) + "/" + m.group(2)


def current_tag():
    with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as f:
        return "v" + json.load(f)["version"]


def get_token():
    out = git("credential", "fill", input_text="protocol=https\nhost=github.com\n\n")
    for line in out.splitlines():
        if line.startswith("password="):
            return line.split("=", 1)[1]
    raise RuntimeError("Git 凭据中没有可用的 GitHub 令牌（先 git push 一次以保存凭据）")


def request(url, tok, method="GET", data=None, content_type=None, timeout=180):
    headers = {
        "Authorization": "Bearer " + tok,
        "Accept": "application/vnd.github+json",
        "User-Agent": "jingdu-release-script",
    }
    if data is not None:
        headers["Content-Type"] = content_type or "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", "replace")
        return resp.status, (json.loads(raw) if raw.strip() else {})


def release_body(slug, tag):
    return """## 静读 %s

纯本地小说阅读器：**不需要 Node.js、不需要任何服务、不需要联网**，下载后双击即用。

| 附件 | 说明 |
|---|---|
| `JingDu-%s-Portable.exe` | 便携单文件，双击直接启动，不写注册表、不装依赖 |
| `JingDu-%s-Setup.exe` | 可选安装版，可创建桌面快捷方式 |

**首次运行**：若 Windows SmartScreen 提示「未知发布者」，点「更多信息 → 仍要运行」（未购买代码签名证书，属正常现象）。

**关闭窗口 = 最小化到系统托盘**，程序不退出；托盘右键选「退出静读」才是真正退出。

支持 TXT / EPUB / MD 自动分章、进度自动恢复、全文搜索、书签、四套主题，以及一键「摸鱼模式」（窗口真透明，仅显示正文）。详见 [README.md](https://github.com/%s/blob/master/README.md)。
""" % (tag, tag.lstrip("v"), tag.lstrip("v"), slug)


def ensure_release(tok, slug, tag):
    try:
        st, rel = request("https://api.github.com/repos/%s/releases/tags/%s" % (slug, tag), tok)
        print("[release] 已存在 id=%s" % rel["id"])
        return rel["id"]
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
    payload = json.dumps({
        "tag_name": tag,
        "target_commitish": git("branch", "--show-current") or "master",
        "name": "静读 %s · 便携版 exe" % tag,
        "body": release_body(slug, tag),
        "draft": False,
        "prerelease": False,
    }, ensure_ascii=False).encode("utf-8")
    st, rel = request("https://api.github.com/repos/%s/releases" % slug,
                      tok, method="POST", data=payload)
    print("[release] 创建成功 id=%s status=%s" % (rel["id"], st))
    return rel["id"]


def existing_assets(tok, slug, release_id):
    st, items = request("https://api.github.com/repos/%s/releases/%s/assets?per_page=100"
                        % (slug, release_id), tok)
    return {a["name"] for a in items}


def upload(path, tok, slug, release_id, present):
    name = os.path.basename(path)
    if name in present:
        print("[asset] 跳过（已存在） %s" % name)
        return
    size = os.path.getsize(path)
    print("[asset] 上传中 %s (%.1f MB) ..." % (name, size / 1024 / 1024), flush=True)
    url = ("https://uploads.github.com/repos/%s/releases/%s/assets?name=%s"
           % (slug, release_id, urllib.parse.quote(name)))
    with open(path, "rb") as f:
        data = f.read()
    st, res = request(url, tok, method="POST", data=data,
                      content_type="application/octet-stream", timeout=900)
    print("[asset] 完成 status=%s size=%s url=%s"
          % (st, res.get("size"), res.get("browser_download_url")), flush=True)


def main():
    paths = sys.argv[1:]
    if not paths:
        print("用法: python scripts/upload_release.py <exe> [<exe> ...]")
        return 1
    slug, tag = repo_slug(), current_tag()
    print("[release] repo=%s tag=%s" % (slug, tag))
    tok = get_token()
    rid = ensure_release(tok, slug, tag)
    present = existing_assets(tok, slug, rid)
    for p in paths:
        if not os.path.isfile(p):
            print("[asset] 文件不存在，跳过: %s" % p)
            continue
        upload(p, tok, slug, rid, present)
    print("[release] ALL DONE  https://github.com/%s/releases/tag/%s" % (slug, tag))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except urllib.error.HTTPError as e:
        print("[release] HTTP %s %s" % (e.code, e.read().decode("utf-8", "replace")[:400]))
        sys.exit(2)
    except Exception as e:
        print("[release] ERROR %s: %s" % (type(e).__name__, e))
        sys.exit(2)
