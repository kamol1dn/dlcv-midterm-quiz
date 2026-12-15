"""Turn worked-problem markdown (question, then the answer in a <details> block) into practice.json.

    python practice_from_md.py OUT.json FILE.md [FILE.md ...]

A question starts at a '## Problem …' or '### Q…' heading and runs to its first <details>; the
answer is that <details> block. Headings without a <details> block (summaries, tips) are skipped.
"""

import json
import re
import sys
from pathlib import Path

HEAD = re.compile(r"^(##\s+Problem\b.*|###\s+Q\d+\b.*)$", re.M)
LEC = re.compile(r"\bL(\d+)")
# Problem headings carry no lecture number; map their topic to the lecture that teaches it.
TOPIC_LEC = [("PAL|SECAM|Video signal", 14), ("Modeling|alpha", 15), ("Bilinear|Scale|mapping|minification", 16),
             ("Point and line|Edge detection|Background", 17), ("threshold|Agglomerative", 18),
             ("K-means|Mean shift|Contours", 19), ("Integral|TP, FP", 20), ("SIFT|Template", 21),
             ("Softmax|perceptron|Counting parameters", 22), ("Convolution|Trace a CNN|layers of a CNN", 23),
             ("Fine-tuning|Adaptive pooling", 24)]


def parse(path: Path, prefix: str) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    heads = list(HEAD.finditer(text))
    out = []
    for i, h in enumerate(heads):
        end = heads[i + 1].start() if i + 1 < len(heads) else len(text)
        body = text[h.end():end]
        m = re.search(r"<details>\s*<summary>.*?</summary>(.*?)</details>", body, re.S)
        if not m:
            continue
        question = body[:m.start()].strip().rstrip("-").strip()
        answer = m.group(1).strip()
        title = h.group(1).lstrip("#").strip()
        # Lecture: from the heading, else from the question text, else the file's range.
        lec = LEC.search(title)
        lecture = int(lec.group(1)) if lec else next((n for pat, n in TOPIC_LEC if re.search(pat, title, re.I)), 0)
        out.append({"id": f"{prefix}-{len(out) + 1:02d}", "title": title, "lecture": lecture,
                    "source": path.name, "q": question, "a": answer, "star": "★" in title})
    return out


def main(argv: list[str]) -> None:
    out_path, files = Path(argv[0]), [Path(a) for a in argv[1:]]
    items = []
    for f in files:
        # 00-mock-exam → "mock" (keeps the ids already in people's progress), mock-exam-2 → "mock2", 02-problems… → "set02"
        num = "".join(ch for ch in f.stem if ch.isdigit())
        prefix = ("mock" if f.stem.startswith("00") else "mock" + num) if "mock" in f.name else "set" + f.stem[:2]
        items += parse(f, prefix)
    out_path.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(items)} questions → {out_path}")
    for it in items:
        print(f"  {it['id']:12} L{it['lecture']:<3} {it['title'][:70]}")


if __name__ == "__main__":
    main(sys.argv[1:])
