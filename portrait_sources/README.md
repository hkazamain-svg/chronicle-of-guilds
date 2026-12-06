# 顔グラフィックの受け渡し用フォルダ

各フォルダを開き、「Add file → Upload files」で画像をアップロードしてください。
ファイル名は自由です（IMG_1234.jpg のままで構いません）。

- 形式：JPEG / PNG / HEIC / WebP
- 顔が中央付近に来る、正方形に近い画像が最適（正方形でなければ中央を基準に切り抜きます）
- アップロード後、Claude が 256×256 の WebP に変換して `portraits/` に配置し、元画像はこのフォルダから削除します

| フォルダ | 対象 | 用途 |
|---|---|---|
| [`male_ore`](./male_ore) | 男性・一人称「俺」 | 酒場候補（ランダム）と主人公（男性）の候補 |
| [`male_boku`](./male_boku) | 男性・一人称「僕」 | 同上 |
| [`male_watashi`](./male_watashi) | 男性・一人称「私」 | 同上 |
| [`male_washi`](./male_washi) | 男性・一人称「わし」 | 同上 |
| [`male_oira`](./male_oira) | 男性・一人称「オイラ」 | 同上 |
| [`female_watashi`](./female_watashi) | 女性・一人称「私」 | 酒場候補（ランダム）と主人公（女性）の候補 |
| [`female_atashi`](./female_atashi) | 女性・一人称「あたし」 | 同上 |
| [`female_watakushi`](./female_watakushi) | 女性・一人称「わたくし」 | 同上 |
| [`female_boku`](./female_boku) | 女性・一人称「ボク」 | 同上 |
| [`female_uchi`](./female_uchi) | 女性・一人称「ウチ」 | 同上 |
| [`npc_garick`](./npc_garick) | 鍛冶師ガリック（武器屋） | 固定・1枚 |
| [`npc_elena`](./npc_elena) | 防具職人エレナ（防具屋） | 固定・1枚 |
| [`npc_valeria`](./npc_valeria) | 蒐集家ヴァレリア（装飾品店） | 固定・1枚 |
| [`gm_balzac`](./gm_balzac) | ギルド長バルザック（討伐・開拓ギルド） | 固定・1枚 |
| [`gm_cecilia`](./gm_cecilia) | ギルド長セシリア（調査・遺跡ギルド） | 固定・1枚 |
| [`gm_lorenzo`](./gm_lorenzo) | ギルド長ロレンツォ（流通・調達ギルド） | 固定・1枚 |
| [`gm_noir`](./gm_noir) | ギルド長ノワール（調停・裏社会ギルド） | 固定・1枚 |
