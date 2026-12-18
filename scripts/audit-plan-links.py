"""Check relative file links in planning documents changed by a commit."""

import posixpath
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit

LINK = re.compile(r"\]\((?:<([^>\n]+)>|([^\s()]+))(?=[ \t)])")


def git(*args: str) -> str:
    return subprocess.check_output(["git", *args]).decode("utf-8", errors="surrogateescape")


def missing_links(path: str, text: str, entries: set[str]):
    fence = ""
    for number, line in enumerate(text.splitlines(), 1):
        marker = line.lstrip()[:3]
        if marker in {"```", "~~~"}:
            if not fence or marker == fence:
                fence = marker if not fence else ""
            continue
        if fence:
            continue
        for match in LINK.finditer(line):
            url = urlsplit(match.group(1) or match.group(2))
            if url.scheme or url.netloc or not url.path or url.path.startswith("/"):
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), unquote(url.path)))
            if target != "." and target not in entries:
                yield f"{path}:{number}: missing {target}"


def main(revision: str) -> int:
    paths = git(
        "diff-tree", "--root", "--diff-merges=first-parent", "--no-commit-id",
        "--name-only", "--diff-filter=AMR", "-r", "-z", revision, "--", "doc/plans/",
    ).split("\0")
    plans = [path for path in paths if path.endswith(".md")]
    if not plans:
        print("No changed migration plans.")
        return 0

    entries = set(git("ls-tree", "-r", "-t", "--name-only", "-z", revision).split("\0"))
    missing = [issue for path in plans for issue in missing_links(path, git("show", f"{revision}:{path}"), entries)]
    for issue in missing:
        print(issue)
    print(f"Checked {len(plans)} plan(s), found {len(missing)} missing relative file link(s).")
    return int(bool(missing))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
