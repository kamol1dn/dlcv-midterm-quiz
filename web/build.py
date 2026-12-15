"""Bundle every deck's questions/*.json into web/decks/ for the static site.

    python web/build.py

Run it after adding or editing cards, then deploy web/. A deck whose folder has no
cards yet is left out of the site.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "decks"

DECKS = [
    # Finals first: they're what's on now.
    {"key": "embedded-final", "title": "Embedded Software: FINAL", "subtitle": "Lessons 12–18 · 33 MCQ, 60 min",
     "exam": "Tue 15 Dec, 14:00", "dir": "embedded-final/questions", "unit": "Lesson",
     "share": [[[12], 5/33], [[13], 5/33], [[14], 5/33], [[15], 5/33], [[16], 4/33], [[17], 5/33], [[18], 4/33]]},
    {"key": "multimedia-final", "title": "Multimedia Computing: FINAL", "subtitle": "L14–L24 · 10 MCQ + 10 open (problems in iut-classes)",
     "exam": "Tue 15 Dec, 17:00", "dir": "multimedia-final/questions", "unit": "L", "share": None},
    {"key": "ai-final", "title": "Artificial Intelligence: FINAL", "subtitle": "Weeks 7–13 · DNN to Transformers & GPT-2",
     "exam": "Wed 16 Dec, 15:30", "dir": "ai-final/questions", "unit": "Week", "share": None},
    {"key": "dl-final", "title": "Deep Learning for CV: FINAL", "subtitle": "Robot and AI · weeks 7–11 · MDP to PPO, MPPI, imitation",
     "exam": "Fri 18 Dec, 13:00", "dir": "dl-final/questions", "unit": "Week", "share": None},
    {"key": "distinguished", "title": "Distinguished Lecture", "subtitle": "Critical thinking · 30 MCQ, 60 min · short cram deck",
     "exam": "Fri 30 Oct, 09:30", "dir": "distinguished/questions", "unit": "Ch.",
     "share": [[[5], 0.30], [[1, 6, 10, 12], 0.60], [[2, 4, 11], 0.10]]},
    # Same card ids as the short deck, so both read and write one progress record ("store").
    {"key": "distinguished-full", "title": "Distinguished Lecture: full bank", "subtitle": "All 703 cards the short deck was cut from",
     "exam": "Fri 30 Oct, 09:30", "dir": "distinguished-full/questions", "unit": "Ch.", "store": "distinguished",
     "share": [[[5], 0.30], [[1, 6, 10, 12], 0.60], [[2, 4, 11], 0.10]]},
    {"key": "embedded", "title": "Embedded Software", "subtitle": "Lessons 00–08 · 33 MCQ, 60 min",
     "exam": "Midterm done 28 Oct", "dir": "embedded/questions", "unit": "Lesson", "share": None},
    {"key": "multimedia", "title": "Multimedia Computing", "subtitle": "L2–L7, L9–L12 · 10 MCQ + 8 problems",
     "exam": "Midterm done 28 Oct", "dir": "multimedia/questions", "unit": "L", "share": None},
    {"key": "ai", "title": "Artificial Intelligence", "subtitle": "Weeks 1–6 · regression to K-Means & PCA",
     "exam": "Midterm done 27 Oct · final in Dec", "dir": "ai/questions", "unit": "Week",
     "share": [[[1], 0.10], [[2], 0.17], [[3], 0.17], [[4], 0.20], [[5], 0.12], [[6], 0.24]]},
    {"key": "dl", "title": "Deep Learning for Computer Vision", "subtitle": "Robot and AI · weeks 0–6 · 33 MCQ",
     "exam": "Midterm done 26 Oct · final in Dec", "dir": "questions", "unit": "Week",
     "share": [[[0], 0.10], [[1], 0.15], [[2], 0.20], [[3], 0.12], [[4], 0.15], [[5], 0.14], [[6], 0.14]]},
]


def main() -> None:
    import sys
    # --skip a,b: leave decks out (e.g. ones still being written) without touching their folders.
    skip = set(sys.argv[sys.argv.index("--skip") + 1].split(",")) if "--skip" in sys.argv else set()
    OUT.mkdir(parents=True, exist_ok=True)
    index = []
    for deck in DECKS:
        if deck["key"] in skip:
            print(f"skip {deck['key']}: --skip")
            continue
        cards, seen = [], set()
        for path in sorted((ROOT / deck["dir"]).glob("*.json")):
            for c in json.loads(path.read_text(encoding="utf-8")):
                if c.get("id") in seen or len(c.get("choices", [])) != 4:
                    continue
                seen.add(c["id"])
                cards.append({k: c[k] for k in ("id", "chapter", "topic", "kind", "q", "choices", "why", "source", "star", "star_note")
                              if k in c})
        if not cards:
            print(f"skip {deck['key']}: no cards yet")
            continue
        (OUT / f"{deck['key']}.json").write_text(json.dumps(cards, ensure_ascii=False), encoding="utf-8")
        meta = {k: deck[k] for k in ("key", "title", "subtitle", "exam", "unit", "share", "store") if k in deck}
        practice = ROOT / deck["dir"] / ".." / "practice.json"  # open questions with worked answers, optional
        if practice.exists():
            items = json.loads(practice.read_text(encoding="utf-8"))
            (OUT / f"{deck['key']}-practice.json").write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
            meta["practice"] = len(items)
        index.append({**meta, "count": len(cards)})
        print(f"{deck['key']}: {len(cards)} cards")
    (OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
