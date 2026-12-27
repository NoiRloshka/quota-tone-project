let data=null,page=0,selectedChain=null,markedAccounts=new Set();const $=s=>document.querySelector(s);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n)+' ₸';
function navigate(id){document.querySelectorAll('.view,.nav').forEach(x=>x.classList.remove('active'));$('#'+id).classList.add('active');document.querySelector(`.nav[data-view="${id}"]`).classList.add('active');$('#breadcrumb').textContent={overview:'Обзор',routes:'Маршруты',transactions:'Транзакции',network:'Связи счетов',crypto:'Криптосвязи',quality:'Качество',method:'Как это работает'}[id];stopReplay();if(data&&id==='overview')showRoute(activeCase);if(data&&id==='routes'){renderCase();showRoute(activeCase)};if(id==='network') drawGraph();window.scrollTo(0,0)}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view));document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>navigate(b.dataset.go));
function renderRows(){if(!data)return;let term=$('#search').value.toLowerCase();let f=$('#filter').value;let rows=data.rows.filter(r=>[r.transaction_id,r.sender_account,r.receiver_account,r.timestamp].some(x=>x.toLowerCase().includes(term))&&(f==='all'||(f==='high'?r.risk_score>=70:f==='medium'?r.risk_score>=40&&r.risk_score<70:r.risk_score<40))).sort((a,b)=>b.risk_score-a.risk_score);let pages=Math.max(1,Math.ceil(rows.length/25));page=Math.min(page,pages-1);$('#count').textContent=`Найдено: ${rows.length}`;$('#table-empty').style.display=rows.length?'none':'block';$('#table-empty').textContent='Ничего не найдено.';$('#rows').innerHTML=rows.slice(page*25,page*25+25).map(r=>`<tr data-id="${esc(r.transaction_id)}" tabindex="0"><td><b>${esc(r.transaction_id)}</b></td><td>${esc(r.sender_account)} → ${esc(r.receiver_account)}</td><td>${esc(r.timestamp)}</td><td>${money(r.amount)}</td><td><span class="pill ${r.risk_score>=70?'risk-high':r.risk_score>=40?'risk-medium':'risk-low'}">${r.risk_score} · ${esc(r.risk_level)}</span></td><td>${esc(r.reasons[0])}</td></tr>`).join('');$('#rows').querySelectorAll('tr').forEach(row=>{row.onclick=()=>inspect(row.dataset.id);row.onkeydown=e=>{if(e.key==='Enter')row.click()}});$('#pagination').innerHTML=`<button id="prev" ${page===0?'disabled':''}>←</button><span>${page+1} / ${pages}</span><button id="next" ${page>=pages-1?'disabled':''}>→</button>`;$('#prev').onclick=()=>{page--;renderRows()};$('#next').onclick=()=>{page++;renderRows()}}
$('#search').oninput=$('#filter').onchange=()=>{page=0;renderRows()};$('#download').onclick=()=>{if(!data){alert('Сначала загрузите данные.');return}let csv='transaction_id,risk_score\n'+data.rows.map(r=>`${'"'+r.transaction_id.replace(/"/g,'""')+'"'},${r.risk_score}`).join('\n')+'\n';const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
$('#account').onchange=()=>openAccount($('#account').value);$('#depth').onchange=drawGraph;
function drawGraph(){if(!data||!$('#account').value)return;$('#summary-result').textContent='';renderMarks();let center=$('#account').value, depth=Number($('#depth').value), visited=new Set([center]),frontier=new Set([center]);for(let i=0;i<depth;i++){let next=new Set();data.rows.forEach(r=>{if(frontier.has(r.sender_account))next.add(r.receiver_account);if(frontier.has(r.receiver_account))next.add(r.sender_account)});next.forEach(x=>visited.add(x));frontier=next}let all=[...visited], preferred=selectedChain&&selectedChain.accounts.includes(center)?selectedChain.accounts:[], nodes=[...new Set([center,...preferred,...all])].slice(0,35), set=new Set(nodes), edges=data.rows.filter(r=>set.has(r.sender_account)&&set.has(r.receiver_account)).sort((a,b)=>Number(!!(selectedChain&&selectedChain.transactions.includes(b.transaction_id)))-Number(!!(selectedChain&&selectedChain.transactions.includes(a.transaction_id)))).slice(0,100);let pos=Object.create(null);nodes.forEach((n,i)=>{let angle=2*Math.PI*(i-1)/Math.max(nodes.length-1,1);pos[n]=i===0?[425,270]:[425+300*Math.cos(angle),270+205*Math.sin(angle)]});let svg='<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="20" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="#a9a69d"/></marker></defs>';edges.forEach(e=>{let [x,y]=pos[e.sender_account], [x2,y2]=pos[e.receiver_account];let chosen=selectedChain&&selectedChain.transactions.includes(e.transaction_id);svg+=`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${chosen?'#c16a4d':'#aaa79d'}" stroke-width="${chosen?4:1}" stroke-opacity="${chosen?1:selectedChain?.transactions?.length?0.18:0.5}" marker-end="url(#arrow)"><title>${esc(e.transaction_id)} · ${money(e.amount)} · ${esc(e.timestamp)}</title></line>`});nodes.forEach(n=>{let [x,y]=pos[n],score=data.accounts[n].risk_score,color=score>=70?'#bf654f':score>=40?'#bd9658':'#7c9b86';svg+=`<g class="node" data-id="${esc(n)}" style="cursor:pointer"><circle cx="${x}" cy="${y}" r="${n===center?18:12}" fill="${color}"/><text x="${x}" y="${y+30}" fill="currentColor" text-anchor="middle" font-size="13">${esc(n)}</text></g>`});$('#graph').innerHTML=svg;$('#graph').querySelectorAll('.node').forEach(n=>n.onclick=()=>{openAccount(n.dataset.id)});if(selectedChain){
 const trail=document.createElement('div')
 trail.innerHTML=selectedChain.transactions.map(id=>`<button class="text-link" data-tx="${esc(id)}">${esc(id)}</button>`).join(' → ')
 $('#marked').append(trail)
}
$('#mark-account').textContent=markedAccounts.has(center)?'✓ Отмечено для проверки':'Отметить для проверки';let a=data.accounts[center],group=data.communities.find(g=>g.accounts.includes(center));$('#account-detail').innerHTML=`<h2>${esc(center)}</h2><p>${a.risk_level} риск · <b class="score">${a.risk_score} / 100</b></p><p>Входящих: ${a.incoming}<br>Исходящих: ${a.outgoing}<br>Группа ${group?.id} · ${group?.size} счетов</p><p>${esc(a.reasons[0])}</p><p>${markedAccounts.has(center)?'Отмечен для проверки':''}</p><p>${all.length>35?'Показаны 35 из '+all.length+' связанных счетов. ':''}${edges.length===100?'Показаны первые 100 переводов. ':''}Нажмите на узел для перехода к счёту.</p>`}
function relevant(){if(!data||!$('#account').value)throw Error('Сначала загрузите данные и выберите счёт.');let id=$('#account').value;return {id,account:data.accounts[id],session:context.session.filter(x=>x.sender_account===id||x.receiver_account===id).sort((a,b)=>b.risk_score-a.risk_score)}}
function save(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function csvCell(value){let s=String(value??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
$('#report').onclick=()=>{try{let {id,account,rows}=relevant();let lines=[['Счёт',id],['Оценка счёта',account.risk_score],['Примечание','Подсказка аналитику, не обвинение'],[],['transaction_id','timestamp','sender_account','receiver_account','amount','risk_score','reasons'],...rows.map(r=>[r.transaction_id,r.timestamp,r.sender_account,r.receiver_account,r.amount,r.risk_score,r.reasons.join('; ')])];save('account-report.csv','\ufeff'+lines.map(line=>line.map(csvCell).join(',')).join('\r\n'))}catch(e){alert(e.message)}};
$('#summary').onclick=()=>{try{let {id,account,rows}=relevant();let top=rows.slice(0,3);$('#summary-result').innerHTML=`<b>Локальная сводка</b><p>${esc(id)}: оценка ${account.risk_score}/100, входящих ${account.incoming}, исходящих ${account.outgoing}. ${top.map(r=>`${esc(r.transaction_id)} (${r.risk_score}/100): ${esc(r.reasons[0])}`).join('. ')}.</p><small>Подготовлено по правилам без языковой модели. Проверьте исходные операции.</small>`}catch(e){alert(e.message)}};
async function post(path,body){let r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),result=await r.json();if(!r.ok)throw Error(result.error);return result}
$('#ai-summary').onclick=async()=>{
 let context=data,chosen=$('#account').value
 try{
  relevant()
  if(!confirm('OpenAI получит суммы и рассчитанные признаки учебных операций, без ID счетов и исходного CSV. Продолжить?'))return
  $('#summary-result').textContent='Формируем черновик…'
  $('#ai-summary').disabled=true
  let result=await post('/assistant',{session:data.session,account:chosen,consent:true})
  if(context!==data||chosen!==$('#account').value)return
  const text=esc(result.text).replace(/\bE[0-9]+\b/g,id=>Object.prototype.hasOwnProperty.call(result.alias_map,id)?`<button class="text-link" data-tx="${esc(result.alias_map[id])}">${esc(result.alias_map[id])}</button>`:id)
  $('#summary-result').innerHTML=`<b>ИИ-черновик для аналитика</b><p>${text}</p><small>Проверьте выводы по указанным операциям. ИИ может ошибаться.</small>`
 }catch(e){if(context===data&&chosen===$('#account').value)$('#summary-result').textContent=e.message}
 finally{$('#ai-summary').disabled=false}
};
$('#crypto-file').onchange=async e=>{const initial=data;try{if(!data)throw Error('Сначала загрузите банковские операции.');if(!e.target.files[0])return;let context=data;let out=await post('/crypto',{csv:await e.target.files[0].text(),session:context.session});if(context!==data)return;let rows=out.rows;$('#crypto-result').classList.remove('empty');$('#crypto-result').innerHTML=`<p>Загружено связей: ${rows.length}. Тип и направление указаны в файле; это учебные данные.</p>${cryptoGraph(rows)}<div class="table-wrap"><table><thead><tr><th>Время</th><th>Откуда</th><th>Куда</th><th>Сумма</th></tr></thead><tbody>${rows.slice(0,100).map(r=>`<tr><td>${esc(r.timestamp)}</td><td>${esc(r.from_type)}: ${esc(r.from_id)}</td><td>${esc(r.to_type)}: ${esc(r.to_id)}</td><td>${esc(r.amount)} ${esc(r.asset)}</td></tr>`).join('')}</tbody></table></div>`}catch(err){if(initial===data)$('#crypto-result').textContent=err.message}finally{e.target.value=''}};
$('#labels-file').onchange=async e=>{const initial=data;try{if(!data)throw Error('Сначала загрузите операции.');if(!e.target.files[0])return;let context=data;let m=await post('/metrics',{csv:await e.target.files[0].text(),session:context.session});if(context!==data)return;const pct=x=>x===null?'не определён':(x*100).toFixed(1)+'%';$('#quality-result').classList.remove('empty');$('#quality-result').innerHTML=`<p>Метки: ${m.labeled} из ${m.total} операций. Порог риска: 70.</p><p>Точность (precision): <b>${pct(m.precision)}</b> · Полнота (recall): <b>${pct(m.recall)}</b> · F1: <b>${pct(m.f1)}</b></p><p>Верно отмечены: ${m.tp} · ложные тревоги: ${m.fp}<br>Пропущены: ${m.fn} · верно не отмечены: ${m.tn}</p><p>Метрики относятся только к предоставленной разметке; источник меток следует указать в отчёте.</p>`}catch(err){if(initial===data)$('#quality-result').textContent=err.message}finally{e.target.value=''}};

function cryptoGraph(rows){let keys=[...new Set(rows.flatMap(r=>[r.from_type+':'+r.from_id,r.to_type+':'+r.to_id]))].slice(0,20),pos=Object.create(null);keys.forEach((k,i)=>{let a=2*Math.PI*i/Math.max(keys.length,1);pos[k]=[400+300*Math.cos(a),200+150*Math.sin(a)]});let lines=rows.filter(r=>pos[r.from_type+':'+r.from_id]&&pos[r.to_type+':'+r.to_id]).slice(0,50).map(r=>{let a=pos[r.from_type+':'+r.from_id],b=pos[r.to_type+':'+r.to_id];return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#a8a69c" marker-end="url(#crypto-arrow)"><title>${esc(r.amount)} ${esc(r.asset)}</title></line>`}).join('');let nodes=keys.map(k=>{let [x,y]=pos[k],wallet=k.startsWith('wallet:');return `<circle cx="${x}" cy="${y}" r="12" fill="${wallet?'#c16a4d':'#7c9b86'}"/><text x="${x}" y="${y+28}" text-anchor="middle" fill="currentColor" font-size="13">${esc(k)}</text>`}).join('');return `<svg viewBox="0 0 800 400" role="img" aria-label="Граф учебных связей счетов и кошельков" style="width:100%"><defs><marker id="crypto-arrow" markerWidth="8" markerHeight="8" refX="20" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="#a8a69c"/></marker></defs>${lines}${nodes}</svg><p>Зелёный — счёт; терракотовый — кошелёк. Показаны до 20 узлов и 50 связей.</p>`}

function renderCommunities(){if(!data)return;let groups=data.communities;let box=$('#community-list');box.innerHTML=`<div class="chains-head"><div><h2>Сообщества счетов</h2><p>Группы по структуре переводов; принадлежность к группе не означает сговор</p></div><span>Групп: ${data.communities.length}</span></div><div class="chain-list">${groups.map(g=>`<button class="chain" data-node="${esc(g.accounts[0])}"><b>Группа ${g.id} · ${g.size} счетов</b><span>${esc(g.accounts.slice(0,3).join(', '))}${g.size>3?' …':''}</span></button>`).join('')}</div>`;box.querySelectorAll('[data-node]').forEach(b=>b.onclick=()=>{openAccount(b.dataset.node)})}

$('#mark-account').onclick=()=>{if(!data||!$('#account').value)return;const id=$('#account').value;if(markedAccounts.has(id))markedAccounts.delete(id);else markedAccounts.add(id);drawGraph();$('#mark-account').textContent=markedAccounts.has(id)?'✓ Отмечено для проверки':'Отметить для проверки'};

const paths={
 overview:'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
 routes:'M5 6a3 3 0 1 1 0 .1M8 6H16a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6H15M18 18a3 3 0 1 1 0 .1',
 transactions:'M3 7H21L16 2M21 17H3L8 22',
 network:'M9 5a3 3 0 1 1 0 .1M2 18a3 3 0 1 1 0 .1M16 18a3 3 0 1 1 0 .1M10 8L6 15M14 8L18 15M8 18H16',
 crypto:'M20 9V6H4V20H20V16M4 6L16 2V6M21 10H14V15H21Z',
 quality:'M3 3V21H22M8 16V12M13 16V5M18 16V9',
 method:'M2 5Q7 3 12 6Q17 3 22 5V20Q17 18 12 21Q7 18 2 20ZM12 6V21',
 moon:'M21 14A9 9 0 1 1 10 3A8 8 0 0 0 21 14Z',
 sun:'M7 12a5 5 0 1 1 0 .1M12 1V3M12 21V23M1 12H3M21 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4',
 up:'M12 16V3L7 8M12 3L17 8M3 14V21H21V14',
 play:'M6 3L20 12L6 21Z',pause:'M8 4V20M16 4V20'
}
function icon(key){
 return `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true"><path d="${paths[key]}"/></svg>`
}
document.querySelectorAll('.nav').forEach(el=>{
 el.querySelector('span')?.remove()
 el.insertAdjacentHTML('afterbegin',icon(el.dataset.view))
})
$('#up').innerHTML=icon('up')
function theme(dark){
 document.body.classList.toggle('dark',dark)
 $('#theme').innerHTML=icon(dark?'sun':'moon')
 $('#theme').title=dark?'Светлая тема':'Тёмная тема'
}
function savedTheme(){try{return localStorage.getItem('trace-theme')}catch{return null}}
theme((savedTheme()|| (matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))==='dark')
$('#theme').onclick=()=>{
 theme(!document.body.classList.contains('dark'))
 try{localStorage.setItem('trace-theme',document.body.classList.contains('dark')?'dark':'light')}catch{}
}
let timer=null,requestId=0,lookup=new Map()
function stopReplay(){
 clearInterval(timer)
 timer=null
 if($('#play')) $('#play').innerHTML=icon('play')+' Воспроизвести'
}
function openAccount(id,route=null){
 $('#detail').close()
 selectedChain=route
 $('#account').value=id
 navigate('network')
}
function renderMarks(){
 $('#marked').innerHTML=Array.from(markedAccounts,id=>`<button class="outline" data-acc="${esc(id)}">✓ ${esc(id)}</button>`).join('')
}
function inspect(id){
 stopReplay()
 const r=lookup.get(id),dlg=$('#detail');if(!r)return
 dlg.innerHTML=`<button class="outline close" aria-label="Закрыть">×</button><h2>${esc(id)}</h2>
 <p>${esc(r.timestamp)} · ${esc(r.channel)} · ${esc(r.city)}</p>
 <h1>${money(r.amount)}</h1>
 <button class="text-link" data-acc="${esc(r.sender_account)}">${esc(r.sender_account)}</button> →
 <button class="text-link" data-acc="${esc(r.receiver_account)}">${esc(r.receiver_account)}</button>
 <h2>${r.risk_level} риск · ${r.risk_score}/100</h2>
 ${r.signals.map(x=>`<div class="part"><span>${esc(x.reason)}${(x.evidence||[]).length?`<small class="evidence">${x.evidence.map(id=>`<button class="text-link" data-tx="${esc(id)}">${esc(id)}</button>`).join(' ')}</small>`:''}</span><b>+${x.points}</b></div>`).join('')||'Нет выраженных сигналов'}
 <p>${r.history_count<3?'Недостаточно истории для сравнения привычных сумм. ':''}Предыдущих операций отправителя: ${r.history_count}.</p>
 <details><summary>Что ещё проверить</summary><p>Уточните назначение платежа и связь между участниками. Возврат долга, оплата покупки или законный расчёт могут выглядеть похоже. Оценка сама по себе не доказывает нарушение.</p></details>
 <p>Сумма баллов ограничена 100. Процентиль необычности · ${r.ml_percentile}. Оценка служит подсказкой для проверки.</p>
 ${data.routes.map((c,i)=>c.transactions.includes(id)?`<button class="outline" data-route="${i}">${c.title} · ${c.transactions.length} перев. →</button>`:'').join('')}`
 dlg.querySelector('.close').onclick=()=>dlg.close()
 if(!dlg.open)dlg.showModal()
}
function showRoute(index){
 stopReplay()
 const c=data.routes[index],box=$('#featured'); if($('#routes').classList.contains('active'))$('#case-workspace').prepend(box);else $('#overview-insights').after(box)
 if(!c){box.innerHTML='<p>Совпадающих по сумме и времени переводов нет.</p>';return}
 const rows=c.transactions.map(id=>lookup.get(id)),max=rows.length
 box.innerHTML=`<div class="panel-heading"><div><h2>${c.title} · ${max} перев.</h2>
 <p>${esc(rows[0].timestamp.slice(0,10))} · ${Math.floor(c.seconds/60)} мин ${c.seconds%60} с · ${(100*c.amounts[max-1]/c.amounts[0]).toFixed(1)}% от начальной суммы</p></div>
 <button class="text-link" data-go="routes">Все маршруты (${data.routes.length}) →</button></div>
 <div class="track"><div class="rail">${c.accounts.map((id,i)=>`
 <button class="station" data-acc="${esc(id)}"><i></i>${esc(id)}<small>${i===0?'Начало':i===max?'Конец':'Посредник'}</small></button>
 ${i<max?`<button class="leg" data-tx="${esc(rows[i].transaction_id)}">${money(rows[i].amount)}<i></i><small>${rows[i].timestamp.slice(11)}</small></button>`:''}`).join('')}</div></div>
 <div class="controls"><button id="play" class="primary">${icon('play')} Воспроизвести</button>
 <input aria-label="Шаг маршрута" type="range" min="1" max="${max}" value="${max}" id="step"><button id="current" class="text-link"></button>
 <button id="map" class="outline">На графе →</button></div>
 <p class="hint">Совпадение сумм и времени не доказывает, что переведены те же деньги.</p>`
 const step=$('#step')
 function paint(n){
  step.value=n
  box.querySelectorAll('.leg').forEach((el,i)=>el.classList.toggle('future',i>=n))
  box.querySelectorAll('.station').forEach((el,i)=>{
   el.classList.toggle('future',i>n)
   el.classList.toggle('now',i===n)
   if(timer&&i===n)el.scrollIntoView({block:'nearest',inline:'nearest'})
  })
  $('#current').textContent=n+'/'+max+' · '+c.transactions[n-1]
  $('#current').dataset.tx=c.transactions[n-1]
 }
 paint(max)
 $('#map').onclick=()=>openAccount(c.accounts[1],c)
 step.oninput=()=>{stopReplay();paint(+step.value)}
 $('#play').onclick=()=>{
  if(timer){stopReplay();return}
  $('#play').innerHTML=icon('pause')+' Пауза'
  let n=+step.value===max?1:+step.value
  timer=setInterval(()=>{paint(++n);if(n===max)stopReplay()},1450)
  paint(n)
 }
}
document.addEventListener('click',e=>{
 const el=e.target.closest('button')
 if(!el)return
 const d=el.dataset
 if(d.route!==undefined){$('#detail').close();activeCase=+d.route;navigate('routes')}
 if(d.tx)inspect(d.tx)
 if(d.acc)openAccount(d.acc)
 if(d.go==='routes')navigate('routes');if(d.risk){$('#filter').value=d.risk;page=0;renderRows();navigate('transactions')}
})
function render(){
 lookup=new Map(data.rows.map(r=>[r.transaction_id,r]))
 for(const k of ['transactions','accounts','high'])$('#stat-'+k).textContent=data.stats[k]
 $('#stat-amount').textContent=money(data.stats.amount)
 $('#account').innerHTML=Object.values(data.accounts).sort((a,b)=>b.risk_score-a.risk_score||a.id.localeCompare(b.id)).map(a=>`<option value="${esc(a.id)}">${esc(a.id)} · ${a.risk_score}</option>`).join('')
 $('#route-list').innerHTML=data.routes.map((c,i)=>`<button class="entry" data-route="${i}"><b>${c.title} · ${c.transactions.length} перев.</b><span>${esc(c.accounts[0])} → ${esc(c.accounts[c.accounts.length-1])}</span><span>${money(c.amounts[0])}</span><span>${Math.round(c.seconds/60)} мин →</span></button>`).join('')||'Нет маршрутов'
 $('#top-list').innerHTML=[...data.rows].sort((a,b)=>b.risk_score-a.risk_score).slice(0,6).map(r=>`<button class="entry" data-tx="${esc(r.transaction_id)}"><b>${esc(r.transaction_id)}</b><span>${esc(r.reasons[0])}</span><span>${money(r.amount)}</span><b class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score}/100</b></button>`).join('')
 renderRows();renderCommunities();drawGraph();showRoute(0);renderInsights();renderCase()
}
let activeCase=0,caseNotes=new Map()
function renderInsights(){
 if(!data)return
 const counts={high:0,medium:0,low:0},days=new Map()
 for(const r of data.rows){
  const k=r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'
  counts[k]++
  const day=r.timestamp.slice(0,10),v=days.get(day)||{total:0,high:0}
  v.total++;if(k==='high')v.high++;days.set(day,v)
 }
 const top=Math.max(1,...Array.from(days.values(),v=>v.total))
 const bars=[...days].slice(-31)
 $('#overview-insights').innerHTML=`<div class="panel"><h2>Активность переводов</h2><p>Последние ${bars.length} дней с операциями</p><div class="activity">${bars.map(([d,v])=>`<button title="${d}: ${v.total} операций, ${v.high} высокого риска" aria-label="${d}: ${v.total} операций, ${v.high} высокого риска" style="height:${Math.max(3,100*v.total/top)}%" data-date="${d}"><i style="height:${100*v.high/v.total}%"></i></button>`).join('')}</div><small>${bars[0][0]} — ${bars[bars.length-1][0]}</small></div>
 <div class="panel"><h2>Приоритет проверки</h2>${Object.entries(counts).map(([k,n])=>`<button class="risk-line" data-risk="${k}"><span>${{high:'Высокий',medium:'Средний',low:'Низкий'}[k]}</span><b>${n}</b><i class="${k}" style="width:${100*n/data.rows.length}%"></i></button>`).join('')}</div>`
 const q=data.quality
 $('#data-check-content').innerHTML=`<p>✓ Проверено ${q.required_columns} обязательных колонок и ${q.valid_rows} строк. Дубликатов ID не найдено.</p><p>Период: ${esc(q.first)} — ${esc(q.last)}.</p><p>У ${q.history_limited} операций история отправителя короче трёх предыдущих переводов. Индивидуальные сравнения ограничены.</p>`
}
document.addEventListener('click',e=>{
 const day=e.target.closest('[data-date]')?.dataset.date
 if(day&&data){$('#search').value=day;$('#filter').value='all';page=0;renderRows();navigate('transactions')}
})
function renderCase(){
 const box=$('#case-workspace')
 const old=$('#case-fields')
 if(old)old.remove()
 if(!data||!data.routes[activeCase]){return}
 const c=data.routes[activeCase],state=caseNotes.get(activeCase)||{status:'Новое',note:''}
 const div=document.createElement('div');div.id='case-fields'
 div.innerHTML=`<h2>Расследование ${activeCase+1}</h2><p>${esc(c.title)} · ${c.transactions.length} переводов · максимальный риск ${c.score}/100</p>
 <label>Статус <select id="case-status">${['Новое','На проверке','Требует уточнения','Объяснено','Завершено'].map(x=>`<option ${state.status===x?'selected':''}>${x}</option>`).join('')}</select></label>
 <label class="note-label">Заметка аналитика<textarea id="case-note" maxlength="2000" rows="3" placeholder="Что нужно уточнить?">${esc(state.note)}</textarea></label>
 <button id="case-print" class="outline">Подготовить отчёт для PDF</button><small> Статус и заметки живут только в текущем окне.</small>`
 box.append(div)
 const saveNote=()=>caseNotes.set(activeCase,{status:$('#case-status').value,note:$('#case-note').value})
 $('#case-status').onchange=saveNote;$('#case-note').oninput=saveNote
 $('#case-print').onclick=()=>printSheet(c.transactions.map(id=>lookup.get(id)),`Расследование ${activeCase+1} · ${c.title}`,caseNotes.get(activeCase),c.accounts)
}
function printSheet(rows,title,state,accounts=[]){
 $('#print-sheet').innerHTML=`<h1>Trace · ${esc(title)}</h1><p>Учебные данные. Приоритет проверки; решение принимает аналитик.</p>
 ${accounts.length?`<div class="print-route">${accounts.map((id,i)=>`<span>${esc(id)}</span>${rows[i]?`<small> → ${money(rows[i].amount)} → </small>`:''}`).join('')}</div>`:`<svg viewBox="0 0 850 540" width="100%">${$('#graph').innerHTML}</svg>`}
 ${state?`<p>Статус: ${esc(state.status)}</p><p>Заметка: ${esc(state.note)}</p>`:''}
 <table><thead><tr><th>Операция</th><th>Дата</th><th>Направление</th><th>Сумма</th><th>Баллы и основания</th></tr></thead>
 <tbody>${rows.map(r=>`<tr><td>${esc(r.transaction_id)}</td><td>${esc(r.timestamp)}</td><td>${esc(r.sender_account)} → ${esc(r.receiver_account)}</td><td>${money(r.amount)}</td><td>${r.risk_score}/100 · ${esc(r.reasons.join('; '))}</td></tr>`).join('')}</tbody></table>
 <p>Совпадения по времени и сумме не доказывают движение конкретных денег. Проверьте назначение переводов и дополнительные данные.</p>`
 window.print()
}
$('#print-report').onclick=()=>{try{let r=relevant();printSheet(r.rows,'Счёт '+r.id)}catch(e){alert(e.message)}}
let zoom=1
function setZoom(n){zoom=Math.max(1,Math.min(2.5,n));$('#graph').style.width=(zoom*100)+'%'}
$('#zoom-in').onclick=()=>setZoom(zoom+.25);$('#zoom-out').onclick=()=>setZoom(zoom-.25);$('#zoom-reset').onclick=()=>{setZoom(1);$('.graph-panel').scrollTo(0,0)}
async function load(file){
 const request=++requestId
 navigate('overview')
 $('#notice').textContent='Анализируем переводы…'
 try{
  if(file?.size>4000000)throw Error('Загрузите CSV до 4 МБ')
  const csv=file?await file.text():await (await fetch('/demo.csv',{cache:'no-store'})).text()
  const result=await post('/analyse',{csv})
  if(request!==requestId){if(result.session)post('/clear',{session:result.session}).catch(()=>{});return}
  if(data?.session)post('/clear',{session:data.session}).catch(()=>{})
  data=result;page=0;selectedChain=null;markedAccounts.clear();caseNotes.clear();activeCase=0
  $('#filter').value='all';$('#search').value='';$('#depth').value='1'
  $('#summary-result').textContent=''
  $('#quality-result').textContent='Загрузите метки для текущего файла.'
  $('#crypto-result').textContent='Загрузите связи для текущего файла.'
  $('#filename').textContent=file?.name||'Учебное демо'
  $('#notice').textContent=''
  render()
 }catch(err){if(request===requestId)$('#notice').textContent=err.message+(data?' Показаны предыдущие данные.':'')}
}
$('#file').onchange=e=>{if(e.target.files[0])load(e.target.files[0]);e.target.value=''}
$('#demo').onclick=()=>load()
$('#clear-data').onclick=async()=>{
 if(!data)return
 if(!confirm('Очистить текущий набор, заметки и оценки?'))return
 ++requestId;stopReplay();const previous=data
 data=null;lookup.clear();caseNotes.clear();markedAccounts.clear();selectedChain=null
 if(previous.session)await post('/clear',{session:previous.session}).catch(()=>{})
 sessionStorage.setItem('trace-empty','1');location.reload()
}
$('.topbar label').onkeydown=e=>{if(e.key==='Enter')$('#file').click()}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)load(e.dataTransfer.files[0])}
if(sessionStorage.getItem('trace-empty')){sessionStorage.removeItem('trace-empty');$('#notice').textContent='Данные очищены. Загрузите файл или откройте демо.'}else load()
