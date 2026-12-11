# Chronicle of Guilds — ギルド年代記

中世ヨーロッパ風ファンタジーの冒険者ギルド育成RPG（React 単一ファイル）。

- 遊ぶ: GitHub Pages で公開している `index.html` を開く
- AI生成: ゲーム内「休息・情勢」タブの「AI設定（Gemini）」に Google AI Studio の API キーを入力（キーはブラウザ内にのみ保存され、このリポジトリには含まれない）

## ビルド

```sh
npm install
npm run build   # src/ から index.html を生成
```

`index.html` はビルド成果物だが、GitHub Pages で配信するためコミットしている。

## 物語データ

`story/story_draft.xlsx`（世界設定・物語の仕組み・章構成・場所・人物）を編集したら、次でゲーム用のデータを作り直す。

```sh
python3 scripts/import_story.py   # src/story.generated.json を生成
npm run build
```

## スキル表と戦闘

`design/skill_draft.xlsx`（職種・スキルツリー・スキルポイントのルール）を編集したら、次でゲーム用のデータを作り直す。

```sh
python3 scripts/import_skills.py  # src/skills.generated.json を生成
npm run build
```

戦闘の計算は `src/battle_engine.js`（画面を持たない部品）、仕様は `design/battle_spec.md`。
戦闘画面だけを仮データで試すときは `index.html?demo=battle` を開く。

## 支え合い（チームケア）

`design/care_draft.xlsx`（兆候・反応・指摘などの文例と数値）を編集したら、次でゲーム用のデータを作り直す。

```sh
python3 scripts/import_care.py    # src/care.generated.json を生成
npm run build
```

計算は `src/care_engine.js`（画面を持たない部品）、仕様は `design/care_spec.md`。

`design/lead_draft.xlsx`（人を導く：癖・問題行動・対処・成熟など）を編集したら:

```sh
python3 scripts/import_lead.py    # src/lead.generated.json を生成
npm run build
```
