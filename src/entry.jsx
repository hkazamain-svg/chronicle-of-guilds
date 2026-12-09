import React from 'react';
import { createRoot } from 'react-dom/client';
import App, { BattleDemo } from './chronicle_of_guilds.jsx';

// ?demo=battle を付けて開くと、新しい戦闘画面の試作だけを表示する
const isBattleDemo = new URLSearchParams(window.location.search).get('demo') === 'battle';

createRoot(document.getElementById('root')).render(isBattleDemo ? <BattleDemo /> : <App />);
