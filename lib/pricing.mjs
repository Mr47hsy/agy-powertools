import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const SOURCE = 'https://aistudio.google.com/docs/pricing';
const verifiedAt = '2026-11-19';
// Official Standard API prices, USD per million tokens. Output includes thinking.
const baseline = [
  { model: 'gemini-4-carbon', input:2, cache:.1, output:10, until:'2026-12-01', next:{input:4,cache:.2,output:20} },
  { model: 'gemini-4-argon', input:2, cache:.1, output:10, until:'2026-12-01', next:{input:4,cache:.2,output:20} },
  { model: 'gemini-4-neon', input:3, cache:.15, output:15 },
  { model: 'gemini-4-hydrogen', input:1.5, cache:.075, output:7.5 },
  { model: 'gemini-helium', input:1.5, cache:.075, output:7.5, verifiedAt:'2026-12-19' }
].map(r=>({source:SOURCE,verifiedAt,...r}));
const PARTNER_SOURCE='https://cloud.google.com/model-garden/partner-models/pricing';
const partnerBaseline=[{model:'claude-opus-5-5',input:4,output:20,cache:.2,cacheWrite:5,cacheWriteTtl:'5m'},{model:'claude-sonnet-5-5',input:2,output:10,cache:.1,cacheWrite:2.5,cacheWriteTtl:'5m'}].map(r=>({...r,source:PARTNER_SOURCE,verifiedAt}));
export function modelKey(label) { return String(label||'').toLowerCase().replace(/\([^)]*\)/g,'').trim().replace(/\s+/g,'-').replace(/(claude-(?:opus|sonnet|haiku)-\d+)\.(\d+)/,'$1-$2'); }
function pricingKey(request) {
  const raw = String(request?.model || '').trim();
  if (/orchestrator/i.test(raw)) {
    if (request?.role === 'execution' && /^orchestrator\b/i.test(raw)) return 'gemini-4-hydrogen';
    const claude = raw.match(/claude[\s-]*(opus|sonnet|haiku)[\s-]*(\d+)[.-](\d+)/i);
    if (claude) return `claude-${claude[1].toLowerCase()}-${claude[2]}-${claude[3]}`;
    const gFlash = raw.match(/gemini[\s-]*(\d+(?:\.\d+)?)[\s-]*flash(?<lite>[\s-]+lite)?/i);
    if (gFlash) return `gemini-${gFlash[1]}-flash${gFlash.groups.lite ? '-lite' : ''}`;
    if (/helium/i.test(raw)) return 'gemini-helium';
    if (/hydrogen/i.test(raw)) return 'gemini-4-hydrogen';
    if (/neon/i.test(raw)) return 'gemini-4-neon';
    if (/argon/i.test(raw)) return 'gemini-4-argon';
    if (/carbon/i.test(raw)) return 'gemini-4-carbon';
    if (request?.role === 'execution') return 'gemini-4-hydrogen';
    return 'gemini-4-carbon';
  }
  return modelKey(raw);
}
export function resolveRate(rate, { pricingMode = 'promo', date } = {}) {
  if (!rate) return null;
  const day = date || new Date().toISOString().slice(0, 10);
  const hasScheduled = Boolean(rate.until && rate.next);
  const standard = hasScheduled ? rate.next : rate;
  const promoActive = Boolean(hasScheduled && day < rate.until);
  const active = pricingMode === 'standard' ? standard : (hasScheduled && day >= rate.until ? rate.next : rate);
  return { active, standard, promo: hasScheduled ? rate : null, hasScheduled, promoActive, until: rate.until || null };
}
function findRateByKey(key, rates) {
  let rate = rates.find(candidate => key === candidate.model);
  if (!rate) {
    for (const candidate of rates) {
      if (candidate?.model && key.startsWith(candidate.model + '-') && (!rate || candidate.model.length > rate.model.length)) {
        rate = candidate;
      }
    }
  }
  return rate || null;
}
export function estimateCost(request, rates, options = {}) {
  if (!request || !Array.isArray(rates) || !rates.length) return null;
  const key = pricingKey(request);
  let rate = findRateByKey(key, rates);
  if (!rate) {
    if (/^gemini-4-[a-z]/.test(key)) {
      rate = findRateByKey(`gemini-${key.slice('gemini-4-'.length)}`, rates);
    } else if (/^gemini-(?!\d)[a-z]/.test(key)) {
      rate = findRateByKey(`gemini-4-${key.slice('gemini-'.length)}`, rates);
    }
  }
  if (!rate) return null;
  const date = request.timestampMs ? new Date(request.timestampMs).toISOString().slice(0, 10) : (options?.date || new Date().toISOString().slice(0, 10));
  const pricingMode = options?.pricingMode === 'standard' ? 'standard' : 'promo';
  const resolved = resolveRate(rate, { pricingMode, date });
  const active = resolved?.active;
  if (!active) return null;
  return (request.inputTokens * active.input + request.cacheReadTokens * active.cache + request.outputTokens * active.output) / 1e6;
}
export function parseOfficialPricing(markdown, date=new Date().toISOString().slice(0,10)) {
  if (typeof markdown !== 'string' || !markdown) return [];
  const rates=[];
  const stripStorageClauses=text=>String(text||'')
    .replace(/\$[\d.]+\s*\/\s*(?:[\d,]+|\d+(?:\.\d+)?\s*[mk]?)\s*tokens?\s+per\s+hour(?:\s*\(storage\s+price\))?(?:\s+(?:through|starting)\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4}\.?)?/gi,' ')
    .replace(/\$[\d.]+[^$\n]*?(?:storage\s+price|\bper\s+hour\b)[^$\n]*/gi,' ');
  const extractPrices=(text, excludeStorage=false)=>{
    const cleaned=excludeStorage?stripStorageClauses(text):String(text||'');
    return { text: cleaned, values: (cleaned.match(/\$([\d.]+)/g)||[]).map(s=>Number(s.slice(1))) };
  };
  const rowsToCells=rows=>{
    const header=rows.find(cells=>cells.some(cell=>/paid\s+tier/i.test(cell)));
    const paidIndex=header?header.findIndex(cell=>/paid\s+tier/i.test(cell)):-1;
    const cellFor=pattern=>{
      const row=rows.find(cells=>cells.length>=2&&pattern.test(cells[0]));
      if(!row)return '';
      return row[paidIndex>=0?paidIndex:row.length-1]??'';
    };
    return { input: cellFor(/^Input price\b/i), output: cellFor(/^Output price\b/i), cache: cellFor(/^Context caching price\b/i) };
  };
  const parseHtmlTable=table=>rowsToCells(
    [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(row=>
      [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map(cell=>
        cell[1]
          .replace(/<!--[\s\S]*?-->/g,' ')
          .replace(/<br\s*\/?>/gi,'\n')
          .replace(/<\/(?:p|div|li)>/gi,'\n')
          .replace(/<\/?[a-z][^>]*>/gi,' ')
          .replace(/&lt;/gi,'<')
          .replace(/&gt;/gi,'>')
          .replace(/&amp;/gi,'&')
          .trim()
      )
    )
  );
  const parsePipeTable=text=>{
    const lines=text.split(/\r?\n/);
    const start=lines.findIndex(line=>/^\s*\|/.test(line));
    if(start<0)return { input:'', output:'', cache:'' };
    const tableLines=[];
    for(let i=start;i<lines.length&&/^\s*\|/.test(lines[i]);i++)tableLines.push(lines[i].trim());
    return rowsToCells(
      tableLines
        .map(line=>line.replace(/^\|/,'').replace(/\|$/,'').split('|').map(cell=>cell.trim()))
        .filter(cells=>!cells.every(cell=>/^:?-+:?$/.test(cell)))
    );
  };
  for (const section of markdown.split(/^## (?!(?:Standard|Batch|Flex|Priority)[ \t\r]*$)/m).slice(1)) {
    const id=(section.match(/id="(gemini-[^"]+)"/i)||section.match(/\{#(gemini-[^}\s]+)\}/i))?.[1]?.toLowerCase();
    if (!id || /image|live|tts|embedding|robotics|transcribe|omni|nano-banana|decision/i.test(id)) continue;
    let rawInput='', rawOutput='', rawCache='';
    const legacyStandard=section.split(/tab title="Standard"/)[1]?.split(/\{% \/tab %\}/)[0];
    if (legacyStandard) {
      const chunk=label=>legacyStandard.split(new RegExp(`\\* ${label}[^\\n]*\\n`,'i'))[1]?.split(/\n\s*---/)[0]??'';
      rawInput=chunk('Input price'); rawOutput=chunk('Output price'); rawCache=chunk('Context caching price');
    } else {
      const standardLabel=section.match(/^[ \t]*(?:#{1,6}[ \t]*)?Standard[ \t\r]*$/im);
      if (!standardLabel) continue;
      const afterStandard=section.slice(standardLabel.index+standardLabel[0].length);
      const nextTab=afterStandard.match(/^[ \t]*(?:#{1,6}[ \t]*)?(?:Batch|Flex|Priority)[ \t\r]*$/im);
      const standard=nextTab?afterStandard.slice(0,nextTab.index):afterStandard;
      const table=standard.match(/<table\b[^>]*>[\s\S]*?<\/table>/i)?.[0];
      const cells=table?parseHtmlTable(table):parsePipeTable(standard);
      rawInput=cells.input; rawOutput=cells.output; rawCache=cells.cache;
    }
    const input=extractPrices(rawInput), output=extractPrices(rawOutput), cache=extractPrices(rawCache,true);
    if (!input.values.length||!output.values.length||!cache.values.length) continue;
    const r={model:id,input:input.values[0],output:output.values[0],cache:cache.values[0],source:SOURCE,verifiedAt:date};
    const future=`${input.text}\n${output.text}\n${cache.text}`.match(/starting ([A-Z][a-z]+ \d{1,2}, \d{4})/i);
    if(future&&input.values[1]!=null&&output.values[1]!=null&&cache.values[1]!=null){
      const parsedUntil=new Date(`${future[1]} 00:00:00 UTC`);
      if(Number.isFinite(parsedUntil.getTime())){
        r.until=parsedUntil.toISOString().slice(0,10);
        r.next={input:input.values[1],output:output.values[1],cache:cache.values[1]};
      }
    }
    // Multi-tier and modality prices need a richer usage breakdown. Leave them unpriced.
    if([input,output,cache].some(({values})=>values.length>(r.until?2:1)))continue;
    rates.push(r);
  }
  return rates;
}
export function parsePartnerPricing(html, date=new Date().toISOString().slice(0,10)) {
  if (typeof html !== 'string' || !html) return [];
  const matches=[];
  const re=/>\s*(?:Claude\s+)?(Opus|Sonnet|Haiku)\s+(\d+(?:\.\d+)?)\s*</gi;
  let m;
  while((m=re.exec(html))!==null){
    matches.push({family:m[1].toLowerCase(),version:m[2].replace(/\./g,'-'),index:m.index});
  }
  const seen=new Set(),rates=[];
  for(let i=0;i<matches.length;i++){
    const cur=matches[i],id=`claude-${cur.family}-${cur.version}`;
    if(seen.has(id))continue;
    const end=Math.min(i+1<matches.length?matches[i+1].index:html.length,cur.index+6500);
    const text=html.slice(cur.index,end).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
    const input=Number(text.match(/\bInput\s*\$([\d.]+)/i)?.[1]);
    const output=Number(text.match(/\bOutput\s*\$([\d.]+)/i)?.[1]);
    const cache=Number(text.match(/\bCache\s+(?:Hit|Read)\s*\$([\d.]+)/i)?.[1]);
    const cacheWrite=Number(text.match(/\b5m\s+Cache\s+Write\s*\$([\d.]+)/i)?.[1]);
    if([input,output,cache].every(Number.isFinite)){
      seen.add(id);
      rates.push({model:id,input,output,cache,...(Number.isFinite(cacheWrite)?{cacheWrite,cacheWriteTtl:'5m'}:{}),source:PARTNER_SOURCE,verifiedAt:date});
    }
  }
  return rates;
}
export function createPricingStore(directory) {
  const path=join(directory,'pricing.json');
  const defaults=[...baseline,...partnerBaseline];
  const get=()=>{try{const data=JSON.parse(readFileSync(path,'utf8'));if(Array.isArray(data.rates))return {...data,rates:[...data.rates,...defaults.filter(r=>!data.rates.some(p=>p.model===r.model))]};}catch{}return{rates:defaults,checkedAt:verifiedAt,source:SOURCE,status:'snapshot'};};
  return {get,async refresh(){
    const [mainRes,partnerRes]=await Promise.allSettled([
      fetch(SOURCE,{headers:{Accept:'text/markdown'},signal:AbortSignal.timeout(10000)}),
      fetch(PARTNER_SOURCE,{signal:AbortSignal.timeout(8000)})
    ]);
    if(mainRes.status!=='fulfilled'||!mainRes.value.ok)throw Error(`价格查询失败 (${mainRes.status==='fulfilled'?mainRes.value.status:'network'})`);
    const rates=parseOfficialPricing(await mainRes.value.text());
    if(!rates.length)throw Error('官方价格页面格式已变化');
    let partnerRates=[];
    try{
      if(partnerRes.status==='fulfilled'&&partnerRes.value.ok){
        partnerRates=parsePartnerPricing(await partnerRes.value.text());
      }
    }catch{}
    const merged=[...rates,...(partnerRates.length?partnerRates:get().rates.filter(r=>r.model.startsWith('claude-')))];
    const data={rates:[...merged,...defaults.filter(r=>!merged.some(p=>p.model===r.model))],checkedAt:new Date().toISOString(),source:SOURCE,status:'live'};
    mkdirSync(directory,{recursive:true});writeFileSync(path,JSON.stringify(data,null,2));return data;
  }};
}
