import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    "deploy_release", Path(__file__).with_name("deploy-gitea-release.py")
)
deploy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deploy)


class DeploymentTest(unittest.TestCase):
    def test_unpack_valid_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            archive = root / "ok.tar.gz"
            required = ("libs/seatunnel-web-api.jar", "web/index.html", "conf/nginx/default.conf")
            with tarfile.open(archive, "w:gz") as tar:
                for name in required:
                    member = tarfile.TarInfo("seatunnel-web-1.0.0/" + name)
                    member.size = 1
                    tar.addfile(member, io.BytesIO(b"x"))
            candidate = deploy.unpack(archive, root / "staging")
            self.assertTrue(all((candidate / name).is_file() for name in required))

    def test_unpack_rejects_path_traversal_and_env(self):
        for name in ("../outside", "seatunnel-web-1.0.0/.env"):
            with self.subTest(name=name), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                archive = root / "bad.tar.gz"
                with tarfile.open(archive, "w:gz") as tar:
                    member = tarfile.TarInfo(name)
                    member.size = 1
                    tar.addfile(member, io.BytesIO(b"x"))
                with self.assertRaises(deploy.DeploymentError):
                    deploy.unpack(archive, root / "staging")

    def test_requires_success_for_same_release_tag_and_commit(self):
        run = {"head_sha": "abc", "path": "gitea-release.yml@refs/tags/release_2",
               "event": "push"}
        jobs = {"jobs": [{"name": "release", "conclusion": "success"}]}
        release = {"tag_name": "release_2", "target_commitish": "abc", "draft": False, "prerelease": False}
        with patch.object(deploy, "api", side_effect=[run, jobs, release]) as api:
            self.assertEqual(deploy.release_for_run(2), release)
            api.assert_called_with("/releases/tags/release_2")
        with patch.object(deploy, "api", side_effect=[run, {"jobs": []}]):
            with self.assertRaises(deploy.DeploymentError):
                deploy.release_for_run(2)
        with patch.object(deploy, "api", side_effect=[run, jobs, {**release, "target_commitish": "def"}]):
            with self.assertRaises(deploy.DeploymentError):
                deploy.release_for_run(2)
        with patch.object(deploy, "api", return_value={**run, "path": "ci.yml@refs/tags/release_2"}):
            with self.assertRaises(deploy.DeploymentError):
                deploy.release_for_run(2)

    def test_remount_success_preserves_env_and_keeps_previous_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, active, candidate, release = self.fake_install(tmp)
            with patch.object(deploy, "recreate") as recreate:
                deploy.deploy(root, release, candidate)
            recreate.assert_called_once_with(root)
            self.assertEqual((active / "build").read_text(), "new")
            self.assertEqual((release / "previous" / "build").read_text(), "old")
            self.assertEqual((root / ".env").read_text(), "LOCAL_CONFIG=unchanged\n")

    def test_failed_health_check_restores_previous_package(self):
        with tempfile.TemporaryDirectory() as tmp:
            root, active, candidate, release = self.fake_install(tmp)
            with patch.object(deploy, "recreate", side_effect=[RuntimeError("health check"), None]) as recreate:
                with self.assertRaisesRegex(RuntimeError, "health check"):
                    deploy.deploy(root, release, candidate)
            self.assertEqual(recreate.call_count, 2)
            self.assertEqual((active / "build").read_text(), "old")
            self.assertEqual((release / "failed" / "build").read_text(), "new")
            self.assertEqual((root / ".env").read_text(), "LOCAL_CONFIG=unchanged\n")

    @staticmethod
    def fake_install(tmp):
        root = Path(tmp)
        active = root / "dist/seatunnel-web-1.0.0"
        active.mkdir(parents=True)
        (active / "build").write_text("old")
        candidate, release = root / "new", root / "releases/2"
        candidate.mkdir()
        release.mkdir(parents=True)
        (candidate / "build").write_text("new")
        (root / ".env").write_text("LOCAL_CONFIG=unchanged\n")
        return root, active, candidate, release
