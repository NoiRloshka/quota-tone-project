// Quality panel checks. Run with Node from the project root.
// node tests/test_review.js
const source = typeof readFile==='function'?readFile('static/app.js'):require('node:fs').readFileSync('static/app.js','utf8')
const start = source.indexOf('function reviewAt(')
const end = source.indexOf('let labelRequest=', start)
if(start<0 || end<start) throw Error('Review functions missing')
const nodes=new Map()
const $=selector=>{
 if(!nodes.has(selector))nodes.set(selector,{
  classList:{remove(){}},querySelectorAll(){return []},value:'70',innerHTML:''
 })
 return nodes.get(selector)
}
const {reviewAt,renderReview}=new Function('$','esc',
 source.slice(start,end)+';return {reviewAt,renderReview}')($,String)
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const rows=[['a',70,1],['b',69,1],['c',85,0],['d',40,0],['e',35,1],['f',99,0]]
const original=JSON.stringify(rows)
const base=reviewAt(rows,70)
check(base.tp===1 && base.fp===2 && base.fn===2 && base.tn===1,'cutoff')
check(base.precision===1/3 && base.recall===1/3 && base.f1===1/3,'metrics')
check(base.alarms[0].id==='f' && base.missed[0].id==='e','sort order')
check(reviewAt([['x',20,0]],70).precision===null,'no predictions')
check(reviewAt([['x',80,0]],70).recall===null,'no positives')
check(reviewAt([['x',20,0]],70).f1===null,'undefined F1')
renderReview({review:rows,labeled:6,total:8})
check($('#review-links').innerHTML.includes('data-review="e"'),'missing link')
check($('#review-summary').innerHTML.includes('Матрица ошибок') && $('#review-summary').innerHTML.includes('Ложные тревоги'),'missing visual error matrix')
check($('#review-summary').innerHTML.includes('33,3%'),'displayed precision')
check($('#quality-result').innerHTML.includes('6 из 8'),'partial labels')
$('#review-threshold').value='40'
$('#review-threshold').onchange()
check($('#review-summary').innerHTML.includes('отобрано <b>5</b>'),'threshold change')
check(JSON.stringify(rows)===original,'scores mutated')
;(typeof print==='function'?print:console.log)('Review checks passed')
