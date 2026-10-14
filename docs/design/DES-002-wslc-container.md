# DES-002: AIRA を wslc (WSL Container) で起動・配布する

## 背景

- `wslc` (WSL 3.0.3+) の build/run 環境から `registry.npmjs.org` と
  `files.pythonhosted.org` への HTTPS が到達不能になる環境がある
  (SNI 単位の TLS handshake failure。WSL 本体からは到達可、検証済み)。
- そのため `Dockerfile.wslc` は **コンテナ内でネットワークを使わず**、
  事前に WSL 側で取得したキャッシュ (`.wslc-cache/`) からインストールする。
  apt (deb.debian.org) は到達可なので従来どおり使う。
- 既存 `Dockerfile` (Docker 用) は変更しない。

## 契約 (REQ | PASS 条件 | counterexample | TEST/command)

| REQ | PASS 条件 | counterexample | 検証 |
|---|---|---|---|
| WSLC-1 | `scripts/wslc.sh prepare` が `.wslc-cache/npm` と `.wslc-cache/wheels` を作る | pip が py3.14 の wheel を取得する (コンテナは py3.11) | wheels に `cp311` / `py3-none-any` のみ。`cp314` が無い |
| WSLC-2 | `Dockerfile.wslc` 内に `registry.npmjs.org` / PyPI へのネットワーク取得が無い | `npm ci` を `--offline` 無しで実行 | `scripts/wslc.test.sh` が Dockerfile.wslc を静的検査 |
| WSLC-3 | `.wslc-cache` 欠如時に `build` が明確なエラーで即終了する | キャッシュ無しで build が長時間走って失敗 | `scripts/wslc.sh build` (キャッシュ無し) が exit 1 |
| WSLC-4 | `run` は named volume `aira-data` / `aira-projects` を使い 3000 を公開する | bind mount になりデータが失われる | `scripts/wslc.test.sh` が run 引数を検査 (`--dry-run`) |
| WSLC-5 | イメージ起動後 `/api/health` が 200 | build 成功でも起動時に copilot が無い | `scripts/wslc.sh smoke` |
| WSLC-6 | JupyterLab がブラウザから到達できる (8888 公開 + `AIRA_JUPYTER_BIND=0.0.0.0`) | 既定の 127.0.0.1 バインド/未公開で iframe が開かない | `scripts/wslc.test.sh`、`curl :8888/lab` が 302 |

不適用ステージ: trusted inputs (ユーザー入力なし、固定パッケージ名のみ)。
