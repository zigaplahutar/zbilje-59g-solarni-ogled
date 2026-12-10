const $ = id => document.getElementById(id);
const $$ = selector => [...document.querySelectorAll(selector)];
const number = (value, digits = 1) => new Intl.NumberFormat('sl-SI', {maximumFractionDigits: digits, minimumFractionDigits: digits}).format(value);
const mobile = matchMedia('(max-width:760px)');
const layerState = {panels:true, dimensions:false, points:false, context:true};
let initialized = false, activeSite = {}, playing = false, touring = false, toastTimer;

function command(command, value) {
  document.dispatchEvent(new CustomEvent('view-command', {detail:{command, value}}));
}
function setText(id, value) {const node = $(id); if (node) node.textContent = value;}
function timeText(minutes) {return `${String(Math.floor(minutes / 60)).padStart(2,'0')}:${String(Math.round(minutes % 60)).padStart(2,'0')}`;}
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
    ['Površina tlorisa po GURS',['footprintAreaM2','footprint_area_m2','building_footprint_m2'],'m²',1],
    ['Glavni del hiše · dolžina',['buildingLengthM','building_length_m','length_m'],'m',2],
    ['Glavni del hiše · širina',['buildingWidthM','building_width_m','width_m'],'m',2],
    ['Višina slemena nad referenčnim terenom',['ridgeHeightM','ridge_height_m','ridge_height_agl_m'],'m',2],
    ['Višina kapa nad referenčnim terenom',['eaveHeightM','eave_height_m','eave_height_agl_m'],'m',2],
    ['Naklon glavnih strešin',['roofSlopeDeg','roof_slope_deg','roof_tilt_deg','main_slopes_deg'],'°',1]
  ];
  const cards = [];
  for (const [label,keys,unit,digits] of specs) {
    const raw = pick(metrics,keys), value = Array.isArray(raw) ? raw.filter(Number.isFinite) : numericValue(raw);
    if (value !== undefined && (!Array.isArray(value) || value.length)) cards.push(measurementCard(label,value,unit,digits));
  }
  if (cards.length) box.replaceChildren(...cards);
  const pointCount = numericValue(pick(metrics,['pointCount','point_count','roof_point_count','roof_points']));
  const rmse = numericValue(pick(metrics,['rmseM','rmse_m','roof_rmse_m','plane_rmse_m']));
  const captureDate = pick(metrics,['captureDate','capture_date','lidar_capture_date']) ?? site.captureDate;
  const quality = $('measurement-quality');quality.replaceChildren();
  if (pointCount !== undefined || rmse !== undefined || captureDate) {
    quality.hidden=false;
    const heading=document.createElement('strong');heading.textContent='Podlaga za rekonstrukcijo';quality.append(heading);
    if(pointCount !== undefined){const p=document.createElement('p');p.textContent=`${number(pointCount,0)} LiDAR točk v analiziranem naboru.`;quality.append(p);}
    if(rmse !== undefined){const p=document.createElement('p');p.textContent=`RMSE prileganja ravnin: ${number(rmse*100,1)} cm.`;quality.append(p);}
    if(captureDate){const p=document.createElement('p');p.textContent=`Zajem podatkov: ${String(captureDate)}.`;quality.append(p);}
    const note=document.createElement('small');note.textContent='RMSE opisuje prileganje ravnine točkam, ne absolutne natančnosti vseh strešnih robov.';quality.append(note);
  }
  const facets=site.roofFacets ?? site.roof_facets ?? metrics.facets;
  if(Array.isArray(facets)&&facets.length){
    const rows=[];
    for(const facet of facets){
      const slope=numericValue(pick(facet,['slopeDeg','slope_deg','slope_degrees','tilt_deg']));
      const area=numericValue(pick(facet,['areaM2','area_m2','surface_area_m2']));
      const azimuth=numericValue(pick(facet,['azimuthDeg','azimuth_deg','azimuth_degrees']));
      if(slope===undefined&&area===undefined)continue;
      const row=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('span');row.className='facet-row';
      title.textContent=String(facet.label ?? facet.name ?? facet.id ?? 'Strešina');
      detail.textContent=[area!==undefined?`${number(area,1)} m²`:null,slope!==undefined?`naklon ${number(slope,1)}°`:null,azimuth!==undefined?`azimut ${number(azimuth,0)}°`:null].filter(Boolean).join(' · ');
      row.append(title,detail);rows.push(row);
    }
    if(rows.length){$('roof-facet-list').replaceChildren(...rows);$('roof-facets').hidden=false;}
  }
  if(site.measurementNote || site.measurement_note) setText('measurement-note',site.measurementNote || site.measurement_note);
}
function renderSources(site) {
  const sources=site.sources;
  if(!Array.isArray(sources))return;
  const rows=[];
  for(const [index,source] of sources.entries()){
    if(!source || typeof source!=='object' || !(source.title || source.name))continue;
    const row=document.createElement('div'),num=document.createElement('span'),content=document.createElement('div'),title=document.createElement('h3');
    row.className='source-card';num.className='source-index';num.textContent=String(index+1).padStart(2,'0');title.textContent=String(source.title||source.name);content.append(title);
    if(source.detail || source.description){const small=document.createElement('small');small.textContent=String(source.detail||source.description);content.append(small);}
    if(source.url){try{const url=new URL(source.url,location.href);if(url.protocol==='https:' || url.origin===location.origin){const a=document.createElement('a');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Odpri vir ↗';content.append(a);}}catch{}}
    row.append(num,content);rows.push(row);
  }
  $('additional-sources').replaceChildren(...rows);
}
function showSelection(selection) {
  const box=$('selection-card');
  if(!selection){box.hidden=true;return;}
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
  renderMeasurements(site);renderSources(site);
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
  const dialog=$('methodology-dialog');
  $$('.methodology-open').forEach(button=>button.addEventListener('click',()=>{setPlay(false);setTour(false);dialog.showModal();}));
  $('methodology-close').addEventListener('click',()=>dialog.close());
  $('methodology-done').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();}});
  window.addEventListener('keydown',event=>{if(event.key==='Escape'){setPlay(false);setTour(false);showSelection(null);if(mobile.matches&&!dialog.open)setPanel(false);}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){setPlay(false);setTour(false);}});
  document.addEventListener('view-ready',event=>{
    const detail=event.detail||{};
    activeSite={...activeSite,...detail,metrics:{...(activeSite.metrics||{}),...(detail.metrics||{})}};
    renderMeasurements(activeSite);renderSources(activeSite);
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
