// Lightweight JavaScriptCore regression harness. It exercises functions with
// synthetic data, not browser layout, accessibility or real network requests.
// Usage: jsc tests/test_frontend.js -- /tmp/trace-test-data.json
// Node is optional; macOS JavaScriptCore also supports this harness.
const sourceFile=typeof readFile==='function'?readFile:p=>require('node:fs').readFileSync(p,'utf8')
const args=typeof process==='object'?process.argv.slice(2):arguments
const log=typeof print==='function'?print:console.log
const map=new Map(), fail=msg=>{throw Error(msg)}
class Fake {
 constructor(){this.value='';this.dataset={};this.hidden=false;this.open=false;this.style={};this.classes=new Set();this.classList={add:x=>this.classes.add(x),remove:x=>this.classes.delete(x),contains:x=>this.classes.has(x),toggle:(x,b)=>{if(b??!this.classes.has(x))this.classes.add(x);else this.classes.delete(x)}}}
 set innerHTML(s){this._html=s}
 get innerHTML(){return this._html||''}
 querySelector(x){return get(x)}
 querySelectorAll(){return []}
 insertAdjacentHTML(where,html){this.innerHTML=where==='afterbegin'?html+this.innerHTML:this.innerHTML+html}
 remove(){}
 removeAttribute(){}
 setAttribute(){}
 append(){}
 prepend(){}
 focus(){}
 scrollTo(){}
 scrollIntoView(){}
 showModal(){this.open=true}
 close(){this.open=false}
 click(){this.onclick?.()}
 addEventListener(){}
}
function get(s){if(!map.has(s))map.set(s,new Fake());return map.get(s)}
const document={querySelector:get,querySelectorAll:()=>[],body:get('body'),createElement:()=>new Fake(),addEventListener(){}}
const window={scrollTo(){},print(){printed=true}}
const localStorage={getItem(){return 'light'},setItem(){}}
const matchMedia=()=>({matches:false})
const setInterval=()=>1,clearInterval=()=>{},setTimeout=()=>{}
const alert=fail
let printed=false
let script=sourceFile('static/app.js')
script=script.slice(0,script.indexOf('async function load(file,source'))
let testData=sourceFile(args[0])
eval(script+'\ndata='+testData+';\n'+`
render()
if(!document.body.classList.contains('ready'))fail('missing ready state')
if(!$('#risk-distribution').innerHTML.includes('data-risk="high"')||!$('#risk-distribution').innerHTML.includes('>'+data.stats.high+'</strong>'))fail('distribution does not use calculated counts')
const acc=Object.keys(data.accounts)[0];$('#account').value=acc;$('#depth').value='1'
setAssistantTarget()
if(!$('#assistant-evidence').innerHTML.includes(data.accounts[acc].risk_score+'/100')||!$('#assistant-evidence').innerHTML.includes('data-tx='))fail('missing grounded AI context')
const firstTx=data.rows[0].transaction_id
// Ghost integration: filters combine without changing model output.
const beforeScores=JSON.stringify(data.rows.map(r=>[r.transaction_id,r.risk_score]))
const plan=crawlerPlan(data.rows)
const high=data.rows.filter(r=>r.risk_score>=70)
if(plan.highCount!==high.length||plan.highAmount!==high.reduce((n,r)=>n+r.amount,0)||plan.total!==data.rows.length)fail('crawler full totals')
if(plan.targets.length>12||new Set(plan.targets.map(r=>r.transaction_id)).size!==plan.targets.length||plan.lines.length>36)fail('crawler unbounded or duplicated selection')
if(plan.targets.some(r=>!plan.lines.includes(r)||!data.rows.includes(r)||(high.length&&r.risk_score<70)))fail('crawler target not grounded in original risk')
if(plan.targets.some((r,i)=>i&&r.timestamp<plan.targets[i-1].timestamp))fail('crawler chronology')
const motion=crawlerTrajectory({x:34,y:70},{x:280,y:410},-35,390,800)
const pathStart=crawlerAt(motion,0),pathEnd=crawlerAt(motion,800)
if(pathStart.x!==34||pathStart.y!==70||pathEnd.x!==280||pathEnd.y!==410)fail('crawler motion endpoints')
for(let t=0;t<=800;t+=8){const p=crawlerAt(motion,t);if(!Number.isFinite(p.x+p.y)||p.x<18||p.x>372)fail('crawler trajectory out of viewport')}
if(crawlerEase(0)!==0||crawlerEase(1)!==1||crawlerEase(.01)>.001||crawlerEase(.99)<.999)fail('crawler easing produces jumps')
const ghostFeet=Array.from({length:10},()=>({}))
crawlerStepFeet(ghostFeet,120,180,0,0,0,16,1,0)
const planted=ghostFeet.map(f=>[f.x,f.y])
crawlerStepFeet(ghostFeet,122,181,0,0,0,16,1,0)
if(JSON.stringify(planted)!==JSON.stringify(ghostFeet.map(f=>[f.x,f.y])))fail('crawler resting feet slide')
for(let i=0;i<60;i++){
 crawlerStepFeet(ghostFeet,122+i*6,181+i*2,.4,.4,.12,16,1,0)
 if(ghostFeet.filter(f=>f.t<1).length>4||ghostFeet.some(f=>!Number.isFinite(f.x+f.y+f.lift)||f.t<0||f.t>1))fail('crawler grounded step invalid')
}
if(!ghostFeet.some((f,i)=>Math.hypot(f.x-planted[i][0],f.y-planted[i][1])>50))fail('crawler steps did not follow body')


const preview=investigationPlan(data),net=spiderNetwork(preview.targets)
if(preview.targets.length>10||net.edges.length!==preview.targets.length)fail('spider preview limit')
for(const edge of net.edges){const row=data.rows.find(r=>r.transaction_id===edge.id);if(!row||edge.from!==row.sender_account||edge.to!==row.receiver_account||edge.amount!==row.amount||edge.score!==row.risk_score)fail('spider invented edge')}
if(net.nodes.some(n=>!Number.isFinite(n.x+n.y)||n.x<0||n.x>1||n.y<0||n.y>1))fail('spider graph geometry')
const walk=spiderGraphWalk(net)
if(new Set(walk.filter(x=>x.edge).map(x=>x.edge)).size!==net.edges.length)fail('spider missed a real edge')
for(const step of walk){if(!net.byId.has(step.from)||!net.byId.has(step.to))fail('spider walk unknown node');if(step.edge&&!net.edges.some(e=>e.id===step.edge&&((e.from===step.from&&e.to===step.to)||(e.to===step.from&&e.from===step.to))))fail('spider walk invented edge')}

const zig=[{x:30,y:40},{x:150,y:65},{x:90,y:110},{x:280,y:160}]
for(let i=0;i<zig.length-1;i++){const a=spiderSpline(zig,i,0,390),b=spiderSpline(zig,i,1,390);if(Math.abs(a.x-zig[i].x)>1e-6||Math.abs(b.x-zig[i+1].x)>1e-6||Math.abs(b.y-zig[i+1].y)>1e-6)fail('spider spline continuity')}
const noHigh=crawlerPlan(data.rows.map(r=>({...r,risk_score:20})))
if(noHigh.highCount!==0||noHigh.highAmount!==0||noHigh.targets.length>6||noHigh.targets.some(r=>r.risk_score>=70))fail('crawler false positive on clean data')
if(JSON.stringify(data.rows.map(r=>[r.transaction_id,r.risk_score]))!==beforeScores)fail('crawler changed existing risk scores')

const example=data.rows[0]
const sorted=filteredTransactions(data.rows,{risk:'all',sort:'amount'})
if(sorted.length!==data.rows.length||sorted.some((r,i)=>i&&r.amount>sorted[i-1].amount))fail('amount sort')
const filtered=filteredTransactions(data.rows,{risk:'all',channel:example.channel,city:example.city,hour:example.timestamp.slice(11,13),min:example.amount})
if(!filtered.some(r=>r.transaction_id===firstTx)||filtered.some(r=>r.channel!==example.channel||r.city!==example.city||r.timestamp.slice(11,13)!==example.timestamp.slice(11,13)||r.amount<example.amount))fail('combined filters')
const latest=filteredTransactions(data.rows,{sort:'recent'})
if(latest.some((r,i)=>i&&r.timestamp>latest[i-1].timestamp))fail('recent sort')
const unusual=filteredTransactions(data.rows,{sort:'unusual'})
if(unusual.some((r,i)=>i&&r.ml_percentile>unusual[i-1].ml_percentile))fail('model sort')
inspect(firstTx)
$('#tx-review-status').value='pending';$('#tx-review-note').value='<script>test</script>'
$('#tx-review-save').onclick()
if(txReview(firstTx).status!=='pending'||!$('#queue-items').innerHTML.includes('&lt;script&gt;test&lt;/script&gt;'))fail('review queue or escaping')
if($('#queue-items').innerHTML.includes('<script>'))fail('unsafe queue note')
if(filteredTransactions(data.rows,{status:'pending'}).length!==1)fail('review filter')
if(JSON.stringify(data.rows.map(r=>[r.transaction_id,r.risk_score]))!==beforeScores)fail('review changed model scores')
$('#tx-review-status').value='explained';$('#tx-review-save').onclick()
if(!$('#queue-items').innerHTML.includes('Завершено')||!$('#queue-count').hidden)fail('finished review')
$('#tx-review-status').value='new';$('#tx-review-note').value='';$('#tx-review-save').onclick()
if(transactionReviews.size!==0)fail('review reset')
if(!$('#overview-insights').innerHTML.includes('data-insight-kind="channel"'))fail('missing breakdown')
const local=localChatAnswer('Почему такой риск?', [{kind:'transaction',id:firstTx}], data.rows)
if(!local.local||local.refs.E1?.id!==firstTx||!local.text.includes('риск'))fail('offline assistant grounding')
if(!localChatAnswer('Какой цвет неба?',[],data.rows).text.includes('Без языковой модели'))fail('offline assistant pretends to know')

$('#detail').close()
if(!mentionCandidates(firstTx).some(x=>x.kind==='transaction'&&x.id===firstTx))fail('mention search failed')
addMention('transaction',firstTx)
if(!$('#chat-attachments').innerHTML.includes(firstTx)||chatRefs.length!==1)fail('mention attachment missing')
if(!typedRefs('Почему @'+firstTx+'?').some(x=>x.id===firstTx))fail('typed mention missing')
const safe=chatAnswerHTML('<script>E1</script> E999',{E1:{kind:'transaction',id:firstTx}})
if(safe.includes('<script>')||!safe.includes('data-tx=')||!safe.includes('неподтверждённая ссылка'))fail('chat escaping or reference grounding')
// Word presentation must preserve spaces, paragraph breaks, and full citations
// even when arbitrary NDJSON/token boundaries split an identifier.
const fragments=['Проверьте E','12:  ','перевод',' \\n\\n','и счёт A','7.']
let buffer='',shown=''
for(const fragment of fragments){
 buffer+=fragment
 const parts=revealUnits(buffer.slice(shown.length))
 if(parts.some(x=>! /\\s$/.test(x)))fail('unfinished streamed word escaped')
 shown+=parts.join('')
 if(!buffer.startsWith(shown))fail('stream lost or duplicated text')
 if(/(?:^|\\s)[EA]$|(?:^|\\s)[EA]\\d$/.test(shown))fail('half citation displayed')
}
shown+=revealUnits(buffer.slice(shown.length),true).join('')
if(shown!==buffer||shown!=='Проверьте E12:  перевод \\n\\nи счёт A7.')fail('word reveal corrupted final response')
if(revealUnits('E1',false).length||revealUnits('E12 ',false)[0]!=='E12 '||revealUnits('последнее',true)[0]!=='последнее')fail('word boundary handling')
// Keep functional warnings while removing model/debug labels and redundant copy.
const oldStatus=assistantStatus
assistantStatus={provider:'ollama',ready:true,chat_supported:true,model:'qwen3:4b-instruct'}
paintAssistantStatus()
if($('#assistant-status').textContent!=='ИИ подключён'||$('#chat-hint').textContent!=='')fail('local model technical copy visible')
if(chatSource({model:'qwen3:4b-instruct'})!==''||chatSource({local:true})!=='Сводка без ИИ'||!chatSource({error:true}))fail('assistant message source labelling')
assistantStatus={provider:'remote',ready:true,chat_supported:true,model:'example'}
paintAssistantStatus()
if(!$('#assistant-status').textContent.includes('Удалённый')||!$('#chat-hint').textContent.includes('компьютер участника'))fail('remote consent mode not indicated')
assistantStatus={provider:'ollama',ready:false,reason:'generation_failed'}
paintAssistantStatus()
if(!$('#assistant-status').textContent.includes('Ошибка ИИ')||$('#assistant-help').hidden)fail('offline help hidden')
assistantStatus=oldStatus;paintAssistantStatus()
const markup=sourceFile('static/index.html')
if(!markup.includes('<title>Fraudlytics')||!markup.includes('<span>Fraudlytics</span>')||!markup.includes('href="/fraudlytics-icon.webp"')||!markup.includes('src="/fraudlytics-icon.webp"'))fail('missing current brand or brand icon')
if(markup.includes('<title>TRACE')||markup.includes('<span>Trace</span>'))fail('old brand remains in UI')

for(const removed of ['id="export-main"','Операции по приоритету проверки','Задавайте вопросы по операциям, счетам и расследованиям.','От выбранного счёта к связанным переводам.','Счета, операции и расследования, которые вы отметили.','Локально на вашем компьютере. Ответ — черновик, не решение.']){
 if(markup.includes(removed))fail('redundant interface copy remains')
}
if(!markup.includes('id="download"')||!guideSteps.some(s=>s.view==='transactions'&&s.target==='#download'))fail('export or guide lost')
if(!relevant().rows.every(r=>r.sender_account===acc||r.receiver_account===acc))fail('incorrect account rows')
$('#summary').onclick()
if(!$('#summary-result').innerHTML.includes('Локальная сводка'))fail('missing summary')
drawGraph()
if(!$('#graph').innerHTML.includes('data-edge'))fail('missing graph')
$('#print-report').onclick()
if(!printed)fail('print action failed')
if(data.routes.length){
 navigate('routes')
 if(!$('#featured').innerHTML.includes('Воспроизвести'))fail('missing replay')
 if(!$('#replay-story').textContent)fail('missing step explanation')
}
for(const [i,episode] of data.episodes.entries()){
 activeCase=data.routes.length+i
 navigate('routes')
 if(!$('#featured').innerHTML.includes('episode-row'))fail('missing evidence rows')
 $('#map').onclick()
 if(!$('#graph').innerHTML.includes('data-edge'))fail('missing episode map')
 if(episode.kind==='reunion'){
  const sink=Object.keys(episode.roles).find(a=>episode.roles[a]==='Получатель')
  if(!$('#graph').innerHTML.includes('data-id="'+sink+'"'))fail('reunion graph lost its terminal recipient')
 }
 inspect(episode.transactions[0])
 if(!$('#detail').innerHTML.includes('Посмотреть связанные операции'))fail('missing episode navigation')
 $('#detail').close()
}
showGuide(1)
if($('#guide').hidden||!$('.toolbar').classList.contains('guided'))fail('guide missing highlight')
closeGuide()
if(!$('#guide').hidden||$('.toolbar').classList.contains('guided'))fail('guide cleanup failed')
inspect(data.rows[0].transaction_id)
if(!$('#detail').innerHTML.includes('Как рассчитаны баллы'))fail('missing details')
const cryptoRows=[
 {from_type:'bank',from_id:acc,to_type:'wallet',to_id:'W1'},
 {from_type:'wallet',from_id:'W1',to_type:'wallet',to_id:'W2'},
 {from_type:'wallet',from_id:'W2',to_type:'wallet',to_id:'W3'},
 {from_type:'wallet',from_id:'W3',to_type:'wallet',to_id:'W4'},
 {from_type:'wallet',from_id:'WIN',to_type:'bank',to_id:acc},
 {from_type:'wallet',from_id:'UNRELATED',to_type:'wallet',to_id:'OTHER'}
]
const links=cryptoReachability(cryptoRows)
if(!links.some(x=>x.wallet==='W2'&&x.depth===2&&!x.incoming)||!links.some(x=>x.wallet==='WIN'&&x.incoming&&x.depth===1))fail('missing explicit wallet connections')
if(links.some(x=>x.wallet==='W4'||x.wallet==='UNRELATED'))fail('crypto depth or disconnected wallet')
if(!cryptoLinks(cryptoRows).includes('Связанных кошельков'))fail('missing crypto summary')
log('Frontend function smoke passed')
`)
