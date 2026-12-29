// Stand-in for Yuvomi's /i18n.js. Query: ?lang=de|en &clock=12h|24h &region=en-US
const q=new URLSearchParams(location.search); const L=q.get('lang')||'en'; const D={};
export const ready=Promise.all(['de','en'].map(async l=>{D[l]=await(await fetch(`/m/wall-planner/locales/${l}.json`)).json()}));
export const getLocale=()=>L; export const getFormatLocale=()=>q.get('region')||L; export const getTimeFormat=()=>q.get('clock')||'24h';
const look=k=>{k=k.replace('extensions.wall-planner.','');return D[L]?.[k]??D.en[k]};
export function t(key,p={}){let s; if(typeof p.count==='number'){const c=new Intl.PluralRules(L).select(p.count); s=look(`${key}_${c}`)??look(`${key}_other`)??look(key);} else s=look(key);
 if(s==null){(window.__miss??=[]).push(key);return key}
 return s.replace(/\{\{(\w+)\}\}(\.?)/g,(m,n,d)=>{if(!(n in p)){(window.__miss??=[]).push(key+':'+n);return m} const v=String(p[n]);return d&&v.endsWith('.')?v:v+d})}
