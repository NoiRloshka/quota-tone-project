let data=null,page=0,selectedChain=null,markedAccounts=new Set();const $=s=>document.querySelector(s);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const plainReason=s=>String(s).replace('Isolation Forest, процентиль необычности','Необычность среди операций, процентиль');const money=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n)+' ₸';
function navigate(id,fromGuide=false){
 if(!data&&id!=='overview')return
 if(!fromGuide)closeGuide()
 stopReplay()
 document.querySelectorAll('.view,.nav').forEach(x=>{x.classList.remove('active');x.removeAttribute('aria-current')})
 $('#'+id).classList.add('active')
 const nav=document.querySelector(`.nav[data-view="${id}"]`);nav.classList.add('active');nav.setAttribute('aria-current','page')
 $('#breadcrumb').textContent={overview:'Обзор',routes:'Расследования',transactions:'Операции',network:'Карта связей',crypto:'Криптосвязи',quality:'Качество модели',method:'Методика'}[id]
 if(['crypto','quality','method'].includes(id))$('#advanced-nav').open=true
 if(data&&id==='routes'){renderCase();showRoute(activeCase)}
 if(data&&id==='network')drawGraph()
 window.scrollTo(0,0)
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view));

function renderRows(){if(!data)return;let term=$('#search').value.toLowerCase();let f=$('#filter').value;let rows=data.rows.filter(r=>[r.transaction_id,r.sender_account,r.receiver_account,r.timestamp].some(x=>x.toLowerCase().includes(term))&&(f==='all'||(f==='high'?r.risk_score>=70:f==='medium'?r.risk_score>=40&&r.risk_score<70:r.risk_score<40))).sort((a,b)=>b.risk_score-a.risk_score);let pages=Math.max(1,Math.ceil(rows.length/25));page=Math.min(page,pages-1);$('#count').textContent=`Найдено: ${rows.length}`;$('#table-empty').style.display=rows.length?'none':'block';$('#table-empty').textContent='Ничего не найдено.';$('#rows').innerHTML=rows.slice(page*25,page*25+25).map(r=>`<tr data-id="${esc(r.transaction_id)}" tabindex="0"><td><b>${esc(r.transaction_id)}</b></td><td>${esc(r.sender_account)} → ${esc(r.receiver_account)}</td><td>${esc(r.timestamp)}</td><td>${money(r.amount)}</td><td><span class="pill ${r.risk_score>=70?'risk-high':r.risk_score>=40?'risk-medium':'risk-low'}">${r.risk_score} · ${esc(r.risk_level)}</span></td><td>${esc(plainReason(r.reasons[0]))}</td></tr>`).join('');$('#rows').querySelectorAll('tr').forEach(row=>{row.onclick=()=>inspect(row.dataset.id);row.onkeydown=e=>{if(e.key==='Enter')row.click()}});$('#pagination').innerHTML=`<button id="prev" ${page===0?'disabled':''}>←</button><span>${page+1} / ${pages}</span><button id="next" ${page>=pages-1?'disabled':''}>→</button>`;$('#prev').onclick=()=>{page--;renderRows()};$('#next').onclick=()=>{page++;renderRows()}}
$('#search').oninput=$('#filter').onchange=()=>{page=0;renderRows()};$('#download').onclick=()=>{if(!data){alert('Сначала загрузите данные.');return}let csv='transaction_id,risk_score\n'+data.rows.map(r=>`${'"'+r.transaction_id.replace(/"/g,'""')+'"'},${r.risk_score}`).join('\n')+'\n';const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
$('#account').onchange=()=>openAccount($('#account').value);$('#depth').onchange=drawGraph;
let selectedGroup=null
function investigationAt(index){
 return index < data.routes.length ? data.routes[index] : data.episodes[index-data.routes.length]
}
function renderInvestigations(){
 const groups=[['Цепочки переводов',data.routes],['Связанные операции',data.episodes]]
 let index=0
 const options=groups.map(([label,items])=>items.length?
  `<optgroup label="${label}">${items.map(c=>{
   const i=index++,r=lookup.get(c.transactions[0])
   return `<option value="${i}">${esc(c.title)} · ${esc(r.timestamp.slice(0,16))} · ${c.transactions.length} перев.</option>`
  }).join('')}</optgroup>`:'').join('')
 $('#route-list').innerHTML=index?`<label>Выберите случай <select id="route-select">${options}</select></label>`:''
 if(index)$('#route-select').onchange=e=>{activeCase=+e.target.value;renderCase();showRoute(activeCase)}
}
function showEpisode(c,box){
 const rows=c.transactions.map(id=>lookup.get(id))
 const checks={
  pool:'Проверьте, мог ли это быть общий сбор на покупку или расчёт с поставщиком.',
  reunion:'Сверьте назначение переводов. Через разные счета могли проходить выплаты по одному договору.',
  repeat:'Сравните переводы со счетами за услуги или регулярными платежами.',
  night:'Уточните часовой пояс и проверьте, могли ли это быть запланированные выплаты.'
 }
 box.innerHTML=`<div class="panel-heading"><h2>${esc(c.title)}</h2><button class="outline" id="map">На карте →</button></div>
  <p class="replay-story">${esc(c.reason)}</p>
  <p class="hint">${checks[c.kind]||checks.repeat}</p>
  <div class="episode-list">${rows.map(r=>`<button class="episode-row" data-tx="${esc(r.transaction_id)}">
  <span>${esc(r.timestamp.slice(5))}</span><span>${esc(r.sender_account)} → ${esc(r.receiver_account)}</span>
  <b>${money(r.amount)}</b><span class="text-link">${esc(r.transaction_id)} →</span></button>`).join('')}</div>`
 $('#map').onclick=()=>openAccount(c.center,c)
}
function positionBranch(c,nodes,pos){
 if(c.kind==='reunion'){
  const mid=nodes.filter(n=>c.roles[n]==='Посредник')
  for(const n of nodes){
   if(n===c.center)pos.set(n,[115,270])
   else if(c.roles[n]==='Получатель')pos.set(n,[735,270])
   else pos.set(n,[425,65+400*mid.indexOf(n)/Math.max(mid.length-1,1)])
  }
 }else{
  pos.set(c.center,[425,270])
  const outer=nodes.filter(n=>n!==c.center)
  outer.forEach((n,i)=>{
   const angle=2*Math.PI*i/outer.length
   pos.set(n,[425+310*Math.cos(angle),270+187*Math.sin(angle)])
  })
 }
}
function accountContext(id){
 const flagged=data.rows.filter(r=>r.risk_score>=70&&(r.sender_account===id||r.receiver_account===id))
 const sent=flagged.filter(r=>r.sender_account===id).length,received=flagged.filter(r=>r.receiver_account===id).length
 const role=selectedChain?.roles?.[id]||(
  sent&&received?'Есть входящие и исходящие переводы':sent?'Отправитель':received?'Получатель':'')
 return flagged.length?`<p class="account-role">${esc(role)}<br>Высокий риск · ${flagged.length} перев. на ${money(flagged.reduce((sum,r)=>sum+r.amount,0))}</p>`:''
}

function drawGraph(){
 if(!data||!$('#account').value)return
 $('#summary-result').textContent='';renderMarks()
 const center=$('#account').value, depth=Number($('#depth').value)
 const mode=selectedChain?'route':selectedGroup?'group':'neighbors'
 const distance=new Map([[center,0]])
 for(let hop=1;hop<=depth;hop++){
  for(const r of data.rows){
   if(distance.get(r.sender_account)===hop-1&&!distance.has(r.receiver_account))distance.set(r.receiver_account,hop)
   if(distance.get(r.receiver_account)===hop-1&&!distance.has(r.sender_account))distance.set(r.sender_account,hop)
  }
 }
 let all=mode==='route'?[...new Set(selectedChain.accounts)]:mode==='group'?selectedGroup.accounts:[...distance.keys()]
 const priority=(a,b)=>(distance.get(a)??99)-(distance.get(b)??99)||data.accounts[b].risk_score-data.accounts[a].risk_score||a.localeCompare(b)
 // A truncated reunion must retain its two terminal accounts.
 const nodes=mode==='route'?(selectedChain.kind==='reunion'?
  [...all.filter(n=>selectedChain.roles[n]!=='Посредник'),...all.filter(n=>selectedChain.roles[n]==='Посредник')].slice(0,8):
  all.slice(0,18)):[center,...all.filter(x=>x!==center).sort(priority)].slice(0,18)
 const set=new Set(nodes), pos=new Map()
 if(mode==='route'&&selectedChain.kind){
  positionBranch(selectedChain,nodes,pos)
 }else if(mode==='route'&&selectedChain.accounts[0]===selectedChain.accounts.at(-1)){
  nodes.forEach((n,i)=>pos.set(n,[425+255*Math.sin(i*2*Math.PI/nodes.length),270-170*Math.cos(i*2*Math.PI/nodes.length)]))
 }else if(mode==='route'){
  // Ordered path; close a loop by drawing its final arrow back to the start.
  const cols=Math.min(5,nodes.length)
  nodes.forEach((n,i)=>{
   const row=Math.floor(i/cols),col=row%2?cols-1-i%cols:i%cols
   pos.set(n,[100+650*col/Math.max(1,cols-1),nodes.length<=5?270:90+row*115])
  })
 }else{
  const rings=mode==='neighbors'&&depth===2
  nodes.filter(n=>n!==center).forEach((n,i)=>{
   const others=nodes.filter(x=>x!==center&&(!rings||distance.get(x)===distance.get(n)))
   const angle=2*Math.PI*others.indexOf(n)/others.length-Math.PI/2
   const radius=rings&&distance.get(n)===1?.53:1
   pos.set(n,[425+310*radius*Math.cos(angle),270+192*radius*Math.sin(angle)])
  });pos.set(center,[425,270])
 }
 const edges=data.rows.filter(r=>set.has(r.sender_account)&&set.has(r.receiver_account)&&(mode!=='route'||selectedChain.transactions.includes(r.transaction_id)))
 const grouped=new Map()
 for(const r of edges){
  const key=JSON.stringify([r.sender_account,r.receiver_account]),list=grouped.get(key)||[]
  list.push(r);grouped.set(key,list)
 }
 const visible=[...grouped.values()].sort((a,b)=>Math.max(...b.map(r=>r.risk_score))-Math.max(...a.map(r=>r.risk_score))).slice(0,60)
 const svg=$('#graph');svg.setAttribute('viewBox','0 0 850 540')
 let html='<defs><marker id="arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0 0L9 4.5L0 9Z" fill="var(--muted)"/></marker></defs>'
 visible.forEach((list,index)=>{
  const e=list[0],[x,y]=pos.get(e.sender_account),[x2,y2]=pos.get(e.receiver_account)
  const dx=x2-x,dy=y2-y,len=Math.hypot(dx,dy),ux=len?dx/len:0,uy=len?dy/len:0
  const reverse=grouped.has(JSON.stringify([e.receiver_account,e.sender_account]))
  const curve=len&&reverse?26:0
  const path=len?`M${x+ux*22},${y+uy*22} Q${(x+x2)/2-uy*curve},${(y+y2)/2+ux*curve} ${x2-ux*25},${y2-uy*25}`:`M${x-13},${y-14} C${x-65},${y-80} ${x+65},${y-80} ${x+13},${y-14}`
  const label=`${e.sender_account} → ${e.receiver_account}: ${list.length} перев.`
  html+=`<g class="edge" role="button" tabindex="0" aria-label="${esc(label)}" data-edge="${index}"><path d="${path}" fill="none" stroke="transparent" stroke-width="18"/><path d="${path}" fill="none" stroke="${mode==='route'?'var(--copper)':'var(--muted)'}" stroke-opacity="${mode==='route'?1:.72}" stroke-width="${mode==='route'?3:1.5+Math.min(2,list.length/4)}" marker-end="url(#arrow)"/><title>${esc(label)}</title></g>`
 })
 nodes.forEach(n=>{
  const [x,y]=pos.get(n),score=data.accounts[n].risk_score,color=score>=70?'#bf654f':score>=40?'#bd9658':'#7c9b86'
  html+=`<g class="node" data-id="${esc(n)}" tabindex="0" role="button" aria-label="Счёт ${esc(n)}, риск ${score}"><circle cx="${x}" cy="${y}" r="19" fill="${color}" stroke="${n===center?'var(--accent)':'var(--paper)'}" stroke-width="${n===center?4:2}"/><text x="${x}" y="${y+4}" fill="#102521" font-weight="700" text-anchor="middle" font-size="12">${score}</text><text x="${x}" y="${y+34}" fill="currentColor" text-anchor="middle" font-size="12">${esc(n.length>16?n.slice(0,13)+'…':n)}</text><title>${esc(n)}</title></g>`
 })
 if(selectedChain?.roles&&nodes.length<=8){
  for(const n of nodes){
   const [x,y]=pos.get(n)
   html+=`<text x="${x}" y="${y-29}" fill="currentColor" font-size="13" text-anchor="middle">${esc(selectedChain.roles[n])}</text>`
  }
 }
 svg.innerHTML=html
 const bind=(el,action)=>{el.onclick=action;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action()}}}
 svg.querySelectorAll('.node').forEach(n=>bind(n,()=>openAccount(n.dataset.id)))
 svg.querySelectorAll('.edge').forEach(el=>bind(el,()=>{
  const list=visible[+el.dataset.edge]
  if(list.length===1){inspect(list[0].transaction_id);return}
  $('#edge-list').innerHTML=`<h2>Переводы между счетами (${list.length})</h2>`+list.slice(0,30).map(r=>`<button class="entry" data-tx="${esc(r.transaction_id)}"><b>${esc(r.transaction_id)}</b><span>${esc(r.timestamp)}</span><span>${money(r.amount)}</span></button>`).join('')+(list.length>30?'<p>Показаны первые 30. Остальные доступны в разделе «Операции».</p>':'')
  $('#edge-list').hidden=false;$('#edge-list').scrollIntoView({block:'nearest'})
 }))
 $('#edge-list').hidden=true
 $('#graph-context').innerHTML=`<div class="graph-context"><span>${mode==='route'?esc(selectedChain.title):mode==='group'?'Группа '+selectedGroup.id:'Окружение счёта'} · ${nodes.length} из ${all.length} счетов · ${visible.length} связей</span>${mode!=='neighbors'?'<button class="text-link" id="show-neighbors">Показать окружение →</button>':''}</div>`
 if($('#show-neighbors'))$('#show-neighbors').onclick=()=>openAccount(center)
 $('#depth').disabled=mode!=='neighbors'
 $('#mark-account').textContent=markedAccounts.has(center)?'✓ Отмечено для проверки':'Отметить для проверки'
 const a=data.accounts[center],group=data.communities.find(g=>g.accounts.includes(center))
 $('#account-detail').innerHTML=`<h2>${esc(center)}</h2><p><span class="pill risk-${a.risk_score>=70?'high':a.risk_score>=40?'medium':'low'}">${a.risk_level} риск · ${a.risk_score}/100</span></p>${accountContext(center)}<p>Получил: ${a.incoming} перев.<br>Отправил: ${a.outgoing} перев.</p><p>${esc(plainReason(a.reasons[0]))}</p><p>Группа ${group?.id} · ${group?.size} счетов</p><p class="hint">Нажмите на счёт или стрелку, чтобы посмотреть детали.${all.length>nodes.length||grouped.size>visible.length?' Часть связей скрыта для читаемости. Полный список доступен в операциях.':''}</p>`
}
function relevant(){if(!data||!$('#account').value)throw Error('Сначала загрузите данные и выберите счёт.');let id=$('#account').value;return {id,account:data.accounts[id],rows:data.rows.filter(x=>x.sender_account===id||x.receiver_account===id).sort((a,b)=>b.risk_score-a.risk_score)}}
function save(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function csvCell(value){let s=String(value??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
$('#report').onclick=()=>{try{let {id,account,rows}=relevant();let lines=[['Счёт',id],['Оценка счёта',account.risk_score],['Примечание','Подсказка аналитику, не обвинение'],[],['transaction_id','timestamp','sender_account','receiver_account','amount','risk_score','reasons'],...rows.map(r=>[r.transaction_id,r.timestamp,r.sender_account,r.receiver_account,r.amount,r.risk_score,r.reasons.join('; ')])];save('account-report.csv','\ufeff'+lines.map(line=>line.map(csvCell).join(',')).join('\r\n'))}catch(e){alert(e.message)}};
$('#summary').onclick=()=>{try{let {id,account,rows}=relevant();let top=rows.slice(0,3);$('#summary-result').innerHTML=`<b>Локальная сводка</b><p>${esc(id)}: оценка ${account.risk_score}/100, входящих ${account.incoming}, исходящих ${account.outgoing}. ${top.map(r=>`${esc(r.transaction_id)} (${r.risk_score}/100): ${esc(plainReason(r.reasons[0]))}`).join('. ')}.</p><small>Подготовлено по правилам без языковой модели. Проверьте исходные операции.</small>`}catch(e){alert(e.message)}};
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
 }catch(e){if(context===data&&chosen===$('#account').value){
  $('#summary').onclick()
  $('#summary-result').insertAdjacentHTML('afterbegin',`<p class="hint">${esc(e.message)} Показана локальная сводка без ИИ.</p>`)
 }}
 finally{$('#ai-summary').disabled=false}
};
async function showCrypto(csv,source){
 const initial=data
 try{
  if(!data)throw Error('Сначала загрузите банковские операции.')
  const out=await post('/crypto',{csv,session:data.session})
  if(initial!==data)return
  const rows=out.rows
  $('#crypto-result').classList.remove('empty')
  $('#crypto-result').innerHTML=`<p>${esc(source)}. Загружено связей: ${rows.length}. Криптосвязи не меняют оценки банковских операций.</p>${cryptoGraph(rows)}<div class="table-wrap"><table><thead><tr><th>Время</th><th>Откуда</th><th>Куда</th><th>Сумма</th></tr></thead><tbody>${rows.slice(0,100).map(r=>`<tr><td>${esc(r.timestamp)}</td><td>${esc(r.from_type)}: ${esc(r.from_id)}</td><td>${esc(r.to_type)}: ${esc(r.to_id)}</td><td>${esc(r.amount)} ${esc(r.asset)}</td></tr>`).join('')}</tbody></table></div>${rows.length>100?'<p>В таблице показаны первые 100 записей.</p>':''}`
 }catch(err){if(initial===data)$('#crypto-result').textContent=err.message}
}
$('#crypto-file').onchange=async e=>{
 const file=e.target.files[0];e.target.value=''
 if(!file)return
 if(file.size>4000000){$('#crypto-result').textContent='Файл больше 4 МБ.';return}
 await showCrypto(await file.text(),'Учебные связи из файла')
}
$('#crypto-demo').onclick=()=>{
 if(!data)return
 const r=data.rows.find(r=>r.sender_account!==r.receiver_account)||data.rows[0]
 const csv=['timestamp,from_type,from_id,to_type,to_id,amount,asset',
  [r.timestamp,'bank',r.receiver_account,'wallet','DEMO_WALLET_1','25','USDT'].join(','),
  [r.timestamp,'wallet','DEMO_WALLET_1','wallet','DEMO_WALLET_2','20','USDT'].join(',')].join('\n')
 showCrypto(csv,'Искусственно добавленные связи для демонстрации, отсутствуют в исходном CSV')
}
$('#show-model').onclick=async()=>{
 try{
  const response=await fetch('/model_evaluation.json',{cache:'no-store'})
  if(!response.ok)throw Error('Отчёт эксперимента не найден. Запустите python3 model_experiment.py.')
  const m=await response.json(),pct=x=>(100*x).toFixed(1)+'%'
  const entries=[['Trace 3.0',m.test_v3],['Trace 3.1',m.test_baseline],['Регрессия',m.test_challenger]]
  $('#model-result').innerHTML=`<p>Тест на ${m.test_rows} искусственных операциях. Обучение на ${m.train_rows}, настройка на ${m.validation_rows}.</p>
   <div class="table-wrap"><table><thead><tr><th>Метод</th><th>Точность</th><th>Полнота</th><th>F1</th><th>Ложные тревоги</th><th>Пропуски</th></tr></thead>
   <tbody>${entries.map(([label,r])=>`<tr><td>${label}</td><td>${pct(r.precision)}</td><td>${pct(r.recall)}</td><td>${pct(r.f1)}</td><td>${r.fp}</td><td>${r.fn}</td></tr>`).join('')}</tbody></table></div>
   <p>Выгрузка использует Trace 3.1. У эксперимента своя разметка. Качество на файле организаторов определяет жюри.</p>`
 }catch(e){$('#model-result').textContent=e.message}
}

// Only rows matched to the user's validated labels are included. Exploring
// a threshold never updates the source rows, exported scores or account risk.
function reviewAt(samples, threshold) {
 const missed=[], alarms=[]
 let tp=0, tn=0
 for(const [id,score,label] of samples) {
  if(score>=threshold) {
   if(label===1) tp++
   else alarms.push({id,score})
  } else if(label===1) missed.push({id,score})
  else tn++
 }
 alarms.sort((a,b)=>b.score-a.score)
 missed.sort((a,b)=>a.score-b.score)
 const fp=alarms.length, fn=missed.length
 const ratio=(n,d)=>d?n/d:null
 return {tp,tn,fp,fn,alarms,missed,precision:ratio(tp,tp+fp),
  recall:ratio(tp,tp+fn),f1:ratio(2*tp,2*tp+fp+fn)}
}

function renderReview(report) {
 const box=$('#quality-result')
 const pct=n=>n===null?'нет данных':(100*n).toFixed(1).replace('.',',')+'%'
 box.classList.remove('empty')
 box.innerHTML=`<h2>Что стоит перепроверить</h2>
 <p>Размечено ${report.labeled} из ${report.total}. Учитываем только операции с метками.</p>
 <label>Порог для сравнения
  <select id="review-threshold">
   <option value="40">40 баллов</option><option value="60">60 баллов</option>
   <option value="70" selected>70 баллов · основной</option>
   <option value="80">80 баллов</option><option value="90">90 баллов</option>
  </select>
 </label>
 <p>Порог меняет только эту проверку. Оценки в таблице и в results.csv остаются прежними.</p>
 <div id="review-summary" aria-live="polite"></div><div id="review-links"></div>`
 const picker=$('#review-threshold')
 function refresh() {
  const r=reviewAt(report.review,Number(picker.value))
  $('#review-summary').innerHTML=`<p>Для проверки отобрано <b>${r.tp+r.fp}</b> из ${report.labeled}.
   Из них подтверждено по меткам <b>${r.tp}</b>. Верно оставлено без отметки <b>${r.tn}</b>.</p>
   <p>Точность <b>${pct(r.precision)}</b> · Полнота <b>${pct(r.recall)}</b> · F1 <b>${pct(r.f1)}</b></p>
   <p>Ложные тревоги <b>${r.fp}</b> · Пропуски <b>${r.fn}</b></p>`
  function examples(items,title) {
   if(!items.length)return ''
   return `<details><summary>${title} (${Math.min(20,items.length)} из ${items.length})</summary>
    <p>${items.slice(0,20).map(x=>`<button type="button" class="text-link" data-review="${esc(x.id)}">${esc(x.id)} · ${x.score}/100</button>`).join(' · ')}</p></details>`
  }
  const links=$('#review-links')
  links.innerHTML=examples(r.alarms,'Ложные тревоги с наибольшим риском')+
   examples(r.missed,'Пропуски с наименьшим риском')
  links.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>inspect(b.dataset.review))
 }
 picker.onchange=refresh
 refresh()
}

let labelRequest=0
$('#labels-file').onchange=async e=>{
 const input=e.target, file=input.files[0]
 if(!file)return
 input.value=''
 const context=data, request=++labelRequest
 const current=()=>context===data&&request===labelRequest
 const box=$('#quality-result')
 try {
  if(!context)throw Error('Сначала загрузите операции.')
  if(file.size>4000000)throw Error('Загрузите CSV с метками до 4 МБ.')
  box.textContent='Сверяем метки с операциями…'
  const csv=await file.text()
  if(!current())return
  const report=await post('/metrics',{csv,session:context.session,include_review:true})
  if(current())renderReview(report)
 } catch(err) {
  if(current())box.textContent=err.message
 }
}

function cryptoGraph(rows){
 const cryptoKeys=[...new Set(rows.flatMap(r=>[r.from_type+':'+r.from_id,r.to_type+':'+r.to_id]))].slice(0,12)
 const bankIds=new Set(cryptoKeys.filter(k=>k.startsWith('bank:')).map(k=>k.slice(5)))
 const nearby=data.rows.filter(r=>bankIds.has(r.sender_account)||bankIds.has(r.receiver_account)).sort((a,b)=>b.risk_score-a.risk_score)
 const keys=[...new Set([...cryptoKeys,...nearby.flatMap(r=>['bank:'+r.sender_account,'bank:'+r.receiver_account])])].slice(0,16)
 const pos=new Map()
 keys.forEach((k,i)=>{const angle=2*Math.PI*i/Math.max(keys.length,1)-Math.PI/2;pos.set(k,[400+290*Math.cos(angle),220+154*Math.sin(angle)])})
 function line(from,to,kind,label){
  const a=pos.get(from),b=pos.get(to);if(!a||!b||from===to)return ''
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
  return `<line x1="${a[0]+dx/len*15}" y1="${a[1]+dy/len*15}" x2="${b[0]-dx/len*18}" y2="${b[1]-dy/len*18}" stroke="${kind==='crypto'?'var(--copper)':'var(--accent)'}" stroke-width="${kind==='crypto'?2.5:1.5}" ${kind==='crypto'?'stroke-dasharray="5 4"':''} marker-end="url(#crypto-arrow-${kind})"><title>${esc(label)}</title></line>`
 }
 const unique=new Map()
 for(const r of nearby)if(pos.has('bank:'+r.sender_account)&&pos.has('bank:'+r.receiver_account)){
  const key=JSON.stringify([r.sender_account,r.receiver_account])
  unique.set(key,r)
 }
 let links=[...unique.values()].slice(0,30).map(r=>line('bank:'+r.sender_account,'bank:'+r.receiver_account,'bank',r.sender_account+' → '+r.receiver_account)).join('')
 links+=rows.slice(0,50).map(r=>line(r.from_type+':'+r.from_id,r.to_type+':'+r.to_id,'crypto',r.amount+' '+r.asset)).join('')
 const nodes=keys.map(k=>{
  const [x,y]=pos.get(k),wallet=k.startsWith('wallet:'),id=k.slice(k.indexOf(':')+1)
  return `<g><circle cx="${x}" cy="${y}" r="13" fill="${wallet?'#c16a4d':'#7c9b86'}"/><text x="${x}" y="${y+28}" text-anchor="middle" fill="currentColor" font-size="12">${esc(id.length>18?id.slice(0,15)+'…':id)}</text><title>${esc(k)}</title></g>`
 }).join('')
 return `<div class="crypto-graph"><svg viewBox="0 0 800 440" role="img" aria-label="Банковские переводы и явно указанные учебные криптосвязи"><defs><marker id="crypto-arrow-bank" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="var(--accent)"/></marker><marker id="crypto-arrow-crypto" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="var(--copper)"/></marker></defs>${links}${nodes}</svg></div><p>Зелёные линии: банковские переводы. Пунктир: явно заданные криптосвязи. До 16 узлов; суммы разных активов не складываются.</p>`
}

function renderCommunities(){
 if(!data)return
 const box=$('#community-list'),groups=data.communities
 box.innerHTML=`<summary>Группы связанных счетов (${groups.length})</summary><p>Счета объединены по частоте переводов между ними. Это не доказывает сговор.</p><label>Выбрать группу <select id="group-select"><option value="">Выберите группу</option>${groups.map(g=>`<option value="${g.id}">Группа ${g.id} · ${g.size} счетов</option>`).join('')}</select></label>`
 $('#group-select').onchange=e=>{
  const group=groups.find(g=>g.id===+e.target.value)
  if(!group)return
  selectedGroup=group;selectedChain=null;$('#account').value=group.accounts[0];drawGraph()
 }
}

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
 if($('#detail').open)$('#detail').close()
 selectedChain=route;selectedGroup=null
 $('#account').value=id
 navigate('network')
}
function renderMarks(){
 $('#marked').innerHTML=Array.from(markedAccounts,id=>`<button class="outline" data-acc="${esc(id)}">✓ ${esc(id)}</button>`).join('')
}
function inspect(id){
 closeGuide();stopReplay()
 const r=lookup.get(id),dlg=$('#detail');if(!r)return
 const routes=[...data.routes,...data.episodes].map((c,i)=>({c,i})).filter(({c})=>c.transactions.includes(id)).sort((a,b)=>Number(!!b.c.kind)-Number(!!a.c.kind))
 dlg.innerHTML=`<button class="outline close" aria-label="Закрыть">×</button><h2>Операция ${esc(id)}</h2>
 <p>${esc(r.timestamp)} · ${esc(r.channel)} · ${esc(r.city)}</p>
 <h1>${money(r.amount)}</h1>
 <p class="transfer-accounts"><button class="text-link" data-acc="${esc(r.sender_account)}">${esc(r.sender_account)}</button> → <button class="text-link" data-acc="${esc(r.receiver_account)}">${esc(r.receiver_account)}</button></p>
 <div class="risk-card"><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_level} риск</span><strong>${r.risk_score}<small> / 100</small></strong><meter min="0" max="100" low="40" high="69" optimum="0" value="${r.risk_score}"></meter></div>
 <h2>Почему стоит обратить внимание</h2>
 <ul class="reason-list">${r.reasons.map(x=>`<li>${esc(x.replace('Isolation Forest, процентиль необычности','Необычность среди операций, процентиль'))}</li>`).join('')}</ul>
 <p>Проверьте назначение перевода и связь между участниками. Оценка не доказывает нарушение.</p>
 ${routes.length?`<button class="primary" data-route="${routes[0].i}">${routes[0].c.kind?'Посмотреть связанные операции':'Посмотреть маршрут'} →</button>`:`<button class="primary" data-acc="${esc(r.sender_account)}">Посмотреть связи →</button>`}
 <details class="technical"><summary>Как рассчитаны баллы</summary>
 ${r.signals.map(x=>`<div class="part"><span>${esc(x.reason)}${(x.evidence||[]).length?`<small class="evidence">${x.evidence.map(id=>`<button class="text-link" data-tx="${esc(id)}">${esc(id)}</button>`).join(' ')}</small>`:''}</span><b>+${x.points}</b></div>`).join('')||'Нет выраженных сигналов'}
 <p>Сумма баллов ограничена 100. Процентиль необычности: ${r.ml_percentile}. Предыдущих операций отправителя: ${r.history_count}.${r.history_count<3?' Истории недостаточно для надёжного сравнения привычных сумм.':''}</p></details>
 ${routes.slice(1).map(({c,i})=>`<button class="text-link" data-route="${i}">${esc(c.title)} · ${c.transactions.length} перев. →</button>`).join('')}`
 dlg.querySelector('.close').onclick=()=>dlg.close()
 if(!dlg.open)dlg.showModal()
}
function showRoute(index){
 stopReplay()
 const c=investigationAt(index),box=$('#featured'); $('#case-workspace').prepend(box)
 if(c?.kind){showEpisode(c,box);return}
 if(!c){box.innerHTML='<p>Совпадающих по сумме и времени переводов нет.</p>';return}
 const rows=c.transactions.map(id=>lookup.get(id)),max=rows.length
 box.innerHTML=`<div class="panel-heading"><div><h2>${c.title} · ${max} перев.</h2>
 <p>${esc(rows[0].timestamp.slice(0,10))} · ${Math.floor(c.seconds/60)} мин ${c.seconds%60} с · ${(100*c.amounts[max-1]/c.amounts[0]).toFixed(1)}% от начальной суммы</p></div>
 </div>
 <div class="track"><div class="rail">${c.accounts.map((id,i)=>`
 <button class="station" data-acc="${esc(id)}"><i></i>${esc(id)}<small>${i===0?'Начало':i===max?'Конец':'Посредник'}</small></button>
 ${i<max?`<button class="leg" data-tx="${esc(rows[i].transaction_id)}">${money(rows[i].amount)}<i></i><small>${rows[i].timestamp.slice(11)}</small></button>`:''}`).join('')}</div></div>
 <div class="controls"><button id="play" class="primary">${icon('play')} Воспроизвести</button>
 <input aria-label="Шаг маршрута" type="range" min="1" max="${max}" value="${max}" id="step"><button id="current" class="text-link"></button>
 <button id="map" class="outline">На карте →</button></div>
 <div id="replay-story" class="replay-story" aria-live="polite"></div><p class="hint">Совпадение сумм и времени не доказывает, что переведены те же деньги.</p>`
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
  const r=rows[n-1],prev=rows[n-2]
  const gap=prev?Math.round((Date.parse(r.timestamp.replace(' ','T')+'Z')-Date.parse(prev.timestamp.replace(' ','T')+'Z'))/60000):0
  $('#replay-story').textContent=prev?`${r.sender_account} получил ${money(prev.amount)}, а через ${gap} мин. отправил ${money(r.amount)} на ${r.receiver_account} (${(100*r.amount/prev.amount).toFixed(1)}% от поступления).`:`${r.sender_account} отправил ${money(r.amount)} на ${r.receiver_account} в ${r.timestamp.slice(11)}.`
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
 if(d.route!==undefined){if($('#detail').open)$('#detail').close();activeCase=+d.route;navigate('routes')}
 if(d.tx)inspect(d.tx)
 if(d.acc)openAccount(d.acc)
 if(d.go)navigate(d.go);if(d.risk){$('#search').value='';$('#filter').value=d.risk;page=0;renderRows();navigate('transactions')}
})
function render(){
 lookup=new Map(data.rows.map(r=>[r.transaction_id,r]))
 for(const k of ['transactions','accounts','high'])$('#stat-'+k).textContent=data.stats[k]
 $('#stat-amount').textContent=money(data.stats.amount)
 $('#account').innerHTML=Object.values(data.accounts).sort((a,b)=>b.risk_score-a.risk_score||a.id.localeCompare(b.id)).map(a=>`<option value="${esc(a.id)}">${esc(a.id)} · ${a.risk_score}</option>`).join('')
 renderInvestigations()
 $('#top-list').innerHTML=[...data.rows].sort((a,b)=>b.risk_score-a.risk_score).slice(0,3).map(r=>`<button class="entry" data-tx="${esc(r.transaction_id)}"><b>${esc(r.transaction_id)}</b><span>${esc(plainReason(r.reasons[0]))}</span><span>${money(r.amount)}</span><b class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score}/100</b></button>`).join('')
 document.body.classList.add('ready');renderRows();renderCommunities();renderInsights()
 $('#dataset-caption').textContent=`${$('#filename').textContent} · Проверено ${data.stats.transactions} операций.`
 const routeBest=data.routes.findIndex(c=>c.score>=70)
 const best=routeBest>=0?routeBest:data.episodes.length?data.routes.length:-1
 const recommended=best>=0?investigationAt(best):null
 $('#next-title').textContent=recommended?(recommended.kind?'Начните со связанных операций':'Начните с возможной цепочки'):data.stats.high?'Начните с операций высокого риска':'Изучите результаты'
 $('#next-text').textContent=recommended?(recommended.kind?recommended.reason:`${recommended.transactions.length} переводов связаны по времени и суммам. Проверьте путь денег.`):data.stats.high?`${data.stats.high} операций с высоким приоритетом проверки.`:'Высокий риск не найден. При необходимости изучите остальные операции.'
 $('#next-case').textContent=best>=0?'Открыть расследование →':'Посмотреть операции →'
 $('#next-case').onclick=()=>{if(best>=0){activeCase=best;navigate('routes')}else{ $('#filter').value=data.stats.high?'high':'all';$('#search').value='';page=0;renderRows();navigate('transactions')}}
 $('#export-main').onclick=()=>$('#download').click()
 navigate('overview')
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
 if(!data||!investigationAt(activeCase)){return}
 if($('#route-select'))$('#route-select').value=activeCase
 const c=investigationAt(activeCase),state=caseNotes.get(activeCase)||{status:'Новое',note:''}
 const div=document.createElement('div');div.id='case-fields';div.className='panel'
 div.innerHTML=`<h2>Решение аналитика</h2><p>Оставьте заметку и выберите статус проверки.</p>
 <label>Статус <select id="case-status">${['Новое','На проверке','Требует уточнения','Объяснено','Завершено'].map(x=>`<option ${state.status===x?'selected':''}>${x}</option>`).join('')}</select></label>
 <label class="note-label">Заметка аналитика<textarea id="case-note" maxlength="2000" rows="3" placeholder="Что нужно уточнить?">${esc(state.note)}</textarea></label>
 <button id="case-print" class="outline">Подготовить отчёт для PDF</button><small> Статус и заметки живут только в текущем окне.</small>`
 box.append(div)
 const saveNote=()=>caseNotes.set(activeCase,{status:$('#case-status').value,note:$('#case-note').value})
 $('#case-status').onchange=saveNote;$('#case-note').oninput=saveNote
 $('#case-print').onclick=()=>printSheet(c.transactions.map(id=>lookup.get(id)),`Расследование ${activeCase+1} · ${c.title}`,caseNotes.get(activeCase),c.kind?[]:c.accounts,c.reason)
}
function printSheet(rows,title,state,accounts=[],description=''){
 $('#print-sheet').innerHTML=`<h1>Trace · ${esc(title)}</h1><p>Учебные данные. Приоритет проверки; решение принимает аналитик.</p>
 ${description?`<p>${esc(description)}</p>`:accounts.length?`<div class="print-route">${accounts.map((id,i)=>`<span>${esc(id)}</span>${rows[i]?`<small> → ${money(rows[i].amount)} → </small>`:''}`).join('')}</div>`:`<svg viewBox="0 0 850 540" width="100%">${$('#graph').innerHTML}</svg>`}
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
// In-line guidance: no modal overlay, no automatic scrolling during ordinary use.
let guideIndex=-1,guideTarget=null
const guideSteps=[
 {view:'overview',target:'#next-action',title:'Начните с главного',text:'Здесь Trace предлагает первый шаг проверки. Четыре числа выше описывают весь набор данных.'},
 {view:'transactions',target:'.toolbar',title:'Найдите нужную операцию',text:'Фильтр показывает риск, поиск находит ID, дату или счёт. Нажмите строку, чтобы открыть причины.'},
 {view:'routes',target:'#route-select',title:'Проследите переводы',text:'Выберите маршрут и нажмите «Воспроизвести». На каждом шаге видны сумма, счёт и время.'},
 {view:'network',target:'.graph-controls',title:'Изучите связи',text:'Выберите счёт и глубину. Стрелки ведут от отправителя к получателю; на них можно нажать.'},
 {view:'overview',target:'#export-main',title:'Сохраните оценки',text:'Скачайте results.csv со всеми операциями и оценками. Это тот же результат, который виден в таблице.'}
]
function closeGuide(){
 if(guideTarget)guideTarget.classList.remove('guided')
 guideTarget=null;guideIndex=-1;$('#guide').hidden=true
}
function showGuide(index){
 if(!data)return
 if(guideTarget)guideTarget.classList.remove('guided')
 guideIndex=index
 const step=guideSteps[index]
 navigate(step.view,true)
 guideTarget=$(step.target)||$('#'+step.view)
 guideTarget.classList.add('guided')
 $('#guide').hidden=false
 $('#guide-step').textContent=`Шаг ${index+1} из ${guideSteps.length}`
 $('#guide-title').textContent=step.title
 $('#guide-text').textContent=step.view==='routes'&&investigationAt(activeCase)?.kind?'Откройте карту или нажмите перевод, чтобы проверить факты.':step.view==='routes'&&!data.routes.length?'В текущих данных нет подходящего маршрута. Следующий шаг покажет связи счетов.':step.text
 $('#guide-back').disabled=index===0
 $('#guide-next').textContent=index===guideSteps.length-1?'Готово':'Далее'
 guideTarget.scrollIntoView({block:'nearest', behavior:'auto'})
}
$('#help').onclick=()=>{if(data)showGuide(0);else{$('#choose-file').focus();$('#dropzone').classList.add('guided');setTimeout(()=>$('#dropzone').classList.remove('guided'),1800)}}
$('#guide-skip').onclick=()=>{closeGuide();$('#help').focus()}
$('#guide-back').onclick=()=>{if(guideIndex>0)showGuide(guideIndex-1)}
$('#guide-next').onclick=()=>{if(guideIndex<guideSteps.length-1)showGuide(guideIndex+1);else{closeGuide();$('#help').focus()}}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&guideIndex>=0){closeGuide();$('#help').focus()}})
function setBusy(busy){
 document.body.classList.toggle('busy',busy)
 for(const id of ['choose-file','demo','case-data','replace-data','file'])$('#'+id).disabled=busy
 $('#dropzone').setAttribute('aria-busy',String(busy))
}
async function load(file,source='case'){
 const request=++requestId
 ++labelRequest
 closeGuide()
 navigate('overview')
 $('#notice').textContent='Читаем файл и рассчитываем оценки…'
 setBusy(true)
 try{
  if(file?.size>4000000)throw Error('Загрузите CSV до 4 МБ.')
  let csv
  if(file)csv=await file.text()
  else{
   const url=source==='case'?'/demo.csv':source==='contrast'?'/contrast.csv':'/sample.csv'
   const response=await fetch(url,{cache:'no-store'})
   if(!response.ok)throw Error(source==='case'?'Файл кейса не найден. Выберите CSV на компьютере.':'Не удалось открыть учебный пример.')
   csv=await response.text()
  }
  const result=await post('/analyse',{csv})
  if(request!==requestId){if(result.session)post('/clear',{session:result.session}).catch(()=>{});return}
  if(data?.session)post('/clear',{session:data.session}).catch(()=>{})
  data=result;page=0;selectedChain=null;selectedGroup=null;markedAccounts.clear();caseNotes.clear();activeCase=0
  $('#filter').value='all';$('#search').value='';$('#depth').value='1'
  $('#summary-result').textContent=''
  $('#quality-result').textContent='Загрузите метки для текущего файла.'
  $('#quality-result').classList.add('empty')
  $('#crypto-result').textContent='Загрузите связи для текущего файла.'
  $('#crypto-result').classList.add('empty')
  $('#filename').textContent=file?.name||(source==='case'?'Файл кейса · transactions.csv':source==='contrast'?'Учебные пары · 26 переводов':'Учебный пример')
  $('#contrast-help').hidden=source==='contrast'
  $('#notice').textContent=''
  render()
  if(source==='contrast'){
   navigate('quality')
   const check=++labelRequest
   try{
    const response=await fetch('/contrast-labels.csv',{cache:'no-store'})
    if(!response.ok)throw Error('Не удалось открыть учебные метки.')
    const report=await post('/metrics',{session:result.session,csv:await response.text(),include_review:true})
    if(request!==requestId||check!==labelRequest||data!==result)return
    renderReview(report)
    const tip=document.createElement('p')
    tip.textContent='Учебный пример. Откройте B01 среди ложных тревог. У A01 и B01 одинаковые суммы и сроки. В первом случае клиент оспорил перевод, во втором подтвердил договор. Из CSV этого не узнать.'
    $('#quality-result').prepend(tip)
   }catch(err){
    if(request===requestId&&check===labelRequest&&data===result)$('#quality-result').textContent=err.message
   }
  }
 }catch(err){if(request===requestId)$('#notice').textContent=err.message+(data?' Показаны предыдущие данные.':'')}
 finally{if(request===requestId)setBusy(false)}
}
$('#file').onchange=e=>{if(e.target.files[0])load(e.target.files[0]);e.target.value=''}
$('#choose-file').onclick=$('#replace-data').onclick=()=>$('#file').click()
$('#demo').onclick=()=>load(null,'sample')
$('#case-data').onclick=()=>load(null,'case')
$('#clear-data').onclick=async()=>{
 if(!data)return
 if(!confirm('Очистить текущий набор, заметки и оценки?'))return
 ++requestId;++labelRequest;stopReplay();closeGuide();const previous=data
 data=null;lookup.clear();caseNotes.clear();markedAccounts.clear();selectedChain=null;selectedGroup=null
 if(previous.session)post('/clear',{session:previous.session}).catch(()=>{})
 document.body.classList.remove('ready');setBusy(false)
 $('#filename').textContent='Нет данных';$('#notice').textContent='Данные очищены.'
 $('#detail').close();navigate('overview');$('#choose-file').focus()
}
for(const type of ['dragenter','dragover']){
 $('#dropzone').addEventListener(type,e=>{e.preventDefault();if(!document.body.classList.contains('busy'))$('#dropzone').classList.add('dragging')})
}
$('#dropzone').addEventListener('dragleave',e=>{if(!$('#dropzone').contains(e.relatedTarget))$('#dropzone').classList.remove('dragging')})
document.addEventListener('dragover',e=>{e.preventDefault()})
document.addEventListener('drop',e=>{
 e.preventDefault();$('#dropzone').classList.remove('dragging')
 if(!document.body.classList.contains('busy')&&e.dataTransfer.files.length===1)load(e.dataTransfer.files[0])
 else if(e.dataTransfer.files.length>1)$('#notice').textContent='Выберите один CSV-файл.'
})
async function start(){
 try{
  const response=await fetch('/source.json',{cache:'no-store'})
  if(!response.ok)throw Error()
  const source=await response.json()
  $('#case-data').hidden=!source.case_available
  if(location.hash==='#contrast')await load(null,'contrast')
  else if(source.case_available)await load(null,'case')
 }catch{$('#notice').textContent='Сервер недоступен. Запустите python3 app.py и обновите страницу.'}
}
start()
