import { STAGES } from './stages.js';
import { mountPlay } from './play.js';
import { mountDrawer } from './drawer.js';
import { openStore } from './storage.js';
import { startActivity } from './activity-play.js';

const activities = [
  {kind:'ear', name:'耳垢', method:'ピンセット', instruction:'浮いた薄片の端をつまみ、耳の外側へゆっくり引きます。', complete:'薄片をすべて取りました'},
  {kind:'nail', name:'爪の間のゴミ', method:'ピンセット', instruction:'爪先からのぞく繊維をつまみ、先端に向かって引き出します。', complete:'爪の間のゴミが取れました'},
  {kind:'hair', name:'生えかけの毛', method:'ピンセット', instruction:'短い毛を一本ずつつまみ、生えている向きに引き抜きます。', complete:'毛をすべて抜きました'},
  {kind:'pimple', name:'白ニキビ', method:'指', instruction:'白い盛り上がりを2本の指で挟みます。芯が浮いたら、そのままずらして取り出します。', complete:'白い芯が取れました'}
];

const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const pageTitles = { home: 'JOKYO', settings: '設定', stages: 'ステージ選択', drawer: '引き出し', guide: 'かさぶた' };
let store, cleanup = () => {}, route = '', renderKey = 0, noticeTimer, stageScroll = 0;

function announce(message, duration = 5500) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, duration);
}
function go(next, replace = false) {
  if (location.hash.slice(1) !== next) {
    history[replace ? 'replaceState' : 'pushState']({ jokyo: next }, '', '#' + next);
  }
  show(next);
}
function closeScreen(next) { go(next, true); }
function openContent() {
  if (store.state.tutorials.scabFinger) return go('stages');
  go('guide');
}
function home() {
  app.innerHTML = `<section class="home"><button class="settings-entry" type="button">設定</button><h1 class="brand" lang="en">JOKYO</h1>
    <div class="home-list"><button class="content-entry" data-content="scab" type="button">かさぶた</button>
    ${activities.map(activity => `<button class="content-entry" data-content="${activity.kind}" type="button">${activity.name}</button>`).join('')}
    </div><div class="home-space"></div><button class="storage-entry" type="button">引き出し</button></section>`;
  app.querySelector('.settings-entry').onclick = () => go('settings');
  for (const button of app.querySelectorAll('[data-content]')) {
    button.onclick = () => button.dataset.content === 'scab' ? openContent() : go(button.dataset.content);
  }
  app.querySelector('.storage-entry').onclick = () => go('drawer');
}
function settings() {
  app.innerHTML = `<section class="subshell"><header class="stage-header">
    <div class="bar"><button id="back" type="button">戻る</button></div><h1>設定</h1></header>
    <label class="hand-setting">引き出しの左利きモード<input type="checkbox" id="left-hand"></label></section>`;
  const choice = app.querySelector('#left-hand');
  choice.checked = store.state.leftHanded;
  choice.onchange = () => store.setLeftHanded(choice.checked);
  app.querySelector('#back').onclick = () => closeScreen('home');
}
function stages() {
  const unfinished = s => store.state.runs[s.id] && !store.state.plays[s.id]?.done;
  const resumeStage = STAGES.find(s => s.id === Number(store.state.lastStage) && unfinished(s)) || STAGES.find(unfinished);
  app.innerHTML = `<section class="subshell"><header class="stage-header">
    <div class="bar"><button type="button" id="back">戻る</button><span class="context">かさぶた</span></div>
    <h1>ステージ選択</h1></header>
    ${resumeStage ? `<div class="stage-resume"><button class="resume" type="button">続きから</button><span>${String(resumeStage.id).padStart(2,'0')}　${resumeStage.name}</span></div>` : ''}
    <div class="stage-grid">${STAGES.map(s =>
     `<button class="stage-card" data-stage="${s.id}" type="button"><img src="${s.thumb}" alt="" width="220" height="194">
     <span><small>${String(s.id).padStart(2,'0')}</small><strong>${s.name}</strong></span></button>`).join('')}</div></section>`;
  app.querySelector('#back').onclick = () => closeScreen('home');
  app.querySelector('.resume')?.addEventListener('click', () => go('play-' + resumeStage.id));
  for (const b of app.querySelectorAll('.stage-card')) b.onclick = () => {
    const stage = STAGES.find(s => s.id === Number(b.dataset.stage));
    if (store.state.plays[stage.id]?.done) startFresh(stage);
    else go('play-' + stage.id);
  };
  window.scrollTo(0,stageScroll);
}
function confirmReset(question, action, cancel = () => {}) {
  const currentKey = renderKey;
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `<h2>${question}</h2><p>これまでに取ったものは引き出しに残ります。</p>
    <form method="dialog" class="dialog-actions"><button value="cancel" autofocus>キャンセル</button><button class="primary" value="reset">リセット</button></form>`;
  app.append(dialog);
  dialog.addEventListener('close', () => {
    const reset = dialog.returnValue === 'reset';
    dialog.remove();
    if (currentKey !== renderKey) return;
    if (reset) action(); else cancel();
  }, {once:true});
  dialog.showModal();
}
function startFresh(stage) {
  // Release the previous pointer capture before replacing its persisted run.
  cleanup(); cleanup = () => {};
  store.startStage(stage.id, null);
  go('play-' + stage.id, true);
}
function play(stage, demo) {
  const key = renderKey;
  // Mark the content when its first guide is actually opened.
  if (demo) store.markTutorial('scabFinger');
  const run = demo ? null : (store.state.runs[stage.id] ? store.resumeStage(stage.id) : store.startStage(stage.id, null));
  const saved = demo ? null : store.state.plays[stage.id];
  app.innerHTML = `<section class="play-shell"><header class="play-bar"><button id="back" type="button">戻る</button>
    <h1>${demo ? 'かさぶた' : String(stage.id).padStart(2,'0')+'　'+stage.name}</h1>
    ${demo ? '<button id="skip" type="button">スキップ</button>' : '<button id="reset" type="button">リセット</button>'}</header>
    <div class="play-field"><canvas aria-label="${demo ? '指でかさぶたを剥がす操作案内' : stage.name+'のかさぶたを指で剥がす'}"></canvas>
    ${demo ? '<p class="guide-hint" aria-live="polite">肌からかさぶたへ、一本指でなぞります。縁に触れるたびに少しめくれます。</p>' : ''}</div>
    </section>`;
  app.querySelector('#back').onclick = () => closeScreen(demo ? 'home' : 'stages');
  if (demo) app.querySelector('#skip').onclick = () => closeScreen('stages');
  else app.querySelector('#reset').onclick = () => confirmReset('この一枚をリセットしますか？', () => startFresh(stage));
  const field = app.querySelector('.play-field');
  function completed(announceClear = true) {
    if (key !== renderKey || demo || field.querySelector('.completion')) return;
    const card = document.createElement('section');
    card.className = 'completion';
    if (announceClear) card.setAttribute('role','status');
    card.innerHTML = '<p>すべて剥がれました</p><div><button type="button">ステージ選択</button><button class="primary" type="button">次の一枚</button></div>';
    const [choose,next] = card.querySelectorAll('button');
    choose.onclick = () => closeScreen('stages');
    next.onclick = () => {
      const other = STAGES[(STAGES.indexOf(stage)+1) % STAGES.length];
      if (store.state.plays[other.id]?.done) startFresh(other);
      else go('play-'+other.id, true);
    };
    field.append(card);
  }
  if (saved?.done) completed(false);
  cleanup = mountPlay(field.querySelector('canvas'), {
    stage, saved, demo,
    onGuideStep(step) {
      const mouse=window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      field.querySelector('.guide-hint').textContent=[
        mouse?'肌から縁へ、繰り返しドラッグすると少しずつめくれます。':'肌からかさぶたへ、一本指でなぞります。縁に触れるたびに少しめくれます。',
        mouse?'浮いた縁を押したままにします。':'一本指のまま最後まで剥がせます。つまむときは、浮いた縁に指を置き、もう一本を寄せます。',
        mouse?'そのまま引くと、残りが剥がれます。':'つまんだまま二本指で引きます。引いている間は振動します。'
      ][step];
    },
    onChange(snapshot, fragments = []) {
      if (!demo && key === renderKey) store.savePlay(stage.id, snapshot, fragments, run);
    },
    onComplete: completed,
    onDemoEnd() { if (key === renderKey && demo) closeScreen('stages'); },
    onError() { if (key === renderKey) announce('画像を読み込めませんでした。通信を確認してもう一度お試しください。'); }
  });
}
function startActivityRun(activity, replace = false) {
  cleanup(); cleanup = () => {};
  store.startStage(activity.kind);
  go('play-' + activity.kind, replace);
}

function activityMenu(activity) {
  const {kind, name, method, instruction} = activity;
  const hasSave = Boolean(store.state.runs[kind]) && !store.state.plays[kind]?.done;
  app.innerHTML = `<section class="subshell activity-menu"><header class="stage-header">
    <div class="bar"><button type="button" id="back">戻る</button></div><h1>${name}</h1></header>
    <img class="activity-photo" src="./assets/${kind}-preview.webp" alt="${name}の拡大写真" width="640" height="480">
    <div class="activity-intro"><h2>${method}で${kind === 'pimple' ? '挟む' : 'つまむ'}</h2><p>${instruction}</p></div>
    <div class="activity-actions">${hasSave ? '<button class="resume" type="button">続きから</button>' : ''}
    <button id="start" class="${hasSave ? 'secondary' : 'primary'}" type="button">${hasSave ? 'はじめから' : 'はじめる'}</button></div></section>`;
  app.querySelector('#back').onclick = () => closeScreen('home');
  app.querySelector('.resume')?.addEventListener('click', () => go('play-' + kind));
  app.querySelector('#start').onclick = () => {
    if (hasSave) confirmReset('このコンテンツをはじめから遊びますか？', () => startActivityRun(activity));
    else startActivityRun(activity);
  };
}

function playActivity(activity) {
  const {kind, name} = activity;
  const key = renderKey;
  const run = store.resumeStage(kind) || store.startStage(kind);
  const saved = store.state.plays[kind];
  const tutorial = 'activity-' + kind;
  const abort = new AbortController();
  let controller, resetOpen = false;
  app.innerHTML = `<section class="play-shell"><header class="play-bar">
    <button id="back" type="button">戻る</button><h1>${name}</h1><button id="reset" type="button">リセット</button></header>
    <div class="play-field"><canvas aria-label="${name}を${activity.method}で取る"></canvas>
    <p class="guide-hint activity-hint" role="status">読み込み中…</p></div></section>`;
  const field = app.querySelector('.play-field'), hint = field.querySelector('.activity-hint');
  app.querySelector('#back').onclick = () => closeScreen(kind);
  app.querySelector('#reset').onclick = () => {
    resetOpen = true;
    controller?.pause();
    confirmReset('このコンテンツをリセットしますか？', () => startActivityRun(activity, true), () => {
      resetOpen = false;
      controller?.resume();
    });
  };
  cleanup = () => {
    controller?.destroy();
    abort.abort();
  };
  startActivity({
    kind, saved, canvas:field.querySelector('canvas'), signal:abort.signal,
    showGuide:!store.state.tutorials[tutorial],
    onGuideSeen() { if (key === renderKey) store.markTutorial(tutorial); },
    onStatus(message) { if (key === renderKey) hint.textContent = message; },
    onSave(snapshot, fragments) {
      if (key === renderKey) store.savePlay(kind, snapshot, fragments, run);
    },
    onComplete() {
      if (key !== renderKey || field.querySelector('.completion')) return;
      hint.hidden = true;
      const card = document.createElement('section');
      card.className = 'completion';
      card.setAttribute('role','status');
      card.innerHTML = `<p>${activity.complete}</p><div><button type="button">戻る</button><button class="primary" type="button">もう一度</button></div>`;
      const [back, replay] = card.querySelectorAll('button');
      back.onclick = () => closeScreen(kind);
      replay.onclick = () => startActivityRun(activity, true);
      field.append(card);
    }
  }).then(instance => {
    if (key !== renderKey || abort.signal.aborted) instance?.destroy();
    else {
      controller = instance;
      if (resetOpen) controller?.pause();
    }
  }).catch(error => {
    if (key !== renderKey || abort.signal.aborted) return;
    console.error(error);
    hint.hidden = false;
    hint.classList.add('load-failed');
    hint.textContent = '画像を読み込めませんでした。';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'もう一度読み込む';
    retry.onclick = () => go('play-' + kind, true);
    hint.append(retry);
  });
}
function drawer() {
  app.innerHTML = '<section class="drawer-shell"></section>';
  cleanup = mountDrawer(app.firstElementChild, {
    pieces: store.state.pieces, leftHanded:store.state.leftHanded,
    onUpdate(next, opts) { if (opts?.clearAll) store.clearPieces(); else store.setPieces(next); },
    onBack() { closeScreen('home'); }
  });
}
function show(requested) {
  if (route === 'stages') stageScroll = window.scrollY;
  cleanup(); cleanup = () => {}; renderKey++;
  const stage = STAGES.find(s => requested === 'play-' + s.id);
  const activity = activities.find(item => requested === item.kind || requested === 'play-' + item.kind);
  route = stage || activity ? requested : (Object.hasOwn(pageTitles, requested) ? requested : 'home');
  if (route === 'guide' && store.state.tutorials.scabFinger) { go('stages', true); return; }
  if ((stage || route === 'stages') && !store.state.tutorials.scabFinger) { go('guide', true); return; }
  document.title = route === 'home' ? 'JOKYO' : (stage?.name || activity?.name || pageTitles[route]) + ' · JOKYO';
  window.scrollTo(0,0);
  if (stage) play(stage, false);
  else if (activity && route === activity.kind) activityMenu(activity);
  else if (activity) playActivity(activity);
  else if (route === 'guide') play(STAGES[0], true);
  else if (route === 'stages') stages();
  else if (route === 'settings') settings();
  else if (route === 'drawer') drawer();
  else home();
}
let offlineWarned = false;
function prepareOffline() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js', {scope:'./'}).then(reg => {
    const watch = worker => worker?.addEventListener('statechange', () => {
      if (worker.state === 'redundant' && !reg.active && !offlineWarned) {
        offlineWarned = true;
        announce('オフラインの準備を完了できませんでした。オンラインで開き直してください。');
      }
    });
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    // Once ready, every stage is available from the installed app.
    return navigator.serviceWorker.ready.then(() => {
      try {
        if (!localStorage.getItem('jokyo-offline-ready')) {
          localStorage.setItem('jokyo-offline-ready','1');
          announce('オフラインで遊べる準備ができました。', 2700);
        }
      } catch {}
    });
  }).catch(() => announce('オフラインの準備を完了できませんでした。'));
}
try {
  store = await openStore({
    onError() { announce('この端末に保存できませんでした。空き容量をご確認ください。',8000); },
    onConflict() {
      announce('別の画面で進行が更新されました。最新の状態を読み込みます。');
      location.reload();
    }
  });
  show(location.hash.slice(1) || 'home');
  window.addEventListener('popstate', () => show(location.hash.slice(1) || 'home'));
  prepareOffline();
} catch (err) {
  console.error(err);
  app.innerHTML='<section class="home"><h1 class="brand">JOKYO</h1><p>ゲームを開けませんでした。</p><button class="storage-entry" type="button">もう一度開く</button></section>';
  app.querySelector('button').onclick=()=>location.reload();
}
