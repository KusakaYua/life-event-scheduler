# life-event-scheduler（お金の執事）

**これは何か：日常使いしてもらうスケジュールアプリ。貯まった記録をライフプラン表に整形する・AIに相談する機能で課金する（Stripe、月額可）。AIFPの表の本体であり、「アプリとして作って育てる」開発対象。終わらせて閉じる小物・残件ではない。**

- 仕様の正：`spec/SPEC.md`
- お金の執事とAIFPの共通形式（入力の正本）：`spec/common-format.md`
- 本体（統合版）：`app/`（動かし方・構成・データの直し方は `docs/DEV.md`、公開手順は `docs/DEPLOY.md`）
- `muse/`：Muse版の実装 / `claude/`：Claude版の実装（統合元の試作として残す。相手の版は直接書き換えず、PR・Issueで提案する）
- ICS書き出しの凍結（2026-11-30決定）は機能の優先順位の話であり、アプリ化の後退ではない

```sh
npm start   # http://localhost:8080/
npm test    # 計算ロジックの検算
```
