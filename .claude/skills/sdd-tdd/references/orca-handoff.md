# 任意の Orca 委譲・開始確認・完了受入

Orca で委譲する依頼だけに使う薄いプロファイル。通常の Copilot / Claude 利用、既存 manifest、手動コピー / installer はそのまま。特定モデル / モードや別セッションの起動は強制しない。Orca の worker 管理・native 計画・runner を置換せず、新 scheduler / 監視 / planner / 自動意味検証 engine は作らない。

## 1. 渡すものは識別と参照

依頼の正本と成功条件を先に読み、不足だけ調査する。通常判断は理由と **AI承認** を既存正本 / 計画に記し、人間承認とは記録しない。未解決の意図や必要な同意は一問ずつ確認し、該当部分を保留する。handoff は以下の例を依頼の既存記録へ埋めればよく、新しい全作業共通ファイルは不要。山括弧は実測値 / 実参照へ置換する。長い指示・REQ本文・native計画をコピーしない。

```json
{
  "requestId": "<stable-request>",
  "revision": 1,
  "taskId": "<Orca-task>",
  "dispatchId": "<Orca-dispatch>",
  "itemId": "<Orca-item-or-not-applicable>",
  "root": "<absolute-target-root>",
  "source": {"identity": "<verified-source-commit>", "skillPath": "<source-skill-root>"},
  "input": {"commit": "<target-commit>", "snapshotRef": "<current-content-hashes>"},
  "specRefs": [".sdd/specs/<feature>.md"],
  "acceptanceRefs": [".sdd/specs/<feature>.md#受入条件"],
  "instructionRef": "<latest-request-revision-and-content-hash>",
  "operations": {"allowedRef": "<scope-and-permissions>", "forbiddenRef": "<preservation-and-prohibitions>"},
  "roles": {"implementation": "GitHub Copilot CLI", "compatibilityOnly": "Claude Code, only when requested"},
  "preflightRef": "<skill-identity-and-session-observations>",
  "notify": {"supervisor": "orca_session_id:<durable-chat>", "dispatch": "dispatch:<dispatch-id>"},
  "artifacts": {"root": "<delivery-root>", "receiptRef": "<completion-receipt>"}
}
```

不要な Orca 識別は `not-applicable` と理由を記し、別依頼の識別を流用しない。root は編集対象 / 実行場所と一致させる。operations の参照先には許可操作と、既存成果保全・共有設定・公開 / push / 破壊操作等の禁止を明記する。実装Agent と互換性検証専用ホストを混同せず、後者には未依頼の実装を委譲しない。

GitHub Issue は **musubix7 本体の実在する改善 / 不具合のみ**。dogfood 自身の課題はそのプロジェクト内の仕様 / task / ローカル記録へ。handoff / 通知 / 成果には秘密・認証・private raw session log・DBを含めない。必要な時刻・ID・選択設定・hash・結果だけを機微情報なしで記録する。

## 2. preflight は二つを混ぜない

| 確認対象 | 必要な観測と限界 |
|---|---|
| 導入された Skill | 導入元の verified commit / version と source 内容、対象rootの配置内容を別々に記録。[installer](helpers.md#安全な導入更新) の preview / apply 結果、`.sdd/skill-install.json` と実ファイル hash を照合する。ラベルだけで最新版 / 同一とはしない。既知sourceに対する preview が全 entry unchanged かを確認。手動導入は unknown baseline を保全し、一致 source の明示 adopt 手順へ。 |
| 今回の実装 session | session の識別 / root / CLI version と、同じ session の実モデル・tier・実行mode・permission等を、依頼が求める項目だけ別記する。選択した設定キーの読み戻しは設定値、UI / event はその観測内容と時刻を記す。起動希望値だけで有効値を証明しない。非公開・対応不明は `unknown`。 |

希望設定、過去 session の値、ACP 監督の設定を native の観測値へ格上げしない。例えば「Fusion High / Autopilot / Allow All 必須」の依頼なら **今回の native** の実設定 / UI / event を関連付けて観測し、未確認の項目がある間は開始確認 / 完了を成功にしない。推論量の数値を百分率・tierに換算したり、公開されない内部model対応を推測しない。別 native を使わない場合はその事実と理由を記し、ACP が native と同じ設定だったとは主張しない。

各観測に `required` / `optional`、期待値、観測値、根拠、時刻、session、未観測時の扱いを添える。**必須**が不一致 / unknown なら該当作業は blocked、設定変更を黙って代行しない。**任意**の未公開項目は依頼が許容した規則に従い unknown と制限を明示して進められる。許容規則がなければ判断に影響するか調査し、なお判断不能なら確認する。必須を勝手に任意に落とさない。共有global/auth 設定は変更せず、依頼が認める場合だけ専用設定場所を使う。認証情報や設定全体を証拠として転載しない。

開始受領は request / revision / task / dispatch、root、source、最新入力と指示参照、役割、preflight の確認済 / unknown / blocked を返す。mail 保存 receipt と本人の受領 / 実作業開始は別。必須 unknown の開始報告は「受領したが開始保留」であり success ではない。

## 3. 実行と監督は直交する

単一の排他的 status で表現しない。既存の item / dispatch と短い通知に、必要なら次の **別々の軸** を添える。これは新しい Orca 状態機械 / API ではない。

| 軸 | 記録例 |
|---|---|
| 実装セッション | 未開始 / 実行中 / 段階終了 / 終了 / 停止不明 |
| 監督 | 確認中 / 通知待ち / 受入中 |
| 依頼の受入 | 未完了 / blocked（理由・解除条件）/ 完了 |

native 実行中と監督の通知待ちは並行できる。native 終了は実行軸だけの事実で **worker 全体完了ではない**。段階終了 / blocked / 終了の通知後も、必須結果と最新入力の受入が済むまで未完了。

開始時にその環境の version-matched `orca-cli` / `orchestration` guide を読み、既存 message / event / task / dispatch / item を使う。監督が turn を終えて通知待ちに入る **前** に、実装sessionへ request / task / dispatch と **監督の永続 chat または dispatch 宛**の通知先を渡し、段階終了・blocked・全体終了時に通知することを受領確認する。例えば guide で解決した `ORCA` の既存コマンドを使う（placeholder を実値に置換）:

```text
ORCA orchestration send --to orca_session_id:<supervisor-chat> --type status --subject "<request>: stage ended" --body "<request/revision/task/dispatch, result refs, unresolved, next>"
ORCA orchestration send --to dispatch:<dispatch-id> --subject "<request>: additional instruction" --body "<request/revision, latest input and instruction refs, requested acknowledgment>"
```

通知保存 receipt だけを配達 / 読了 / 再開の保証とせず、実際の受信通知・受領を確認する。通知を受けて同じ監督chatが再開する。待機は turn 終了と Orca 通知を使い、常時polling / 独自watch loop を追加しない。worker は guide の `ask` → turn 終了 →返信通知 →受領を使える。terminal-only mailbox は terminal 終了後の耐久性がない。監督用の永続 chat / dispatch と同じ寿命だと仮定しない。送信失敗 / 不明は guide の request識別と回復指示に従い、別IDで再送・無断再起動しない。

最終受入後にだけ、割当てられた sender が **現在の Task / Dispatch** へ `worker_done --outcome succeeded|failed` を返す。native が単に終了通知する際に supervisor の全体 worker_done を代送しない。途中 status や idle を全体完了に変えない。

## 4. 受入 receipt

これは記録例であって新しい検査 schema ではない。参照先の実結果を読む。下記は未完了の例なので、そのまま成功納品しない。

```json
{
  "requestId": "<same-request>",
  "revision": 1,
  "taskId": "<current-task>",
  "dispatchId": "<current-dispatch>",
  "commit": "<implemented-commit-or-uncommitted-with-reason>",
  "inputSnapshot": "<before-and-after-hashes-including-uncommitted-inputs>",
  "instructionRef": "<accepted-latest-revision-and-hash>",
  "execution": {"executed": [], "reused": [], "notRun": ["<required-check-and-reason>"]},
  "requiredResults": {"evidenceManifest": ".sdd/verification/request/manifest.json", "reviewRef": "<semantic-review-and-open-findings>"},
  "unresolved": ["<missing-required-result>"],
  "limitations": ["<unobserved-environment-or-host>"],
  "artifacts": ["<report>", "<source-and-hash-manifest>"],
  "acceptance": "incomplete"
}
```

各実行結果には正確な command / exit / 件数 / skip / 環境 / 時刻 / 実出力参照を、再利用には元結果と現在入力・依存・command・環境の一致根拠を、未実施には理由を記す。入力は commit だけでなく関連する未commit内容も含む。対象外 / 任意未観測と必須未確認を区別する。

受入担当は最新 request / revision / root / source / 入力を照合し、成功文章だけでは受入しない。[evidence](verification.md) は宣言 manifest と **current** を照合し、必須の欠落 / 失敗 / skip / 未実施 / stale / 中断markerを拒否する。実行前 incomplete → snapshot → native command →前後一致 →実測 record の既存手順を使い、過去成功への fallback はしない。任意の [contract](contracts.md) は REQ/TEST と変更binding、[TDD/context/installer](helpers.md) は記録の順序 / 宣言資料・bytes / 導入内容の照合に再利用できる。既存 manifest へ profile 専用キーを追加する必要はない。

これらの機械照合は **意味・実行真正性・申告の真実性・宣言網羅性・未宣言環境** を証明しない。hash整合は自動的な真正性証明ではなく security boundary でもない。担当者が実出力と仕様の意味、必須観測、残リスクを確認する。必須未確認なら incomplete / blocked のまま具体的残件を通知する。必須がすべて満たされ、任意の制限が依頼の規則内の場合だけ完了にする。

## 5. 追加指示・再開

1. 同じ request の最新 revision と指示内容hash、task / dispatch / item、root、対象入力 / source と受領済みrevisionを確認する。Orca の既存メッセージ識別を根拠にし、mail receiptだけを受領としない。
2. 既存の実装 session の所在 / 生存を確認して再利用する。追加指示を同じ dispatch 宛へ送り、本人から request / revision / 最新入力・指示参照の受領確認を得る。重複 / 古いrevisionは再適用せず、同revisionなのに内容が違う、順序不明、入力不一致は調査し判断不能部分を保留する。古い結果をbindし直すだけで再実行としない。
3. 監督も同じ request の現在入力・変更・必須結果を照合して再開する。関連変更 / 不明な依存は stale として必要範囲だけ再実行、入力 / 依存 / 環境不変の結果だけ出典付きで再利用する。
4. 無応答・timeout・停止不明 / unverifiable は終了証明ではない。同一依頼の別実装を起動せず、勝手に置換 / 強制停止しない。guide に従い所在・既存 request の結果を調べ、それでも不明なら明示的 blocker を通知する。

## 6. 最小の確認方法

静的検査は参照 / 例の形と文面を、隔離 fixture は既存 helper による成功・欠落・未実施・stale拒否や installer の正常導入 / 編集保護を確認できる。どちらもホストの行動保証ではない。
実 Orca では同じ依頼の開始受領、識別付き追加指示、turn終了による待機、実受信通知、最新入力照合と受領後の同session再開を時刻 / message ID / 観測根拠付きで記す。状態文字列の存在検査や模擬eventを実セッション証拠にしない。native を使ったときだけ native 設定・実行を別に観測する。成功 / 未完了受入を fixture で確認したなら **模擬受入** と記す。全ホスト lifecycle / OS を不要に反復しない。
