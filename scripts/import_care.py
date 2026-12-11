"""design/care_draft.xlsx（支え合いの文例集と数値）を読み、ゲームが使う src/care.generated.json を作る。
Excel を書き換えたら、このスクリプトを実行してからビルドする:
    python3 scripts/import_care.py && npm run build
"""
import json
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'design' / 'care_draft.xlsx'
OUT = ROOT / 'src' / 'care.generated.json'

STAGE = {'落ち着き': 0, '張りつめ': 1, '限界': 2, '崩れの淵': 3}
VENT = {'言える': 'say', '隠す': 'hide', '当たる': 'lash'}
CAUSE = {'消耗': 'e', 'ささくれ': 'r', '揺らぎ': 'w'}
WAY = {'受け止める': 'listen', '手を貸す': 'help', '知恵を貸す': 'advise', '認める': 'praise', 'そっとしておく': 'leave'}
SENS = {'失敗': 'failure', '孤立': 'isolation', '重責': 'burden', '暴力': 'violence', '別れ': 'loss'}


def cell(v):
    return '' if v is None else str(v).strip()


def rows(ws, start=2):
    header = [cell(c.value) for c in ws[1]]
    for r in ws.iter_rows(min_row=start, values_only=True):
        if not any(cell(v) for v in r):
            break  # 表の下のメモ欄は読まない
        yield {h: v for h, v in zip(header, r) if h}


def num(v, default=0):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def main():
    wb = load_workbook(SRC, data_only=True)
    out = {}
    errors = []

    signs = []
    for r in rows(wb['兆候']):
        causes = [k for jp, k in (('消耗', 'e'), ('ささくれ', 'r'), ('揺らぎ', 'w'), ('なし（紛らわしい）', 'none')) if cell(r.get(jp)) == '○']
        vents = [k for jp, k in VENT.items() if cell(r.get(jp)) == '○']
        st = STAGE.get(cell(r.get('出始める段階')))
        if not causes or not vents or st is None:
            errors.append(f'兆候 {cell(r.get("ID"))}: 原因・弱音・段階のどれかが空')
            continue
        signs.append({'id': cell(r['ID']), 'text': cell(r['文']), 'causes': causes, 'vents': vents, 'stage': st,
                      'specific': cell(r.get('具体さ')) == '具体的'})
    out['signs'] = signs

    ws = wb['主人公の自覚']
    out['selfTalk'] = [{'stage': STAGE[cell(r['本当の段階'])], 'text': cell(r['主人公の欄に出る言い分'])} for r in rows(ws)]

    ws = wb['指摘']
    points = []
    for r in rows(ws):
        points.append({'id': cell(r['ID']), 'about': 'player' if cell(r['誰について']) == '主人公へ' else 'member',
                       'vent': VENT[cell(r['指摘する人の弱音の出し方'])], 'cause': CAUSE.get(cell(r['（相手の）原因'])), 'text': cell(r['台詞'])})
    out['points'] = points
    # 返し：表の下（B〜D列）
    replies = []
    for r in ws.iter_rows(min_row=1, values_only=True):
        if len(r) >= 4 and cell(r[1]) in ('受け入れる', '押し切る') and cell(r[3]):
            who = cell(r[2])
            vent = next((k for jp, k in VENT.items() if jp in who), None)
            replies.append({'choice': 'accept' if cell(r[1]) == '受け入れる' else 'push', 'who': 'player' if who == '主人公' else 'member', 'vent': vent, 'text': cell(r[3])})
    out['pointReplies'] = replies

    ws = wb['反応']
    result_key = {'深く効く': 'deep', '効く': 'good', '少し効く': 'little', '空回り': 'miss', 'そっとしておく（効いた）': 'leaveOk', 'そっとしておく（逆効果）': 'leaveBad'}
    out['reactions'] = [{'result': result_key[cell(r['結果'])], 'vent': VENT.get(cell(r['弱音の出し方'])), 'text': cell(r['文'])} for r in rows(ws)]
    hints = {}
    for r in ws.iter_rows(min_row=1, values_only=True):
        if len(r) >= 3 and cell(r[1]) in CAUSE and cell(r[2]):
            hints[CAUSE[cell(r[1])]] = cell(r[2])
    out['hints'] = hints

    kind = {'育っている': 'grow', 'こじれている': 'sour', '支え合いの報告（効いた）': 'careOk', '支え合いの報告（空回り）': 'careMiss'}
    out['relSigns'] = [{'kind': kind[cell(r['種類'])], 'text': cell(r['文'])} for r in rows(wb['関係の兆候'])]

    styles = []
    ws = wb['ケアの作法']
    for r in rows(ws):
        styles.append({'name': cell(r['作法']),
                       'ways': {'listen': num(r['受け止める%']), 'help': num(r['手を貸す%']), 'advise': num(r['知恵を貸す%']),
                                'praise': num(r['認める%']), 'leave': num(r['そっとしておく%'])},
                       'keywords': [k for k in cell(r['性格の文にあると選ばれやすい言葉']).split(',') if k],
                       'roles': cell(r['言葉が見つからないときの職種の既定']), 'line': cell(r['台詞の例'])})
    out['styles'] = styles
    out['clumsyKeywords'] = ['不器用', '頑固', '生真面目', '苦労性']

    memo = {}
    group = {'欲しい支え': 'support', '弱音の出し方': 'vent', '削られやすいこと': 'sens'}
    trait = {'受けとめてほしい': 'listen', '受け止めてほしい': 'listen', '手を貸してほしい': 'help', '知恵がほしい': 'advise', '認めてほしい': 'praise', **VENT, **SENS}
    for r in rows(wb['人物メモ']):
        memo[f"{group[cell(r['分かること'])]}:{trait[cell(r['性質'])]}"] = cell(r['メモの文'])
    out['memo'] = memo

    out['labels'] = [{'scene': cell(r['場面']), 'key': cell(r['仕組み上の名前']), 'text': cell(r['画面に出す言葉'])} for r in rows(wb['選択肢の文言'])]

    events = {}
    ev_key = {'戦闘1回': 'battle', '戦闘でHPが3割を切った': 'lowHp', '戦闘で倒れた': 'fainted', '仲間が倒れるのを見た': 'sawFall',
              '依頼の失敗・撤退・全滅': 'missionFail', '判定役でダイスに失敗した': 'diceFail', '1日に3件こなした': 'fullDay', '野営で寝た': 'camp',
              '主人公：依頼1件ごと（背負う）': 'leaderMission', '主人公：誰かをケアするたび（支える側の疲弊）': 'caregiver',
              '5日間、誰にも関わられていない': 'isolation', '宿で寝る（回復）': 'sleep', '休みの日（依頼0件）（回復）': 'restDay'}
    for r in rows(wb['出来事の札']):
        k = ev_key.get(cell(r['出来事']))
        if not k:
            errors.append(f'出来事の札：「{cell(r["出来事"])}」が分からない')
            continue
        events[k] = {'tags': [SENS[t] for t in cell(r['札']).split('・') if t in SENS], 'e': num(r['消耗']), 'r': num(r['ささくれ']), 'w': num(r['揺らぎ'])}
    out['events'] = events

    eff = []
    for r in rows(wb['効果表']):
        eff.append({'hyp': cell(r['見立て']), 'way': cell(r['関わり方（欲しい支えに）']), 'result': cell(r['結果']),
                    'cause': num(r['見立てた原因の増減']), 'r': num(r['ささくれの増減']), 'u': num(r['理解度']), 't': num(r['信頼']), 'g': num(r['わだかまり'])})
    out['effects'] = eff

    nums = {}
    for r in rows(wb['数値']):
        nums[f"{cell(r['区分'])}:{cell(r['項目'])}"] = r['値']
    out['numbers'] = nums

    if errors:
        print('\n'.join(errors))
        sys.exit(1)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f"care: 兆候{len(signs)} 指摘{len(points)} 返し{len(replies)} 反応{len(out['reactions'])} 関係{len(out['relSigns'])} 作法{len(styles)} メモ{len(memo)} 出来事{len(events)} 効果{len(eff)} 数値{len(nums)}")


main()
