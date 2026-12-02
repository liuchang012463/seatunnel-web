"""Apply published Gitea releases to the existing .95 Compose installation."""
import argparse
import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path, PurePosixPath
from urllib.parse import quote
from urllib.request import ProxyHandler, Request, build_opener


GITEA = "http://192.168.100.91:13000"
REPO = "bigdata/seatunnel-web"
API = f"/api/v1/repos/{REPO}"
ROOT = Path("/mnt/lc/seatunnel-web")
TOKEN_FILE = Path.home() / ".config/seatunnel-web/gitea.env"
SERVICES = ("seatunnel-web-api", "seatunnel-web")


class DeploymentError(RuntimeError):
    pass


def gitea(path, accept="application/json"):
    req = Request(GITEA + path, headers={"Accept": accept})
    req.add_unredirected_header("Authorization", f"token {TOKEN_FILE.read_text().strip()}")
    return build_opener(ProxyHandler({})).open(req, timeout=30)


def api(path):
    with gitea(API + path) as response:
        return json.load(response)


def latest_release():
    for release in api("/releases?draft=false&prerelease=false&limit=50"):
        if not release["draft"] and not release["prerelease"] and release["tag_name"].startswith("release_"):
            return release
    raise DeploymentError("未找到已发布的 release_* 版本")


def release_for_run(run_id):
    run_path = f"/actions/runs/{run_id}"
    run = api(run_path)
    prefix = "gitea-release.yml@refs/tags/"
    tag = run["path"][len(prefix):] if run["path"].startswith(prefix) else ""
    if not tag.startswith("release_") or run["event"] != "push":
        raise DeploymentError("不是 Gitea 发布标签触发的 Release 工作流")
    # The overall run is still in progress while the deployment job is running.
    jobs = api(run_path + "/jobs")["jobs"]
    if not any(job["name"] == "release" and job["conclusion"] == "success" for job in jobs):
        raise DeploymentError("发行包构建和发布尚未成功")
    release = api("/releases/tags/" + quote(tag, safe=""))
    if release["draft"] or release["prerelease"] or release["target_commitish"] != run["head_sha"]:
        raise DeploymentError("Release 尚未发布，或与打包提交不一致")
    return release


def download_release(release, directory):
    package_names = [
        asset["name"] for asset in release["assets"]
        if re.fullmatch(r"seatunnel-web-[\w.-]+\.tar\.gz", asset["name"], re.ASCII)
    ]
    manifest = "checksums.sha256"
    assets = {asset["name"]: asset["size"] for asset in release["assets"]}
    if len(package_names) != 1 or manifest not in assets or not 1 <= assets[manifest] <= 1024:
        raise DeploymentError("Release 必须包含一个发行包及其 SHA-256 文件")
    package = package_names[0]
    tag = quote(release["tag_name"], safe="")
    download = f"/{REPO}/releases/download/{tag}/"
    with gitea(download + manifest, "application/octet-stream") as response:
        data = response.read(1025)
    checksum = re.fullmatch(rb"([a-f0-9]{64})[ \t]+([^\r\n]+)\r?\n?", data)
    if len(data) != assets[manifest] or not checksum or checksum[2] != package.encode():
        raise DeploymentError("SHA-256 文件与发行包名称不匹配")
    (directory / manifest).write_bytes(data)
    archive = directory / package
    with gitea(download + quote(package, safe=""), "application/octet-stream") as response, archive.open("wb") as out:
        shutil.copyfileobj(response, out)
    digest = hashlib.sha256()
    with archive.open("rb") as package_file:
        for block in iter(lambda: package_file.read(1024 * 1024), b""):
            digest.update(block)
    if archive.stat().st_size != assets[package] or digest.hexdigest().encode() != checksum[1]:
        raise DeploymentError("发行包大小或 SHA-256 不匹配")
    return archive


def unpack(archive, staging):
    with tarfile.open(archive, "r:gz") as tar:
        members = tar.getmembers()
        roots = set()
        for member in members:
            path = PurePosixPath(member.name)
            if (
                not path.parts or path.is_absolute() or ".." in path.parts or ".env" in path.parts
                or not (member.isfile() or member.isdir())
            ):
                raise DeploymentError("发行包包含不可部署的路径")
            roots.add(path.parts[0])
            member.mode &= 0o755
        if len(roots) != 1 or not next(iter(roots)).startswith("seatunnel-web-"):
            raise DeploymentError("发行包缺少唯一的 Seatunnel Web 根目录")
        # The test host's system Python predates tarfile's extraction filters.
        # Only validated regular files and directories are extracted to private staging.
        tar.extractall(staging, members=members)
    candidate = staging / next(iter(roots))
    for required in ("libs/seatunnel-web-api.jar", "web/index.html", "conf/nginx/default.conf"):
        if not (candidate / required).is_file():
            raise DeploymentError(f"发行包缺少 {required}")
    return candidate


def compose(root, *args):
    return subprocess.check_output(
        [
            "docker", "compose", "--project-directory", str(root), "--project-name", "seatunnel-web",
            "--env-file", str(root / ".env"), "-f", str(root / "docker-compose.yml"), *args,
        ],
        text=True,
    )


def recreate(root):
    compose(root, "up", "-d", "--no-deps", "--force-recreate", "--pull", "never",
            "--wait", "--wait-timeout", "180", *SERVICES)
    port = int(compose(root, "port", "seatunnel-web", "80").splitlines()[0].rsplit(":", 1)[1])
    with build_opener(ProxyHandler({})).open(f"http://127.0.0.1:{port}/", timeout=10) as response:
        if response.status != 200:
            raise DeploymentError(f"Web 健康检查失败，HTTP {response.status}")


def deploy(root, release_dir, candidate):
    # Keep the existing bind-mount path and Compose project. Only two application
    # containers are recreated; dependencies, persistent volumes and .env stay in place.
    active = root / "dist/seatunnel-web-1.0.0"
    previous = release_dir / "previous"
    active.rename(previous)
    try:
        candidate.rename(active)
        recreate(root)
    except Exception:
        print("部署失败，恢复上一版应用目录", file=sys.stderr, flush=True)
        if active.exists():
            active.rename(release_dir / "failed")
        previous.rename(active)
        recreate(root)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--baseline", action="store_true", help="首次开启时跳过已发布的历史版本")
    mode.add_argument("--check", type=int, metavar="RUN_ID", help="验证发行包和 Compose，不切换文件或服务")
    mode.add_argument("--ssh", action="store_true", help="只接受发布工作流传入的部署请求")
    opts = parser.parse_args()
    command = re.fullmatch(r"(check|deploy)-release ([1-9][0-9]*)", os.environ.get("SSH_ORIGINAL_COMMAND", ""))
    if opts.ssh and not command:
        raise DeploymentError("仅支持 check-release 或 deploy-release RUN_ID")
    checking = opts.check is not None or (command and command[1] == "check")
    state_dir = ROOT / ".release-deploy"
    state_dir.mkdir(mode=0o700, exist_ok=True)
    with (state_dir / "lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        cursor = state_dir / "last-attempt"
        if opts.baseline:
            release = latest_release()
            with cursor.open("x") as file:
                file.write(f"{release['id']}\n")
            print(f"部署基线 {release['tag_name']}，未修改运行版本")
            return
        release = release_for_run(opts.check if opts.check is not None else int(command[2]))
        release_id = int(release["id"])
        if not checking and release_id <= int(cursor.read_text()):
            print(f"跳过已处理的 Release {release['tag_name']}")
            return
        compose(ROOT, "config", "--quiet")
        with tempfile.TemporaryDirectory(prefix="release-", dir=state_dir) as work:
            staging = Path(work)
            archive = download_release(release, staging)
            candidate = unpack(archive, staging)
            if checking:
                print(f"Release {release['tag_name']} 的归档、校验值和 Compose 配置通过检查")
                return
            releases = ROOT / "releases"
            releases.mkdir(exist_ok=True)
            release_dir = releases / str(release_id)
            release_dir.mkdir()
            for path in (archive, staging / "checksums.sha256"):
                path.rename(release_dir / path.name)
            # Do not repeatedly recreate containers if this release fails health checks.
            pending = cursor.with_suffix(".new")
            pending.write_text(f"{release_id}\n")
            pending.replace(cursor)
            print(f"开始部署 {release['tag_name']}", flush=True)
            deploy(ROOT, release_dir, candidate)
        print(f"部署成功 {release['tag_name']}", flush=True)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, DeploymentError, subprocess.CalledProcessError, tarfile.TarError) as error:
        sys.exit(f"部署检查失败：{error}")
