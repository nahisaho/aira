# ホストの薄い差分

共通手順・正本・証跡は同一。以下は2026-11-26に公式情報で確認した操作例であり、モデル名や権限の変更は要求しない。具体的なツールは実セッションで提供されるものだけを使い、利用不能な名前を呼び出せると仮定しない。

| 用途 | Copilot CLI 1.0.116 | Claude Code（公式情報、実セッション未検証） |
|---|---|---|
| 発見・呼出し | `.github/skills/`、`/sdd-tdd`。`copilot skill list` で確認 | `.claude/skills/`、`/sdd-tdd`。共通本体を相対リンクかコピーで参照 |
| 質問 | 提供されていれば `ask_user`。`--no-ask-user` や設定で無効の場合もある | 公式 tools reference に `AskUserQuestion`（要件・曖昧さの確認） |
| 計画・進捗 | `--plan` / `Shift+Tab`、ネイティブ todo の進捗表示、`/session plan`。この実装セッションは提供された `sql` の `todos` / `todo_deps` を利用 | `/plan`、`EnterPlanMode` / `ExitPlanMode`。`TaskCreate` / `TaskGet` / `TaskList` / `TaskUpdate` はモデル等による利用条件あり。依存と進捗は利用可能な native task 機能に記す |
| レビュー | `/review`。この仕上げでは提供された native `code-review` を読取専用で一度利用 | 公式 commands の `/code-review`（`/review` は別名）。利用時に実機の提供状況を確認し、`--fix` や cloud 多重レビューを当然視しない |
| サブエージェント | 主エージェントが標準または custom agent（`.github/agents/*.agent.md`）へ委譲。手順は [autonomy](autonomy.md) | subagent（`.claude/agents/*.md`、公式情報のみ・実セッション未検証）。手順は [autonomy](autonomy.md) |
| セッション・圧縮 | `/resume`、`/compact [focus]`、`/new` | `/resume` または `claude -r`、`/compact`、`/clear` |

**利用不能時:** 質問フォームがなくても対話で一問ずつ確認できる。応答不能な実行環境では未解決の意図・必須アクセス・高リスク同意を blocker とし、回答を作らない。計画ツールがなければ既存の短い引継ぎに依存・完了条件・進捗を記し、独自 scheduler を作らない。独立レビュー不可ならその制限を記し、低リスクは自己差分レビューと project checks を行う。必須の独立レビューが未実施なら完了を保留する。圧縮・再開が使えなければ正本と短い引継ぎを現在の会話で参照する。ネイティブ機能（独立レビューなど）が使えないとき、その代替として他セッションの操作や新たな実装担当の起動はしない。ホストが提供するサブエージェントは、[autonomy](autonomy.md) の手順に従う場合だけ使える。

圧縮・再開の前に未完了と実結果を引き継ぎ、再開後は現在の差分・関連入力・環境と照合する。native な操作が「承認」を要求する場合も、その応答を人間承認と偽らず、利用ホストの権限と操作規則を守る。

## 確認の水準
- Copilot: 本ビルド内蔵ドキュメントの `askUser`、`--plan`、todo progress、`/review`、`/resume`、`/compact`、`/new` を確認。このセッションの `skill` ロードと適用、`sql` 計画更新、読取専用 `code-review` は実利用。質問フォームや圧縮・新規セッションの操作は本仕上げで実行していない。`skill` / `sql` はここで提供されたエージェント用ツールであり、ユーザーが実行するシェルコマンドではない。
- Claude: [tools reference](https://code.claude.com/docs/en/tools-reference)、[commands](https://code.claude.com/docs/en/commands)、[CLI reference](https://code.claude.com/docs/en/cli-reference)、[skills](https://code.claude.com/docs/en/skills) の記述を確認しただけで、ローカルへの導入・実セッションの操作は未実施。task tools を含めバージョン・モデル・権限等の利用条件を実機で確認する。未確認の具体的なツール名を追加しない。
