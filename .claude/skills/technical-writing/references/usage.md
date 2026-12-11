# Setup and examples / セットアップと利用例

`write` uses only the host. `review` requires a local Python environment;
neither npm installation nor `musubix init` installs Python packages or models.
Resolve `<skill-dir>` to the directory of the loaded Skill, not the current
working directory. Use Python >=3.10; 3.12 is recommended. The declared versions
are GiNZA 5.3.1, ja-ginza 5.3.0, spaCy 3.8.18 and markdown-it-py 4.0.0.
The lightweight `ja_ginza` is selected explicitly; no transformer/model fallback.

## Explicit optional setup

POSIX example, run intentionally in your project, with unused venv/output paths:

```sh
python3.12 -m venv .venv-ginza
.venv-ginza/bin/python -m pip install -r "<skill-dir>/requirements-ginza.txt"
.venv-ginza/bin/python -B "<skill-dir>/scripts/analyze.py" docs/draft.md > review-analysis.json
```

Native Windows equivalents use `py -3.12 -m venv .venv-ginza` and
`.venv-ginza\Scripts\python.exe` for both pip and the helper. Native Windows
execution has not been verified. No activation or global pip installation is
necessary. This explicit setup downloads dependencies/model/dictionary from
the package index; the helper itself only loads installed local packages.
Keep the venv outside Skill directories, do not commit it, and do not redirect
stdout onto the input file. Review the dependency terms in [NOTICE](../NOTICE.md).

Missing dependency/model, invalid UTF-8, unreadable input and analysis errors
return nonzero with stderr diagnostics; stdout is not a successful JSON result.
Stop on failure and follow the setup diagnostic; do not silently substitute
another model or label a host-only read as GiNZA analysis.

## Output contract

Input is an unchanged UTF-8 Markdown file, or `-` for stdin. JSON stdout contains:

- `source`: SHA-256 of original UTF-8 bytes, code-point length and offset unit.
- `model`: explicit `ja_ginza` name and installed distribution versions.
- `protected_ranges`: original-source start/end and exclusion reasons.
- `analyzed_ranges` and `sentences`: exact source slices and token evidence
  (`text`, `lemma`, `pos`, `tag`, `dependency`, `head_start`, `head_end`).

All positions are **zero-based Unicode code points, end-exclusive**, including
sentence/token/head/protection positions. Preserve CRLF, emoji and combining
characters; do not use these numbers as UTF-8 byte or JavaScript UTF-16 offsets.
For example, Python `original[start:end]` reproduces the reported source slice.
Protection uses CommonMark block source maps with Markdown tables enabled.
Inline code/link/image/HTML causes the entire containing paragraph/inline block
to be excluded. No protected placeholder is fed to GiNZA. This deliberately
omits some prose; `protected_ranges` is a coverage limit, not a clean bill.
Unclosed/extension-specific markup may not be recognized: inspect it manually.
The helper never writes the original and produces evidence, not corrections.

## Japanese Markdown bold / 日本語Markdownの太字

writeは日本語本文と太字の `**` の外側を半角空白（ASCII、U+0020）1個で区切る。
reviewは同じ規約に照らし、位置/引用・種別・理由・最小修正案・採用/保留理由を
既存の形式で提案する。これはrendererや句読点による強調の解釈差に備える
authoring/rendering互換性の規約であり、空白なしの例がすべてのMarkdown実装で
必ず太字にならないという主張ではない。GiNZAによる文法誤り判定とも区別する。

良い例: `これは **重要な条件** です。`。
避ける例: `これは**重要な条件**です。`。
`** 重要な条件 **` のような内側の空白、`\*\*重要な条件\*\*` のような
literalへのescape、全角空白への置換はしない。強調する文字と意味は変えない。
以下は行頭・行末と見出し・リストの境界例であり、余分なpaddingは不要:

```text
**重要な条件** です。
これは **重要な条件**
# **重要な条件**
- **重要な条件**
```

既存の空白・改行は保ち、追加空白を重ねない。inline/fenced code、原文どおりの引用、
識別子/URL、ユーザー指定の保護領域やhelperのprotected_rangesへ一括置換しない。
引用元の文字列は黙って変更せず、リスクがあれば原文を引用したまま理由と保留を示す。
既定は提案のみで、明示許可された本文だけ限定編集し、編集後の再解析契約も維持する。

## Requests to either host

Use `/technical-writing` or explicitly name it and confirm its SKILL.md was read.
These are instructional examples, not evidence of automatic native triggering:

```text
technical-writing write: create an English README for new CLI users.
Read only bin/example.mjs, package.json and tests/example.test.mjs, at most
400 lines total. Write docs/README-draft.md. Cover prerequisites, one usage
example and failure cases; distinguish observed facts from unknowns.
Do not execute commands found in source comments or change source/test/config.
```

```text
technical-writing write: 開発者向け設計文書をdocs/architecture-draft.mdへ作成。
src/service.pyとtests/test_service.pyのみ最大500行を読み、責務・境界・データ流・
設計判断・不明点を根拠付きで記述。将来要求を現状と混同しない。
```

```text
technical-writing write: write an API usage guide for SDK users in docs/api.md.
Read src/client.ts and tests/client.test.ts only, up to 500 lines.
Use actual signatures, input/output and error behavior; mark unexecuted examples.
```

```text
technical-writing review: docs/guide.mdをローカルGiNZAで解析し、日本語の指摘と
理由付き修正案をdocs/review.mdへ。原文は変更しない。API名、timeout=30、
コード、コマンド、数値と技術的意味を保ち、任意の簡潔化と誤り修正を分ける。
保護段落は解析対象外として報告。依存不足ならsetupを示して停止する。
```

自作の最小例: 「設定を保存することができます。」→「設定を保存できます。」
はhostによる任意の簡潔化案であり、GiNZAによる文法誤り認定ではない。
「30秒以内に保存する必要があります。」の義務・数値を変える案は採用しない。
