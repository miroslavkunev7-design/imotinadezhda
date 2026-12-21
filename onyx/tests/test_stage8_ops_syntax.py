import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_backup_and_restore_shell_syntax() -> None:
    for name in ("ops/backup.sh", "ops/restore.sh", "scripts/stage8-setup.sh", "scripts/stage8-verify.sh"):
        path = ROOT / name
        assert path.is_file()
        completed = subprocess.run(["bash", "-n", str(path)], check=False, capture_output=True, text=True)
        assert completed.returncode == 0, completed.stderr
    backup = (ROOT / "ops" / "backup.sh").read_text(encoding="utf-8")
    restore = (ROOT / "ops" / "restore.sh").read_text(encoding="utf-8")
    assert "age -r" in backup
    assert "onyx-daily-" in backup
    assert "RESTORE" in restore
    assert "age -d" in restore
