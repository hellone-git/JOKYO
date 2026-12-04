import { STAGES } from './stages.js';
import { mountPlay } from './play.js';
import { mountDrawer } from './drawer.js';
import { openStore } from './storage.js';
import { startActivity } from './activity-play.js';
import { ACTIVITY_STAGES } from './activity-stages.js';

const activities = [
  {kind:'ear', name:'耳垢', method:'右手の親指と人差し指', instruction:'画面下のバーで耳の外側から奥へ進みます。右手の親指と人差し指で耳垢をつまみ、壁から離す向きに引いてください。', complete:'耳垢を取り終えました'},
  {kind:'nail', name:'爪の間のゴミ', method:'右手の親指と人差し指', instruction:'足の親指の爪先から少し出ているゴミを右手の親指と人差し指でつまみ、爪の外へ引き出します。', complete:'爪の間のゴミが取れました'},
  {kind:'hair', name:'生えかけの毛', method:'右手の親指と人差し指', instruction:'右手の親指と人差し指で短い毛を一本ずつつまみ、生えている向きに引き抜きます。', complete:'毛をすべて抜きました'},
  {kind:'pimple', name:'白ニキビ', method:'指', instruction:'画面の好きな位置に2本指を置き、画面の指先で白ニキビを左右から押します。芯が根元まで出ると自動で取れます。硬い芯は、指をゆるめて押し直してください。', complete:'白い芯を取り終えました'}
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
    <label class="hand-setting">左利きモード（道具・引き出し）<input type="checkbox" id="left-hand"></label></section>`;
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
const stageKey = (kind, stage) => stage ? kind + '-' + stage.id : kind;
const stageNumber = id => String(id).padStart(2, '0');

function openActivityStage(kind, stage, replace = false, fresh = false) {
  const id = stageKey(kind, stage);
  if (fresh || store.state.plays[id]?.done) {
    cleanup(); cleanup = () => {};
    store.startStage(id);
  }
  go('play-' + id, replace);
}

function activityMenu(activity) {
  const {kind, name, instruction} = activity;
  const levels = ACTIVITY_STAGES[kind];
  const unfinished = id => store.state.runs[id] && !store.state.plays[id]?.done;
  const resumable = [kind, ...levels.map(stage => stageKey(kind, stage))].filter(unfinished);
  const last = store.state.lastActivity[kind];
  const resume = resumable.includes(last) ? last : resumable[0];
  function label(id) {
    const stage = levels.find(item => stageKey(kind, item) === id);
    return stage ? stageNumber(stage.id) + '　' + stage.name : '以前のプレイ';
  }
  app.innerHTML = `<section class="subshell"><header class="stage-header">
    <div class="bar"><button type="button" id="back">戻る</button><span class="context">${name}</span></div>
    <h1>ステージ選択</h1></header><p class="stage-instruction">${instruction}</p>
    ${resume ? `<div class="stage-resume"><button class="resume" type="button">続きから</button><span>${label(resume)}</span></div>` : ''}
    ${unfinished(kind) && resume !== kind ? '<button type="button" class="legacy-resume">以前のプレイを再開</button>' : ''}
    <div class="stage-grid">${levels.map(stage => {
      const id = stageKey(kind, stage);
      const state = store.state.plays[id]?.done ? 'クリア' : unfinished(id) ? '途中' : '';
      return `<button class="stage-card" data-level="${stage.id}" type="button">
        <img src="${stage.thumb || stage.image}" alt="" width="220" height="194" loading="lazy">
        <span><small>${stageNumber(stage.id)}</small><strong>${stage.name}</strong></span>
        ${state ? `<em class="level-state">${state}</em>` : ''}</button>`;
    }).join('')}</div></section>`;
  app.querySelector('#back').onclick = () => closeScreen('home');
  app.querySelector('.resume')?.addEventListener('click', () => go('play-' + resume));
  app.querySelector('.legacy-resume')?.addEventListener('click', () => go('play-' + kind));
  for (const button of app.querySelectorAll('[data-level]')) {
    button.onclick = () => openActivityStage(kind, levels.find(stage => stage.id === Number(button.dataset.level)));
  }
}

function playActivity(activity, stage) {
  const {kind, name} = activity;
  const id = stageKey(kind, stage);
  const key = renderKey;
  const run = store.resumeStage(id) || store.startStage(id);
  const saved = store.state.plays[id];
  const tutorial = (kind === 'pimple' ? 'tools-v29-' : 'tools-v30-') + kind;
  const abort = new AbortController();
  let controller, resetOpen = false;
  app.innerHTML = `<section class="play-shell"><header class="play-bar">
    <button id="back" type="button">戻る</button><h1>${stage ? stageNumber(stage.id) + '　' : ''}${name}</h1><button id="reset" type="button">リセット</button></header>
    <div class="play-field"><canvas aria-label="${name}を${activity.method}で取る"></canvas>
    ${kind === 'pimple' && stage ? '<button id="overview" class="face-overview" type="button" hidden>顔全体</button>' : ''}
    <p class="guide-hint activity-hint" role="status">読み込み中…</p></div>
    ${kind==='ear'?'<div class="ear-depth"><span>外側</span><div class="ear-depth-track"><input id="ear-depth" type="range" min="0" max="100" step="1" value="0" aria-label="耳の奥行き" aria-describedby="ear-marks-help" disabled><div class="ear-depth-marks" aria-hidden="true"></div></div><span>奥</span><span class="ear-sr" id="ear-marks-help">目印は耳垢が残っている深さです。</span></div>':''}</section>`;
  const field = app.querySelector('.play-field'), hint = field.querySelector('.activity-hint');
  const overview = field.querySelector('#overview');
  const depth=app.querySelector('#ear-depth'),ticks=app.querySelector('.ear-depth-marks');
  if(depth)depth.oninput=()=>controller?.setDepth(Number(depth.value)/100);
  if (overview) overview.onclick = () => controller?.backToOverview();
  app.querySelector('#back').onclick = () => closeScreen(kind);
  app.querySelector('#reset').onclick = () => {
    resetOpen = true;
    controller?.pause();
    confirmReset('このステージをリセットしますか？', () => openActivityStage(kind, stage, true, true), () => {
      resetOpen = false;
      controller?.resume();
    });
  };
  cleanup = () => {
    controller?.destroy();
    abort.abort();
  };
  startActivity({
    kind, stage, saved, leftHanded:store.state.leftHanded, canvas:field.querySelector('canvas'), signal:abort.signal,
    showGuide:!store.state.tutorials[tutorial],
    onGuideSeen() { if (key === renderKey) store.markTutorial(tutorial); },
    onViewChange(view) { if (overview && key === renderKey) overview.hidden = view !== 'detail'; },
    onDepthChange(value,remaining) {
      if(key!==renderKey||!depth)return;
      depth.value=String(Math.round(value*100));
      const region=value<.30?'外耳':value<.68?'耳の入口':'外耳道の奥';
      depth.setAttribute('aria-valuetext',region+'、'+depth.value+'パーセント');
      const depths=[...new Set(remaining.map(at=>Math.round(at*100)))].sort((a,b)=>a-b);
      if(ticks.dataset.positions!==depths.join(',')){
        ticks.dataset.positions=depths.join(',');
        ticks.replaceChildren(...depths.map(at=>{
          const mark=document.createElement('i');mark.style.left=at+'%';return mark;
        }));
      }
    },
    onStatus(message) { if (key === renderKey) hint.textContent = message; },
    onSave(snapshot, fragments) {
      if (key === renderKey) store.savePlay(id, snapshot, fragments, run);
    },
    onComplete() {
      if (key !== renderKey || field.querySelector('.completion')) return;
      hint.hidden = true;
      if (overview) overview.hidden = true;
      if(depth)depth.disabled=true;
      const card = document.createElement('section');
      card.className = 'completion';
      card.setAttribute('role','status');
      const levels = ACTIVITY_STAGES[kind];
      const next = stage ? levels[levels.indexOf(stage) + 1] : levels[0];
      card.innerHTML = `<p>${activity.complete}</p><div><button type="button">ステージ選択</button>
        <button class="primary" type="button">${next ? '次のステージ' : 'もう一度'}</button></div>`;
      const [back, advance] = card.querySelectorAll('button');
      back.onclick = () => closeScreen(kind);
      advance.onclick = () => openActivityStage(kind, next || stage, true);
      field.append(card);
    }
  }).then(instance => {
    if (key !== renderKey || abort.signal.aborted) instance?.destroy();
    else {
      controller = instance;
      if(depth&&!field.querySelector('.completion'))depth.disabled=false;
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
    retry.onclick = () => go('play-' + id, true);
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
  const playRoute = /^play-(ear|nail|hair|pimple)(?:-(10|[1-9]))?$/.exec(requested);
  const activity = activities.find(item => item.kind === (playRoute?.[1] || requested));
  const level = playRoute?.[2] ? ACTIVITY_STAGES[activity.kind].find(item => item.id === Number(playRoute[2])) : null;
  if (playRoute && !level && (!store.state.runs[activity.kind] || store.state.plays[activity.kind]?.done)) {
    go(activity.kind, true);
    return;
  }
  route = stage || activity ? requested : (Object.hasOwn(pageTitles, requested) ? requested : 'home');
  if (route === 'guide' && store.state.tutorials.scabFinger) { go('stages', true); return; }
  if ((stage || route === 'stages') && !store.state.tutorials.scabFinger) { go('guide', true); return; }
  document.title = route === 'home' ? 'JOKYO' : (stage?.name || activity?.name || pageTitles[route]) + ' · JOKYO';
  window.scrollTo(0,0);
  if (stage) play(stage, false);
  else if (activity && route === activity.kind) activityMenu(activity);
  else if (activity) playActivity(activity, level);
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
