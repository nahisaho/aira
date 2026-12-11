# 検証と evidence

任意の [REQ/TEST・変更照合](contracts.md)、[記録TDD・導入更新・選択context](helpers.md) は別の小補助。既存manifest/手動利用を置換せず、機械的整合だけで完了や実行真正性を主張しない。

| 段階 | 対象 | 判断 |
|---|---|---|
| 編集ループ | 影響する native の対象テスト、必要な静的チェック | 独立した変更に全体を反復しない |
| 機能完了 | 影響する結合・回帰テストと差分レビュー | 共有モジュール、設定、依存、影響不明は保守的に広げる |
| 最終統合前 | プロジェクト全体の必須 test/typecheck/lint/format check と必要なレビュー | 一度、適用される全項目を確認。OS/言語は契約に定める統合範囲を実行 |

失敗は履歴として残す。同一チェックの失敗を解消できるのは、そのチェックの現在の入力に対する実際の成功だけ。結果が同一入力・同一コマンド・同一範囲に有効なら再利用できるが「再実行」と報告しない。レポートに各必須項目の **実行済**（コマンド、exit、件数、skip、環境）、**再利用**（元結果、現在入力との照合）、**未実施**（理由）を区別して書く。必須の未実施、失敗、skip、不明、stale は完了拒否。skip の検出は runner 出力を読む担当者の責務。必要な範囲、影響、並列可否は依存関係と共有書き込みを調べて選択する。

完成後の変更でも、旧 Done は保存したまま新しい変更taskで現在の仕様・実装・テスト・設定・command・環境を照合する。関連入力や依存、command、環境が変わった結果は stale として再実行する。無関係な結果は同一入力・範囲・環境と出典を確認できたときだけ再利用し、再実行と呼ばない。共通設定や影響不明は検証を広げる。中断後も同じ照合を行い、古い成功や別 check の成功で今回の未完了を埋めない。manifest に必要な入力を選ぶのは担当者であり、helper は未宣言の依存や環境を発見しない。

## Git は必要な境界で一括取得する

対象 feature/test/file が計画・引数・manifest で分かるならそれを使う。通常の native tests、snapshot/record/check は Git repository を必要としない。helper は元々 Git を起動しない。status/diff/rev-parse/ls-files をファイル単位に反復したり、独自 Git wrapper を追加したりしない。

作業開始・機能完了レビュー等で変更集合が必要な場合だけ、root で次の **1回の native Git** を使う。同じ検証実行内の選定・レビューで結果を共有し、別編集後・別実行には無条件で持ち越さない。以下は小さな実行例であり新しい製品コマンドではない。`<今回専用artifact>/status.z` は既存ファイルを上書きしない自分専用の保存先へ置き換える。

```sh
node --input-type=module -e 'import {spawnSync} from "node:child_process"; import {writeFileSync} from "node:fs"; const p=spawnSync("git",["--no-optional-locks","status","--porcelain=v1","-z","--untracked-files=all","--renames"]); if(p.error) throw p.error; if(p.status!==0) throw Error(p.stderr.toString()); writeFileSync(process.argv[1],p.stdout,{flag:"wx"});' <今回専用artifact>/status.z
```

staged/unstaged/untracked を含む `status --porcelain=v1 -z` の生 Buffer を保存する。これは変更集合であって内容 diff ではない。行・空白で分割せず、NUL区切りと XY status を [Git公式形式](https://git-scm.com/docs/git-status#_porcelain_format_version_1) に従って読む。rename は `XY 新パス NUL 旧パス NUL` の2パスで両方を考慮し、deleted と untracked も捨てない。UTF-8 の例を目視するだけなら `JSON.stringify(buffer.toString("utf8").split("\0"))` で改行をエスケープ表示できるが、これは自動選定 parser ではない。非UTF-8名は生 Buffer が正本で、文字列変換から勝手に復元しない。

空出力は「この Git の変更集合が空」であって tests PASS ではない。ignored な入力や外部依存まで網羅するものでもない。不明 status、未対応の名前、出力切断、Git の非0/利用不能、影響が追えない rename/deletion/未追跡は明示的に対象を広げるか未解決として保留する。自動影響解析は実装していない。既知の対象を明示して検証する経路は Git 不在でも使える。

結果の鮮度は現在の関連ファイル内容・正確な command・環境で照合し、HEAD 一致だけでは判断しない（未コミット変更を見落とす）。収集中や検証中の別編集・同時writerを検出できる原子的snapshotではないため、編集を止めて順番に実施する。必要な内容 diff の確認も境界でまとめ、ファイルごとに履歴問い合わせを繰り返さない。Linux の空白・改行パスは実証済みだが、native Windows で不可能な名前を対応実証済みとはしない。

## current と監査を分ける小さな機械的照合

Node.js 22 以上が必要。`<skill>` は読み込まれたスキルディレクトリ。すべて対象プロジェクト root から実行する。不要なら helper を使わなくてもよいが、必須結果と現在入力の照合は省略できない。結果は仕様ではなく手動の実行報告。実行・skip の真偽、宣言入力・チェック一覧の網羅性と環境は AI が確認する。

```text
.sdd/verification/<feature>/
  manifest.json         # そのfeatureの必須checksのみ
  current/<check>.json  # チェックごとの現在の結果（履歴配列ではない）
  current/<check>.pending # 更新中・中断marker。あれば完了拒否
  history/<check>-<UUID>-previous.json / -incoming.json # 監査専用
```

manifest は次の形。ID は英数字から始まる英数字・`_`・`-` の80文字以内。使用 OS でファイル名として利用できる名前を選ぶ。feature の必須 check を勝手に省かない。通常 check はこの manifest、各 current、宣言されたファイル入力だけを読み、history の列挙・読込み・hash 検証はしない。対象を test 単位にするなら独立した check ID を定義する。

```json
{
  "checks": [{"id":"unit", "command":"node --test test.mjs",
    "inputs":[".sdd/specs/feature.md","src.mjs","test.mjs","package.json","package-lock.json"]}]
}
```

### 更新手順（native command は担当者が実行）
1. 仕様、実装、テスト、共通設定、依存 lock 等のすべての関連入力を宣言する。ファイルのみ、ルート外・重複は不可。新規・削除・動的な入力、command、ツール・環境の変更時は宣言や範囲を見直す。自動依存解析ではない。
2. **実行前に** `{"id":"unit","status":"incomplete","executed":false}` を例えば `pending-result.json` に用意し、`node <skill>/scripts/evidence.mjs record .sdd/verification/<feature>/manifest.json unit pending-result.json` を成功させる。失敗したら実行を始めない。これにより前回成功のまま新しい実行が中断するのを防ぐ。
3. `node <skill>/scripts/evidence.mjs snapshot <宣言した全入力>...` を実行し保存する。宣言通りの native command を実行し出力・exit・skip を確認。実行後の snapshot が一致することも確認する。変化したら再実行。結果の `inputs` に snapshot を入れる。
4. 完全な結果を例えば `result.json` に用意し、同じ `record ... unit result.json` で保存する。成功時のみ下記の pass/true/0/0 を記録し、失敗・未完了・skip は偽らず現在結果にする。実行日時・環境・出力の参照を追加情報として残す（helper はそれらを判定しない）。
5. `node <skill>/scripts/evidence.mjs check .sdd/verification/<feature>/manifest.json` は現在の入力 hash、正確な command、id、status/実行/exit/skip を照合する。整合時 `PASS` / exit 0、それ以外 `INCOMPLETE` / exit 1。`--json` で `ok/issues/io` を出す。`io.files/bytes` は helper が内容を読めた manifest/current/入力ファイルの回数・Buffer byte数であり、OS の物理ディスク I/O や process/module 読込、metadata 操作は含まない。

```json
{"id":"unit","command":"node --test test.mjs","status":"pass","executed":true,
 "exitCode":0,"skipped":0,"inputs":{"<宣言した各入力ファイル>":"<snapshotの値>"}}
```

`record` は native command を実行しない。check 別に marker を `wx` で作成し、既存 current の生 bytes を previous、新しい結果を incoming として UUID 付き別ファイルへ保存し、current を書き換えて marker を解除する。重複する previous は意図的に残す（履歴走査・重複排除はしない）。保存・JSON parse・書込が失敗すると marker が残り、旧 current が成功でも gate は拒否する。history が欠けても current からの自動再構築・過去成功への fallback はしない。current 自体が missing/corrupt の場合も拒否する。

更新と検査は順番に、同じ check への writer は一つにする。marker のある間の別 writer は拒否するが、複数 writer の実行全体や並行 gate の snapshot isolation、fsync/電源断に対する永続性は保証しない。中断 marker を自動削除しない。担当者が自分の writer の終了と current/history を確認し、必要な生ファイルを監査用に保全してから**その check の marker だけ**解除し、未完了の `record` から再開する。共有環境の他 writer の marker を解除しない。

### 全履歴監査は別の明示操作

通常 gate と分けて、必要時のみ次の native Node コマンドを対象 feature に対して実行する。全ファイルを parse し、過去の失敗も一覧に表示する。破損 JSON は例外/非0となり黙殺しない。これは JSON の可読性の確認で、改ざん検出や成功判定、全順序の証明ではない（UUID は時系列順ではない）。出力の時刻・内容と実コマンドのログは別途照合する。

```sh
node --input-type=module -e 'import {readdirSync,readFileSync} from "node:fs"; import {join} from "node:path"; const dir=process.argv[1]; for(const name of readdirSync(dir).sort()){const r=JSON.parse(readFileSync(join(dir,name),"utf8")); console.log(name,r.id,r.status);}' .sdd/verification/<feature>/history
```

既存の単一 JSON の `results` 配列は現在の check では拒否する。移行時も旧ファイルを監査用に保全し、新 manifest を定義、未完了を記録して実検証する。古い成功を勝手に current として復活させない。

ファイル内容の照合だけで、OS・外部サービス・未宣言環境や実行事実・履歴削除を検証しない。current を手動で書き戻す改ざんも防げず、security boundary ではない。機械的整合と agent の意味判断は別であり、この check だけで全体 gate・レビュー・完成を主張しない。
