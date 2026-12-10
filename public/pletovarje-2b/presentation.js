const $ = id => document.getElementById(id);
const $$ = selector => [...document.querySelectorAll(selector)];
const number = (value, digits = 1) => new Intl.NumberFormat('sl-SI', {maximumFractionDigits: digits, minimumFractionDigits: digits}).format(value);
const mobile = matchMedia('(max-width:760px)');
const layerState = {panels:true, dimensions:true, facets:true, context:true};
let initialized = false, activeSite = {}, playing = false, touring = false, toastTimer;

function command(command, value) {
  document.dispatchEvent(new CustomEvent('view-command', {detail:{command, value}}));
}
function setText(id, value) {const node = $(id); if (node) node.textContent = value;}
function timeText(minutes) {const t=Math.round(minutes);return `${String(Math.floor(t / 60)).padStart(2,'0')}:${String(t % 60).padStart(2,'0')}`;}
function timezoneLabel(date) {
  try {
    const text = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Ljubljana',timeZoneName:'shortOffset'}).format(new Date(`${date}T12:00:00Z`));
    return text.includes('GMT+2') ? 'CEST' : 'CET';
  } catch {return 'CET';}
}
function updateSunUI(minutes = Number($('sun-time').value)) {
  const date = $('sun-date').value, zone = timezoneLabel(date);
  setText('sun-clock', timeText(minutes));
  $('sun-clock').dateTime = `${date}T${timeText(minutes)}`;
  setText('time-zone', zone);
  const slider = $('sun-time');
  slider.value = minutes;
  slider.style.setProperty('--p', `${100 * (minutes - Number(slider.min)) / (Number(slider.max) - Number(slider.min))}%`);
  slider.setAttribute('aria-valuetext', `${timeText(minutes)} ${zone}`);
  $$('[data-date]').forEach(button => button.setAttribute('aria-pressed', String(date.endsWith(button.dataset.date))));
}
function setPlay(value, emit = true) {
  playing = Boolean(value);
  $('sun-play').setAttribute('aria-pressed', String(playing));
  $('sun-play').setAttribute('aria-label', playing ? 'Ustavi potek dneva' : 'Predvajaj potek dneva');
  $('sun-play').querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  if (emit) command('play', playing);
}
function setTour(value, emit = true) {
  touring = Boolean(value);
  $('tour-button').setAttribute('aria-pressed', String(touring));
  $('tour-button').setAttribute('aria-label', touring ? 'Ustavi voden pogled s kamero' : 'Začni voden pogled s kamero');
  $('tour-button').title = touring ? 'Ustavi ogled' : 'Voden pogled s kamero';
  if (emit) command('tour', touring);
}
function setLayer(name, enabled, emit = true) {
  if (!(name in layerState)) return;
  layerState[name] = Boolean(enabled);
  $$(`[data-layer="${name}"], [data-layer-shortcut="${name}"]`).forEach(button => button.setAttribute('aria-pressed', String(layerState[name])));
  if(name==='dimensions') for(const button of $$('[data-layer-shortcut=dimensions]')) { const svg=button.querySelector('svg');button.replaceChildren(svg,document.createTextNode(layerState[name]?'Skrij mere na objektu':'Prikaži mere na objektu')); }
  if (emit) command('layer', {name, enabled:layerState[name]});
}
function setPanel(open) {
  if (mobile.matches) {
    document.body.classList.remove('panel-hidden');
    $('project-panel').dataset.collapsed = String(!open);
  } else {
    document.body.classList.toggle('panel-hidden', !open);
    $('project-panel').dataset.collapsed = 'false';
  }
  $('sheet-toggle').setAttribute('aria-expanded', String(open));
  $('panel-toggle').setAttribute('aria-expanded', String(open));
  $('panel-toggle').setAttribute('aria-label', open ? 'Skrij podatke o projektu' : 'Prikaži podatke o projektu');
  $('panel-body').inert = !open;
}
function selectTab(tab, focus = false) {
  if (!tab) return;
  $$('.panel-tabs [role="tab"]').forEach(button => {
    const active = button === tab;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    $(button.getAttribute('aria-controls')).hidden = !active;
  });
  document.querySelector('.panel-scroll').scrollTop = 0;
  if (focus) tab.focus();
}
function pick(object, keys) {for (const key of keys) if (object?.[key] !== undefined && object[key] !== null) return object[key];}
function numericValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'object' && value) return numericValue(value.value ?? value.value_m ?? value.value_m2);
  return undefined;
}
function measurementCard(label, value, unit, digits) {
  const item = document.createElement('div'), strong = document.createElement('strong'), caption = document.createElement('span');
  strong.textContent = Array.isArray(value) ? value.filter(Number.isFinite).map(v => number(v,digits)).join(' / ') : number(value,digits);
  if (unit) {const small = document.createElement('small');small.textContent = unit;strong.append(small);}
  caption.textContent = label;item.append(strong,caption);return item;
}
function renderMeasurements(site) {
  const metrics = site.metrics || {}, box = $('measurement-metrics');
  const specs = [
    ['Površina rekonstruirane strehe',['roofAreaM2','roof_area_m2','roof_surface_m2','total_roof_area_m2'],'m²',1],
    ['Vodoravna projekcija strehe',['projectedAreaM2'],'m²',1],
    ['Površina tlorisa objekta',['footprintAreaM2','footprint_area_m2','building_footprint_m2'],'m²',1],
    ['Glavno sleme',['mainRidgeLengthM'],'m',2],
    ['Prečno sleme',['crossRidgeLengthM'],'m',2],
    ['Kapni rob',['eaveLengthM'],'m',2],
    ['Dolžina po strešini',['slopeLengthM'],'m',2],
    ['Višina do slemena na izbrani točki',['localRidgeHeightM'],'m',2],
    ['Naklon glavnih strešin',['roofSlopeDeg','roof_slope_deg','roof_tilt_deg','main_slopes_deg'],'°',1]
  ];
  const cards = [];
  for (const [label,keys,unit,digits] of specs) {
    const raw = pick(metrics,keys), value = Array.isArray(raw) ? raw.filter(Number.isFinite) : numericValue(raw);
    if (value !== undefined && (!Array.isArray(value) || value.length)) cards.push(measurementCard(label,value,unit,digits));
  }
  if (cards.length) box.replaceChildren(...cards);
}
function renderPV(site) {
  const pv=site.pv;if(!pv)return;
  const metric=(id,value,unit)=>{const el=$(id);if(!el)return;const small=document.createElement(id==='pv-power'?'span':'small');small.textContent=unit;el.replaceChildren(document.createTextNode(number(value,id==='pv-power'||id==='project-pv-power'?2:0)+' '),small);};
  metric('pv-power',pv.powerKWp,'kWp');metric('project-pv-power',pv.powerKWp,'kWp');metric('pv-module',pv.modulePowerW,'W');
  setText('pv-count',pv.count+' fotonapetostnih modulov');setText('sheet-pv',number(pv.powerKWp,2)+' kWp · '+pv.count+' modulov');setText('header-pv',number(pv.powerKWp,2)+' kWp');
  setText('pv-s01',pv.counts.S01+' modulov');setText('pv-s04',pv.counts.S04+' modulov');
  $('pv-yield-block').hidden=!Number.isFinite(pv.annualKWh);
  if(Number.isFinite(pv.annualKWh))metric('pv-yield',Math.round(pv.annualKWh/10)*10,'kWh/leto');
}
function renderFacets(site){
  const box=$('project-facets');if(!box)return;
  const facets=site.geometry?.facets||[];
  const items=facets.map(f=>{
    const button=document.createElement('button');button.type='button';button.className='facet-card';button.dataset.facet=f.id;button.setAttribute('aria-pressed','false');
    const head=document.createElement('div');head.className='facet-card-head';
    const id=document.createElement('strong');id.textContent=f.id;
    const area=document.createElement('strong');area.textContent=number(f.areaM2,2)+' m²';
    head.append(id,area);button.append(head);
    const list=document.createElement('div');list.className='facet-card-data';
    for(const [label,value] of [['Naklon',number(f.slopeDeg,1)+'°'],['Azimut',number(f.azimuthDeg,1)+'°'],['Višina (ref.)',number(f.eaveM,2)+'–'+number(f.ridgeM,2)+' m']]){
      const cell=document.createElement('span'),caption=document.createElement('small'),strong=document.createElement('b');
      caption.textContent=label;strong.textContent=value;cell.append(caption,strong);list.append(cell);
    }
    button.append(list);
    if(f.review){const note=document.createElement('small');note.className='facet-review';note.textContent='Za pregled';button.append(note);}
    button.addEventListener('click',()=>command('facet',f.id));return button;
  });
  box.replaceChildren(...items);
}
function highlightFacetCard(id){
  $$('.facet-card').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.facet===id)));
}
function showSelection(selection) {
  const box=$('selection-card');
  if(!selection){box.hidden=true;return;}
  if(selection.facetId && !mobile.matches && !document.body.classList.contains('panel-hidden')){box.hidden=true;return;}
  box.replaceChildren();
  const title=document.createElement('strong');title.textContent=typeof selection==='string'?selection:String(selection.title??selection.label??selection.name??'Izbrani element');box.append(title);
  if(typeof selection==='object'){
    const text=selection.detail??selection.description??selection.value;
    if(text!==undefined){const p=document.createElement('p');p.textContent=String(text);box.append(p);}
    if(Array.isArray(selection.metrics)&&selection.metrics.length){
      const list=document.createElement('dl');list.className='selection-metrics';
      for(const metric of selection.metrics){
        if(!metric||metric.value===undefined||metric.value===null)continue;
        const row=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');
        label.textContent=String(metric.label??'Podatek');value.textContent=String(metric.value);
        row.append(label,value);list.append(row);
      }
      if(list.children.length)box.append(list);
    }
  }
  box.hidden=false;
}
function toast(message){clearTimeout(toastTimer);setText('toast',message);$('toast').hidden=false;toastTimer=setTimeout(()=>{$('toast').hidden=true;},4200);}

/** Initialize once with the same project data used by the 3D scene. */
export function initPresentation(site = {}) {
  activeSite=site;
  renderMeasurements(site);renderPV(site);renderFacets(site);
  if(initialized)return;
  initialized=true;
  setPanel(!mobile.matches);
  mobile.addEventListener('change',()=>setPanel(!mobile.matches));
  $('panel-toggle').addEventListener('click',()=>setPanel(document.body.classList.contains('panel-hidden')));
  $('panel-close').addEventListener('click',()=>setPanel(false));
  $('sheet-toggle').addEventListener('click',()=>setPanel($('project-panel').dataset.collapsed==='true'));
  $('energy-summary').addEventListener('click',()=>selectTab($('tab-energy'),true));
  const tabs=$$('.panel-tabs [role="tab"]');
  for(const [index,tab] of tabs.entries()){
    tab.addEventListener('click',()=>selectTab(tab));
    tab.addEventListener('keydown',event=>{
      let next;
      if(event.key==='ArrowRight')next=(index+1)%tabs.length;
      else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;
      else if(event.key==='Home')next=0;
      else if(event.key==='End')next=tabs.length-1;
      if(next!==undefined){event.preventDefault();selectTab(tabs[next],true);}
    });
  }
  $$('[data-view]').forEach(button=>button.addEventListener('click',()=>{
    setTour(false);
    $$('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    command('view',button.dataset.view);
  }));
  $$('[data-layer]').forEach(button=>button.addEventListener('click',()=>setLayer(button.dataset.layer,!layerState[button.dataset.layer])));
  $$('[data-layer-shortcut]').forEach(button=>button.addEventListener('click',()=>{
    const name=button.dataset.layerShortcut;setLayer(name,!layerState[name]);
    if(mobile.matches)setPanel(false);
  }));
  for(const [name,value] of Object.entries(layerState))setLayer(name,value,false);
  const sendSun=()=>{setPlay(false);updateSunUI();command('sun',{date:$('sun-date').value,minutes:Number($('sun-time').value)});};
  $('sun-date').addEventListener('change',()=>{if($('sun-date').validity.valid&&$('sun-date').value)sendSun();});
  $('sun-time').addEventListener('input',sendSun);
  $$('[data-date]').forEach(button=>button.addEventListener('click',()=>{$('sun-date').value=`${($('sun-date').value||'2026-06-21').slice(0,4)}-${button.dataset.date}`;sendSun();}));
  $('sun-play').addEventListener('click',()=>setPlay(!playing));
  $('tour-button').addEventListener('click',()=>{setTour(!touring);if(touring&&mobile.matches)setPanel(false);});
  $('fullscreen-button').addEventListener('click',()=>command('fullscreen'));
  $('screenshot-button').addEventListener('click',()=>command('screenshot'));
  document.addEventListener('fullscreenchange',()=>{
    const active=Boolean(document.fullscreenElement);
    $('fullscreen-button').setAttribute('aria-pressed',String(active));
    $('fullscreen-button').setAttribute('aria-label',active?'Zapri celozaslonski prikaz':'Celozaslonski prikaz');
  });
  window.addEventListener('keydown',event=>{if(event.key==='Escape'){setPlay(false);setTour(false);showSelection(null);command('facet',null);if(mobile.matches)setPanel(false);}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){setPlay(false);setTour(false);}});
  document.addEventListener('view-ready',event=>{
    const detail=event.detail||{};
    activeSite={...activeSite,...detail,metrics:{...(activeSite.metrics||{}),...(detail.metrics||{})}};
    renderMeasurements(activeSite);renderPV(activeSite);
    $('loading').hidden=true;document.body.classList.add('view-ready');
    command('sun',{date:$('sun-date').value,minutes:Number($('sun-time').value)});
  });
  document.addEventListener('view-state',event=>{
    const state=event.detail||{};
    if(Number.isFinite(state.sunAltitude)&&Number.isFinite(state.sunAzimuth))setText('sun-position',`Višina ${number(state.sunAltitude,0)}° · azimut ${number(state.sunAzimuth,0)}°`);
    if(Number.isFinite(state.minutes))updateSunUI(state.minutes);
    else if(state.timeLabel){const match=String(state.timeLabel).match(/(\d{1,2}):(\d{2})/);if(match)updateSunUI(Number(match[1])*60+Number(match[2]));}
    if(state.view)$$('[data-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.view===state.view)));
    if(state.layers)for(const[name,value]of Object.entries(state.layers))setLayer(name,value,false);
    if('selection'in state)showSelection(state.selection);
    if('facetId'in state){
      highlightFacetCard(state.facetId);
      if(state.facetId && state.focusFacet && !mobile.matches && !document.body.classList.contains('panel-hidden')){
        if($('tab-project').getAttribute('aria-selected')!=='true')selectTab($('tab-project'));
        document.querySelector('.facet-card[data-facet="'+state.facetId+'"]')?.scrollIntoView({block:'nearest',behavior:'smooth'});
      }
    }
    if('play'in state)setPlay(state.play,false);
    if('tour'in state)setTour(state.tour,false);
    if(state.loading){if(typeof state.loading==='string')setText('loadtext',state.loading);else if(typeof state.loading==='number'){$('load-progress').style.animation='none';$('load-progress').style.width=`${Math.max(0,Math.min(100,state.loading))}%`;}}
    if(state.error){$('loading').hidden=true;$('view-error').hidden=false;setText('error-message',String(state.error));}
    if(state.message)toast(String(state.message));
  });
  if(site.sun?.date)$('sun-date').value=site.sun.date;
  if(Number.isFinite(site.sun?.minutes))$('sun-time').value=site.sun.minutes;
  updateSunUI();
}
