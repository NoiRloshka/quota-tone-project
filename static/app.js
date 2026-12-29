let data=null,page=0,selectedChain=null,markedAccounts=new Set(),transactionReviews=new Map();const $=s=>document.querySelector(s);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const plainReason=s=>String(s).replace(/Isolation Forest, процентиль необычности (\d+(?:\.\d+)?)/g,'Необычность среди операций: $1 из 100');const money=n=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(n)+' ₸';
function navigate(id,fromGuide=false){
 if(!data&&id!=='overview')return
 if(!fromGuide)closeGuide()
 stopReplay()
 document.querySelectorAll('.view,.nav').forEach(x=>{x.classList.remove('active');x.removeAttribute('aria-current')})
 $('#'+id).classList.add('active')
 const nav=document.querySelector(`.nav[data-view="${id}"]`);nav.classList.add('active');nav.setAttribute('aria-current','page')
 $('#breadcrumb').textContent={overview:'Главная',routes:'Расследования',transactions:'Риски',network:'Карта связей',assistant:'ИИ-ассистент',queue:'На проверке',settings:'Настройки',crypto:'Криптосвязи',quality:'Качество модели',method:'Методика'}[id]
 $('#advanced-nav').open=false
 if(data&&id==='routes'){renderCase();showRoute(activeCase)}
 if(data&&id==='network'){drawGraph()}
 if(data&&id==='queue'){renderQueue()}
 if(data&&id==='assistant'){
  $('#assistant-account').value=$('#account').value
  if(!assistantTarget)$('#assistant-context').textContent='Счёт '+$('#account').value
  renderAssistantEvidence()
  renderChat()
  paintAssistantStatus()
 }
 window.scrollTo(0,0)
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>navigate(b.dataset.view));
// Capture before controls rerender; keyboard clicks originate at the centre.
document.addEventListener('click',e=>{
 const button=e.target.closest('button')
 if(!button||button.disabled||!button.matches('.primary,.outline,.nav,.priority-row,.risk-filters button,.distribution-item,.pagination button,#theme,.entry,.episode-row,.crawler-entry,.crawler-finding')||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const rect=button.getBoundingClientRect(),x=e.detail?e.clientX-rect.left:rect.width/2,y=e.detail?e.clientY-rect.top:rect.height/2
 const size=2*Math.hypot(Math.max(x,rect.width-x),Math.max(y,rect.height-y))
 const ripple=document.createElement('i');ripple.className='click-ripple';ripple.setAttribute('aria-hidden','true')
 ripple.style.cssText='width:'+size+'px;height:'+size+'px;left:'+x+'px;top:'+y+'px'
 button.append(ripple);setTimeout(()=>ripple.remove(),550)
},true)

function displayDate(value){const [date,time='']=String(value).split(' ');return date.split('-').reverse().join('.')+' '+time.slice(0,5)}
const channelName=value=>({mobile:'Мобильный банк',atm:'Банкомат',card:'Карта',web:'Веб-банк'}[value]||value)
const reviewLabels={new:'Не просмотрено',pending:'На проверке',clarify:'Требует уточнения',explained:'Объяснено'}
const txReview=id=>transactionReviews.get(id)||{status:'new',note:''}
const filterIds=['tx-channel','tx-city','tx-hour','tx-min','tx-review-filter']
function resetTableFilters(){
 $('#search').value='';$('#filter').value='all';$('#tx-sort').value='risk'
 for(const id of filterIds)$('#'+id).value=id==='tx-min'?'0':''
 page=0
}
function prepareTableFilters(){
 const options=(values,title,label=x=>x)=>'<option value="">'+title+'</option>'+[...new Set(values)].sort((a,b)=>a.localeCompare(b,'ru')).map(x=>`<option value="${esc(x)}">${esc(label(x))}</option>`).join('')
 $('#tx-channel').innerHTML=options(data.rows.map(r=>r.channel),'Все каналы',channelName)
 $('#tx-city').innerHTML=options(data.rows.map(r=>r.city),'Все города')
 $('#tx-hour').innerHTML=options(Array.from({length:24},(_,i)=>String(i).padStart(2,'0')),'Любое время',x=>x+':00–'+x+':59')
}
function filteredTransactions(rows,filters,reviews=transactionReviews){
 const {term='',risk='all',channel='',city='',hour='',min=0,status='',sort='risk'}=filters
 const q=term.trim().toLowerCase()
 const exactTx=rows.find(r=>r.transaction_id.toLowerCase()===q)
 const exactAccount=rows.some(r=>r.sender_account.toLowerCase()===q||r.receiver_account.toLowerCase()===q)
 const matches=r=>!q||(exactTx?r.transaction_id===exactTx.transaction_id:exactAccount?r.sender_account.toLowerCase()===q||r.receiver_account.toLowerCase()===q:[r.transaction_id,r.sender_account,r.receiver_account,r.timestamp,displayDate(r.timestamp),String(r.amount),money(r.amount),r.city,channelName(r.channel)].some(x=>x.toLowerCase().includes(q)))
 const compare={risk:(a,b)=>b.risk_score-a.risk_score,recent:(a,b)=>b.timestamp.localeCompare(a.timestamp),amount:(a,b)=>b.amount-a.amount,unusual:(a,b)=>b.ml_percentile-a.ml_percentile}
 return rows.filter(r=>matches(r)&&(!risk||risk==='all'||(risk==='high'?r.risk_score>=70:risk==='medium'?r.risk_score>=40&&r.risk_score<70:r.risk_score<40))&&(!channel||r.channel===channel)&&(!city||r.city===city)&&(!hour||r.timestamp.slice(11,13)===hour)&&r.amount>=min&&(!status||(reviews.get(r.transaction_id)?.status||'new')===status)).sort((a,b)=>(compare[sort]||compare.risk)(a,b)||b.risk_score-a.risk_score||a.transaction_id.localeCompare(b.transaction_id))
}
function renderRows(){
 if(!data)return
 const f=$('#filter').value
 document.querySelectorAll('[data-risk-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.riskFilter===f)))
 const filters={term:$('#search').value,risk:f,channel:$('#tx-channel').value,city:$('#tx-city').value,hour:$('#tx-hour').value,min:Number($('#tx-min').value)||0,status:$('#tx-review-filter').value,sort:$('#tx-sort').value}
 const rows=filteredTransactions(data.rows,filters)
 const n=[filters.channel,filters.city,filters.hour,filters.min,filters.status].filter(Boolean).length
 $('#filter-count').textContent=n;$('#filter-count').hidden=!n
 $('#transaction-table').classList.toggle('show-raw',Boolean($('#tx-full').checked))
 const pages=Math.max(1,Math.ceil(rows.length/25));page=Math.min(page,pages-1)
 $('#count').textContent='Найдено: '+rows.length+' из '+data.rows.length
 $('#table-empty').style.display=rows.length?'none':'block';$('#table-empty').textContent='Ничего не найдено. Попробуйте другой номер или сбросьте фильтры.'
 $('#rows').innerHTML=rows.slice(page*25,page*25+25).map(r=>{
 const review=txReview(r.transaction_id)
 return `<tr data-id="${esc(r.transaction_id)}" tabindex="0" aria-label="Открыть операцию ${esc(r.transaction_id)}"><td><b>${esc(r.transaction_id)}</b>${review.status!=='new'||review.note?`<small class="row-review">${reviewLabels[review.status]}</small>`:''}</td><td><span class="transfer-from">${esc(r.sender_account)}</span> <span class="transfer-arrow" aria-label="на счёт">→</span> <span class="transfer-to">${esc(r.receiver_account)}</span></td><td>${esc(displayDate(r.timestamp))}</td><td>${money(r.amount)}</td><td><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score}/100 · ${esc(r.risk_level)}</span>${filters.sort==='unusual'?`<small class="row-review">Необычность: ${r.ml_percentile}/100</small>`:''}</td><td>${esc(plainReason(r.reasons[0]))}</td><td class="raw-fields">${esc(channelName(r.channel))} · ${esc(r.city)}<br>Счёту ${r.sender_account_age_days} дн.</td></tr>`
 }).join('')
 $('#rows').querySelectorAll('tr').forEach(row=>{row.onclick=()=>inspect(row.dataset.id);row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();row.click()}}})
 $('#pagination').innerHTML=`<button id="prev" aria-label="Предыдущая страница" ${page===0?'disabled':''}>←</button><span>Страница ${page+1} из ${pages}</span><button id="next" aria-label="Следующая страница" ${page>=pages-1?'disabled':''}>→</button>`
 $('#prev').onclick=()=>{page--;renderRows()};$('#next').onclick=()=>{page++;renderRows()}
}
$('#search').oninput=$('#filter').onchange=()=>{page=0;renderRows()}
for(const id of [...filterIds,'tx-sort','tx-full'])$('#'+id).onchange=()=>{page=0;renderRows()}
$('#reset-filters').onclick=()=>{resetTableFilters();renderRows()}
$('#recent-risk').onclick=()=>{resetTableFilters();$('#filter').value='high';$('#tx-sort').value='recent';renderRows();navigate('transactions')}
$('#download').onclick=()=>{if(!data){alert('Сначала загрузите данные.');return}let csv='transaction_id,risk_score\n'+data.rows.map(r=>`${'"'+r.transaction_id.replace(/"/g,'""')+'"'},${r.risk_score}`).join('\n')+'\n';const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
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
 renderMarks()
 const center=$('#account').value, depth=Number($('#depth').value)
 const mode=selectedChain?'route':selectedGroup?'group':'neighbors'
 $('#network-search').value=center;$('#network-suggestions').hidden=true
 $('#graph-high-only').disabled=mode==='route'
 const onlyHigh=mode!=='route'&&$('#graph-high-only').checked
 const graphRows=onlyHigh?data.rows.filter(r=>r.risk_score>=70):data.rows
 const distance=new Map([[center,0]])
 for(let hop=1;hop<=depth;hop++){
  for(const r of graphRows){
   if(distance.get(r.sender_account)===hop-1&&!distance.has(r.receiver_account))distance.set(r.receiver_account,hop)
   if(distance.get(r.receiver_account)===hop-1&&!distance.has(r.sender_account))distance.set(r.sender_account,hop)
  }
 }
 let all=mode==='route'?[...new Set(selectedChain.accounts)]:mode==='group'?selectedGroup.accounts:[...distance.keys()]
 const priority=(a,b)=>(distance.get(a)??99)-(distance.get(b)??99)||data.accounts[b].risk_score-data.accounts[a].risk_score||a.localeCompare(b)
 // A truncated reunion must retain its two terminal accounts.
 let nodes=mode==='route'?(selectedChain.kind==='reunion'?
  [...all.filter(n=>selectedChain.roles[n]!=='Посредник'),...all.filter(n=>selectedChain.roles[n]==='Посредник')].slice(0,8):
  all.slice(0,18)):[center,...all.filter(x=>x!==center).sort(priority)].slice(0,18)
 // On two-hop maps reserve space for actual second-hop neighbours. Never
 // display an indirect node without a visible connecting first-hop node.
 if(mode==='neighbors'&&depth===2){
  const inner=all.filter(n=>distance.get(n)===1).sort(priority).slice(0,8),innerSet=new Set(inner)
  const connected=new Set()
  for(const r of graphRows){
   if(innerSet.has(r.sender_account))connected.add(r.receiver_account)
   if(innerSet.has(r.receiver_account))connected.add(r.sender_account)
  }
  const outer=all.filter(n=>distance.get(n)===2&&connected.has(n)).sort(priority).slice(0,9)
  nodes=[center,...inner,...outer]
 }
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
 const edges=graphRows.filter(r=>set.has(r.sender_account)&&set.has(r.receiver_account)&&(mode!=='route'||selectedChain.transactions.includes(r.transaction_id)))
 const grouped=new Map()
 for(const r of edges){
  const key=JSON.stringify([r.sender_account,r.receiver_account]),list=grouped.get(key)||[]
  list.push(r);grouped.set(key,list)
 }
 const visible=[...grouped.values()].sort((a,b)=>Math.max(...b.map(r=>r.risk_score))-Math.max(...a.map(r=>r.risk_score))).slice(0,60)
 const svg=$('#graph')
 let html='<defs>'+['high','medium','low'].map(k=>`<marker id="arrow-${k}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="${k==='high'?'var(--risk-red)':k==='medium'?'var(--risk-amber)':'var(--muted)'}"/></marker>`).join('')+'</defs>'
 visible.forEach((list,index)=>{
  const e=list[0],[x,y]=pos.get(e.sender_account),[x2,y2]=pos.get(e.receiver_account)
  const dx=x2-x,dy=y2-y,len=Math.hypot(dx,dy),ux=len?dx/len:0,uy=len?dy/len:0
  const reverse=grouped.has(JSON.stringify([e.receiver_account,e.sender_account]))
  const curve=len&&reverse?26:0
  const path=len?`M${x+ux*22},${y+uy*22} Q${(x+x2)/2-uy*curve},${(y+y2)/2+ux*curve} ${x2-ux*25},${y2-uy*25}`:`M${x-13},${y-14} C${x-65},${y-80} ${x+65},${y-80} ${x+13},${y-14}`
  const score=Math.max(...list.map(r=>r.risk_score)),risk=score>=70?'high':score>=40?'medium':'low'
  const color=risk==='high'?'var(--risk-red)':risk==='medium'?'var(--risk-amber)':'var(--muted)'
  const total=list.reduce((sum,r)=>sum+r.amount,0)
  const label=`Счёт ${e.sender_account} → ${e.receiver_account}: ${list.length} переводов, всего ${money(total)}, максимальный риск ${score}/100`
  html+=`<g class="edge" role="button" tabindex="0" aria-label="${esc(label)}" data-edge="${index}"><path d="${path}" fill="none" stroke="transparent" stroke-width="22"/><path class="edge-line" d="${path}" fill="none" stroke="${color}" stroke-opacity="${risk==='low'?.6:.9}" stroke-width="${mode==='route'?2.8:1.5+Math.min(2,list.length/4)}" marker-end="url(#arrow-${risk})"/><title>${esc(label)}</title>${$('#graph-amounts').checked&&index<8&&len?`<text class="edge-amount" x="${(x+x2)/2-uy*curve/2}" y="${(y+y2)/2+ux*curve/2-8}" text-anchor="middle">${esc(money(total))}</text>`:''}</g>`
 })
 nodes.forEach(n=>{
  const [x,y]=pos.get(n),score=data.accounts[n].risk_score,color=score>=70?'#bf654f':score>=40?'#bd9658':'#7c9b86'
  html+=`<g class="node" data-id="${esc(n)}" tabindex="0" role="button" aria-label="${n===center?'Выбранный счёт':'Счёт'} ${esc(n)}, риск ${score} из 100">${n===center?`<circle cx="${x}" cy="${y}" r="26" fill="none" stroke="var(--accent)" stroke-width="2" opacity=".65"/>`:''}<circle cx="${x}" cy="${y}" r="19" fill="${color}" stroke="${n===center?'var(--accent)':'var(--paper)'}" stroke-width="${n===center?3:2}"/><text x="${x}" y="${y+5}" fill="#151821" font-weight="750" text-anchor="middle" font-size="14">${score}</text><text class="graph-node-label" x="${x}" y="${y+39}" fill="currentColor" text-anchor="middle" font-size="14" font-weight="${n===center?'750':'600'}">${esc(n.length>16?n.slice(0,13)+'…':n)}</text><title>Счёт ${esc(n)} · риск ${score}/100</title></g>`
 })
 if(selectedChain?.roles&&nodes.length<=8){
  for(const n of nodes){
   const [x,y]=pos.get(n)
   html+=`<text x="${x}" y="${y-29}" fill="currentColor" font-size="13" text-anchor="middle">${esc(selectedChain.roles[n])}</text>`
  }
 }
 svg.innerHTML=html
 const xs=[...pos.values()].map(p=>p[0]),ys=[...pos.values()].map(p=>p[1])
 const w=Math.max(420,Math.max(...xs)-Math.min(...xs)+154),h=Math.max(290,Math.max(...ys)-Math.min(...ys)+146)
 graphBounds={x:(Math.min(...xs)+Math.max(...xs)-w)/2,y:(Math.min(...ys)+Math.max(...ys)-h)/2+10,w,h}
 applyGraphView()
 const bind=(el,action)=>{el.onclick=action;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();action()}}}
 svg.querySelectorAll('.node').forEach(n=>bind(n,()=>openAccount(n.dataset.id)))
 svg.querySelectorAll('.edge').forEach(el=>bind(el,()=>{
  const list=visible[+el.dataset.edge]
  if(list.length===1){inspect(list[0].transaction_id);return}
  $('#edge-list').innerHTML=`<div class="panel-heading"><div><h2>Переводы между счетами (${list.length})</h2><p>${esc(list[0].sender_account)} → ${esc(list[0].receiver_account)} · всего ${money(list.reduce((n,r)=>n+r.amount,0))}</p></div><button class="text-link" id="edge-close">Закрыть список</button></div>`+list.slice(0,30).map(r=>`<button class="entry" data-tx="${esc(r.transaction_id)}"><b>${esc(r.transaction_id)}</b><span>${esc(r.timestamp)}</span><span>${money(r.amount)}</span><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score}/100</span></button>`).join('')+(list.length>30?'<p>Показаны первые 30. Остальные доступны в разделе «Риски».</p>':'')
  $('#edge-close').onclick=()=>{$('#edge-list').hidden=true}
  $('#edge-list').hidden=false;$('#edge-list').scrollIntoView({block:'nearest'})
 }))
 $('#edge-list').hidden=true
 $('#graph-context').innerHTML=`<div class="graph-context"><span>${mode==='route'?esc(selectedChain.title):mode==='group'?'Сообщество '+selectedGroup.id:'Окружение счёта'} · ${nodes.length} из ${all.length} счетов · ${visible.length} связей${onlyHigh?' · только высокий риск':''}</span>${mode!=='neighbors'?'<button class="text-link" id="show-neighbors">Показать окружение →</button>':''}</div>${!visible.length?'<p class="hint">В выбранном режиме связей нет. Измените фильтр или выберите другой счёт.</p>':''}${$('#graph-amounts').checked&&visible.length>8?'<p class="hint">Подписаны восемь наиболее рисковых связей. Нажмите любую линию для полной суммы.</p>':''}`
 if($('#show-neighbors'))$('#show-neighbors').onclick=()=>openAccount(center)
 $('#depth').disabled=mode!=='neighbors'
 $('#mark-account').textContent=markedAccounts.has(center)?'✓ Отмечено для проверки':'Отметить для проверки'
 const a=data.accounts[center],group=data.communities.find(g=>g.accounts.includes(center))
 const related=data.rows.filter(r=>r.sender_account===center||r.receiver_account===center).sort((a,b)=>b.risk_score-a.risk_score)
 $('#account-detail').innerHTML=`<small>Выбранный счёт</small><div class="account-id-heading"><h2>${esc(center)}</h2><button class="text-link" data-copy="${esc(center)}">Копировать</button></div><p><span class="pill risk-${a.risk_score>=70?'high':a.risk_score>=40?'medium':'low'}">${a.risk_level} риск · ${a.risk_score}/100</span></p>${accountContext(center)}<div class="account-flow-counts"><div><small>Входящие</small><b>${a.incoming}</b></div><div><small>Исходящие</small><b>${a.outgoing}</b></div></div><p>${esc(plainReason(a.reasons[0]))}</p>${group?`<button class="text-link" data-group="${group.id}">Сообщество ${group.id} · ${group.size} счетов</button>`:''}${all.length>nodes.length||grouped.size>visible.length?'<p class="hint">Часть связей скрыта для читаемости. Все переводы доступны в списке.</p>':''}`
 $('#graph-related').innerHTML=`<h3>Операции счёта</h3>${related.slice(0,4).map(r=>`<button class="evidence-link" data-tx="${esc(r.transaction_id)}"><span><b>${esc(r.transaction_id)}</b><small>${r.sender_account===center?'Исходящий':'Входящий'} · ${money(r.amount)}</small></span><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score}/100</span></button>`).join('')}<button class="text-link" data-filter-account="${esc(center)}">Все операции счёта (${related.length}) →</button>`
}
function relevant(){if(!data||!$('#account').value)throw Error('Сначала загрузите данные и выберите счёт.');let id=$('#account').value;return {id,account:data.accounts[id],rows:data.rows.filter(x=>x.sender_account===id||x.receiver_account===id).sort((a,b)=>b.risk_score-a.risk_score)}}
function save(name,text){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
function csvCell(value){let s=String(value??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
$('#report').onclick=()=>{try{let {id,account,rows}=relevant();let lines=[['Счёт',id],['Оценка счёта',account.risk_score],['Примечание','Подсказка аналитику, не обвинение'],[],['transaction_id','timestamp','sender_account','receiver_account','amount','risk_score','reasons'],...rows.map(r=>[r.transaction_id,r.timestamp,r.sender_account,r.receiver_account,r.amount,r.risk_score,r.reasons.join('; ')])];save('account-report.csv','\ufeff'+lines.map(line=>line.map(csvCell).join(',')).join('\r\n'))}catch(e){alert(e.message)}};
let assistantTarget=null,assistantStatus={provider:'ollama',ready:false,reason:'unavailable'},assistantBusy=false,offlineSnapshot=false
let chatMessages=[],chatRefs=[],chatBusy=false,chatThread=newThreadId(),mentionFromText=false,activeSpider=null,chatPresentation=null,chatRevealTimer=0,chatRevealId=0,chatSilkFrame=0
function newThreadId(){return 'trace-'+Date.now()+'-'+Math.random().toString(36).slice(2)}
function chatReady(){return !offlineSnapshot&&['ollama','remote'].includes(assistantStatus.provider)&&assistantStatus.ready&&assistantStatus.chat_supported===true}
function paintAssistantStatus(){
 const s=assistantStatus
 const label=offlineSnapshot?'ИИ доступен в серверной версии':s.provider==='remote'?(s.ready?'Trace AI · '+s.model+' · удалённо':'Trace AI не подключён'):s.provider==='openai'?(s.ready?'OpenAI · облачный режим':'OpenAI не настроен'):s.ready?'Ollama · '+s.model:s.reason==='model_missing'?'Модель '+s.model+' не загружена':'Ollama не подключён'
 $('#assistant-status').textContent=chatReady()?label:s.reason==='generation_failed'?'Ошибка Ollama · сводки по правилам':'Без модели · ответы по правилам'
 $('#assistant-status').classList.toggle('connected',chatReady())
 $('#ai-summary').disabled=!s.ready||assistantBusy||offlineSnapshot||s.provider==='remote'
 $('#assistant-help').hidden=s.ready||offlineSnapshot||['openai','remote'].includes(s.provider)
 $('#refresh-ai').hidden=offlineSnapshot
 $('#chat-send').disabled=!data||chatBusy||assistantBusy
 const canCancel=chatBusy&&!!chatPresentation
 $('#chat-new').disabled=chatBusy&&!canCancel
 $('#chat-new').textContent=canCancel?'Отменить ответ':'Новый чат'
 $('#chat-hint').textContent=chatBusy?(chatPresentation?.shown?'Ответ появляется по мере готовности…':'Готовим ответ…'):chatReady()?(s.provider==='remote'?'Удалённо: вопрос и выборка фактов отправятся на Mac участника. Ответ — черновик.':'Локально на вашем компьютере. Ответ — черновик, не решение.'):'Доступны локальные сводки и подсказки без ИИ. Для свободного диалога '+(offlineSnapshot?'запустите Trace с Ollama.':s.provider==='remote'?'подключите Trace AI.':'подключите Ollama.')
}
async function refreshAssistantStatus(){
 if(offlineSnapshot)return
 try{const response=await fetch('/assistant-status',{cache:'no-store'});if(!response.ok)throw Error();assistantStatus=await response.json()}
 catch{assistantStatus={provider:'ollama',ready:false,reason:'unavailable'}}
 paintAssistantStatus()
}
function setAssistantTarget(target=null){
 assistantTarget=target
 const c=target?.scope==='investigation'?investigationAt(target.index):null
 $('#assistant-account').value=$('#account').value
 $('#assistant-context').textContent=target?.scope==='dataset'?'Весь загруженный файл':target?.scope==='transaction'?'Операция '+target.id:c?c.title+' · '+c.transactions.length+' перев.':'Счёт '+$('#account').value
 $('#summary-result').textContent=''
 renderAssistantEvidence()
}
function assistantRows(){
 if(assistantTarget?.scope==='dataset')return {title:'Весь файл',rows:investigationPlan(data).targets}
 const chosen=relevant()
 if(assistantTarget?.scope==='transaction')return {title:'Операция '+assistantTarget.id,rows:[lookup.get(assistantTarget.id)]}
 if(assistantTarget?.scope==='investigation'){
  const c=investigationAt(assistantTarget.index)
  return {title:c.title,rows:c.transactions.map(id=>lookup.get(id))}
 }
 return {title:chosen.id+' · счёт',rows:chosen.rows}
}
function renderAssistantEvidence(){
 if(!data||!$('#account').value)return
 const {rows}=assistantRows()
 if(!rows.length)return
 if(assistantTarget?.scope==='dataset'){
  const plan=investigationPlan(data),network=spiderNetwork(plan.targets)
  $('#assistant-evidence').innerHTML=`<div class="spider-chat-summary"><strong>${plan.total} операций · ${plan.highCount} высокого риска</strong><small>${network.nodes.length} счетов и ${network.edges.length} переводов в показанной сети</small></div><div class="spider-chat-graph"><canvas id="spider-chat-canvas" aria-hidden="true"></canvas><div id="spider-chat-nodes"></div></div><div class="assistant-facts"><small>Операции в сети</small>${plan.targets.map(r=>`<button class="evidence-link" data-tx="${esc(r.transaction_id)}"><span>${esc(r.transaction_id)} <small>${money(r.amount)}</small></span><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score} →</span></button>`).join('')}</div><div class="spider-chat-actions"><button class="outline" id="replay-spider" type="button">Повторить паука</button><button class="outline" id="spider-chat-pdf" type="button">Отчёт PDF</button></div>`
  $('#replay-spider').onclick=openCrawler
  $('#spider-chat-pdf').onclick=()=>printSheet(plan.targets,'Обзор сети переводов',null,[],`Выборка ${plan.targets.length} из ${plan.total} операций. Высокий риск по файлу: ${plan.highCount} на ${money(plan.highAmount)}.`)
  const graph=$('#spider-chat-canvas'),layer=$('#spider-chat-nodes')
  layer.innerHTML=network.nodes.map(n=>`<button class="spider-node ${n.score>=70?'high':n.score>=40?'medium':''}" data-acc="${esc(n.id)}" title="Открыть счёт ${esc(n.id)}" type="button">${esc(n.id)}</button>`).join('')
  const nodeElements=new Map(Array.from(layer.querySelectorAll('[data-acc]'),e=>[e.dataset.acc,e]))
  const draw=()=>{const w=graph.clientWidth,h=graph.clientHeight;if(!w||!h)return;const dpr=Math.min(window.devicePixelRatio||1,2);graph.width=w*dpr;graph.height=h*dpr;const g=graph.getContext('2d');if(!g)return;g.setTransform(dpr,0,0,dpr,0,0);spiderDrawNetwork(g,{network,graphTime:2000,nodeElements},w,h)}
  if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(()=>{if(!graph.isConnected)observer.disconnect();else draw()});observer.observe(graph)}
  requestAnimationFrame(draw)
  return
 }
 const score=Math.max(...rows.map(r=>r.risk_score)),level=score>=70?'high':score>=40?'medium':'low'
 const label={high:'Высокий риск',medium:'Средний риск',low:'Низкий риск'}[level]
 $('#assistant-evidence').innerHTML=`<div class="assistant-score"><span class="score-ring ${level}">${score}</span><div><b>${label} · ${score}/100</b><small>${rows.length} операций в контексте · 100 означает максимальный риск</small></div></div><div class="assistant-facts"><small>Исходные операции для проверки</small>${rows.slice(0,3).map(r=>`<button class="evidence-link" data-tx="${esc(r.transaction_id)}"><span>${esc(r.transaction_id)} <small>${money(r.amount)}</small></span><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_score} →</span></button>`).join('')}</div>`
}
function mentionCandidates(term=''){
 if(!data)return []
 const q=term.trim().toLowerCase()
 const transactions=data.rows.filter(r=>[r.transaction_id,r.sender_account,r.receiver_account,String(r.amount),money(r.amount)].some(x=>x.toLowerCase().includes(q)))
  .sort((a,b)=>Number(b.transaction_id.toLowerCase()===q)-Number(a.transaction_id.toLowerCase()===q)||b.risk_score-a.risk_score)
  .slice(0,5).map(r=>({kind:'transaction',id:r.transaction_id,title:'Операция '+r.transaction_id,detail:money(r.amount)+' · '+r.sender_account+' → '+r.receiver_account,score:r.risk_score}))
 const accounts=Object.values(data.accounts).filter(a=>a.id.toLowerCase().includes(q)).sort((a,b)=>Number(b.id.toLowerCase()===q)-Number(a.id.toLowerCase()===q)||b.risk_score-a.risk_score)
  .slice(0,4).map(a=>({kind:'account',id:a.id,title:'Счёт '+a.id,detail:(a.incoming+a.outgoing)+' входящих и исходящих переводов',score:a.risk_score}))
 return [...transactions,...accounts].sort((a,b)=>Number(b.id.toLowerCase()===q)-Number(a.id.toLowerCase()===q))
}
function renderMentions(){
 const items=mentionCandidates($('#mention-search').value)
 $('#mention-results').innerHTML=items.length?items.map(x=>`<button type="button" class="mention-option" data-mention-kind="${x.kind}" data-mention-id="${esc(x.id)}"><span><b>${esc(x.title)}</b><small>${esc(x.detail)}</small></span><span class="pill risk-${x.score>=70?'high':x.score>=40?'medium':'low'}">${x.score}/100</span></button>`).join(''):'<p class="hint">Нет совпадений. Проверьте номер или сумму.</p>'
}
function openMentions(term='',fromText=false){
 mentionFromText=fromText;$('#mention-picker').hidden=false;$('#mention-search').value=term;renderMentions()
 if(!fromText)$('#mention-search').focus()
}
function addMention(kind,id){
 if(!data||(kind==='transaction'?!lookup.has(id):!Object.prototype.hasOwnProperty.call(data.accounts,id)))return
 if(!chatRefs.some(x=>x.kind===kind&&x.id===id)){
  if(chatRefs.length>=4){$('#chat-hint').textContent='Можно добавить не более четырёх операций или счетов.';return}
  chatRefs.push({kind,id})
 }
 if(mentionFromText)$('#chat-input').value=$('#chat-input').value.replace(/(?:^|\s)@[A-Za-z0-9_.:-]*$/,' ').trimStart()
 $('#mention-picker').hidden=true;mentionFromText=false;renderAttachments();$('#chat-input').focus()
}
function renderAttachments(){
 $('#chat-attachments').innerHTML=chatRefs.map((x,i)=>`<div class="attachment"><button type="button" class="attachment-link" ${x.kind==='transaction'?'data-tx':'data-acc'}="${esc(x.id)}">${x.kind==='transaction'?'Операция':'Счёт'} ${esc(x.id)}</button><button type="button" class="attachment-remove" data-remove-ref="${i}" aria-label="Убрать ${esc(x.id)}">×</button></div>`).join('')
}
function typedRefs(question){
 // Whole identifiers only; explicit chips and typed IDs stay attached for follow-ups.
 const tokens=question.match(/@?[A-Za-z0-9][A-Za-z0-9_.:-]*/g)||[]
 const found=[]
 for(let raw of tokens){
  raw=raw.replace(/^@/,'')
  const options=[...lookup.keys()].filter(x=>x.toLowerCase()===raw.toLowerCase()||x.toLowerCase()===raw.replace(/\.+$/,'').toLowerCase()).map(id=>({kind:'transaction',id}))
  for(const id of Object.keys(data.accounts))if(id.toLowerCase()===raw.toLowerCase()||id.toLowerCase()===raw.replace(/\.+$/,'').toLowerCase())options.push({kind:'account',id})
  if(options.length===1&&!found.some(x=>x.kind===options[0].kind&&x.id===options[0].id))found.push(options[0])
 }
 return found
}
function chatAnswerHTML(text,refs={}){
 return String(text||'').split(/(\b[EA]\d+\b)/g).map(part=>{
  if(!/^[EA]\d+$/.test(part))return esc(part.replace(/\*\*/g,''))
  const ref=Object.prototype.hasOwnProperty.call(refs,part)?refs[part]:null
  return ref?`<button type="button" class="chat-citation" ${ref.kind==='transaction'?'data-tx':'data-acc'}="${esc(ref.id)}" title="Открыть ${ref.kind==='transaction'?'операцию':'счёт'}">${esc(ref.id)}</button>`:'<span class="unverified-ref" title="Ссылка отсутствует в переданных фактах">неподтверждённая ссылка</span>'
 }).join('')
}
// A complete word (with its following whitespace) is the atomic reveal unit.
// Never expose a half-generated E/A reference or invent text while waiting.
function revealUnits(text,complete=false){
 return String(text||'').match(complete?/\S+\s*|\s+/g:/\S+\s+|^\s+/g)||[]
}
function revealHTML(text,m){return m.error?esc(text):chatAnswerHTML(text,m.refs)}
function chatSource(m){
 return m.error?'Не удалось получить ответ':m.local?'Локальная сводка · без ИИ':m.model?'ИИ · '+m.model+' · черновик':'Ожидаем ответ…'
}
function chatProgress(m){
 return m.stopped?'Ответ остановлен':m.finished?'Ответ готов':m.waiting?'Модель занята · ждём…':!m.text?'Готовит ответ…':m.spiderReply?'Плетёт ответ…':'Пишет ответ…'
}
function renderChat(){
 const log=$('#chat-log')
 if(!chatMessages.length){
  log.innerHTML='<div class="chat-empty"><span class="chat-avatar">✦</span><h2>Что хотите выяснить?</h2><p>Спросите о риске, причинах и переводах. Добавьте другие операции или счета через @, чтобы сравнить их.</p></div>'
 }else log.innerHTML=chatMessages.map(m=>m.role==='user'?`<div class="chat-turn user-turn"><div class="chat-user"><div class="chat-text">${esc(m.text)}</div>${m.refs?.length?`<div class="chat-turn-refs">${m.refs.map(x=>`<button type="button" class="chat-citation" ${x.kind==='transaction'?'data-tx':'data-acc'}="${esc(x.id)}">${esc(x.id)}</button>`).join('')}</div>`:''}<small>${esc(m.context||'')}</small></div></div>`:`<div class="chat-turn model-turn ${m.spiderReply?'woven-turn':''}" data-reveal-id="${m.id||''}">${m.spiderReply?'<div class="weave-avatar"><canvas class="weave-ghost" width="176" height="164" aria-hidden="true"></canvas></div><canvas class="weave-silk" aria-hidden="true"></canvas>':'<span class="chat-avatar">✦</span>'}<div class="chat-model"><small class="chat-source">${esc(chatSource(m))}</small><div class="chat-progress" role="status" ${!m.id||m.finished&&!m.stopped?'hidden':''}>${esc(chatProgress(m))}</div><div class="chat-text ${m.id&&!m.finished?'revealing':''}" ${m.id&&!m.finished?'aria-live="off"':''}>${revealHTML(m.id?m.shown:m.text,m)}</div><small class="chat-limit" ${!m.truncated||!m.finished?'hidden':''}>Ответ достиг лимита длины. Можно задать уточняющий вопрос.</small></div></div>`).join('')
 if(chatBusy&&!chatPresentation)log.insertAdjacentHTML('beforeend','<div class="chat-turn model-turn"><span class="chat-avatar">✦</span><div class="ai-loading"><span class="loading-dot"></span>Готовлю ответ…</div></div>')
 $('#chat-starters').hidden=chatMessages.length>0
 log.setAttribute('aria-busy',chatBusy?'true':'false')
 log.scrollTop=log.scrollHeight
 for(const m of chatMessages)if(m.spiderReply)paintWeaveGhost(chatTurn(m)?.querySelector('.weave-ghost'),0,false)
 if(chatPresentation)startSilkAnimation()
}
function chatTurn(m){return $('#chat-log').querySelector('[data-reveal-id="'+m.id+'"]')}
function stopChatPresentation(){
 if(chatRevealTimer)clearTimeout(chatRevealTimer);chatRevealTimer=0
 if(chatSilkFrame)cancelAnimationFrame(chatSilkFrame);chatSilkFrame=0
 if(chatPresentation){chatPresentation.abort?.abort();chatPresentation=null}
}
function beginChatPresentation({spider=false,abort=null}={}){
 stopChatPresentation()
 const m={role:'assistant',id:++chatRevealId,text:'',shown:'',refs:{},complete:false,finished:false,spiderReply:spider,abort}
 chatPresentation=m;chatMessages.push(m);chatBusy=true
 renderChat();paintAssistantStatus();return m
}
function acceptChatText(m,result,complete=false){
 if(chatPresentation!==m)return
 const next=complete?String(result.text||'').trim():String(result.text||'').trimStart()
 // The server trims its final string. A trailing blank already on screen
 // must not cause the entire answer to be woven again.
 if(complete&&m.shown.trimEnd()===next)m.shown=next
 const reset=!next.startsWith(m.shown)||!!m.local!==!!result.local||!!m.error!==!!result.error||JSON.stringify(m.refs)!==JSON.stringify(result.refs||{})
 Object.assign(m,{waiting:false,text:next,refs:result.refs||{},model:result.model,local:!!result.local,error:!!result.error,truncated:!!result.truncated,complete})
 if(reset){m.shown='';renderChat()}
 else{
  const turn=chatTurn(m)
  if(turn){turn.querySelector('.chat-source').textContent=chatSource(m);turn.querySelector('.chat-progress').textContent=chatProgress(m)}
 }
 scheduleChatReveal()
}
function scheduleChatReveal(){
 if(!chatPresentation||chatRevealTimer)return
 const backlog=chatPresentation.text.length-chatPresentation.shown.length
 chatRevealTimer=setTimeout(revealChatTick,backlog>650?22:backlog>250?30:43)
}
function revealChatTick(){
 chatRevealTimer=0
 const m=chatPresentation;if(!m)return
 const remaining=m.text.slice(m.shown.length),units=revealUnits(remaining,m.complete)
 // Faster when a large response is buffered; slow streaming stays at model speed.
 const count=matchMedia('(prefers-reduced-motion: reduce)').matches?units.length:1
 const chunk=units.slice(0,count).join('')
 if(chunk){
  const log=$('#chat-log'),nearBottom=log.scrollHeight-log.scrollTop-log.clientHeight<85
  m.shown+=chunk
  const el=chatTurn(m)?.querySelector('.chat-text')
  if(el){
   for(const unit of units.slice(0,count)){
    const word=unit.trimEnd(),space=unit.slice(word.length)
    el.insertAdjacentHTML('beforeend',(word?'<span class="woven-word">'+revealHTML(word,m)+'</span>':'')+esc(space))
   }
  }
  if(nearBottom)log.scrollTop=log.scrollHeight
 }
 if(m.complete&&m.shown===m.text){
  m.finished=true;chatPresentation=null;chatBusy=false
  if(activeSpider?.message===m)activeSpider.revealDone=true
  // Keep the last word's animation and all clickable references intact.
  const turn=chatTurn(m)
  if(chatSilkFrame)cancelAnimationFrame(chatSilkFrame);chatSilkFrame=0
  if(turn){
   const el=turn.querySelector('.chat-text');el.classList.remove('revealing');el.removeAttribute('aria-live')
   turn.querySelector('.chat-progress').textContent='Ответ готов';turn.querySelector('.chat-progress').hidden=true
   turn.querySelector('.chat-limit').hidden=!m.truncated
   const silk=turn.querySelector('.weave-silk');if(silk)silk.getContext('2d')?.clearRect(0,0,silk.width,silk.height)
   paintWeaveGhost(turn.querySelector('.weave-ghost'),0,false)
  }
  $('#chat-log').setAttribute('aria-busy','false');paintAssistantStatus();return
 }
 if(units.length>count)scheduleChatReveal()
}
async function readChatStream(payload,signal,handle){
 let response
 // A second tab may still hold the local model. Retry only before a stream
 // starts, never resend a request after any model output has been received.
 for(let attempt=0;attempt<9;attempt++){
  response=await fetch('/chat-stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal})
  if(response.status!==429||attempt===8)break
  await response.body?.cancel()
  handle({type:'waiting'})
  await new Promise((resolve,reject)=>{
   const stop=()=>{clearTimeout(timer);reject(new DOMException('Отменено','AbortError'))}
   const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve()},1000+attempt*150)
   if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true})
  })
 }
 if(!response.ok){const r=await response.json();throw Error(r.error||'Модель недоступна')}
 const reader=response.body.getReader(),decoder=new TextDecoder()
 let buffer=''
 const dispatch=line=>{if(!line.trim())return;const event=JSON.parse(line);if(event.type==='error')throw Error(event.error);handle(event)}
 try{
  for(;;){const {done,value}=await reader.read();if(done)break
   buffer+=decoder.decode(value,{stream:true});let nl
   while((nl=buffer.indexOf('\n'))>=0){dispatch(buffer.slice(0,nl));buffer=buffer.slice(nl+1)}
  }
  buffer+=decoder.decode();dispatch(buffer)
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}
function resetChat(clearServer=false,keepSpider=false){
 if(!keepSpider)cancelSpiderRun()
 stopChatPresentation()
 const previous=chatThread;chatThread=newThreadId();chatRefs=[];chatMessages=[];chatBusy=false
 $('#chat-input').value='';$('#mention-picker').hidden=true;mentionFromText=false
 if(clearServer&&data?.session&&!offlineSnapshot)post('/chat-clear',{session:data.session,thread:previous}).catch(()=>{})
 renderAttachments();renderChat();paintAssistantStatus()
}
function localChatAnswer(question,refs,contextRows){
 const rows=new Map()
 if(refs.length){
  for(const ref of refs){
   const candidates=ref.kind==='transaction'?[lookup.get(ref.id)]:data.rows.filter(r=>r.sender_account===ref.id||r.receiver_account===ref.id).sort((a,b)=>b.risk_score-a.risk_score).slice(0,2)
   for(const r of candidates)if(r)rows.set(r.transaction_id,r)
  }
 }else for(const r of contextRows)if(r)rows.set(r.transaction_id,r)
 const top=[...rows.values()].sort((a,b)=>b.risk_score-a.risk_score).slice(0,4)
 const aliases=Object.fromEntries(top.map((r,i)=>['E'+(i+1),{kind:'transaction',id:r.transaction_id}]))
 const list=top.map((r,i)=>'E'+(i+1)+' · '+money(r.amount)+' · риск '+r.risk_score+'/100. '+plainReason(r.reasons[0])).join('\n')
 let text
 if(/законн|ошиб|ложн|огранич/i.test(question))text='Оценка может быть ложной тревогой: возврат долга, законная крупная покупка или массовая выплата иногда имеют похожие признаки. По CSV нельзя определить назначение или виновность. '+(list?'\n\nПроверьте исходные операции:\n'+list:'')
 else if(/провер|дальше|нача|перв|рекоменд/i.test(question))text=top.length?'Начните с операций, имеющих наибольший балл в выбранных данных:\n'+top.map((r,i)=>'E'+(i+1)+' · '+nextReviewStep(r,[])).join('\n')+'\n\nОценка — приоритет, не доказательство.':'Нет операций в выбранном контексте.'
 else if(/объясн|почему|риск|сч[её]т|операци|сравн|сводк/i.test(question))text=list?'Факты из выбранных данных (до четырёх операций):\n'+list+'\n\nБаллы рассчитаны системой анализа и не являются вероятностью нарушения.':'Нет операций в выбранном контексте.'
 else return {text:'Без языковой модели доступны только сводка риска, порядок проверки и возможные ограничения. Выберите подсказку или спросите, почему операция получила такой риск.',refs:{},local:true}
 return {text,refs:aliases,local:true}
}
async function sendChat(question){
 if(chatBusy||assistantBusy||!data)return
 const typed=typedRefs(question)
 const refs=[...chatRefs]
 for(const r of typed)if(!refs.some(x=>x.kind===r.kind&&x.id===r.id))refs.push(r)
 if(refs.length>4){$('#chat-hint').textContent='Оставьте не более четырёх ссылок в вопросе.';return}
 question=question.trim()
 if(!question&&refs.length)question='Объясни добавленные данные и причины риска.'
 if(!question)return
 if(question.length>1200){$('#chat-hint').textContent='Вопрос должен быть не длиннее 1200 символов.';return}
 if(chatReady()&&assistantStatus.provider==='remote'&&!confirm('Отправить вопрос, до 10 операций с псевдонимами, суммы, признаки и два предыдущих обмена сообщениями на Trace AI ('+(assistantStatus.host||'Mac участника')+')? Не вводите личные данные. Исходный CSV и карта ID не передаются.'))return
 const snapshot=data,thread=chatThread
 chatRefs=refs
 const context=$('#assistant-context').textContent||'Выбранный счёт'
 const payload={session:data.session,thread,question,mentions:refs,account:$('#account').value,provider:assistantStatus.provider,consent:true,...(assistantTarget||{})}
 chatMessages.push({role:'user',text:question,refs:[...refs],context});chatMessages=chatMessages.slice(-24)
 const abort=new AbortController(),m=beginChatPresentation({abort})
 const current=()=>data===snapshot&&thread===chatThread&&chatPresentation===m
 $('#chat-input').value='';$('#mention-picker').hidden=true;mentionFromText=false;renderAttachments()
 if(!chatReady()){
  acceptChatText(m,localChatAnswer(question,refs,assistantRows().rows),true);return
 }
 try{
  if(payload.provider==='ollama'){
   let partial=null,finished=false
   await readChatStream(payload,abort.signal,event=>{
    if(!current())return
    if(event.type==='waiting'){m.waiting=true;const status=chatTurn(m)?.querySelector('.chat-progress');if(status)status.textContent=chatProgress(m)}
    if(event.type==='start'){partial={text:'',model:event.model,refs:event.refs};acceptChatText(m,partial)}
    if(event.type==='delta'&&partial){partial.text+=event.text;acceptChatText(m,partial)}
    if(event.type==='done'){finished=true;acceptChatText(m,event.result,true)}
   })
   if(!finished&&current())throw Error('Ответ не завершён.')
  }else{
   const result=await post('/chat',payload,abort.signal)
   if(current())acceptChatText(m,result,true)
  }
 }catch(e){if(current())acceptChatText(m,{error:true,text:e.message+' Ваш вопрос остался в диалоге. Проверьте подключение и повторите.'},true)}

}
$('#chat-form').onsubmit=e=>{e.preventDefault();sendChat($('#chat-input').value)}
$('#chat-new').onclick=()=>{
 const m=chatPresentation
 if(!m){resetChat(true);return}
 if(activeSpider?.message===m)cancelSpiderRun()
 stopChatPresentation();m.finished=true;m.stopped=true;m.text=m.shown;chatBusy=false
 renderChat();paintAssistantStatus()
}
$('#mention-add').onclick=()=>openMentions()
$('#mention-close').onclick=()=>{$('#mention-picker').hidden=true;mentionFromText=false;$('#chat-input').focus()}
$('#mention-search').oninput=renderMentions
$('#mention-search').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const first=$('#mention-results').querySelector('.mention-option');if(first)addMention(first.dataset.mentionKind,first.dataset.mentionId)}else if(e.key==='Escape')$('#mention-close').click()}
$('#chat-input').oninput=()=>{
 const match=$('#chat-input').value.match(/(?:^|\s)@([A-Za-z0-9_.:-]*)$/)
 if(match)openMentions(match[1],true)
 else if(mentionFromText){$('#mention-picker').hidden=true;mentionFromText=false}
}
$('#chat-input').onkeydown=e=>{
 if(e.isComposing)return
 if(e.key==='Escape'&&!$('#mention-picker').hidden){e.preventDefault();$('#mention-close').click();return}
 if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!$('#mention-picker').hidden){const first=$('#mention-results').querySelector('.mention-option');if(first)addMention(first.dataset.mentionKind,first.dataset.mentionId)}else sendChat($('#chat-input').value)}
}
$('#summary').onclick=()=>{try{const {title,rows}=assistantRows();const top=rows.slice(0,3);$('#summary-result').innerHTML=`<b>Локальная сводка</b><p>${esc(title)} · ${rows.length} перев. ${top.map(r=>`<button class="text-link" data-tx="${esc(r.transaction_id)}">${esc(r.transaction_id)}</button> (${r.risk_score}/100): ${esc(plainReason(r.reasons[0]))}`).join('. ')}.</p><small>По правилам, без языковой модели. Проверьте исходные операции.</small>`}catch(e){alert(e.message)}};
async function post(path,body,signal){let r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal}),result=await r.json();if(!r.ok)throw Error(result.error);return result}
$('#refresh-ai').onclick=refreshAssistantStatus
$('#ai-summary').onclick=async()=>{
 const context=data,chosen=$('#account').value,target=assistantTarget
 const current=()=>context===data&&chosen===$('#account').value&&target===assistantTarget
 if(assistantBusy||offlineSnapshot||!assistantStatus.ready)return
 try{
  relevant()
  const provider=assistantStatus.provider
  if(provider==='openai'&&!confirm('OpenAI получит суммы и рассчитанные признаки учебных операций, без ID счетов и исходного CSV. Продолжить?'))return
  $('#summary-result').innerHTML='<div class="ai-loading"><span class="loading-dot"></span>Модель готовит черновик…</div>'
  assistantBusy=true;paintAssistantStatus()
  const result=await post('/assistant',{session:data.session,account:chosen,provider,consent:true,...(target||{})})
  if(!current())return
  const text=esc(result.text).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\bE[0-9]+\b/g,id=>Object.prototype.hasOwnProperty.call(result.alias_map,id)?`<button class="text-link" data-tx="${esc(result.alias_map[id])}">${esc(result.alias_map[id])}</button>`:id)
  $('#summary-result').innerHTML=`<b>Черновик · ${esc(result.model||provider)}</b><p>${text}</p><small>ИИ может ошибаться. Оценки риска не изменены.</small>`
 }catch(e){if(current()){
  $('#summary').onclick()
  $('#summary-result').insertAdjacentHTML('afterbegin',`<p class="hint">${esc(e.message)} Показана локальная сводка без ИИ.</p>`)
 }}
 finally{assistantBusy=false;paintAssistantStatus()}
};
async function showCrypto(csv,source){
 const initial=data
 try{
  if(!data)throw Error('Сначала загрузите банковские операции.')
  const out=await post('/crypto',{csv,session:data.session})
  if(initial!==data)return
  const rows=out.rows
  $('#crypto-result').classList.remove('empty')
  $('#crypto-result').innerHTML=`<p>${esc(source)}. Загружено связей: ${rows.length}. Криптосвязи не меняют оценки банковских операций.</p>${cryptoLinks(rows)}${cryptoGraph(rows)}<div class="table-wrap"><table><thead><tr><th>Время</th><th>Откуда</th><th>Куда</th><th>Сумма</th></tr></thead><tbody>${rows.slice(0,100).map(r=>`<tr><td>${esc(r.timestamp)}</td><td>${esc(r.from_type)}: ${esc(r.from_id)}</td><td>${esc(r.to_type)}: ${esc(r.to_id)}</td><td>${esc(r.amount)} ${esc(r.asset)}</td></tr>`).join('')}</tbody></table></div>${rows.length>100?'<p>В таблице показаны первые 100 записей.</p>':''}`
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
   <p>Выгрузка использует прежний алгоритм Trace 3.1. У эксперимента своя разметка. Качество на файле организаторов определяет жюри.</p>`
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
   <div class="metric-cards">${[['Точность',r.precision,'Доля верных тревог'],['Полнота',r.recall,'Доля найденных случаев'],['F1',r.f1,'Баланс двух метрик']].map(([title,v,detail])=>`<div class="metric-card"><small>${title}</small><strong>${pct(v)}</strong><div class="metric-track" aria-hidden="true"><i style="width:${v===null?0:100*v}%"></i></div><small>${detail}</small></div>`).join('')}</div>
   <h3 class="matrix-title">Матрица ошибок</h3><div class="matrix-grid"><div></div><small>Отмечено</small><small>Не отмечено</small><small>Подозрительные по меткам</small><div class="matrix-cell good"><strong>${r.tp}</strong><small>Верные тревоги</small></div><div class="matrix-cell error"><strong>${r.fn}</strong><small>Пропуски</small></div><small>Обычные по меткам</small><div class="matrix-cell error"><strong>${r.fp}</strong><small>Ложные тревоги</small></div><div class="matrix-cell good"><strong>${r.tn}</strong><small>Верно исключено</small></div></div>`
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

// Multi-source breadth first search over explicitly supplied directed edges.
// These are structural links, not chronological fund tracing or attribution.
function cryptoReachability(rows,maxDepth=3){
 const forward=new Map(),reverse=new Map(),banks=new Set()
 for(const row of rows){
  const a=row.from_type+':'+row.from_id,b=row.to_type+':'+row.to_id
  if(row.from_type==='bank')banks.add(a)
  if(row.to_type==='bank')banks.add(b)
  if(!forward.has(a))forward.set(a,new Set())
  if(!reverse.has(b))reverse.set(b,new Set())
  forward.get(a).add(b);reverse.get(b).add(a)
 }
 function search(edges,incoming){
  const queue=[...banks].sort().map(k=>[k]),visited=new Set(banks),results=[]
  for(let i=0;i<queue.length;i++){
   const path=queue[i],key=path[path.length-1]
   if(path.length>maxDepth)continue
   for(const next of edges.get(key)||[]){
    if(visited.has(next))continue
    visited.add(next);const trail=[...path,next];queue.push(trail)
    if(next.startsWith('wallet:'))results.push({wallet:next.slice(7),bank:trail[0].slice(5),depth:trail.length-1,incoming,path:incoming?[...trail].reverse():trail})
   }
  }
  return results
 }
 return [...search(forward,false),...search(reverse,true)].sort((a,b)=>a.depth-b.depth||a.wallet.localeCompare(b.wallet))
}
function cryptoLinks(rows){
 const links=cryptoReachability(rows),unique=new Set(links.map(x=>x.wallet)),direct=new Set(links.filter(x=>x.depth===1).map(x=>x.wallet))
 return `<div class="crypto-discovery"><div class="crypto-overview"><div><strong>${unique.size}</strong><small>Связанных кошельков</small></div><div><strong>${direct.size}</strong><small>Прямых связей</small></div><div><strong>${unique.size-direct.size}</strong><small>Через другие кошельки</small></div></div><p>Направленные связи до трёх шагов по загруженным строкам. Это структура, не доказательство движения тех же денег.</p>${links.length?`<details open><summary>Найденные связи (${links.length})</summary><div class="crypto-paths">${links.slice(0,8).map(x=>`<div><span class="pill">${x.depth} шаг.</span><b>${esc(x.path.map(k=>k.slice(k.indexOf(':')+1)).join(' → '))}</b><small>${x.incoming?'В сторону счёта':'От счёта'}</small><button class="text-link" data-acc="${esc(x.bank)}">Счёт →</button></div>`).join('')}</div>${links.length>8?'<small>Показаны первые 8 связей.</small>':''}</details>`:'<p>В импортированном криптофайле не найдено явных направленных связей между счетами и кошельками.</p>'}</div>`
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
 return `<div class="crypto-graph"><svg viewBox="0 0 800 440" role="img" aria-label="Банковские переводы и явно указанные учебные криптосвязи"><defs><marker id="crypto-arrow-bank" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="var(--accent)"/></marker><marker id="crypto-arrow-crypto" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="var(--copper)"/></marker></defs>${links}${nodes}</svg></div><p>Лавандовые линии: банковские переводы. Пунктир: явно заданные криптосвязи. До 16 узлов; суммы разных активов не складываются.</p>`
}

function openCommunity(id){
 const group=data?.communities.find(g=>g.id===id);if(!group)return
 if($('#detail').open)$('#detail').close()
 selectedGroup=group;selectedChain=null;$('#account').value=group.accounts[0];resetGraphView();setAssistantTarget();navigate('network');$('#community-list').open=true;$('#group-select').value=id
}
function renderCommunities(){
 if(!data)return
 const box=$('#community-list'),groups=data.communities
 box.innerHTML=`<summary>Группы связанных счетов (${groups.length})</summary><p>Счета объединены по частоте переводов между ними. Это не доказывает сговор.</p><label>Выбрать группу <select id="group-select"><option value="">Выберите группу</option>${groups.map(g=>`<option value="${g.id}">Группа ${g.id} · ${g.size} счетов</option>`).join('')}</select></label>`
 $('#group-select').onchange=e=>{
  const group=groups.find(g=>g.id===+e.target.value)
  if(!group)return
  openCommunity(group.id)
 }
}

$('#mark-account').onclick=()=>{if(!data||!$('#account').value)return;const id=$('#account').value;if(markedAccounts.has(id))markedAccounts.delete(id);else markedAccounts.add(id);drawGraph();updateQueueCount()};

const paths={
 overview:'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
 routes:'M5 6a3 3 0 1 1 0 .1M8 6H16a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6H15M18 18a3 3 0 1 1 0 .1',
 transactions:'M3 7H21L16 2M21 17H3L8 22',
 network:'M9 5a3 3 0 1 1 0 .1M2 18a3 3 0 1 1 0 .1M16 18a3 3 0 1 1 0 .1M10 8L6 15M14 8L18 15M8 18H16',
 crypto:'M20 9V6H4V20H20V16M4 6L16 2V6M21 10H14V15H21Z',
 quality:'M3 3V21H22M8 16V12M13 16V5M18 16V9',assistant:'M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5Z',
 queue:'M5 3H19V21H5ZM8 8L10 10L14 6M8 15H16',settings:'M3 6H21M3 12H21M3 18H21M8 3V9M16 9V15M11 15V21',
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
 el.insertAdjacentHTML('afterbegin',icon(el.dataset.view))
})
$('#up').innerHTML=icon('up')
function theme(dark){
 document.body.classList.toggle('dark',dark)
 $('#theme').innerHTML=icon(dark?'sun':'moon')
 $('#theme').title=dark?'Светлая тема':'Тёмная тема'
}
function savedTheme(){try{return localStorage.getItem('trace-theme')}catch{return null}}
theme((savedTheme()||'dark')==='dark')
$('#theme').onclick=()=>{
 theme(!document.body.classList.contains('dark'))
 try{localStorage.setItem('trace-theme',document.body.classList.contains('dark')?'dark':'light')}catch{}
}
function setTextSize(large){
 document.body.classList.toggle('large-text',large)
 $('#large-text').checked=large
}
let largeText=false
try{largeText=localStorage.getItem('trace-large-text')==='true'}catch{}
setTextSize(largeText)
$('#large-text').onchange=()=>{setTextSize($('#large-text').checked);try{localStorage.setItem('trace-large-text',String($('#large-text').checked))}catch{}}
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
 resetGraphView()
 const index=route?[...data.routes,...data.episodes].indexOf(route):-1
 setAssistantTarget(index>=0?{scope:'investigation',index}:null)
 navigate('network')
}
function renderMarks(){
 $('#marked').innerHTML=Array.from(markedAccounts,id=>`<button class="outline" data-acc="${esc(id)}">✓ ${esc(id)}</button>`).join('')
}
function queueEntries(){
 if(!data)return []
 const accounts=[...markedAccounts].filter(id=>Object.hasOwn(data.accounts,id)).map(id=>({kind:'account',id,title:id,status:'На проверке',note:'',score:data.accounts[id].risk_score}))
 const txs=[...transactionReviews].filter(([id])=>lookup.has(id)).map(([id,state])=>({kind:'transaction',id,title:id,status:reviewLabels[state.status],note:state.note,score:lookup.get(id).risk_score}))
 const cases=[...caseNotes].filter(([i,state])=>investigationAt(i)&&(state.status!=='Новое'||state.note.trim())).map(([i,state])=>({kind:'case',id:i,title:investigationAt(i).title,status:state.status,note:state.note,score:investigationAt(i).score}))
 return [...accounts,...txs,...cases]
}
function updateQueueCount(){
 const count=queueEntries().filter(e=>!['Объяснено','Завершено'].includes(e.status)).length
 for(const id of ['queue-count','queue-preview-count']){$('#'+id).textContent=count;$('#'+id).hidden=!count}
}
let queueLimit=50
function renderQueue(){
 if(!data)return
 const entries=queueEntries()
 const active=entries.filter(e=>!['Объяснено','Завершено'].includes(e.status)),done=entries.filter(e=>['Объяснено','Завершено'].includes(e.status))
 $('#queue-summary').innerHTML=`<div><b>${active.length}</b><small>Открыто</small></div><div><b>${done.length}</b><small>Объяснено / завершено</small></div>`
 const label={account:'Счёт',transaction:'Операция',case:'Расследование'},attr={account:'data-acc',transaction:'data-tx',case:'data-route'}
 const item=e=>`<button class="queue-row" ${attr[e.kind]}="${esc(e.id)}"><span class="score-ring labeled-score ${e.score>=70?'high':e.score>=40?'medium':'low'}"><span>${e.score}</span><small>риск</small></span><span><small>${label[e.kind]} · ${esc(e.status)}</small><b>${esc(e.title)}</b>${e.note?`<small class="queue-note">${esc(e.note)}</small>`:''}</span><span class="row-arrow" aria-hidden="true">›</span></button>`
 const section=(name,rows)=>rows.length?`<div class="panel queue-group"><h2>${name}</h2>${rows.slice(0,queueLimit).map(item).join('')}${rows.length>queueLimit?`<button class="text-link" id="queue-more-${name==='Открыто'?'active':'done'}">Показать ещё</button>`:''}</div>`:''
 $('#queue-items').innerHTML=entries.length?section('Открыто',active)+section('Завершено',done):'<div class="panel queue-empty"><h2>Пока ничего не отмечено</h2><p>Откройте операцию или счёт и отметьте его для проверки.</p><button class="primary" data-go="transactions">Перейти к операциям</button></div>'
 for(const suffix of ['active','done']){const button=$('#queue-more-'+suffix);if(button)button.onclick=()=>{queueLimit+=50;renderQueue()}}
 $('#queue-export').disabled=!entries.length
 updateQueueCount()
}
$('#queue-export').onclick=()=>{
 const entries=queueEntries()
 if(!entries.length)return
 save('trace-review.csv','\ufeffтип,идентификатор,название,статус,заметка,балл_риска\n'+entries.map(e=>[e.kind,e.kind==='case'?Number(e.id)+1:e.id,e.title,e.status,e.note,e.score].map(csvCell).join(',')).join('\n')+'\n')
}
function nextReviewStep(r,investigations){
 if(investigations.some(x=>x.c.title==='Возврат по кругу'))return 'Уточните основание возврата денег исходному отправителю.'
 if(investigations.some(x=>x.c.kind==='reunion'||!x.c.kind))return 'Проверьте назначение каждого перевода и связи между посредниками.'
 const kind=r.signals[0]?.kind
 if(kind==='repeat')return 'Сопоставьте повторные переводы за период и проверьте, почему сумма разделена.'
 if(kind==='sources')return 'Уточните источники поступлений и назначение последующего перевода.'
 if(kind==='burst')return 'Проверьте назначение серии платежей: это могут быть обычные массовые выплаты.'
 if(kind==='age')return 'Уточните, соответствует ли сумма операции назначению нового счёта.'
 if(kind==='size'||kind==='model')return 'Сравните сумму и обстоятельства операции с предыдущими переводами.'
 return 'Если нужна дополнительная проверка, уточните назначение перевода и связь между участниками.'
}
function inspect(id){
 closeGuide();stopReplay()
 const r=lookup.get(id),dlg=$('#detail');if(!r)return
 const state=txReview(id)
 const routes=[...data.routes,...data.episodes].map((c,i)=>({c,i})).filter(({c})=>c.transactions.includes(id)).sort((a,b)=>Number(!!b.c.kind)-Number(!!a.c.kind))
 dlg.innerHTML=`<button class="outline close" aria-label="Закрыть карточку" title="Закрыть карточку">×</button><small class="detail-kicker">Номер операции</small><div class="account-id-heading detail-id"><h2>${esc(id)}</h2><button class="text-link" data-copy="${esc(id)}">Копировать</button></div>
 <p>${esc(displayDate(r.timestamp))} · ${esc(channelName(r.channel))} · ${esc(r.city)}</p>
 <h1>${money(r.amount)}</h1>
 <div class="transfer-account-cards"><button class="outline" data-acc="${esc(r.sender_account)}"><small>Отправитель</small><b>${esc(r.sender_account)}</b></button><span aria-label="перевод на счёт">→</span><button class="outline" data-acc="${esc(r.receiver_account)}"><small>Получатель</small><b>${esc(r.receiver_account)}</b></button></div>
 <div class="risk-card"><span class="pill risk-${r.risk_score>=70?'high':r.risk_score>=40?'medium':'low'}">${r.risk_level} риск</span><strong>${r.risk_score}<small> / 100</small></strong><meter min="0" max="100" low="40" high="69" optimum="0" value="${r.risk_score}"></meter></div>
 <h2>Почему стоит обратить внимание</h2>
 <ul class="reason-list">${r.reasons.map(x=>`<li>${esc(plainReason(x))}</li>`).join('')}</ul>
 <p class="review-next"><b>Что проверить:</b> ${esc(nextReviewStep(r,routes))}</p><p class="hint">Оценка не доказывает нарушение.</p>
 ${routes.length?`<button class="primary" data-route="${routes[0].i}">${routes[0].c.kind?'Посмотреть связанные операции':'Посмотреть маршрут'} →</button>`:`<button class="primary" data-acc="${esc(r.sender_account)}">Посмотреть связи →</button>`}
 <button class="outline ai-entry" data-ai-tx="${esc(id)}">Спросить ИИ</button>
 <details class="review-editor" ${state.status!=='new'||state.note?'open':''}><summary>Заметка аналитика</summary>
 <label>Статус<select id="tx-review-status">${Object.entries(reviewLabels).map(([key,label])=>`<option value="${key}" ${state.status===key?'selected':''}>${label}</option>`).join('')}</select></label>
 <label>Заметка<textarea id="tx-review-note" rows="3" maxlength="2000" placeholder="Что нужно уточнить?">${esc(state.note)}</textarea></label>
 <div class="review-actions"><button id="tx-review-save" class="primary" type="button">Сохранить</button><span id="tx-review-feedback" role="status"></span></div><small>Заметка не влияет на риск и доступна только в текущем окне.</small></details>
 <details class="technical"><summary>Как рассчитаны баллы</summary>
 ${r.signals.map(x=>`<div class="part"><span>${esc(x.reason)}${(x.evidence||[]).length?`<small class="evidence">${x.evidence.map(id=>`<button class="text-link" data-tx="${esc(id)}">${esc(id)}</button>`).join(' ')}</small>`:''}</span><b>+${x.points}</b></div>`).join('')||'Нет выраженных сигналов'}
 <p>Сумма баллов ограничена 100. Необычность относительно других операций: ${r.ml_percentile} из 100 (не вероятность нарушения). Предыдущих операций отправителя: ${r.history_count}.${r.history_count<3?' Истории недостаточно для надёжного сравнения привычных сумм.':''}</p></details>
 ${routes.slice(1).map(({c,i})=>`<button class="text-link" data-route="${i}">${esc(c.title)} · ${c.transactions.length} перев. →</button>`).join('')}`
 dlg.querySelector('.close').onclick=()=>dlg.close()
 $('#tx-review-save').onclick=()=>{
  if(lookup.get(id)!==r)return
  const status=$('#tx-review-status').value,note=$('#tx-review-note').value.trim().slice(0,2000)
  if(!Object.hasOwn(reviewLabels,status))return
  if(status==='new'&&!note)transactionReviews.delete(id)
  else transactionReviews.set(id,{status,note})
  $('#tx-review-feedback').textContent='Сохранено'
  renderRows();updateQueueCount();renderQueue()
 }
 if(!dlg.open)dlg.showModal()
 dlg.scrollTop=0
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
 if(d.copy!==undefined){
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(d.copy).then(()=>{const label=el.textContent;el.textContent='Скопировано';setTimeout(()=>el.textContent=label,1300)}).catch(()=>window.prompt('Скопируйте номер:',d.copy))
  else window.prompt('Скопируйте номер:',d.copy)
  return
 }
 if(d.filterAccount){resetTableFilters();$('#search').value=d.filterAccount;$('#filter').value='all';page=0;renderRows();navigate('transactions');return}
 if(d.mentionKind){addMention(d.mentionKind,d.mentionId);return}
 if(d.removeRef!==undefined){chatRefs.splice(+d.removeRef,1);renderAttachments();return}
 if(d.question){$('#chat-input').value=d.question;$('#chat-input').focus();return}
 if(d.route!==undefined){if($('#detail').open)$('#detail').close();activeCase=+d.route;navigate('routes')}
 if(d.tx)inspect(d.tx)
 if(d.acc)openAccount(d.acc)
 if(d.aiTx){const r=lookup.get(d.aiTx);if(r){if($('#detail').open)$('#detail').close();selectedChain=null;selectedGroup=null;$('#account').value=r.sender_account;setAssistantTarget({scope:'transaction',id:d.aiTx});navigate('assistant');$('#chat-input').value='Почему операция '+d.aiTx+' получила такой риск?';$('#chat-input').focus()}}
 if(d.aiCase!==undefined){const c=investigationAt(+d.aiCase);if(c){selectedChain=c;selectedGroup=null;$('#account').value=c.center||c.accounts[1];setAssistantTarget({scope:'investigation',index:+d.aiCase});navigate('assistant');$('#chat-input').value='Объясни это расследование и что нужно проверить.';$('#chat-input').focus()}}
 if(d.group!==undefined&&data){openCommunity(+d.group)}
 if(d.riskFilter){$('#filter').value=d.riskFilter;page=0;renderRows()}
 if(d.go)navigate(d.go);if(d.risk){resetTableFilters();$('#filter').value=d.risk;page=0;renderRows();navigate('transactions')}
})
$('#assistant-account').onchange=()=>{
 if(!data)return
 selectedChain=null;selectedGroup=null
 $('#account').value=$('#assistant-account').value
 setAssistantTarget()
}
$('#assistant-map').onclick=()=>{
 if(assistantTarget?.scope==='dataset'){const hub=spiderNetwork(investigationPlan(data).targets).nodes[0];if(hub)$('#account').value=hub.id}
 navigate('network')
}
$('#graph-ask').onclick=()=>{setAssistantTarget();navigate('assistant');$('#chat-input').value='Почему этот счёт получил такой риск?';$('#chat-input').focus()}
$('#account-search-form').onsubmit=e=>{
 e.preventDefault();if(!data)return
 const term=$('#account-query').value.trim().toLowerCase();if(!term)return
 const account=Object.keys(data.accounts).find(id=>id.toLowerCase()===term)
 const tx=data.rows.find(r=>r.transaction_id.toLowerCase()===term)
 if(account){openAccount(account);return}
 if(tx){inspect(tx.transaction_id);return}
 resetTableFilters();$('#search').value=term;$('#filter').value='all';page=0;renderRows();navigate('transactions')
}
function render(){
 lookup=new Map(data.rows.map(r=>[r.transaction_id,r]))
 for(const k of ['transactions','accounts','high'])$('#stat-'+k).textContent=data.stats[k]
 $('#stat-amount').textContent=money(data.stats.amount)
 $('#risk-volume').textContent=money(data.rows.filter(r=>r.risk_score>=70).reduce((n,r)=>n+r.amount,0))
 $('#account').innerHTML=Object.values(data.accounts).sort((a,b)=>b.risk_score-a.risk_score||a.id.localeCompare(b.id)).map(a=>`<option value="${esc(a.id)}">${esc(a.id)} · ${a.risk_score}</option>`).join('')
 renderInvestigations()
 $('#assistant-account').innerHTML=$('#account').innerHTML
 setAssistantTarget()
 renderAttachments();renderChat();paintAssistantStatus()
 const accounts=Object.values(data.accounts)
 const riskyVolume=new Map(),involved=new Map()
 for(const r of data.rows){
  if(r.risk_score<70)continue
  for(const id of new Set([r.sender_account,r.receiver_account])){
   riskyVolume.set(id,(riskyVolume.get(id)||0)+r.amount)
   involved.set(id,(involved.get(id)||0)+1)
  }
 }
 accounts.sort((a,b)=>b.risk_score-a.risk_score||(riskyVolume.get(b.id)||0)-(riskyVolume.get(a.id)||0)||a.id.localeCompare(b.id))
 $('#top-list').innerHTML=accounts.slice(0,6).map(a=>{
  const level=a.risk_score>=70?'high':a.risk_score>=40?'medium':'low'
  return `<button class="priority-row" data-acc="${esc(a.id)}"><span class="score-ring labeled-score ${level}" title="Балл риска: ${a.risk_score} из 100"><span>${a.risk_score}</span><small>риск</small></span><span class="priority-info"><b>${esc(a.id)}</b><small>${esc(plainReason(a.reasons[0]))}</small></span><span class="priority-value"><b>${money(riskyVolume.get(a.id)||0)}</b><small>${involved.get(a.id)||0} высокого риска</small></span><span class="row-arrow" aria-hidden="true">›</span></button>`
 }).join('')
 const groups=data.communities.map(g=>({...g,score:Math.max(...g.accounts.map(id=>data.accounts[id].risk_score))})).sort((a,b)=>b.score-a.score||b.size-a.size).slice(0,4)
 $('#top-groups').innerHTML=groups.map(g=>`<button class="priority-row" data-group="${g.id}"><span class="score-ring labeled-score ${g.score>=70?'high':g.score>=40?'medium':'low'}" title="Максимальный балл риска: ${g.score} из 100"><span>${g.score}</span><small>риск</small></span><span class="priority-info"><b>Группа ${g.id}</b><small>Максимальный риск в группе</small></span><span class="priority-value"><b>${g.size} счетов</b><small>Открыть связи</small></span><span class="row-arrow" aria-hidden="true">›</span></button>`).join('')
 document.body.classList.add('ready');prepareTableFilters();resetTableFilters();renderRows();renderCommunities();renderInsights();updateQueueCount()
 $('#dataset-caption').textContent=`${$('#filename').textContent} · Проверено ${data.stats.transactions} операций.`
 const routeBest=data.routes.findIndex(c=>c.score>=70)
 const best=routeBest>=0?routeBest:data.episodes.length?data.routes.length:-1
 const recommended=best>=0?investigationAt(best):null
 $('#next-title').textContent=recommended?(recommended.kind?'Начните со связанных операций':'Начните с возможной цепочки'):data.stats.high?'Начните с операций высокого риска':'Изучите результаты'
 $('#next-text').textContent=recommended?(recommended.kind?recommended.reason:`${recommended.transactions.length} переводов связаны по времени и суммам. Проверьте путь денег.`):data.stats.high?`${data.stats.high} операций с высоким приоритетом проверки.`:'Высокий риск не найден. При необходимости изучите остальные операции.'
 $('#next-case').textContent=best>=0?'Начать расследование →':'Посмотреть операции →'
 $('#next-case').onclick=()=>{if(best>=0){activeCase=best;navigate('routes')}else{ resetTableFilters();$('#filter').value=data.stats.high?'high':'all';$('#search').value='';page=0;renderRows();navigate('transactions')}}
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
 const total=data.rows.length
 $('#risk-distribution').innerHTML=`<div class="distribution-track" aria-hidden="true">${Object.entries(counts).map(([key,n])=>`<span class="segment ${key}" style="width:${100*n/total}%"></span>`).join('')}</div><div class="distribution-items">${Object.entries(counts).map(([key,n])=>`<button class="distribution-item" data-risk="${key}" aria-label="${{high:'Высокий',medium:'Средний',low:'Низкий'}[key]} риск: ${n} операций"><span class="distribution-label"><i class="segment ${key}"></i>${{high:'Высокий',medium:'Средний',low:'Низкий'}[key]}</span><strong>${n}</strong><small>${(100*n/total).toLocaleString('ru-RU',{maximumFractionDigits:1})}%</small></button>`).join('')}</div>`
 const top=Math.max(1,...Array.from(days.values(),v=>v.total))
 const bars=[...days].slice(-31)
 $('#overview-insights').innerHTML=`<div class="panel"><h2>Активность переводов</h2><p>Последние ${bars.length} дней с операциями</p><div class="activity">${bars.map(([d,v])=>`<button title="${d}: ${v.total} операций, ${v.high} высокого риска" aria-label="${d}: ${v.total} операций, ${v.high} высокого риска" style="height:${Math.max(3,100*v.total/top)}%" data-date="${d}"><i style="height:${100*v.high/v.total}%"></i></button>`).join('')}</div><small>${bars[0][0]} — ${bars[bars.length-1][0]}</small></div>`
 const panels=[['hour','По времени',r=>r.timestamp.slice(11,13),x=>x+':00–'+x+':59'],['channel','По каналам',r=>r.channel,channelName],['city','По городам',r=>r.city,x=>x]]
 const flagged=data.rows.filter(r=>r.risk_score>=70)
 $('#overview-insights').innerHTML+=panels.map(([kind,title,key,label])=>{
  const counts=new Map()
  for(const r of flagged){const v=key(r);counts.set(v,(counts.get(v)||0)+1)}
  const items=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,6),top=items[0]?.[1]||1
  return `<div class="panel breakdown-panel"><h2>${title}</h2><p>Операции высокого риска${counts.size>6?' · 6 наиболее частых групп':''}</p>${items.length?items.map(([v,n])=>`<button class="breakdown-row" data-insight-kind="${kind}" data-insight-value="${esc(v)}" aria-label="${esc(label(v))}: ${n} операций высокого риска"><span>${esc(label(v))}</span><b>${n}</b><i aria-hidden="true"><span style="width:${100*n/top}%"></span></i></button>`).join(''):'<p class="hint">Нет операций высокого риска.</p>'}</div>`
 }).join('')
 const q=data.quality
 $('#data-check-content').innerHTML=`<p>✓ Проверено ${q.required_columns} обязательных колонок и ${q.valid_rows} строк. Дубликатов ID не найдено.</p><p>Период: ${esc(q.first)} — ${esc(q.last)}.</p><p>У ${q.history_limited} операций история отправителя короче трёх предыдущих переводов. Индивидуальные сравнения ограничены.</p>`
}
document.addEventListener('click',e=>{
 const insight=e.target.closest('[data-insight-kind]')?.dataset
 if(insight&&data&&['hour','channel','city'].includes(insight.insightKind)){resetTableFilters();$('#filter').value='high';$('#tx-'+insight.insightKind).value=insight.insightValue;$('#extra-filters').open=true;renderRows();navigate('transactions');return}
 const day=e.target.closest('[data-date]')?.dataset.date
 if(day&&data){resetTableFilters();$('#search').value=day;$('#filter').value='all';page=0;renderRows();navigate('transactions')}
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
 <button class="primary" data-ai-case="${activeCase}">Спросить ИИ об этом случае</button> <button id="case-print" class="outline">Подготовить отчёт для PDF</button><small> Статус и заметки живут только в текущем окне.</small>`
 box.append(div)
 const saveNote=()=>{caseNotes.set(activeCase,{status:$('#case-status').value,note:$('#case-note').value});updateQueueCount()}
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
let zoom=1,panX=0,panY=0,graphBounds={x:0,y:0,w:850,h:540},graphDrag=null
function applyGraphView(){
 const {x,y,w,h}=graphBounds,viewW=w/zoom,viewH=h/zoom
 $('#graph').setAttribute('viewBox',`${x+(w-viewW)/2+panX} ${y+(h-viewH)/2+panY} ${viewW} ${viewH}`)
 $('#zoom-percent').textContent=Math.round(zoom*100)+'%'
}
function resetGraphView(){zoom=1;panX=panY=0;applyGraphView()}
function setZoom(n){zoom=Math.max(1,Math.min(3,n));if(zoom===1){panX=panY=0}applyGraphView()}
$('#zoom-in').onclick=()=>setZoom(zoom+.25);$('#zoom-out').onclick=()=>setZoom(zoom-.25);$('#zoom-reset').onclick=resetGraphView
$('#graph-high-only').onchange=()=>{resetGraphView();drawGraph()}
$('#graph-amounts').onchange=drawGraph
$('#graph').addEventListener('pointerdown',e=>{
 if(e.target.closest('.node,.edge')||e.button!==0)return
 const rect=$('#graph').getBoundingClientRect()
 const scale=Math.min(rect.width/(graphBounds.w/zoom),rect.height/(graphBounds.h/zoom))
 if(!scale)return
 graphDrag={id:e.pointerId,x:e.clientX,y:e.clientY,panX,panY,scale}
 $('#graph').setPointerCapture(e.pointerId);$('#graph').classList.add('panning')
})
$('#graph').addEventListener('pointermove',e=>{
 if(!graphDrag||graphDrag.id!==e.pointerId)return
 panX=Math.max(-graphBounds.w,Math.min(graphBounds.w,graphDrag.panX-(e.clientX-graphDrag.x)/graphDrag.scale))
 panY=Math.max(-graphBounds.h,Math.min(graphBounds.h,graphDrag.panY-(e.clientY-graphDrag.y)/graphDrag.scale))
 applyGraphView()
})
function endGraphDrag(){graphDrag=null;$('#graph').classList.remove('panning')}
$('#graph').addEventListener('pointerup',endGraphDrag);$('#graph').addEventListener('pointercancel',endGraphDrag);$('#graph').addEventListener('lostpointercapture',endGraphDrag)
function searchAccounts(){
 if(!data)return
 const q=$('#network-search').value.trim().toLowerCase()
 const hits=Object.values(data.accounts).filter(a=>a.id.toLowerCase().includes(q)).sort((a,b)=>Number(b.id.toLowerCase()===q)-Number(a.id.toLowerCase()===q)||b.risk_score-a.risk_score).slice(0,8)
 $('#network-suggestions').hidden=false
 $('#network-suggestions').innerHTML=hits.length?hits.map(a=>`<button type="button" class="mention-option" data-acc="${esc(a.id)}"><b>${esc(a.id)}</b><span class="pill risk-${a.risk_score>=70?'high':a.risk_score>=40?'medium':'low'}">${a.risk_score}/100</span></button>`).join(''):'<p class="hint">Счета не найдены.</p>'
}
$('#network-search').oninput=searchAccounts
$('#network-search').onfocus=()=>{if($('#network-search').value)$('#network-search').select();searchAccounts()}
$('#network-search').onkeydown=e=>{if(e.key==='Escape'){$('#network-suggestions').hidden=true;$('#network-search').value=$('#account').value}else if(e.key==='Enter'){e.preventDefault();const first=$('#network-suggestions').querySelector('button');if(first)openAccount(first.dataset.acc)}}
document.addEventListener('click',e=>{if(!e.target.closest('.network-search-wrap'))$('#network-suggestions').hidden=true})
// In-line guidance: no modal overlay, no automatic scrolling during ordinary use.
let guideIndex=-1,guideTarget=null
const guideSteps=[
 {view:'overview',target:'#next-action',title:'Начните с главного',text:'Здесь Trace предлагает первый шаг проверки. Сумма и число операций высокого риска рассчитаны из загруженного файла.'},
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
 for(const id of ['choose-file','demo','case-data','replace-data','file','spider-demo','spider-demo-start'])$('#'+id).disabled=busy
 $('#dropzone').setAttribute('aria-busy',String(busy))
}
// Ghost crawler: a visual replay of results already produced by the real engine.
// The document is generated from CSV rows; no PDF ingestion or new risk model.
function crawlerPlan(rows,maxTargets=12){
 const ordered=[...rows].sort((a,b)=>a.timestamp.localeCompare(b.timestamp)||a.transaction_id.localeCompare(b.transaction_id))
 const high=ordered.filter(r=>r.risk_score>=70)
 let targets
 if(high.length){
  const n=Math.min(maxTargets,high.length)
  targets=Array.from({length:n},(_,i)=>high[n===1?0:Math.round(i*(high.length-1)/(n-1))])
 }else{
  const n=Math.min(6,maxTargets,ordered.length)
  targets=[...ordered].sort((a,b)=>b.risk_score-a.risk_score||a.timestamp.localeCompare(b.timestamp)).slice(0,n).sort((a,b)=>a.timestamp.localeCompare(b.timestamp)||a.transaction_id.localeCompare(b.transaction_id))
 }
 const targetIds=new Set(targets.map(r=>r.transaction_id)),visible=new Set(targetIds)
 for(let i=0;i<ordered.length;i++)if(targetIds.has(ordered[i].transaction_id)){
  if(i>0)visible.add(ordered[i-1].transaction_id)
  if(i+1<ordered.length)visible.add(ordered[i+1].transaction_id)
 }
 return {targets,lines:ordered.filter(r=>visible.has(r.transaction_id)),highCount:high.length,highAmount:high.reduce((sum,r)=>sum+r.amount,0),total:ordered.length}
}
let crawler=null
function cancelSpiderRun(){if(activeSpider){activeSpider.cancelled=true;activeSpider.abort?.abort();activeSpider=null}}
$('#open-crawler .crawler-entry-icon').innerHTML='<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 17 9 12 5 14M15 20 7 18 4 21M15 23 7 26 5 30M17 26 12 32 12 36M24 17 31 12 35 14M25 20 33 18 36 21M25 23 33 26 35 30M23 26 28 32 28 36"/><ellipse cx="20" cy="23" rx="6" ry="9" fill="currentColor" stroke="none"/><circle cx="20" cy="12" r="4" fill="currentColor" stroke="none"/><path d="M18.5 11h3" stroke="var(--paper)" stroke-width="1.5"/></svg>'
function crawlerCancelFrame(){
 if(crawler?.raf){cancelAnimationFrame(crawler.raf);crawler.raf=0}
}
function crawlerReset(){
 crawlerCancelFrame()
 if(crawler&&!crawler.handedOff){crawler.cancelled=true;crawler.abort?.abort()}

 crawler=null
 $('#crawler').classList.remove('crawler-handoff')
 $('#crawler-lines').innerHTML=''
 $('#crawler-findings').innerHTML=''
 $('#crawler-pop').hidden=true
}
function closeCrawler(){
 crawlerReset()
 if($('#crawler').open)$('#crawler').close()
}
function crawlerCards(items){
 return items.map(r=>`<button class="crawler-finding ${r.risk_score>=70?'high':''}" data-crawl-tx="${esc(r.transaction_id)}"><b>${esc(r.transaction_id)}</b><strong>${money(r.amount)}</strong><small>${esc(r.sender_account)} → ${esc(r.receiver_account)}</small><span class="found-score">${esc(r.risk_level)} риск · ${r.risk_score}/100</span><small>${esc(plainReason(r.reasons[0]))}</small></button>`).join('')
}
function crawlerReport(){
 const s=crawler;if(!s)return
 const count=s.index,limit=s.plan.targets.length
 $('#crawler-progress').max=Math.max(1,limit);$('#crawler-progress').value=count
 $('#crawler-progress-label').textContent=`Показано ${count} из ${limit} операций обзора`
 $('#crawler-state').textContent=crawlerPhaseName(s)
 $('#crawler').dataset.phase=s.done?'done':s.paused?'paused':s.phase||'approach'
 $('#crawler-findings').innerHTML=count?crawlerCards(s.plan.targets.slice(s.done?0:Math.max(0,count-3),count).reverse()):'<p class="crawler-disclaimer">Здесь появятся найденные операции.</p>'
 $('#crawler-pause').textContent=s.paused?'Продолжить':'Пауза'
 for(const id of ['crawler-pause','crawler-speed-wrap','crawler-skip'])$('#'+id).hidden=s.done
 for(const id of ['crawler-results','crawler-restart','crawler-pdf'])$('#'+id).hidden=!s.done
}
function crawlerComplete(){
 const s=crawler;if(!s)return
 crawlerCancelFrame()
 for(const r of s.plan.targets){
  const line=s.elements.get(r.transaction_id)
  line?.classList.remove('scanning')
  line?.classList.add('seen')
  if(r.risk_score>=70)line?.classList.add('found')
 }
 s.index=s.plan.targets.length;s.done=true;s.paused=false
 $('#crawler-pop').hidden=true
 crawlerReport()
}
// Motion is calculated in document coordinates, so automatic scrolling cannot
// pull the legs or crawler body out of alignment with the transaction text.
const crawlerClamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
const crawlerEase=t=>{t=crawlerClamp(t,0,1);return t*t*t*(t*(t*6-15)+10)}
function crawlerTrajectory(from,to,bend,width,duration){
 const dx=to.x-from.x,dy=to.y-from.y,d=Math.hypot(dx,dy)||1
 const nx=-dy/d,ny=dx/d
 const edge=x=>crawlerClamp(x,18,Math.max(18,width-18))
 return {from,to,c1:{x:edge(from.x+dx*.28+nx*bend),y:from.y+dy*.28+ny*bend},c2:{x:edge(from.x+dx*.72+nx*bend*.65),y:from.y+dy*.72+ny*bend*.65},duration}
}
function crawlerAt(path,elapsed){
 const t=crawlerEase(elapsed/path.duration),u=1-t
 return {x:u*u*u*path.from.x+3*u*u*t*path.c1.x+3*u*t*t*path.c2.x+t*t*t*path.to.x,y:u*u*u*path.from.y+3*u*u*t*path.c1.y+3*u*t*t*path.c2.y+t*t*t*path.to.y}
}
function crawlerPhaseName(s){
 return s.done?'Обзор завершён':s.paused?'Обзор на паузе':s.phase==='graph'?'Соединяет счета':s.phase==='document'?'Исследует выписку':s.phase==='sweep'?'Читает строку перевода':s.phase==='examine'?'Проверяет сумму':s.phase==='reveal'?'Операция отмечена':'Паук просматривает выписку'
}
function crawlerPoint(el,stageRect,stage){
 const r=el.getBoundingClientRect(),sx=stageRect.width/stage.clientWidth||1,sy=stageRect.height/stage.clientHeight||1
 return {x:(r.left+r.width/2-stageRect.left)/sx,y:(r.top+r.height/2-stageRect.top)/sy,left:(r.left-stageRect.left)/sx,top:(r.top-stageRect.top)/sy,width:r.width/sx,height:r.height/sy}
}
function crawlerGeometry(s,stage,stageRect,paper){
 const r=s.plan.targets[s.index],line=r&&s.elements.get(r.transaction_id)
 if(!line)return null
 const mark=line.querySelector('mark'),flow=line.querySelector('.crawler-route-text')
 const m=crawlerPoint(mark,stageRect,stage),a=crawlerPoint(flow,stageRect,stage)
 const w=stage.clientWidth,small=w<430,edge=x=>crawlerClamp(x,24,Math.max(24,w-24))
 // Alternate the reading position a little, so the creature explores across
 // the page rather than following a perfectly straight vertical column.
 const lead=small?Math.min(45,a.width*.36):Math.min(s.index%3===1?130:67,a.width*.4)
 const scanY=m.y+paper.scrollTop-(small?18:24)
 const rest= {x:edge(m.x- (small?7:11)),y:scanY}
 const start={x:edge(Math.min(rest.x-34,a.left+lead)),y:scanY+(s.index%2?-6:4)}
 return {r,line,mark,m,w,h:stage.clientHeight,rest,start,markY:m.y+paper.scrollTop}
}
function crawlerSetPhase(s,name,geo){
 s.phase=name;s.elapsed=0
 const from={x:s.x,y:s.y}
 if(name==='approach'){
  const distance=Math.hypot(geo.start.x-from.x,geo.start.y-from.y)
  s.path=crawlerTrajectory(from,geo.start,s.index%2?-38:32,geo.w,crawlerClamp(110+distance*1.95,520,1800))
 }else if(name==='sweep'){
  const distance=Math.hypot(geo.rest.x-from.x,geo.rest.y-from.y)
  s.path=crawlerTrajectory(from,geo.rest,s.index%2?-12:17,geo.w,crawlerClamp(120+distance*1.95,450,1250))
 }else s.path=null
 $('#crawler-state').textContent=crawlerPhaseName(s)
 $('#crawler').dataset.phase=name
}
function crawlerReveal(s,geo){
 const {r,line,mark}=geo
 line.classList.remove('scanning');line.classList.add('seen')
 $('#crawler').dataset.hit=r.risk_score>=70?'high':'other'
 if(r.risk_score>=70){
  line.classList.add('found');s.flash=850
  const el=$('#crawler-pop')
  el.textContent=money(r.amount);el.style.opacity='0';el.hidden=false;s.popMark=mark;s.popTime=0
  s.pulseMark=mark;s.pulseTime=0
 }
 s.index++
 crawlerReport()
}
// Ghost's stylized mechanical crawler has ten long, grounded legs.
// Each foot is planted in document coordinates until its next step.
function crawlerStepFeet(feet,x,y,angle,vx,vy,dt,size,inspect){
 const count=feet.length,reach=23*size,grid=28*size,targets=[]
 for(let k=0;k<count;k++){
  const f=feet[k],side=k<5?-1:1,ray=angle-Math.PI/2+side*(.35+(k%5)*.58)
  const radius=(62+(k*17%5)*11)*size
  const hx=x+Math.cos(ray)*radius+crawlerClamp(vx*86,-57*size,57*size)+(k%5===0?Math.sin(angle)*7*inspect:0)
  const hy=y+Math.sin(ray)*radius+crawlerClamp(vy*86,-57*size,57*size)-(k%5===0?Math.cos(angle)*7*inspect:0)
  if(f.x===undefined){Object.assign(f,{x:hx,y:hy,t:1,lift:0})}
  if(f.t<1){
   f.t=Math.min(1,f.t+dt/f.duration)
   const u=crawlerEase(f.t)
   f.x=f.fx+(f.tx-f.fx)*u;f.y=f.fy+(f.ty-f.fy)*u
   f.lift=Math.sin(Math.PI*f.t)*13*size
  }
  targets.push({k,hx,hy,stretch:Math.hypot(hx-f.x,hy-f.y)})
 }
 let busy=feet.filter(f=>f.t<1).length
 // Limit the number of simultaneously lifted feet. Replant the most stretched
 // legs first, on the original Ghost-like horizontal text grid.
 for(const {k,hx,hy,stretch} of targets.sort((a,b)=>b.stretch-a.stretch)){
  const f=feet[k]
  if(busy>=4||f.t<1||stretch<reach)continue
  Object.assign(f,{fx:f.x,fy:f.y,tx:hx,ty:Math.round((hy-9*size)/grid)*grid+9*size,t:0,duration:crawlerClamp(132-Math.hypot(vx,vy)*68-stretch*.12,66,132),lift:0})
  busy++
 }
}
function crawlerDrawSpider(s,dt,stageRect,paper,stage,geo){
 const cv=$('#crawler-canvas'),w=stage.clientWidth,h=stage.clientHeight,dpr=Math.min(window.devicePixelRatio||1,2)
 if(!w||!h)return
 const cw=Math.round(w*dpr),ch=Math.round(h*dpr)
 if(cv.width!==cw||cv.height!==ch){cv.width=cw;cv.height=ch}
 const g=cv.getContext('2d');if(!g)return
 g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h)
 const x=s.x,y=s.y-paper.scrollTop,size=w<430?.78:1
 const body=s.body,dx=s.x-body.x,dy=s.y-body.y,dist=Math.hypot(dx,dy)
 const moving=crawlerClamp(dist/Math.max(1,dt)/.43,0,1)
 body.walk+=(moving-body.walk)*(1-Math.exp(-dt/85))
 body.gait+=dist/(31*size)
 if(dist>.08||s.phase==='examine'||s.phase==='reveal'){
  const desired=dist>.08?Math.atan2(dy,dx)+Math.PI/2:Math.atan2(geo.markY-s.y,geo.m.x-s.x)+Math.PI/2
  const delta=Math.atan2(Math.sin(desired-body.angle),Math.cos(desired-body.angle))
  body.angle+=delta*(1-Math.exp(-dt/95))
 }
 body.x=s.x;body.y=s.y
 const angle=body.angle,bob=Math.sin(body.gait*4*Math.PI)*1.4*body.walk+Math.sin(s.clock/480)*.6
 // The web is drawn behind the robot, with a little traveling bead of light
 // along the most recent detected link. No added nodes or fake findings.
 if(s.phase==='graph')spiderDrawNetwork(g,s,w,h)
 const recent=s.phase==='graph'?[]:s.plan.targets.slice(Math.max(0,s.index-6),s.index).filter(r=>r.risk_score>=70)
 for(let i=0;i<recent.length;i++){
  const mark=s.elements.get(recent[i].transaction_id)?.querySelector('mark');if(!mark)continue
  const p=crawlerPoint(mark,stageRect,stage)
  if(p.y<-20||p.y>h+20)continue
  const mx=(x+p.x)/2,my=(y+p.y)/2+Math.min(25,Math.hypot(x-p.x,y-p.y)*.10)+Math.sin(s.clock/300+i)*3
  g.lineWidth=i===recent.length-1?1.25:.7;g.strokeStyle=i===recent.length-1?'rgba(116,84,168,.52)':'rgba(116,84,168,.20)'
  g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(mx,my,p.x,p.y);g.stroke()
  if(i===recent.length-1&&Math.hypot(x-p.x,y-p.y)>38){
   const t=(s.clock/1050)%1,u=1-t
   g.fillStyle='#a98be7';g.beginPath();g.arc(u*u*x+2*u*t*mx+t*t*p.x,u*u*y+2*u*t*my+t*t*p.y,1.8,0,Math.PI*2);g.fill()
  }
 }
 // A quiet magnifying reticle sweeps across the real amount during inspection.
 if(s.phase==='examine'){
  const p=crawlerPoint(geo.mark,stageRect,stage),t=crawlerClamp(s.elapsed/440,0,1)
  g.save();g.strokeStyle='rgba(117,84,173,.45)';g.lineWidth=1.1;g.setLineDash([3,3]);g.lineDashOffset=-s.clock/65
  g.beginPath();g.roundRect(p.left-5,p.top-5,p.width+10,p.height+10,6);g.stroke()
  g.setLineDash([]);const scan=p.left+t*p.width
  const sheen=g.createLinearGradient(scan-12,0,scan+12,0);sheen.addColorStop(0,'#9a73ef00');sheen.addColorStop(.5,'#9a73ef44');sheen.addColorStop(1,'#9a73ef00')
  g.fillStyle=sheen;g.fillRect(scan-12,p.top-3,24,p.height+6)
  g.strokeStyle='#9069cf';g.beginPath();g.moveTo(scan,p.top-3);g.lineTo(scan,p.top+p.height+3);g.stroke();g.restore()
 }
 if(s.phase!=='graph'&&s.pulseMark&&s.pulseTime<660){
  const p=crawlerPoint(s.pulseMark,stageRect,stage),t=s.pulseTime/660
  g.save()
  for(let j=0;j<2;j++){
   const f=crawlerClamp(t-j*.16,0,1);if(f<=0||f>=1)continue
   g.strokeStyle=`rgba(184,101,162,${.5*(1-f)})`;g.lineWidth=1.5*(1-f)+.4
   g.beginPath();g.roundRect(p.left-4-18*f,p.top-4-11*f,p.width+8+36*f,p.height+8+22*f,7+8*f);g.stroke()
  }
  for(let k=0;k<6;k++){
   const theta=k*Math.PI/3+.3,rad=9+31*t
   g.fillStyle=`rgba(143,104,204,${.6*(1-t)})`
   g.beginPath();g.arc(p.x+Math.cos(theta)*(p.width*.46+rad),p.y+Math.sin(theta)*(p.height*.3+rad*.5),1.8*(1-t)+.4,0,Math.PI*2);g.fill()
  }
  g.restore()
 }
 // Restore Ghost's distinctive silhouette: elongated black sensor module,
 // red status light, three violet slots, and ten long articulated feet.
 const inspecting=s.phase==='examine'?Math.sin(Math.PI*crawlerClamp(s.elapsed/440,0,1)):0
 const velMix=1-Math.exp(-dt/65)
 body.vx+=(crawlerClamp(dx/Math.max(1,dt),-1.1,1.1)-body.vx)*velMix
 body.vy+=(crawlerClamp(dy/Math.max(1,dt),-1.1,1.1)-body.vy)*velMix
 crawlerStepFeet(s.feet,x,s.y,angle,body.vx,body.vy,dt,size,inspecting)
 drawGhostRobot(g,s.feet,x,y,angle,bob,size,paper.scrollTop,s.flash,inspecting)
}
function drawGhostRobot(g,feet,x,y,angle,bob,size,scrollTop,flash,inspecting){
 // The delicate lattice between feet echoes the original Ghost animation.
 g.lineWidth=.65;g.strokeStyle='rgba(60,55,80,.19)'
 for(let k=0;k<10;k+=2){
  const a=feet[k],b=feet[(k+3)%10]
  g.beginPath();g.moveTo(a.x,a.y-scrollTop-a.lift);g.lineTo(b.x,b.y-scrollTop-b.lift);g.stroke()
 }
 for(let k=0;k<10;k++){
  const f=feet[k],ex=f.x,ey=f.y-scrollTop-f.lift,by=y+bob
  const dx=ex-x,dy=ey-by,len=Math.hypot(dx,dy)||1
  const bend=(k<5?1:-1)*Math.max(8*size,45*size-len*.3)
  const jx=(x+ex)/2-dy/len*bend,jy=(by+ey)/2+dx/len*bend-12*size
  const j2x=(jx+ex)/2,j2y=(jy+ey)/2-9*size
  g.lineCap='round';g.lineJoin='round'
  g.strokeStyle='rgba(35,32,44,.10)';g.lineWidth=3.7*size
  g.beginPath();g.moveTo(x+1,by+2);g.lineTo(jx+1,jy+2);g.lineTo(j2x+1,j2y+2);g.lineTo(ex+1,ey+2);g.stroke()
  g.strokeStyle='#23202c';g.lineWidth=2.2*size;g.beginPath();g.moveTo(x,by);g.lineTo(jx,jy);g.stroke()
  g.lineWidth=1.1*size;g.beginPath();g.moveTo(jx,jy);g.lineTo(j2x,j2y);g.lineTo(ex,ey);g.stroke()
  g.fillStyle='#292534'
  for(const [px,py,r] of [[jx,jy,2.1],[ex,ey,1.6]]){g.beginPath();g.arc(px,py,r*size,0,Math.PI*2);g.fill()}
 }
 g.save();g.translate(x,y+bob);g.rotate(angle);g.scale(size,size)
 const shell=g.createLinearGradient(-7,0,7,0);shell.addColorStop(0,'#111016');shell.addColorStop(.48,'#38323f');shell.addColorStop(1,'#111016')
 g.shadowColor='#21152c55';g.shadowBlur=6;g.shadowOffsetY=2
 g.fillStyle=shell;g.beginPath();g.roundRect(-7,-17,14,36,4);g.fill()
 g.shadowBlur=0;g.shadowOffsetY=0
 g.strokeStyle='#38313f';g.lineWidth=.8;g.beginPath();g.roundRect(-6.6,-16.6,13.2,35.2,3.7);g.stroke()
 g.fillStyle=flash>0?'#ff8ba1':'#ff5c57';g.shadowColor='#ff5c57';g.shadowBlur=3+inspecting*5+(flash>0?4:0)
 g.beginPath();g.arc(0,-11,2.4,0,Math.PI*2);g.fill();g.shadowBlur=0
 for(let k=0;k<3;k++){g.fillStyle=flash>0?'#dacbff':'#ab9ff2';g.fillRect(-3,-2+k*6,6,2)}
 g.restore()
}
// Same chassis, same ten legs as the document crawler. This time the front
// pair works the silk while the other feet stay planted beside the answer.
function paintWeaveGhost(canvas,now,working){
 if(!canvas?.getContext)return
 const g=canvas.getContext('2d');if(!g)return
 const w=canvas.width/2,h=canvas.height/2
 g.setTransform(2,0,0,2,0,0);g.clearRect(0,0,w,h)
 const x=w*.5,y=h*.53,size=.39,angle=Math.PI/2,feet=Array.from({length:10},()=>({}))
 const t=working?now/1000:0,work=working?(.5+.5*Math.sin(t*14)):0
 crawlerStepFeet(feet,x,y,angle,0,0,16,size,0)
 if(working)for(const k of [0,5]){const f=feet[k],phase=t*16+k;f.x+=Math.sin(phase)*4;f.y+=Math.cos(phase)*3;f.lift=2+2*Math.sin(phase)}
 drawGhostRobot(g,feet,x,y,angle,working?Math.sin(t*7)*.45:0,size,0,working&&work>.8?1:0,work)
}
function startSilkAnimation(){
 if(chatSilkFrame||!chatPresentation?.spiderReply||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 const frame=now=>{
  chatSilkFrame=0
  const m=chatPresentation;if(!m?.spiderReply)return
  const turn=chatTurn(m),avatar=turn?.querySelector('.weave-ghost'),silk=turn?.querySelector('.weave-silk')
  if(turn&&avatar&&silk&&turn.clientWidth){
   paintWeaveGhost(avatar,now,true)
   const log=$('#chat-log'),bounds=turn.getBoundingClientRect(),viewport=log.getBoundingClientRect(),ghost=avatar.getBoundingClientRect()
   const top=Math.max(0,viewport.top-bounds.top),height=Math.max(1,Math.min(bounds.height-top,viewport.height)),width=turn.clientWidth,scale=Math.min(window.devicePixelRatio||1,2)
   silk.style.top=top+'px';silk.style.height=height+'px'
   const cw=Math.ceil(width*scale),ch=Math.ceil(height*scale)
   if(silk.width!==cw||silk.height!==ch){silk.width=cw;silk.height=ch}
   const g=silk.getContext('2d')
   if(g){
    g.setTransform(scale,0,0,scale,0,0);g.clearRect(0,0,width,height)
    const word=turn.querySelector('.chat-text')?.lastElementChild,r=word?.getBoundingClientRect()
    const ax=ghost.left+ghost.width*.69-bounds.left,ay=ghost.top+ghost.height*.53-bounds.top-top
    // A real curved filament routes to the newest word; its luminous endpoint
    // dissolves into the word's short CSS ink animation.
    const bx=r?Math.min(width-4,r.left+r.width*.5-bounds.left):ax+22
    const by=r?r.bottom-bounds.top-top-2:ay+5
    if(by>=-6&&by<height+6&&ay>=-30&&ay<height+30){
     const bend=ax+(bx-ax)*.52,flutter=Math.sin(now/90)*3
     g.lineCap='round';g.strokeStyle='#a58ace99';g.lineWidth=1.05
     g.beginPath();g.moveTo(ax,ay);g.bezierCurveTo(bend,ay+flutter,bend,by-6,bx,by);g.stroke()
     const phase=(now%260)/260;g.strokeStyle='#c7b1ffdf';g.lineWidth=1.6;g.setLineDash([12,Math.max(12,Math.hypot(bx-ax,by-ay))]);g.lineDashOffset=-(Math.hypot(bx-ax,by-ay)+12)*phase
     g.beginPath();g.moveTo(ax,ay);g.bezierCurveTo(bend,ay+flutter,bend,by-6,bx,by);g.stroke();g.setLineDash([])
    }
   }
  }
  chatSilkFrame=requestAnimationFrame(frame)
 }
 chatSilkFrame=requestAnimationFrame(frame)
}

function crawlerShowPop(s,stage,stageRect,dt){
 if(!s.popMark)return
 s.popTime+=dt
 const el=$('#crawler-pop'),p=crawlerPoint(s.popMark,stageRect,stage),w=stage.clientWidth
 if(s.popTime>=1100){el.hidden=true;s.popMark=null;return}
 const t=crawlerClamp(s.popTime/240,0,1),bounce=1+2.6*Math.pow(t-1,3)+1.6*Math.pow(t-1,2)
 const opacity=crawlerClamp(Math.min(s.popTime/100,(1100-s.popTime)/230),0,1)
 const half=Math.min(w/2-8,Math.max(60,el.offsetWidth/2+8))
 el.style.left=crawlerClamp(p.x,half,w-half)+'px';el.style.top=Math.max(45,p.y-24)+'px'
 el.style.opacity=String(opacity)
 el.style.transform=`translate(-50%,-100%) translateY(${-6*t}px) scale(${.60+.40*bounce})`
}
// Trace 4: the same evidence drives the document, the network and the assistant.
function investigationPlan(dataset){
 const old=crawlerPlan(dataset.rows,10),byId=new Map(dataset.rows.map(r=>[r.transaction_id,r]))
 const supplied=(dataset.investigation_preview?.transaction_ids||[]).map(id=>byId.get(id)).filter(Boolean)
 const targets=(supplied.length?supplied:old.targets).slice(0,10).sort((a,b)=>a.timestamp.localeCompare(b.timestamp)||a.transaction_id.localeCompare(b.transaction_id))
 const visible=new Set(targets.map(r=>r.transaction_id))
 const ordered=[...dataset.rows].sort((a,b)=>a.timestamp.localeCompare(b.timestamp)||a.transaction_id.localeCompare(b.transaction_id))
 for(let i=0;i<ordered.length;i++)if(targets.includes(ordered[i])){
  if(i>0)visible.add(ordered[i-1].transaction_id)
  if(i+1<ordered.length)visible.add(ordered[i+1].transaction_id)
 }
 return {...old,targets,lines:ordered.filter(r=>visible.has(r.transaction_id)),cases:dataset.investigation_preview?.cases||[]}
}
// Continuous Catmull-Rom interpolation through document waypoints. The time
// parameter is linear, so a waypoint is passed without an artificial pause.
function spiderSpline(points,i,t,w){
 const a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(points.length-1,i+2)]
 const v=k=>.5*((2*b[k])+(-a[k]+c[k])*t+(2*a[k]-5*b[k]+4*c[k]-d[k])*t*t+(-a[k]+3*b[k]-3*c[k]+d[k])*t*t*t)
 return {x:crawlerClamp(v('x'),22,Math.max(22,w-22)),y:v('y')}
}
function spiderNetwork(rows){
 const byId=new Map(),edges=[]
 for(const r of rows){
  for(const id of [r.sender_account,r.receiver_account]){
   if(!byId.has(id))byId.set(id,{id,degree:0,score:0})
   const n=byId.get(id);n.degree++;n.score=Math.max(n.score,r.risk_score)
  }
  edges.push({id:r.transaction_id,from:r.sender_account,to:r.receiver_account,amount:r.amount,score:r.risk_score})
 }
 const nodes=[...byId.values()].sort((a,b)=>b.degree-a.degree||a.id.localeCompare(b.id))
 // Deterministic force layout, in normalized coordinates. The top hub is near
 // the center; other components stay inside the viewport without labels colliding.
 nodes.forEach((n,i)=>{const a=i*2.39996323;n.x=i===0?.5:.5+Math.cos(a)*.34;n.y=i===0?.5:.5+Math.sin(a)*.34})
 for(let k=0;k<110;k++){
  const shift=nodes.map(()=>({x:0,y:0}))
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
   const a=nodes[i],b=nodes[j],dx=a.x-b.x,dy=a.y-b.y,l=Math.max(.025,Math.hypot(dx,dy)),f=.00085/(l*l)
   shift[i].x+=dx/l*f;shift[i].y+=dy/l*f;shift[j].x-=dx/l*f;shift[j].y-=dy/l*f
  }
  for(const e of edges){const a=byId.get(e.from),b=byId.get(e.to);if(a===b)continue
   const dx=b.x-a.x,dy=b.y-a.y,l=Math.max(.01,Math.hypot(dx,dy)),f=(l-.27)*.037
   const i=nodes.indexOf(a),j=nodes.indexOf(b)
   shift[i].x+=dx/l*f;shift[i].y+=dy/l*f;shift[j].x-=dx/l*f;shift[j].y-=dy/l*f
  }
  nodes.forEach((n,i)=>{n.x=crawlerClamp(n.x+shift[i].x+(.5-n.x)*.009,.08,.92);n.y=crawlerClamp(n.y+shift[i].y+(.5-n.y)*.009,.11,.89)})
 }
 return {nodes,edges,byId}
}
// Visit actual edges. Returning to a hub follows an already woven edge;
// moving between disconnected components draws no financial link.
function spiderGraphWalk(net){
 const pending=new Set(net.edges.map(e=>e.id)),steps=[],used=[],origin=net.nodes[0]?.id
 let at=origin
 while(pending.size&&steps.length<80){
  let edge=net.edges.find(e=>pending.has(e.id)&&(e.from===at||e.to===at))
  if(!edge){
   const queue=[{id:at,path:[]}],seen=new Set([at]);let route=null
   while(queue.length){
    const cur=queue.shift()
    if(net.edges.some(e=>pending.has(e.id)&&(e.from===cur.id||e.to===cur.id))){route=cur.path;break}
    for(const e of used){const next=e.from===cur.id?e.to:e.to===cur.id?e.from:null
     if(next&&!seen.has(next)){seen.add(next);queue.push({id:next,path:[...cur.path,{from:cur.id,to:next}]})}
    }
   }
   if(route?.length){steps.push(...route);at=route[route.length-1].to;continue}
   edge=net.edges.find(e=>pending.has(e.id));if(at!==edge.from)steps.push({from:at,to:edge.from});at=edge.from
  }
  const to=edge.from===at?edge.to:edge.from
  steps.push({from:at,to,edge:edge.id});used.push(edge);pending.delete(edge.id);at=to
 }
 return steps
}
function spiderDocPath(s,stage,paper,rect){
 const points=[{x:s.x,y:s.y}],w=stage.clientWidth
 s.plan.targets.filter(r=>!s.visited.has(r.transaction_id)).forEach((r,i)=>{
  const el=s.elements.get(r.transaction_id),m=crawlerPoint(el.querySelector('mark'),rect,stage)
  const y=m.y+paper.scrollTop-20,px=crawlerClamp(m.x-9,30,w-30)
  // Broad left-to-right passes with alternating diagonal deviations.
  const left=crawlerClamp(w*(i%2?.35:.20),35,w-38)
  points.push({x:left,y:y+(i%2?-32:18)},{x:crawlerClamp((left+px)*.5,25,w-25),y:y+(i%2?28:-28)},{x:px,y,mark:r.transaction_id})
 })
 s.waypoints=points;s.segment=0;s.segmentTime=0;s.viewportWidth=w;s.viewportHeight=stage.clientHeight
}
function spiderGraphPosition(s,n,w,h,t=1){
 const x=26+n.x*(w-52),y=20+n.y*(h-40),origin=s.origins?.get(n.id)||{x:w*.5,y:h*.5}
 const f=crawlerEase(t)
 return {x:origin.x+(x-origin.x)*f,y:origin.y+(y-origin.y)*f}
}
function spiderGraphStart(s,stage,paper,rect){
 s.origins=new Map()
 for(const r of s.plan.targets){
  const mark=s.elements.get(r.transaction_id)?.querySelector('mark')
  if(!mark)continue
  const pos=crawlerPoint(mark,rect,stage)
  for(const id of [r.sender_account,r.receiver_account])if(!s.origins.has(id))s.origins.set(id,{x:crawlerClamp(pos.x,30,stage.clientWidth-30),y:crawlerClamp(pos.y,30,stage.clientHeight-30)})
 }
 s.y-=paper.scrollTop;s.body.y=s.y;paper.scrollTop=0
 s.feet=Array.from({length:10},()=>({}));s.phase='graph';s.graphTime=0;s.graphWalk=spiderGraphWalk(s.network);s.graphDuration=650+s.graphWalk.length*175+480;s.graphEdgeStep=new Map(s.graphWalk.map((step,i)=>[step.edge,i]).filter(([id])=>id))
 $('#crawler').dataset.phase='graph';$('#crawler-state').textContent='Соединяет счета'
 $('#crawler-stage').classList.add('network-stage')
 $('#crawler-pop').hidden=true;s.popMark=null;s.pulseMark=null
 $('#spider-graph-label').hidden=false
 $('#spider-graph-label').textContent=s.network.nodes.length+' счетов · '+s.network.edges.length+' переводов в выборке'
 $('#spider-graph-nodes').innerHTML=s.network.nodes.map(n=>'<span class="spider-node '+(n.score>=70?'high':n.score>=40?'medium':'')+'" data-spider-node="'+esc(n.id)+'" title="'+esc(n.id)+'">'+esc(n.id)+'</span>').join('')
 s.nodeElements=new Map(Array.from($('#spider-graph-nodes').querySelectorAll('[data-spider-node]'),e=>[e.dataset.spiderNode,e]))
}
function spiderDrawNetwork(g,s,w,h){
 const morph=crawlerClamp(s.graphTime/650,0,1)
 const pos=new Map(s.network.nodes.map(n=>[n.id,spiderGraphPosition(s,n,w,h,morph)]))
 const visible=crawlerClamp(s.graphTime/1650,0,1)*s.network.edges.length
 s.network.edges.forEach((e,i)=>{
  const a=pos.get(e.from),b=pos.get(e.to),f=s.graphEdgeStep?crawlerClamp((s.graphTime-650)/175-(s.graphEdgeStep.get(e.id)??1000),0,1):crawlerClamp(visible-i,0,1)
  if(f<=0)return
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),end={x:a.x+dx*f,y:a.y+dy*f}
  const color=e.score>=70?'#cc7188':e.score>=40?'#c8a166':'#9b91b4'
  g.strokeStyle=color;g.lineWidth=1.8;g.globalAlpha=.8
  g.beginPath();g.moveTo(a.x,a.y)
  if(len<2)g.arc(a.x+12,a.y,12,Math.PI,Math.PI*3)
  else g.lineTo(end.x,end.y)
  g.stroke()
  if(f===1&&len>25){
   const angle=Math.atan2(dy,dx),px=b.x-Math.cos(angle)*15,py=b.y-Math.sin(angle)*15
   g.fillStyle=color;g.beginPath();g.moveTo(px,py);g.lineTo(px-8*Math.cos(angle-.48),py-8*Math.sin(angle-.48));g.lineTo(px-8*Math.cos(angle+.48),py-8*Math.sin(angle+.48));g.closePath();g.fill()
   const v=(s.graphTime/900+i*.13)%1;g.globalAlpha=.95;g.fillStyle='#ede2ff';g.beginPath();g.arc(a.x+dx*v,a.y+dy*v,2.2,0,Math.PI*2);g.fill()
  }
  g.globalAlpha=1
 })
 s.network.nodes.forEach(n=>{
  const p=pos.get(n.id),el=s.nodeElements?.get(n.id)
  if(el){el.style.left=p.x+'px';el.style.top=p.y+'px';el.style.opacity=String(.25+.75*morph)}
  g.fillStyle=n.score>=70?'#d88c9f':n.score>=40?'#d4ae79':'#b8a9dd'
  g.globalAlpha=.2;g.beginPath();g.arc(p.x,p.y,14,0,Math.PI*2);g.fill();g.globalAlpha=1
  g.beginPath();g.arc(p.x,p.y,5,0,Math.PI*2);g.fill()
 })
}
function spiderFallback(s,reason=''){
 const refs={},high=s.plan.highCount
 const highRows=s.plan.targets.filter(r=>r.risk_score>=70).sort((a,b)=>b.risk_score-a.risk_score),targets=[]
 for(const r of highRows)if(!targets.some(x=>x.reasons[0]===r.reasons[0])&&targets.length<3)targets.push(r)
 for(const r of highRows)if(!targets.includes(r)&&targets.length<2)targets.push(r)
 const lines=targets.map((r,i)=>{const alias='E'+(i+1);refs[alias]={kind:'transaction',id:r.transaction_id}
  return alias+' · '+money(r.amount)+' · риск '+r.risk_score+'/100. '+plainReason(r.reasons[0])})
 let text='В файле '+s.plan.total+' операций. Высокий риск: '+high+' на '+money(s.plan.highAmount)+'.'
 if(s.plan.cases.length)text+='\n\nВ выборке: '+[...new Set(s.plan.cases.map(c=>c.title))].join(', ')+'.'
 if(lines.length)text+='\n\nНачните проверку с этих операций:\n'+lines.join('\n')
 else text+='\n\nОпераций высокого риска не обнаружено. Это не гарантирует отсутствие нарушений.'
 text+='\n\nОценка помогает определить приоритет проверки. Для вывода нужны дополнительные сведения.'
 if(reason)text+='\n\n'+reason
 return {role:'assistant',local:true,text,refs}
}
function spiderChatUpdate(s){
 if(!s.handedOff||s.cancelled||s.dataset!==data||s.thread!==chatThread||!s.message)return
 const result=s.answer||s.partial
 if(result)acceptChatText(s.message,result,!!s.answer)
}
async function spiderPrepareAnswer(s){
 if(!offlineSnapshot)await refreshAssistantStatus()
 if(s.cancelled||s.dataset!==data)return
 if(!chatReady()||assistantStatus.provider!=='ollama'||s.wasBusy){
  $('#spider-ai-state').textContent='Сводка по правилам · без LLM'
  s.answer=spiderFallback(s,assistantStatus.provider==='remote'?'Удалённая модель требует явного подтверждения. Можно задать вопрос в чате.':s.wasBusy?'Модель уже обрабатывает другой запрос.':'Локальная Ollama сейчас недоступна.')
  spiderChatUpdate(s);return
 }
 if(crawler===s)$('#spider-ai-state').textContent='Ollama анализирует факты параллельно'
 const payload={session:s.dataset.session,thread:s.thread,scope:'dataset',question:'Дай краткий обзор всего загруженного файла и показанной сети. Приведи 2–3 проверяемых основания со ссылками на операции. Что проверить первым? Укажи, что это выборка и оценка не доказывает нарушение.',mentions:[],provider:'ollama',consent:true}
 try{
  await readChatStream(payload,s.abort.signal,event=>{
   if(s.cancelled||s.dataset!==data)return
   if(event.type==='waiting'){if(crawler===s)$('#spider-ai-state').textContent='Модель занята · ждём…';if(s.message&&chatPresentation===s.message){s.message.waiting=true;const status=chatTurn(s.message)?.querySelector('.chat-progress');if(status)status.textContent=chatProgress(s.message)}}
   if(event.type==='start'){s.partial={role:'assistant',text:'',model:event.model,refs:event.refs};if(crawler===s)$('#spider-ai-state').textContent='Ollama анализирует факты параллельно';spiderChatUpdate(s)}
   if(event.type==='delta'&&s.partial){s.partial.text+=event.text;spiderChatUpdate(s)}
   if(event.type==='done'){s.answer={role:'assistant',...event.result};if(crawler===s)$('#spider-ai-state').textContent='Ответ Ollama готов';spiderChatUpdate(s)}
  })
  if(!s.answer&&!s.cancelled)throw Error('Ответ не завершён')
 }catch(e){if(!s.cancelled&&s.dataset===data){assistantStatus={...assistantStatus,ready:false,reason:'generation_failed'};s.answer=spiderFallback(s,'Ответ Ollama не завершён. Можно повторить запрос в чате.');if(crawler===s)$('#spider-ai-state').textContent='Ollama не завершила ответ · сводка по правилам'}}
 spiderChatUpdate(s)
}
function spiderHandoff(s){
 if(s.handedOff||s.cancelled||s.dataset!==data)return
 s.handedOff=true;crawlerCancelFrame()
 resetChat(false,true);chatThread=s.thread
 setAssistantTarget({scope:'dataset'})
 chatMessages=[{role:'user',text:'Разбери загруженный файл и связанную сеть операций.',context:'Весь файл',refs:[]}]
 navigate('assistant')
 const dlg=$('#crawler'),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 const arrive=()=>{
  if(s.cancelled||s.dataset!==data||s.thread!==chatThread)return
  if(crawler===s)closeCrawler()
  dlg.classList.remove('crawler-handoff')
  $('#assistant-panel').classList.remove('assistant-arrive')
  if(!reduced){void $('#assistant-panel').offsetWidth;$('#assistant-panel').classList.add('assistant-arrive')}
  s.message=beginChatPresentation({spider:true,abort:s.abort})
  spiderChatUpdate(s);$('#chat-log').scrollTop=0
 }
 if(reduced||!dlg.open)arrive()
 else{dlg.classList.add('crawler-handoff');setTimeout(arrive,360)}
}
function crawlerFrame(now){
 const s=crawler;if(!s||s.done||s.paused||!$('#crawler').open)return
 s.raf=0
 if(data!==s.dataset){closeCrawler();return}
 const speed=Number($('#crawler-speed').value)||1,dt=Math.min(50,Math.max(1,now-(s.last||now-16)))*speed
 s.last=now;s.clock+=dt;s.flash=Math.max(0,s.flash-dt);s.pulseTime+=dt
 const stage=$('#crawler-stage'),paper=$('#crawler-paper'),rect=stage.getBoundingClientRect(),w=stage.clientWidth,h=stage.clientHeight
 if(!w||!h){s.raf=requestAnimationFrame(crawlerFrame);return}
 if(s.phase==='graph'){
  s.graphTime+=dt
  const n=s.network.nodes
  if(n.length){
   const morph=crawlerClamp(s.graphTime/650,0,1),time=Math.max(0,(s.graphTime-650)/175),i=Math.floor(time)
   const step=s.graphWalk[Math.min(i,s.graphWalk.length-1)]
   let target
   if(s.graphTime<650)target=spiderGraphPosition(s,n[0],w,h,morph)
   else if(step&&i<s.graphWalk.length){
    const a=spiderGraphPosition(s,s.network.byId.get(step.from),w,h,1),b=spiderGraphPosition(s,s.network.byId.get(step.to),w,h,1),t=time-i
    target={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t+Math.sin(t*Math.PI)*9}
   }else target={x:w-42,y:h*.5}
   const mix=1-Math.exp(-dt/62);s.x+=(target.x-s.x)*mix;s.y+=(target.y-s.y)*mix
  }
  crawlerDrawSpider(s,dt,rect,paper,stage,null)
  if(s.graphTime>=s.graphDuration){spiderHandoff(s);return}
 }else{
  if(!s.waypoints||s.viewportWidth!==w||s.viewportHeight!==h){
   // Rebuild only the not-yet-visited portion after responsive layout changes.
   spiderDocPath(s,stage,paper,rect)
  }
  const points=s.waypoints
  if(s.segment>=points.length-1){spiderGraphStart(s,stage,paper,rect);s.raf=requestAnimationFrame(crawlerFrame);return}
  const a=points[s.segment],b=points[s.segment+1]
  const duration=crawlerClamp(Math.hypot(b.x-a.x,b.y-a.y)*1.25,115,560)
  s.segmentTime+=dt
  const t=crawlerClamp(s.segmentTime/duration,0,1),pos=spiderSpline(points,s.segment,t,w)
  s.x=pos.x;s.y=pos.y
  const targetScroll=crawlerClamp(s.y-h*.43,0,Math.max(0,paper.scrollHeight-paper.clientHeight))
  paper.scrollTop+=(targetScroll-paper.scrollTop)*(1-Math.exp(-dt/85))
  if(t>=1){
   if(b.mark&&!s.visited.has(b.mark)){
    const r=s.targetMap.get(b.mark),line=s.elements.get(b.mark),mark=line.querySelector('mark')
    s.visited.add(b.mark);crawlerReveal(s,{r,line,mark})
    const next=s.plan.targets.find(r=>!s.visited.has(r.transaction_id))
    if(next)s.elements.get(next.transaction_id)?.classList.add('scanning')
   }
   s.segment++;s.segmentTime=0
  }
  crawlerDrawSpider(s,dt,rect,paper,stage,null);crawlerShowPop(s,stage,rect,dt)
 }
 s.raf=requestAnimationFrame(crawlerFrame)
}
function openCrawler(){
 if(!data||!data.rows.length)return
 if(chatBusy)resetChat()
 cancelSpiderRun();crawlerReset()
 const plan=investigationPlan(data),dlg=$('#crawler')
 $('#crawler-doc-caption').textContent=$('#filename').textContent+' · '+plan.lines.length+' строк в выборке'
 $('#crawler-lines').innerHTML=plan.lines.map(r=>`<div class="crawler-line ${r.risk_score>=70?'crawler-risk-high':r.risk_score>=40?'crawler-risk-medium':'crawler-risk-low'}" data-crawl-id="${esc(r.transaction_id)}"><div class="crawler-line-meta"><span>${esc(r.transaction_id)}</span><span>${esc(displayDate(r.timestamp))}</span></div><span class="crawler-route-text">${esc(r.sender_account)} → ${esc(r.receiver_account)}</span><mark>${money(r.amount)}</mark></div>`).join('')
 $('#crawler-total').textContent=money(plan.highAmount)
 $('#crawler-total-count').textContent=plan.highCount+' из '+plan.total+' операций'
 $('#crawler-caption').textContent='Паук исследует '+plan.targets.length+' операций из '+plan.total+'. Связи построены по реальным переводам текущего файла.'
 const elements=new Map(Array.from($('#crawler-lines').querySelectorAll('[data-crawl-id]'),el=>[el.dataset.crawlId,el]))
 const s=crawler={plan,dataset:data,elements,index:0,x:72,y:65,phase:'document',last:0,raf:0,clock:0,done:false,paused:false,flash:0,viewportWidth:0,viewportHeight:0,feet:Array.from({length:10},()=>({})),body:{x:72,y:65,angle:0,gait:0,walk:0,vx:0,vy:0},popMark:null,popTime:0,pulseMark:null,pulseTime:0,network:spiderNetwork(plan.targets),visited:new Set(),targetMap:new Map(plan.targets.map(r=>[r.transaction_id,r])),thread:newThreadId(),abort:new AbortController(),wasBusy:chatBusy,answer:null,partial:null}
 activeSpider=s
 if(!dlg.open)dlg.showModal()
 $('#crawler-stage').classList.remove('network-stage');$('#spider-graph-label').hidden=true;$('#spider-graph-nodes').innerHTML=''
 $('#crawler-paper').scrollTop=0;$('#crawler-speed').value='1'
 const cv=$('#crawler-canvas');cv.hidden=false
 const g=cv.getContext('2d');if(g)g.clearRect(0,0,cv.width,cv.height)
 $('#spider-ai-state').textContent='Проверяем подключение к локальной модели';crawlerReport();s.elements.get(plan.targets[0].transaction_id)?.classList.add('scanning')
 spiderPrepareAnswer(s)
 if(matchMedia('(prefers-reduced-motion: reduce)').matches||!g){spiderHandoff(s);return}
 s.raf=requestAnimationFrame(crawlerFrame)
}
$('#open-crawler').onclick=openCrawler
$('#crawler-close').onclick=closeCrawler
$('#crawler').addEventListener('close',()=>{if(!$('#crawler').open)crawlerReset()})
$('#crawler-paper').onscroll=()=>{if(crawler?.done)$('#crawler-canvas').hidden=true}
$('#crawler-skip').onclick=()=>{if(crawler)spiderHandoff(crawler)}
$('#crawler-restart').onclick=openCrawler
$('#crawler-pause').onclick=()=>{
 const s=crawler;if(!s||s.done)return
 s.paused=!s.paused;crawlerCancelFrame();crawlerReport()
 if(!s.paused){s.last=0;s.raf=requestAnimationFrame(crawlerFrame)}
}
$('#crawler-results').onclick=()=>{
 const high=crawler?.plan.highCount;closeCrawler();resetTableFilters();$('#filter').value=high?'high':'all';renderRows();navigate('transactions')
}
$('#crawler-findings').onclick=e=>{
 const id=e.target.closest('[data-crawl-tx]')?.dataset.crawlTx
 if(id&&lookup.has(id)){closeCrawler();inspect(id)}
}
$('#crawler-pdf').onclick=()=>{
 const plan=crawler?.plan;if(!plan)return
 closeCrawler()
 printSheet(plan.targets,'Визуальный обзор операций',null,[],`Показано ${plan.targets.length} операций из файла (${plan.total} всего). Высокий риск во всём файле: ${plan.highCount} на ${money(plan.highAmount)}. Это выборка готового анализа.`)
}

async function load(file,source='case'){
 cancelSpiderRun();closeCrawler()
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
   const url=source==='case'?'/demo.csv':source==='contrast'?'/contrast.csv':source==='investigation'?'/investigation-demo.csv':'/sample.csv'
   const response=await fetch(url,{cache:'no-store'})
   if(!response.ok)throw Error(source==='case'?'Файл кейса не найден. Выберите CSV на компьютере.':'Не удалось открыть учебный пример.')
   csv=await response.text()
  }
  const result=await post('/analyse',{csv})
  if(request!==requestId){if(result.session)post('/clear',{session:result.session}).catch(()=>{});return}
  if(data?.session)post('/clear',{session:data.session}).catch(()=>{})
  data=result;page=0;selectedChain=null;selectedGroup=null;assistantTarget=null;markedAccounts.clear();transactionReviews.clear();caseNotes.clear();queueLimit=50;activeCase=0
  resetChat()
  $('#filter').value='all';$('#search').value='';$('#depth').value='1'
  $('#summary-result').textContent=''
  $('#quality-result').textContent='Загрузите метки для текущего файла.'
  $('#quality-result').classList.add('empty')
  $('#crypto-result').textContent='Загрузите связи для текущего файла.'
  $('#crypto-result').classList.add('empty')
  $('#filename').textContent=file?.name||(source==='case'?'Файл кейса · transactions.csv':source==='contrast'?'Учебные пары · 26 переводов':source==='investigation'?'investigation_demo.csv':'Учебный пример')
  $('#contrast-help').hidden=source==='contrast'
  $('#notice').textContent=''
  render()
  if(file||source==='investigation'||source==='sample'||source==='case'&&location.hash!=='#overview')openCrawler()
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
$('#spider-demo').onclick=()=>load(null,'investigation')
$('#spider-demo-start').onclick=()=>load(null,'investigation')
$('#case-data').onclick=()=>load(null,'case')
$('#clear-data').onclick=async()=>{
 if(!data)return
 if(!confirm('Очистить текущий набор, заметки и оценки?'))return
 ++requestId;++labelRequest;stopReplay();closeGuide();closeCrawler();const previous=data
 data=null;assistantTarget=null;lookup.clear();caseNotes.clear();markedAccounts.clear();transactionReviews.clear();queueLimit=50;updateQueueCount();selectedChain=null;selectedGroup=null;resetChat()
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
refreshAssistantStatus()
