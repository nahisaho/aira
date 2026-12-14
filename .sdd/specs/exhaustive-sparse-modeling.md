# 全状態探索型スパースモデリング

## 目的と範囲

[岡田真人「全状態探索型スパースモデリング」pp.16–17, 23–31](https://mns.k.u-tokyo.ac.jp/pdf/20230328.pdf#page=16) に基づき、Co-Scientist の Jupyter 環境で線形回帰の全特徴部分集合を評価する。既存の Lasso／Elastic Net や完了済みの実験は変更しない。ノイズ分散・事前分布の推定、サンプリング近似、分類、UI・DB の追加は範囲外。

## 要件と受入条件

| ID | 要件 | 確認 |
| --- | --- | --- |
| EXS-01 | 有効な学習データを受け取ったとき、実装は空モデルを含む \(2^p\) 個の特徴部分集合を重複なく列挙し、切片付き各モデルの対数周辺尤度・事後確率・係数の事後平均を返す。 | `test_fit_matches_independent_gaussian_oracle` |
| EXS-02 | 各モデルの事後確率を得たとき、実装は特徴の周辺事後確率とモデル平均の予測平均を、正規化したモデル事後確率で重み付けして返す。 | `test_fit_matches_independent_gaussian_oracle`、`test_uninformative_features_preserve_prior` |
| EXS-03 | Weight Diagram を要求されたとき、実装は上位モデルを事後確率の降順に並べ、未選択特徴と係数が数値上ゼロの選択特徴を区別する。 | `test_weight_diagram_orders_and_masks_models` |
| EXS-04 | 特徴数が 1〜15 の範囲外、データ形状・有限性が不正、またはいずれかの事前設定が不正な場合、実装は探索を開始せず `ValueError` を返す。 | `test_rejects_invalid_inputs_before_search` |
| EXS-05 | 尺度のために探索や予測の結果を有限な `float64` で表せない場合、実装は非有限の結果を返さず、尺度の見直しを促す `ValueError` を返す。 | `test_rejects_unrepresentable_scales` |

## 設計（AI承認）

- 線形ガウス観測モデルを使う。ノイズ標準偏差は必須入力。切片・含まれる係数は独立な平均ゼロの正規事前分布、特徴の包含は独立なベルヌーイ事前分布とする。固定設定に条件付けた厳密な BMA とし、事後包含確率を CV 選択頻度と混同しない。
- 各部分集合の係数を解析的に積分し、事前分布で拡張した設計行列の QR 分解と対数空間の正規化を使う。一度圧縮した係数次元の行列を候補ごとに分解し、共分散を観測数次元で分解するコストと、正規方程式での条件数の悪化を避ける。図の順位は CV による予測性能ではなくモデル事後確率。
- 15 特徴（32,768 モデル）を対話実行の上限とし、超過時は近似や暗黙の列削減を行わない。尺度・モデル選択は学習データに限定し、テストデータは予測評価にのみ使う。既存の NumPy・SciPy・Matplotlib を再利用し、Co-Scientist の既存スキル同期で配布する。

## 検証記録

- `PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 python -m unittest discover -s tests -p test_exhaustive_sparse.py`：未実装で 4 件のテストがアサーション失敗。実装後、非有限結果の回帰テストの Red を確認して修正し、最終的に 5 件成功。独立した観測空間のガウス共分散から求めた周辺尤度・係数・事後確率・BMA 予測と一致した。
- `npm exec --workspace backend -- vitest run src/services/exec-context.sync.test.ts`：既存の同期テスト 2 件成功。別途、一時プロジェクトで同梱ファイルと同期結果がバイト単位で一致することを確認した。
- 稼働中の AIRA 管理下の Jupyter（Python 3.14）で同期済みスキルの例を実行。seed 42、合成データ 240 行 × 10 特徴、180/60 分割で 1,024 モデルを確認し、CSV 3 件と Weight Diagram PNG の読取に成功。事後確率最大のモデルは `x00`, `x03`, `x07`。テスト RMSE は BMA 0.666744、学習平均ベースライン 4.646164。この結果は合成例であり、一般的な特徴回復や精度改善を保証しない。
- 同じカーネルで 15 特徴の 32,768 モデルを列挙し、16 特徴は拒否した。一時カーネルと一時データのみ削除し、既存の実験は変更していない。
