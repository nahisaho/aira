"""Local Japanese analysis adapter; all offsets refer to the unchanged source."""

import argparse
import hashlib
from importlib.metadata import version
from itertools import accumulate
import json
from pathlib import Path
import re
import shlex
import sys


def protected_ranges(text, tokens):
    # Match the parser's CR/LF lines, not Python's additional Unicode separators.
    lines = re.findall(r"[^\r\n]*(?:\r\n|[\r\n]|$)", text)
    if lines and not lines[-1]:
        lines.pop()
    offsets = [0, *accumulate(map(len, lines))]
    ranges = []
    if lines and lines[0].lstrip("\ufeff").strip() == "---":
        end = next((i + 1 for i in range(1, len(lines))
                    if lines[i].strip() in {"---", "..."}), len(lines))
        ranges.append({"start": 0, "end": offsets[end], "reason": "frontmatter"})
    for token in tokens:
        reason = None
        if token.type in {"fence", "code_block", "html_block", "table_open"}:
            reason = token.type
        elif token.type == "inline" and any(
            child.type in {"code_inline", "html_inline", "link_open", "image"}
            for child in token.children or []
        ):
            reason = "inline-protected paragraph"
        if reason and token.map:
            start, end = token.map
            ranges.append({
                "start": offsets[start], "end": offsets[min(end, len(lines))],
                "reason": reason,
            })
    merged = []
    for item in sorted(ranges, key=lambda r: (r["start"], r["end"])):
        if merged and item["start"] <= merged[-1]["end"]:
            previous = merged[-1]
            previous["end"] = max(previous["end"], item["end"])
            previous["reason"] = "; ".join(sorted(set(
                previous["reason"].split("; ") + [item["reason"]]
            )))
        else:
            merged.append(dict(item))
    return merged


def analyze(text, tokens, nlp, versions):
    protected = protected_ranges(text, tokens)
    result = {
        "schema_version": 1,
        "analysis_only": True,
        "explanation": "Linguistic evidence, not corrections or a semantic-equivalence verdict. "
                       "Protected Markdown blocks/paragraphs are excluded conservatively.",
        "source": {
            "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
            "encoding": "UTF-8", "length": len(text),
            "offset_unit": "Unicode code points; zero-based; end-exclusive; original source",
        },
        "model": {"name": "ja_ginza", "versions": versions},
        "protected_ranges": protected,
        "analyzed_ranges": [],
        "sentences": [],
    }
    start = 0
    for boundary in [*protected, {"start": len(text), "end": len(text)}]:
        end = boundary["start"]
        region = text[start:end]
        if region.strip():
            doc = nlp(region)
            if not all(doc.has_annotation(name) for name in ("DEP", "POS", "SENT_START")):
                raise ValueError("ja_ginza did not provide sentence/POS/dependency annotations")
            result["analyzed_ranges"].append({"start": start, "end": end})
            for sentence in doc.sents:
                left, right = start + sentence.start_char, start + sentence.end_char
                result["sentences"].append({
                    "start": left, "end": right, "text": text[left:right],
                    "tokens": [{
                        "start": start + token.idx,
                        "end": start + token.idx + len(token.text),
                        "text": token.text,
                        "lemma": token.lemma_, "pos": token.pos_, "tag": token.tag_,
                        "dependency": token.dep_,
                        "head_start": start + token.head.idx,
                        "head_end": start + token.head.idx + len(token.head.text),
                    } for token in sentence],
                })
        start = boundary["end"]
    return result


def setup_hint():
    requirements = shlex.quote(str(Path(__file__).resolve().parents[1] / "requirements-ginza.txt"))
    return ("Use Python >=3.10 (3.12 recommended) in a dedicated venv:\n"
            "  python3.12 -m venv .venv-ginza\n"
            f"  .venv-ginza/bin/python -m pip install -r {requirements}\n"
            "Then rerun this helper with .venv-ginza/bin/python. "
            "On native Windows use .venv-ginza\\Scripts\\python.exe.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", help="UTF-8 Markdown file, or - for stdin; JSON goes to stdout")
    args = parser.parse_args()
    try:
        data = sys.stdin.buffer.read() if args.input == "-" else Path(args.input).read_bytes()
        text = data.decode("utf-8")
    except (OSError, UnicodeError) as error:
        print(f"technical-writing: input error: {error}", file=sys.stderr)
        return 1
    try:
        import spacy
        from markdown_it import MarkdownIt
        versions = {name: version(name) for name in ("ginza", "ja-ginza", "spacy", "markdown-it-py")}
        nlp = spacy.load("ja_ginza")
    except (ImportError, OSError, ValueError, RuntimeError) as error:
        print(f"technical-writing: GiNZA dependency/model error: {error}\n{setup_hint()}", file=sys.stderr)
        return 1
    try:
        tokens = MarkdownIt("commonmark").enable("table").parse(text)
        result = analyze(text, tokens, nlp, versions)
    except (ValueError, RuntimeError) as error:
        print(f"technical-writing: local analysis failed: {error}", file=sys.stderr)
        return 1
    sys.stdout.buffer.write(json.dumps(result, ensure_ascii=False).encode("utf-8") + b"\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
