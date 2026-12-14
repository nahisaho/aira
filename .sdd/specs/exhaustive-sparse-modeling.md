# 全状態探索型スパースモデリング

## 目的と範囲

[岡田真人「全状態探索型スパースモデリング」pp.16–17, 23–31](https://mns.k.u-tokyo.ac.jp/pdf/20230328.pdf#page=16) に基づき、Co-Scientist の Jupyter 環境で小規模の全特徴部分集合を評価し、最大 500 特徴までは明示的なビーム探索を提供する。既存の Lasso／Elastic Net や完了済みの実験は変更しない。500 特徴の全列挙、ノイズ分散・事前分布の推定、論文の AES-K／レプリカ交換モンテカルロ、分類、UI・DB の追加は範囲外。

## 要件と受入条件

| ID | 要件 | 確認 |
| --- | --- | --- |
| EXS-01 | 厳密探索が有効な学習データを受け取ったとき、実装は空モデルを含む \(2^p\) 個の特徴部分集合を重複なく列挙し、切片付き各モデルの対数周辺尤度・事後確率・係数の事後平均を返す。 | `test_fit_matches_independent_gaussian_oracle` |
| EXS-02 | 各モデルの事後確率を得たとき、実装は特徴の周辺事後確率とモデル平均の予測平均を、正規化したモデル事後確率で重み付けして返す。 | `test_fit_matches_independent_gaussian_oracle`、`test_uninformative_features_preserve_prior` |
| EXS-03 | Weight Diagram を要求されたとき、実装は上位モデルを事後確率の降順に並べ、未選択特徴と係数が数値上ゼロの選択特徴を区別する。 | `test_weight_diagram_orders_and_masks_models` |
| EXS-04 | 厳密探索の特徴数が 1〜15 の範囲外、データ形状・有限性が不正、またはいずれかの事前設定が不正な場合、実装は探索を開始せず `ValueError` を返す。 | `test_rejects_invalid_inputs_before_search` |
| EXS-05 | 尺度のために探索や予測の結果を有限な `float64` で表せない場合、実装は非有限の結果を返さず、尺度の見直しを促す `ValueError` を返す。 | `test_rejects_unrepresentable_scales` |
| EXS-06 | 1〜500 特徴の有効な入力でビーム探索を明示的に呼び出したとき、実装は空モデルとすべての単一特徴モデルを評価し、以後の各深さでは前段の周辺尤度上位の候補から 1 特徴を追加した部分集合を重複なく評価する。 | `test_beam_search_matches_oracle_on_visited_models`、`test_beam_search_handles_500_unscreened_features` |
| EXS-07 | ビーム探索が終了したとき、実装は評価したモデルだけで正規化した事後重み・包含確率・予測を返し、スキルはこれらを全候補の事後確率や大域的 MAP と区別する。 | `test_beam_search_matches_oracle_on_visited_models`、スキル例 |
| EXS-08 | ビーム探索で特徴数・データ・事前設定、幅（整数 1〜8）または最大部分集合サイズ（整数 1〜5）が不正な場合、実装は探索を開始せず `ValueError` を返す。 | `test_beam_search_rejects_invalid_limits` |

## 設計（AI承認）

- 線形ガウス観測モデルを使う。ノイズ標準偏差は必須入力。切片・含まれる係数は独立な平均ゼロの正規事前分布、特徴の包含は独立なベルヌーイ事前分布とする。固定設定に条件付けた厳密な BMA とし、事後包含確率を CV 選択頻度と混同しない。
- 各部分集合の係数を解析的に積分し、事前分布で拡張した設計行列の QR 分解と対数空間の正規化を使う。一度圧縮した係数次元の行列を候補ごとに分解し、共分散を観測数次元で分解するコストと、正規方程式での条件数の悪化を避ける。図の順位は CV による予測性能ではなくモデル事後確率。
- `fit_exhaustive` は従来どおり 15 特徴（32,768 モデル）まで。`fit_beam_search` は 500 特徴まで受理し、深さごとに幅を制限する。最大構成でも評価は `1 + p + 8 * sum(p - j for j in range(1, 5))` 以下。事前包含確率は明示入力。同じ深さのモデル事前確率は等しいので、周辺尤度で次の展開候補を決める。同点は特徴インデックスの辞書順とする。特徴の事前スクリーニングはしないが、候補の組み合わせには取りこぼしがあり得る。
- 500 特徴の全列挙は \(2^{500}\) 通りで実用的でない。上位特徴の事前選別より各特徴を評価でき、MCMC より評価数を制限しやすく同一入力で再現しやすいビーム探索を採用する（AI承認、2026-12-15）。選択されなかったモデルの確率質量は推定しない。尺度・モデル選択は学習データに限定し、テストデータは予測評価にのみ使う。既存の NumPy・SciPy・Matplotlib を再利用し、Co-Scientist の既存スキル同期で配布する。

## 検証記録

- `PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 python -m unittest discover -s tests -p test_exhaustive_sparse.py`：未実装で 4 件のテストがアサーション失敗。実装後、非有限結果の回帰テストの Red を確認して修正し、最終的に 5 件成功。独立した観測空間のガウス共分散から求めた周辺尤度・係数・事後確率・BMA 予測と一致した。
- `npm exec --workspace backend -- vitest run src/services/exec-context.sync.test.ts`：既存の同期テスト 2 件成功。別途、一時プロジェクトで同梱ファイルと同期結果がバイト単位で一致することを確認した。
- 稼働中の AIRA 管理下の Jupyter（Python 3.14）で同期済みスキルの例を実行。seed 42、合成データ 240 行 × 10 特徴、180/60 分割で 1,024 モデルを確認し、CSV 3 件と Weight Diagram PNG の読取に成功。事後確率最大のモデルは `x00`, `x03`, `x07`。テスト RMSE は BMA 0.666744、学習平均ベースライン 4.646164。この結果は合成例であり、一般的な特徴回復や精度改善を保証しない。
- 同じカーネルで 15 特徴の 32,768 モデルを列挙し、16 特徴は拒否した。一時カーネルと一時データのみ削除し、既存の実験は変更していない。

### 500 特徴対応（2026-12-15）

- `PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 ~/.local/share/aira/jupyter-venv/bin/python -m unittest discover -s tests -p test_exhaustive_sparse.py`：ビーム探索の 3 件が Red、追加実装後は既存を含めて 8 件成功。独立ガウス分布との照合、500 特徴の単変数モデル全評価と 501 特徴の拒否を確認した。別の境界スモークでは厳密 15 特徴で 32,768 モデルを確認し、ビーム 500 特徴・深さ 5 でモデル重複がなく評価数上限以内だった。
- `npm exec --workspace backend -- vitest run src/services/exec-context.sync.test.ts`：2 件成功。新規 AIRA プロジェクトの同期 `SKILL.md` と資産のバイト一致も確認した。
- AIRA 管理 Jupyter で旧 8 特徴の厳密探索 60 試行、新しい 200・500 特徴のビーム探索 120 試行を実行した。旧 MAP の選択は全件一致、ビームの訪問候補の周辺尤度は 8 特徴の厳密計算と一致した。広いデザインでは、最初の計算と集計修正後の再計算の選択・予測値を照合し、840 行から 42 集計行を独立に再計算した。AIRA の文書検証ゲート 4 件も通過した。[Jupyter 成果物](../../docs/qiita/results/sparse-modeling/wide-search/notebook.ipynb) を参照。
