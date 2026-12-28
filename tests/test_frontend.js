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
const acc=Object.keys(data.accounts)[0];$('#account').value=acc;$('#depth').value='1'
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
log('Frontend function smoke passed')
`)
