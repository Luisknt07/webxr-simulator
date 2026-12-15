"""Compatibility watcher for the original Python command."""
from pathlib import Path
import subprocess
import sys
import time


if __name__ == "__main__":
    script = Path(__file__).resolve().with_name("pack-shaders.cjs")
    interval = int(sys.argv[1]) if len(sys.argv) > 1 else 5
    while True:
        subprocess.run(["node", str(script)], check=True)
        time.sleep(interval)

