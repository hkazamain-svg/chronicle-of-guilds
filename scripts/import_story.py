"""story/story_draft.xlsx（物語の下書き）を読み、ゲームが使う src/story.generated.json を作る。
Excel を書き換えたら、このスクリプトを実行してからビルドする:
    python3 scripts/import_story.py && npm run build
"""
import json
import re
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'story' / 'story_draft.xlsx'
OUT = ROOT / 'src' / 'story.generated.json'

GUILD_BY_NAME = {'討伐': 'subjugation', '調査': 'exploration', '流通': 'commerce', '調停': 'mediation'}
GUILD_BY_FOLDER = {'gm_balzac': 'subjugation', 'gm_cecilia': 'exploration', 'gm_lorenzo': 'commerce', 'gm_noir': 'mediation'}
STAGE_LABELS = ['出会い', '顔見知り', '打ち解ける', '悩み', '個人の依頼', '結末']


def rows(ws):
    header = [c.value for c in ws[1]]
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not any(v not in (None, '') for v in r):
            continue
        yield {h: ('' if v is None else str(v).strip()) for h, v in zip(header, r) if h}


def ids(text):
    return re.findall(r'[NP]\d{2,3}', text or '')


def guild_id(text):
    for key, gid in GUILD_BY_NAME.items():
        if key in (text or ''):
            return gid
    return None


def stages(text):
    """「出会い：… → 顔見知り：… → …」を6段階の文に分ける"""
    parts = [p.strip() for p in re.split(r'\s*→\s*', text or '') if p.strip()]
    out = []
    for i, label in enumerate(STAGE_LABELS):
        body = ''
        for p in parts:
            head, _, rest = p.partition('：')
            if head.strip().startswith(label[:2]):
                body = rest.strip() or p
                break
        if not body and i < len(parts):
            body = parts[i].partition('：')[2].strip() or parts[i]
        out.append(body)
    return out


def main():
    wb = load_workbook(SRC, data_only=True)
    data = {'world': [], 'chapters': [], 'places': [], 'npcs': []}

    for r in rows(wb['世界設定']):
        data['world'].append({'section': r['区分'], 'heading': r['見出し'], 'text': r['内容']})

    for i, r in enumerate(rows(wb['章構成']), start=1):
        data['chapters'].append({
            'no': i,
            'label': r['章'],
            'rank': r['ランク帯'],
            'guildId': guild_id(r.get('指定ギルド', '')),
            'title': r['章題'],
            'summary': r['概要'],
            'mood': r['町の空気'],
            'events': r['主な出来事'],
            'keyNpcIds': ids(r['鍵となる人物ID']),
            'choicePoint': r['選択の山場'],
            'irreversible': r['取り返しのつかない分岐'],
            'climax': r['章の締めくくり（昇格試験）'],
        })

    for r in rows(wb['場所']):
        data['places'].append({
            'id': r['ID'],
            'name': r['名前'],
            'innId': r['ゲーム内の宿ID'] or None,
            'district': r['区画'],
            'type': r['種類'],
            'mood': r['雰囲気'],
            'npcIds': ids(r['よく会える人物ID']),
        })

    for r in rows(wb['人物']):
        folder = r['顔画像フォルダ名']
        game_id = folder if folder in ('npc_garick', 'npc_elena', 'npc_valeria') else None
        data['npcs'].append({
            'id': r['ID'],
            'name': r['名前'],
            'existing': r['区分'] == '既存',
            'gender': 'male' if r['性別'] == '男' else 'female',
            'firstPerson': r['一人称'],
            'age': r['年齢'],
            'role': r['職業・肩書き'],
            'affiliation': r['所属'],
            'placeIds': ids(r['よく現れる場所ID']),
            'times': r['現れやすい時間帯'],
            'personality': r['性格'],
            'speech': r['口調の例'],
            'lifeGoal': r['人生の目的'],
            'specialty': r['専門・コネ'],
            'connections': r['他の人物とのつながり'],
            'stages': stages(r['物語の筋（出会い→顔見知り→打ち解ける→悩み→個人の依頼→結末）']),
            'chapters': [int(x) for x in re.findall(r'\d+', r['主に関わる章'])],
            'irreversible': r['取り返しのつかない分岐'],
            'portraitFolder': folder,
            'gameNpcId': game_id,
            'guildMasterOf': GUILD_BY_FOLDER.get(folder),
        })

    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f"story: {len(data['npcs'])} npcs, {len(data['places'])} places, {len(data['chapters'])} chapters -> {OUT.relative_to(ROOT)}")


if __name__ == '__main__':
    sys.exit(main())
