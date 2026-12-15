import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const readme=readFileSync(new URL('./README.md',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const [logic,ui]=scripts;
const model=names=>runInNewContext(logic+'\n({'+names+'})');
test('Автономная страница и сценарии',()=>{
  assert.equal(scripts.length,2);
  new Script(scripts.join('\n'));
  assert.doesNotMatch(html,/<script[^>]*\bsrc=|<iframe|<form|@import|fetch\(|XMLHttpRequest|sendBeacon|localStorage/i);
  assert.match(html,/name="viewport"/);
  assert.match(html,/@media print/);
  const ids=[...html.matchAll(/\sid="([\w-]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,id] of ui.matchAll(/(?:\$\(|setText\(|fillList\()'([\w-]+)'/g)){
    assert.ok(ids.includes(id),'Не найден '+id);
  }
});
test('Внешние ссылки имеют нужные домены и метки',()=>{
  for(const text of [readme,html]) {
    const urls=[...text.replaceAll('&amp;','&').matchAll(/https?:\/\/[^\s)"]+/g)].map(m=>new URL(m[0]));
    assert.ok(urls.some(u=>u.hostname==='tehnozion.com'));
    assert.ok(urls.some(u=>u.hostname==='tz-krd.ru'));
    for(const url of urls){
      if(url.hostname==='github.com') {
        assert.equal(url.href,'https://github.com/vitalfom2004/diesel-generator-used-inspection/releases/latest/download/index.html');
        continue;
      }
      assert.equal(url.protocol,'https:');
      assert.ok(['tehnozion.com','tz-krd.ru'].includes(url.hostname));
      assert.equal(url.searchParams.get('utm_source'),'github');
      assert.equal(url.searchParams.get('utm_medium'),'referral');
      assert.equal(url.searchParams.get('utm_campaign'),'dgu_used');
      assert.ok(url.searchParams.get('utm_content'));
    }
  }
});
const {assessment,protocol,checks,fields,costs}=model('assessment,protocol,checks,fields,costs');
const sample=runInNewContext('('+ui.match(/const sample=on\?(\{[\s\S]+?\}):\{\};/)[1]+')');
test('Пример сравнивает сопоставимые цены и выявляет обратный ход показаний',()=>{
  const result=assessment(sample);
  assert.equal(result.fresh,1240000);
  assert.equal(result.used,990000);
  assert.equal(result.diff,250000);
  assert.equal(result.confirmed.length,3);
  assert.ok(result.issues.some(t=>t.includes('меньше')));
  assert.ok(result.issues.some(t=>t.includes('В акте ТО')));
  const report=protocol({...sample,demo:true},result);
  for(const phrase of ['Демонстрационный','ДГУ 100 кВт','Акт'.toLowerCase(),'Наработка','Пример 01','меньше','Уточнить'.toUpperCase()]) assert.ok(report.includes(phrase),phrase);
});
test('Пустой лист не подтверждает состояние и не считает неизвестную цену нулевой',()=>{
  const result=assessment({});
  assert.equal(result.confirmed.length,0);
  assert.equal(result.gaps.length,checks.length+fields.length);
  assert.equal(result.fresh,null);
  assert.equal(result.used,null);
  assert.equal(result.diff,null);
  assert.doesNotMatch(protocol({},result),/NaN|undefined/);
});
test('Все статусы требуют явной записи, пустой комментарий не засчитывается',()=>{
  const data={...sample,current:'3550'};
  for(const [key] of checks) {data[key+'Status']='verified';data[key+'Evidence']='акт 7';}
  assert.equal(assessment(data).confirmed.length,checks.length);
  assert.equal(assessment(data).gaps.length,0);
  data.idEvidence='  ';
  assert.equal(assessment(data).confirmed.length,checks.length-1);
  assert.ok(assessment(data).gaps.some(t=>t.includes('источник')));
});
test('Несопоставимые условия или пропуск в смете блокируют разницу',()=>{
  assert.equal(assessment({...sample,sameScope:false}).diff,null);
  for(const [key] of costs) for(const invalid of ['','-1','1e3','1.009','NaN','1,0,9','1 0']){
    assert.equal(assessment({...sample,[key]:invalid}).diff,null);
  }
  assert.equal(assessment({...sample,newPrice:'0'}).diff,null);
  assert.equal(assessment({...sample,newPrice:'1 000,01',newExtras:'0',usedPrice:'1000.02',usedExtras:'0'}).diff,-0.01);
  assert.equal(assessment({...sample,newPrice:'950000'}).diff,0);
});
test('Учитываются реальные нулевые показания, даты и номера проверяются отдельно',()=>{
  const data={current:'0',last:'0',serial:' abc-7 ',paper:'ABC-7',lastDate:'2026-03-01',date:'2026-03-02'};
  assert.equal(assessment(data).issues.length,0);
  assert.equal(assessment({...data,paper:'ABC7'}).issues.length,1);
  assert.equal(assessment({...data,date:'2026-02-28'}).issues.length,1);
  assert.ok(assessment({...data,current:'-0,1'}).bad.includes('current'));
  assert.equal(assessment({...data,current:'1,5',last:'1.6'}).issues.length,1);
});
test('Поля осмотра присутствуют в верстке, примечание сохраняется без обработки разметки',()=>{
  for(const [k] of fields)assert.ok(html.includes('id="'+k+'"'));
  const d={nextStep:'Текст & <метка> "запрос"'};
  assert.ok(protocol(d,assessment(d)).includes(d.nextStep));
  assert.match(ui,/setText\('report',protocol/);
});
