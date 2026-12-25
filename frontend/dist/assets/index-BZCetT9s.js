import{$ as b,A as k,B as te,C as U,D as i,E as a,F as o,G as s,H as c,I as l,J as u,K as d,L as f,M as p,N as m,O as h,P as g,Q as _,R as v,S as y,T as e,U as x,V as S,W as C,X as w,Y as T,Z as E,_ as D,a as O,b as t,c as A,d as j,f as M,g as N,h as P,i as F,j as I,k as L,l as R,m as z,n as B,o as V,p as H,q as ee,r as n,s as ne,t as re,u as ie,v as ae,w as r,x as W,y as G,z as oe}from"./naive-ui-v14Iu34A.js";import{t as se}from"./echarts-B4rSZUOi.js";(function(){let e=document.createElement(`link`).relList;if(e&&e.supports&&e.supports(`modulepreload`))return;for(let e of document.querySelectorAll(`link[rel="modulepreload"]`))t(e);new MutationObserver(e=>{for(let n of e)if(n.type===`childList`)for(let e of n.addedNodes)e.tagName===`LINK`&&e.rel===`modulepreload`&&t(e)}).observe(document,{childList:!0,subtree:!0});function t(e){var t;if(e.ep)return;e.ep=!0;let n=(t={},e.integrity&&(t.integrity=e.integrity),e.referrerPolicy&&(t.referrerPolicy=e.referrerPolicy),t.credentials=e.crossOrigin===`use-credentials`?`include`:e.crossOrigin===`anonymous`?`omit`:`same-origin`,t);fetch(e.href,n).catch(()=>{})}})(),window.Vue=r,window.echarts=se;var ce=document.querySelector(`meta[name="x-local-token"]`),le=ce?ce.content:``;function ue(e,t=!0){let n={Accept:`application/json`};return t&&(n[`Content-Type`]=`application/json`),e!==`GET`&&(n[`X-Local-Token`]=le),n}async function de(e){let t=null;try{t=await e.json()}catch{try{t={error:{message:await e.text()}}}catch{t=null}}let n=(t&&typeof t==`object`&&`error`in t?t.error:null)||{},r=Error(n.message||`请求失败（HTTP ${e.status}）`);return r.status=e.status,r.code=n.code||``,r.details=n.details??null,r}async function fe(e,t,n,r={}){let i={method:e,headers:ue(e,!0)},a;n!=null&&(i.body=JSON.stringify(n));try{a=await fetch(t,i)}catch{throw Error(`无法连接到本机服务，请确认平台进程仍在运行。`)}if(!a.ok)throw await de(a);return r.text?await a.text():await a.json()}var pe=new Map;function me(e,t,n){return pe.clear(),fe(e,t,n)}var K={get:function(e){if(pe.has(e))return pe.get(e);let t=fe(`GET`,e).finally(()=>{pe.get(e)===t&&pe.delete(e)});return pe.set(e,t),t},post:(e,t)=>me(`POST`,e,t===void 0?{}:t),put:(e,t)=>me(`PUT`,e,t),del:e=>me(`DELETE`,e),async postForm(e,t){let n=ue(`POST`,!1),r;try{r=await fetch(e,{method:`POST`,headers:n,body:t})}catch{throw Error(`无法连接到本机服务，请确认平台进程仍在运行。`)}if(!r.ok)throw await de(r);return await r.json()},async download(e,{method:t=`GET`,body:n,fallbackName:r=`download.json`}={}){let i={method:t,headers:ue(t,!0)},a;n!==void 0&&(i.body=JSON.stringify(n));try{a=await fetch(e,i)}catch{throw Error(`无法连接到本机服务，请确认平台进程仍在运行。`)}if(!a.ok)throw await de(a);let o=await a.blob(),s=r,c=(a.headers.get(`Content-Disposition`)||``).match(/filename="?([^";]+)"?/i);c&&(s=c[1]);let l=URL.createObjectURL(o),u=document.createElement(`a`);return u.href=l,u.download=s,document.body.appendChild(u),u.click(),u.remove(),setTimeout(()=>URL.revokeObjectURL(l),3e3),s}},he=null,ge={favorites:`mh.favorites`,collapsed:`mh.sidebarCollapsed`,taskbar:`mh.taskbarCollapsed`,read:`mh.notifRead`,alertsOff:`mh.alertsOff`,recent:`mh.recent`,silence:`mh.silenceMinutes`,theme:`mh.theme`};function _e(e,t){try{let n=window.localStorage.getItem(e);return n===null?t:JSON.parse(n)}catch{return t}}function et(e,t){try{window.localStorage.setItem(e,JSON.stringify(t))}catch{}}var q=u({toasts:[],dialRefresh:0,lastDialResult:null,routesTick:0,favorites:_e(ge.favorites,[]),sidebarCollapsed:_e(ge.collapsed,!1),taskbarCollapsed:_e(ge.taskbar,!1),cmdkOpen:!1,notifOpen:!1,helpOpen:!1,alertsOff:_e(ge.alertsOff,!1),recent:_e(ge.recent,[]),silenceMinutes:_e(ge.silence,60),theme:_e(ge.theme,`system`),themeEffective:`light`,notifications:[],readKeys:_e(ge.read,[])});q.favorites=[...new Set(q.favorites.map(e=>e===`dial`?`dial-management`:e))],q.silenceMinutes=[15,60,240].includes(Number(q.silenceMinutes))?Number(q.silenceMinutes):60;var tt=[`system`,`light`,`dark`],nt={system:`跟随系统`,light:`浅色`,dark:`深色`};tt.includes(q.theme)||(q.theme=`system`),q.recent=(Array.isArray(q.recent)?q.recent:[]).filter(e=>e&&typeof e.hash==`string`&&e.hash.startsWith(`#/`)).slice(0,8),s(()=>q.favorites,e=>et(ge.favorites,e),{deep:!0}),s(()=>q.sidebarCollapsed,e=>et(ge.collapsed,e)),s(()=>q.taskbarCollapsed,e=>et(ge.taskbar,e)),s(()=>q.readKeys,e=>et(ge.read,e),{deep:!0}),s(()=>q.alertsOff,e=>et(ge.alertsOff,e)),s(()=>q.recent,e=>et(ge.recent,e),{deep:!0}),s(()=>q.silenceMinutes,e=>et(ge.silence,e));var rt=window.matchMedia?window.matchMedia(`(prefers-color-scheme: dark)`):null;function it(e=q.theme){return e===`dark`||e===`system`&&rt&&rt.matches?`dark`:`light`}function at(){let e=it();q.themeEffective=e;let t=document.documentElement;t.dataset.theme=e,t.dataset.themeMode=q.theme,t.style.colorScheme=e}function ot(){let e=tt[(tt.indexOf(q.theme)+1)%tt.length];return function(e){q.theme=tt.includes(e)?e:`system`,et(ge.theme,q.theme),at()}(e),e}if(s(()=>q.theme,()=>at()),rt){let e=()=>{q.theme===`system`&&at()};rt.addEventListener?rt.addEventListener(`change`,e):rt.addListener&&rt.addListener(e)}at();function st(e){let t=Number(e);return q.silenceMinutes=[15,60,240].includes(t)?t:60,q.silenceMinutes}var ct=0;function J(e,t=`success`,n=3600){let r=String(e);if(function(e,t,n){if(!he)return!1;let r={duration:n,closable:!1,keepAliveOnHover:!1};return e===`error`?he.error(t,r):e===`warn`||e===`warning`?he.warning(t,r):e===`info`?he.info(t,r):he.success(t,r),!0}(t,r,n))return 0;let i=++ct;return q.toasts.push({id:i,message:r,type:t}),n>0&&setTimeout(()=>lt(i),n),i}function lt(e){let t=q.toasts.findIndex(t=>t.id===e);t>=0&&q.toasts.splice(t,1)}function ut(e){return q.favorites.includes(e)}function dt(e){let t=q.favorites.indexOf(e);t>=0?q.favorites.splice(t,1):q.favorites.push(e)}var ft=8;function pt(e){let t=new Map(q.notifications.map(e=>[e.key,e])),n=e.map(e=>{let n=t.get(e.key);return{...e,read:n?n.read:q.readKeys.includes(e.key),time:e.time||(n?n.time:new Date().toISOString())}});n.sort((e,t)=>!!e.silenced==!!t.silenced?String(t.time).localeCompare(String(e.time)):e.silenced?1:-1),q.notifications=n.slice(0,50)}function mt(){q.notifications.forEach(e=>{e.read=!0,q.readKeys.includes(e.key)||q.readKeys.push(e.key)})}var{ref:ht,watch:gt,onMounted:_t,onBeforeUnmount:en,nextTick:tn}=window.Vue,nn={props:{text:{type:String,default:``},left:{type:Boolean,default:!1}},template:`<span class="help" :class="{ left }" :data-tip="text" tabindex="0" role="note" :aria-label="text">?</span>`},rn={props:{title:{type:String,default:``},subtitle:{type:String,default:``},size:{type:String,default:``},closeOnMask:{type:Boolean,default:!0}},emits:[`close`],setup(e,{slots:t,emit:n}){let r=()=>n(`close`),i=e.size===`wide`?`820px`:e.size===`xl`?`1080px`:`560px`;return()=>v(ie,{show:!0,"onUpdate:show":e=>{e||r()},maskClosable:e.closeOnMask,closeOnEsc:!0,autoFocus:!0,transformOrigin:`center`,style:{width:i}},{default:()=>v(P,{title:()=>v(`div`,[v(`div`,{class:`modal-title`},e.title),e.subtitle?v(`div`,{class:`modal-sub`},e.subtitle):null]),closable:!0,onClose:r,size:e.size===`wide`||e.size===`xl`?`large`:`medium`,contentStyle:{maxHeight:`68vh`,overflowY:`auto`}},{default:()=>t.default?t.default():[],footer:t.footer?()=>t.footer():void 0})})}},an={components:{Modal:rn,NButton:D},props:{title:{type:String,default:`请确认`},message:{type:String,default:``},confirmText:{type:String,default:`确认`},danger:{type:Boolean,default:!1},loading:{type:Boolean,default:!1}},emits:[`confirm`,`cancel`],template:`
    <Modal :title="title" @close="$emit('cancel')">
      <div style="font-size:13.5px;color:var(--text-2);line-height:1.7;white-space:pre-line;">{{ message }}</div>
      <template #footer>
        <n-button @click="$emit('cancel')" :disabled="loading">取消</n-button>
        <n-button :type="danger ? 'error' : 'primary'" :loading="loading" @click="$emit('confirm')">{{ confirmText }}</n-button>
      </template>
    </Modal>
  `},on={setup(){return{store:q,removeToast:lt}},template:`
    <div class="toast-stack">
      <div v-for="t in store.toasts" :key="t.id" class="toast" :class="t.type" @click="removeToast(t.id)">
        <span class="toast-ico">{{ t.type === 'error' ? '✕' : t.type === 'warn' ? '!' : '✓' }}</span>
        <span>{{ t.message }}</span>
      </div>
    </div>
  `},sn={props:{option:{type:Object,default:null},height:{type:String,default:`260px`}},setup(e){let t=ht(null),n=null,r=null,i=()=>{t.value&&window.echarts&&(n||=window.echarts.init(t.value,null,{renderer:`canvas`}),e.option?n.setOption(function(e){if(!e)return e;let t=function(){try{return getComputedStyle(document.documentElement).getPropertyValue(`--font`).trim()||`sans-serif`}catch{return`sans-serif`}}(),n={backgroundColor:`rgba(11, 24, 43, .96)`,borderColor:`rgba(148, 197, 255, .18)`,borderWidth:1,padding:[9,12],confine:!0,textStyle:{color:`#eef4fb`,fontSize:12},extraCssText:`border-radius:10px;box-shadow:0 16px 36px -12px rgba(0,0,0,.5);`},r={textStyle:{fontFamily:t,color:`#5d6f87`},animationDuration:420,animationDurationUpdate:280,...e};return r.textStyle={fontFamily:t,color:`#5d6f87`,...e.textStyle||{}},r.tooltip=Array.isArray(e.tooltip)?e.tooltip:{...n,...e.tooltip||{},textStyle:{...n.textStyle,...e.tooltip&&e.tooltip.textStyle||{}}},r}(e.option),!0):n.clear())},a=()=>{n&&n.resize()};return _t(()=>{tn(i),window.addEventListener(`resize`,a),window.ResizeObserver&&t.value&&(r=new ResizeObserver(a),r.observe(t.value))}),gt(()=>e.option,()=>tn(i),{deep:!0}),en(()=>{window.removeEventListener(`resize`,a),r&&r.disconnect(),n&&=(n.dispose(),null)}),{el:t}},template:`<div ref="el" class="chart-box" :style="{ height }"></div>`},cn={components:{NEmpty:W},props:{title:{type:String,default:`暂无数据`},desc:{type:String,default:``}},template:`
    <n-empty class="empty" :description="title">
      <template #extra>
        <div v-if="desc" class="empty-desc">{{ desc }}</div>
        <div style="margin-top:14px"><slot /></div>
      </template>
    </n-empty>
  `},ln={components:{NSkeleton:n},props:{rows:{type:Number,default:3}},template:`
    <div class="flex-col" style="gap:10px">
      <n-skeleton v-for="i in rows" :key="i" class="skeleton" :height="i === 1 ? 22 : 46" :sharp="false" />
    </div>
  `};function Y(e){if(e==null||Number.isNaN(Number(e)))return`—`;let t=Number(e);return Math.abs(t)>=1e3?`${(t/1e3).toFixed(2)} s`:Math.abs(t)<10?`${t.toFixed(2)} ms`:`${t.toFixed(1)} ms`}function X(e,t=1){return e==null||Number.isNaN(Number(e))?`—`:Number(e).toFixed(t)}function un(e,t=1){return e==null||Number.isNaN(Number(e))?`—`:`${Number(e).toFixed(t)}%`}function dn(e){return e==null?`—`:Number(e).toLocaleString(`zh-CN`)}function fn(e){if(e==null)return`—`;let t=Number(e);return t<1024?`${t} B`:t<1048576?`${(t/1024).toFixed(1)} KB`:t<0x40000000?`${(t/1024/1024).toFixed(1)} MB`:`${(t/1024/1024/1024).toFixed(2)} GB`}function pn(e){if(!e)return`—`;let t=String(e);return t.length>=19?t.slice(5,19).replace(`T`,` `):t}function mn(e){return e?String(e).replace(`T`,` `):`—`}function hn(e){let t=Math.max(0,Math.floor(Number(e)||0)),n=Math.floor(t/3600),r=Math.floor(t%3600/60),i=t%60;return n>0?`${n} 小时 ${r} 分`:r>0?`${r} 分 ${i} 秒`:`${i} 秒`}function gn(e){return e===`工作时段`?`badge-success`:e===`节假日`?`badge-warning`:e===`特殊工作日`?`badge-purple`:e===`非工作时段`?`badge-info`:`badge-muted`}function _n(e){return e&&{success:{label:`成功`,cls:`badge-success`},partial:{label:`部分成功`,cls:`badge-warning`},failed:{label:`失败`,cls:`badge-danger`},running:{label:`运行中`,cls:`badge-info`},interrupted:{label:`已中断`,cls:`badge-muted`},ok:{label:`正常`,cls:`badge-success`},warn:{label:`注意`,cls:`badge-warning`},error:{label:`异常`,cls:`badge-danger`},idle:{label:`待拨测`,cls:`badge-muted`}}[e]||{label:e||`未知`,cls:`badge-muted`}}function er(e){return e&&{cold:`冷缓存`,hot:`热缓存`,target:`指定命中率`}[e]||e||`—`}function tr(e){return e&&{response_usage:`响应 usage.cached_tokens`,prometheus:`Prometheus 指标`,both:`响应 usage + Prometheus`}[e]||`无数据`}function nr(e){return e&&{manual:`手动`,periodic:`周期`,scheduled:`计划`,template:`模板`}[e]||e||`—`}function Z(e){return e?e instanceof Error&&e.message?e.message:typeof e==`object`&&e&&`message`in e?String(e.message):String(e):`未知错误`}var rr={consecutive_failures:`连续失败`,score:`健康分`,previous_status:`此前状态`,kv_cache_usage_perc:`KV 使用率`,num_requests_waiting:`排队请求`,threshold:`阈值`,status:`状态`,close_reason:`结束原因`};function ir(e,t=``){if(typeof e==`string`&&e.trim())return e.trim();if(!e||typeof e!=`object`)return t;let n=e,r=[];return Object.keys(n).forEach(e=>{if(r.length>=3)return;let t=n[e];if(t==null||t===``)return;let i=rr[e]||e;(e===`kv_cache_usage_perc`||e===`threshold`&&n.kv_cache_usage_perc!==void 0)&&!Number.isNaN(Number(t))?r.push(`${i} ${un(Number(t)*100,1)}`):typeof t==`number`?r.push(`${i} ${String(Number(t.toFixed(1)))}`):r.push(`${i} ${String(t)}`)}),r.length?r.join(` · `):t}var Q={ttft:`TTFT（首 Token 延迟）：从请求发出到收到首个有效内容 chunk 的时间，仅流式模式可测；非流式显示“不适用”且不参与分位数。分位数使用 nearest-rank 算法，仅统计成功且非空样本。`,tpot:`TPOT（每输出 Token 时间）= (E2E − TTFT) / max(1, completion_tokens − 1)，单位 ms/token；TPS = 1000 / TPOT。仅流式可测。`,tps:`TPS（每输出 Token 速度）= 1000 / TPOT，单位 token/s。非流式模式不计算 TPOT/TPS，仅统计 E2E 与输出吞吐。`,e2e:`E2E（端到端延迟）：从请求发出到响应完全结束（流式读到 [DONE]）的总耗时。`,hitTheory:`理论命中率 = floor(P / B) × B / T。P 为共享前缀 Token 数（含模板开销），B 为 block 大小（默认 16），T 为实际 prompt_tokens。共享前缀 + 唯一后缀用于隔离请求间干扰。`,hitActual:`实际命中率主口径：响应 usage.prompt_tokens_details.cached_tokens 的 Token 加权值（Σcached / Σprompt）。目标不支持该字段时降级为 Prometheus 指标口径并标注；两者均不可用为“无数据”。`,hitProm:`Prometheus 指标口径：推理引擎 prefix_cache_hits/queries 增量或命中率 gauge（vLLM / SGLang 等）。不同引擎与版本可能为 block 级口径，仅作交叉参考，不参与 >5 个百分点的异常判定。`,deviation:`命中率偏差 = 实际命中率 − 理论命中率（百分点）。仅当实际值来自响应 usage 口径时，|偏差| > 5 个百分点才提示可能原因；Prometheus 口径仅展示差异。`,concurrency:`单轮并发：同一拨测轮次同时发出的请求数（1–50）。每轮所有请求共享同一前缀，各自携带唯一后缀。`,concurrencyStress:`压测并发：同时保持的在途请求数（1–200，上限受设置项约束）。数值越高对服务端压力越大，建议结合成功率与延迟分位数确定最佳并发。`,warmup:`预热请求数：正式计数前先发送的共享前缀请求，用于让推理引擎前缀缓存进入就绪状态；预热请求不计入统计结果。`,perGpu:`每卡归一化：每卡吞吐 = 总吞吐 ÷ 目标 GPU 卡数快照（在拨测/任务创建时记录，事后修改目标卡数不影响历史记录）。卡数未确认时按 1 卡计算并标注。`,kvCache:`KV Cache 使用率：来自目标 /metrics 的 kv_cache_usage_perc 或 gpu_cache_usage_perc，反映显存中 KV 缓存占用比例。`,promptTokens:`输入 Token：来自响应 usage.prompt_tokens；若目标未返回 usage 则为估算值并标注 token_source=estimated。`,completionTokens:`输出 Token：来自响应 usage.completion_tokens；含图片时输入 Token 以响应 usage 为准。`,cachedTokens:`缓存命中 Token：来自响应 usage.prompt_tokens_details.cached_tokens（兼容 DeepSeek 的 prompt_cache_hit_tokens 等口径）。部分引擎在命中为 0 时省略该字段，目标确认支持缓存计费时按 0 处理。`,successRate:`成功率 = 成功请求数 / 本轮总请求数。失败分类包含连接失败、超时、4xx、429、5xx、解析失败、超长等。`,qps:`QPS = 成功请求数 / 本轮正式请求耗时（秒）。`,outputTps:`平均输出吞吐 = 输出 Token 总数 / 正式请求耗时（秒），单位 token/s；每卡值再除以 GPU 卡数。`,timeSlot:`本地时间标签，判定优先级：节假日 → 特殊工作日/调休 → 工作日+工作时段 → 非工作时段。时间按本机本地时间存储（naive ISO8601）。`};function ar(e){return e==null?`badge-muted`:Math.abs(e)>5?`badge-warning`:`badge-success`}var{computed:or}=window.Vue,sr={healthy:[`健康`,`st-ok`],ok:[`正常`,`st-ok`],success:[`成功`,`st-ok`],degraded:[`亚健康`,`st-warn`],warn:[`注意`,`st-warn`],partial:[`部分成功`,`st-warn`],abnormal:[`异常`,`st-bad`],unhealthy:[`异常`,`st-bad`],error:[`异常`,`st-bad`],failed:[`失败`,`st-bad`],offline:[`离线`,`st-off`],interrupted:[`已中断`,`st-off`],idle:[`待拨测`,`st-off`],running:[`运行中`,`st-run`],queued:[`排队中`,`st-run`],cancelled:[`已取消`,`st-off`],skipped:[`已跳过`,`st-off`],missed:[`已错过`,`st-warn`],unknown:[`未知`,`st-unknown`]};function cr(e){let t=sr[e];return t?{label:t[0],cls:t[1]}:{label:e||`未知`,cls:`st-unknown`}}var lr={components:{NTag:t},props:{status:{type:String,default:`unknown`},label:{type:String,default:``}},computed:{info(){let e=cr(this.status);return{cls:e.cls,label:this.label||e.label}},tone(){let e=this.info.cls;return e===`ok`||e===`st-ok`?`success`:e===`warn`||e===`st-warn`?`warning`:e===`bad`||e===`st-bad`?`error`:e===`run`||e===`st-run`?`info`:`default`}},template:`<n-tag size="small" round :bordered="false" :type="tone">{{ info.label }}</n-tag>`},ur={props:{label:{type:String,default:``},value:{type:[String,Number],default:null},unit:{type:String,default:``},sub:{type:String,default:``},tone:{type:String,default:``},tip:{type:String,default:``}},computed:{empty(){return this.value===null||this.value===void 0||this.value===``||this.value===`—`}},template:`
    <div class="kpi" :class="tone">
      <div class="kpi-label">
        <span>{{ label }}</span>
        <span v-if="tip" class="help" :data-tip="tip" tabindex="0" role="note" :aria-label="tip">?</span>
      </div>
      <div class="kpi-value">
        <span v-if="empty" class="kpi-empty">—</span>
        <span v-else>{{ value }}</span>
        <span v-if="unit && !empty" class="kpi-unit">{{ unit }}</span>
      </div>
      <div v-if="sub" class="kpi-sub">{{ sub }}</div>
    </div>
  `},dr={props:{title:{type:String,default:``},desc:{type:String,default:``}},template:`
    <div class="page-head">
      <div class="page-head-main">
        <h1 class="page-title"><slot name="title">{{ title }}</slot></h1>
        <div v-if="desc || $slots.desc" class="page-desc"><slot name="desc">{{ desc }}</slot></div>
      </div>
      <div class="page-actions"><slot name="actions" /></div>
    </div>
  `},$={props:{title:{type:String,default:``},desc:{type:String,default:``}},template:`
    <div class="section-head">
      <div>
        <div class="section-title"><slot name="title">{{ title }}</slot></div>
        <div v-if="desc" class="section-desc">{{ desc }}</div>
      </div>
      <div class="flex flex-wrap"><slot name="actions" /></div>
    </div>
  `},fr={template:`<div class="filter-bar"><slot /></div>`},pr={components:{NAlert:G},props:{tone:{type:String,default:``},title:{type:String,default:``}},computed:{alertType(){return this.tone===`bad`?`error`:this.tone===`warn`?`warning`:`info`}},template:`
    <n-alert :type="alertType" :title="title || undefined" :show-icon="true" :bordered="false">
      <slot />
    </n-alert>
  `},mr={props:{title:{type:String,default:``},subtitle:{type:String,default:``},size:{type:String,default:``},closeOnMask:{type:Boolean,default:!0}},emits:[`close`],setup(e,{slots:t,emit:n}){let r=()=>n(`close`),i=e.size===`wide`?860:e.size===`narrow`?440:620;return()=>v(O,{show:!0,"onUpdate:show":e=>{e||r()},placement:`right`,width:i,maskClosable:e.closeOnMask,closeOnEsc:!0,trapFocus:!0,autoFocus:!0,onEsc:r,onMaskClick:()=>{e.closeOnMask&&r()}},{default:()=>v(`div`,{class:[`drawer`,e.size],role:`dialog`,"aria-modal":`true`,"aria-label":e.title||`详情抽屉`},[v(`div`,{class:`drawer-head`},[v(`div`,[v(`div`,{class:`drawer-title`},e.title),e.subtitle?v(`div`,{class:`drawer-sub`},e.subtitle):null]),v(`button`,{class:`modal-close`,onClick:r,title:`关闭（Esc）`,"aria-label":`关闭详情抽屉`},`×`)]),v(`div`,{class:`drawer-body`,tabindex:`0`,role:`region`,"aria-label":`${e.title||`详情`}内容`},t.default?t.default():[]),t.footer?v(`div`,{class:`drawer-foot`},t.footer()):null])})}},hr=[{term:`健康分`,desc:`由可用性 25、延迟 25、服务端压力 20、错误 15、吞吐稳定性 15 五个维度加权；缺失维度会归一化并在依据中标注，不参与评分的维度不会拉低分数。`},{term:`TTFT`,desc:`首 Token 延迟：请求发出到收到首个有效内容块的时间。仅流式可测，非流式显示"不适用"。`},{term:`TPOT / TPS`,desc:`每输出 Token 时间 = (E2E − TTFT) / (输出 Token − 1)；TPS = 1000 / TPOT，单位 token/s。`},{term:`E2E`,desc:`端到端延迟：请求发出到响应完全结束的总耗时。`},{term:`分位数口径`,desc:`P50/P95/P99 使用 nearest-rank 算法，仅统计成功且非空样本。`},{term:`理论命中率`,desc:`floor(P / B) × B / T，P 为共享前缀 Token 数，B 为 block 大小，T 为实际 prompt_tokens。`},{term:`实际命中率`,desc:`主口径为响应 usage 的 Σcached_tokens / Σprompt_tokens；目标不支持时降级为 Prometheus 口径并标注来源。`},{term:`每卡吞吐`,desc:`总吞吐 ÷ 目标 GPU 卡数快照（在任务创建时记录，事后修改卡数不影响历史）。卡数未确认按 1 卡并标注。`},{term:`样本量与降级`,desc:`单任务默认 ≥30 请求，任务组每档 ≥100 请求或 ≥30 秒；不足会标注且不参与推荐。超上限的全量样本降级为 1 秒桶近似并标注 degraded。`},{term:`熔断`,desc:`压测中成功率、429、5xx、超时或连续连接失败达到阈值时自动停止，用于保护目标服务。`},{term:`时段标签`,desc:`节假日 → 特殊工作日/调休 → 工作日工作时段 → 非工作时段，按本机本地时间判定。`}],gr={components:{Drawer:mr,NAlert:G},props:{open:{type:Boolean,default:!1}},emits:[`close`],setup(){return{GLOSSARY:hr}},template:`
    <Drawer v-if="open" title="术语与口径速查" subtitle="平台所有指标的计算方式与判定规则" size="narrow" @close="$emit('close')">
      <n-alert type="info" :bordered="false" style="margin-bottom:8px">
        平台指标均标注<b>口径来源</b>与<b>样本量</b>；显示"—"表示目标未提供该指标，不等于 0。
      </n-alert>
      <div v-for="g in GLOSSARY" :key="g.term" class="glossary-item">
        <div class="glossary-term">{{ g.term }}</div>
        <div class="glossary-desc">{{ g.desc }}</div>
      </div>
    </Drawer>
  `},{ref:_r,computed:ei,watch:ti,onMounted:ni,onBeforeUnmount:ri,nextTick:ii}=window.Vue;function ai(e){let t=[],n=(e&&e.overview||{}).items||[],r=e&&e.incidents||[],i=(Array.isArray(r)?r:r.items||[]).filter(e=>e&&e.id!==void 0&&e.id!==null),a=new Set(i.map(e=>String(e.id))),o=new Set(i.map(e=>String(e.source_event_id||``)).filter(Boolean)),s=new Set(i.map(e=>String(e.target_id||``)).filter(Boolean));n.forEach(e=>{let n=e.status||``,r=e.target_name||e.target_id||`未命名目标`,i=s.has(String(e.target_id||``));!i&&(n===`offline`||n===`abnormal`||n===`unhealthy`)?t.push({key:`target:${e.target_id}:${n}`,tone:`bad`,title:`${r} ${n===`offline`?`离线`:`异常`}`,desc:e.score===null||e.score===void 0?`健康分不可用，建议立即探测连通性`:`健康分 ${e.score}，建议查看监测详情`,time:e.latest_sample&&e.latest_sample.ts||null,route:`monitor`,query:{target:e.target_id}}):!i&&n===`degraded`&&t.push({key:`target:${e.target_id}:degraded`,tone:`warn`,title:`${r} 亚健康`,desc:`健康分 ${e.score===null||e.score===void 0?`—`:e.score}，存在维度偏离阈值`,time:e.latest_sample&&e.latest_sample.ts||null,route:`monitor`,query:{target:e.target_id}}),(e.open_events||[]).slice(0,3).forEach(n=>{n.incident_id&&a.has(String(n.incident_id))||n.id&&o.has(String(n.id))||t.push({key:`event:${n.id||`${e.target_id}:${n.kind||n.title}`}`,tone:n.severity===`critical`?`bad`:`warn`,title:`${r} · ${n.title||n.kind||`异常事件`}`,desc:ir(n.detail,n.message||`查看监测事件时间线`),time:n.ts||n.created_at||null,route:`monitor`,query:{target:e.target_id,event:n.id||``}})})});let c=e&&e.plans||[];(Array.isArray(c)?c:c.items||[]).forEach(e=>{e.last_status===`failed`&&t.push({key:`plan:${e.id}:failed`,tone:`bad`,title:`计划「${e.name}」最近一轮失败`,desc:e.last_error||`查看计划执行历史定位原因`,time:e.last_run_at||null,route:`dial-management`,query:{tab:`plans`,focus:e.id}})});let l=e&&e.tasks||[];return(Array.isArray(l)?l:l.items||[]).forEach(e=>{let n=e.circuit_breaker||{};n&&(n.open||n.triggered)&&t.push({key:`stress:${e.id}:circuit`,tone:`bad`,title:`压测「${e.name||e.id}」触发熔断`,desc:n.reason||`成功率或错误率达到阈值，任务已自动停止`,time:e.finished_at||e.started_at||null,route:`stress`,query:{focus:e.id}})}),i.forEach(e=>{let n=String(e.severity||e.level||``).toLowerCase(),r=function(e){let t=String(e||``),n=Date.parse(t.replace(` `,`T`));return!Number.isFinite(n)||n<=Date.now()?``:`已静默至 ${t.replace(`T`,` `).slice(5,16)}`}(e.silenced_until),i=e.detail||e.summary||`打开异常处置工作台确认并处置`;t.push({key:`incident:${e.id}`,tone:n===`critical`||n===`high`?`bad`:`warn`,title:`待处理异常 · ${e.title||e.summary||e.kind||e.id}`,desc:r?`${r} · ${i}`:i,silenced:!!r,silencedLabel:r||``,time:e.last_seen_at||e.updated_at||e.created_at||null,route:e.source===`dial`?`dial-alerts`:`monitor-alerts`,query:{id:e.id,status:`open`}})}),t.filter(e=>!e.silenced).concat(t.filter(e=>e.silenced))}async function oi(){try{let[e,t,n,r]=await Promise.all([K.get(`/api/monitor/overview`).catch(()=>null),K.get(`/api/plans`).catch(()=>null),K.get(`/api/stress/tasks?limit=20`).catch(()=>null),K.get(`/api/incidents?status=open&limit=10`).catch(()=>null)]);pt(ai({overview:e,plans:t,tasks:n,incidents:r}))}catch{}}var si={props:{items:{type:Array,default:()=>[]},searchRecords:{type:Function,default:null}},emits:[`run`,`close`],setup(e,{emit:t}){let n=_r(``),r=_r(0),i=_r(null),a=_r(null),o=_r([]),s=_r(!1),c=null,l=null,u=0,d=ei(()=>{let t=n.value.trim().toLowerCase(),r=e.items.filter(e=>!e.hidden);return t?r.filter(e=>!e.recentOnly&&`${e.label} ${e.group||``} ${e.keywords||``}`.toLowerCase().includes(t)):r}),f=ei(()=>o.value.length?o.value.concat(d.value):d.value),p=ei(()=>{let e=[],t=new Map;return f.value.forEach((n,r)=>{let i=n.group||`操作`;if(!t.has(i)){let n=[];t.set(i,n),e.push({title:i,items:n})}t.get(i).push({...n,_idx:r})}),e});function m(e){let t=f.value.length;t&&(r.value=(r.value+e+t)%t,ii(()=>{let e=document.querySelector(`.cmdk-item.active`);e&&e.scrollIntoView&&e.scrollIntoView({block:`nearest`})}))}function h(){let e=f.value[r.value];e&&t(`run`,e)}return ti(n,t=>{r.value=0;let n=String(t||``).trim();if(clearTimeout(l),u+=1,!e.searchRecords||n.length<2){o.value=[],s.value=!1;return}let i=u;s.value=!0,l=setTimeout(async()=>{try{let t=await e.searchRecords(n);if(i!==u)return;o.value=Array.isArray(t)?t:[],r.value=0}catch{i===u&&(o.value=[])}finally{i===u&&(s.value=!1)}},240)}),ni(()=>{c=document.activeElement,ii(()=>{i.value&&i.value.focus()})}),ri(()=>{clearTimeout(l),u+=1,c&&typeof c.focus==`function`&&c.focus()}),{query:n,activeIndex:r,inputEl:i,panelEl:a,grouped:p,filtered:f,records:o,searching:s,onKey:function(e){e.key===`Escape`?(e.preventDefault(),t(`close`)):e.key===`Tab`?(e.preventDefault(),i.value&&i.value.focus()):e.key===`ArrowDown`?(e.preventDefault(),m(1)):e.key===`ArrowUp`?(e.preventDefault(),m(-1)):e.key===`Enter`&&(e.preventDefault(),h())},runActive:h,store:q}},template:`
    <div class="cmdk-mask" @mousedown.self="$emit('close')">
      <div ref="panelEl" class="cmdk" role="dialog" aria-modal="true" aria-label="命令面板" @keydown="onKey">
        <div class="cmdk-input-row">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input ref="inputEl" class="cmdk-input" v-model="query" placeholder="搜索页面、目标、计划或记录编号…" />
          <span class="kbd">Esc</span>
        </div>
        <div class="cmdk-list" tabindex="0" role="region" aria-label="命令搜索结果">
          <div v-if="searching" class="cmdk-group">正在检索记录…</div>
          <template v-if="grouped.length">
            <div v-for="g in grouped" :key="g.title">
              <div class="cmdk-group">{{ g.title }}</div>
              <div v-for="it in g.items" :key="it.id || it.label" class="cmdk-item" :class="{ active: it._idx === activeIndex }"
                   @mouseenter="activeIndex = it._idx" @click="$emit('run', it)">
                <span class="cmdk-ico" v-html="it.icon || ''"></span>
                <span class="cmdk-text">{{ it.label }}</span>
                <span v-if="it.hint" class="cmdk-hint">{{ it.hint }}</span>
              </div>
            </div>
          </template>
          <div v-else class="cmdk-empty">没有匹配的操作或记录，试试输入模型名称、任务名或记录编号</div>
        </div>
        <div class="cmdk-foot">
          <span><span class="kbd">↑</span> <span class="kbd">↓</span> 选择</span>
          <span><span class="kbd">Enter</span> 执行</span>
          <span style="margin-left:auto">Ctrl / ⌘ + K 随时呼出</span>
        </div>
      </div>
    </div>
  `},ci={props:{go:{type:Function,required:!0}},setup(e){let t=ei(()=>q.notifications.filter(e=>!e.read).length),n=_r(null);function r(e){q.notifOpen&&n.value&&!n.value.contains(e.target)&&(q.notifOpen=!1)}function i(e){e.key===`Escape`&&q.notifOpen&&(q.notifOpen=!1)}return ni(()=>{document.addEventListener(`mousedown`,r),document.addEventListener(`keydown`,i)}),ri(()=>{document.removeEventListener(`mousedown`,r),document.removeEventListener(`keydown`,i)}),{store:q,unread:t,openItem:function(t){if(function(e){let t=q.notifications.find(t=>t.key===e);t&&(t.read=!0),q.readKeys.includes(e)||q.readKeys.push(e),q.readKeys.length>300&&q.readKeys.splice(0,q.readKeys.length-300)}(t.key),q.notifOpen=!1,!t.route)return;let n=Object.assign({},t.query||{});Object.keys(n).forEach(e=>{(n[e]===void 0||n[e]===null||n[e]===``)&&delete n[e]}),e.go(t.route,Object.keys(n).length?n:void 0)},toggle:function(){q.notifOpen=!q.notifOpen,q.notifOpen&&oi()},markAllRead:mt,root:n}},template:`
    <div style="position:relative" ref="root">
      <button class="icon-btn" @click="toggle" title="通知中心" :aria-label="unread ? ('通知中心，' + unread + ' 条未读') : '通知中心'">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
        <span v-if="unread" class="dot-count">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
      <div v-if="store.notifOpen" class="notif-panel" @mousedown.stop>
        <div class="notif-head">
          <div class="notif-head-title">
            通知中心
            <span v-if="unread" class="st st-bad">{{ unread }} 条未读</span>
            <span v-else class="st st-ok">全部已读</span>
          </div>
          <div class="flex">
            <button class="btn btn-sm btn-ghost" @click="markAllRead()" :disabled="!unread">全部已读</button>
            <button class="btn btn-sm btn-ghost" @click="store.notifOpen = false">关闭</button>
          </div>
        </div>
        <div class="notif-list">
          <div v-if="!store.notifications.length" style="padding:26px 12px;text-align:center;color:var(--muted-2);font-size:13px">
            当前没有异常事件
          </div>
          <div v-for="n in store.notifications" :key="n.key" class="notif-item" :class="[n.tone, { unread: !n.read, silenced: n.silenced }]"
               role="button" tabindex="0" :aria-label="'打开通知：' + n.title"
               @click="openItem(n)" @keydown.enter="openItem(n)" @keydown.space.prevent="openItem(n)">
            <span class="notif-bar"></span>
            <div class="notif-main">
              <div class="notif-title">{{ n.title }} <span v-if="n.silenced" class="notif-silence">{{ n.silencedLabel }}</span></div>
              <div class="notif-desc">{{ n.desc }}</div>
              <div class="notif-time">{{ String(n.time || '').replace('T', ' ').slice(0, 19) }}</div>
            </div>
          </div>
        </div>
        <div class="notif-foot">
          <span class="small muted">与系统托盘告警同源</span>
          <button class="btn btn-sm btn-ghost" @click="store.notifOpen = false; go('monitor')">打开健康监测</button>
        </div>
      </div>
    </div>
  `},li={components:{StBadge:lr},props:{running:{type:Object,default:null},go:{type:Function,required:!0}},setup(e){let t=_r(``),n=ei(()=>{let t=(e.running||{}).stress||{},n=Array.isArray(t.stress)?t.stress.slice():[];if(t.group&&!n.length){let e=t.group,r=(e.children||e.items||[]).filter(e=>e.status===`running`);n.push({id:e.id,kind:`group`,name:e.name||`任务组`,target_name:e.target_name,progress_pct:e.progress_pct,elapsed_sec:e.elapsed_sec,success_rate:e.success_rate,extra:r.length?`子任务 ${r.length} 个运行中`:``})}return n}),r=ei(()=>((e.running||{}).plans||{}).running||[]),i=ei(()=>{let t=(e.running||{}).monitor;return t?(t.running_targets||[]).length:0});return{store:q,stressItems:n,planItems:r,monitorCount:i,total:ei(()=>n.value.length+r.value.length+ +!!i.value),cancelling:t,cancelTask:async function(e){if(!t.value){t.value=e.id;try{await K.post(`/api/stress/tasks/${e.id}/cancel`),J(`已请求取消，任务将在 2 秒内停止`,`warn`)}catch(e){J(e.message||`取消失败`,`error`)}finally{t.value=``}}},cancelPlan:async function(e){let n=e&&e.plan_id;if(n&&!t.value){t.value=`plan:${n}`;try{await K.post(`/api/plans/${n}/cancel`,{mode:`stop_round`,reason:`从后台任务条停止本轮`,operator:`local`}),J(`已停止该计划当前轮次，计划保持启用`,`warn`)}catch(e){J(e.message||`停止失败`,`error`)}finally{t.value=``}}},toggle:function(){q.taskbarCollapsed=!q.taskbarCollapsed},fmtDuration:hn}},template:`
    <div v-if="total" class="taskbar" :class="{ collapsed: store.taskbarCollapsed }">
      <div class="taskbar-handle" @click="toggle" role="button" tabindex="0" @keydown.enter="toggle" @keydown.space.prevent="toggle">
        <span class="pulse-dot"></span>
        <span class="tb-title">后台任务 {{ total }}</span>
        <span v-if="stressItems.length">压测 {{ stressItems.length }}</span>
        <span v-if="planItems.length">计划拨测 {{ planItems.length }}</span>
        <span v-if="monitorCount">监测 {{ monitorCount }}</span>
        <span class="tb-spacer"></span>
        <span>{{ store.taskbarCollapsed ? '展开' : '收起' }}</span>
      </div>
      <div class="taskbar-body" v-show="!store.taskbarCollapsed">
        <div v-for="t in stressItems" :key="t.id" class="tb-item">
          <div class="tb-main">
            <div class="tb-name">
              <StBadge status="running" :label="t.kind === 'group' ? '任务组' : '压测'" />
              <span>{{ t.name || '未命名任务' }}</span>
            </div>
            <div class="tb-meta">
              {{ t.target_name || '—' }}
              <template v-if="t.elapsed_sec !== undefined && t.elapsed_sec !== null"> · 已运行 {{ fmtDuration(t.elapsed_sec) }}</template>
              <template v-if="t.success_rate !== undefined && t.success_rate !== null"> · 成功率 {{ t.success_rate }}%</template>
              <template v-if="t.extra"> · {{ t.extra }}</template>
            </div>
          </div>
          <div class="tb-progress" v-if="t.progress_pct !== null && t.progress_pct !== undefined">
            <div class="progress"><div class="progress-bar" :style="{ width: t.progress_pct + '%' }"></div></div>
            <div class="tb-meta" style="text-align:right;margin-top:4px">{{ t.progress_pct }}%</div>
          </div>
          <button class="btn" @click="go('stress')">查看</button>
          <button class="btn" @click="cancelTask(t)" :disabled="cancelling === t.id">取消</button>
        </div>
        <div v-for="p in planItems" :key="p.run_id || p.plan_id" class="tb-item">
          <div class="tb-main">
            <div class="tb-name">
              <StBadge status="running" label="计划拨测" />
              <span>{{ p.plan_name || p.plan_id }}</span>
            </div>
            <div class="tb-meta">{{ p.target_name || '多模型轮次' }}</div>
          </div>
          <button class="btn" @click="go('dial-management', { tab: 'plans' })">查看</button>
          <button class="btn" @click="cancelPlan(p)" :disabled="cancelling === 'plan:' + p.plan_id">停止本轮</button>
        </div>
        <div v-if="monitorCount" class="tb-item">
          <div class="tb-main">
            <div class="tb-name">
              <StBadge status="ok" label="常态监测" />
              <span>{{ monitorCount }} 个目标监测中</span>
            </div>
            <div class="tb-meta">按固定间隔采样 /health 与 /metrics</div>
          </div>
          <button class="btn" @click="go('monitor')">查看</button>
        </div>
      </div>
    </div>
  `},ui={class:`fade-in home-page`},di={class:`card card-pad mb16 home-todo-card`},fi={class:`home-todo-grid`},pi=[`onClick`],mi={class:`home-todo-stat-label`},hi={class:`home-todo-stat-hint`},gi={key:0,class:`skeleton`,style:{height:`110px`}},_i={key:1,class:`home-todo-empty`},ea={key:2,class:`home-todo-list`},ta=[`onClick`],na={class:`home-todo-main`},ra={class:`home-todo-title`},ia={class:`home-todo-meta`},aa={class:`kpi-grid mb16 home-kpis`},oa={class:`home-kpi-link`,href:`#/targets`,title:`前往模型目标`},sa={class:`home-kpi-link`,href:`#/monitor`,title:`前往监测总览`},ca=[`href`],la={class:`home-kpi-link`,href:`#/reports`,title:`前往压测总览`},ua={key:0,class:`card card-pad home-onboard mb16`},da={class:`home-steps`},fa={class:`home-step`},pa={class:`home-step`},ma={class:`home-step`},ha={class:`home-module-grid`},ga={class:`home-module-head`},_a={class:`home-module-icon`,"aria-hidden":`true`},eo=[`innerHTML`],to={style:{"min-width":`0`}},no={class:`home-module-title`},ro={class:`home-module-tagline`},io={class:`home-module-stat`},ao={class:`home-module-stat-value`},oo={class:`home-module-stat-unit`},so=[`title`],co={class:`home-module-desc`},lo={class:`home-module-actions`},uo=f({__name:`Home`,setup(e){let t=[{key:`dial`,title:`拨测`,tagline:`连通性 · 首 Token · 缓存命中`,desc:`验证模型连通性、TTFT / TPOT 与缓存命中率；支持手动策略与定时计划，独立留存拨测历史与告警。`,primary:{label:`进入拨测总览`,hash:`#/history`},links:[{label:`拨测任务 / 计划`,hash:`#/dial-management`},{label:`拨测告警`,hash:`#/dial-alerts`},{label:`拨测设置`,hash:`#/dial-settings`}],icon:`<path d="M3 12h4l2.5-6 4 12 2.5-6H21" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`},{key:`stress`,title:`压测`,tagline:`并发容量 · 吞吐拐点 · 横向对比`,desc:`单任务与参数矩阵容量评估，定位最佳并发与吞吐拐点；压测任务、报告与对比独立成链，不受拨测/监测影响。`,primary:{label:`进入压测总览`,hash:`#/reports`},links:[{label:`压测任务`,hash:`#/stress`},{label:`压测对比`,hash:`#/stress-compare`},{label:`压测设置`,hash:`#/stress-settings`}],icon:`<path d="M3 17l4-6 3 3 4-7 3 4 4-6M3 21h18" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`},{key:`monitor`,title:`监测`,tagline:`健康分 · 采样历史 · 异常闭环`,desc:`常态健康分、五维评分依据、采样历史与事件时间线；监测告警独立处置，不混入拨测告警。`,primary:{label:`进入监测总览`,hash:`#/monitor`},links:[{label:`监测告警`,hash:`#/monitor-alerts`},{label:`监测设置`,hash:`#/monitor-settings`}],icon:`<path d="M3 12h4l2-5 3 10 2-5h7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`}],n=[`open`,`acknowledged`,`in_progress`],r=[`degraded`,`warn`,`abnormal`,`unhealthy`,`offline`],i=[`failed`,`circuit_open`,`interrupted`],a={finished:`已完成`,success:`已完成`,running:`运行中`,queued:`排队中`,stopped:`已停止`,failed:`失败`,circuit_open:`熔断`,interrupted:`中断`};function s(e){return Array.isArray(e)?e:e&&Array.isArray(e.items)?e.items:[]}let u=T(!0),f=T({targets:[],monitor:[],monitorStatus:null,incidents:[],incidentsOpenTotal:0,pendingIncidents:[],dialsTotal:0,lastDial:null,failedDials:[],stressTotal:0,lastStress:null,stressTasks:[],lastOpsReport:null,openEvents:0});async function g(){u.value=!0;let e=await Promise.allSettled([K.get(`/api/targets`),K.get(`/api/monitor/overview`),K.get(`/api/monitor/status`),K.get(`/api/incidents?limit=30`),K.get(`/api/incidents?status=open&limit=1`),K.get(`/api/dials?limit=1&view=summary`),K.get(`/api/dials?limit=5&status=failed&view=summary`),K.get(`/api/stress/tasks?limit=10`),K.get(`/api/reports?limit=30`)]),t=t=>e[t].status===`fulfilled`?e[t].value:null,r=s(t(0)),i=s(t(1)),a=t(2),o=t(3),c=t(4),l=t(5),d=t(6),p=t(7),m=t(8),h=s(o),g=s(p),_=s(m);f.value={targets:r,monitor:i,monitorStatus:a,incidents:h,incidentsOpenTotal:c&&typeof c.total==`number`?c.total:s(c).length,pendingIncidents:h.filter(e=>n.includes(String(e.status||``))),dialsTotal:l&&typeof l.total==`number`?l.total:s(l).length,lastDial:s(l)[0]||null,failedDials:s(d),stressTotal:p&&typeof p.total==`number`?p.total:g.length,lastStress:g[0]||null,stressTasks:g,lastOpsReport:_.find(e=>String(e.name||``).startsWith(`mh-ops`))||_[0]||null,openEvents:i.reduce((e,t)=>e+(t.open_events||[]).length,0)},u.value=!1}c(g);let _=L(()=>{let e=f.value,t=e.targets,n=t.filter(e=>e.capabilities&&e.capabilities.probed_at).length,i=t.filter(e=>e.latest_dial&&[`failed`,`partial`].includes(e.latest_dial.status)).length,a=e.monitor.filter(e=>e.monitoring).length,o=e.monitor.filter(e=>e.monitoring&&[`healthy`,`ok`].includes(e.status)).length,s=e.monitor.filter(e=>e.monitoring&&r.includes(String(e.status||``))).length,c=!!(e.monitorStatus&&e.monitorStatus.running),l=e.stressTasks.filter(e=>e.status===`running`).length;return{targets:t.length,probed:n,abnormal:i,monitored:a,healthy:o,degraded:s,monitorRunning:c,stressRunning:l,runningTotal:+!!c+l,openEvents:e.openEvents,openIncidents:e.incidentsOpenTotal||e.pendingIncidents.length,dialsTotal:e.dialsTotal,stressTotal:e.stressTotal}}),v=L(()=>{let e=f.value.pendingIncidents,t=e.filter(e=>e.source!==`dial`).length,n=e.filter(e=>e.source===`dial`).length;return t>0||n===0?`#/monitor-alerts?status=open`:`#/dial-alerts?status=open`}),y=L(()=>f.value.monitor.filter(e=>e.monitoring&&r.includes(String(e.status||``)))),S=L(()=>{let e=_.value,t=f.value.failedDials.length,n=f.value.pendingIncidents.filter(e=>e.source===`dial`).length,r=f.value.lastOpsReport;return[{key:`alerts`,label:`待处置告警`,value:u.value?`—`:e.openIncidents,hint:`点击前往模块告警页`,tone:e.openIncidents>0?`is-bad`:``,hash:v.value},{key:`monitor`,label:`监测待关注`,value:u.value?`—`:e.degraded,hint:e.monitored?`监测中 ${e.monitored} 个目标`:`尚未开始监测`,tone:e.degraded>0?`is-warn`:``,hash:`#/monitor`},{key:`dial`,label:`最近失败拨测`,value:u.value?`—`:t,hint:n?`拨测告警 ${n} 条待处置`:e.dialsTotal?`累计 ${e.dialsTotal} 条记录`:`暂无拨测记录`,tone:t>0?`is-warn`:``,hash:`#/history`},{key:`running`,label:`运行中`,value:u.value?`—`:e.runningTotal,hint:`监测 ${e.monitorRunning?`运行中`:`已停止`} · 压测 ${e.stressRunning} 个`,tone:``,hash:`#/monitor`},{key:`report`,label:`最近运营报告`,value:u.value?`—`:r?`已有`:`暂无`,hint:r?r.name:`可在运营报告页生成简报`,tone:``,hash:`#/operations`}]}),O=L(()=>{let e=[];return f.value.pendingIncidents.forEach(t=>{let n=String(t.source||`monitor`);e.push({key:`inc-`+t.id,tag:n===`dial`?`拨测告警`:`监测告警`,tone:t.severity===`critical`?`is-bad`:`is-warn`,title:t.title||t.summary||`待处理异常`,meta:`${t.target_name||`未指定目标`} · ${pn(t.last_seen_at||t.updated_at||t.created_at||``)}`,hash:`${n===`dial`?`#/dial-alerts`:`#/monitor-alerts`}?id=${encodeURIComponent(t.id)}`})}),y.value.forEach(t=>{let n={healthy:`健康`,degraded:`亚健康`,abnormal:`异常`,offline:`离线`,learning:`学习中`}[t.status]||t.status_label||t.status||`待关注`;e.push({key:`mon-`+t.target_id,tag:`监测待关注`,tone:[`abnormal`,`offline`,`unhealthy`].includes(String(t.status||``))?`is-bad`:`is-warn`,title:`${t.target_name||`目标`} · ${n}`,meta:t.score==null?`点击查看监测详情`:`健康分 ${Number(t.score).toFixed(1)} · 点击查看采样`,hash:`#/monitor?target=${encodeURIComponent(t.target_id)}`})}),f.value.failedDials.forEach(t=>{e.push({key:`dial-`+t.id,tag:`失败拨测`,tone:`is-warn`,title:`${t.target_name||`目标`} · ${t.error_category||`拨测失败`}`,meta:`${t.error_message||`状态失败`} · ${pn(t.created_at||``)}`,hash:`#/history?open=${encodeURIComponent(t.id)}`})}),f.value.stressTasks.filter(e=>i.includes(String(e.status||``))).forEach(t=>{e.push({key:`stress-`+t.id,tag:`压测异常`,tone:`is-warn`,title:t.name||t.id||`压测任务`,meta:`${a[t.status]||t.status||`异常`} · ${pn(t.created_at||``)}`,hash:`#/reports?open=${encodeURIComponent(t.id)}`})}),e.slice(0,8)}),A=L(()=>{let e=f.value.lastDial;if(!e)return`暂无拨测记录`;let t=pn(e.created_at||``);return`${e.target_name||`目标`}${t?` · `+t:``}`}),j=L(()=>{let e=f.value.lastStress;return e?`${e.name||`压测任务`} · ${a[e.status]||e.status||`未知`}`:`暂无压测任务`}),M=L(()=>{let e=_.value;return e.monitored?`健康 ${e.healthy} · 待关注 ${e.degraded} · 未监测 ${Math.max(0,e.targets-e.monitored)}`:`尚未开始监测`}),N=L(()=>`开放监测事件 ${_.value.openEvents} 条`),P=L(()=>({dial:{stat:f.value.dialsTotal,unit:`条拨测记录`,hint:A.value},stress:{stat:f.value.stressTotal,unit:`个压测任务`,hint:j.value},monitor:{stat:_.value.monitored,unit:`个目标监测中`,hint:M.value}}));function F(e){e&&(window.location.hash=e)}return(e,n)=>(x(),m(`div`,ui,[l(w(dr),{title:`工作台`,desc:`模型运营组件：辅助模型运营工程师日常工作的本地单机工作台；拨测、压测、监测三条链路相互独立。`},{actions:d(()=>[l(w(D),{onClick:n[0]||=e=>F(`#/targets`)},{default:d(()=>[...n[5]||=[o(`管理模型目标`,-1)]]),_:1}),l(w(D),{type:`primary`,onClick:n[1]||=e=>F(`#/dial-management`)},{default:d(()=>[...n[6]||=[o(`发起拨测`,-1)]]),_:1})]),_:1}),k(`div`,di,[l(w($),{title:`今日运营待办`,desc:`汇总待处置告警、监测待关注目标、最近失败拨测与异常压测；点击条目直达处置页`},{actions:d(()=>[l(w(D),{size:`small`,loading:u.value,onClick:g},{default:d(()=>[...n[7]||=[o(`刷新`,-1)]]),_:1},8,[`loading`])]),_:1}),k(`div`,fi,[(x(!0),m(h,null,C(S.value,e=>(x(),m(`button`,{key:e.key,class:`home-todo-stat`,onClick:t=>F(e.hash)},[k(`span`,mi,b(e.label),1),k(`span`,{class:E([`home-todo-stat-value`,e.tone])},b(e.value),3),k(`span`,hi,b(e.hint),1)],8,pi))),128))]),u.value?(x(),m(`div`,gi)):O.value.length?(x(),m(`div`,ea,[(x(!0),m(h,null,C(O.value,e=>(x(),m(`button`,{key:e.key,class:`home-todo-item`,onClick:t=>F(e.hash)},[k(`span`,{class:E([`home-todo-tag`,e.tone])},b(e.tag),3),k(`span`,na,[k(`span`,ra,b(e.title),1),k(`span`,ia,b(e.meta),1)]),n[8]||=k(`span`,{class:`home-todo-arrow`,"aria-hidden":`true`},`→`,-1)],8,ta))),128))])):(x(),m(`div`,_i,`暂无待办事项，运营状态良好。`))]),k(`div`,aa,[k(`a`,oa,[l(w(ur),{label:`模型目标`,value:u.value?null:_.value.targets,unit:`个`,sub:`已探测 `+_.value.probed+` · 最近异常 `+_.value.abnormal,tone:_.value.abnormal>0?`warn`:``},null,8,[`value`,`sub`,`tone`])]),k(`a`,sa,[l(w(ur),{label:`监测中`,value:u.value?null:_.value.monitored,unit:`个`,sub:M.value,tone:_.value.degraded>0?`warn`:_.value.monitored?`ok`:``},null,8,[`value`,`sub`,`tone`])]),k(`a`,{class:`home-kpi-link`,href:v.value,title:`前往告警处置`},[l(w(ur),{label:`待处理告警`,value:u.value?null:_.value.openIncidents,unit:`个`,sub:N.value,tone:_.value.openIncidents>0?`bad`:`ok`},null,8,[`value`,`sub`,`tone`])],8,ca),k(`a`,la,[l(w(ur),{label:`压测任务`,value:u.value?null:_.value.stressTotal,unit:`个`,sub:j.value},null,8,[`value`,`sub`])])]),!u.value&&_.value.targets===0?(x(),m(`div`,ua,[l(w($),{title:`三步开始使用`,desc:`首次使用建议按顺序完成，全部数据仅保存在本机`}),k(`div`,da,[k(`div`,fa,[n[10]||=k(`span`,{class:`home-step-num`},`1`,-1),n[11]||=k(`div`,{class:`home-step-body`},[k(`div`,{class:`home-step-title`},`登记模型服务`),k(`div`,{class:`small muted`},`选择接入类型（vLLM / Ollama / OpenAI 等），填写 Base URL 与模型名。`)],-1),l(w(D),{size:`small`,type:`primary`,onClick:n[2]||=e=>F(`#/targets`)},{default:d(()=>[...n[9]||=[o(`去登记`,-1)]]),_:1})]),k(`div`,pa,[n[13]||=k(`span`,{class:`home-step-num`},`2`,-1),n[14]||=k(`div`,{class:`home-step-body`},[k(`div`,{class:`home-step-title`},`探测并拨测`),k(`div`,{class:`small muted`},`探测服务能力后发起一轮拨测，确认连通性与 TTFT。`)],-1),l(w(D),{size:`small`,onClick:n[3]||=e=>F(`#/dial-management`)},{default:d(()=>[...n[12]||=[o(`去拨测`,-1)]]),_:1})]),k(`div`,ma,[n[16]||=k(`span`,{class:`home-step-num`},`3`,-1),n[17]||=k(`div`,{class:`home-step-body`},[k(`div`,{class:`home-step-title`},`开启健康监测`),k(`div`,{class:`small muted`},`按需开启常态监测或压测容量评估，异常会进入告警处置。`)],-1),l(w(D),{size:`small`,onClick:n[4]||=e=>F(`#/monitor`)},{default:d(()=>[...n[15]||=[o(`去监测`,-1)]]),_:1})])])])):p(``,!0),k(`div`,ha,[(x(),m(h,null,C(t,e=>k(`div`,{key:e.key,class:`card card-pad home-module`},[k(`div`,ga,[k(`div`,_a,[(x(),m(`svg`,{viewBox:`0 0 24 24`,fill:`none`,stroke:`currentColor`,innerHTML:e.icon},null,8,eo))]),k(`div`,to,[k(`div`,no,b(e.title),1),k(`div`,ro,b(e.tagline),1)])]),k(`div`,io,[k(`span`,ao,b(u.value?`—`:P.value[e.key].stat),1),k(`span`,oo,b(P.value[e.key].unit),1),k(`span`,{class:`home-module-stat-hint`,title:P.value[e.key].hint},b(P.value[e.key].hint),9,so)]),k(`p`,co,b(e.desc),1),k(`div`,lo,[l(w(D),{size:`small`,type:`primary`,onClick:t=>F(e.primary.hash)},{default:d(()=>[o(b(e.primary.label),1)]),_:2},1032,[`onClick`]),(x(!0),m(h,null,C(e.links,e=>(x(),I(w(D),{key:e.hash,size:`small`,quaternary:``,onClick:t=>F(e.hash)},{default:d(()=>[o(b(e.label),1)]),_:2},1032,[`onClick`]))),128))])])),64))])]))}}),fo={class:`fade-in`},po={key:0,class:`card card-pad mb16`},mo={class:`brief-text`},ho={class:`mt8`},go={key:2,class:`card card-pad`},_o={class:`kpi-grid mb16`},es={key:0,class:`card card-pad mb16`},ts={class:`kpi-grid mb12`},ns={class:`small muted`},rs={class:`grid g2 mb12`,style:{"align-items":`start`}},is={class:`card card-pad`},as={class:`table-wrap`},os={class:`table dense`},ss={class:`cell-strong`},cs={class:`small`},ls={class:`num mono`},us={class:`small muted`},ds={class:`card card-pad`},fs={key:1,class:`table-wrap`},ps={class:`table dense`},ms={class:`cell-strong`},hs={class:`num mono`},gs={class:`small`},_s={class:`num nowrap small`},ec={class:`card card-pad mb12`},tc={class:`card card-pad`},nc={key:1,class:`table-wrap`},rc={class:`table dense`},ic={class:`cell-strong`},ac={class:`small mono`},oc={class:`num mono`},sc={class:`num mono`},cc={class:`num mono`},lc={class:`card card-pad mt12`},uc={class:`small muted`},dc={key:2,class:`table-wrap`},fc={class:`table dense`},pc={class:`mono`,style:{"margin-left":`8px`}},mc={style:{"margin-left":`6px`}},hc={class:`small`},gc={class:`num mono`},_c={class:`num mono`},el={class:`num mono`},tl={class:`num mono`},nl={class:`small nowrap`},rl={key:0},il={colspan:`7`,class:`small muted`},al=f({__name:`Operations`,setup(e){function t(e){return e!=null&&e!==``&&!Number.isNaN(Number(e))}function n(e){return Array.isArray(e)?e:e&&Array.isArray(e.items)?e.items:[]}let r=T(!0),i=T(!1),a=T(``),s=T([]),u=T([]),f=T(null),g=T(null),v=T([]),y=T([]),S=T(null),O=T(null),A=T(null),j=T(!1),M=T(null);async function N(e=!1){e||(r.value=!0),i.value=!0,a.value=``;try{let[e,t,r,i,a,o,c,l]=await Promise.all([K.get(`/api/targets`),K.get(`/api/dials?limit=200&view=summary`),K.get(`/api/system/time`),K.get(`/api/monitor/overview`).catch(()=>null),K.get(`/api/stress/tasks?limit=20`).catch(()=>({items:[]})),K.get(`/api/incidents?limit=200`).catch(()=>null),K.get(`/api/settings`).catch(()=>null),K.get(`/api/reports/model-versions?days=30`).catch(()=>null)]);s.value=e.items||[],u.value=t.items||[],f.value=r,g.value=i,v.value=a.items||[],y.value=n(o),S.value=c,A.value=l,K.get(`/api/reports/operations?days=30`).then(e=>{O.value=e}).catch(()=>{O.value=null})}catch(e){a.value=Z(e)}finally{r.value=!1,i.value=!1}}let P=L(()=>f.value&&f.value.now?String(f.value.now).slice(0,10):``),F=L(()=>u.value.filter(e=>String(e.created_at||``).startsWith(P.value))),R=L(()=>{let e=0,n=0,r=0;return F.value.forEach(i=>{t(i.total_count)&&(r+=1,n+=Number(i.total_count)||0,e+=Number(i.success_count)||0)}),{ok:e,total:n,rounds:r,rate:n>0?e/n*100:null}}),z=L(()=>{let e=F.value.filter(e=>e.stream&&t(e.ttft_p95_ms));return e.length?Math.max.apply(null,e.map(e=>Number(e.ttft_p95_ms))):null}),B=L(()=>F.value.filter(e=>e.stream&&t(e.ttft_p95_ms)).length),V=L(()=>{let e=S.value&&S.value.default_slo||{};return{success_rate_min:t(e.success_rate_min)?Number(e.success_rate_min):null,ttft_p95_ms:t(e.ttft_p95_ms)?Number(e.ttft_p95_ms):null}}),H=L(()=>{let e=[],t=R.value.rate;return e.push({key:`success_rate`,label:`拨测成功率（今日）`,target:V.value.success_rate_min===null?`未配置`:`≥ ${V.value.success_rate_min}%`,current:t===null?`—`:`${X(t,1)}%`,ok:t===null||V.value.success_rate_min===null?null:t>=V.value.success_rate_min,note:t===null?`今日尚无拨测样本`:`样本 ${R.value.rounds} 轮 / ${R.value.total} 请求`}),e.push({key:`ttft`,label:`TTFT P95（今日最差）`,target:V.value.ttft_p95_ms===null?`未配置`:`≤ ${V.value.ttft_p95_ms} ms`,current:z.value===null?`—`:Y(z.value),ok:z.value===null||V.value.ttft_p95_ms===null?null:z.value<=V.value.ttft_p95_ms,note:z.value===null?`今日无流式拨测样本`:`样本 ${B.value} 轮`}),e}),ee=L(()=>g.value&&g.value.items||[]),te=L(()=>{let e={};return ee.value.forEach(t=>{e[t.target_id]=t}),e}),ne=L(()=>{let e=ee.value,t=e.length,n=e.filter(e=>String(e.status||``)!==`offline`).length;return{total:t,online:n,monitoring:e.filter(e=>e.monitoring).length,pct:t?n/t*100:null}}),re=L(()=>ee.value.map(e=>({id:e.target_id,name:e.target_name||e.target_id||`未命名目标`,status:e.status||`unknown`,label:e.status_label||(e.status?cr(e.status).label:`未评估`),score:t(e.score)?Number(e.score):null,monitoring:!!e.monitoring,lastSample:e.latest_sample&&e.latest_sample.ts||null}))),ie=L(()=>{let e=[],t=new Date;for(let n=6;n>=0;--n){let r=new Date(t.getTime()-n*864e5),i=e=>String(e).padStart(2,`0`);e.push({day:`${r.getFullYear()}-${i(r.getMonth()+1)}-${i(r.getDate())}`,count:0})}let n={};return e.forEach(e=>{n[e.day]=e}),y.value.forEach(e=>{let t=String(e&&(e.created_at||e.first_seen_at||e.started_at)||``).slice(0,10);n[t]&&(n[t].count+=1)}),e}),ae=L(()=>ie.value.reduce((e,t)=>e+t.count,0)),U=L(()=>{let e=ie.value;return e.some(e=>e.count>0)?{color:[`#5e6ad2`],tooltip:{trigger:`axis`,valueFormatter:e=>`${e} 条`},grid:{left:12,right:12,top:18,bottom:8,containLabel:!0},xAxis:{type:`category`,data:e.map(e=>e.day.slice(5)),axisLine:{lineStyle:{color:`#e3e4e6`}},axisLabel:{color:`#6e737c`,fontSize:11}},yAxis:{type:`value`,minInterval:1,axisLabel:{color:`#6e737c`,fontSize:11},splitLine:{lineStyle:{color:`#efeff0`}}},series:[{name:`新增异常`,type:`bar`,barMaxWidth:26,itemStyle:{borderRadius:[4,4,0,0]},data:e.map(e=>e.count)}]}:null}),W=L(()=>{let e={};return v.value.forEach(n=>{let r=n&&(n.target_name||n.target_id);if(!r)return;let i=function(e){if(!e||typeof e!=`object`)return null;let n=[e.best_concurrency,e.recommended_concurrency,e.summary&&e.summary.best_concurrency];for(let e=0;e<n.length;e+=1)if(t(n[e]))return Number(n[e]);return null}(n);i!==null&&(e[r]=i)}),s.value.map(n=>{let r=n.latest_dial||null,i=te.value[n.id]||null;return{id:n.id,name:n.name,model:n.model,gpuCount:n.gpu_count,gpuConfirmed:!!n.gpu_count_confirmed,perGpu:r&&t(r.per_gpu_gen_tps)?Number(r.per_gpu_gen_tps):null,bestConcurrency:e[n.name]===void 0?null:e[n.name],health:i}})}),G=L(()=>{let e=W.value.map(e=>e.perGpu).filter(e=>e!==null);return e.length?e.reduce((e,t)=>e+t,0)/e.length:null}),oe=L(()=>{let e=O.value;if(!e)return null;let t=e.sla||{},n=e.incidents||{},r=e.capacity||{};return{availability:t.availability_pct===null?null:Number(t.availability_pct),sampleCount:Number(t.counted_samples||0),sufficient:!!t.sample_sufficient,mttrHours:n.mttr_hours===null?null:Number(n.mttr_hours),incidentCount:Number(n.total||0),openCount:Number(n.open||0),kvHeadroom:r.kv_headroom_pct===null?null:Number(r.kv_headroom_pct),idleOnly:!!r.idle_only,note:t.note||``,days:Number(e.days||30)}}),se=L(()=>(A.value&&A.value.items||[]).filter(e=>e&&e.changed)),ce=L(()=>{let e=A.value||{},t=e.summary||{};return{days:Number(e.days||30),targets:Number(t.targets||0),changed:Number(t.changed_targets||0),truncated:!!e.truncated}});function le(e){if(!e)return[];let n=[],r=(e,r,i,a)=>{if(!t(r))return;let o=Number(r),s=o>0?`+`:``,c=o===0?``:o>0===a?`ok`:`bad`;n.push({label:e,text:`${s}${X(o,1)}${i}`,tone:c})};return r(`成功率`,e.success_rate_delta_pp,` pp`,!0),r(`TTFT P95`,e.ttft_p95_ms_delta,` ms`,!1),r(`每卡吞吐`,e.per_gpu_gen_tps_delta_pct,`%`,!0),r(`命中率`,e.actual_hit_rate_delta_pp,` pp`,!0),n}let ue=L(()=>{let e=M.value;if(!e)return``;let t=`归档文件：`+(e.files||[]).join(`、`);return e.push_status===`sent`?t+=` · 已推送 ${e.delivered}/${e.pushed} 个渠道`:e.push_status===`partial`?t+=` · 部分推送成功 ${e.delivered}/${e.pushed} 个渠道`:e.push_status===`failed`?t+=` · 推送失败（已归档）`:e.push_status===`no_channels`&&(t+=` · 未配置推送渠道`),e.window&&(t+=` · 统计窗口：`+e.window),t});async function de(e,t){try{J(`已导出并归档 ${await K.download(`/api/reports/operations/export?days=${e}&format=${t}`,{fallbackName:`mh-ops-${t}.${t}`})}`)}catch(e){J(Z(e),`error`)}}async function fe(){if(!j.value){j.value=!0;try{let e=await K.post(`/api/reports/operations/brief`,{push:!0});M.value=e||null;let t=e&&e.files||[],n=`，未配置推送渠道`;e&&e.push_status===`sent`?n=`，已推送 ${e.delivered}/${e.pushed} 个渠道`:e&&e.push_status===`partial`?n=`，部分推送成功 ${e.delivered}/${e.pushed} 个渠道`:e&&e.push_status===`failed`&&(n=`，推送失败（已归档）`),J(`已生成今日简报：${t[0]||`已归档`}${n}`),N(!0)}catch(e){J(Z(e),`error`)}finally{j.value=!1}}}return c(()=>N()),(e,t)=>(x(),m(`div`,fo,[l(w(dr),{title:`运营报告`,desc:`面向模型运营工程师的只读汇总：SLA、可用性、异常趋势、容量摘要、模型版本对比与每日运营简报；指标口径随页展示，缺失不按 0 处理。`},{actions:d(()=>[l(w(D),{type:`primary`,loading:j.value,onClick:fe},{default:d(()=>[...t[4]||=[o(`生成今日简报`,-1)]]),_:1},8,[`loading`]),l(w(D),{loading:i.value,onClick:t[0]||=e=>N(!0)},{default:d(()=>[...t[5]||=[o(`刷新`,-1)]]),_:1},8,[`loading`])]),_:1}),M.value?(x(),m(`div`,po,[l(w($),{title:`今日运营简报`,desc:ue.value},null,8,[`desc`]),k(`pre`,mo,b(M.value.text),1)])):p(``,!0),a.value?(x(),I(w(pr),{key:1,tone:`bad`,title:`运营报告数据加载失败`},{default:d(()=>[k(`div`,null,`原因：`+b(a.value),1),k(`div`,ho,[l(w(D),{size:`small`,onClick:t[1]||=e=>N()},{default:d(()=>[...t[6]||=[o(`重试`,-1)]]),_:1})])]),_:1})):p(``,!0),r.value?(x(),m(`div`,go,[l(w(ln),{rows:5})])):(x(),m(h,{key:3},[k(`div`,_o,[l(w(ur),{label:`可用性`,value:ne.value.pct===null?null:w(X)(ne.value.pct,1),unit:`%`,tone:ne.value.pct===null?``:ne.value.pct>=99?`ok`:ne.value.pct>=90?`warn`:`bad`,tip:`未离线目标数 ÷ 评估目标数。`,sub:ne.value.total?ne.value.online+` / `+ne.value.total+` 个目标在线 · 监测中 `+ne.value.monitoring:`暂无评估目标`},null,8,[`value`,`tone`,`sub`]),l(w(ur),{label:`近 7 天新增异常`,value:ae.value,unit:`条`,tone:ae.value>0?`warn`:`ok`,tip:`按异常首次发现时间统计的近 7 天新增数量。`,sub:`来源：异常记录（最多 200 条）`},null,8,[`value`,`tone`]),l(w(ur),{label:`平均每卡吞吐`,value:G.value===null?null:w(X)(G.value,1),unit:`t/s`,tone:``,tip:`各目标最近一轮拨测每卡吞吐的算术平均。`,sub:G.value===null?`暂无每卡吞吐样本`:`按目标最近一轮拨测计算`},null,8,[`value`,`sub`])]),oe.value?(x(),m(`div`,es,[l(w($),{title:`运营概览（监测口径 · 近 `+oe.value.days+` 天）`,desc:`基于常态监测样本与异常记录聚合；「—」表示样本不足，不按 0 处理`},{actions:d(()=>[l(w(D),{size:`small`,quaternary:``,onClick:t[2]||=e=>de(7,`csv`),title:`导出近 7 天运营周报 CSV，并自动归档到数据目录 reports`},{default:d(()=>[...t[7]||=[o(`导出周报`,-1)]]),_:1}),l(w(D),{size:`small`,quaternary:``,onClick:t[3]||=e=>de(30,`html`),title:`导出近 30 天运营月报 HTML，并自动归档到数据目录 reports`},{default:d(()=>[...t[8]||=[o(`导出月报`,-1)]]),_:1})]),_:1},8,[`title`]),k(`div`,ts,[l(w(ur),{label:`可用性`,value:oe.value.availability===null?null:w(X)(oe.value.availability,2),unit:`%`,tone:oe.value.availability===null?``:oe.value.availability>=99?`ok`:oe.value.availability>=90?`warn`:`bad`,tip:`监测样本口径：健康/亚健康计为可用；异常/离线计为不可用；学习中样本不计入。`,sub:oe.value.sufficient?`有效样本 `+oe.value.sampleCount+` 条`:`样本不足 `+oe.value.sampleCount+`/30`},null,8,[`value`,`tone`,`sub`]),l(w(ur),{label:`异常平均恢复 MTTR`,value:oe.value.mttrHours===null?null:w(X)(oe.value.mttrHours,1),unit:`小时`,tone:``,tip:`已解决异常的恢复耗时中位数，少于 3 例不显示。`,sub:oe.value.mttrHours===null?`样本不足或未解决`:`resolved − first seen 中位数`},null,8,[`value`,`sub`]),l(w(ur),{label:`新增异常`,value:oe.value.incidentCount,unit:`条`,tone:oe.value.openCount>0?`warn`:`ok`,tip:`窗口内首次发生的异常数量；不含更早发生但仍在处理的记录。`,sub:`其中待处理 `+oe.value.openCount+` 条`},null,8,[`value`,`tone`,`sub`]),l(w(ur),{label:`容量余量`,value:oe.value.kvHeadroom===null?null:w(X)(oe.value.kvHeadroom,1),unit:`%`,tone:oe.value.kvHeadroom===null?``:oe.value.kvHeadroom>=40?`ok`:oe.value.kvHeadroom>=20?`warn`:`bad`,tip:`KV Cache 最紧张目标的剩余空间 = 100 − 当前占用率。`,sub:oe.value.kvHeadroom===null?`暂无监测样本`:oe.value.idleOnly?`仅空载样本，仅供参考`:`取最紧张目标`},null,8,[`value`,`tone`,`sub`])]),k(`div`,ns,b(oe.value.note),1)])):p(``,!0),k(`div`,rs,[k(`div`,is,[l(w($),{title:`SLA 达成`,desc:`当前值与默认 SLO 目标对比；「—」表示暂无样本`}),k(`div`,as,[k(`table`,os,[t[9]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`指标`),k(`th`,null,`目标`),k(`th`,{class:`num`},`当前`),k(`th`,null,`结论`),k(`th`,null,`说明`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(H.value,e=>(x(),m(`tr`,{key:e.key},[k(`td`,ss,b(e.label),1),k(`td`,cs,b(e.target),1),k(`td`,ls,b(e.current),1),k(`td`,null,[e.ok===!0?(x(),I(w(lr),{key:0,status:`ok`,label:`达标`})):e.ok===!1?(x(),I(w(lr),{key:1,status:`failed`,label:`未达标`})):(x(),I(w(lr),{key:2,status:`unknown`,label:`无法判定`}))]),k(`td`,us,b(e.note),1)]))),128))])])])]),k(`div`,ds,[l(w($),{title:`可用性`,desc:`各目标当前监测状态与最近采样时间`}),re.value.length?(x(),m(`div`,fs,[k(`table`,ps,[t[10]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`目标`),k(`th`,null,`状态`),k(`th`,{class:`num`},`健康分`),k(`th`,null,`监测`),k(`th`,{class:`num`},`最近采样`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(re.value,e=>(x(),m(`tr`,{key:e.id},[k(`td`,ms,b(e.name),1),k(`td`,null,[l(w(lr),{status:e.status,label:e.label},null,8,[`status`,`label`])]),k(`td`,hs,b(e.score===null?`—`:w(X)(e.score,1)),1),k(`td`,gs,b(e.monitoring?`监测中`:`未开启`),1),k(`td`,_s,b(e.lastSample?w(pn)(e.lastSample):`—`),1)]))),128))])])])):(x(),I(w(cn),{key:0,title:`暂无监测数据`,desc:`开启健康监测后，这里会显示各目标的可用性状态。`}))])]),k(`div`,ec,[l(w($),{title:`异常趋势`,desc:`近 7 天新增异常数量（按首次发现时间）`}),U.value?(x(),I(w(sn),{key:0,option:U.value,height:`200px`},null,8,[`option`])):(x(),I(w(cn),{key:1,title:`近 7 天没有新增异常`,desc:`出现异常后，这里会显示按天分布的趋势。`}))]),k(`div`,tc,[l(w($),{title:`容量摘要`,desc:`每卡吞吐来自最近一轮拨测；推荐并发来自最近压测任务（若提供）`}),W.value.length?(x(),m(`div`,nc,[k(`table`,rc,[t[11]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`目标`),k(`th`,null,`模型`),k(`th`,{class:`num`},`GPU 卡数`),k(`th`,{class:`num`},`每卡吞吐`),k(`th`,{class:`num`},`推荐并发`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(W.value,e=>(x(),m(`tr`,{key:e.id},[k(`td`,ic,b(e.name),1),k(`td`,ac,b(e.model||`—`),1),k(`td`,oc,[o(b(e.gpuCount),1),e.gpuConfirmed?p(``,!0):(x(),m(h,{key:0},[o(`（未确认）`)],64))]),k(`td`,sc,b(e.perGpu===null?`—`:w(X)(e.perGpu,1)+` t/s`),1),k(`td`,cc,b(e.bestConcurrency===null?`—`:e.bestConcurrency),1)]))),128))])])])):(x(),I(w(cn),{key:0,title:`暂无目标`,desc:`登记目标并完成拨测后，这里会显示容量摘要。`}))]),k(`div`,lc,[l(w($),{title:`模型版本对比（近 `+ce.value.days+` 天）`,desc:`同一目标更换模型名后，按拨测记录对比各版本表现；成功率按请求加权，延迟与吞吐为各轮平均，缺失指标显示「—」`},{actions:d(()=>[k(`span`,uc,`已切换版本的目标 `+b(ce.value.changed)+` / `+b(ce.value.targets)+` 个`,1)]),_:1},8,[`title`]),ce.value.truncated?(x(),I(w(pr),{key:0,tone:`info`,title:`窗口内拨测记录超过 5000 条`},{default:d(()=>[...t[12]||=[o(` 仅统计最近 5000 条拨测记录，结论可能偏向近期版本。 `,-1)]]),_:1})):p(``,!0),se.value.length?(x(),m(`div`,dc,[k(`table`,fc,[t[13]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`目标 / 模型版本`),k(`th`,null,`轮次 / 请求`),k(`th`,{class:`num`},`成功率`),k(`th`,{class:`num`},`TTFT P95`),k(`th`,{class:`num`},`每卡吞吐`),k(`th`,{class:`num`},`命中率`),k(`th`,null,`最近拨测`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(se.value,e=>(x(),m(h,{key:e.target_id},[(x(!0),m(h,null,C(e.versions,(t,n)=>(x(),m(`tr`,{key:e.target_id+`:`+t.model_name},[k(`td`,null,[k(`span`,{class:E(n===0?`cell-strong`:`small muted`)},b(e.target_name||e.target_id),3),k(`span`,pc,b(t.model_name),1),k(`span`,mc,[n===0?(x(),I(w(lr),{key:0,status:`running`,label:`最新`})):p(``,!0)])]),k(`td`,hc,[o(b(t.rounds)+` 轮`,1),t.requests!==null&&t.requests!==void 0?(x(),m(h,{key:0},[o(` / `+b(t.requests)+` 请求`,1)],64)):p(``,!0)]),k(`td`,gc,b(t.success_rate===null?`—`:w(X)(t.success_rate,1)+`%`),1),k(`td`,_c,b(t.ttft_p95_ms===null?`—`:w(Y)(t.ttft_p95_ms)),1),k(`td`,el,b(t.per_gpu_gen_tps===null?`—`:w(X)(t.per_gpu_gen_tps,1)+` t/s`),1),k(`td`,tl,b(t.actual_hit_rate===null?`—`:w(X)(t.actual_hit_rate,1)+`%`),1),k(`td`,nl,b(t.last_at?w(mn)(t.last_at):`—`),1)]))),128)),e.comparison?(x(),m(`tr`,rl,[k(`td`,il,[o(` 最新「`+b(e.comparison.latest_model)+`」对比上一版本「`+b(e.comparison.previous_model)+`」： `,1),le(e.comparison).length?(x(!0),m(h,{key:0},C(le(e.comparison),e=>(x(),m(`span`,{key:e.label,class:`mono`,style:_({marginLeft:`10px`,color:e.tone===`ok`?`var(--st-ok)`:e.tone===`bad`?`var(--st-bad)`:`inherit`})},b(e.label)+` `+b(e.text),5))),128)):(x(),m(h,{key:1},[o(`两版本均缺少可对比指标`)],64))])])):p(``,!0)],64))),128))])])])):(x(),I(w(cn),{key:1,title:`近 30 天没有模型版本变化`,desc:`当同一目标切换模型名并完成拨测后，这里会自动对比新旧版本的成功率、TTFT 与每卡吞吐。`}))])],64))]))}}),{ref:ol,reactive:sl,computed:cl,onMounted:ll,onBeforeUnmount:ul,watch:dl}=window.Vue,fl={success_rate_min:95,ttft_p95_ms:3e3,tpot_p95_ms:120,e2e_p95_ms:15e3,kv_cache_usage_max:.9,queue_max:10,consecutive_fail_threshold:3},pl=`mh.targetsView`,ml=[{key:`auto`,label:`自动识别`,description:`根据 Base URL 与探测结果自动判断引擎类型`,base_url_example:`http://127.0.0.1:8000/v1`,model_example:`Qwen/Qwen2.5-7B-Instruct`,supports_metrics:!0,metrics_enabled_default:!0},{key:`vllm`,label:`vLLM`,description:`vLLM OpenAI 兼容服务，支持 /metrics、/tokenize 与 ignore_eos`,base_url_example:`http://127.0.0.1:8000/v1`,model_example:`Qwen/Qwen2.5-7B-Instruct`,supports_metrics:!0,metrics_enabled_default:!0},{key:`sglang`,label:`SGLang`,description:`SGLang OpenAI 兼容服务，支持 /metrics 与 /tokenize`,base_url_example:`http://127.0.0.1:30000/v1`,model_example:`Qwen/Qwen2.5-7B-Instruct`,supports_metrics:!0,metrics_enabled_default:!0},{key:`ollama`,label:`Ollama`,description:`Ollama 本地模型服务（OpenAI 兼容入口），无 /metrics 与 /tokenize`,base_url_example:`http://127.0.0.1:11434/v1`,model_example:`qwen2.5:7b`,supports_metrics:!1,metrics_enabled_default:!1},{key:`openai`,label:`OpenAI 官方`,description:`OpenAI 官方 API，仅使用标准 Chat Completions 能力`,base_url_example:`https://api.openai.com/v1`,model_example:`gpt-4o-mini`,supports_metrics:!1,metrics_enabled_default:!1},{key:`deepseek`,label:`DeepSeek`,description:`DeepSeek 官方 API，缓存命中字段为 prompt_cache_hit_tokens`,base_url_example:`https://api.deepseek.com/v1`,model_example:`deepseek-chat`,supports_metrics:!1,metrics_enabled_default:!1},{key:`custom`,label:`自定义（OpenAI 兼容）`,description:`任意 OpenAI 兼容服务（如 One-API、LM Studio、云厂商托管接口）`,base_url_example:`https://example.com/v1`,model_example:`your-model`,supports_metrics:!0,metrics_enabled_default:!0}];function hl(){return{provider:`auto`,name:``,base_url:``,model:``,api_key:``,clear_api_key:!1,timeout_sec:60,metrics_enabled:!0,metrics_url:``,tls_verify:!0,ca_cert_path:``,extra_headers_text:``,gpu_count:``,gpu_model:``,vram_per_gpu_gb:``,tensor_parallel:1,quantization:``,max_model_len:``,vision_supported:``,notes:``,slo:{...fl}}}function gl(e){return e!=null&&e!==``&&!Number.isNaN(Number(e))}function _l(e,t=!1){if(!e)return`—`;let n=String(e);if(!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(n))return t?mn(n):pn(n);let r=new Date(n);if(Number.isNaN(r.getTime()))return`—`;let i=e=>String(e).padStart(2,`0`),a=`${i(r.getMonth()+1)}-${i(r.getDate())} ${i(r.getHours())}:${i(r.getMinutes())}`;return t?`${r.getFullYear()}-${a}`:a}var eu={components:{Modal:rn,ConfirmDialog:an,EmptyState:cn,LoadingBlock:ln,MetricHelp:nn,Kpi:ur,PageHead:dr,SectionHead:$,FilterBar:fr,StBadge:lr,Callout:pr,Drawer:mr},props:{query:{type:Object,default:()=>({})}},setup(e){let t=ol(!0),n=ol(``),r=ol([]),i=ol(``),a=ol(``),o=ol(``),s=ol(``),c=ol(function(){try{return window.localStorage.getItem(pl)===`list`?`list`:`cards`}catch{return`cards`}}()),l=ol(``),u=ol(`all`),d=ol([]),f=sl({running:!1,done:0,total:0,ok:0,fail:0}),p=sl({open:!1,mode:`create`,id:``,saving:!1,gpuTouched:!1}),m=sl(hl()),h=sl({open:!1,target:null,loading:!1}),g=ol(ml.slice()),_=cl(()=>{let e={};return g.value.forEach(t=>{e[t.key]=t}),e}),v=cl(()=>_.value[m.provider]||_.value.auto||ml[0]);async function y(){try{let e=await K.get(`/api/providers`),t=e&&e.items||[];t.length&&(g.value=t)}catch{}}let b=sl({open:!1,includeKey:!1,loading:!1}),x=sl({open:!1,step:`input`,fileName:``,payload:null,preview:null,strategy:`skip`,loading:!1,result:null,error:``}),S=sl({open:!1,id:``,target:null,loading:!1,error:``}),C=!1;async function w(){t.value=!0,n.value=``;try{let e=await K.get(`/api/targets`);r.value=e.items||[];let t=new Set(r.value.map(e=>e.id));d.value=d.value.filter(e=>t.has(e))}catch(e){n.value=Z(e)}finally{t.value=!1}}let T=cl(()=>r.value.map(e=>{let t=e.latest_dial||null,n=e.capabilities||null;return{raw:e,id:e.id,name:e.name||``,model:e.model||``,baseUrl:e.base_url||``,providerLabel:(e.provider_label||n&&n.provider_label||``).trim(),status:e.latest_dial?e.latest_dial.status:`idle`,probed:!!(n&&n.probed_at),successRate:t&&gl(t.success_rate)?Number(t.success_rate):null,ttft:t&&gl(t.ttft_p95_ms)?Number(t.ttft_p95_ms):null,perGpu:t&&gl(t.per_gpu_gen_tps)?Number(t.per_gpu_gen_tps):null,lastDialAt:t?t.created_at:null,gpuCount:e.gpu_count,gpuConfirmed:!!e.gpu_count_confirmed}})),E=cl(()=>{let e=l.value.trim().toLowerCase();return T.value.filter(t=>e&&!`${t.name} ${t.model} ${t.baseUrl} ${t.providerLabel}`.toLowerCase().includes(e)?!1:u.value===`unprobed`?!t.probed:u.value===`all`||t.status===u.value)}),D=cl(()=>{let e=T.value;return{total:e.length,probed:e.filter(e=>e.probed).length,abnormal:e.filter(e=>e.status===`failed`||e.status===`partial`).length,unconfirmed:e.filter(e=>!e.gpuConfirmed).length,idle:e.filter(e=>e.status===`idle`).length}}),O=cl(()=>E.value.length>0&&E.value.every(e=>d.value.includes(e.id)));function k(){if(!C)return;let e=new URLSearchParams;u.value&&u.value!==`all`&&e.set(`status`,u.value);let t=String(l.value||``).trim();t&&e.set(`keyword`,t),S.open&&S.id&&e.set(`focus`,String(S.id));let n=`#/targets${e.toString()?`?`+e.toString():``}`;(window.location.hash||``).split(`?`)[0]===`#/targets`&&window.location.hash!==n&&window.history.replaceState(null,``,n)}let A=null;dl([l,u],()=>{C&&(A&&clearTimeout(A),A=setTimeout(()=>k(),250))});function j(){Object.assign(m,hl()),m.slo={...fl},p.gpuTouched=!1}function M(e=!1){j(),p.mode=`create`,p.id=``,e&&(m.provider=`vllm`,m.name=`本机 Qwen2-VL-2B-AWQ`,m.base_url=`http://127.0.0.1:8000/v1`,m.model=`qwen2-vl-2b-awq`,m.gpu_count=1,p.gpuTouched=!0,m.gpu_model=`NVIDIA GeForce RTX 3060`,m.vram_per_gpu_gb=12,m.quantization=`AWQ`,m.max_model_len=8192,m.vision_supported=`true`,m.notes=`本机 vLLM 测试目标（Qwen2-VL-2B-Instruct-AWQ）`,m.slo={...fl}),p.open=!0}function N(){let e={provider:m.provider||`auto`,name:m.name.trim(),base_url:m.base_url.trim(),model:m.model.trim(),timeout_sec:Number(m.timeout_sec)||60,metrics_enabled:!!m.metrics_enabled,metrics_url:(m.metrics_url||``).trim(),tls_verify:!!m.tls_verify,ca_cert_path:(m.ca_cert_path||``).trim(),extra_headers:function(e){let t={};return String(e||``).split(/\r?\n/).forEach(e=>{let n=e.trim();if(!n)return;let r=n.indexOf(`:`);if(r<=0)return;let i=n.slice(0,r).trim(),a=n.slice(r+1).trim();i&&(t[i]=a)}),t}(m.extra_headers_text),gpu_model:(m.gpu_model||``).trim(),vram_per_gpu_gb:m.vram_per_gpu_gb===``||m.vram_per_gpu_gb===null?null:Number(m.vram_per_gpu_gb),tensor_parallel:Number(m.tensor_parallel)||1,quantization:(m.quantization||``).trim(),notes:m.notes||``,slo:{success_rate_min:Number(m.slo.success_rate_min),ttft_p95_ms:Number(m.slo.ttft_p95_ms),tpot_p95_ms:Number(m.slo.tpot_p95_ms),e2e_p95_ms:Number(m.slo.e2e_p95_ms),kv_cache_usage_max:Number(m.slo.kv_cache_usage_max),queue_max:Number(m.slo.queue_max),consecutive_fail_threshold:Number(m.slo.consecutive_fail_threshold)}};return(p.mode===`create`||p.gpuTouched)&&m.gpu_count!==``&&m.gpu_count!==null&&m.gpu_count!==void 0&&(e.gpu_count=Number(m.gpu_count)),m.api_key&&(e.api_key=m.api_key),m.clear_api_key&&(e.clear_api_key=!0),m.max_model_len!==``&&m.max_model_len!==null&&m.max_model_len!==void 0&&(e.max_model_len=Number(m.max_model_len)),m.vision_supported!==``&&(e.vision_supported=m.vision_supported===`true`),e}async function P(e){S.loading=!0,S.error=``;try{S.target=await K.get(`/api/targets/`+e)}catch(e){S.error=Z(e)}finally{S.loading=!1}}function F(e){S.open=!0,S.id=e.id,S.target=e,k(),P(e.id)}function I(){S.open=!1,k()}let L=cl(()=>x.preview&&x.preview.summary||{create:0,duplicate:0,error:0}),R=()=>M(!0),z=e=>{window.location.hash=`#/dial?target=`+e.id},B=``,V=null;function H(){if(!B)return;let e=r.value.find(e=>e.id===B);e&&(B=``,clearTimeout(V),V=null,S.open||F(e))}return dl(r,H),ul(()=>{B=``,clearTimeout(V),clearTimeout(A)}),ll(async()=>{y();let t=e.query||{};t.status&&t.status!==`all`&&(u.value=String(t.status)),t.keyword&&(l.value=String(t.keyword)),await w(),C=!0,t.focus&&function(e){B=String(e),H(),B&&(clearTimeout(V),V=setTimeout(()=>{V=null,H()},600))}(t.focus),t.new===`1`&&(M(!1),window.history.replaceState(null,``,`#/targets`))}),{loading:t,error:n,targets:r,probingId:i,visionId:a,diagId:o,cloningId:s,editor:p,form:m,delState:h,exportModal:b,importModal:x,viewMode:c,keyword:l,statusFilter:u,selectedIds:d,batch:f,rows:T,filtered:E,summary:D,allSelected:O,detail:S,toggleSelect:function(e){let t=d.value.indexOf(e);t>=0?d.value.splice(t,1):d.value.push(e)},toggleSelectAll:function(){if(O.value)d.value=d.value.filter(e=>!E.value.some(t=>t.id===e));else{let e=d.value.slice();E.value.forEach(t=>{e.includes(t.id)||e.push(t.id)}),d.value=e}},setView:function(e){c.value=e,function(e){try{window.localStorage.setItem(pl,e)}catch{}}(e)},resetFilter:function(){l.value=``,u.value=`all`,k()},clearSelection:function(){d.value=[]},importSummary:L,load:w,openCreate:M,openEdit:function(e){var t;j(),p.mode=`edit`,p.id=e.id,m.provider=e.provider||e.capabilities&&e.capabilities.provider||`auto`,m.name=e.name||``,m.base_url=e.base_url||``,m.model=e.model||``,m.api_key=``,m.clear_api_key=!1,m.timeout_sec=e.timeout_sec??60,m.metrics_enabled=!!e.metrics_enabled,m.metrics_url=e.metrics_url||``,m.tls_verify=!!e.tls_verify,m.ca_cert_path=e.ca_cert_path||``,m.extra_headers_text=!(t=e.extra_headers)||typeof t!=`object`?``:Object.entries(t).map(([e,t])=>`${e}: ${t}`).join(`
`),m.gpu_count=e.gpu_count??``,p.gpuTouched=!!e.gpu_count_confirmed,m.gpu_model=e.gpu_model||``,m.vram_per_gpu_gb=e.vram_per_gpu_gb??``,m.tensor_parallel=e.tensor_parallel??1,m.quantization=e.quantization||``,m.max_model_len=e.max_model_len??``,m.vision_supported=e.vision_supported===null||e.vision_supported===void 0?``:String(!!e.vision_supported),m.notes=e.notes||``,m.slo={...fl,...e.slo||{}},p.open=!0},saveTarget:async function(){if(!m.name.trim())return J(`请填写目标名称`,`warn`);if(!/^https?:\/\//.test(m.base_url.trim()))return J(`Base URL 需以 http:// 或 https:// 开头`,`warn`);if(!m.model.trim())return J(`请填写模型名`,`warn`);p.saving=!0;try{let e=N();p.mode===`create`?(await K.post(`/api/targets`,e),J(`目标已创建`)):(await K.put(`/api/targets/${p.id}`,e),J(`目标已保存`)),p.open=!1,await w()}catch(e){J(Z(e),`error`)}finally{p.saving=!1}},probe:async function(e){i.value=e.id;try{let t=await K.post(`/api/targets/${e.id}/probe`),n=t.probe&&t.probe.errors||[],r=t.probe&&t.probe.provider_label||`模型服务`,i=t.probe&&(t.probe.engine_version||t.probe.vllm_version)||``;n.length?J(`探测完成，但发现 ${n.length} 项异常：${n[0]}`,`warn`,5200):J(`探测成功：${r}${i?` `+i:``}，往返 ${t.probe.roundtrip_ms==null?`—`:Number(t.probe.roundtrip_ms).toFixed(0)+` ms`}`),await w(),S.open&&S.id===e.id&&await P(e.id,!0)}catch(e){J(Z(e),`error`)}finally{i.value=``}},probeSelected:async function(){let e=d.value.slice();if(!e.length)return J(`请先勾选需要探测的目标`,`warn`);f.running=!0,f.total=e.length,f.done=0,f.ok=0,f.fail=0;let t=e.slice(),n=async()=>{for(;t.length;){let e=t.shift();try{await K.post(`/api/targets/${e}/probe`),f.ok+=1}catch{f.fail+=1}f.done+=1}};try{await Promise.all(Array.from({length:Math.min(3,e.length)},()=>n()))}finally{f.running=!1}await w(),J(`批量探测完成：成功 ${f.ok} 个，失败 ${f.fail} 个`,f.fail?`warn`:`success`,5200),d.value=[]},testVision:async function(e){a.value=e.id;try{let t=await K.post(`/api/targets/${e.id}/test-vision`,{});t.success?J(`视觉测试成功：${(t.content_preview||``).slice(0,60)}`):J(`视觉测试失败：${t.error_message||t.error_type||`目标不支持图片输入`}`,`warn`,5200),await w()}catch(e){J(Z(e),`error`)}finally{a.value=``}},cloneTarget:async function(e){s.value=e.id;try{J(`已克隆为「${(await K.post(`/api/targets/${e.id}/clone`)).name}」`),await w()}catch(e){J(Z(e),`error`)}finally{s.value=``}},askDelete:function(e){h.open=!0,h.target=e},confirmDelete:async function(){if(h.target){h.loading=!0;try{await K.del(`/api/targets/${h.target.id}`),J(`已删除「${h.target.name}」，历史拨测记录已保留`),h.open=!1,S.open&&S.id===h.target.id&&I(),await w()}catch(e){J(Z(e),`error`)}finally{h.loading=!1}}},diagnostics:async function(e){o.value=e.id;try{J(`诊断包已下载：${await K.download(`/api/targets/${e.id}/diagnostics`,{fallbackName:`diagnostics.json`})}`)}catch(e){J(Z(e),`error`)}finally{o.value=``}},openExport:function(){b.open=!0,b.includeKey=!1},confirmExport:async function(){b.loading=!0;try{J(`已导出：${await K.download(`/api/targets/export`,{method:`POST`,body:{include_api_key:b.includeKey},fallbackName:`targets.json`})}`),b.open=!1}catch(e){J(Z(e),`error`)}finally{b.loading=!1}},downloadTemplate:async function(){try{J(`模板已下载：${await K.download(`/api/targets/import/template`,{fallbackName:`targets-template.json`})}`)}catch(e){J(Z(e),`error`)}},openImport:function(){x.open=!0,x.step=`input`,x.fileName=``,x.payload=null,x.preview=null,x.strategy=`skip`,x.result=null,x.error=``},onImportFile:async function(e){let t=e.target.files&&e.target.files[0];if(t){x.error=``;try{let e=await t.text(),n=JSON.parse(e);x.payload=n,x.fileName=t.name}catch{x.payload=null,x.error=`文件不是合法的 JSON，请检查后重试。`}}},previewImport:async function(){if(!x.payload)return J(`请先选择导入文件`,`warn`);x.loading=!0,x.error=``;try{x.preview=await K.post(`/api/targets/import/preview`,x.payload),x.step=`preview`}catch(e){x.error=Z(e)}finally{x.loading=!1}},commitImport:async function(){x.loading=!0,x.error=``;try{let e={...x.payload,conflict_strategy:x.strategy};x.result=await K.post(`/api/targets/import/commit`,e),x.step=`done`,J(`导入完成：新增 ${x.result.created}，更新 ${x.result.updated}，跳过 ${x.result.skipped}`),await w()}catch(e){x.error=Z(e),e.details&&e.details.items&&(x.error+=` `+e.details.items.map(e=>`第 ${e.index+1} 项：${e.reason}`).join(`；`))}finally{x.loading=!1}},openDetail:F,closeDetail:I,loadDetail:P,localSample:R,goDial:z,fmtMs:Y,fmtNum:X,fmtPct:un,fmtBytes:fn,fmtLocal:_l,hasNum:gl,metricHelp:Q,providers:g,selectedProfile:v,applyProvider:function(e){let t=_.value[m.provider],n=_.value[e]||ml[0];if(m.provider=n.key,n.key===`auto`)return;let r=(m.base_url||``).trim(),i=(m.model||``).trim(),a=t?t.base_url_example:``,o=t?t.model_example:``;r&&r!==a||(m.base_url=n.base_url_example),i&&i!==o||(m.model=n.model_example),typeof n.metrics_enabled_default==`boolean`&&(m.metrics_enabled=!!n.metrics_enabled_default)},providerBadge:function(e){let t=e&&e.capabilities||{},n=e&&e.provider_label||t.provider_label||`未识别`,r=t.engine_version||t.vllm_version||``;return r?`${n} ${r}`:n},providerTone:function(e){let t=e&&e.provider_effective||e&&e.provider||`auto`;return t===`vllm`||t===`sglang`?`badge-info`:t===`openai`||t===`deepseek`?`badge-purple`:t===`ollama`?`badge-teal`:`badge-muted`}}},template:`
  <div class="fade-in">
    <PageHead title="模型目标" desc="登记 OpenAI 兼容模型服务（vLLM / Ollama / OpenAI 等），按接入类型探测能力，支持导入导出与诊断包。">
      <template #actions>
        <button class="btn" @click="openImport">导入 JSON</button>
        <button class="btn" @click="openExport">导出 JSON</button>
        <button class="btn btn-ghost" @click="downloadTemplate">下载模板</button>
        <button class="btn btn-primary" @click="openCreate(false)">＋ 新增目标</button>
      </template>
    </PageHead>

    <Callout v-if="error" tone="bad" title="目标列表加载失败">
      <div>原因：{{ error }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试；若持续失败请到「设置」查看系统信息。</div>
      <div class="mt8"><button class="btn btn-sm" @click="load">重试</button></div>
    </Callout>

    <div class="kpi-grid mb16">
      <Kpi label="目标总数" :value="loading ? null : summary.total" unit="个"
        tip="已登记的模型目标数量，含未探测与待拨测目标。"
        :sub="'已探测 ' + summary.probed + ' 个 · 待拨测 ' + summary.idle + ' 个'" />
      <Kpi label="已完成探测" :value="loading ? null : summary.probed" unit="个"
        :tone="summary.total && summary.probed === summary.total ? 'ok' : ''"
        tip="探测会校验模型列表、流式、usage 用量与缓存计费字段，按接入类型探测 /version、/metrics、/tokenize，并记录往返耗时。"
        :sub="summary.total ? ('探测覆盖率 ' + fmtPct(summary.probed / summary.total * 100, 0)) : '未提供（暂无目标）'" />
      <Kpi label="最近拨测异常" :value="loading ? null : summary.abnormal" unit="个"
        :tone="summary.abnormal > 0 ? 'bad' : 'ok'"
        tip="最近一轮拨测状态为失败或部分成功的目标数量。"
        :sub="summary.abnormal > 0 ? '建议先查看详情中的最近拨测与诊断' : '全部目标最近拨测正常或待拨测'" />
      <Kpi label="GPU 卡数未确认" :value="loading ? null : summary.unconfirmed" unit="个"
        :tone="summary.unconfirmed > 0 ? 'warn' : 'ok'"
        :tip="metricHelp.perGpu"
        :sub="summary.unconfirmed > 0 ? '每卡吞吐按 1 卡计算并标注' : '全部目标卡数已确认'" />
    </div>

    <div class="card card-pad mb16">
      <SectionHead title="目标列表" desc="勾选后可批量探测；详情在右侧抽屉中展示，保留列表上下文">
        <template #actions>
          <div class="segmented">
            <button type="button" :class="{ active: viewMode === 'cards' }" @click="setView('cards')">卡片</button>
            <button type="button" :class="{ active: viewMode === 'list' }" @click="setView('list')">列表</button>
          </div>
        </template>
      </SectionHead>

      <FilterBar>
        <span class="filter-label">筛选</span>
        <input class="input filter-grow" v-model="keyword" placeholder="搜索目标名称、模型名或地址" />
        <select class="input" v-model="statusFilter" aria-label="按拨测状态筛选目标">
          <option value="all">全部状态</option>
          <option value="success">最近拨测成功</option>
          <option value="partial">部分成功</option>
          <option value="failed">失败</option>
          <option value="idle">待拨测</option>
          <option value="unprobed">未探测</option>
        </select>
        <button class="btn btn-sm btn-ghost" @click="resetFilter">重置</button>
        <span class="small muted">共 {{ filtered.length }} / {{ rows.length }} 个目标</span>
      </FilterBar>

      <div class="flex flex-wrap mb12" style="gap:8px">
        <label class="switch small muted"><input type="checkbox" :checked="allSelected" @change="toggleSelectAll" /><span class="switch-track"></span>全选当前筛选结果</label>
        <span class="small muted">已选 {{ selectedIds.length }} 个</span>
        <button class="btn btn-sm" @click="probeSelected" :disabled="batch.running || !selectedIds.length">
          <span v-if="batch.running" class="spinner"></span>{{ batch.running ? ('批量探测中 ' + batch.done + ' / ' + batch.total) : '批量探测' }}
        </button>
        <button class="btn btn-sm btn-ghost" @click="clearSelection" :disabled="!selectedIds.length">清空选择</button>
        <span class="small muted">批量探测并行执行（最多同时 3 个），不改变目标配置。</span>
      </div>

      <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

      <EmptyState v-else-if="!rows.length" title="还没有模型目标" desc="登记第一个模型服务（vLLM / Ollama / OpenAI 等）后，就可以进行连通性探测与拨测。">
        <div class="flex" style="justify-content:center">
          <button class="btn btn-primary" @click="openCreate(false)">新增目标</button>
          <button class="btn" @click="localSample">填入本机 vLLM 示例</button>
        </div>
      </EmptyState>

      <EmptyState v-else-if="!filtered.length" title="没有符合筛选条件的目标" desc="可放宽筛选条件或重置后重试。">
        <button class="btn" @click="resetFilter">重置筛选</button>
      </EmptyState>

      <!-- 卡片视图：结论优先，配置与能力按需展开 -->
      <div v-else-if="viewMode === 'cards'" class="targets-grid">
        <div v-for="r in filtered" :key="r.id" class="target-item">
          <div class="target-card-head">
            <div style="min-width:0">
              <div class="flex" style="gap:6px">
                <input type="checkbox" :checked="selectedIds.includes(r.id)" @change="toggleSelect(r.id)" :aria-label="'选择 ' + r.name" />
                <div class="target-name truncate" :title="r.name">{{ r.name }}</div>
              </div>
              <div class="target-model truncate" :title="r.model + ' · ' + r.baseUrl">{{ r.model }} · {{ r.baseUrl }}</div>
            </div>
            <div class="flex-col" style="align-items:flex-end;gap:6px">
              <StBadge :status="r.status" />
              <span v-if="r.providerLabel" class="provider-badge" :title="'接入类型：' + r.providerLabel">{{ r.providerLabel }}</span>
            </div>
          </div>

          <div class="target-metrics">
            <div class="tm"><div class="tm-label">最近成功率</div><div class="tm-value">{{ r.successRate === null ? '—' : fmtPct(r.successRate, 1) }}</div></div>
            <div class="tm"><div class="tm-label">TTFT P95</div><div class="tm-value">{{ r.ttft === null ? '—' : fmtMs(r.ttft) }}</div></div>
            <div class="tm"><div class="tm-label">每卡吞吐</div><div class="tm-value">{{ r.perGpu === null ? '—' : fmtNum(r.perGpu, 1) + ' t/s' }}</div></div>
          </div>

          <Callout v-if="r.raw.capabilities && r.raw.capabilities.errors && r.raw.capabilities.errors.length" tone="warn" title="探测发现异常">
            {{ r.raw.capabilities.errors[0] }}<template v-if="r.raw.capabilities.errors.length > 1">（另有 {{ r.raw.capabilities.errors.length - 1 }} 项）</template>
          </Callout>

          <div class="target-card-footer">
          <div class="target-card-actions">
            <span class="small muted truncate" :title="r.lastDialAt ? ('最近拨测 ' + fmtLocal(r.lastDialAt)) : '尚未拨测'">{{ r.lastDialAt ? ('最近拨测 ' + fmtLocal(r.lastDialAt)) : '尚未拨测' }}</span>
            <div class="actions-row">
              <button class="btn btn-sm btn-primary" @click="goDial(r.raw)">立即拨测</button>
              <button class="btn btn-sm" @click="openDetail(r.raw)">详情</button>
              <details class="adv target-more">
                <summary>更多</summary>
                <div class="adv-body flex flex-wrap" style="gap:6px">
                  <button class="btn btn-sm" @click="probe(r.raw)" :disabled="probingId === r.id">
                    <span v-if="probingId === r.id" class="spinner"></span>{{ probingId === r.id ? '探测中' : '探测' }}
                  </button>
                  <button class="btn btn-sm" @click="openEdit(r.raw)">编辑</button>
                  <button class="btn btn-sm btn-danger" @click="askDelete(r.raw)">删除</button>
                  <button class="btn btn-sm" @click="testVision(r.raw)" :disabled="visionId === r.id">
                    <span v-if="visionId === r.id" class="spinner"></span>{{ visionId === r.id ? '测试中' : '视觉测试' }}
                  </button>
                  <button class="btn btn-sm" @click="cloneTarget(r.raw)" :disabled="cloningId === r.id">{{ cloningId === r.id ? '克隆中' : '克隆' }}</button>
                  <button class="btn btn-sm" @click="diagnostics(r.raw)" :disabled="diagId === r.id">{{ diagId === r.id ? '生成中' : '诊断包' }}</button>
                </div>
              </details>
            </div>
          </div>

          <details class="adv">
            <summary>配置与能力（GPU / SLO / 探测）</summary>
            <div class="adv-body">
              <div class="chips">
                <span class="badge" :class="r.probed ? providerTone(r.raw) : 'badge-muted'">
                  {{ r.probed ? providerBadge(r.raw) : (r.raw.provider_label || '未探测') }}
                </span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.health_ok ? 'badge-success' : 'badge-muted'">健康检查</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.stream_supported ? 'badge-success' : 'badge-muted'">流式</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.cache_usage_supported ? 'badge-teal' : 'badge-muted'">缓存计费字段</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.metrics_supported ? 'badge-success' : 'badge-muted'">服务端指标</span>
                <span class="badge" :class="r.raw.capabilities && r.raw.capabilities.tokenize_supported ? 'badge-success' : 'badge-muted'">Tokenize</span>
                <span class="badge" :class="r.raw.vision_supported === true ? 'badge-purple' : 'badge-muted'">{{ r.raw.vision_supported === true ? '多模态已验证' : (r.raw.vision_supported === false ? '不支持图片' : '多模态未验证') }}</span>
              </div>
              <div class="kv-list">
                <div class="kv"><span class="kv-k">GPU</span><span class="kv-v">{{ r.raw.gpu_model || '未填写' }}</span></div>
                <div class="kv"><span class="kv-k">卡数</span><span class="kv-v">{{ r.raw.gpu_count }} 卡{{ r.raw.gpu_count_confirmed ? '' : '（未确认）' }}</span></div>
                <div class="kv"><span class="kv-k">显存</span><span class="kv-v">{{ r.raw.vram_per_gpu_gb ? r.raw.vram_per_gpu_gb + ' GB/卡' : '未填写' }}</span></div>
                <div class="kv"><span class="kv-k">量化 / TP</span><span class="kv-v">{{ r.raw.quantization || '—' }} / TP{{ r.raw.tensor_parallel }}</span></div>
                <div class="kv"><span class="kv-k">最大上下文</span><span class="kv-v">{{ r.raw.max_model_len || '未知' }}{{ r.raw.max_model_len_source === 'auto' ? '（自动探测）' : (r.raw.max_model_len_source === 'manual' ? '（手动）' : '') }}</span></div>
                <div class="kv"><span class="kv-k">超时</span><span class="kv-v">{{ r.raw.timeout_sec }} s</span></div>
                <div class="kv"><span class="kv-k">SLO</span><span class="kv-v">成功率 ≥ {{ (r.raw.slo && r.raw.slo.success_rate_min) || 95 }}%，TTFT P95 ≤ {{ (r.raw.slo && r.raw.slo.ttft_p95_ms) || 3000 }} ms</span></div>
                <div class="kv"><span class="kv-k">API Key</span><span class="kv-v mono">{{ r.raw.has_api_key ? r.raw.api_key_masked : '未配置' }}</span></div>
              </div>
              <div class="small muted">最近探测：{{ r.raw.last_probe_at ? fmtLocal(r.raw.last_probe_at) : '未探测' }}<template v-if="r.raw.capabilities && hasNum(r.raw.capabilities.roundtrip_ms)"> · 往返 {{ fmtNum(r.raw.capabilities.roundtrip_ms, 0) }} ms</template><template v-if="r.raw.capabilities && r.raw.capabilities.metrics_reason && !r.raw.capabilities.metrics_supported"> · 指标：{{ r.raw.capabilities.metrics_reason }}</template></div>
              <div v-if="r.raw.capabilities && r.raw.capabilities.warnings && r.raw.capabilities.warnings.length" class="small muted mt8">提示：{{ r.raw.capabilities.warnings.join('；') }}</div>
            </div>
          </details>
          </div>
        </div>
      </div>

      <!-- 列表视图 -->
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr>
              <th style="width:36px"></th>
              <th>目标</th>
              <th>状态</th>
              <th class="num">成功率</th>
              <th class="num">TTFT P95</th>
              <th class="num">每卡吞吐</th>
              <th class="num">卡数</th>
              <th class="num">最大上下文</th>
              <th class="num">最近拨测</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in filtered" :key="r.id" :class="{ selected: selectedIds.includes(r.id) }">
              <td><input type="checkbox" :checked="selectedIds.includes(r.id)" @change="toggleSelect(r.id)" :aria-label="'选择 ' + r.name" /></td>
              <td>
                <div class="cell-strong">{{ r.name }}</div>
                <div class="small muted mono">{{ r.model }} · {{ r.baseUrl }}</div>
                <div v-if="r.providerLabel" class="mt8"><span class="provider-badge">{{ r.providerLabel }}</span></div>
              </td>
              <td><StBadge :status="r.status" /></td>
              <td class="num">{{ r.successRate === null ? '—' : fmtPct(r.successRate, 1) }}</td>
              <td class="num">{{ r.ttft === null ? '—' : fmtMs(r.ttft) }}</td>
              <td class="num">{{ r.perGpu === null ? '—' : fmtNum(r.perGpu, 1) + ' t/s' }}</td>
              <td class="num">{{ r.raw.gpu_count }}<template v-if="!r.raw.gpu_count_confirmed">（未确认）</template></td>
              <td class="num">{{ r.raw.max_model_len || '未知' }}</td>
              <td class="num nowrap small">{{ r.lastDialAt ? fmtLocal(r.lastDialAt) : '尚未拨测' }}</td>
              <td>
                <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:wrap">
                  <button class="btn btn-sm btn-primary" @click="goDial(r.raw)">拨测</button>
                  <button class="btn btn-sm" @click="openDetail(r.raw)">详情</button>
                  <button class="btn btn-sm btn-ghost" @click="openEdit(r.raw)">编辑</button>
                  <button class="btn btn-sm btn-ghost" @click="askDelete(r.raw)">删除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- 详情抽屉 -->
    <Drawer v-if="detail.open" :title="(detail.target && detail.target.name) || '目标详情'"
      :subtitle="detail.target ? (detail.target.model + ' · ' + detail.target.base_url) : ''" size="wide" @close="closeDetail">
      <Callout v-if="detail.error" tone="bad" title="目标详情加载失败">
        <div>原因：{{ detail.error }}</div>
        <div>建议：确认平台进程仍在运行后重试。</div>
        <div class="mt8"><button class="btn btn-sm" @click="loadDetail(detail.id)">重试</button></div>
      </Callout>
      <div v-if="detail.loading" class="mb16"><LoadingBlock :rows="3" /></div>

      <template v-if="detail.target">
        <div class="flex flex-wrap mb12" style="gap:8px">
          <StBadge :status="detail.target.latest_dial ? detail.target.latest_dial.status : 'idle'" />
          <span class="badge" :class="providerTone(detail.target)">
            {{ providerBadge(detail.target) }}
          </span>
          <span class="badge badge-muted">最近探测 {{ detail.target.last_probe_at ? fmtLocal(detail.target.last_probe_at) : '未探测' }}</span>
        </div>

        <div class="kv-list mb16">
          <div class="kv"><span class="kv-k">GPU</span><span class="kv-v">{{ detail.target.gpu_model || '未填写' }}</span></div>
          <div class="kv"><span class="kv-k">卡数</span><span class="kv-v">{{ detail.target.gpu_count }} 卡{{ detail.target.gpu_count_confirmed ? '' : '（未确认）' }}</span></div>
          <div class="kv"><span class="kv-k">显存</span><span class="kv-v">{{ detail.target.vram_per_gpu_gb ? detail.target.vram_per_gpu_gb + ' GB/卡' : '未填写' }}</span></div>
          <div class="kv"><span class="kv-k">量化 / TP</span><span class="kv-v">{{ detail.target.quantization || '—' }} / TP{{ detail.target.tensor_parallel }}</span></div>
          <div class="kv"><span class="kv-k">最大上下文</span><span class="kv-v">{{ detail.target.max_model_len || '未知' }}</span></div>
          <div class="kv"><span class="kv-k">超时</span><span class="kv-v">{{ detail.target.timeout_sec }} s</span></div>
          <div class="kv"><span class="kv-k">指标地址</span><span class="kv-v mono">{{ detail.target.metrics_url || '自动推导' }}</span></div>
          <div class="kv"><span class="kv-k">API Key</span><span class="kv-v mono">{{ detail.target.has_api_key ? detail.target.api_key_masked : '未配置' }}</span></div>
        </div>

      </template>

      <template #footer>
        <button class="btn btn-danger" @click="detail.target && askDelete(detail.target)">删除</button>
        <button class="btn" @click="detail.target && diagnostics(detail.target)" :disabled="detail.target && diagId === detail.target.id">{{ detail.target && diagId === detail.target.id ? '生成中' : '诊断包' }}</button>
        <button class="btn" @click="detail.target && openEdit(detail.target)">编辑</button>
        <button class="btn" @click="detail.target && probe(detail.target)" :disabled="detail.target && probingId === detail.target.id">探测</button>
        <button class="btn btn-primary" @click="detail.target && goDial(detail.target)">立即拨测</button>
      </template>
    </Drawer>

    <!-- 编辑 / 新增 -->
    <Modal v-if="editor.open" :title="editor.mode === 'create' ? '新增模型目标' : '编辑模型目标'"
      :subtitle="editor.mode === 'create' ? '选择接入类型并填写连接与硬件信息；仅需标准 OpenAI 兼容接口即可拨测' : 'API Key 留空表示保持不变；探测可随后在卡片上执行'"
      size="modal-wide" @close="editor.open = false">
      <div class="flex-col" style="gap:16px">
        <div>
          <div class="card-title mb8" style="font-size:13.5px">接入类型</div>
          <div class="provider-presets">
            <button v-for="p in providers" :key="p.key" type="button" class="provider-chip"
                    :class="{ active: form.provider === p.key }" :title="p.description" @click="applyProvider(p.key)">
              <strong>{{ p.label }}</strong>
              <span>{{ p.description }}</span>
            </button>
          </div>
          <div class="provider-hint">
            <span v-if="selectedProfile && form.provider !== 'auto'">{{ selectedProfile.description }}</span>
            <span v-else>自动识别会依据 Base URL 与探测结果判断引擎类型，并在探测后记录生效类型。</span>
            <button v-if="editor.mode === 'create'" class="btn btn-sm btn-ghost" @click="localSample">填入本机 vLLM 示例</button>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">基本信息</div>
          <div class="form-grid">
            <div class="form-row">
              <label>目标名称 <span style="color:var(--danger)">*</span></label>
              <input class="input" v-model="form.name" placeholder="例如：生产 Qwen2.5-VL-7B 节点" />
            </div>
            <div class="form-row">
              <label>备注</label>
              <input class="input" v-model="form.notes" placeholder="可选" />
            </div>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">连接与鉴权</div>
          <div class="form-grid">
            <div class="form-row span-2">
              <label>Base URL <span style="color:var(--danger)">*</span></label>
              <input class="input mono" v-model="form.base_url" :placeholder="selectedProfile ? selectedProfile.base_url_example : 'http://127.0.0.1:8000/v1'" />
              <span class="form-hint">仅允许 http:// 与 https://；OpenAI 兼容地址通常以 /v1 结尾，平台会按接入类型推导根路径与可选探测端点</span>
            </div>
            <div class="form-row">
              <label>模型名 <span style="color:var(--danger)">*</span></label>
              <input class="input mono" v-model="form.model" :placeholder="selectedProfile ? selectedProfile.model_example : 'qwen2-vl-2b-awq'" />
            </div>
            <div class="form-row">
              <label>API Key</label>
              <input class="input" type="password" v-model="form.api_key" :placeholder="editor.mode === 'edit' ? '留空保持不变' : '可选，仅保存在本机数据库'" autocomplete="new-password" />
              <label class="switch small muted" v-if="editor.mode === 'edit'">
                <input type="checkbox" v-model="form.clear_api_key" /><span class="switch-track"></span>清除已保存的 Key
              </label>
            </div>
            <div class="form-row">
              <label>请求超时（秒）</label>
              <input class="input" type="number" v-model.number="form.timeout_sec" min="1" max="3600" />
            </div>
            <div class="form-row">
              <label>指标与请求头</label>
              <div class="flex flex-wrap" style="gap:14px;min-height:38px">
                <label class="switch"><input type="checkbox" v-model="form.metrics_enabled" /><span class="switch-track"></span>采集服务端指标</label>
                <label class="switch"><input type="checkbox" v-model="form.tls_verify" /><span class="switch-track"></span>TLS 证书校验</label>
              </div>
              <span class="form-hint" v-if="selectedProfile && !selectedProfile.supports_metrics">当前接入类型不提供 /metrics：建议关闭「采集服务端指标」；如使用自建 Prometheus 代理可手工填写 Metrics 地址。</span>
              <span class="form-hint" v-if="!form.tls_verify" style="color:var(--warning)">关闭 TLS 校验存在中间人风险，仅建议在内网自签环境临时使用</span>
            </div>
            <div class="form-row span-2">
              <label>Metrics 地址（仅自托管引擎需要，留空自动推导为 根地址/metrics）</label>
              <input class="input mono" v-model="form.metrics_url" placeholder="http://127.0.0.1:8000/metrics" />
            </div>
            <div class="form-row">
              <label>自定义 CA 证书路径（可选）</label>
              <input class="input mono" v-model="form.ca_cert_path" placeholder="/etc/ssl/certs/internal-ca.pem" />
            </div>
            <div class="form-row">
              <label>自定义请求头（每行 Key: Value）</label>
              <textarea class="input mono" v-model="form.extra_headers_text" rows="2" placeholder="X-Custom-Header: value"></textarea>
              <span class="form-hint">敏感头值会脱敏展示；编辑时保留掩码占位即不覆盖原值</span>
            </div>
          </div>
        </div>

        <div>
          <div class="card-title mb8" style="font-size:13.5px">硬件与模型</div>
          <div class="form-grid g3">
            <div class="form-row">
              <label>GPU 卡数 <MetricHelp :text="metricHelp.perGpu" /></label>
              <input class="input" type="number" min="1" v-model="form.gpu_count" @input="editor.gpuTouched = true" placeholder="留空按 1 卡（未确认）" />
              <span class="form-hint">用于每卡归一化；未填写将标注「未确认」</span>
            </div>
            <div class="form-row">
              <label>GPU 型号</label>
              <input class="input" v-model="form.gpu_model" placeholder="NVIDIA RTX 3060" />
            </div>
            <div class="form-row">
              <label>单卡显存（GB）</label>
              <input class="input" type="number" step="0.1" v-model="form.vram_per_gpu_gb" placeholder="12" />
            </div>
            <div class="form-row">
              <label>张量并行 TP</label>
              <input class="input" type="number" min="1" v-model="form.tensor_parallel" />
            </div>
            <div class="form-row">
              <label>量化方式</label>
              <input class="input" v-model="form.quantization" placeholder="AWQ / GPTQ / FP16" />
            </div>
            <div class="form-row">
              <label>最大上下文长度</label>
              <input class="input" type="number" min="1" v-model="form.max_model_len" placeholder="留空可由 /v1/models 自动探测" />
            </div>
            <div class="form-row">
              <label>多模态（图片）支持</label>
              <select class="input" v-model="form.vision_supported">
                <option value="">未探测</option>
                <option value="true">支持</option>
                <option value="false">不支持</option>
              </select>
            </div>
          </div>
        </div>

        <details class="adv">
          <summary>高级：SLO 与健康阈值（用于后续监测与推荐）</summary>
          <div class="adv-body form-grid g3">
            <div class="form-row"><label>成功率下限（%）</label><input class="input" type="number" step="0.1" v-model.number="form.slo.success_rate_min" /></div>
            <div class="form-row"><label>TTFT P95 上限（ms）</label><input class="input" type="number" v-model.number="form.slo.ttft_p95_ms" /></div>
            <div class="form-row"><label>TPOT P95 上限（ms/token）</label><input class="input" type="number" v-model.number="form.slo.tpot_p95_ms" /></div>
            <div class="form-row"><label>E2E P95 上限（ms）</label><input class="input" type="number" v-model.number="form.slo.e2e_p95_ms" /></div>
            <div class="form-row"><label>KV Cache 上限（0–1）</label><input class="input" type="number" step="0.05" v-model.number="form.slo.kv_cache_usage_max" /></div>
            <div class="form-row"><label>队列长度上限</label><input class="input" type="number" v-model.number="form.slo.queue_max" /></div>
            <div class="form-row"><label>连续失败阈值</label><input class="input" type="number" v-model.number="form.slo.consecutive_fail_threshold" /></div>
          </div>
        </details>
      </div>
      <template #footer>
        <button class="btn" @click="editor.open = false" :disabled="editor.saving">取消</button>
        <button class="btn btn-primary" @click="saveTarget" :disabled="editor.saving">
          <span v-if="editor.saving" class="spinner"></span>{{ editor.saving ? '保存中' : '保存目标' }}
        </button>
      </template>
    </Modal>

    <!-- 删除确认 -->
    <ConfirmDialog v-if="delState.open" title="删除目标" :danger="true" confirm-text="确认删除" :loading="delState.loading"
      :message="'确定删除目标「' + (delState.target ? delState.target.name : '') + '」吗？\\n历史拨测记录会保留目标名称、模型名与 GPU 卡数快照，不会丢失。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />

    <!-- 导出 -->
    <Modal v-if="exportModal.open" title="导出目标配置" subtitle="生成 JSON 文件，可用于备份或在其他电脑导入" @close="exportModal.open = false">
      <Callout tone="info">默认导出不含 API Key 与敏感请求头值；勾选后会以明文包含，请妥善保管导出文件。</Callout>
      <label class="switch mt12">
        <input type="checkbox" v-model="exportModal.includeKey" /><span class="switch-track"></span>
        导出包含 API Key 与敏感请求头（高风险）
      </label>
      <Callout v-if="exportModal.includeKey" tone="warn" title="高风险操作">导出文件将包含明文密钥，请仅在可信介质中使用。</Callout>
      <template #footer>
        <button class="btn" @click="exportModal.open = false" :disabled="exportModal.loading">取消</button>
        <button class="btn" :class="exportModal.includeKey ? 'btn-danger-solid' : 'btn-primary'" @click="confirmExport" :disabled="exportModal.loading">
          <span v-if="exportModal.loading" class="spinner"></span>{{ exportModal.loading ? '导出中' : '确认导出' }}
        </button>
      </template>
    </Modal>

    <!-- 导入 -->
    <Modal v-if="importModal.open" title="导入目标配置" :subtitle="'格式版本 format_version=1；导入为单事务原子写入，任一项校验失败则整体取消'"
      size="modal-wide" @close="importModal.open = false">
      <div v-if="importModal.step === 'input'">
        <div class="form-row mb12">
          <label>选择 JSON 文件</label>
          <input type="file" accept="application/json,.json" @change="onImportFile" />
          <span class="form-hint" v-if="importModal.fileName">已选择：{{ importModal.fileName }}</span>
          <span class="form-hint" v-else>还没有文件？<a href="javascript:void(0)" @click="downloadTemplate">下载模板</a> 对照格式填写。</span>
        </div>
        <Callout v-if="importModal.error" tone="bad" title="导入文件无法解析">{{ importModal.error }}</Callout>
      </div>
      <div v-else-if="importModal.step === 'preview'">
        <div class="flex mb12" style="gap:8px;flex-wrap:wrap">
          <span class="badge badge-success">新增 {{ importSummary.create }}</span>
          <span class="badge badge-warning">重名/重复 {{ importSummary.duplicate }}</span>
          <span class="badge badge-danger">校验失败 {{ importSummary.error }}</span>
          <span class="small muted" style="margin-left:auto">{{ importModal.fileName }}</span>
        </div>
        <div class="table-wrap" style="max-height:320px;overflow-y:auto">
          <table class="table dense">
            <thead><tr><th class="num">#</th><th>名称</th><th>模型</th><th>状态</th><th>说明</th></tr></thead>
            <tbody>
              <tr v-for="it in importModal.preview.items" :key="it.index">
                <td class="num">{{ it.index + 1 }}</td>
                <td>{{ it.name || '—' }}</td>
                <td class="mono small">{{ it.model || '—' }}</td>
                <td><StBadge :status="it.status === 'create' ? 'success' : (it.status === 'duplicate' ? 'warn' : 'failed')" :label="it.status === 'create' ? '新增' : (it.status === 'duplicate' ? '重复' : '失败')" /></td>
                <td class="small muted">{{ it.reason || (it.status === 'duplicate' ? ('与已有目标「' + (it.existing_name || '') + '」重复') : '校验通过') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="divider"></div>
        <div class="form-row">
          <label>重名 / 重复目标处理策略</label>
          <div class="flex" style="gap:16px">
            <label class="flex" style="cursor:pointer"><input type="radio" value="skip" v-model="importModal.strategy" /> 跳过（保留已有配置）</label>
            <label class="flex" style="cursor:pointer"><input type="radio" value="overwrite" v-model="importModal.strategy" /> 覆盖（用导入配置更新已有目标，保留原 Key 若为占位符）</label>
          </div>
        </div>
        <Callout v-if="importSummary.error > 0" tone="bad" title="存在校验失败项">需修正导入文件后重新预览；点击导入会被整体拒绝。</Callout>
        <Callout v-if="importModal.error" tone="bad" title="导入失败">{{ importModal.error }}</Callout>
      </div>
      <div v-else>
        <Callout tone="info" title="导入完成">新增 {{ importModal.result.created }} 个，更新 {{ importModal.result.updated }} 个，跳过 {{ importModal.result.skipped }} 个。</Callout>
      </div>
      <template #footer>
        <template v-if="importModal.step === 'input'">
          <button class="btn" @click="importModal.open = false">取消</button>
          <button class="btn btn-primary" @click="previewImport" :disabled="importModal.loading || !importModal.payload">
            <span v-if="importModal.loading" class="spinner"></span>校验并预览
          </button>
        </template>
        <template v-else-if="importModal.step === 'preview'">
          <button class="btn" @click="importModal.step = 'input'" :disabled="importModal.loading">上一步</button>
          <button class="btn btn-primary" @click="commitImport" :disabled="importModal.loading || importSummary.error > 0">
            <span v-if="importModal.loading" class="spinner"></span>确认导入（原子写入）
          </button>
        </template>
        <template v-else>
          <button class="btn btn-primary" @click="importModal.open = false">完成</button>
        </template>
      </template>
    </Modal>
  </div>`},tu={components:{MetricHelp:nn,StatusBadgeInline:{props:{status:String},template:`<span class="badge dot" :class="statusInfo(status).cls">{{ statusInfo(status).label }}</span>`,setup(){return{statusInfo:_n}}}},props:{record:{type:Object,required:!0}},setup(e){let t=(e,t=2,n=``)=>e==null||isNaN(Number(e))?`—`:`${Number(e).toFixed(t)}${n}`,n=(e,t)=>{let n=(e&&e.metrics||{})[t];return n==null?`—`:Number(n)},r=t=>{let r=n(e.record.server_metrics_before,t),i=n(e.record.server_metrics_after,t);return typeof r!=`number`||typeof i!=`number`?null:i-r},i=(t,r=`num`)=>{let i=n(e.record.server_metrics_before,t),a=n(e.record.server_metrics_after,t),o=e=>typeof e==`number`?r===`pct`?`${(e*100).toFixed(1)}%`:r===`ms`?Y(e*1e3):X(e,2):`—`;return typeof i!=`number`&&typeof a!=`number`?`—`:`${o(i)} → ${o(a)}`},a=e=>/失败|百分点|高于|低于|超限|不可用|中断/.test(e),o=()=>(e.record.requests||[]).slice(0,80),s=()=>{let t=(e.record.requests||[]).find(e=>e.output_preview);return t?t.output_preview:``},c=()=>!!(e.record.server_metrics_before&&e.record.server_metrics_before.available),l=()=>e.record.server_metrics_after||{},u=e=>typeof e==`number`&&isFinite(e);return{fmtMs:Y,fmtNum:X,fmtPct:un,fmtTokens:dn,fmtTime:pn,fmtDuration:hn,slotBadgeClass:gn,statusInfo:_n,scenarioLabel:er,hitSourceLabel:tr,triggerLabel:nr,metricHelp:Q,hitBarColor:ar,fmtVal:t,fmtSnap:i,snapDelta:r,diagIsWarn:a,visibleRequests:o,firstPreview:s,metricsAvailable:c,histRows:()=>Object.entries(l().histograms||{}).map(([e,t])=>({name:e,avg:t.avg,p50:t.p50,p95:t.p95,p99:t.p99,count:t.count})),familyRows:()=>Object.entries(l().families||{}).map(([e,t])=>({name:e,type:t.type,samples:t.samples,sum:t.sum,avg:t.avg,max:t.max})),groupRows:()=>{let e=l().groups||{},t=[];return[[`request_success_by_reason`,`完成原因`],[`http_requests_by_status`,`HTTP 状态`],[`http_requests_by_handler`,`HTTP 接口`]].forEach(([n,r])=>{let i=e[n]||{},a=Object.entries(i).map(([e,t])=>e+`: `+X(t,0)).join(`、`);a&&t.push({label:r,text:a})}),(e.engines||[]).length&&t.push({label:`引擎`,text:e.engines.join(`、`)}),t},cacheConfigText:()=>{let e=l().cache_config||{};return[`block_size`,`enable_prefix_caching`,`cache_dtype`,`gpu_memory_utilization`].filter(t=>e[t]!==void 0&&e[t]!==null&&e[t]!==``).map(t=>t+`=`+e[t]).join(` · `)},procText:()=>{let e=l().process||{},t=[];return u(e.resident_memory_bytes)&&t.push(`RSS `+X(e.resident_memory_bytes/1048576,0)+` MB`),u(e.open_fds)&&t.push(`FD `+X(e.open_fds,0)+`/`+X(e.max_fds,0)),u(e.cpu_seconds_total)&&t.push(`CPU 累计 `+X(e.cpu_seconds_total,1)+` s`),t.join(` · `)},httpText:()=>{let e=l().http||{},t=[];return u(e.requests_total)&&t.push(`请求 `+X(e.requests_total,0)),u(e.request_duration_avg_s)&&t.push(`平均 `+Y(Number(e.request_duration_avg_s)*1e3)),u(e.request_duration_p95_s)&&t.push(`P95 `+Y(Number(e.request_duration_p95_s)*1e3)),t.join(` · `)}}},template:`
  <div class="flex-col" style="gap:16px">
    <div class="card card-pad">
      <div class="flex between flex-wrap" style="align-items:flex-start;gap:12px">
        <div>
          <div class="flex flex-wrap" style="gap:8px">
            <StatusBadgeInline :status="record.status" />
            <span class="badge" :class="slotBadgeClass(record.time_slot)">{{ record.time_slot || '未知时段' }}</span>
            <span class="badge badge-muted">{{ scenarioLabel(record.cache_scenario) }}<template v-if="record.cache_scenario === 'target'"> {{ record.target_hit_rate }}%</template></span>
            <span class="badge badge-muted">{{ record.stream ? '流式' : '非流式' }}</span>
            <span class="badge badge-muted">并发 {{ record.concurrency }}</span>
            <span class="badge badge-muted" v-if="record.image_count">图片 {{ record.image_count }} 张</span>
            <span class="badge badge-muted" v-if="record.trigger_source && record.trigger_source !== 'manual'">{{ triggerLabel(record.trigger_source) }}</span>
          </div>
          <div class="mt8" style="font-size:15px;font-weight:700">{{ record.target_name }}</div>
          <div class="small muted mono">{{ record.model_name }} · {{ record.created_at }}</div>
        </div>
        <div class="right small muted">
          <div>耗时 {{ fmtMs(record.duration_ms) }} · 预热 {{ record.warmup_count }} 次</div>
          <div style="margin-top:2px">输入目标 {{ record.input_tokens_target || '—' }} tokens · max_tokens {{ record.max_tokens }}</div>
          <div style="margin-top:2px">GPU 卡数 {{ record.gpu_count }}<span v-if="!record.gpu_count_confirmed">（未确认，按 1 卡计）</span></div>
        </div>
      </div>

      <div v-if="record.diagnostics && record.diagnostics.length" class="diag-list mt16">
        <div v-for="(d, i) in record.diagnostics" :key="i" class="diag-item" :class="{ warn: diagIsWarn(d) }">
          <span class="diag-ico">{{ diagIsWarn(d) ? '!' : 'i' }}</span>
          <span>{{ d }}</span>
        </div>
      </div>
    </div>

    <div class="metric-grid">
      <div class="metric-box" :class="record.success_rate === 100 ? 'highlight' : (record.success_rate > 0 ? 'warn' : 'bad')">
        <div class="metric-box-label">成功率 <MetricHelp :text="metricHelp.successRate" /></div>
        <div class="metric-box-value">{{ fmtPct(record.success_rate, 1) }}</div>
        <div class="metric-box-sub">{{ record.success_count }} / {{ record.total_count }} 成功</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">QPS <MetricHelp :text="metricHelp.qps" left /></div>
        <div class="metric-box-value">{{ fmtNum(record.qps, 2) }}</div>
        <div class="metric-box-sub">成功请求 / 正式耗时</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">平均输出吞吐 <MetricHelp :text="metricHelp.outputTps" left /></div>
        <div class="metric-box-value">{{ fmtNum(record.generation_tps, 1) }}<span class="stat-unit">tok/s</span></div>
        <div class="metric-box-sub">每卡 {{ fmtNum(record.per_gpu_gen_tps, 1) }} tok/s</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">并发 / 单轮规模 <MetricHelp :text="metricHelp.concurrency" /></div>
        <div class="metric-box-value">{{ record.concurrency }}<span class="stat-unit">并发</span></div>
        <div class="metric-box-sub">{{ fmtDuration((record.duration_ms || 0) / 1000) }} · {{ record.total_count }} 请求</div>
      </div>
    </div>

    <div class="grid g3">
      <div class="latency-col">
        <div class="flex between"><span class="latency-k" style="font-weight:700;color:var(--text)">TTFT 首 Token 延迟 <MetricHelp :text="metricHelp.ttft" /></span></div>
        <template v-if="record.stream">
          <div class="latency-row"><span class="latency-k">P50</span><span class="latency-v">{{ fmtMs(record.ttft_p50_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P95</span><span class="latency-v">{{ fmtMs(record.ttft_p95_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P99</span><span class="latency-v">{{ fmtMs(record.ttft_p99_ms) }}</span></div>
        </template>
        <div v-else class="small muted" style="padding:8px 0">非流式模式不适用</div>
      </div>
      <div class="latency-col">
        <div class="flex between"><span class="latency-k" style="font-weight:700;color:var(--text)">TPOT 每 Token 时间 <MetricHelp :text="metricHelp.tpot" left /></span></div>
        <template v-if="record.stream">
          <div class="latency-row"><span class="latency-k">P50</span><span class="latency-v">{{ fmtMs(record.tpot_p50_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P95</span><span class="latency-v">{{ fmtMs(record.tpot_p95_ms) }}</span></div>
          <div class="latency-row"><span class="latency-k">P99</span><span class="latency-v">{{ fmtMs(record.tpot_p99_ms) }}</span></div>
        </template>
        <div v-else class="small muted" style="padding:8px 0">非流式模式不适用</div>
      </div>
      <div class="latency-col">
        <div class="flex between"><span class="latency-k" style="font-weight:700;color:var(--text)">E2E 端到端延迟 <MetricHelp :text="metricHelp.e2e" left /></span></div>
        <div class="latency-row"><span class="latency-k">P50</span><span class="latency-v">{{ fmtMs(record.e2e_p50_ms) }}</span></div>
        <div class="latency-row"><span class="latency-k">P95</span><span class="latency-v">{{ fmtMs(record.e2e_p95_ms) }}</span></div>
        <div class="latency-row"><span class="latency-k">P99</span><span class="latency-v">{{ fmtMs(record.e2e_p99_ms) }}</span></div>
      </div>
    </div>

    <div class="card card-pad">
      <div class="card-header">
        <div>
          <div class="card-title">缓存命中率 <MetricHelp :text="metricHelp.hitActual" /></div>
          <div class="card-sub">理论值按共享前缀 block 对齐计算；实际值主口径为响应 usage.cached_tokens，Prometheus 指标仅交叉参考</div>
        </div>
        <div class="flex" style="gap:6px">
          <span class="badge" v-if="record.deviation_pp !== null && record.deviation_pp !== undefined" :class="hitBarColor(record.deviation_pp)">
            偏差 {{ record.deviation_pp > 0 ? '+' : '' }}{{ fmtNum(record.deviation_pp, 2) }} pp
          </span>
          <span class="badge" :class="record.actual_hit_rate === null || record.actual_hit_rate === undefined ? 'badge-muted' : 'badge-teal'">
            数据来源：{{ hitSourceLabel(record.actual_hit_rate_source) }}
          </span>
        </div>
      </div>
      <div class="hit-panel">
        <div class="hit-row">
          <div class="hit-name">理论命中率 <MetricHelp :text="metricHelp.hitTheory" left /></div>
          <div class="hit-track"><div class="hit-fill theory" :style="{ width: Math.max(0, Math.min(100, record.theoretical_hit_rate || 0)) + '%' }"></div></div>
          <div class="hit-val">{{ fmtPct(record.theoretical_hit_rate, 2) }}<span v-if="record.theoretical_hit_rate_estimated" title="含估算成分">*</span></div>
        </div>
        <div class="hit-row">
          <div class="hit-name">实际命中率 <MetricHelp :text="metricHelp.hitActual" left /></div>
          <div class="hit-track"><div class="hit-fill actual" :style="{ width: Math.max(0, Math.min(100, record.actual_hit_rate || 0)) + '%' }"></div></div>
          <div class="hit-val">{{ fmtPct(record.actual_hit_rate, 2) }}</div>
        </div>
        <div class="hit-row" v-if="record.prometheus_hit_rate !== null && record.prometheus_hit_rate !== undefined">
          <div class="hit-name">Prom 交叉参考 <MetricHelp :text="metricHelp.hitProm" left /></div>
          <div class="hit-track"><div class="hit-fill prom" :style="{ width: Math.max(0, Math.min(100, record.prometheus_hit_rate || 0)) + '%' }"></div></div>
          <div class="hit-val">{{ fmtPct(record.prometheus_hit_rate, 2) }}</div>
        </div>
        <div class="small muted" style="line-height:1.7">
          共享前缀对齐块 {{ record.block_size || 16 }} tokens / 块；实际命中按 Σcached / Σprompt 加权。
          <span v-if="record.theoretical_hit_rate_estimated">标注 * 表示含图片或 /tokenize 不可用，理论值基于实际 prompt_tokens 估算。</span>
          <span v-if="record.actual_hit_rate_source === 'prometheus'">当前实际命中率来自 Prometheus 指标口径（可能为 block 级），与理论值差异仅展示、不作异常判定。</span>
        </div>
      </div>
    </div>

    <div class="grid g4">
      <div class="metric-box">
        <div class="metric-box-label">输入 Token 总量 <MetricHelp :text="metricHelp.promptTokens" left /></div>
        <div class="metric-box-value">{{ fmtTokens(record.prompt_tokens_total) }}</div>
        <div class="metric-box-sub">每卡输入速率 {{ fmtNum(record.per_gpu_prompt_tps, 1) }} tok/s</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">输出 Token 总量 <MetricHelp :text="metricHelp.completionTokens" left /></div>
        <div class="metric-box-value">{{ fmtTokens(record.completion_tokens_total) }}</div>
        <div class="metric-box-sub">Token 来源：{{ record.token_source === 'estimated' ? '估算（无 usage）' : (record.token_source || '—') }}</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">缓存命中 Token <MetricHelp :text="metricHelp.cachedTokens" left /></div>
        <div class="metric-box-value">{{ fmtTokens(record.cached_tokens_total) }}</div>
        <div class="metric-box-sub">有效样本 {{ record.cached_tokens_samples || 0 }} 条</div>
      </div>
      <div class="metric-box">
        <div class="metric-box-label">每卡请求吞吐 <MetricHelp :text="metricHelp.perGpu" left /></div>
        <div class="metric-box-value">{{ fmtNum(record.per_gpu_rps, 3) }}</div>
        <div class="metric-box-sub">每卡生成 {{ fmtNum(record.per_gpu_gen_tps, 1) }} tok/s</div>
      </div>
    </div>

    <div class="card card-pad" v-if="record.requests && record.requests.length">
      <div class="card-header">
        <div>
          <div class="card-title">逐请求明细</div>
          <div class="card-sub">最多展示前 80 条；分位数基于全部成功且非空样本</div>
        </div>
        <span class="badge badge-muted">共 {{ record.requests.length }} 条</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>#</th><th>结果</th><th>TTFT</th><th>TPOT</th><th>TPS</th><th>E2E</th>
              <th>输入</th><th>输出</th><th>缓存</th><th>错误</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in visibleRequests()" :key="r.index">
              <td class="num">{{ r.index }}</td>
              <td><span class="badge" :class="r.success ? 'badge-success' : 'badge-danger'">{{ r.success ? '成功' : '失败' }}</span></td>
              <td class="num">{{ fmtMs(r.ttft_ms) }}</td>
              <td class="num">{{ fmtMs(r.tpot_ms) }}</td>
              <td class="num">{{ fmtNum(r.tps, 1) }}</td>
              <td class="num">{{ fmtMs(r.e2e_ms) }}</td>
              <td class="num">{{ r.prompt_tokens ?? '—' }}</td>
              <td class="num">{{ r.completion_tokens ?? '—' }}</td>
              <td class="num">{{ r.cached_tokens ?? '—' }}</td>
              <td style="max-width:220px;color:var(--danger)" class="small">{{ r.error_type ? (r.error_type + '：' + (r.error_message || '')) : '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <details class="adv mt12" v-if="firstPreview()">
        <summary>查看第一条成功响应预览</summary>
        <div class="adv-body small" style="white-space:pre-wrap;color:var(--text-2);line-height:1.7">{{ firstPreview() }}</div>
      </details>
    </div>

    <div class="card card-pad">
      <div class="card-header">
        <div>
          <div class="card-title">服务端指标快照</div>
          <div class="card-sub">请求前后各抓取一次 /metrics（2 秒超时），缺失指标显示「—」，不臆断</div>
        </div>
        <span class="badge" :class="metricsAvailable() ? 'badge-success' : 'badge-muted'">{{ metricsAvailable() ? '已采集' : '不可用' }}</span>
      </div>
      <div v-if="!metricsAvailable()" class="alert alert-info">
        <span>i</span>
        <span>{{ (record.server_metrics_before && record.server_metrics_before.reason) || '未获取到服务端指标（可能未启用 /metrics 或目标不支持）' }}</span>
      </div>
      <div v-else class="grid g4" style="gap:10px">
        <div class="tm"><div class="tm-label">运行中 / 等待请求</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('num_requests_running', 'num') }} / {{ fmtSnap('num_requests_waiting', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">KV Cache 使用率</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('kv_cache_usage_perc', 'pct') }}</div></div>
        <div class="tm"><div class="tm-label">队列平均耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_queue_time_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">Prefill 平均耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_prefill_time_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">Decode 平均耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_decode_time_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">TTFT 均值（直方图）</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('ttft_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">ITL / 每 Token 耗时</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('itl_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">E2E 延迟均值</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('e2e_latency_avg_s', 'ms') }}</div></div>
        <div class="tm"><div class="tm-label">前缀缓存 hits 增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('prefix_cache_hits_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">前缀缓存 queries 增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('prefix_cache_queries_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">成功请求增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('request_success_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">抢占次数</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('num_preemptions_total', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">输入 / 输出 Token 增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('prompt_tokens_total') ?? '—' }} / {{ snapDelta('generation_tokens_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">平均输入 / 输出 tokens</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('request_prompt_tokens_avg', 'num') }} / {{ fmtSnap('request_generation_tokens_avg', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">每调度迭代平均 tokens</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('iteration_tokens_avg', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">block_size（服务端）</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('cache_block_size', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">外部前缀缓存命中增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('external_prefix_cache_hits_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">多模态缓存命中增量</div><div class="tm-value" style="font-size:13px">{{ snapDelta('mm_cache_hits_total') ?? '—' }}</div></div>
        <div class="tm"><div class="tm-label">引擎休眠状态</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('engine_sleep_state', 'num') }}</div></div>
        <div class="tm"><div class="tm-label">HTTP 请求累计</div><div class="tm-value" style="font-size:13px">{{ fmtSnap('http_requests_total', 'num') }}</div></div>
      </div>
      <div v-if="record.server_metrics_before && record.server_metrics_before.label_matched === false" class="small muted mt8">
        指标 label 中未匹配到模型名 {{ record.model_name }}，当前展示为全部模型汇总值。
      </div>
      <details class="adv mt12" v-if="metricsAvailable() && (histRows().length || groupRows().length || familyRows().length)">
        <summary>全量指标明细（直方图分位数、分组与指标族）</summary>
        <div class="adv-body flex-col" style="gap:12px">
          <div v-if="cacheConfigText()" class="small muted">cache_config：{{ cacheConfigText() }}</div>
          <div v-if="procText()" class="small muted">进程资源：{{ procText() }}</div>
          <div v-if="httpText()" class="small muted">HTTP 接口：{{ httpText() }}（实例级）</div>
          <div v-if="groupRows().length" class="flex-col" style="gap:4px">
            <div v-for="(g, i) in groupRows()" :key="i" class="small"><b>{{ g.label }}：</b>{{ g.text }}</div>
          </div>
          <div v-if="histRows().length" class="table-wrap">
            <table class="table">
              <thead><tr><th>直方图（请求后）</th><th>均值</th><th>P50</th><th>P95</th><th>P99</th><th>样本</th></tr></thead>
              <tbody>
                <tr v-for="h in histRows()" :key="h.name">
                  <td class="mono small">{{ h.name }}</td>
                  <td class="num">{{ fmtNum(h.avg, 4) }}</td>
                  <td class="num">{{ fmtNum(h.p50, 4) }}</td>
                  <td class="num">{{ fmtNum(h.p95, 4) }}</td>
                  <td class="num">{{ fmtNum(h.p99, 4) }}</td>
                  <td class="num">{{ fmtNum(h.count, 0) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="familyRows().length" class="table-wrap" style="max-height:260px;overflow-y:auto">
            <table class="table">
              <thead><tr><th>其余指标族</th><th>类型</th><th>样本</th><th>合计</th><th>均值</th><th>最大</th></tr></thead>
              <tbody>
                <tr v-for="f in familyRows()" :key="f.name">
                  <td class="mono small">{{ f.name }}</td>
                  <td class="small">{{ f.type || '—' }}</td>
                  <td class="num">{{ fmtNum(f.samples, 0) }}</td>
                  <td class="num">{{ fmtNum(f.sum, 2) }}</td>
                  <td class="num">{{ fmtNum(f.avg, 2) }}</td>
                  <td class="num">{{ fmtNum(f.max, 2) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="small muted">以上为服务端 /metrics 原样解析结果（实例级口径，可能包含其他业务流量）；缺失项显示 —。</div>
        </div>
      </details>
    </div>
  </div>`},{ref:nu,reactive:ru,computed:iu,onMounted:au,onBeforeUnmount:ou,watch:su}=window.Vue,cu=[{key:`conservative`,label:`保守`,desc:`低并发短输入，用于连通性与基线确认`,params:{stream:!0,cache_scenario:`cold`,hit_rate:50,input_tokens:256,block_size:16,warmup_count:0,max_tokens:32,temperature:0,concurrency:1,ignore_eos:!0}},{key:`recommended`,label:`推荐`,desc:`默认基线：512 输入、热缓存、并发 4`,params:{stream:!0,cache_scenario:`hot`,hit_rate:50,input_tokens:512,block_size:16,warmup_count:1,max_tokens:64,temperature:0,concurrency:4,ignore_eos:!0}},{key:`aggressive`,label:`激进`,desc:`长输入高并发，用于观察延迟与吞吐边界`,params:{stream:!0,cache_scenario:`hot`,hit_rate:80,input_tokens:2048,block_size:16,warmup_count:3,max_tokens:128,temperature:0,concurrency:16,ignore_eos:!0}}];function lu(e){return e!=null&&e!==``&&!Number.isNaN(Number(e))}function uu(e,t=!1){if(!e)return`—`;let n=String(e);if(!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(n))return t?mn(n):pn(n);let r=new Date(n);if(Number.isNaN(r.getTime()))return`—`;let i=e=>String(e).padStart(2,`0`),a=`${i(r.getMonth()+1)}-${i(r.getDate())} ${i(r.getHours())}:${i(r.getMinutes())}`;return t?`${r.getFullYear()}-${a}`:a}var du={components:{MetricHelp:nn,DialResultPanel:tu,Modal:rn,ConfirmDialog:an,EmptyState:cn,LoadingBlock:ln,Kpi:ur,PageHead:dr,SectionHead:$,FilterBar:fr,StBadge:lr,Callout:pr},props:{query:{type:Object,default:()=>({})},embedded:{type:Boolean,default:!1}},setup(e){let t=nu(!0),n=nu(``),r=nu([]),i=nu({}),a=nu([]),o=nu(null),s=nu([]),c=nu(``),l=nu(!1),u=nu(q.lastDialResult||null),d=nu(``),f=nu(!1),p=nu(null),m=nu(``),h=nu(``),g=nu(``),_=null,v=ru({open:!1,id:``,name:``,description:``,saving:!1}),y=ru({open:!1,strategy:null,loading:!1}),b=ru({target_id:``,stream:!0,cache_scenario:`cold`,hit_rate:50,input_tokens:512,block_size:16,warmup_count:1,max_tokens:32,temperature:0,concurrency:1,ignore_eos:!0,image_id:``}),x=iu(()=>r.value.find(e=>e.id===b.target_id)||null),S=iu(()=>s.value.find(e=>e.id===c.value)||null),C=iu(()=>x.value&&x.value.max_model_len||null),w=iu(()=>C.value?Math.max(0,C.value-Number(b.max_tokens||0)):null),T=iu(()=>w.value!==null&&Number(b.input_tokens)+Number(b.max_tokens)>C.value),E=iu(()=>a.value.find(e=>e.id===b.image_id)||null);function D(e){let t=e&&e.params||{},n=t.stream===!1?`非流式`:`流式`;return(t.concurrency||1)+` 并发 · `+n+` · `+(t.cache_scenario===`target`?`指定命中 `+(t.hit_rate??0)+`%`:t.cache_scenario===`hot`?`热缓存`:`冷缓存 0%`)+` · 输入 `+(t.input_tokens||512)+` / 输出 `+(t.max_tokens||32)+` · block `+(t.block_size||16)+` · 预热 `+(t.warmup_count||0)}let O=iu(()=>D({params:M()})),k=iu(()=>{let e=h.value.trim().toLowerCase();return e?s.value.filter(t=>`${t.name||``} ${t.description||``} ${D(t)}`.toLowerCase().includes(e)):s.value});async function A(){t.value=!0,n.value=``;try{let[t,n,c,l,u]=await Promise.all([K.get(`/api/targets`),K.get(`/api/settings`),K.get(`/api/images`),K.get(`/api/system/time`),K.get(`/api/strategies`)]);if(r.value=t.items||[],i.value=n||{},a.value=c.items||[],o.value=l,s.value=u.items||[],b.block_size||=i.value.default_block_size||16,b.max_tokens=i.value.default_dial_max_tokens||32,b.concurrency=i.value.default_dial_concurrency||1,b.warmup_count=i.value.default_warmup_requests??1,b.ignore_eos=i.value.default_ignore_eos!==!1,b.block_size=i.value.default_block_size||16,e.query&&e.query.target&&r.value.some(t=>t.id===e.query.target)?b.target_id=e.query.target:!b.target_id&&r.value.length&&(b.target_id=r.value[0].id),e.query&&e.query.strategy){let t=s.value.find(t=>t.id===e.query.strategy);t&&R(t,!0)}}catch(e){n.value=Z(e)}finally{t.value=!1}}async function j(){try{let e=await K.get(`/api/strategies`);s.value=e.items||[],c.value&&!s.value.some(e=>e.id===c.value)&&(c.value=``)}catch{}}su(()=>b.target_id,()=>{d.value=``}),su(()=>b.max_tokens,()=>{T.value&&(d.value=`输入长度 + max_tokens 超过最大上下文 ${C.value}`)});function M(){let e={stream:b.stream,cache_scenario:b.cache_scenario,input_tokens:Number(b.input_tokens),block_size:Number(b.block_size),warmup_count:Number(b.warmup_count),max_tokens:Number(b.max_tokens),temperature:Number(b.temperature),concurrency:Number(b.concurrency),ignore_eos:!!b.ignore_eos};return b.cache_scenario===`target`&&(e.hit_rate=Number(b.hit_rate)),b.image_id&&(e.image_ids=[b.image_id]),e}function N(){if(Number(b.input_tokens)<1)return`输入长度必须为正整数`;if(Number(b.max_tokens)<1)return`max_tokens 必须为正整数`;if(Number(b.max_tokens)>8192)return`max_tokens 应在 1–8192 之间`;if(!(Number(b.block_size)>=1&&Number(b.block_size)<=256))return`block 大小应在 1–256 之间`;if(b.cache_scenario!==`cold`&&Number(b.input_tokens)<Number(b.block_size))return`命中率场景要求输入长度不小于 block 大小 ${b.block_size}`;if(b.cache_scenario===`target`&&!(Number(b.hit_rate)>=0&&Number(b.hit_rate)<=100))return`理论命中率应在 0–100 之间`;if(!(Number(b.warmup_count)>=0&&Number(b.warmup_count)<=20))return`预热请求数应在 0–20 之间`;if(!(Number(b.temperature)>=0&&Number(b.temperature)<=2))return`temperature 应在 0–2 之间`;let e=Number(i.value.max_dial_concurrency||50);return Number(b.concurrency)<1||Number(b.concurrency)>e?`单轮并发应在 1–${e} 之间`:T.value?`输入长度 ${b.input_tokens} + max_tokens ${b.max_tokens} 超过最大上下文 ${C.value}`:``}let P=iu(()=>{let e=u.value;if(!e)return null;let t=lu(e.success_rate)?Number(e.success_rate):null;return e.status===`success`?{tone:`ok`,text:`本轮拨测成功：${e.success_count??`—`} / ${e.total_count??`—`} 请求成功`+(lu(e.ttft_p95_ms)?`，TTFT P95 ${Y(e.ttft_p95_ms)}`:``)+(lu(e.per_gpu_gen_tps)?`，每卡吞吐 ${X(e.per_gpu_gen_tps,1)} tok/s`:``)}:e.status===`partial`?{tone:`warn`,text:`本轮拨测部分成功：成功率 ${t===null?`—`:un(t,1)}，存在失败请求，请查看下方诊断。`}:{tone:`bad`,text:`本轮拨测失败：成功率 ${t===null?`—`:un(t,1)}，请查看诊断与逐请求明细。`}}),F=iu(()=>{let e=u.value;return e?[{label:`成功率`,value:lu(e.success_rate)?X(e.success_rate,1):null,unit:`%`,tone:lu(e.success_rate)?Number(e.success_rate)>=100?`ok`:Number(e.success_rate)>0?`warn`:`bad`:``,tip:Q.successRate,sub:lu(e.success_rate)?`样本 ${e.success_count??`—`} / ${e.total_count??`—`} 请求`:`未提供`},{label:`TTFT P95`,value:e.stream&&lu(e.ttft_p95_ms)?Y(e.ttft_p95_ms):null,unit:``,tone:``,tip:Q.ttft,sub:e.stream?lu(e.ttft_p95_ms)?`P50 ${Y(e.ttft_p50_ms)} · P99 ${Y(e.ttft_p99_ms)}`:`未提供`:`不适用（非流式）`},{label:`每卡输出吞吐`,value:lu(e.per_gpu_gen_tps)?X(e.per_gpu_gen_tps,1):null,unit:`tok/s`,tone:``,tip:Q.perGpu,sub:lu(e.per_gpu_gen_tps)?`${e.gpu_count} 卡${e.gpu_count_confirmed?``:`（未确认，按 1 卡计）`}`:`未提供`},{label:`实际命中率`,value:lu(e.actual_hit_rate)?X(e.actual_hit_rate,2):null,unit:`%`,tone:``,tip:Q.hitActual,sub:lu(e.actual_hit_rate)?`来源：${tr(e.actual_hit_rate_source)}`:`未提供（目标无缓存计费字段）`}]:[]}),I=iu(()=>{let e=u.value;if(!e)return[];let t=[],n=(e,n,r)=>t.push({label:e,value:n,note:r});return n(`成功率`,lu(e.success_rate)?un(e.success_rate,1):`—`,`${e.success_count??`—`} / ${e.total_count??`—`} 请求成功`),n(`QPS`,lu(e.qps)?X(e.qps,2):`—`,`成功请求 / 正式请求耗时`),n(`TTFT P50 / P95 / P99`,e.stream?[e.ttft_p50_ms,e.ttft_p95_ms,e.ttft_p99_ms].map(e=>lu(e)?Y(e):`—`).join(` / `):`不适用（非流式）`,`首 Token 延迟，仅流式可测`),n(`TPOT P50 / P95 / P99`,e.stream?[e.tpot_p50_ms,e.tpot_p95_ms,e.tpot_p99_ms].map(e=>lu(e)?Y(e):`—`).join(` / `):`不适用（非流式）`,`每输出 Token 时间，仅流式可测`),n(`E2E P50 / P95 / P99`,[e.e2e_p50_ms,e.e2e_p95_ms,e.e2e_p99_ms].map(e=>lu(e)?Y(e):`—`).join(` / `),`端到端延迟`),n(`平均输出吞吐`,lu(e.generation_tps)?`${X(e.generation_tps,1)} tok/s`:`—`,`输出 Token 总数 / 正式耗时`),n(`每卡输出吞吐`,lu(e.per_gpu_gen_tps)?`${X(e.per_gpu_gen_tps,1)} tok/s`:`—`,`${e.gpu_count} 卡${e.gpu_count_confirmed?``:`（未确认，按 1 卡计）`}`),n(`理论命中率`,lu(e.theoretical_hit_rate)?un(e.theoretical_hit_rate,2):`—`,`block ${e.block_size||16}；${e.theoretical_hit_rate_estimated?`含估算成分`:`按共享前缀对齐计算`}`),n(`实际命中率`,lu(e.actual_hit_rate)?un(e.actual_hit_rate,2):`—`,`来源：${tr(e.actual_hit_rate_source)}`),n(`命中率偏差`,lu(e.deviation_pp)?`${e.deviation_pp>0?`+`:``}${X(e.deviation_pp,2)} pp`:`—`,`实际 − 理论；Prometheus 口径仅展示差异`),n(`输入 / 输出 Token`,`${dn(e.prompt_tokens_total)} / ${dn(e.completion_tokens_total)}`,`Token 来源：${e.token_source===`estimated`?`估算（无 usage）`:e.token_source||`—`}`),n(`缓存命中 Token`,dn(e.cached_tokens_total),`有效样本 ${e.cached_tokens_samples??0} 条`),n(`并发 / 预热`,`${e.concurrency} / ${e.warmup_count}`,`耗时 ${Y(e.duration_ms)}`),t}),L=iu(()=>{let e=u.value;if(!e)return[];let t=(e.diagnostics||[]).map(e=>({text:e,warn:/失败|百分点|高于|低于|超限|不可用|中断/.test(e)})),n=e.error_summary||{};return Object.keys(n).forEach(e=>{t.push({text:`${e}：${n[e]}`,warn:!0})}),t});function R(e,t=!1){if(!e)return;let n=e.params||{};b.stream=n.stream!==!1,b.cache_scenario=n.cache_scenario||`cold`,b.hit_rate=n.hit_rate!==void 0&&n.hit_rate!==null?n.hit_rate:50,b.input_tokens=n.input_tokens||512,b.block_size=n.block_size||16,b.warmup_count=n.warmup_count!==void 0&&n.warmup_count!==null?n.warmup_count:0,b.max_tokens=n.max_tokens||32,b.temperature=n.temperature!==void 0&&n.temperature!==null?n.temperature:0,b.concurrency=n.concurrency||1,b.ignore_eos=n.ignore_eos!==!1;let r=(n.image_ids||[])[0]||``;b.image_id=a.value.some(e=>e.id===r)?r:``,c.value=e.id,g.value=``,d.value=``,t||J(`已套用拨测策略「${e.name}」`,`success`,3e3)}return au(()=>{A(),_=setInterval(j,15e3)}),ou(()=>{_&&clearInterval(_)}),{loading:t,loadError:n,targets:r,settings:i,images:a,timeInfo:o,strategies:s,filteredStrategies:k,strategyKeyword:h,embedded:e.embedded,appliedStrategyId:c,appliedStrategy:S,running:l,result:u,formError:d,uploading:f,imageInput:p,strategyModal:v,delStrategy:y,strategyError:m,strategyModalPreview:O,PRESETS:cu,activePreset:g,form:b,selectedTarget:x,maxModelLen:C,inputMaxAllowed:w,contextExceeded:T,selectedImage:E,verdict:P,resultKpis:F,metricRows:I,diagnosticRows:L,loadAll:A,loadStrategies:j,setScenario:function(e){b.cache_scenario=e,e===`cold`&&(b.warmup_count=0),e===`hot`&&!b.warmup_count&&(b.warmup_count=1)},applyPreset:function(e){if(!e)return;let t=Number(i.value.max_dial_concurrency||50),n={...e.params};n.concurrency=Math.min(n.concurrency,t),w.value!==null&&(n.input_tokens=Math.max(1,Math.min(n.input_tokens,w.value))),Object.assign(b,n),c.value=``,g.value=e.key,d.value=``,J(`已套用「${e.label}」预设：${e.desc}`,`success`,2800)},startDial:async function(){if(d.value=b.target_id?N():`请先选择目标（若列表为空，请到「模型目标」页新增）`,!d.value){l.value=!0;try{let e=await K.post(`/api/dials`,{target_id:b.target_id,...M()});u.value=e,q.lastDialResult=e,q.dialRefresh++,e.status===`success`?J(`拨测完成：成功率 ${e.success_rate}%${e.ttft_p95_ms==null?``:`，TTFT P95 `+Number(e.ttft_p95_ms).toFixed(1)+` ms`}`):e.status===`partial`?J(`拨测部分成功，请查看诊断信息`,`warn`,5e3):J(`拨测失败，请查看诊断信息`,`error`,5e3)}catch(e){d.value=Z(e),J(d.value,`error`,5e3)}finally{l.value=!1}}},onPickImage:async function(e){let t=e.target.files&&e.target.files[0];if(t){f.value=!0;try{let e=new FormData;e.append(`file`,t);let n=await K.postForm(`/api/images`,e),r=await K.get(`/api/images`);a.value=r.items||[],b.image_id=n.id,J(`图片已上传并选用`)}catch(e){J(Z(e),`error`)}finally{f.value=!1,p.value&&(p.value.value=``)}}},applyStrategy:R,onSelectStrategy:function(e){let t=s.value.find(t=>t.id===e);t?R(t):c.value=``},openSaveStrategy:function(){m.value=``,v.id=``,v.name=S.value?S.value.name+` · 副本`:`策略 ${s.value.length+1}`,v.description=``,v.open=!0},openEditStrategy:function(e){m.value=``,v.id=e.id,v.name=e.name||``,v.description=e.description||``,v.open=!0},closeStrategyModal:function(){v.open=!1,m.value=``},submitStrategy:async function(){let e=String(v.name||``).trim();if(!e){m.value=`请填写策略名称`;return}let t={name:e,description:String(v.description||``).trim()};if(!v.id){let e=N();if(e){m.value=e;return}t.params=M()}v.saving=!0,m.value=``;try{let e;e=v.id?await K.put(`/api/strategies/`+v.id,t):await K.post(`/api/strategies`,t),await j(),!v.id&&e&&e.id&&(c.value=e.id),J(v.id?`拨测策略已更新`:`拨测策略已保存，可在「拨测计划」中关联多个模型复用`),v.open=!1}catch(e){m.value=Z(e),J(m.value,`error`,6e3)}finally{v.saving=!1}},askDeleteStrategy:function(e){y.strategy=e,y.open=!0},confirmDeleteStrategy:async function(){if(y.strategy){y.loading=!0;try{await K.del(`/api/strategies/`+y.strategy.id),J(`拨测策略已删除`),y.open=!1,await j()}catch(e){J(Z(e),`error`,6e3)}finally{y.loading=!1}}},strategySummary:D,goPlans:function(){window.location.hash=`#/dial-management?tab=plans`},applyHitPreset:function(e){b.hit_rate=e},clearStrategyKeyword:function(){h.value=``},metricHelp:Q,fmtLocal:uu,fmtMs:Y,fmtNum:X,fmtPct:un,hasNum:lu}},template:`
  <div class="fade-in">
    <div v-if="embedded" class="embedded-toolbar">
      <span class="badge" :class="timeInfo ? 'badge-teal' : 'badge-muted'">{{ timeInfo ? timeInfo.time_slot : '时段未知' }}</span>
      <button class="btn btn-primary" @click="startDial" :disabled="running || !form.target_id">
        <span v-if="running" class="spinner"></span>{{ running ? '拨测执行中…' : '开始拨测' }}
      </button>
    </div>
    <PageHead v-else title="拨测策略" desc="单轮拨测并沉淀为可复用策略；策略只保存拨测参数，不绑定具体模型。">
      <template #actions>
        <span class="badge" :class="timeInfo ? 'badge-teal' : 'badge-muted'">{{ timeInfo ? timeInfo.time_slot : '时段未知' }}</span>
        <button class="btn" @click="goPlans">前往拨测计划 →</button>
        <button class="btn btn-primary" @click="startDial" :disabled="running || !form.target_id">
          <span v-if="running" class="spinner"></span>{{ running ? '拨测执行中…' : '开始拨测' }}
        </button>
      </template>
    </PageHead>

    <Callout v-if="loadError" tone="bad" title="拨测配置加载失败">
      <div>原因：{{ loadError }}</div>
      <div>建议：确认本机平台进程仍在运行（端口 8765）后重试。</div>
      <div class="mt8"><button class="btn btn-sm" @click="loadAll">重试</button></div>
    </Callout>

    <Callout v-if="!loading && !targets.length" tone="warn" title="还没有可拨测的模型目标">
      请先到 <a href="#/targets">模型目标</a> 页新增 OpenAI 兼容模型服务（可点击「填入本机 vLLM 示例」快速开始）。
    </Callout>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="4" /></div>

    <div v-else class="dial-layout">
      <div class="card card-pad dial-form">
        <SectionHead title="拨测配置" desc="按场景、请求、缓存、并发分组；可一键套用预设或已有策略" />

        <div class="flex-col" style="gap:14px">
          <div class="form-row">
            <label>参数预设</label>
            <div class="segmented" style="width:100%">
              <button type="button" v-for="p in PRESETS" :key="p.key" :class="{ active: activePreset === p.key }" @click="applyPreset(p)">{{ p.label }}</button>
            </div>
            <span class="form-hint">{{ (PRESETS.find(p => p.key === activePreset) || { desc: '保守：低并发短输入；推荐：默认基线；激进：长输入高并发' }).desc }}</span>
          </div>

          <div class="form-row">
            <label>拨测策略</label>
            <div class="flex" style="gap:8px">
              <select class="input" :value="appliedStrategyId" @change="onSelectStrategy($event.target.value)" style="flex:1;min-width:0" aria-label="选择拨测策略">
                <option value="">不使用策略（手动配置）</option>
                <option v-for="s in strategies" :key="s.id" :value="s.id">{{ s.name }}</option>
              </select>
              <button type="button" class="btn btn-sm" @click="openSaveStrategy" title="将当前配置保存为拨测策略">保存为策略</button>
            </div>
            <span v-if="appliedStrategy" class="form-hint">已套用「{{ appliedStrategy.name }}」：{{ strategySummary(appliedStrategy) }}</span>
            <span v-else class="form-hint">选择策略可一键填充下方参数；修改后可另存为新策略</span>
          </div>

          <SectionHead title="场景" desc="目标与请求模式" />
          <div class="form-row">
            <label>目标 <span style="color:var(--danger)">*</span></label>
            <select class="input" v-model="form.target_id" aria-label="选择拨测模型目标">
              <option value="" disabled>请选择目标</option>
              <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }} · {{ t.model }}</option>
            </select>
            <span v-if="selectedTarget" class="form-hint">
              {{ selectedTarget.base_url }} · {{ selectedTarget.gpu_count }} 卡{{ selectedTarget.gpu_count_confirmed ? '' : '（未确认）' }}
              <template v-if="maxModelLen"> · 最大上下文 {{ maxModelLen }}</template>
              <template v-if="selectedTarget.capabilities && selectedTarget.capabilities.cache_usage_supported !== undefined"> · 缓存计费字段：{{ selectedTarget.capabilities.cache_usage_supported ? '支持' : '未探测到' }}</template>
            </span>
          </div>

          <div class="form-row">
            <label>请求模式</label>
            <div class="segmented">
              <button type="button" :class="{ active: form.stream }" @click="form.stream = true">流式（测 TTFT/TPOT）</button>
              <button type="button" :class="{ active: !form.stream }" @click="form.stream = false">非流式</button>
            </div>
          </div>

          <SectionHead title="请求" desc="输入长度、输出长度与采样参数" />
          <div class="form-grid">
            <div class="form-row">
              <label>输入长度（tokens） <MetricHelp :text="'目标输入 Token 数（含共享前缀与唯一后缀）；实际 prompt_tokens 以响应 usage 为准。'" left /></label>
              <input class="input" type="number" min="1" v-model.number="form.input_tokens" :max="inputMaxAllowed || undefined" aria-label="输入长度 tokens" />
              <div class="flex" style="gap:4px;margin-top:2px">
                <button type="button" v-for="v in [256,512,1024,2048]" :key="v" class="btn btn-sm btn-ghost" @click="form.input_tokens = v" style="height:24px;padding:0 6px;font-size:11px">{{ v }}</button>
              </div>
            </div>
            <div class="form-row">
              <label>max_tokens</label>
              <input class="input" type="number" min="1" max="8192" v-model.number="form.max_tokens" aria-label="最大输出 tokens" />
            </div>
            <div class="form-row">
              <label>temperature</label>
              <input class="input" type="number" min="0" max="2" step="0.1" v-model.number="form.temperature" aria-label="采样温度" />
            </div>
            <div class="form-row">
              <label>附带图片（可选，多模态拨测）</label>
              <div class="flex" style="gap:6px;flex-wrap:wrap" v-if="images.length">
                <div v-for="img in images" :key="img.id" class="image-thumb" :class="{ selected: form.image_id === img.id }"
                  @click="form.image_id = (form.image_id === img.id ? '' : img.id)" :title="img.filename">
                  <img :src="img.url" :alt="img.filename" />
                  <span v-if="form.image_id === img.id" class="thumb-x" @click.stop="form.image_id = ''">×</span>
                </div>
              </div>
              <div class="flex" style="gap:8px">
                <input ref="imageInput" type="file" accept="image/jpeg,image/png,image/webp,image/bmp" style="display:none" @change="onPickImage" aria-label="上传拨测图片" />
                <button type="button" class="btn btn-sm" @click="imageInput && imageInput.click()" :disabled="uploading">
                  <span v-if="uploading" class="spinner"></span>{{ uploading ? '上传中' : '上传图片' }}
                </button>
                <span class="small muted" v-if="selectedImage">已选用：{{ selectedImage.filename }}（{{ (selectedImage.size_bytes / 1024).toFixed(0) }} KB）</span>
                <span class="small muted" v-else-if="!images.length">仅支持 jpg/png/webp/bmp，单张 ≤ {{ settings.max_image_size_mb || 10 }}MB</span>
              </div>
            </div>
          </div>

          <SectionHead title="缓存" desc="前缀缓存场景与 block 对齐" />
          <div class="form-row">
            <label>缓存命中率场景 <MetricHelp :text="metricHelp.hitTheory" /></label>
            <div class="segmented" style="width:100%">
              <button type="button" :class="{ active: form.cache_scenario === 'cold' }" @click="setScenario('cold')" style="flex:1">冷缓存 0%</button>
              <button type="button" :class="{ active: form.cache_scenario === 'hot' }" @click="setScenario('hot')" style="flex:1">热缓存</button>
              <button type="button" :class="{ active: form.cache_scenario === 'target' }" @click="setScenario('target')" style="flex:1">指定</button>
            </div>
            <template v-if="form.cache_scenario === 'target'">
              <div class="flex" style="gap:10px;margin-top:4px">
                <input type="range" min="0" max="100" step="1" v-model.number="form.hit_rate" style="flex:1;accent-color:var(--primary)" aria-label="目标缓存命中率" />
                <div class="flex" style="gap:4px">
                  <input class="input" type="number" min="0" max="100" v-model.number="form.hit_rate" style="width:72px;height:32px" aria-label="目标缓存命中率百分比" />
                  <span class="small muted" style="align-self:center">%</span>
                </div>
              </div>
              <div class="flex flex-wrap" style="gap:5px">
                <button type="button" v-for="v in [0,25,50,80,95]" :key="v" class="btn btn-sm btn-ghost" @click="applyHitPreset(v)" style="height:26px;padding:0 8px">{{ v }}%</button>
              </div>
            </template>
            <span class="form-hint">共享前缀按 block 对齐 + 唯一后缀；实际理论值以响应 prompt_tokens 复核</span>
          </div>

          <div class="form-grid">
            <div class="form-row">
              <label>Block 大小 <MetricHelp :text="'前缀缓存 block 对齐大小（默认 16），理论命中率 = floor(P/B)*B/T'" left /></label>
              <input class="input" type="number" min="1" max="256" v-model.number="form.block_size" aria-label="缓存 block 大小" />
              <span class="form-hint">默认 {{ settings.default_block_size || 16 }}</span>
            </div>
            <div class="form-row">
              <label>预热请求数 <MetricHelp :text="metricHelp.warmup" left /></label>
              <input class="input" type="number" min="0" max="20" v-model.number="form.warmup_count" aria-label="预热请求数" />
              <span class="form-hint">冷缓存场景默认 0</span>
            </div>
          </div>

          <SectionHead title="并发" desc="单轮并发与输出控制" />
          <div class="form-grid">
            <div class="form-row">
              <label>单轮并发 <MetricHelp :text="metricHelp.concurrency" left /></label>
              <input class="input" type="number" min="1" :max="settings.max_dial_concurrency || 50" v-model.number="form.concurrency" aria-label="单轮并发数" />
              <span class="form-hint">1–{{ settings.max_dial_concurrency || 50 }}，默认 1</span>
            </div>
            <div class="form-row">
              <label>输出控制</label>
              <label class="switch">
                <input type="checkbox" v-model="form.ignore_eos" /><span class="switch-track"></span>
                忽略 EOS（按 max_tokens 完整输出）
              </label>
            </div>
          </div>

          <Callout v-if="maxModelLen" :tone="contextExceeded ? 'bad' : 'info'" :title="contextExceeded ? '超出最大上下文' : '上下文占用'">
            最大上下文 {{ maxModelLen }}；当前输入 {{ form.input_tokens }} + max_tokens {{ form.max_tokens }} = {{ Number(form.input_tokens) + Number(form.max_tokens) }}。允许输入上限 {{ inputMaxAllowed }}。
          </Callout>

          <Callout v-if="formError" tone="bad" title="无法开始拨测">{{ formError }}</Callout>

          <button class="btn btn-primary btn-lg w100" @click="startDial" :disabled="running || !form.target_id">
            <span v-if="running" class="spinner"></span>{{ running ? '拨测执行中…' : '开始拨测' }}
          </button>
          <div class="flex" style="gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-sm" style="flex:1" @click="openSaveStrategy">保存当前配置为策略</button>
            <button type="button" class="btn btn-sm btn-ghost" @click="goPlans">前往拨测计划 →</button>
          </div>
          <span class="form-hint">保存策略只记录上方拨测参数（不含模型目标）；在「拨测计划」中选择策略并关联多个模型，按生效时段自动调度。</span>
        </div>
      </div>

      <div class="dial-result">
        <template v-if="result">
          <div class="card card-pad">
            <SectionHead title="本轮结论" :desc="result.target_name + ' · ' + result.model_name + ' · ' + fmtLocal(result.created_at, true)">
              <template #actions>
                <StBadge :status="result.status" />
                <button class="btn btn-sm btn-primary" @click="openSaveStrategy">保存为策略</button>
              </template>
            </SectionHead>
            <Callout :tone="verdict.tone === 'ok' ? 'info' : verdict.tone">{{ verdict.text }}</Callout>
            <div class="kpi-grid mt12">
              <Kpi v-for="k in resultKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :tone="k.tone" :tip="k.tip" :sub="k.sub" />
            </div>
            <div class="flex flex-wrap mt12" style="gap:6px">
              <span class="badge badge-muted">{{ result.stream ? '流式' : '非流式' }}</span>
              <span class="badge badge-muted">并发 {{ result.concurrency }}</span>
              <span class="badge badge-muted">预热 {{ result.warmup_count }}</span>
              <span class="badge badge-muted">{{ result.time_slot || '未知时段' }}</span>
              <span class="badge badge-muted" v-if="result.image_count">图片 {{ result.image_count }} 张</span>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="指标表" desc="缺失指标显示「—」并标注未提供，不等于 0" />
            <div class="table-wrap">
              <table class="table dense">
                <thead><tr><th>指标</th><th class="num">数值</th><th>口径与样本</th></tr></thead>
                <tbody>
                  <tr v-for="row in metricRows" :key="row.label">
                    <td class="cell-strong">{{ row.label }}</td>
                    <td class="num mono">{{ row.value }}</td>
                    <td class="small muted">{{ row.note }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="诊断" desc="平台根据本轮样本与服务端快照给出的解释" />
            <EmptyState v-if="!diagnosticRows.length" title="本轮没有诊断提示" desc="指标均在正常范围内，或目标未返回可诊断信息。" />
            <div v-else class="diag-list">
              <div v-for="(d, i) in diagnosticRows" :key="i" class="diag-item" :class="{ warn: d.warn }">
                <span class="diag-ico">{{ d.warn ? '!' : 'i' }}</span>
                <span>{{ d.text }}</span>
              </div>
            </div>
          </div>

          <details class="adv">
            <summary>完整明细（逐请求、服务端指标快照与命中率面板）</summary>
            <div class="adv-body">
              <DialResultPanel :record="result" />
            </div>
          </details>
        </template>

        <div v-else class="card result-placeholder">
          <div class="ph-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>
          </div>
          <h3>准备开始第一轮拨测</h3>
          <p>在左侧选择目标与场景。建议先用「保守」预设测基线，再用「推荐」预设验证前缀缓存命中率与 TTFT 改善；拨测完成后可一键保存为拨测策略。</p>
          <div class="section-steps mt20">
            <div class="step">
              <div class="step-num">1</div>
              <div class="step-title">选择目标</div>
              <div class="step-desc">确认模型名、最大上下文与 GPU 卡数快照正确</div>
            </div>
            <div class="step">
              <div class="step-num">2</div>
              <div class="step-title">设置场景</div>
              <div class="step-desc">输入长度 512、block 16、预热 1 次，可验证理论/实际命中率</div>
            </div>
            <div class="step">
              <div class="step-num">3</div>
              <div class="step-title">保存策略</div>
              <div class="step-desc">将参数组合保存为策略，在拨测计划中关联多个模型定时执行</div>
            </div>
          </div>
          <Callout tone="info" title="口径说明">TTFT/TPOT 仅流式可测；非流式仅统计 E2E 与输出吞吐。实际命中率主口径为响应 usage.cached_tokens，Prometheus 指标仅作交叉参考。</Callout>
          <div class="card card-pad mt16">
            <SectionHead title="当前配置摘要" desc="随左侧表单实时更新，便于启动前复核" />
            <div class="kv-list summary-list">
              <div class="kv"><span class="kv-k">目标</span><span class="kv-v truncate" :title="selectedTarget ? selectedTarget.name : ''">{{ selectedTarget ? selectedTarget.name : '未选择' }}</span></div>
              <div class="kv"><span class="kv-k">输出模式</span><span class="kv-v">{{ form.stream ? '流式' : '非流式' }}</span></div>
              <div class="kv"><span class="kv-k">输入 / 输出</span><span class="kv-v mono">{{ form.input_tokens }} / {{ form.max_tokens }} tokens</span></div>
              <div class="kv"><span class="kv-k">缓存场景</span><span class="kv-v">{{ form.cache_scenario === 'cold' ? '冷缓存' : (form.cache_scenario === 'hot' ? '热缓存' : ('指定 ' + form.hit_rate + '%')) }}</span></div>
              <div class="kv"><span class="kv-k">并发 / 预热</span><span class="kv-v mono">{{ form.concurrency }} / {{ form.warmup_count }}</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="card card-pad mt16">
      <SectionHead title="拨测策略库" desc="策略只保存拨测参数，不绑定具体模型；在「拨测计划」中选择策略并关联多个模型，即可统一按固定间隔与生效时段调度">
        <template #actions>
          <button class="btn btn-sm" @click="loadStrategies">刷新</button>
          <button class="btn btn-sm btn-primary" @click="openSaveStrategy">保存当前配置为策略</button>
        </template>
      </SectionHead>

      <FilterBar>
        <span class="filter-label">搜索</span>
        <input class="input filter-grow" v-model="strategyKeyword" placeholder="搜索策略名称、说明或参数摘要" />
        <button class="btn btn-sm btn-ghost" @click="clearStrategyKeyword" :disabled="!strategyKeyword">清空</button>
        <span class="small muted">共 {{ filteredStrategies.length }} / {{ strategies.length }} 个策略</span>
      </FilterBar>

      <EmptyState v-if="!strategies.length" title="还没有拨测策略" desc="完成一次拨测后点击「保存为策略」，或直接保存左侧当前配置；策略可在「拨测计划」中关联多个模型复用。" />
      <EmptyState v-else-if="!filteredStrategies.length" title="没有匹配的策略" desc="可调整搜索关键词后重试。">
        <button class="btn" @click="clearStrategyKeyword">清空搜索</button>
      </EmptyState>
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr><th>策略名称</th><th>参数摘要</th><th class="num">更新时间</th><th></th></tr>
          </thead>
          <tbody>
            <tr v-for="s in filteredStrategies" :key="s.id" :class="{ selected: s.id === appliedStrategyId }">
              <td>
                <div class="cell-strong">{{ s.name }}</div>
                <div class="small muted" v-if="s.description">{{ s.description }}</div>
              </td>
              <td class="small">{{ strategySummary(s) }}</td>
              <td class="num nowrap small mono">{{ fmtLocal(s.updated_at) }}</td>
              <td>
                <div class="flex" style="gap:4px;justify-content:flex-end;flex-wrap:wrap">
                  <button class="btn btn-sm btn-ghost" @click="applyStrategy(s)">套用</button>
                  <button class="btn btn-sm btn-ghost" @click="openEditStrategy(s)">编辑</button>
                  <button class="btn btn-sm btn-ghost" @click="askDeleteStrategy(s)">删除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <Modal v-if="strategyModal.open" :title="strategyModal.id ? '编辑拨测策略' : '保存为拨测策略'"
      :subtitle="strategyModal.id ? '更新策略名称与说明，参数保持不变' : '保存当前拨测参数；策略不绑定具体模型'" @close="closeStrategyModal">
      <div class="flex-col" style="gap:14px">
        <div class="form-row">
          <label>策略名称 <span style="color:var(--danger)">*</span></label>
          <input class="input" v-model="strategyModal.name" maxlength="80" placeholder="例如：512 输入 · 冷缓存 · 并发 1" @keyup.enter="submitStrategy" />
        </div>
        <div class="form-row">
          <label>说明（可选）</label>
          <input class="input" v-model="strategyModal.description" maxlength="500" placeholder="用途、场景备注等" />
        </div>
        <Callout v-if="!strategyModal.id" tone="info" title="将保存当前配置">{{ strategyModalPreview }}</Callout>
        <Callout v-if="strategyError" tone="bad" title="无法保存策略">{{ strategyError }}</Callout>
      </div>
      <template #footer>
        <button class="btn" @click="closeStrategyModal" :disabled="strategyModal.saving">取消</button>
        <button class="btn btn-primary" @click="submitStrategy" :disabled="strategyModal.saving">
          <span v-if="strategyModal.saving" class="spinner"></span>{{ strategyModal.id ? '保存修改' : '保存策略' }}
        </button>
      </template>
    </Modal>

    <ConfirmDialog v-if="delStrategy.open" title="删除拨测策略" danger :loading="delStrategy.loading" confirm-text="确认删除"
      :message="delStrategy.strategy ? ('确定删除策略「' + delStrategy.strategy.name + '」吗？若仍有拨测计划引用该策略，删除会被阻止。') : ''"
      @cancel="delStrategy.open = false" @confirm="confirmDeleteStrategy" />
  </div>`},fu={class:`fade-in`},pu={key:0,class:`embedded-toolbar`},mu={key:2,class:`card card-pad`},hu={key:3},gu={class:`kpi-grid mb8`},_u={class:`card card-pad`},ed={key:1,class:`table-wrap`},td={class:`table plans-table`,"aria-label":`拨测计划列表`},nd=[`title`],rd=[`title`],id={class:`small`,style:{"font-weight":`600`}},ad={class:`chips`},od=[`title`],sd=[`title`],cd={key:0,class:`small`,style:{color:`var(--st-bad)`}},ld={class:`small mono nowrap`},ud={key:0,class:`chips`},dd={key:1,class:`small muted`},fd={key:2,class:`small`,style:{color:`var(--st-warn)`}},pd={class:`flex`,style:{gap:`5px`,"flex-wrap":`wrap`}},md={class:`small mono nowrap`},hd={key:0,class:`muted`},gd={key:1,class:`muted small nowrap`},_d=[`title`],ef={key:3,class:`small muted mono`},tf={class:`actions-col`},nf={class:`flex`,style:{gap:`4px`,"justify-content":`flex-end`,"flex-wrap":`nowrap`}},rf={class:`adv target-more plan-more`},af={class:`adv-body flex flex-wrap`,style:{gap:`6px`}},of={class:`flex-col`,style:{gap:`14px`}},sf={class:`form-grid`},cf={class:`form-row`},lf={class:`flex`,style:{gap:`8px`}},uf={key:0,class:`form-hint`},df={key:1,class:`form-hint`},ff={class:`form-row`},pf={class:`form-grid`},mf={class:`form-row`},hf={class:`form-row`},gf={class:`flex flex-wrap`,style:{gap:`6px`}},_f={class:`form-hint`},ep={class:`form-row`},tp={class:`small muted`,style:{"font-weight":`400`}},np={class:`target-picker`},rp={class:`target-picker-toolbar`},ip={key:0,class:`chips`,style:{padding:`0 2px`}},ap={key:1,class:`small muted`,style:{padding:`6px 2px`}},op={key:2,class:`target-picker-list`},sp={class:`target-option-main`},cp={class:`target-option-name`},lp={class:`target-option-sub`},up={key:0},dp={key:1},fp={key:2},pp={key:0,class:`meta mb12`},mp={class:`flex between flex-wrap mb12`,style:{gap:`10px`}},hp={class:`small muted`},gp={key:1},_p={key:4,class:`table-wrap`},em={class:`table dense`},tm={class:`small nowrap`},nm={class:`small mono nowrap`},rm={class:`small mono nowrap`},im={class:`small mono nowrap`},am={class:`small`,style:{"max-width":`240px`,"white-space":`normal`}},om={class:`num small`},sm={key:1,class:`muted small`},cm={class:`small mono`},lm=f({__name:`CalendarPlans`,props:{query:{},embedded:{type:Boolean}},setup(e){let t=e,n=[`工作时段`,`非工作时段`,`节假日`,`特殊工作日`],r=L(()=>!!t.embedded),i={running:{label:`运行中`,tone:`running`,kpi:``},success:{label:`成功`,tone:`success`,kpi:`ok`},partial:{label:`部分成功`,tone:`partial`,kpi:`warn`},failed:{label:`失败`,tone:`failed`,kpi:`bad`},skipped:{label:`已跳过`,tone:`skipped`,kpi:``},missed:{label:`已错过`,tone:`missed`,kpi:`warn`},cancelled:{label:`已取消`,tone:`cancelled`,kpi:``},paused:{label:`已暂停`,tone:`offline`,kpi:``},resumed:{label:`已恢复`,tone:`running`,kpi:``}};function a(e){let t=i[e];return t?t.label:e||`—`}function s(e){let t=i[e];return t?t.tone:`unknown`}function f(e){return String(e).padStart(2,`0`)}let g=T(!0),_=T(``),v=T(!1),y=T(``),O=T([]),A=T([]),j=T([]),N=T(``),P=T(``),R=u({open:!1,id:``,saving:!1}),B=u({open:!1,plan:null,items:[],total:0,loading:!1,error:``,slot:``}),V=u({open:!1,plan:null,loading:!1}),H=u({strategy_id:``,name:``,interval_sec:60,target_ids:[],active_slots:[]}),ee=null,te=L(()=>A.value.map(e=>({label:e.name,value:e.id}))),ne=[{label:`全部时段`,value:``},...n.map(e=>({label:e,value:e}))];function re(e){e&&(y.value=e.time_slot||``)}async function ie(){try{let e=await K.get(`/api/targets`);O.value=e.items||[]}catch{}}async function U(){try{let e=await K.get(`/api/strategies`);A.value=e.items||[]}catch{}}async function W(){try{let e=await K.get(`/api/plans`);j.value=e.items||[],_.value=``,e&&e.time&&re(e.time)}catch(e){_.value=Z(e)}}async function G(){try{let e=await K.get(`/api/plans`);j.value=e.items||[],e&&e.time&&re(e.time)}catch{}}async function se(){v.value=!0;try{await W()}finally{v.value=!1}}function ce(e){let t=O.value.find(t=>t.id===e);return t?t.name:`已删除目标`}let le=L(()=>A.value.find(e=>e.id===H.strategy_id)||null),ue=L(()=>{let e=String(P.value||``).trim().toLowerCase();return e?O.value.filter(t=>String(t.name||``).toLowerCase().includes(e)||String(t.model||``).toLowerCase().includes(e)||String(t.base_url||``).toLowerCase().includes(e)):O.value}),de=L(()=>H.target_ids.map(e=>O.value.find(t=>t.id===e)||{id:e,name:`已删除目标 `+String(e).slice(0,6),model:``,missing:!0}));function fe(){ue.value.forEach(e=>{H.target_ids.includes(e.id)||H.target_ids.push(e.id)})}function pe(){H.target_ids=[]}let me=L(()=>{if(!H.target_ids.length)return[];let e=new Set(H.target_ids);return j.value.filter(e=>e.enabled&&e.id!==R.id).map(t=>({plan:t,overlap:(t.target_ids||(t.target_id?[t.target_id]:[])).filter(t=>e.has(t))})).filter(e=>e.overlap.length)}),he=L(()=>me.value.map(e=>{let t=e.overlap.map(e=>ce(e)).join(`、`),n=e.plan.name||String(e.plan.id||``).slice(0,8);return`模型「`+t+`」已在启用计划「`+n+`」内`}).join(`；`)),ge=L(()=>j.value.map(e=>{let t=e.targets&&e.targets.length?e.targets:(e.target_ids||[]).map(e=>({id:e,name:ce(e)})),n=e.active_slots||[],r=y.value;return{id:e.id,name:e.name,displayName:e.name||`计划 `+String(e.id||``).slice(0,8),strategyName:e.strategy_name||e.strategy&&e.strategy.name||`—`,concurrency:e.concurrency||1,targets:t,targetsPreview:t.slice(0,3),targetCount:t.length,moreCount:Math.max(0,t.length-3),allTargetNames:t.map(e=>e.name).join(`、`),missingTargets:t.filter(e=>e.missing).map(e=>e.name),scheduleText:`每 `+(e.interval_sec||0)+` 秒`,slots:n,enabled:!!e.enabled,running:!!e.running,stateLabel:e.enabled?`启用中`:`已暂停`,stateTone:e.enabled?`ok`:`offline`,nextRaw:e.next_run_at||``,nextText:e.next_run_at?pn(e.next_run_at):`—`,lastStatus:e.last_status||``,lastLabel:e.last_status?a(e.last_status):`—`,lastTone:e.last_status?s(e.last_status):`unknown`,lastKpiTone:e.last_status?function(e){let t=i[e];return t?t.kpi:``}(e.last_status):``,lastError:e.last_error||``,lastRunAt:e.last_run_at||``,runCount:e.run_count||0,missedCount:e.missed_count||0,skippedCount:e.skipped_count||0,outOfSlot:!!n.length&&!!r&&!n.includes(r),currentSlot:r}})),_e=L(()=>{let e=new Map,t=[];return ge.value.filter(e=>e.enabled).forEach(n=>{n.targets.forEach(r=>{e.has(r.id)?t.push({targetId:r.id,targetName:r.name,a:e.get(r.id),b:n.displayName}):e.set(r.id,n.displayName)})}),t}),et=L(()=>{let e=ge.value,t=e.filter(e=>e.enabled),n=new Set;e.forEach(e=>e.targets.forEach(e=>n.add(e.id)));let r=t.filter(e=>e.nextRaw).sort((e,t)=>String(e.nextRaw).localeCompare(String(t.nextRaw))),i=r.length?r[0]:null,a=e.filter(e=>e.lastRunAt).sort((e,t)=>String(t.lastRunAt).localeCompare(String(e.lastRunAt)))[0]||null;return[{label:`计划总数`,value:e.length,unit:`个`,sub:`启用 `+t.length+` · 暂停 `+(e.length-t.length),tone:``,tip:`当前已保存的拨测计划数量；启用中的计划才会参与调度。`},{label:`关联模型数`,value:n.size,unit:`个`,sub:`共 `+O.value.length+` 个模型目标`,tone:``,tip:`所有计划关联的模型目标去重后的数量；同一模型最多出现在一个启用计划内。`},{label:`最近下次执行`,value:i?i.nextText:null,unit:``,sub:i?i.displayName:`未提供（没有启用中的计划）`,tone:``,tip:`所有启用计划中最早的下次执行时间，按本机本地时间显示。`},{label:`最近一次结果`,value:a?a.lastLabel:null,unit:``,sub:a?a.displayName+` · `+pn(a.lastRunAt):`未提供（暂无执行记录）`,tone:a?a.lastKpiTone:``,tip:`按最近一次实际执行时间排序的计划结果；失败标红、部分成功与错过标黄。`}]}),q=L(()=>{var e;let t=Number(H.interval_sec);if(!(t>=5))return`间隔需 ≥ 5 秒`;let n=`预计下次执行：约 `+((e=new Date(Date.now()+t*1e3)).getFullYear()+`-`)+f(e.getMonth()+1)+`-`+f(e.getDate())+` `+f(e.getHours())+`:`+f(e.getMinutes())+`:`+f(e.getSeconds())+`（每 `+t+` 秒）`;if(H.active_slots.length){let e=y.value;if(n+=`；仅在 `+H.active_slots.join(`、`)+` 生效`,e){let t=H.active_slots.includes(e);n+=`（当前「`+e+`」`+(t?`在生效时段内`:`不在生效时段，将自动跳过`)+`）`}}else n+=`；全部时段生效`;return n});function tt(){R.open=!1,N.value=``}function nt(){R.id=``,R.open=!0,N.value=``,P.value=``,Object.assign(H,{strategy_id:A.value.length?A.value[0].id:``,name:``,interval_sec:60,target_ids:[],active_slots:[]})}async function rt(){if(N.value=A.value.length?H.strategy_id?H.target_ids.length?me.value.length?`模型目标冲突：`+he.value:Number(H.interval_sec)>=5?``:`周期间隔最小为 5 秒`:`请至少关联一个模型目标`:`请选择拨测策略`:`还没有拨测策略，请先到「拨测策略」页保存策略`,N.value)J(N.value,`warn`,5e3);else{R.saving=!0;try{let e={strategy_id:H.strategy_id,target_ids:H.target_ids.slice(),interval_sec:Number(H.interval_sec),active_slots:H.active_slots.slice(),mode:`interval`};H.name&&(e.name=H.name),R.id?await K.put(`/api/plans/`+R.id,e):await K.post(`/api/plans`,e),J(R.id?`计划已更新并重新计算下次执行`:`计划已创建并开始调度`),R.open=!1,await W()}catch(e){N.value=Z(e),J(N.value,`error`,6e3)}finally{R.saving=!1}}}async function it(e){try{e.enabled?(await K.post(`/api/plans/`+e.id+`/pause`,{}),J(`计划已暂停`)):(await K.post(`/api/plans/`+e.id+`/resume`,{}),J(`计划已恢复`)),await W()}catch(e){J(Z(e),`error`,5e3)}}async function at(e){try{await K.post(`/api/plans/`+e.id+`/run-now`,{}),J(`已触发一次执行`),await W()}catch(e){J(Z(e),`error`,5e3)}}async function ot(){if(V.plan){V.loading=!0;try{await K.del(`/api/plans/`+V.plan.id),J(`计划已删除`),V.open=!1,await W()}catch(e){J(Z(e),`error`,5e3)}finally{V.loading=!1}}}async function st(e){B.open=!0,B.plan=e,B.items=[],B.total=0,B.slot=``,B.error=``,await ct()}async function ct(){if(B.plan){B.loading=!0,B.error=``;try{let e=await K.get(`/api/plans/`+B.plan.id+`/runs?limit=100`);B.items=e.items||[],B.total=e.total||0}catch(e){B.items=[],B.total=0,B.error=Z(e)}finally{B.loading=!1}}}function lt(){B.open=!1,B.plan=null,B.items=[],B.error=``}let ut=L(()=>{let e=B.items;return B.slot&&(e=e.filter(e=>e.time_slot===B.slot)),e.map(e=>({id:e.id||e.scheduled_at+`-`+e.status,targetName:e.target_name||ce(e.target_id),status:e.status,statusLabel:a(e.status),statusTone:s(e.status),scheduledAt:e.scheduled_at,startedAt:e.started_at,finishedAt:e.finished_at,reason:e.reason||``,concurrency:e.concurrency||1,timeSlot:e.time_slot||``,dialRecordId:e.dial_record_id||``}))});function dt(){window.location.hash=`#/dial`}return c(async()=>{try{await Promise.all([ie(),U(),W()])}finally{g.value=!1}ee=setInterval(G,2e4)}),S(()=>{ee&&clearInterval(ee)}),(e,t)=>(x(),m(`div`,fu,[r.value?(x(),m(`div`,pu,[l(w(D),{loading:v.value,disabled:v.value,onClick:se},{default:d(()=>[...t[7]||=[o(`刷新`,-1)]]),_:1},8,[`loading`,`disabled`]),l(w(D),{type:`primary`,onClick:nt},{default:d(()=>[...t[8]||=[o(`新建计划`,-1)]]),_:1})])):(x(),I(w(dr),{key:1,title:`拨测计划`,desc:`配置拨测策略的定时计划：一个计划选择一个策略并关联多个模型目标，可限定生效时段；支持暂停恢复、错过不补、重启接续。时间均为本机本地时间。`},{actions:d(()=>[l(w(D),{loading:v.value,disabled:v.value,onClick:se},{default:d(()=>[...t[9]||=[o(`刷新`,-1)]]),_:1},8,[`loading`,`disabled`]),l(w(D),{type:`primary`,onClick:nt},{default:d(()=>[...t[10]||=[o(`新建计划`,-1)]]),_:1})]),_:1})),g.value?(x(),m(`div`,mu,[l(w(ln),{rows:4})])):(x(),m(`div`,hu,[k(`div`,gu,[(x(!0),m(h,null,C(et.value,e=>(x(),I(w(ur),oe({key:e.label},{ref_for:!0},e),null,16))),128))]),t[20]||=k(`div`,{class:`small muted mb16`},`口径：统计基于当前已保存的计划；「—」表示暂无对应数据，不等于 0。`,-1),_.value?(x(),I(w(pr),{key:0,tone:`bad`,title:`计划列表加载失败`,class:`mb16`},{default:d(()=>[k(`div`,null,b(_.value),1),t[12]||=k(`div`,{class:`mt8`},`建议：确认本机服务仍在运行后重试；若持续失败请刷新页面。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:W},{default:d(()=>[...t[11]||=[o(`重试`,-1)]]),_:1})]),_:1})):p(``,!0),_e.value.length?(x(),I(w(pr),{key:1,tone:`warn`,title:`检测到模型冲突`,class:`mb16`},{default:d(()=>[(x(!0),m(h,null,C(_e.value,e=>(x(),m(`div`,{key:e.targetId+e.a+e.b},`模型「`+b(e.targetName)+`」同时出现在启用计划「`+b(e.a)+`」与「`+b(e.b)+`」中；同一模型最多属于一个启用计划，请暂停其中一个。`,1))),128))]),_:1})):p(``,!0),k(`div`,_u,[l(w($),{title:`计划列表`,desc:`突出下次执行时间、生效时段、关联模型数与最近状态；跳过与失败原因就地展示`}),!ge.value.length&&!_.value?(x(),I(w(cn),{key:0,title:`还没有拨测计划`,desc:`新建计划后，系统会按固定间隔对关联的多个模型执行拨测策略并记录结果。`},{default:d(()=>[l(w(D),{type:`primary`,onClick:nt},{default:d(()=>[...t[13]||=[o(`新建计划`,-1)]]),_:1})]),_:1})):ge.value.length?(x(),m(`div`,ed,[k(`table`,td,[t[19]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`计划 / 策略`),k(`th`,null,`关联模型`),k(`th`,null,`调度`),k(`th`,null,`生效时段`),k(`th`,null,`状态`),k(`th`,null,`下次执行`),k(`th`,null,`最近状态`),k(`th`,{class:`actions-col`})])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(ge.value,e=>(x(),m(`tr`,{key:e.id},[k(`td`,null,[k(`div`,{class:`cell-strong truncate`,title:e.displayName},b(e.displayName),9,nd),k(`div`,{class:`small muted meta truncate`,title:e.strategyName+` · 并发 `+e.concurrency},b(e.strategyName)+` · 并发 `+b(e.concurrency),9,rd)]),k(`td`,null,[k(`div`,id,b(e.targetCount)+` 个模型`,1),k(`div`,ad,[(x(!0),m(h,null,C(e.targetsPreview,e=>(x(),m(`span`,{key:e.id,class:`badge badge-muted truncate`,title:e.name,style:{"font-weight":`500`,"max-width":`100%`}},b(e.name),9,od))),128)),e.moreCount?(x(),m(`span`,{key:0,class:`badge badge-info`,title:e.allTargetNames},`+`+b(e.moreCount),9,sd)):p(``,!0)]),e.missingTargets.length?(x(),m(`div`,cd,`已删除目标：`+b(e.missingTargets.join(`、`)),1)):p(``,!0)]),k(`td`,ld,b(e.scheduleText),1),k(`td`,null,[e.slots.length?(x(),m(`div`,ud,[(x(!0),m(h,null,C(e.slots,e=>(x(),m(`span`,{key:e,class:`badge badge-teal`,style:{"font-weight":`500`}},b(e),1))),128))])):(x(),m(`span`,dd,`全部时段`)),e.enabled&&e.outOfSlot?(x(),m(`div`,fd,`当前「`+b(e.currentSlot)+`」不在生效时段，本轮将跳过`,1)):p(``,!0)]),k(`td`,null,[k(`div`,pd,[l(w(lr),{status:e.stateTone,label:e.stateLabel},null,8,[`status`,`label`]),e.running?(x(),I(w(lr),{key:0,status:`running`,label:`运行中`})):p(``,!0)])]),k(`td`,md,[o(b(e.nextText),1),e.nextRaw?p(``,!0):(x(),m(`span`,hd,` 未提供`))]),k(`td`,null,[e.lastStatus?(x(),I(w(lr),{key:0,status:e.lastTone,label:e.lastLabel},null,8,[`status`,`label`])):(x(),m(`span`,gd,`— 未提供`)),e.lastError?(x(),m(`div`,{key:2,class:`small truncate`,title:e.lastError,style:{color:`var(--st-warn)`,"max-width":`220px`}},`原因：`+b(e.lastError),9,_d)):p(``,!0),e.lastRunAt?(x(),m(`div`,ef,`上次执行 `+b(w(pn)(e.lastRunAt)),1)):p(``,!0)]),k(`td`,tf,[k(`div`,nf,[l(w(D),{size:`small`,quaternary:``,onClick:t=>it(e)},{default:d(()=>[o(b(e.enabled?`暂停`:`恢复`),1)]),_:2},1032,[`onClick`]),l(w(D),{size:`small`,quaternary:``,disabled:e.running,onClick:t=>at(e)},{default:d(()=>[...t[14]||=[o(`立即执行`,-1)]]),_:1},8,[`disabled`,`onClick`]),k(`details`,rf,[t[18]||=k(`summary`,null,`更多`,-1),k(`div`,af,[l(w(D),{size:`small`,onClick:t=>st(e),title:`查看执行历史与运行统计`},{default:d(()=>[...t[15]||=[o(`历史`,-1)]]),_:1},8,[`onClick`]),l(w(D),{size:`small`,onClick:t=>function(e){let t=j.value.find(t=>t.id===e.id)||e;R.id=t.id,R.open=!0,N.value=``,P.value=``,Object.assign(H,{strategy_id:t.strategy_id||t.strategy&&t.strategy.id||``,name:t.name||``,interval_sec:t.interval_sec||60,target_ids:(t.target_ids||(t.target_id?[t.target_id]:[])).slice(),active_slots:(t.active_slots||[]).slice()})}(e)},{default:d(()=>[...t[16]||=[o(`编辑`,-1)]]),_:1},8,[`onClick`]),l(w(D),{size:`small`,type:`error`,onClick:t=>function(e){V.open=!0,V.plan=e}(e)},{default:d(()=>[...t[17]||=[o(`删除`,-1)]]),_:1},8,[`onClick`])])])])])]))),128))])])])):p(``,!0)])])),R.open?(x(),I(w(rn),{key:4,title:R.id?`编辑拨测计划`:`新建拨测计划`,subtitle:R.id?`保存后立即按新配置重新计算下次执行时间`:`选择拨测策略、关联多个模型目标并限定生效时段`,size:`modal-wide`,onClose:tt},{footer:d(()=>[l(w(D),{disabled:R.saving,onClick:tt},{default:d(()=>[...t[37]||=[o(`取消`,-1)]]),_:1},8,[`disabled`]),l(w(D),{type:`primary`,loading:R.saving,onClick:rt},{default:d(()=>[o(b(R.id?`保存修改`:`创建计划`),1)]),_:1},8,[`loading`])]),default:d(()=>[k(`div`,of,[A.value.length?p(``,!0):(x(),I(w(pr),{key:0,tone:`warn`,title:`还没有拨测策略`},{default:d(()=>[t[22]||=k(`div`,null,`请先到「拨测策略」页完成一次拨测并保存策略，再回来创建计划。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:dt},{default:d(()=>[...t[21]||=[o(`前往拨测策略 →`,-1)]]),_:1})]),_:1})),k(`div`,sf,[k(`div`,cf,[t[24]||=k(`label`,null,[o(`拨测策略 `),k(`span`,{style:{color:`var(--danger)`}},`*`)],-1),k(`div`,lf,[l(w(M),{style:{flex:`1`,"min-width":`0`},value:H.strategy_id,"onUpdate:value":t[0]||=e=>H.strategy_id=e,options:te.value,placeholder:`请选择拨测策略`},null,8,[`value`,`options`]),l(w(D),{size:`small`,onClick:dt,title:`前往拨测策略页管理`},{default:d(()=>[...t[23]||=[o(`管理策略`,-1)]]),_:1})]),le.value?(x(),m(`span`,uf,b(function(e){let t=e&&e.params||{},n=t.stream===!1?`非流式`:`流式`;return(t.concurrency||1)+` 并发 · `+n+` · `+(t.cache_scenario===`target`?`指定命中 `+(t.hit_rate??0)+`%`:t.cache_scenario===`hot`?`热缓存`:`冷缓存 0%`)+` · 输入 `+(t.input_tokens||512)+` / 输出 `+(t.max_tokens||32)+` · block `+(t.block_size||16)+` · 预热 `+(t.warmup_count||0)}(le.value)),1)):(x(),m(`span`,df,`策略只包含拨测参数，不绑定具体模型`))]),k(`div`,ff,[t[25]||=k(`label`,null,`计划名称`,-1),l(w(ae),{value:H.name,"onUpdate:value":t[1]||=e=>H.name=e,maxlength:`80`,placeholder:`留空则按「模型名 + 策略」自动命名`},null,8,[`value`])])]),k(`div`,pf,[k(`div`,mf,[t[26]||=k(`label`,null,`执行间隔（秒，≥5）`,-1),l(w(F),{value:H.interval_sec,"onUpdate:value":t[2]||=e=>H.interval_sec=e,min:5},null,8,[`value`]),t[27]||=k(`span`,{class:`form-hint`},`按上一轮结束时刻 + 间隔触发；单轮内按关联模型依次执行`,-1)]),k(`div`,hf,[t[29]||=k(`label`,null,`生效时段`,-1),k(`div`,gf,[(x(),m(h,null,C(n,e=>l(w(D),{key:e,size:`small`,type:H.active_slots.includes(e)?`primary`:`default`,onClick:t=>function(e){let t=H.active_slots.indexOf(e);t>=0?H.active_slots.splice(t,1):H.active_slots.push(e)}(e)},{default:d(()=>[o(b(e),1)]),_:2},1032,[`type`,`onClick`])),64)),H.active_slots.length?(x(),I(w(D),{key:0,size:`small`,quaternary:``,onClick:t[3]||=e=>H.active_slots=[]},{default:d(()=>[...t[28]||=[o(`清空（全部时段）`,-1)]]),_:1})):p(``,!0)]),k(`span`,_f,`不选择任意时段 = 全部时段生效；当前「`+b(y.value||`—`)+`」，不在生效时段时本轮旁路跳过并记录最近状态`,1)])]),k(`div`,ep,[k(`label`,null,[t[30]||=o(`关联模型目标 `,-1),t[31]||=k(`span`,{style:{color:`var(--danger)`}},`*`,-1),t[32]||=o(` `,-1),k(`span`,tp,`已选 `+b(H.target_ids.length)+` / 共 `+b(O.value.length)+` 个`,1)]),k(`div`,np,[k(`div`,rp,[l(w(ae),{value:P.value,"onUpdate:value":t[4]||=e=>P.value=e,placeholder:`搜索模型名称 / 模型名 / 地址`,style:{flex:`1`,"min-width":`160px`}},null,8,[`value`]),l(w(D),{size:`small`,onClick:fe},{default:d(()=>[...t[33]||=[o(`全选当前列表`,-1)]]),_:1}),l(w(D),{size:`small`,quaternary:``,onClick:pe},{default:d(()=>[...t[34]||=[o(`清空已选`,-1)]]),_:1})]),de.value.length?(x(),m(`div`,ip,[(x(!0),m(h,null,C(de.value,e=>(x(),m(`span`,{key:e.id,class:E([`badge`,e.missing?`badge-danger`:`badge-info`])},[o(b(e.name)+` `,1),l(w(D),{size:`tiny`,text:``,class:`chip-x`,onClick:t=>function(e){let t=H.target_ids.indexOf(e);t>=0?H.target_ids.splice(t,1):H.target_ids.push(e)}(e.id),title:`移除`},{default:d(()=>[...t[35]||=[o(`×`,-1)]]),_:1},8,[`onClick`])],2))),128))])):p(``,!0),ue.value.length?(x(),m(`div`,op,[(x(!0),m(h,null,C(ue.value,e=>(x(),m(`label`,{key:e.id,class:E([`target-option`,{selected:H.target_ids.includes(e.id)}])},[l(w(z),{checked:H.target_ids.includes(e.id),"onUpdate:checked":t=>function(e,t){let n=H.target_ids.indexOf(e);t&&n<0&&H.target_ids.push(e),!t&&n>=0&&H.target_ids.splice(n,1)}(e.id,t)},null,8,[`checked`,`onUpdate:checked`]),k(`span`,sp,[k(`span`,cp,b(e.name),1),k(`span`,lp,b(e.model)+` · `+b(e.base_url),1)])],2))),128))])):(x(),m(`div`,ap,`没有匹配的模型目标`))]),t[36]||=k(`span`,{class:`form-hint`},`一个计划可关联多个模型，调度时按选择顺序逐个执行；同一模型最多出现在一个启用中的计划内`,-1)]),l(w(pr),{tone:me.value.length||N.value?`bad`:`info`,title:me.value.length?`模型目标冲突`:N.value?`无法保存`:``},{default:d(()=>[me.value.length?(x(),m(`span`,up,b(he.value)+`，请先暂停冲突计划或移除对应模型。`,1)):N.value?(x(),m(`span`,dp,b(N.value),1)):(x(),m(`span`,fp,b(q.value),1))]),_:1},8,[`tone`,`title`])])]),_:1},8,[`title`,`subtitle`])):p(``,!0),B.open?(x(),I(w(mr),{key:5,title:`计划执行历史`,size:`wide`,subtitle:B.plan?B.plan.displayName+` · `+B.plan.strategyName+` · `+B.plan.targetCount+` 个模型`:``,onClose:lt},{footer:d(()=>[l(w(D),{type:`primary`,onClick:lt},{default:d(()=>[...t[41]||=[o(`关闭`,-1)]]),_:1})]),default:d(()=>[B.plan?(x(),m(`div`,pp,`运行 `+b(B.plan.runCount)+` · 错过 `+b(B.plan.missedCount)+` · 跳过 `+b(B.plan.skippedCount),1)):p(``,!0),k(`div`,mp,[k(`div`,hp,`共 `+b(B.total)+` 条，展示最近 100 条`,1),l(w(M),{style:{width:`150px`},value:B.slot,"onUpdate:value":t[5]||=e=>B.slot=e,options:ne},null,8,[`value`])]),B.loading?(x(),m(`div`,gp,[l(w(ln),{rows:4})])):B.error?(x(),I(w(pr),{key:2,tone:`bad`,title:`执行历史加载失败`},{default:d(()=>[k(`div`,null,b(B.error),1),t[39]||=k(`div`,{class:`mt8`},`建议：确认计划仍然存在后重试。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:ct},{default:d(()=>[...t[38]||=[o(`重试`,-1)]]),_:1})]),_:1})):ut.value.length?(x(),m(`div`,_p,[k(`table`,em,[t[40]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`目标`),k(`th`,null,`状态`),k(`th`,null,`计划时间`),k(`th`,null,`实际开始`),k(`th`,null,`结束`),k(`th`,null,`原因`),k(`th`,{class:`num`},`并发`),k(`th`,null,`时间标签`),k(`th`,null,`拨测记录`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(ut.value,e=>(x(),m(`tr`,{key:e.id},[k(`td`,tm,b(e.targetName),1),k(`td`,null,[l(w(lr),{status:e.statusTone,label:e.statusLabel},null,8,[`status`,`label`])]),k(`td`,nm,b(w(pn)(e.scheduledAt)),1),k(`td`,rm,b(e.startedAt?w(pn)(e.startedAt):`— 未提供`),1),k(`td`,im,b(e.finishedAt?w(pn)(e.finishedAt):`— 未提供`),1),k(`td`,am,b(e.reason||`—`),1),k(`td`,om,b(e.concurrency),1),k(`td`,null,[e.timeSlot?(x(),m(`span`,{key:0,class:E([`badge`,w(gn)(e.timeSlot)])},b(e.timeSlot),3)):(x(),m(`span`,sm,`—`))]),k(`td`,cm,b(e.dialRecordId?e.dialRecordId.slice(0,10):`—`),1)]))),128))])])])):(x(),I(w(cn),{key:3,title:`暂无执行记录`,desc:`计划启用并到达执行时间后，这里会记录每一轮的状态与原因。`}))]),_:1},8,[`subtitle`])):p(``,!0),V.open?(x(),I(w(an),{key:6,title:`删除拨测计划`,danger:``,loading:V.loading,"confirm-text":`确认删除`,message:V.plan?`确定删除计划「`+(V.plan.name||V.plan.id.slice(0,8))+`」吗？删除后不再调度，历史执行记录会保留。`:``,onCancel:t[6]||=e=>V.open=!1,onConfirm:ot},null,8,[`loading`,`message`])):p(``,!0)]))}}),um={class:`fade-in dial-management`},dm={class:`page-tabs-bar`},fm={class:`segmented page-tabs`,role:`tablist`,"aria-label":`拨测任务页签`},pm=[`aria-selected`],mm=[`aria-selected`],hm=f({__name:`DialManagement`,props:{query:{}},setup(e){let t=e,n=T(t.query&&t.query.tab===`plans`?`plans`:`strategies`);function r(e){n.value=e;let r=new URLSearchParams;r.set(`tab`,e),t.query&&t.query.focus&&r.set(`focus`,t.query.focus),window.history.replaceState(null,``,`#/dial-management?`+r.toString())}function i(e){window.location.hash=e}return(t,a)=>(x(),m(`div`,um,[l(w(dr),{title:`拨测任务`,desc:`管理拨测策略与定时计划，按生效时段自动执行；拨测设置与告警同属拨测模块。`},{actions:d(()=>[l(w(D),{size:`small`,quaternary:``,onClick:a[0]||=e=>i(`#/dial-alerts`)},{default:d(()=>[...a[4]||=[o(`拨测告警`,-1)]]),_:1}),l(w(D),{size:`small`,quaternary:``,onClick:a[1]||=e=>i(`#/dial-settings`)},{default:d(()=>[...a[5]||=[o(`拨测设置`,-1)]]),_:1})]),_:1}),k(`div`,dm,[k(`div`,fm,[k(`button`,{type:`button`,role:`tab`,"aria-selected":n.value===`strategies`,class:E({active:n.value===`strategies`}),onClick:a[2]||=e=>r(`strategies`)},`拨测策略`,10,pm),k(`button`,{type:`button`,role:`tab`,"aria-selected":n.value===`plans`,class:E({active:n.value===`plans`}),onClick:a[3]||=e=>r(`plans`)},`拨测计划`,10,mm)])]),n.value===`strategies`?(x(),I(w(du),{key:0,embedded:``,query:e.query},null,8,[`query`])):(x(),I(lm,{key:1,embedded:``,query:e.query},null,8,[`query`]))]))}}),gm={class:`fade-in calendar-page`},_m=[`disabled`],eh={key:0,class:`spinner`},th={key:0,class:`card card-pad`},nh={key:1,class:`grid cal-split mb16`},rh={class:`card card-pad`},ih={class:`flex between flex-wrap`,style:{gap:`12px`,padding:`12px 14px`,"border-radius":`13px`,background:`var(--surface-soft)`,border:`1px solid var(--border-soft)`}},ah={class:`flex`,style:{gap:`9px`,"margin-top":`3px`,"align-items":`baseline`}},oh={style:{"font-size":`26px`,"font-weight":`600`,"letter-spacing":`-.5px`}},sh={style:{"text-align":`right`}},ch={class:`mono small muted`},lh={class:`small`,style:{"margin-top":`4px`}},uh={class:`mono`,style:{"font-weight":`600`,color:`var(--primary-600)`}},dh={class:`flex between mt16 mb8`},fh={class:`card-title`,style:{"font-size":`14px`}},ph={key:0,class:`small muted`},mh={key:1,class:`small muted`},hh={key:2,class:`grid`,style:{"grid-template-columns":`repeat(7,minmax(0,1fr))`,gap:`6px`}},gh={key:0,class:`cal-day-blank`},_h=[`onClick`],eg={class:`flex between`,style:{gap:`4px`}},tg={class:`cal-day-slot muted`,style:{"font-size":`10.5px`,"line-height":`1.35`}},ng={class:`flex-col`,style:{gap:`16px`}},rg={class:`card card-pad`},ig={key:0,class:`kv-list`,style:{"grid-template-columns":`1fr`}},ag={class:`kv`},og={class:`kv-v mono`},sg={class:`kv`},cg={class:`kv-v`},lg={class:`kv`},ug={class:`kv-v`},dg={class:`kv`},fg={class:`kv-v`},pg={class:`kv`},mg={class:`kv-v mono`},hg={class:`card card-pad`},gg={key:1,class:`flex-col`,tabindex:`0`,role:`region`,"aria-label":`未来 14 天时段`,style:{gap:`6px`,"max-height":`300px`,"overflow-y":`auto`}},_g={class:`small mono`},e_={class:`muted`},t_={class:`flex-col`,style:{gap:`14px`}},n_={class:`segmented`,style:{width:`100%`}},r_=[`disabled`],i_=[`disabled`],a_={key:0,class:`spinner`},o_=f({__name:`Calendar`,setup(e){let t=[`周一`,`周二`,`周三`,`周四`,`周五`,`周六`,`周日`],n={normal:`默认规则`,holiday:`节假日`,special_workday:`特殊工作日`};function r(e){return String(e).padStart(2,`0`)}let i=T(!0),a=T(!1),s=T(``),f=T(null),v=T([]),y=T(null),D=T(0),O=T(0),A=T(``),j=T(``),M=T(0),N=T(!1),P=u({open:!1,date:``,day_type:`normal`,slot:``,loading:!1}),F=null;async function R(){try{let e=await K.get(`/api/calendar`);f.value=e||null,v.value=e&&e.upcoming||[],s.value=``;let t=e&&e.now||{};M.value=Number(t.next_switch_in_sec)||0;let n=String(t.now||``).slice(0,10);n&&(A.value=n),!D.value&&n&&(D.value=Number(n.slice(0,4)),O.value=Number(n.slice(5,7)))}catch(e){s.value=Z(e)}}async function z(){if(D.value&&O.value)try{let e=await K.get(`/api/calendar?year=`+D.value+`&month=`+O.value);y.value=e||null}catch(e){J(Z(e),`error`)}}async function B(){await R(),await z()}async function V(){a.value=!0;try{await B()}finally{a.value=!1}}function H(e){let t=D.value,n=O.value+e;n<1&&(n=12,--t),n>12&&(n=1,t+=1),D.value=t,O.value=n,z()}function ee(){A.value&&(D.value=Number(A.value.slice(0,4)),O.value=Number(A.value.slice(5,7)),z())}let te=L(()=>{let e=y.value;if(!e||!e.days||!e.days.length)return[];let t=Number(e.days[0].weekday)||0,n=[];for(let e=0;e<t;e++)n.push({key:`blank-`+e,blank:!0});return e.days.forEach(e=>{n.push({key:e.date,blank:!1,date:e.date,day:e.day,weekday:e.weekday,is_weekend:!!e.is_weekend,day_type:e.day_type,time_slot:e.time_slot})}),n}),ne=L(()=>!D.value||!O.value?`—`:D.value+` 年 `+O.value+` 月`);function re(e){return e.day_type===`holiday`?`节假日`:e.day_type===`special_workday`?`特殊工作日`:e.is_weekend?`周末`:``}async function ie(){P.loading=!0;try{await K.post(`/api/calendar/day`,{date:P.date,day_type:P.day_type}),J(P.day_type===`normal`?`已恢复该日期的默认规则`:`已将 `+P.date+` 设为`+n[P.day_type]),P.open=!1,await B()}catch(e){J(Z(e),`error`,5e3)}finally{P.loading=!1}}let ae=L(()=>{let e=Math.max(0,Math.floor(M.value));return r(Math.floor(e/3600))+`:`+r(Math.floor(e%3600/60))+`:`+r(e%60)});function U(){var e;j.value=(e=new Date).getFullYear()+`-`+r(e.getMonth()+1)+`-`+r(e.getDate())+` `+r(e.getHours())+`:`+r(e.getMinutes())+`:`+r(e.getSeconds()),M.value>0&&--M.value,M.value<=0&&!N.value&&(N.value=!0,R().then(()=>{N.value=!1}).catch(()=>{N.value=!1}))}function W(){window.location.hash=`#/settings`}return c(async()=>{try{await B()}finally{i.value=!1}U(),F=setInterval(U,1e3)}),S(()=>{F&&clearInterval(F)}),(e,n)=>(x(),m(`div`,gm,[l(w(dr),{title:`时间日历`,desc:`维护节假日与调休，查看工作时段、下次切换与未来 14 天时间标签；供拨测计划、健康监测与历史记录统一使用。`},{actions:d(()=>[k(`button`,{class:`btn`,onClick:V,disabled:a.value},[a.value?(x(),m(`span`,eh)):p(``,!0),n[7]||=o(`刷新`,-1)],8,_m)]),_:1}),i.value?(x(),m(`div`,th,[l(w(ln),{rows:4})])):(x(),m(`div`,nh,[k(`div`,rh,[l(w($),{title:`月度日历`,desc:`点击日期可设置当天类型，用于时间标签与计划执行记录归类`},{title:d(()=>[n[8]||=k(`span`,null,`月度日历`,-1),l(w(nn),{text:`本地时间判定优先级：节假日 → 特殊工作日（调休）→ 工作日+工作时段 → 非工作时段。点击任意日期可单独设置为节假日或特殊工作日。`})]),actions:d(()=>[k(`button`,{class:`btn btn-sm`,onClick:n[0]||=e=>H(-1)},`‹ 上一月`),k(`button`,{class:`btn btn-sm`,onClick:ee},`本月`),k(`button`,{class:`btn btn-sm`,onClick:n[1]||=e=>H(1)},`下一月 ›`)]),_:1}),s.value?(x(),I(w(pr),{key:0,tone:`bad`,title:`时间信息加载失败`,class:`mb12`},{default:d(()=>[k(`div`,null,b(s.value),1),n[9]||=k(`div`,{class:`mt8`},`建议：确认本机服务仍在运行后重试。`,-1),k(`button`,{class:`btn btn-sm mt8`,onClick:B},`重试`)]),_:1})):p(``,!0),k(`div`,ih,[k(`div`,null,[n[10]||=k(`div`,{class:`small muted`},`当前时间标签`,-1),k(`div`,ah,[k(`span`,oh,b(f.value?f.value.now.time_slot:`—`),1),k(`span`,{class:E([`badge`,f.value?w(gn)(f.value.now.time_slot):`badge-muted`])},b(f.value&&f.value.now.next_switch_label?f.value.now.next_switch_label:`时段切换`),3)])]),k(`div`,sh,[k(`div`,ch,b(j.value),1),k(`div`,lh,[n[11]||=o(` 下次切换倒计时 `,-1),k(`span`,uh,b(ae.value),1)])])]),k(`div`,dh,[k(`div`,fh,b(ne.value),1),y.value?(x(),m(`span`,ph,`工作时段 `+b(y.value.work_start)+`–`+b(y.value.work_end),1)):p(``,!0)]),te.value.length?(x(),m(`div`,hh,[(x(),m(h,null,C(t,(e,t)=>k(`div`,{key:`wd-`+t,class:`small muted`,style:{"text-align":`center`,padding:`3px 0`}},b(e),1)),64)),(x(!0),m(h,null,C(te.value,e=>(x(),m(h,{key:e.key},[e.blank?(x(),m(`div`,gh)):(x(),m(`div`,{key:1,class:`cal-day`,style:_(function(e){let t=`var(--surface)`;e.day_type===`holiday`?t=`var(--warning-bg)`:e.day_type===`special_workday`?t=`var(--accent-soft)`:e.is_weekend&&(t=`var(--surface-soft)`);let n=e.date===A.value;return{borderRadius:`10px`,border:`1px solid `+(n?`var(--primary)`:`var(--border-soft)`),background:t,padding:`6px 7px`,cursor:`pointer`,display:`flex`,flexDirection:`column`,gap:`4px`,boxShadow:n?`var(--ring)`:`none`}}(e)),onClick:t=>function(e){P.open=!0,P.date=e.date,P.day_type=e.day_type||`normal`,P.slot=e.time_slot||``}(e)},[k(`div`,eg,[k(`span`,{class:`mono small`,style:_(e.date===A.value?`font-weight:600;color:var(--primary-600)`:``)},b(e.day),5),re(e)?(x(),m(`span`,{key:0,class:E([`badge cal-day-type`,e.day_type===`holiday`?`badge-warning`:e.day_type===`special_workday`?`badge-purple`:`badge-muted`])},b(re(e)),3)):p(``,!0)]),k(`div`,tg,b(e.time_slot),1)],12,_h))],64))),128))])):(x(),m(`div`,mh,`日历加载中或当月无数据`)),n[12]||=g(`<div class="flex flex-wrap" style="gap:12px;margin-top:12px;"><span class="small muted"><span class="badge badge-warning" style="height:16px;">节假日</span> 全天不计工作时段</span><span class="small muted"><span class="badge badge-purple" style="height:16px;">特殊工作日</span> 按工作日规则</span><span class="small muted"><span class="badge badge-muted" style="height:16px;">周末</span> 默认非工作时段</span></div>`,1)]),k(`div`,ng,[k(`div`,rg,[l(w($),{title:`工作时段与工作日`,desc:`只读展示，需修改请前往设置页`},{actions:d(()=>[k(`button`,{class:`btn btn-sm btn-ghost`,onClick:W},`去设置 →`)]),_:1}),f.value?(x(),m(`div`,ig,[k(`div`,ag,[n[13]||=k(`span`,{class:`kv-k`},`工作时段`,-1),k(`span`,og,b(f.value.now.work_start)+`–`+b(f.value.now.work_end),1)]),k(`div`,sg,[n[14]||=k(`span`,{class:`kv-k`},`工作日`,-1),k(`span`,cg,[(x(!0),m(h,null,C(f.value.now.workdays,(e,n)=>(x(),m(h,{key:`work-`+n},[o(b(t[e])+b(n===f.value.now.workdays.length-1?``:`、`),1)],64))),128))])]),k(`div`,lg,[n[15]||=k(`span`,{class:`kv-k`},`节假日`,-1),k(`span`,ug,b(f.value.now.holidays&&f.value.now.holidays.length?f.value.now.holidays.join(`、`):`未设置`),1)]),k(`div`,dg,[n[16]||=k(`span`,{class:`kv-k`},`特殊工作日`,-1),k(`span`,fg,b(f.value.now.special_workdays&&f.value.now.special_workdays.length?f.value.now.special_workdays.join(`、`):`未设置`),1)]),k(`div`,pg,[n[17]||=k(`span`,{class:`kv-k`},`下次切换`,-1),k(`span`,mg,b(f.value.now.next_switch_at?w(mn)(f.value.now.next_switch_at):`—`),1)])])):(x(),I(w(cn),{key:1,title:`暂无时间配置`,desc:`请前往设置页配置工作时段与工作日。`})),l(w(pr),{tone:`info`,class:`mt12`},{default:d(()=>[...n[18]||=[o(`工作时段与工作日由「设置」页统一维护，本页仅维护单日节假日与调休。`,-1)]]),_:1})]),k(`div`,hg,[l(w($),{title:`未来时段`,desc:`未来 14 天的时间标签`}),v.value.length?(x(),m(`div`,gg,[(x(!0),m(h,null,C(v.value,e=>(x(),m(`div`,{key:e.date,class:`flex between`,style:{padding:`5px 0`,"border-bottom":`1px dashed #eef2f7`}},[k(`span`,_g,[o(b(e.date)+` `,1),k(`span`,e_,b(t[e.weekday]),1)]),k(`span`,{class:E([`badge`,w(gn)(e.time_slot)])},b(e.time_slot),3)]))),128))])):(x(),I(w(cn),{key:0,title:`暂无数据`,desc:`时间标签由本机日历规则计算，稍后会自动刷新。`}))])])])),P.open?(x(),I(w(rn),{key:2,title:`设置日期类型`,subtitle:P.date+(P.slot?` · `+P.slot:``),onClose:n[6]||=e=>P.open=!1},{footer:d(()=>[k(`button`,{class:`btn`,onClick:n[5]||=e=>P.open=!1,disabled:P.loading},`取消`,8,r_),k(`button`,{class:`btn btn-primary`,onClick:ie,disabled:P.loading},[P.loading?(x(),m(`span`,a_)):p(``,!0),n[20]||=o(`保存 `,-1)],8,i_)]),default:d(()=>[k(`div`,t_,[k(`div`,n_,[k(`button`,{type:`button`,style:{flex:`1`},class:E({active:P.day_type===`normal`}),onClick:n[2]||=e=>P.day_type=`normal`},`默认规则`,2),k(`button`,{type:`button`,style:{flex:`1`},class:E({active:P.day_type===`holiday`}),onClick:n[3]||=e=>P.day_type=`holiday`},`节假日`,2),k(`button`,{type:`button`,style:{flex:`1`},class:E({active:P.day_type===`special_workday`}),onClick:n[4]||=e=>P.day_type=`special_workday`},`特殊工作日`,2)]),l(w(pr),{tone:`info`},{default:d(()=>[...n[19]||=[o(`节假日全天按「节假日」标签，不计入工作时段；特殊工作日（调休）按工作日规则判定；选择「默认规则」将清除该日期的自定义设置。`,-1)]]),_:1})])]),_:1},8,[`subtitle`])):p(``,!0)]))}}),{ref:s_,reactive:c_,computed:l_,onMounted:u_,onBeforeUnmount:d_,watch:f_}=window.Vue,p_={connection:`连接失败`,timeout:`请求超时`,parse:`响应解析失败`,too_large:`响应超过大小上限`,context_length:`上下文长度超限`,http_401:`鉴权失败（401）`,http_403:`无权限（403）`,http_404:`接口或模型不存在（404）`,http_429:`限流（429）`,http_4xx:`请求错误（4xx）`,http_5xx:`服务端错误（5xx）`,http_error:`HTTP 错误`,unknown:`未知错误`};function m_(e){return p_[e]||e||`未知错误`}function h_(e,t){return e==null||e===``||isNaN(Number(e))?null:Number(t===void 0?e:Number(e).toFixed(t))}var g_={components:{ConfirmDialog:an,ChartBox:sn,MetricHelp:nn,EmptyState:cn,LoadingBlock:ln,StBadge:lr,Kpi:ur,PageHead:dr,SectionHead:$,Callout:pr},props:{query:{type:Object,default:()=>({})}},setup(e){let t=s_(!0),n=s_([]),r=s_({}),i=s_([]),a=s_([]),o=s_(null),s=s_(`single`),c=s_(`idle`),l=s_(!1),u=s_(``),d=c_({target_id:``,name:``,limit_mode:`duration`,concurrency:8,duration_sec:30,total_requests:200,qps_limit:0,ramp_up_sec:0,stream:!0,input_tokens:512,max_tokens:64,temperature:0,cache_scenario:`cold`,hit_rate:0,block_size:16,warmup_count:0,ignore_eos:!0,timeout_sec:0,image_ids:[],image_mode:`cycle`,dataset_text:``,dataset_mode:`cycle`,breaker_enabled:!0,breaker_window:5,breaker_success:90,breaker_error:20,breaker_conn:5}),f=c_({concurrency_text:`1,4,8`,input_text:`512`,output_text:`64`,hit_text:`0`,duration_sec:30,repeats:1,cooldown_sec:2,fail_strategy:`continue`}),p=c_({loading:!1,error:``,count:0,estimate:null,specs:[],removed:[]}),m=s_(null),h=s_(null),g=s_(null),_=s_(``),v=s_(`single`),y=s_(!1),b=s_(!1),x=s_(``),S=s_(``),C=c_({open:!1,kind:``,title:``,message:``,loading:!1,danger:!1}),w=l_(()=>n.value.find(e=>e.id===d.target_id)||null),T=l_(()=>w.value&&w.value.max_model_len||null),E=l_(()=>T.value?Math.max(0,T.value-Number(d.max_tokens||0)):null),D=l_(()=>E.value!==null&&Number(d.input_tokens)+Number(d.max_tokens)>T.value),O=l_(()=>Number(r.value.max_stress_concurrency||200)),k=l_(()=>p.specs.filter(e=>p.removed.indexOf(e.label)<0)),A=l_(()=>V(d.dataset_text).length),j=l_(()=>{if(v.value!==`group`)return m.value;let e=h.value;return!e||!e.children?null:e.children.find(t=>t.id===e.current_child_id)||e.children.find(e=>e.status===`running`)||null}),M=l_(()=>{if(c.value===`finished`&&g.value&&g.value.timeseries)return g.value.timeseries.slice(-300);let e=j.value;return(e&&e.buckets?e.buckets:[]).slice(-180)}),N=l_(()=>{if(v.value===`group`){let e=h.value||{};return{name:`任务组 · 共 `+(e.total||0)+` 个子任务`,target:e.target_name||``,finished:e.finished||0,total:e.total||0,progress:e.progress_pct,currentLabel:F.value}}let e=m.value||{};return{name:e.name||`压测任务`,target:e.target_name||``,finished:0,total:0,progress:e.progress_pct,currentLabel:``}}),P=l_(()=>v.value!==`group`||!h.value||!h.value.children?[]:h.value.children),F=l_(()=>{let e=h.value;if(!e||!e.children)return``;let t=e.children.find(t=>t.id===e.current_child_id);return t?t.name||`并发 ${t.concurrency}`:``}),I=l_(()=>{let e=j.value;return!e||!e.circuit_breaker||!e.circuit_breaker.triggered?null:e.circuit_breaker}),L=l_(()=>{let e=j.value;return!e||!Number(e.attempts||0)||e.sample_sufficient!==!1}),R=l_(()=>Number(r.value.stress_min_sample||30));async function z(){t.value=!0,S.value=``;try{let[t,c,l,u,p]=await Promise.all([K.get(`/api/targets`),K.get(`/api/settings`),K.get(`/api/images`),K.get(`/api/templates`),K.get(`/api/system/time`)]);n.value=t.items||[],r.value=c||{},i.value=l.items||[],a.value=u.items||[],o.value=p,d.block_size=Number(r.value.default_block_size||16),d.max_tokens=Number(r.value.default_dial_max_tokens||64),d.concurrency=Math.min(8,O.value),d.duration_sec=Number(r.value.stress_default_duration_sec||30),f.duration_sec=d.duration_sec,d.warmup_count=Number(r.value.default_warmup_requests??0),d.ignore_eos=r.value.default_ignore_eos!==!1,e.query&&e.query.target&&n.value.some(t=>t.id===e.query.target)?d.target_id=e.query.target:!d.target_id&&n.value.length&&(d.target_id=n.value[0].id),await rt(),s.value===`group`&&ie()}catch(e){S.value=Z(e),J(Z(e),`error`)}finally{t.value=!1}}async function B(){try{let e=await K.get(`/api/images`);i.value=e.items||[]}catch{}}function V(e){return String(e||``).split(/\r?\n/).map(e=>e.trim()).filter(e=>e.length>0)}function H(e){return String(e||``).split(/[,，\s]+/).map(e=>e.trim()).filter(e=>e.length>0).map(e=>Number(e)).filter(e=>!isNaN(e))}function ee(){return{enabled:!!d.breaker_enabled,window_sec:Number(d.breaker_window)||5,success_rate_threshold:Number(d.breaker_success)||90,error_ratio_threshold:Number(d.breaker_error)||20,consecutive_connection_failures:Number(d.breaker_conn)||5}}function te(){let e=d.limit_mode===`duration`,t={target_id:d.target_id,concurrency:Number(d.concurrency),duration_sec:e?Number(d.duration_sec):86400,total_requests:e?0:Number(d.total_requests),qps_limit:Number(d.qps_limit)||0,ramp_up_sec:Number(d.ramp_up_sec)||0,stream:!!d.stream,input_tokens:Number(d.input_tokens),max_tokens:Number(d.max_tokens),temperature:Number(d.temperature)||0,cache_scenario:d.cache_scenario,block_size:Number(d.block_size),warmup_count:Number(d.warmup_count),ignore_eos:!!d.ignore_eos,timeout_sec:Number(d.timeout_sec)||0,image_ids:d.image_ids.slice(),image_mode:d.image_mode,dataset:V(d.dataset_text),dataset_mode:d.dataset_mode,circuit_breaker:ee()};return d.cache_scenario===`target`&&(t.hit_rate=Number(d.hit_rate)),d.name&&(t.name=d.name),t}function ne(){let e={target_id:d.target_id,matrix:{concurrency:H(f.concurrency_text),input_tokens:H(f.input_text),max_tokens:H(f.output_text),hit_rates:H(f.hit_text),duration_sec:Number(f.duration_sec),repeats:Number(f.repeats)},cooldown_sec:Number(f.cooldown_sec)||0,fail_strategy:f.fail_strategy,stream:!!d.stream,temperature:Number(d.temperature)||0,input_tokens:512,max_tokens:32,cache_scenario:`cold`,block_size:Number(d.block_size),warmup_count:Number(d.warmup_count),ignore_eos:!!d.ignore_eos,qps_limit:Number(d.qps_limit)||0,ramp_up_sec:Number(d.ramp_up_sec)||0,timeout_sec:Number(d.timeout_sec)||0,image_ids:d.image_ids.slice(),image_mode:d.image_mode,dataset:V(d.dataset_text),dataset_mode:d.dataset_mode,circuit_breaker:ee()};return d.name&&(e.name=d.name),e}let re=null;function ie(){re&&clearTimeout(re),re=setTimeout(ae,320)}async function ae(){if(s.value===`group`&&d.target_id){p.loading=!0,p.error=``;try{let e=await K.post(`/api/stress/groups/preview`,ne());p.specs=e.specs||[],p.count=e.count||0,p.estimate=e.estimate||null,p.removed=p.removed.filter(e=>p.specs.some(t=>t.label===e))}catch(e){p.error=Z(e),p.specs=[],p.count=0,p.estimate=null}finally{p.loading=!1}}}async function U(){try{se(await K.post(`/api/stress/tasks`,te())),J(`压测任务已启动`)}catch(e){u.value=Z(e),J(u.value,`error`,5e3)}}async function W(){try{let e=await K.post(`/api/stress/groups`,ne());ce(e),J(`任务组已启动，共 ${e.total||p.count} 个子任务`)}catch(e){u.value=Z(e),J(u.value,`error`,5e3)}}async function G(){try{await K.post(`/api/stress/tasks/${_.value}/cancel`,{}),J(`已发送停止指令，等待任务收尾`,`warn`,4200)}catch(e){J(Z(e),`error`)}}async function oe(){let e=g.value?g.value.id:_.value;if(e)try{let t=await K.post(`/api/stress/tasks/${e}/rerun`,{});t&&t.total!==void 0?ce(t):se(t),J(`已按原配置重新启动`)}catch(e){J(Z(e),`error`,5e3)}}function se(e){_.value=e.id||``,v.value=`single`,h.value=null,g.value=null,m.value=e,c.value=e.status===`running`?`running`:`finished`,c.value===`finished`&&(g.value=e),q()}function ce(e){_.value=e.id||``,v.value=`group`,m.value=null,g.value=null,h.value=e,c.value=`running`,q()}function ue(e){m.value=null,h.value=null,g.value=e,c.value=`finished`,on(e.id)}async function de(e){m.value=null,h.value=null,c.value=`finished`,g.value=e&&e.summary?e:null,g.value?on(e.id):await fe()}async function fe(){if(_.value){b.value=!0,x.value=``;try{g.value=await K.get(`/api/stress/tasks/`+_.value),g.value&&g.value.id&&on(g.value.id)}catch(e){x.value=Z(e)}finally{b.value=!1}}}let pe=null,me=null,he=null,ge=null,_e=!1;function et(){if(!_e){try{let e=window.location.protocol===`https:`?`wss://`:`ws://`;pe=new WebSocket(e+window.location.host+`/api/ws?token=`+encodeURIComponent(le))}catch{y.value=!1,tt();return}pe.onopen=()=>{y.value=!0,q()},pe.onmessage=e=>{let t=null;try{t=JSON.parse(e.data)}catch{return}(function(e){if(!e||!e.type)return;let t=e.data||{};if(e.type===`stress`||e.type===`stress_done`){if(!t.id)return;if(v.value===`single`&&t.id===_.value){e.type===`stress`?(m.value=t,c.value=`running`):ue(t);return}if(v.value===`group`&&h.value&&h.value.children){let e=h.value.children.slice(),n=e.findIndex(e=>e.id===t.id);n>=0&&(e[n]=Object.assign({},e[n],t),h.value=Object.assign({},h.value,{children:e}))}}else e.type===`group_progress`&&t&&t.id===_.value?(h.value=t,c.value=`running`):e.type===`group_done`&&e.task_id===_.value&&de(e.data||{})})(t)},pe.onclose=()=>{y.value=!1,pe=null,tt()},pe.onerror=()=>{try{pe&&pe.close()}catch{}}}}function q(){if(!pe||pe.readyState!==1)return;let e=[`*`];_.value&&e.push(`task:`+_.value),d.target_id&&e.push(`target:`+d.target_id);try{pe.send(JSON.stringify({type:`subscribe`,channels:e}))}catch{}}function tt(){_e||me||(me=setTimeout(()=>{me=null,et()},2e3))}async function nt(){if(c.value===`running`&&_.value&&!y.value)try{let e=await K.get(`/api/stress/tasks/`+_.value);e.status===`running`?v.value===`group`?h.value=e:m.value=e:v.value===`group`?await de(e):ue(e)}catch{}}async function rt(){try{let e=await K.get(`/api/running`),t=e.stress?e.stress.active:null;if(t&&t.id){_.value=t.id,v.value=t.kind===`group`?`group`:`single`;let e=await K.get(`/api/stress/tasks/`+t.id);e.status===`running`?(v.value===`group`?h.value=e:m.value=e,c.value=`running`):(g.value=e,c.value=`finished`,on(e.id))}}catch{}}async function it(e){b.value=!0,x.value=``;try{let t=await K.get(`/api/stress/tasks/`+e);_.value=t.id,v.value=t.kind===`group`?`group`:`single`,t.status===`running`?(v.value===`group`?h.value=t:m.value=t,c.value=`running`):(m.value=null,h.value=null,g.value=t,c.value=`finished`,on(t.id))}catch(e){x.value=Z(e),J(Z(e),`error`)}finally{b.value=!1}}let at=l_(()=>{let e=j.value||{},t=e.config||{},n=Number(e.gpu_count||1)||1,r=M.value.reduce((e,t)=>e+(t.completion_tokens||0),0),i=M.value.length||0,a=i?r/i:null;return{qps:e.latest_bucket&&e.latest_bucket.qps!=null?e.latest_bucket.qps:null,successRate:e.success_rate,attempts:e.attempts,successCount:e.success_count,elapsed:e.elapsed_sec,progress:e.progress_pct,ttftP95:e.latest_bucket?e.latest_bucket.ttft_p95_ms:null,tpotP95:e.latest_bucket?e.latest_bucket.tpot_p95_ms:null,genTps:a,perGpu:a==null?null:a/n,hitRate:e.latest_bucket?e.latest_bucket.actual_hit_rate:null,concurrency:t.concurrency,gpuCount:n}});function ot(){return{xAxis:{type:`value`,name:`秒`,min:0,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLine:{lineStyle:{color:`#e2e8f0`}},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}},grid:{left:12,right:20,top:40,bottom:8,containLabel:!0},legend:{top:0,icon:`roundRect`,itemWidth:10,itemHeight:10,textStyle:{color:`#64748b`,fontSize:12}},tooltip:{trigger:`axis`}}}let st=l_(()=>{let e=M.value;return e.length?{...ot(),yAxis:[{type:`value`,name:`QPS`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}},{type:`value`,name:`%`,max:100,min:0,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}}],series:[{name:`QPS`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2.2},areaStyle:{opacity:.08},color:`#2563eb`,data:e.map(e=>[e.t,e.qps])},{name:`成功率`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2},color:`#0d9488`,yAxisIndex:1,data:e.map(e=>[e.t,e.success_rate])}]}:null}),ct=l_(()=>{let e=M.value;return e.length?{...ot(),yAxis:[{type:`value`,name:`ms`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}},{type:`value`,name:`%`,max:100,min:0,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}}],series:[{name:`TTFT P95`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2.2},color:`#2563eb`,data:e.map(e=>[e.t,e.ttft_p95_ms])},{name:`TPOT P95`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2},color:`#7c3aed`,data:e.map(e=>[e.t,e.tpot_p95_ms])},{name:`实际命中率`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2},color:`#0d9488`,yAxisIndex:1,data:e.map(e=>[e.t,e.actual_hit_rate])}]}:null}),lt=l_(()=>{let e=g.value,t=e&&e.summary?e.summary.curve:null;return!t||!t.length?null:{tooltip:{trigger:`axis`},legend:{top:0,icon:`roundRect`,itemWidth:10,itemHeight:10,textStyle:{color:`#64748b`,fontSize:12}},grid:{left:12,right:20,top:40,bottom:8,containLabel:!0},xAxis:{type:`category`,name:`并发`,data:t.map(e=>e.concurrency),nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLine:{lineStyle:{color:`#e2e8f0`}},axisLabel:{color:`#94a3b8`,fontSize:11}},yAxis:[{type:`value`,name:`tok/s · QPS`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}},{type:`value`,name:`ms`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}}],series:[{name:`每卡输出吞吐`,type:`line`,smooth:!0,symbol:`circle`,symbolSize:6,lineStyle:{width:2.4},color:`#2563eb`,data:t.map(e=>e.per_gpu_gen_tps)},{name:`QPS`,type:`line`,smooth:!0,symbol:`circle`,symbolSize:6,lineStyle:{width:2},color:`#0d9488`,data:t.map(e=>e.qps)},{name:`TTFT P95`,type:`line`,smooth:!0,symbol:`circle`,symbolSize:6,lineStyle:{width:2},color:`#f59e0b`,yAxisIndex:1,data:t.map(e=>e.ttft_p95_ms)}]}}),ut=l_(()=>{let e=g.value,t=e?e.summary:null;return!t||e.kind===`group`?[]:[{label:`成功率`,value:un(t.success_rate,2),sub:`${t.success_count||0} / ${t.total_count||0} 成功`,help:Q.successRate},{label:`QPS`,value:X(t.qps,3),sub:`成功请求 / 正式耗时`,help:Q.qps},{label:`TTFT P50 / P95 / P99`,value:`${Y(t.ttft_p50_ms)} / ${Y(t.ttft_p95_ms)} / ${Y(t.ttft_p99_ms)}`,sub:`仅流式可测`,help:Q.ttft},{label:`TPOT P50 / P95 / P99`,value:`${Y(t.tpot_p50_ms)} / ${Y(t.tpot_p95_ms)} / ${Y(t.tpot_p99_ms)}`,sub:`毫秒/输出 Token`,help:Q.tpot},{label:`E2E P95 / P99`,value:`${Y(t.e2e_p95_ms)} / ${Y(t.e2e_p99_ms)}`,sub:`端到端延迟`,help:Q.e2e},{label:`输出吞吐`,value:`${X(t.generation_tps,2)} tok/s`,sub:`每卡 ${X(t.per_gpu_gen_tps,2)} tok/s（${e.gpu_count||1} 卡）`,help:Q.outputTps},{label:`输入 Token 总量`,value:dn(t.prompt_tokens_total),sub:`每卡输入速率 ${X(t.per_gpu_prompt_tps,1)} tok/s`,help:Q.promptTokens},{label:`输出 Token 总量`,value:dn(t.completion_tokens_total),sub:`Token 来源：${t.token_source||`—`}`,help:Q.completionTokens},{label:`理论 / 实际命中率`,value:`${un(t.theoretical_hit_rate,2)} / ${un(t.actual_hit_rate,2)}`,sub:`偏差 ${t.deviation_pp==null?`—`:X(t.deviation_pp,2)+` pp`}`,help:Q.hitActual},{label:`总请求 / 样本量`,value:`${t.total_count||0} 条`,sub:`时长 ${hn((t.duration_ms||0)/1e3)} · 最小样本 ${R}`,help:`样本量不足时仅作参考，不参与任务组推荐。`}]}),dt=l_(()=>{let e=g.value;if(!e||!e.server_metrics)return[];let t=e.server_metrics.before&&e.server_metrics.before.metrics||{},n=e.server_metrics.after&&e.server_metrics.after.metrics||{};return[[`num_requests_running`,`运行中请求`],[`num_requests_waiting`,`排队请求`],[`kv_cache_usage_perc`,`KV Cache 使用率`],[`request_queue_time_avg_s`,`平均队列耗时(s)`],[`request_prefill_time_avg_s`,`Prefill 平均耗时(s)`],[`request_decode_time_avg_s`,`Decode 平均耗时(s)`],[`prefix_cache_hits_total`,`前缀缓存 hits`],[`prefix_cache_queries_total`,`前缀缓存 queries`],[`ttft_avg_s`,`TTFT 均值(s)`],[`itl_avg_s`,`ITL 均值(s)`],[`e2e_latency_avg_s`,`E2E 均值(s)`],[`time_per_output_token_avg_s`,`每输出 Token 耗时(s)`],[`request_prompt_tokens_avg`,`平均输入 tokens`],[`request_generation_tokens_avg`,`平均输出 tokens`],[`request_params_max_tokens_avg`,`max_tokens 参数均值`],[`iteration_tokens_avg`,`每迭代平均 tokens`],[`prompt_tokens_total`,`输入 Token 累计`],[`generation_tokens_total`,`输出 Token 累计`],[`request_success_total`,`成功请求累计`],[`num_preemptions_total`,`抢占次数`],[`external_prefix_cache_hits_total`,`外部前缀缓存命中`],[`mm_cache_hits_total`,`多模态缓存命中`],[`prefix_cache_hit_rate_pct`,`前缀缓存命中率(%)`],[`cache_block_size`,`block_size（服务端）`],[`engine_sleep_state`,`引擎休眠状态`],[`http_requests_total`,`HTTP 请求累计`],[`http_request_duration_avg_s`,`HTTP 平均耗时(s)`],[`process_cpu_seconds_total`,`进程 CPU 累计秒`],[`process_resident_memory_bytes`,`进程常驻内存(B)`]].map(([e,r])=>{let i=t[e],a=n[e];return{key:e,label:r,before:i,after:a,delta:typeof i==`number`&&typeof a==`number`?a-i:null}})}),ft=l_(()=>{let e=g.value;return!!(e&&e.server_metrics&&e.server_metrics.before&&e.server_metrics.before.available)}),pt=()=>g.value&&g.value.server_metrics&&g.value.server_metrics.after||{},mt=l_(()=>Object.entries(pt().histograms||{}).map(([e,t])=>({name:e,avg:t.avg,p50:t.p50,p95:t.p95,p99:t.p99,count:t.count}))),ht=l_(()=>{let e=pt().groups||{},t=[];return[[`request_success_by_reason`,`完成原因`],[`http_requests_by_status`,`HTTP 状态`],[`http_requests_by_handler`,`HTTP 接口`]].forEach(([n,r])=>{let i=e[n]||{},a=Object.entries(i).map(([e,t])=>e+`: `+X(t,0)).join(`、`);a&&t.push({label:r,text:a})}),(e.engines||[]).length&&t.push({label:`引擎`,text:e.engines.join(`、`)}),t}),gt=l_(()=>Object.entries(pt().families||{}).map(([e,t])=>({name:e,type:t.type,samples:t.samples,sum:t.sum,avg:t.avg,max:t.max}))),_t=l_(()=>{let e=pt().cache_config||{};return[`block_size`,`enable_prefix_caching`,`cache_dtype`,`gpu_memory_utilization`].filter(t=>e[t]!==void 0&&e[t]!==null&&e[t]!==``).map(t=>t+`=`+e[t]).join(` · `)}),en=l_(()=>{let e=g.value;return!e||e.kind!==`group`?null:e.summary&&e.summary.recommendation||e.recommendation||null}),tn=l_(()=>{let e=en.value;if(!e)return[];let t=e.per_gpu||{};return[{label:`最佳并发`,value:e.best_concurrency==null?`—`:String(e.best_concurrency),sub:`满足 SLO 且每卡吞吐最高`},{label:`最大安全并发`,value:e.max_safe_concurrency==null?`—`:String(e.max_safe_concurrency),sub:`成功率达标最高档位`},{label:`吞吐拐点`,value:e.knee?String(e.knee.concurrency):`未出现`,sub:`增益 <10% 且 TTFT 上升 >20%`},{label:`每卡推荐并发`,value:t.best_concurrency_per_gpu==null?`—`:X(t.best_concurrency_per_gpu,2),sub:`最佳并发 ÷ ${t.gpu_count||1} 卡`}]}),nn=l_(()=>{let e=en.value;if(!e)return``;let t=[];t.push(`最佳并发：${e.best_concurrency==null?`—`:e.best_concurrency}`),t.push(`最大安全并发：${e.max_safe_concurrency==null?`—`:e.max_safe_concurrency}`),t.push(`吞吐拐点：${e.knee?e.knee.concurrency+` 并发`:`未出现明显拐点`}`);let n=e.per_gpu||{};return t.push(`每卡推荐并发：${n.best_concurrency_per_gpu==null?`—`:X(n.best_concurrency_per_gpu,2)}（${n.gpu_count||1} 卡）`),(e.reasons||[]).forEach(e=>t.push(`依据：`+e)),(e.suggestions||[]).forEach(e=>t.push(`建议：`+e)),t.join(`
`)}),rn=l_(()=>{let e=g.value;return e&&e.kind===`group`&&e.summary&&e.summary.rows?e.summary.rows:[]}),an=s_(null);async function on(e){if(e)try{an.value=await K.get(`/api/stress/tasks/${e}/report/info`)}catch{an.value=null}}function sn(e){try{let t=document.createElement(`textarea`);t.value=e,document.body.appendChild(t),t.select(),document.execCommand(`copy`),t.remove(),J(`已复制到剪贴板`)}catch{J(`复制失败，请手动选择文本`,`warn`)}}function cn(e){let t=String(e??``);t?navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t).then(()=>J(`已复制到剪贴板`)).catch(()=>sn(t)):sn(t):J(`暂无可复制内容`,`warn`)}function ln(e){if(!e)return;[`concurrency`,`input_tokens`,`max_tokens`,`temperature`,`cache_scenario`,`hit_rate`,`block_size`,`warmup_count`,`qps_limit`,`ramp_up_sec`,`timeout_sec`].forEach(t=>{e[t]!==void 0&&e[t]!==null&&(d[t]=e[t])}),e.stream!==void 0&&(d.stream=!!e.stream),e.ignore_eos!==void 0&&(d.ignore_eos=!!e.ignore_eos),e.total_requests?(d.total_requests=Number(e.total_requests),d.limit_mode=`requests`):e.duration_sec&&(d.duration_sec=Number(e.duration_sec),d.limit_mode=`duration`),e.image_ids&&e.image_ids.length&&(d.image_ids=e.image_ids.slice()),e.dataset&&e.dataset.length&&(d.dataset_text=e.dataset.join(`
`));let t=e.circuit_breaker;t&&(d.breaker_enabled=t.enabled!==!1,t.window_sec&&(d.breaker_window=Number(t.window_sec)),t.success_rate_threshold&&(d.breaker_success=Number(t.success_rate_threshold)),t.error_ratio_threshold&&(d.breaker_error=Number(t.error_ratio_threshold)),t.connection_failures||t.consecutive_connection_failures)&&(d.breaker_conn=Number(t.consecutive_connection_failures||t.connection_failures))}function fn(e){s.value=e,u.value=``,e===`group`&&ie()}f_(()=>d.target_id,()=>{u.value=``}),f_(()=>[f.concurrency_text,f.input_text,f.output_text,f.hit_text,f.duration_sec,f.repeats],()=>{s.value===`group`&&ie()}),u_(async()=>{await z(),et(),e.query&&e.query.tab===`group`&&fn(`group`),e.query&&e.query.task&&it(e.query.task),he=setInterval(nt,2e3),ge=setInterval(B,2e4)}),d_(()=>{_e=!0,he&&clearInterval(he),ge&&clearInterval(ge),re&&clearTimeout(re),me&&clearTimeout(me);try{pe&&pe.close()}catch{}pe=null});let mn=l_(()=>{let e=g.value,t=e&&e.summary?e.summary:null;if(c.value===`finished`&&t&&t.error_summary){let e=t.error_messages||{};return Object.entries(t.error_summary).map(([t,n])=>({key:t,label:m_(t),count:Number(n)||0,message:e[t]||``})).sort((e,t)=>t.count-e.count)}let n={};return M.value.forEach(e=>{Object.entries(e&&e.errors||{}).forEach(([e,t])=>{n[e]=(n[e]||0)+(Number(t)||0)})}),Object.entries(n).map(([e,t])=>({key:e,label:m_(e),count:t,message:``})).sort((e,t)=>t.count-e.count)});return{loading:t,targets:n,settings:r,images:i,templates:a,timeInfo:o,mode:s,phase:c,busy:l,formError:u,form:d,matrix:f,preview:p,live:m,groupLive:h,detail:g,currentId:_,currentKind:v,wsReady:y,confirmState:C,selectedTarget:w,maxModelLen:T,inputMaxAllowed:E,contextExceeded:D,maxConcurrency:O,visibleSpecs:k,datasetCount:A,activeLive:j,buckets:M,circuitInfo:I,sampleEnough:L,minSample:R,activeMeta:N,groupChildren:P,groupCurrentLabel:F,runMetrics:at,throughputOption:st,latencyOption:ct,groupCurveOption:lt,summaryRows:ut,serverRows:dt,serverAvailable:ft,serverHistRows:mt,serverGroupRows:ht,serverFamilyRows:gt,serverCacheText:_t,recommendation:en,recommendationCards:tn,recommendationText:nn,groupChildRows:rn,reportInfo:an,loadReportInfo:on,downloadReport:async function(e){let t=g.value?g.value.id:_.value;if(t)try{J(`已开始下载 `+await K.download(`/api/stress/tasks/${t}/report?format=${e}`,{fallbackName:e===`html`?`stress-report.html`:`stress-report.csv`}))}catch(e){J(Z(e),`error`,5e3)}},copyText:cn,copyReportPath:function(){cn(an.value?an.value.html_path:``)},copyRecommendation:function(){cn(nn.value)},applyTemplate:function(e){let t=e.config||{};if(u.value=``,e.kind===`group`){s.value=`group`;let e=t.matrix||{};f.concurrency_text=(e.concurrency&&e.concurrency.length?e.concurrency:[1]).join(`,`),f.input_text=(e.input_tokens&&e.input_tokens.length?e.input_tokens:[512]).join(`,`),f.output_text=(e.max_tokens&&e.max_tokens.length?e.max_tokens:[64]).join(`,`),f.hit_text=(e.hit_rates&&e.hit_rates.length?e.hit_rates:[0]).join(`,`),e.duration_sec&&(f.duration_sec=Number(e.duration_sec)),e.repeats&&(f.repeats=Number(e.repeats)),t.cooldown_sec!=null&&(f.cooldown_sec=Number(t.cooldown_sec)),t.fail_strategy&&(f.fail_strategy=t.fail_strategy),p.removed=[],ie()}else s.value=`single`,ln(t);J(`已套用模板：`+e.name)},fillFromDetail:function(){(function(e){if(!e)return;d.name=e.name||``,e.target_id&&(d.target_id=e.target_id);let t=e.config||{};if(e.kind===`group`){s.value=`group`;let e=t.matrix||{};f.concurrency_text=(e.concurrency&&e.concurrency.length?e.concurrency:[1]).join(`,`),f.input_text=(e.input_tokens&&e.input_tokens.length?e.input_tokens:[512]).join(`,`),f.output_text=(e.max_tokens&&e.max_tokens.length?e.max_tokens:[64]).join(`,`),f.hit_text=(e.hit_rates&&e.hit_rates.length?e.hit_rates:[0]).join(`,`),e.duration_sec&&(f.duration_sec=Number(e.duration_sec)),e.repeats&&(f.repeats=Number(e.repeats)),t.cooldown_sec!=null&&(f.cooldown_sec=Number(t.cooldown_sec)),t.fail_strategy&&(f.fail_strategy=t.fail_strategy),ln(t),p.removed=[],ie()}else s.value=`single`,ln(t);J(`已按历史配置填入表单`)})(g.value),window.scrollTo({top:0,behavior:`smooth`})},toggleImage:function(e){let t=d.image_ids.indexOf(e);t>=0?d.image_ids.splice(t,1):d.image_ids.length<Number(r.value.max_images_per_request||4)?d.image_ids.push(e):J(`最多选择 ${r.value.max_images_per_request||4} 张图片`,`warn`)},setMode:fn,askStart:function(){let e=s.value===`group`?function(){if(!d.target_id)return`请先选择目标`;let e=H(f.concurrency_text);return e.length?e.some(e=>e<1||e>O.value)?`并发档位应在 1–${O.value} 之间`:H(f.input_text).length?H(f.output_text).length?Number(f.duration_sec)<1?`单档时长至少 1 秒`:Number(f.repeats)<1||Number(f.repeats)>3?`重复次数应在 1–3 之间`:``:`输出长度档位至少填写一个数值`:`输入长度档位至少填写一个数值`:`并发档位至少填写一个数值`}():d.target_id?Number(d.concurrency)<1||Number(d.concurrency)>O.value?`并发应在 1–${O.value} 之间`:d.limit_mode===`duration`&&Number(d.duration_sec)<1?`时长至少 1 秒`:d.limit_mode===`requests`&&Number(d.total_requests)<1?`请求数上限至少 1`:Number(d.input_tokens)<1?`输入长度必须为正整数`:Number(d.max_tokens)<1?`max_tokens 必须为正整数`:D.value?`输入长度 + max_tokens 超过最大上下文 ${T.value}`:d.cache_scenario!==`cold`&&Number(d.input_tokens)<Number(d.block_size)?`命中率场景要求输入长度不小于 block 大小 ${d.block_size}`:Number(d.image_ids.length)>Number(r.value.max_images_per_request||4)?`单请求最多 ${r.value.max_images_per_request||4} 张图片`:``:`请先选择目标（若列表为空，请到「模型目标」页新增）`;if(u.value=e,e){J(e,`warn`);return}let t=w.value?w.value.name:``;if(C.danger=!1,s.value===`group`){let e=p.estimate||{};C.kind=`start-group`,C.title=`确认启动任务组`,C.message=`目标：${t}
子任务：共 ${p.count} 个（预览中已隐藏 ${p.removed.length} 个档位，执行仍按完整矩阵）
单档时长：${f.duration_sec} 秒 · 冷却 ${f.cooldown_sec} 秒 · 重复 ${f.repeats} 次
预计总时长：${hn(e.duration_sec||0)} · 预计总请求：${e.requests||`—`}
失败策略：${f.fail_strategy===`stop`?`失败即停`:`失败继续`}`}else{C.kind=`start-single`,C.title=`确认启动压测`;let e=d.limit_mode===`duration`?`${d.duration_sec} 秒`:`${d.total_requests} 请求`;C.message=`目标：${t}
并发：${d.concurrency} · QPS 上限：${Number(d.qps_limit)>0?d.qps_limit:`不限`} · 规模：${e}
输入 ${d.input_tokens} tokens / 输出 ${d.max_tokens} tokens · ${d.stream?`流式`:`非流式`}
场景：${er(d.cache_scenario)}${d.cache_scenario===`target`?` `+d.hit_rate+`%`:``}
预计请求数：约 ${function(){if(d.limit_mode===`requests`)return Number(d.total_requests)||0;let e=Number(d.duration_sec)||0,t=e/2*Number(d.concurrency),n=Number(d.qps_limit)>0?e*Number(d.qps_limit):t;return Math.round(Math.min(t,n))}()} 条（按 2 秒/请求假设）
自动熔断：${d.breaker_enabled?`开启（成功率 < ${d.breaker_success}%）`:`关闭`}`}C.open=!0},askCancel:function(){C.kind=`cancel`,C.title=v.value===`group`?`停止任务组`:`紧急停止压测`,C.danger=!0,C.message=`将立即向所有在途请求发出停止指令，已完成样本仍会落库并生成诊断。确定停止吗？`,C.open=!0},askRerun:function(){let e=g.value?g.value.name:``;C.kind=`rerun`,C.title=`复跑任务`,C.danger=!1,C.message=`将按原配置重新启动：${e}
若当前已有任务运行，后端会拒绝启动。确认复跑吗？`,C.open=!0},confirmOk:async function(){let e=C.kind;C.loading=!0;try{e===`start-single`?await U():e===`start-group`?await W():e===`cancel`?await G():e===`rerun`&&await oe(),C.open=!1}finally{C.loading=!1}},loadTaskDetail:it,diagClass:function(e){return e===`critical`?`bad`:e===`warning`?`warn`:`info`},diagIcon:function(e){return e===`critical`||e===`warning`?`!`:`i`},sevLabel:function(e){return e===`critical`?`严重`:e===`warning`?`注意`:`提示`},diagSeverity:function(e){return typeof e==`string`?`info`:e&&e.severity?e.severity:`info`},diagTitle:function(e){return typeof e==`string`?e:e&&e.title?e.title:`诊断`},diagDetailText:function(e){return typeof e==`string`?``:e&&e.detail?e.detail:``},fmtMs:Y,fmtNum:X,fmtPct:un,fmtTime:pn,fmtDuration:hn,fmtTokens:dn,slotBadgeClass:gn,scenarioLabel:er,metricHelp:Q,errorText:Z,detailLoading:b,detailError:x,reloadDetail:fe,badgeStatus:function(e){return e===`circuit_open`?`error`:e||`unknown`},errorRows:mn,errorTotal:l_(()=>mn.value.reduce((e,t)=>e+(Number(t.count)||0),0)),liveKpis:l_(()=>{let e=at.value,t=Number(e.attempts||0),n=h_(e.successRate,1);return[{label:`QPS`,value:h_(e.qps,2),unit:`请求/秒`,tip:Q.qps,sub:`最近 1 秒成功请求数`,tone:``},{label:`成功率`,value:n,unit:`%`,tip:Q.successRate,sub:t?`${e.successCount||0} / ${t} 成功`:`尚未产生请求`,tone:n===null?``:n>=99?`ok`:n>=90?`warn`:`bad`},{label:`TTFT P95`,value:h_(e.ttftP95,1),unit:`ms`,tip:Q.ttft,sub:e.ttftP95==null?`未提供（最近 1 秒桶无样本）`:`最近 1 秒桶`,tone:``},{label:`输出吞吐`,value:h_(e.genTps,1),unit:`tok/s`,tip:Q.outputTps,sub:e.genTps==null?`未提供（尚无秒桶）`:`每卡 ${X(e.perGpu,1)} tok/s（${e.gpuCount} 卡）`,tone:``},{label:`实际命中率`,value:h_(e.hitRate,1),unit:`%`,tip:Q.hitActual,sub:e.hitRate==null?`未提供（目标未返回 cached_tokens）`:`响应 usage 口径`,tone:``}]}),detailKpis:l_(()=>{let e=g.value;if(!e||e.kind===`group`)return[];let t=e.summary||{},n=h_(t.success_rate,2);return[{label:`成功率`,value:n,unit:`%`,tip:Q.successRate,sub:`${t.success_count||0} / ${t.total_count||0} 成功`,tone:n===null?``:n>=99?`ok`:n>=90?`warn`:`bad`},{label:`QPS`,value:h_(t.qps,3),unit:`请求/秒`,tip:Q.qps,sub:`成功请求 / 正式耗时`,tone:``},{label:`TTFT P95`,value:h_(t.ttft_p95_ms,1),unit:`ms`,tip:Q.ttft,sub:t.ttft_p95_ms==null?`未提供（非流式或无成功样本）`:`P50 ${Y(t.ttft_p50_ms)} · P99 ${Y(t.ttft_p99_ms)}`,tone:``},{label:`输出吞吐`,value:h_(t.generation_tps,2),unit:`tok/s`,tip:Q.outputTps,sub:t.generation_tps==null?`未提供（无输出 Token 样本）`:`每卡 ${X(t.per_gpu_gen_tps,2)} tok/s（${e.gpu_count||1} 卡）`,tone:``},{label:`实际命中率`,value:h_(t.actual_hit_rate,2),unit:`%`,tip:Q.hitActual,sub:t.actual_hit_rate==null?`未提供（目标未返回 cached_tokens）`:`理论 ${un(t.theoretical_hit_rate,2)} · 偏差 ${t.deviation_pp==null?`—`:X(t.deviation_pp,2)+` pp`}`,tone:``},{label:`样本量`,value:h_(t.total_count,0),unit:`条`,tip:`单任务默认最小样本量见「设置」；不足时结论仅供参考。`,sub:e.sample_sufficient===!1?`低于最小样本量 ${R.value}，仅供参考`:`时长 ${hn((t.duration_ms||0)/1e3)}`,tone:e.sample_sufficient===!1?`warn`:``}]}),groupKpis:l_(()=>{let e=en.value;if(!e)return[];let t=e.per_gpu||{};return[{label:`最佳并发`,value:e.best_concurrency==null?null:String(e.best_concurrency),unit:`并发`,tip:`满足 SLO 且每卡吞吐最高的档位。`,sub:`满足 SLO 且每卡吞吐最高`,tone:`ok`},{label:`最大安全并发`,value:e.max_safe_concurrency==null?null:String(e.max_safe_concurrency),unit:`并发`,tip:`成功率仍达标的最高并发档位；超过该档位可能出现失败或熔断。`,sub:`成功率达标最高档位`,tone:``},{label:`吞吐拐点`,value:e.knee&&e.knee.concurrency!=null?String(e.knee.concurrency):null,unit:`并发`,tip:`吞吐增益 <10% 且 TTFT 上升 >20% 的档位；超过后扩容收益显著下降。`,sub:e.knee?`增益 <10% 且 TTFT 上升 >20%`:`未出现明显拐点`,tone:``},{label:`每卡推荐并发`,value:h_(t.best_concurrency_per_gpu,2),unit:`并发/卡`,tip:Q.perGpu,sub:`最佳并发 ÷ ${t.gpu_count||1} 卡`,tone:``}]}),matrixRows:l_(()=>{let e=en.value||{},t=e.best_concurrency,n=e.max_safe_concurrency,r=e.knee?e.knee.concurrency:null;return rn.value.map(e=>{let i=[];return t!=null&&Number(e.concurrency)===Number(t)&&i.push({key:`best`,label:`最佳并发`,cls:`st-ok`}),n!=null&&Number(e.concurrency)===Number(n)&&i.push({key:`safe`,label:`最大安全`,cls:`st-run`}),r!=null&&Number(e.concurrency)===Number(r)&&i.push({key:`knee`,label:`吞吐拐点`,cls:`st-warn`}),{raw:e,id:e.id,label:e.label,concurrency:e.concurrency,input_tokens:e.input_tokens,max_tokens:e.max_tokens,hit_rate:e.hit_rate,status:e.status,success_rate:e.success_rate,qps:e.qps,per_gpu_gen_tps:e.per_gpu_gen_tps,ttft_p95_ms:e.ttft_p95_ms,tpot_p95_ms:e.tpot_p95_ms,actual_hit_rate:e.actual_hit_rate,sample_count:e.sample_count,sample_sufficient:e.sample_sufficient,tags:i,recommended:i.length>0}})}),conclusionText:l_(()=>{let e=g.value;if(!e)return``;if(e.kind===`group`){let e=en.value;if(!e)return`任务组已结束，但尚未生成推荐结论（可能全部档位样本不足）。`;let t=[];return e.best_concurrency!=null&&t.push(`建议生产并发取 ${e.best_concurrency}`),e.max_safe_concurrency!=null&&t.push(`安全上限 ${e.max_safe_concurrency}`),e.knee&&e.knee.concurrency!=null&&t.push(`超过 ${e.knee.concurrency} 并发后扩容收益下降`),t.length?t.join(`，`)+`。`:`未能给出推荐并发，请检查各档位样本量与失败原因。`}let t=e.summary||{},n=h_(t.success_rate,2);return n===null?`本次任务没有可用于统计的样本。`:n>=99?`本轮 ${t.total_count||0} 条请求全部达标，成功率 ${un(n,2)}。`:`本轮成功率 ${un(n,2)}，存在 ${(t.total_count||0)-(t.success_count||0)} 条失败请求，请查看错误分类。`}),errorTypeLabel:m_,loadError:S,loadAll:z,runPreview:ie,removeSpec:function(e){p.removed.indexOf(e.label)<0&&p.removed.push(e.label)},restoreSpecs:function(){p.removed=[]},go:function(e){window.location.hash=e}}},template:`
  <div class="fade-in">
    <PageHead title="压测任务" desc="先给结论与关键指标，再给依据与明细。单任务用于验证连通性与单点性能；参数矩阵（任务组）用于容量评估并给出推荐并发。">
      <template #actions>
        <button class="btn btn-sm btn-ghost" @click="go('#/stress-compare')">对比分析</button>
        <button class="btn btn-sm btn-ghost" @click="go('#/stress-settings')">压测设置</button>
        <StBadge :status="timeInfo ? 'ok' : 'unknown'" :label="timeInfo ? ('时段：' + timeInfo.time_slot) : '时段：未提供'" />
        <StBadge :status="phase === 'running' ? 'running' : 'idle'" :label="phase === 'running' ? '任务运行中' : '空闲'" />
        <StBadge :status="wsReady ? 'ok' : 'warn'" :label="wsReady ? '实时通道已连接' : '轮询降级（2 秒）'" />
        <button v-if="phase === 'running'" class="btn btn-danger-solid" @click="askCancel">紧急停止</button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad mb16"><LoadingBlock :rows="4" /></div>

    <div v-if="loadError" class="card card-pad mb16">
      <Callout tone="bad" title="基础数据加载失败">
        原因：{{ loadError }}。建议：确认平台进程仍在运行、端口 8765 可访问后重试。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="loadAll">重试</button></div>
      </Callout>
    </div>

    <div v-if="!loading && !targets.length" class="card card-pad mb16">
      <Callout tone="warn" title="还没有可压测的模型目标">
        请先到 <a href="#/targets">模型目标</a> 页新增 OpenAI 兼容模型服务后再回来。
      </Callout>
    </div>

    <div class="card card-pad mb16">
      <SectionHead title="任务模板" desc="点击「套用」将模板配置填入表单；任务组模板会自动切换到矩阵模式" />
      <div class="grid g4" style="gap:10px">
        <div v-for="tpl in templates" :key="tpl.id" class="tm template-card" style="display:flex;flex-direction:column;gap:7px">
          <div class="flex between" style="gap:6px">
            <span style="font-weight:600;font-size:13px">{{ tpl.name }}</span>
            <span class="badge" :class="tpl.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ tpl.kind === 'group' ? '任务组' : '单任务' }}</span>
          </div>
          <div class="small muted template-desc" :title="tpl.description" style="line-height:1.55">{{ tpl.description }}</div>
          <button class="btn btn-sm" @click="applyTemplate(tpl)">套用</button>
        </div>
      </div>
      <div v-if="!templates.length" class="small muted">暂无可用模板。</div>
    </div>

    <div class="dial-layout">
      <div class="card card-pad dial-form">
        <SectionHead title="压测配置" desc="写操作经本地令牌校验；运行中可随时紧急停止" />

        <div class="segmented" style="display:flex;width:100%;margin-bottom:14px">
          <button type="button" style="flex:1" :class="{ active: mode === 'single' }" @click="setMode('single')">单任务</button>
          <button type="button" style="flex:1" :class="{ active: mode === 'group' }" @click="setMode('group')">参数矩阵（任务组）</button>
        </div>

        <div class="flex-col" style="gap:14px">
          <div class="form-row">
            <label>目标 <span style="color:var(--danger)">*</span></label>
            <select class="input" v-model="form.target_id" aria-label="选择压测目标">
              <option value="" disabled>请选择目标</option>
              <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }} · {{ t.model }}</option>
            </select>
            <span v-if="selectedTarget" class="form-hint">
              {{ selectedTarget.base_url }} · {{ selectedTarget.gpu_count }} 卡{{ selectedTarget.gpu_count_confirmed ? '' : '（未确认）' }}
              <template v-if="maxModelLen"> · 最大上下文 {{ maxModelLen }}</template>
            </span>
          </div>

          <div class="form-row">
            <label>任务名称（可选）</label>
            <input class="input" v-model="form.name" placeholder="留空自动命名" maxlength="60" />
          </div>

          <div class="form-row">
            <label>请求模式</label>
            <div class="segmented" style="display:flex;width:100%">
              <button type="button" style="flex:1" :class="{ active: form.stream }" @click="form.stream = true">流式（测 TTFT/TPOT）</button>
              <button type="button" style="flex:1" :class="{ active: !form.stream }" @click="form.stream = false">非流式</button>
            </div>
          </div>

          <div class="form-row">
            <label>命中率场景 <MetricHelp :text="metricHelp.hitTheory" /></label>
            <div class="segmented" style="display:flex;width:100%">
              <button type="button" style="flex:1" :class="{ active: form.cache_scenario === 'cold' }" @click="form.cache_scenario = 'cold'; form.warmup_count = 0">冷缓存</button>
              <button type="button" style="flex:1" :class="{ active: form.cache_scenario === 'hot' }" @click="form.cache_scenario = 'hot'; form.warmup_count = form.warmup_count || 1">热缓存</button>
              <button type="button" style="flex:1" :class="{ active: form.cache_scenario === 'target' }" @click="form.cache_scenario = 'target'; form.warmup_count = form.warmup_count || 1">指定 %</button>
            </div>
            <template v-if="form.cache_scenario === 'target'">
              <div class="flex" style="gap:10px;margin-top:4px">
                <input type="range" min="0" max="100" step="1" v-model.number="form.hit_rate" style="flex:1;accent-color:var(--primary)" />
                <span class="mono small" style="width:44px;text-align:right">{{ form.hit_rate }}%</span>
              </div>
            </template>
            <span class="form-hint">任务组模式下由矩阵「理论命中率档位」决定</span>
          </div>

          <div class="form-grid">
            <div class="form-row">
              <label>输入长度（tokens）</label>
              <input class="input" type="number" min="1" v-model.number="form.input_tokens" :max="inputMaxAllowed || undefined" :disabled="mode === 'group'" aria-label="输入长度 tokens" />
              <span class="form-hint">{{ mode === 'group' ? '由矩阵档位决定' : '实际值以响应 usage 为准' }}</span>
            </div>
            <div class="form-row">
              <label>max_tokens</label>
              <input class="input" type="number" min="1" max="8192" v-model.number="form.max_tokens" :disabled="mode === 'group'" aria-label="最大输出 tokens" />
              <span class="form-hint">{{ mode === 'group' ? '由矩阵档位决定' : '输出上限（ignore_eos 时完整输出）' }}</span>
            </div>
            <div class="form-row">
              <label>temperature</label>
              <input class="input" type="number" min="0" max="2" step="0.1" v-model.number="form.temperature" aria-label="采样温度" />
            </div>
            <div class="form-row">
              <label>Block 大小</label>
              <input class="input" type="number" min="1" max="256" v-model.number="form.block_size" aria-label="缓存 block 大小" />
              <span class="form-hint">默认 {{ settings.default_block_size || 16 }}</span>
            </div>
            <div class="form-row">
              <label>预热请求数 <MetricHelp :text="metricHelp.warmup" left /></label>
              <input class="input" type="number" min="0" max="20" v-model.number="form.warmup_count" aria-label="预热请求数" />
            </div>
            <div class="form-row">
              <label>QPS 上限</label>
              <input class="input" type="number" min="0" step="0.5" v-model.number="form.qps_limit" aria-label="QPS 上限" />
              <span class="form-hint">0 表示不限速</span>
            </div>
            <div class="form-row">
              <label>斜坡升温（秒）</label>
              <input class="input" type="number" min="0" max="3600" v-model.number="form.ramp_up_sec" aria-label="爬坡时间秒" />
              <span class="form-hint">0 表示直接满并发</span>
            </div>
            <div class="form-row">
              <label>请求超时（秒）</label>
              <input class="input" type="number" min="0" max="3600" v-model.number="form.timeout_sec" aria-label="请求超时秒" />
              <span class="form-hint">0 使用目标默认超时</span>
            </div>
          </div>

          <template v-if="mode === 'single'">
            <div class="divider" style="margin:2px 0"></div>
            <div class="form-grid">
              <div class="form-row">
                <label>并发 <MetricHelp :text="metricHelp.concurrencyStress" left /></label>
                <input class="input" type="number" min="1" :max="maxConcurrency" v-model.number="form.concurrency" aria-label="压测并发数" />
                <span class="form-hint">1–{{ maxConcurrency }}</span>
              </div>
              <div class="form-row">
                <label>运行规模</label>
                <div class="segmented" style="display:flex;width:100%">
                  <button type="button" style="flex:1" :class="{ active: form.limit_mode === 'duration' }" @click="form.limit_mode = 'duration'">按时长</button>
                  <button type="button" style="flex:1" :class="{ active: form.limit_mode === 'requests' }" @click="form.limit_mode = 'requests'">按请求数</button>
                </div>
              </div>
              <div class="form-row span-2" v-if="form.limit_mode === 'duration'">
                <label>时长（秒）</label>
                <input class="input" type="number" min="1" max="86400" v-model.number="form.duration_sec" aria-label="压测时长秒" />
                <div class="flex" style="gap:4px;margin-top:2px">
                  <button type="button" v-for="v in [10,30,60,300]" :key="v" class="btn btn-sm btn-ghost" @click="form.duration_sec = v" style="height:24px;padding:0 6px;font-size:11px">{{ v }}s</button>
                </div>
              </div>
              <div class="form-row span-2" v-else>
                <label>请求数上限</label>
                <input class="input" type="number" min="1" :max="settings.max_stress_requests || 100000" v-model.number="form.total_requests" aria-label="压测总请求数" />
                <span class="form-hint">达到上限即停止（时长按 24 小时兜底，避免提前截断）</span>
              </div>
            </div>
            <Callout v-if="contextExceeded" tone="bad" title="超出最大上下文">
              输入 {{ form.input_tokens }} + max_tokens {{ form.max_tokens }} 超过最大上下文 {{ maxModelLen }}，允许输入上限 {{ inputMaxAllowed }}。
            </Callout>
          </template>

          <template v-else>
            <div class="divider" style="margin:2px 0"></div>
            <div class="form-row">
              <label>矩阵档位（逗号分隔）</label>
              <div class="form-grid">
                <div class="form-row">
                  <label style="font-weight:500">并发档位</label>
                  <input class="input" v-model="matrix.concurrency_text" placeholder="1,4,8,16" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">输入长度档位</label>
                  <input class="input" v-model="matrix.input_text" placeholder="512,1024" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">输出长度档位</label>
                  <input class="input" v-model="matrix.output_text" placeholder="64" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">理论命中率档位（%）</label>
                  <input class="input" v-model="matrix.hit_text" placeholder="0,80" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">单档时长（秒）</label>
                  <input class="input" type="number" min="1" max="86400" v-model.number="matrix.duration_sec" aria-label="任务组每档时长秒" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">重复次数</label>
                  <input class="input" type="number" min="1" max="3" v-model.number="matrix.repeats" aria-label="任务组重复次数" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">冷却（秒）</label>
                  <input class="input" type="number" min="0" max="600" v-model.number="matrix.cooldown_sec" aria-label="任务组档位冷却秒" />
                </div>
                <div class="form-row">
                  <label style="font-weight:500">失败策略</label>
                  <select class="input" v-model="matrix.fail_strategy" aria-label="任务组失败策略">
                    <option value="continue">失败继续</option>
                    <option value="stop">失败即停</option>
                  </select>
                </div>
              </div>
            </div>

            <Callout :tone="preview.error ? 'bad' : 'info'" :title="preview.error ? '矩阵预览失败' : '矩阵预览'">
              <template v-if="preview.error">
                原因：{{ preview.error }}。建议：检查并发/输入/输出档位是否为正整数后重试。
                <div style="margin-top:6px"><button class="btn btn-sm" @click="runPreview">重试</button></div>
              </template>
              <template v-else>
                子任务共 {{ preview.count }} 个 · 预览显示 {{ visibleSpecs.length }} 个
                <template v-if="preview.estimate"> · 预计请求 {{ preview.estimate.requests }} 条 · 预计总时长 {{ fmtDuration(preview.estimate.duration_sec) }}</template>
                <template v-if="preview.estimate"> · 假设单请求 {{ preview.estimate.assumed_latency_sec }} 秒</template>
              </template>
            </Callout>

            <div class="flex between">
              <span class="small muted">档位预览（可移除本次不跑的档位）</span>
              <button v-if="preview.removed.length" class="btn btn-sm btn-ghost" @click="restoreSpecs">恢复已移除 {{ preview.removed.length }} 个</button>
            </div>
            <div v-if="preview.loading"><LoadingBlock :rows="2" /></div>
            <div v-else class="flex flex-wrap" style="gap:5px;max-height:132px;overflow-y:auto">
              <span v-for="s in visibleSpecs" :key="s.label" class="badge badge-muted" style="gap:5px">
                {{ s.label }}
                <span style="cursor:pointer;color:var(--danger)" @click="removeSpec(s)">×</span>
              </span>
              <span v-if="!visibleSpecs.length" class="small muted">全部档位已移除，请恢复或调整矩阵。</span>
            </div>
          </template>

          <div class="form-row">
            <label>图片库（可选，多选后按{{ form.image_mode === 'cycle' ? '轮询' : '随机' }}方式附加）</label>
            <div v-if="images.length" class="flex flex-wrap" style="gap:6px">
              <div v-for="img in images" :key="img.id" class="image-thumb" :class="{ selected: form.image_ids.indexOf(img.id) >= 0 }"
                @click="toggleImage(img.id)" :title="img.filename">
                <img :src="img.url" :alt="img.filename" />
              </div>
            </div>
            <span v-else class="small muted">图片库为空，可到「拨测策略」页上传。</span>
            <div class="flex" style="gap:8px" v-if="images.length">
              <select class="input" v-model="form.image_mode" style="width:110px;height:32px" aria-label="图片模式">
                <option value="cycle">轮询</option>
                <option value="random">随机</option>
              </select>
              <span class="small muted">已选 {{ form.image_ids.length }} / {{ settings.max_images_per_request || 4 }} 张</span>
            </div>
          </div>

          <div class="form-row">
            <label>数据集（每行一条，作为唯一后缀来源，可留空）</label>
            <textarea class="input" rows="3" v-model="form.dataset_text" placeholder="每行一条文本，用于替换默认后缀以贴近真实业务"></textarea>
            <div class="flex" style="gap:8px">
              <select class="input" v-model="form.dataset_mode" style="width:110px;height:32px" aria-label="数据集取行模式">
                <option value="cycle">轮询取行</option>
                <option value="random">随机取行</option>
              </select>
              <span class="small muted">已填 {{ datasetCount }} 行</span>
            </div>
          </div>

          <div class="form-row">
            <label class="switch">
              <input type="checkbox" v-model="form.breaker_enabled" /><span class="switch-track"></span>
              自动熔断（窗口内成功率 / 错误占比超阈值即自动停止）
            </label>
            <div v-if="form.breaker_enabled" class="form-grid">
              <div class="form-row">
                <label style="font-weight:500">统计窗口（秒）</label>
                <input class="input" type="number" min="1" max="60" v-model.number="form.breaker_window" aria-label="熔断窗口秒" />
              </div>
              <div class="form-row">
                <label style="font-weight:500">成功率阈值（%）</label>
                <input class="input" type="number" min="1" max="100" v-model.number="form.breaker_success" aria-label="熔断成功率阈值" />
              </div>
              <div class="form-row">
                <label style="font-weight:500">429/5xx/超时占比（%）</label>
                <input class="input" type="number" min="0" max="100" v-model.number="form.breaker_error" aria-label="熔断错误率阈值" />
              </div>
              <div class="form-row">
                <label style="font-weight:500">连续连接失败次数</label>
                <input class="input" type="number" min="1" max="50" v-model.number="form.breaker_conn" aria-label="熔断连续失败阈值" />
              </div>
            </div>
          </div>

          <label class="switch">
            <input type="checkbox" v-model="form.ignore_eos" /><span class="switch-track"></span>
            忽略 EOS（ignore_eos，按 max_tokens 完整输出）
          </label>

          <Callout v-if="formError" tone="bad" title="配置未通过校验">{{ formError }}</Callout>

          <Callout tone="info" title="启动摘要">
            <span v-if="mode === 'single'">
              并发 {{ form.concurrency }} · {{ form.limit_mode === 'duration' ? form.duration_sec + ' 秒' : form.total_requests + ' 请求' }}
              · QPS 上限 {{ Number(form.qps_limit) > 0 ? form.qps_limit : '不限' }}
              · 场景 {{ scenarioLabel(form.cache_scenario) }}
            </span>
            <span v-else>
              子任务共 {{ preview.count }} 个 · 单档 {{ matrix.duration_sec }} 秒 · 冷却 {{ matrix.cooldown_sec }} 秒
              <template v-if="preview.estimate"> · 预计请求 {{ preview.estimate.requests }} 条 · 总时长 {{ fmtDuration(preview.estimate.duration_sec) }}</template>
            </span>
          </Callout>

          <button class="btn btn-primary btn-lg w100" @click="askStart" :disabled="busy || phase === 'running' || !form.target_id">
            <span v-if="busy" class="spinner"></span>{{ phase === 'running' ? '已有任务运行中' : (mode === 'group' ? '启动任务组' : '启动压测') }}
          </button>
        </div>
      </div>

      <div class="dial-result">
        <div v-if="phase === 'running'" class="flex-col" style="gap:16px">
          <div class="card card-pad" style="position:sticky;top:8px;z-index:20">
            <SectionHead :title="currentKind === 'group' ? '任务组运行中' : '压测任务运行中'"
              :desc="activeMeta.name + (activeMeta.target ? ' · ' + activeMeta.target : '') + (activeMeta.currentLabel ? ' · 当前子任务：' + activeMeta.currentLabel : '')">
              <template #actions>
                <StBadge status="running" label="实时" />
                <StBadge :status="wsReady ? 'ok' : 'warn'" :label="wsReady ? 'WebSocket 已连接' : '轮询降级（2 秒）'" />
                <button class="btn btn-danger-solid" @click="askCancel">紧急停止</button>
              </template>
            </SectionHead>
            <div class="flex between small muted mb8">
              <span>已运行 {{ fmtDuration(runMetrics.elapsed) }} · 尝试 {{ runMetrics.attempts || 0 }} 次 · 成功 {{ runMetrics.successCount || 0 }} 次</span>
              <span class="mono">{{ runMetrics.progress == null ? '—' : fmtNum(runMetrics.progress, 1) + '%' }}</span>
            </div>
            <div class="hit-track"><div class="hit-fill theory" :style="{ width: Math.max(0, Math.min(100, runMetrics.progress || 0)) + '%' }"></div></div>
            <div v-if="currentKind === 'group'" class="small muted mt8">子任务进度 {{ activeMeta.finished }} / {{ activeMeta.total }}</div>
            <div class="small muted mt8">取消按钮固定在页面顶部，长任务可最小化到底部后台任务条继续观察。</div>
          </div>

          <Callout v-if="circuitInfo" tone="bad" title="自动熔断已触发">
            {{ circuitInfo.reason }}（窗口 {{ circuitInfo.window_sec }} 秒，成功率 {{ circuitInfo.success_rate }}%，风险占比 {{ circuitInfo.risky_ratio }}%）
          </Callout>
          <Callout v-if="!sampleEnough" tone="warn" title="样本量不足">
            当前样本量低于 {{ minSample }} 条，分位数仅供参考；少量样本下延迟与吞吐波动较大。
          </Callout>

          <div class="card card-pad">
            <SectionHead title="关键指标" desc="实时口径：最近 1 秒桶；显示「—」表示目标未提供该指标，不等于 0" />
            <div class="kpi-grid">
              <Kpi v-for="k in liveKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
            </div>
            <details class="adv mt12">
              <summary>更多实时指标（TPOT P95 / 每卡吞吐 / 当前并发）</summary>
              <div class="adv-body">
                <div class="table-wrap">
                  <table class="table dense">
                    <thead><tr><th>指标</th><th class="num">当前值</th><th>口径</th></tr></thead>
                    <tbody>
                      <tr>
                        <td>TPOT P95 <MetricHelp :text="metricHelp.tpot" left /></td>
                        <td class="num">{{ runMetrics.tpotP95 == null ? '—' : fmtMs(runMetrics.tpotP95) }}</td>
                        <td class="small muted">{{ runMetrics.tpotP95 == null ? '未提供（最近 1 秒桶无样本）' : '最近 1 秒桶' }}</td>
                      </tr>
                      <tr>
                        <td>每卡吞吐 <MetricHelp :text="metricHelp.perGpu" left /></td>
                        <td class="num">{{ runMetrics.perGpu == null ? '—' : fmtNum(runMetrics.perGpu, 1) + ' tok/s' }}</td>
                        <td class="small muted">{{ runMetrics.gpuCount }} 卡归一</td>
                      </tr>
                      <tr>
                        <td>当前并发</td>
                        <td class="num">{{ runMetrics.concurrency == null ? '—' : runMetrics.concurrency }}</td>
                        <td class="small muted">{{ runMetrics.concurrency == null ? '未提供' : '当前子任务配置' }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </div>

          <div class="card card-pad">
            <SectionHead title="错误分类" :desc="'已采集窗口内失败 ' + errorTotal + ' 条'" />
            <div v-if="!errorRows.length" class="small muted">当前窗口内没有失败请求。</div>
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>错误类型</th><th class="num">次数</th><th class="num">占比</th></tr></thead>
                <tbody>
                  <tr v-for="r in errorRows" :key="r.key">
                    <td>{{ r.label }}</td>
                    <td class="num">{{ r.count }}</td>
                    <td class="num">{{ errorTotal ? fmtNum(r.count / errorTotal * 100, 1) + '%' : '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="grid g2">
            <div class="card card-pad">
              <SectionHead title="每秒 QPS 与成功率" />
              <ChartBox v-if="throughputOption" :option="throughputOption" height="230px" />
              <EmptyState v-else title="等待首批样本" desc="第一秒桶产生后开始绘制曲线。" />
            </div>
            <div class="card card-pad">
              <SectionHead title="TTFT / TPOT P95 与实际命中率" />
              <ChartBox v-if="latencyOption" :option="latencyOption" height="230px" />
              <EmptyState v-else title="等待首批样本" desc="第一秒桶产生后开始绘制曲线。" />
            </div>
          </div>

          <div v-if="currentKind === 'group'" class="card card-pad">
            <SectionHead title="子任务进度" desc="按矩阵顺序串行执行，失败策略见配置">
              <template #actions><StBadge status="unknown" :label="groupChildren.length + ' 个'" /></template>
            </SectionHead>
            <div class="flex-col" style="gap:6px;max-height:320px;overflow-y:auto">
              <div v-for="c in groupChildren" :key="c.id" class="flex between" style="gap:10px;padding:5px 0;border-bottom:1px dashed var(--border)">
                <div style="min-width:0">
                  <div class="small" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{{ c.name }}</div>
                  <div class="small muted">并发 {{ c.concurrency }} · 输入 {{ c.input_tokens }} · 输出 {{ c.max_tokens }} · 命中 {{ c.hit_rate }}%</div>
                </div>
                <div class="right nowrap">
                  <StBadge :status="badgeStatus(c.status)" />
                  <div class="small muted mono" style="margin-top:2px">{{ c.progress_pct == null ? '—' : fmtNum(c.progress_pct, 0) + '%' }}</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div v-else-if="phase === 'finished' && detailLoading && !detail" class="card card-pad">
          <LoadingBlock :rows="4" />
        </div>

        <div v-else-if="phase === 'finished' && detailError && !detail" class="card card-pad">
          <Callout tone="bad" title="任务详情加载失败">
            原因：{{ detailError }}。建议：确认平台进程仍在运行后重试；若持续失败，请到「报告」页刷新该任务。
            <div style="margin-top:8px"><button class="btn btn-sm" @click="reloadDetail">重试</button></div>
          </Callout>
        </div>

        <div v-else-if="phase === 'finished' && detail" class="flex-col" style="gap:16px">
          <div class="card card-pad">
            <SectionHead :title="detail.kind === 'group' ? '任务组报告' : '压测报告'"
              :desc="detail.name + ' · ' + detail.target_name + ' · 结束于 ' + fmtTime(detail.finished_at || detail.created_at) + '（本地时间）'">
              <template #actions>
                <StBadge :status="badgeStatus(detail.status)" />
                <StBadge status="unknown" :label="detail.time_slot || '未知时段'" />
                <StBadge v-if="detail.sample_sufficient === false" status="warn" label="样本量不足" />
                <StBadge v-if="detail.degraded" status="warn" label="桶级降级聚合" />
                <StBadge v-if="detail.circuit_breaker && detail.circuit_breaker.triggered" status="error" label="已熔断" />
              </template>
            </SectionHead>

            <Callout :tone="detail.kind === 'group' ? 'info' : (detail.sample_sufficient === false ? 'warn' : 'info')" title="结论">
              {{ conclusionText }}
            </Callout>

            <div class="kpi-grid mt12" v-if="detail.kind === 'group' ? groupKpis.length : detailKpis.length">
              <Kpi v-for="k in (detail.kind === 'group' ? groupKpis : detailKpis)" :key="k.label"
                :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
            </div>

            <div class="flex flex-wrap mt12" style="gap:6px">
              <button class="btn btn-sm btn-primary" @click="downloadReport('html')">下载 HTML 报告</button>
              <button class="btn btn-sm" @click="downloadReport('csv')">下载 CSV</button>
              <button class="btn btn-sm" @click="copyReportPath">复制报告路径</button>
              <button class="btn btn-sm" v-if="recommendationText" @click="copyRecommendation">一键复制推荐结论</button>
              <button class="btn btn-sm" @click="askRerun">复跑</button>
              <button class="btn btn-sm" @click="fillFromDetail">按此配置新建</button>
            </div>
            <div v-if="reportInfo" class="small muted mono mt8" style="word-break:break-all">报告路径：{{ reportInfo.html_path }}</div>
            <Callout v-if="detail.circuit_breaker && detail.circuit_breaker.triggered" tone="bad" title="本次任务被自动熔断终止" class="mt12">
              {{ detail.circuit_breaker.reason }}
            </Callout>
            <Callout v-if="detail.error_message" tone="warn" title="任务异常信息" class="mt12">{{ detail.error_message }}</Callout>
          </div>

          <div class="card card-pad" v-if="errorRows.length">
            <SectionHead title="错误分类" :desc="'失败合计 ' + errorTotal + ' 条；按类型归类，用于定位限流、超时与目标异常'" />
            <div class="table-wrap">
              <table class="table dense">
                <thead><tr><th>错误类型</th><th class="num">次数</th><th class="num">占比</th><th>样例信息</th></tr></thead>
                <tbody>
                  <tr v-for="r in errorRows" :key="r.key">
                    <td>{{ r.label }}</td>
                    <td class="num">{{ r.count }}</td>
                    <td class="num">{{ errorTotal ? fmtNum(r.count / errorTotal * 100, 1) + '%' : '—' }}</td>
                    <td class="small muted">{{ r.message || '未提供' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card card-pad" v-if="detail.diagnostics && detail.diagnostics.length">
            <SectionHead title="依据 · 诊断结论" desc="按严重程度排序；每条给出判定依据" />
            <div class="flex-col" style="gap:8px">
              <Callout v-for="(d, i) in detail.diagnostics" :key="i" :tone="diagClass(diagSeverity(d))" :title="diagTitle(d) + '（' + sevLabel(diagSeverity(d)) + '）'">
                <div v-if="diagDetailText(d)" class="small" style="margin-top:3px">{{ diagDetailText(d) }}</div>
              </Callout>
            </div>
          </div>

          <div class="card card-pad" v-if="summaryRows.length">
            <details class="adv">
              <summary>明细 · 指标汇总表（{{ detail.gpu_count || 1 }} 卡）</summary>
              <div class="adv-body">
                <div class="small muted mb8">分位数基于成功且非空样本（nearest-rank）；命中率主口径为响应 usage.cached_tokens；显示「—」表示未提供。</div>
                <div class="table-wrap">
                  <table class="table dense">
                    <thead><tr><th>指标</th><th class="num">数值</th><th>说明</th></tr></thead>
                    <tbody>
                      <tr v-for="row in summaryRows" :key="row.label">
                        <td class="nowrap">{{ row.label }} <MetricHelp v-if="row.help" :text="row.help" left /></td>
                        <td class="num mono">{{ row.value }}</td>
                        <td class="small muted">{{ row.sub }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </div>

          <div class="card card-pad" v-if="detail.kind !== 'group'">
            <details class="adv">
              <summary>明细 · 每秒曲线（QPS / TTFT P95 / 实际命中率）</summary>
              <div class="adv-body">
                <ChartBox v-if="throughputOption" :option="throughputOption" height="240px" />
                <EmptyState v-else title="无时间序列数据" desc="该任务没有可绘制的秒桶样本。" />
                <ChartBox v-if="latencyOption" :option="latencyOption" height="240px" style="margin-top:8px" />
              </div>
            </details>
          </div>

          <template v-if="detail.kind === 'group'">
            <div class="card card-pad">
              <SectionHead title="依据 · 分组曲线" desc="每卡吞吐 / QPS / TTFT P95 随并发的变化；拐点即扩容收益下降处" />
              <ChartBox v-if="groupCurveOption" :option="groupCurveOption" height="270px" />
              <EmptyState v-else title="暂无可绘制的分组曲线" desc="子任务缺少有效样本或全部失败时无法绘制。" />
              <Callout v-if="recommendationText" tone="info" title="推荐依据与建议" class="mt12">
                <div style="white-space:pre-line">{{ recommendationText }}</div>
              </Callout>
            </div>

            <div class="card card-pad">
              <SectionHead title="参数矩阵" desc="高亮行为推荐档位；样本不足的档位已标注且不参与推荐">
                <template #actions><StBadge status="unknown" :label="matrixRows.length + ' 个档位'" /></template>
              </SectionHead>
              <div class="table-wrap" v-if="matrixRows.length">
                <table class="table dense">
                  <thead>
                    <tr>
                      <th>档位</th><th>推荐</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">QPS</th>
                      <th class="num">每卡吞吐</th><th class="num">TTFT P95</th><th class="num">TPOT P95</th><th class="num">实际命中</th><th class="num">样本</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="r in matrixRows" :key="r.id" :class="{ selected: r.recommended }">
                      <td>
                        <div class="small cell-strong">{{ r.label }}</div>
                        <div class="small muted">输入 {{ r.input_tokens }} · 输出 {{ r.max_tokens }} · 命中 {{ r.hit_rate }}%</div>
                      </td>
                      <td>
                        <span v-if="!r.tags.length" class="small muted">—</span>
                        <span v-for="t in r.tags" :key="t.key" class="st" :class="t.cls" style="margin-right:4px">{{ t.label }}</span>
                      </td>
                      <td><StBadge :status="badgeStatus(r.status)" /></td>
                      <td class="num">{{ r.concurrency == null ? '—' : r.concurrency }}</td>
                      <td class="num">{{ fmtPct(r.success_rate, 1) }}</td>
                      <td class="num">{{ fmtNum(r.qps, 2) }}</td>
                      <td class="num">{{ r.per_gpu_gen_tps == null ? '—' : fmtNum(r.per_gpu_gen_tps, 1) + ' tok/s' }}</td>
                      <td class="num">{{ fmtMs(r.ttft_p95_ms) }}</td>
                      <td class="num">{{ fmtMs(r.tpot_p95_ms) }}</td>
                      <td class="num">{{ fmtPct(r.actual_hit_rate, 1) }}</td>
                      <td class="num">
                        <span :class="r.sample_sufficient ? '' : 'muted'">{{ r.sample_count == null ? '—' : r.sample_count }}</span>
                        <StBadge v-if="!r.sample_sufficient" status="warn" label="不足" style="margin-left:4px" />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <EmptyState v-else title="暂无子任务结果" desc="任务组子任务尚未落库，请稍后刷新。" />
            </div>
          </template>

          <div class="card card-pad">
            <details class="adv">
              <summary>明细 · 服务端指标前后对比（请求前后各抓取一次 /metrics，2 秒超时）</summary>
              <div class="adv-body">
                <div class="flex between mb8">
                  <span class="small muted">缺失指标显示「—」，不做推断。</span>
                  <StBadge :status="serverAvailable ? 'ok' : 'unknown'" :label="serverAvailable ? '已采集' : '不可用'" />
                </div>
                <Callout v-if="!serverAvailable" tone="info" title="未获取到服务端指标">
                  可能未启用 /metrics 或目标不支持。建议：在目标服务启动参数中开启 metrics 后重跑任务。
                </Callout>
                <div v-else class="table-wrap">
                  <table class="table dense">
                    <thead><tr><th>指标</th><th class="num">请求前</th><th class="num">请求后</th><th class="num">变化</th></tr></thead>
                    <tbody>
                      <tr v-for="r in serverRows" :key="r.key">
                        <td class="nowrap">{{ r.label }}</td>
                        <td class="num">{{ fmtNum(r.before, 2) }}</td>
                        <td class="num">{{ fmtNum(r.after, 2) }}</td>
                        <td class="num">{{ r.delta == null ? '—' : fmtNum(r.delta, 2) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <details class="adv mt12" v-if="serverAvailable && (serverHistRows.length || serverGroupRows.length || serverFamilyRows.length)">
                  <summary>全量指标明细（直方图分位数、分组与指标族）</summary>
                  <div class="adv-body flex-col" style="gap:12px">
                    <div v-if="serverCacheText" class="small muted">cache_config：{{ serverCacheText }}</div>
                    <div v-for="(g, i) in serverGroupRows" :key="i" class="small"><b>{{ g.label }}：</b>{{ g.text }}</div>
                    <div v-if="serverHistRows.length" class="table-wrap">
                      <table class="table dense">
                        <thead><tr><th>直方图（压测后）</th><th class="num">均值</th><th class="num">P50</th><th class="num">P95</th><th class="num">P99</th><th class="num">样本</th></tr></thead>
                        <tbody>
                          <tr v-for="h in serverHistRows" :key="h.name">
                            <td class="mono small">{{ h.name }}</td>
                            <td class="num">{{ fmtNum(h.avg, 4) }}</td>
                            <td class="num">{{ fmtNum(h.p50, 4) }}</td>
                            <td class="num">{{ fmtNum(h.p95, 4) }}</td>
                            <td class="num">{{ fmtNum(h.p99, 4) }}</td>
                            <td class="num">{{ fmtNum(h.count, 0) }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div v-if="serverFamilyRows.length" class="table-wrap" style="max-height:240px;overflow-y:auto">
                      <table class="table dense">
                        <thead><tr><th>其余指标族</th><th>类型</th><th class="num">样本</th><th class="num">合计</th><th class="num">均值</th><th class="num">最大</th></tr></thead>
                        <tbody>
                          <tr v-for="f in serverFamilyRows" :key="f.name">
                            <td class="mono small">{{ f.name }}</td>
                            <td class="small">{{ f.type || '—' }}</td>
                            <td class="num">{{ fmtNum(f.samples, 0) }}</td>
                            <td class="num">{{ fmtNum(f.sum, 2) }}</td>
                            <td class="num">{{ fmtNum(f.avg, 2) }}</td>
                            <td class="num">{{ fmtNum(f.max, 2) }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div class="small muted">服务端 /metrics 原样解析（实例级口径，可能包含其他业务流量）；缺失项显示 —。</div>
                  </div>
                </details>
              </div>
            </details>
          </div>
        </div>

        <div v-else class="card result-placeholder">
          <div class="ph-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 17 L9 10 L13 13 L20 5"/><path d="M4 20h16"/></svg>
          </div>
          <h3>准备开始一轮压测</h3>
          <p>压测会持续向目标施压并采样，运行结束后自动生成诊断、SLO 判定与 HTML/CSV 报告。建议先用低并发短时长确认连通性，再做容量矩阵。</p>
          <div class="section-steps mt20">
            <div class="step">
              <div class="step-num">1</div>
              <div class="step-title">选择目标与档位</div>
              <div class="step-desc">确认卡数与最大上下文；单任务填并发，任务组填矩阵</div>
            </div>
            <div class="step">
              <div class="step-num">2</div>
              <div class="step-title">确认摘要后启动</div>
              <div class="step-desc">启动前二次确认并发、QPS 与预计规模，运行中可紧急停止</div>
            </div>
            <div class="step">
              <div class="step-num">3</div>
              <div class="step-title">查看诊断与报告</div>
              <div class="step-desc">结束后查看最佳并发、最大安全并发与吞吐拐点，可导出报告</div>
            </div>
          </div>
          <Callout tone="info" title="实时通道说明" class="mt20">
            实时数据来自 WebSocket（断线 2 秒自动重连），断线期间降级为每 2 秒轮询任务详情，同一任务不会重复启动。
          </Callout>
        </div>
      </div>
    </div>

    <ConfirmDialog v-if="confirmState.open" :title="confirmState.title" :message="confirmState.message"
      :danger="confirmState.danger" :loading="confirmState.loading"
      :confirm-text="confirmState.kind === 'cancel' ? '确认停止' : (confirmState.kind === 'rerun' ? '确认复跑' : '确认启动')"
      @cancel="confirmState.open = false" @confirm="confirmOk" />
  </div>`},{ref:__,reactive:e1,computed:t1,onMounted:n1,watch:r1}=window.Vue,i1={concurrency:[`并发`,`并发不同会直接改变排队与吞吐，指标差异不可归因于时段。`],input_tokens:[`输入长度`,`输入长度影响 Prefill 耗时与 TTFT。`],max_tokens:[`输出长度`,`输出长度影响 Decode 耗时、TPOT 与总吞吐。`],hit_rate:[`理论命中率`,`命中率档位不同会改变缓存命中与 TTFT。`],stream:[`流式`,`流式与非流式的 TTFT/TPOT 口径不同，不可直接比较。`],qps_limit:[`QPS 上限`,`限速会限制实际并发压力。`],ramp_up_sec:[`斜坡升温`,`斜坡会改变前段样本的负载水平。`],warmup_count:[`预热请求数`,`预热影响缓存就绪状态与前段命中率。`],block_size:[`Block 大小`,`block 大小影响理论命中率计算口径。`]};function a1(e){let t=i1[e];return t?t[0]:e}function o1(e){return e===`circuit_open`?`error`:e||`unknown`}var s1={success:`成功`,partial:`部分成功`,failed:`失败`,cancelled:`已取消`,interrupted:`已中断`,circuit_open:`已熔断`,running:`运行中`,queued:`排队中`,skipped:`已跳过`,unknown:`未知`};function c1(e){return s1[e]||e||`未知`}var l1={components:{ConfirmDialog:an,ChartBox:sn,EmptyState:cn,LoadingBlock:ln,StBadge:lr,Kpi:ur,PageHead:dr,SectionHead:$,FilterBar:fr,Callout:pr,Drawer:mr},props:{query:{type:Object,default:()=>({})}},setup(e){let t=__([]),n=__([]),r=__(0),i=__(0),a=__(!0),o=__(``),s=e1({target_id:``,status:``,kind:``,keyword:``}),c=e1({open:!1,loading:!1,error:``,record:null,report:null,reportBusy:!1}),l=__(``),u=e1({open:!1,record:null,loading:!1}),d=e1({open:!1,record:null,loading:!1}),f=__([]),p=__(``),m=!1,h=[[`success`,`成功`],[`partial`,`部分成功`],[`failed`,`失败`],[`cancelled`,`已取消`],[`interrupted`,`已中断`],[`circuit_open`,`已熔断`],[`running`,`运行中`],[`queued`,`排队中`]];async function g(){try{let e=await K.get(`/api/targets`);t.value=e.items||[]}catch{}}function _(){let e=new URLSearchParams;return e.set(`limit`,`20`),e.set(`offset`,String(i.value*20)),s.target_id&&e.set(`target_id`,s.target_id),s.status&&e.set(`status`,s.status),s.kind&&e.set(`kind`,s.kind),s.keyword&&String(s.keyword).trim()&&e.set(`keyword`,String(s.keyword).trim()),e.toString()}async function v(){a.value=!0,o.value=``;try{let e=await K.get(`/api/stress/tasks?`+_());n.value=e.items||[],r.value=e.total||0}catch(e){o.value=Z(e),n.value=[],r.value=0}finally{a.value=!1}}function y(){if(!m)return;let e=new URLSearchParams;s.target_id&&e.set(`target_id`,s.target_id),s.status&&e.set(`status`,s.status),s.kind&&e.set(`kind`,s.kind);let t=String(s.keyword||``).trim();t&&e.set(`keyword`,t),i.value>0&&e.set(`page`,String(i.value+1)),c.open&&w&&e.set(`open`,String(w));let n=`#/reports${e.toString()?`?`+e.toString():``}`;(window.location.hash||``).split(`?`)[0]===`#/reports`&&window.location.hash!==n&&window.history.replaceState(null,``,n)}function b(){i.value=0,v(),y()}r1(()=>[s.target_id,s.status,s.kind],()=>{m&&b()});let x=null;r1(()=>s.keyword,()=>{m&&(x&&clearTimeout(x),x=setTimeout(()=>b(),300))});let S=t1(()=>n.value.map(e=>{let t=e.summary||{};return{raw:e,id:e.id,name:e.name||`（未命名）`,kind:e.kind,kindLabel:e.kind===`group`?`任务组`:`单任务`,target_name:e.target_name||``,model_name:e.model_name||``,status:e.status,concurrency:e.concurrency,gpu_count:e.gpu_count||1,success_rate:t.success_rate,qps:t.qps,per_gpu_gen_tps:t.per_gpu_gen_tps,sample_count:e.sample_count,sample_sufficient:e.sample_sufficient,time_slot:e.time_slot,created_at:e.created_at,duration_sec:e.duration_sec,selectable:e.status!==`running`}})),C=t1(()=>Math.max(1,Math.ceil(r.value/20))),w=``;async function T(e){w=e,c.open=!0,c.loading=!0,c.error=``,c.record=null,c.report=null,y();try{c.record=await K.get(`/api/stress/tasks/`+e)}catch(e){c.error=Z(e),J(Z(e),`error`)}finally{c.loading=!1}}function E(){c.open=!1,w=``,y()}let D=t1(()=>{if(c.report&&c.report.html_path)return c.report.html_path;let e=c.record;return e&&e.report_html_path?e.report_html_path:``}),O=t1(()=>c.report&&c.report.reports_dir?c.report.reports_dir:``),k=t1(()=>{let e=c.record;return(e&&e.diagnostics?e.diagnostics:[]).map(e=>typeof e==`string`?{severity:`info`,title:e,detail:``}:{severity:e.severity||`info`,title:e.title||`诊断`,detail:e.detail||``})}),A=t1(()=>{let e=c.record;if(!e||e.kind!==`group`)return[];let t=e.summary&&e.summary.recommendation||e.recommendation||{};return[].concat(t.reasons||[],t.suggestions||[])}),j=t1(()=>{let e=c.record;if(!e)return[];let t=e.summary||{};return e.kind===`group`?[{label:`子任务数`,value:String((t.rows||[]).length||(e.children||[]).length||0),sub:`矩阵展开后的档位数量`},{label:`总样本量`,value:String(e.sample_count||0),sub:e.sample_sufficient?`样本量充足`:`样本量不足`},{label:`最佳并发`,value:M(t,`best_concurrency`),sub:`满足 SLO 且每卡吞吐最高`},{label:`最大安全并发`,value:M(t,`max_safe_concurrency`),sub:`成功率达标最高档位`},{label:`吞吐拐点`,value:M(t,`knee`),sub:`增益 <10% 且 TTFT 上升 >20%`},{label:`总时长`,value:hn(e.duration_sec||0),sub:`各子任务累计正式耗时`}]:[{label:`成功率`,value:un(t.success_rate,2),sub:`${t.success_count||0} / ${t.total_count||0} 成功`},{label:`QPS`,value:X(t.qps,3),sub:`成功请求 / 正式耗时`},{label:`TTFT P50 / P95 / P99`,value:`${Y(t.ttft_p50_ms)} / ${Y(t.ttft_p95_ms)} / ${Y(t.ttft_p99_ms)}`,sub:`仅流式可测`},{label:`TPOT P50 / P95 / P99`,value:`${Y(t.tpot_p50_ms)} / ${Y(t.tpot_p95_ms)} / ${Y(t.tpot_p99_ms)}`,sub:`毫秒/输出 Token`},{label:`E2E P95`,value:Y(t.e2e_p95_ms),sub:`端到端延迟`},{label:`输出吞吐`,value:`${X(t.generation_tps,2)} tok/s`,sub:`每卡 ${X(t.per_gpu_gen_tps,2)} tok/s`},{label:`理论 / 实际命中率`,value:`${un(t.theoretical_hit_rate,2)} / ${un(t.actual_hit_rate,2)}`,sub:t.actual_hit_rate_source||`无数据`},{label:`样本量`,value:String(t.total_count||e.sample_count||0),sub:e.sample_sufficient?`样本量充足`:`低于最小样本量，仅供参考`}]});function M(e,t){let n=e&&e.recommendation||{};if(t===`knee`)return n.knee?String(n.knee.concurrency):`未出现`;let r=n[t];return r==null?`—`:String(r)}let N=t1(()=>{let e=c.record;return!e||e.kind!==`group`?[]:(e.summary||{}).rows||[]}),P=t1(()=>{let e=c.record,t=e&&e.timeseries?e.timeseries:[];return t.length?{tooltip:{trigger:`axis`},legend:{top:0,icon:`roundRect`,itemWidth:10,itemHeight:10,textStyle:{color:`#64748b`,fontSize:12}},grid:{left:12,right:20,top:40,bottom:8,containLabel:!0},xAxis:{type:`value`,name:`秒`,min:0,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLine:{lineStyle:{color:`#e2e8f0`}},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}},yAxis:[{type:`value`,name:`ms`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}},{type:`value`,name:`QPS / %`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}}],series:[{name:`TTFT P95`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2.2},color:`#2563eb`,data:t.map(e=>[e.t,e.ttft_p95_ms])},{name:`QPS`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2},color:`#0d9488`,yAxisIndex:1,data:t.map(e=>[e.t,e.qps])},{name:`实际命中率`,type:`line`,smooth:!0,symbol:`none`,lineStyle:{width:2},color:`#f59e0b`,yAxisIndex:1,data:t.map(e=>[e.t,e.actual_hit_rate])}]}:null});function F(e){try{let t=document.createElement(`textarea`);t.value=e,document.body.appendChild(t),t.select(),document.execCommand(`copy`),t.remove(),J(`已复制到剪贴板`)}catch{J(`复制失败，请手动选择文本`,`warn`)}}function I(){let e=f.value.filter(Boolean);window.location.hash=e.length>=2?`#/stress-compare?ids=${e.map(encodeURIComponent).join(`,`)}`:`#/stress-compare`}return n1(async()=>{let t=e.query||{};if(t.compare){let e=String(t.compare).split(`,`).filter(e=>e.length);if(e.length>=2&&e.length<=4){window.location.hash=`#/stress-compare?ids=`+e.map(encodeURIComponent).join(`,`);return}}t.target_id&&(s.target_id=String(t.target_id)),t.status&&(s.status=String(t.status)),t.kind&&(s.kind=String(t.kind)),t.keyword&&(s.keyword=String(t.keyword));let n=Number(t.page);Number.isFinite(n)&&n>1&&(i.value=Math.floor(n)-1),await Promise.all([g(),v()]),m=!0,t.open&&T(String(t.open))}),{targets:t,items:n,total:r,page:i,pageSize:20,loading:a,error:o,filters:s,detail:c,delState:u,rerunState:d,downloading:l,selected:f,STATUS_OPTIONS:h,rows:S,totalPages:C,reportPath:D,reportDir:O,detailSummaryRows:j,detailGroupRows:N,detailChartOption:P,detailDiagnostics:k,detailSuggestions:A,diagClass:function(e){return e===`critical`?`bad`:e===`warning`?`warn`:`info`},loadList:v,applyFilters:b,nextPage:function(){(i.value+1)*20<r.value&&(i.value++,v(),y())},prevPage:function(){i.value>0&&(i.value--,v(),y())},openDetail:T,closeDetail:E,refreshReportPath:async function(){if(c.record){c.reportBusy=!0;try{c.report=await K.get(`/api/stress/tasks/${c.record.id}/report/info`),J(`报告路径已刷新`)}catch(e){J(Z(e),`error`)}finally{c.reportBusy=!1}}},retryDetail:function(){w&&T(w)},toggleSelect:function(e){let t=f.value.indexOf(e);t>=0?f.value.splice(t,1):f.value.length>=4?J(`最多选择 4 个任务进行对比`,`warn`):f.value.push(e)},clearSelect:function(){f.value=[]},compareWithPeer:async function(e){if(!p.value){p.value=e.id;try{let t=await K.get(`/api/stress/tasks/${encodeURIComponent(e.id)}/similar`),n=t&&t.peer;if(!n||!n.id){J(t&&t.reason||`没有找到同配置的已完成任务，可手动勾选对比`,`warn`);return}if(f.value=[e.id,n.id],t.exact)J(`已匹配同配置任务：${n.name}`);else{let e=(t.config_diffs||[]).map(e=>a1(e)).join(`、`);J(`未找到完全同配置，已选最接近的「${n.name}」（差异：${e}）`,`warn`)}I()}catch(e){J(Z(e),`error`)}finally{p.value=``}}},peerBusy:p,exportTasks:async function(){let e=_().replace(/(^|&)limit=[^&]*/,``).replace(/(^|&)offset=[^&]*/,``).replace(/^&|&$/g,``);try{J(`已导出：${await K.download(`/api/stress/tasks.csv`+(e?`?`+e:``),{fallbackName:`stress-tasks.csv`})}`)}catch(e){J(Z(e),`error`)}},download:async function(e,t){let n=`${e}:${t}`;if(!l.value){l.value=n;try{J(`已开始下载 `+await K.download(`/api/stress/tasks/${e}/report?format=${t}`,{fallbackName:t===`html`?`stress-report.html`:`stress-report.csv`}))}catch(e){J(Z(e),`error`,5e3)}finally{l.value=``}}},isDownloading:function(e,t){return l.value===`${e}:${t}`},askRerun:function(e){d.open=!0,d.record=e},confirmRerun:async function(){if(d.record){d.loading=!0;try{await K.post(`/api/stress/tasks/${d.record.id}/rerun`,{}),J(`已按原配置重新启动，可到「压测」页查看实时进度`),d.open=!1,await v()}catch(e){J(Z(e),`error`,5e3)}finally{d.loading=!1}}},askDelete:function(e){u.open=!0,u.record=e},confirmDelete:async function(){if(u.record){u.loading=!0;try{await K.del(`/api/stress/tasks/`+u.record.id),J(`压测任务已删除`);let e=f.value.indexOf(u.record.id);e>=0&&f.value.splice(e,1),c.open&&c.record&&c.record.id===u.record.id&&E(),u.open=!1,await v()}catch(e){J(Z(e),`error`,5e3)}finally{u.loading=!1}}},copyText:function(e){let t=String(e??``);t?navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t).then(()=>J(`已复制到剪贴板`)).catch(()=>F(t)):F(t):J(`暂无可复制内容`,`warn`)},goComparePage:I,goStress:()=>{window.location.hash=`#/stress`},goStressSettings:()=>{window.location.hash=`#/stress-settings`},fmtMs:Y,fmtNum:X,fmtPct:un,fmtTime:pn,fmtDuration:hn,slotBadgeClass:gn,badgeStatus:o1,detailConclusion:t1(()=>{let e=c.record;if(!e)return``;let t=e.summary||{};if(e.kind===`group`){let n=t.recommendation||e.recommendation||{},r=[];return n.best_concurrency!=null&&r.push(`建议生产并发取 ${n.best_concurrency}`),n.max_safe_concurrency!=null&&r.push(`安全上限 ${n.max_safe_concurrency}`),n.knee&&n.knee.concurrency!=null&&r.push(`超过 ${n.knee.concurrency} 并发后扩容收益下降`),r.length?r.join(`，`)+`。`:`未能给出推荐并发：请检查各档位样本量与失败原因。`}return t.success_rate==null?`该任务没有可用于统计的样本。`:t.success_rate>=99?`本轮 ${t.total_count||0} 条请求全部达标，成功率 ${un(t.success_rate,2)}。`:`本轮成功率 ${un(t.success_rate,2)}，存在 ${(t.total_count||0)-(t.success_count||0)} 条失败请求。`}),detailKpis:t1(()=>{let e=c.record;if(!e)return[];let t=e.summary||{},n=e.sample_sufficient===!1?`样本量不足，结论仅供参考`:`样本量充足`;if(e.kind===`group`){let r=t.recommendation||e.recommendation||{},i=r.per_gpu||{};return[{label:`最佳并发`,value:r.best_concurrency==null?null:String(r.best_concurrency),unit:`并发`,tip:`满足 SLO 且每卡吞吐最高的档位。`,sub:`满足 SLO 且每卡吞吐最高`,tone:`ok`},{label:`最大安全并发`,value:r.max_safe_concurrency==null?null:String(r.max_safe_concurrency),unit:`并发`,tip:`成功率仍达标的最高并发档位。`,sub:`成功率达标最高档位`,tone:``},{label:`吞吐拐点`,value:r.knee&&r.knee.concurrency!=null?String(r.knee.concurrency):null,unit:`并发`,tip:`吞吐增益 <10% 且 TTFT 上升 >20% 的档位。`,sub:r.knee?`增益 <10% 且 TTFT 上升 >20%`:`未出现明显拐点`,tone:``},{label:`每卡推荐并发`,value:i.best_concurrency_per_gpu==null?null:X(i.best_concurrency_per_gpu,2),unit:`并发/卡`,tip:`最佳并发 ÷ 目标 GPU 卡数快照。`,sub:`${i.gpu_count||e.gpu_count||1} 卡归一`,tone:``},{label:`总样本量`,value:e.sample_count==null?null:String(e.sample_count),unit:`条`,tip:`各档位样本量之和；单档不足时不参与推荐。`,sub:n,tone:e.sample_sufficient===!1?`warn`:``}]}let r=t.success_rate==null?null:Number(t.success_rate);return[{label:`成功率`,value:r,unit:`%`,tip:`成功请求数 / 本轮总请求数。`,sub:`${t.success_count||0} / ${t.total_count||0} 成功`,tone:r===null?``:r>=99?`ok`:r>=90?`warn`:`bad`},{label:`QPS`,value:t.qps==null?null:Number(t.qps),unit:`请求/秒`,tip:`成功请求数 / 正式耗时（秒）。`,sub:`成功请求 / 正式耗时`,tone:``},{label:`TTFT P95`,value:t.ttft_p95_ms==null?null:Number(t.ttft_p95_ms),unit:`ms`,tip:`首 Token 延迟 P95；仅流式可测。`,sub:t.ttft_p95_ms==null?`未提供（非流式或无成功样本）`:`P50 ${Y(t.ttft_p50_ms)} · P99 ${Y(t.ttft_p99_ms)}`,tone:``},{label:`输出吞吐`,value:t.generation_tps==null?null:Number(t.generation_tps),unit:`tok/s`,tip:`输出 Token 总数 / 正式耗时。`,sub:t.generation_tps==null?`未提供（无输出 Token 样本）`:`每卡 ${X(t.per_gpu_gen_tps,2)} tok/s`,tone:``},{label:`实际命中率`,value:t.actual_hit_rate==null?null:Number(t.actual_hit_rate),unit:`%`,tip:`主口径为响应 usage.cached_tokens；不可用时降级为 Prometheus 口径并标注。`,sub:t.actual_hit_rate==null?`未提供（目标未返回 cached_tokens）`:`理论 ${un(t.theoretical_hit_rate,2)} · 来源 ${t.actual_hit_rate_source||`未提供`}`,tone:``},{label:`样本量`,value:t.total_count==null?null:String(t.total_count),unit:`条`,tip:`样本量不足时结论仅供参考。`,sub:n,tone:e.sample_sufficient===!1?`warn`:``}]}),statusLabel:c1}},template:`
  <div class="fade-in reports-page">
    <PageHead title="压测总览" desc="压测任务总览、历史查询、报告导出与横向对比（仅压测数据）；详情在右侧抽屉呈现，报告可一键导出。">
      <template #actions>
        <button class="btn" @click="applyFilters">刷新</button>
        <button class="btn" @click="exportTasks">导出 CSV</button>
        <button class="btn btn-ghost" @click="goStressSettings">压测设置</button>
        <button class="btn btn-primary" :disabled="selected.length < 2" @click="goComparePage">对比分析（{{ selected.length }}）</button>
      </template>
    </PageHead>

    <FilterBar>
      <span class="filter-label">筛选</span>
      <input class="input filter-grow" v-model="filters.keyword" placeholder="检索名称 / 目标 / 模型" />
      <select class="input" v-model="filters.target_id" style="width:190px" aria-label="按模型目标筛选报告">
        <option value="">全部目标</option>
        <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name }}</option>
      </select>
      <select class="input" v-model="filters.kind" style="width:118px" aria-label="按任务类型筛选报告">
        <option value="">全部类型</option>
        <option value="single">单任务</option>
        <option value="group">任务组</option>
      </select>
      <select class="input" v-model="filters.status" style="width:128px" aria-label="按任务状态筛选报告">
        <option value="">全部状态</option>
        <option v-for="s in STATUS_OPTIONS" :key="s[0]" :value="s[0]">{{ s[1] }}</option>
      </select>
    </FilterBar>

    <div class="card card-pad">
      <SectionHead title="压测记录"
        :desc="'共 ' + total + ' 条 · 第 ' + (page + 1) + ' / ' + totalPages + ' 页' + (filters.keyword ? ' · 名称检索「' + filters.keyword + '」' : '')">
        <template #actions>
          <StBadge v-if="selected.length" status="unknown" :label="'已选 ' + selected.length + ' / 4'" />
          <button class="btn btn-sm btn-ghost" v-if="selected.length" @click="clearSelect">清空选择</button>
        </template>
      </SectionHead>

      <Callout v-if="error" tone="bad" title="记录加载失败" class="mb12">
        原因：{{ error }}。建议：确认平台进程仍在运行后重试；若筛选条件过严，可先清空筛选。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="loadList">重试</button></div>
      </Callout>
      <div v-if="loading"><LoadingBlock :rows="4" /></div>
      <EmptyState v-else-if="!rows.length" title="暂无压测记录" desc="到「压测」页发起单任务或参数矩阵，结束后会自动出现在这里。">
        <button class="btn btn-primary" @click="goStress">去压测</button>
      </EmptyState>
      <template v-else>
        <div class="table-wrap">
          <table class="table dense">
            <thead>
              <tr>
                <th style="width:34px"></th><th>名称 / 模型与目标</th><th>类型</th><th>状态</th><th class="num">并发</th>
                <th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th class="num">样本</th><th>创建时间 / 时段</th><th class="actions-col"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id" class="table-click" @click="openDetail(row.id)">
                <td @click.stop>
                  <input type="checkbox" :checked="selected.indexOf(row.id) >= 0" :disabled="!row.selectable" @change="toggleSelect(row.id)" :aria-label="'选择报告 ' + (row.name || row.id)" />
                </td>
                <td>
                  <div class="cell-strong truncate" :title="row.name">{{ row.name }}</div>
                  <div class="small muted mono truncate" :title="row.model_name + (row.target_name ? ' · ' + row.target_name : '')">{{ row.model_name }}<template v-if="row.target_name"> · {{ row.target_name }}</template></div>
                </td>
                <td><span class="badge" :class="row.kind === 'group' ? 'badge-purple' : 'badge-info'">{{ row.kindLabel }}</span></td>
                <td><StBadge :status="badgeStatus(row.status)" :label="statusLabel(row.status)" /></td>
                <td class="num">{{ row.concurrency == null ? '—' : row.concurrency }}</td>
                <td class="num">{{ fmtPct(row.success_rate, 1) }}</td>
                <td class="num">{{ fmtNum(row.qps, 2) }}</td>
                <td class="num">{{ fmtNum(row.per_gpu_gen_tps, 1) }}</td>
                <td class="num">
                  <span :class="row.sample_sufficient ? '' : 'muted'">{{ row.sample_count || 0 }}</span>
                  <span v-if="!row.sample_sufficient" class="badge badge-warning" style="margin-left:4px">不足</span>
                </td>
                <td class="nowrap">
                  <div class="mono small">{{ fmtTime(row.created_at) }}</div>
                  <span class="badge" :class="slotBadgeClass(row.time_slot)" style="margin-top:2px">{{ row.time_slot || '—' }}</span>
                </td>
                <td class="actions-col" @click.stop>
                  <div class="flex" style="gap:4px;justify-content:flex-end">
                    <button class="btn btn-sm btn-ghost" @click="openDetail(row.id)">详情</button>
                    <button class="btn btn-sm btn-ghost" :disabled="!!peerBusy || !row.selectable" @click="compareWithPeer(row)">
                      <span v-if="peerBusy === row.id" class="spinner"></span>同配置对比
                    </button>
                    <button class="btn btn-sm btn-ghost" @click="download(row.id, 'html')" :disabled="!!downloading">
                      <span v-if="isDownloading(row.id, 'html')" class="spinner"></span>HTML
                    </button>
                    <button class="btn btn-sm btn-ghost" @click="download(row.id, 'csv')" :disabled="!!downloading">
                      <span v-if="isDownloading(row.id, 'csv')" class="spinner"></span>CSV
                    </button>
                    <button class="btn btn-sm btn-ghost" @click="askRerun(row.raw)">复跑</button>
                    <button class="btn btn-sm btn-ghost" style="color:var(--danger)" @click="askDelete(row.raw)">删除</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="flex between mt12">
          <span class="small muted">每页 {{ pageSize }} 条 · 成功/失败等状态均可勾选对比（运行中除外）</span>
          <div class="flex">
            <button class="btn btn-sm" @click="prevPage" :disabled="page === 0">上一页</button>
            <span class="small muted" style="padding:0 8px">{{ page + 1 }} / {{ totalPages }}</span>
            <button class="btn btn-sm" @click="nextPage" :disabled="(page + 1) * pageSize >= total">下一页</button>
          </div>
        </div>
      </template>
    </div>

    <Drawer v-if="detail.open" title="压测报告" size="wide"
      :subtitle="detail.record ? (detail.record.name + ' · ' + (detail.record.target_name || '') + ' · ' + fmtTime(detail.record.finished_at || detail.record.created_at) + '（本地时间）') : '加载中…'"
      @close="closeDetail">
      <div v-if="detail.loading"><LoadingBlock :rows="5" /></div>
      <Callout v-else-if="detail.error" tone="bad" title="任务详情加载失败">
        原因：{{ detail.error }}。建议：确认平台进程仍在运行后重试；若任务已被删除，请关闭后刷新列表。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="retryDetail">重试</button></div>
      </Callout>
      <div v-else-if="detail.record" class="flex-col" style="gap:16px">
        <div class="flex flex-wrap" style="gap:6px">
          <StBadge :status="badgeStatus(detail.record.status)" :label="statusLabel(detail.record.status)" />
          <StBadge status="unknown" :label="detail.record.kind === 'group' ? '任务组' : '单任务'" />
          <StBadge status="unknown" :label="detail.record.time_slot || '未知时段'" />
          <StBadge status="unknown" :label="(detail.record.gpu_count || 1) + ' 卡'" />
          <StBadge :status="detail.record.sample_sufficient ? 'ok' : 'warn'" :label="detail.record.sample_sufficient ? '样本充足' : '样本不足'" />
          <StBadge v-if="detail.record.degraded" status="warn" label="桶级降级聚合" />
        </div>

        <Callout :tone="detail.record.sample_sufficient === false ? 'warn' : 'info'" title="结论">
          {{ detailConclusion }}
          <div class="small muted" style="margin-top:4px">
            {{ detail.record.target_name }} · {{ detail.record.model_name }} · 并发 {{ detail.record.concurrency == null ? '—' : detail.record.concurrency }} · 时长 {{ fmtDuration(detail.record.duration_sec || 0) }}
          </div>
        </Callout>

        <div class="card card-pad">
          <SectionHead title="关键指标" desc="显示「—」表示目标未提供该指标，不等于 0；样本不足时结论仅供参考" />
          <div class="kpi-grid">
            <Kpi v-for="k in detailKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
          </div>
        </div>

        <div class="card card-pad" v-if="detailDiagnostics.length || detailSuggestions.length">
          <SectionHead title="依据 · 诊断与建议" />
          <div class="flex-col" style="gap:8px">
            <Callout v-for="(d, i) in detailDiagnostics" :key="i" :tone="diagClass(d.severity)" :title="d.title">
              <div v-if="d.detail" class="small" style="margin-top:3px">{{ d.detail }}</div>
            </Callout>
            <Callout v-for="(s, i) in detailSuggestions" :key="'s' + i" tone="info" title="建议">{{ s }}</Callout>
          </div>
        </div>

        <div class="card card-pad">
          <details class="adv">
            <summary>明细 · 指标汇总表</summary>
            <div class="adv-body">
              <div class="table-wrap">
                <table class="table dense">
                  <thead><tr><th>指标</th><th class="num">数值</th><th>说明</th></tr></thead>
                  <tbody>
                    <tr v-for="row in detailSummaryRows" :key="row.label">
                      <td class="nowrap">{{ row.label }}</td>
                      <td class="num mono">{{ row.value }}</td>
                      <td class="small muted">{{ row.sub }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </div>

        <div class="card card-pad" v-if="detailChartOption">
          <details class="adv">
            <summary>明细 · 时间序列（TTFT P95 / QPS / 实际命中率）</summary>
            <div class="adv-body"><ChartBox :option="detailChartOption" height="250px" /></div>
          </details>
        </div>
        <Callout v-else-if="detail.record.kind !== 'group'" tone="info" title="无时间序列数据">
          该任务没有时间序列数据（可能未产生成功样本）。
        </Callout>

        <div class="card card-pad" v-if="detailGroupRows.length">
          <SectionHead title="参数矩阵" desc="样本不足的档位不参与推荐" />
          <div class="table-wrap">
            <table class="table dense">
              <thead>
                <tr><th>档位</th><th>状态</th><th class="num">并发</th><th class="num">成功率</th><th class="num">QPS</th><th class="num">每卡吞吐</th><th class="num">TTFT P95</th><th class="num">TPOT P95</th><th class="num">实际命中</th><th class="num">样本</th></tr>
              </thead>
              <tbody>
                <tr v-for="r in detailGroupRows" :key="r.id">
                  <td>
                    <div class="small cell-strong">{{ r.label }}</div>
                    <div class="small muted">输入 {{ r.input_tokens }} · 输出 {{ r.max_tokens }} · 命中 {{ r.hit_rate }}%</div>
                  </td>
                  <td><StBadge :status="badgeStatus(r.status)" :label="statusLabel(r.status)" /></td>
                  <td class="num">{{ r.concurrency == null ? '—' : r.concurrency }}</td>
                  <td class="num">{{ fmtPct(r.success_rate, 1) }}</td>
                  <td class="num">{{ fmtNum(r.qps, 2) }}</td>
                  <td class="num">{{ fmtNum(r.per_gpu_gen_tps, 1) }}</td>
                  <td class="num">{{ fmtMs(r.ttft_p95_ms) }}</td>
                  <td class="num">{{ fmtMs(r.tpot_p95_ms) }}</td>
                  <td class="num">{{ fmtPct(r.actual_hit_rate, 1) }}</td>
                  <td class="num">
                    <span :class="r.sample_sufficient ? '' : 'muted'">{{ r.sample_count == null ? '—' : r.sample_count }}</span>
                    <StBadge v-if="r.sample_sufficient === false" status="warn" label="不足" style="margin-left:4px" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card card-pad">
          <SectionHead title="报告导出" desc="HTML/CSV 生成在数据目录 reports 下；路径可直接复制">
            <template #actions>
              <button class="btn btn-sm" @click="refreshReportPath" :disabled="detail.reportBusy">
                <span v-if="detail.reportBusy" class="spinner"></span>{{ detail.reportBusy ? '生成中' : '生成 / 刷新路径' }}
              </button>
            </template>
          </SectionHead>
          <div v-if="reportPath" class="small mono" style="word-break:break-all">{{ reportPath }}</div>
          <div v-else class="small muted">尚未生成报告文件，点击右上角按钮生成。</div>
          <div v-if="reportDir" class="small muted mt8" style="word-break:break-all">目录：{{ reportDir }}</div>
          <div class="flex flex-wrap mt12" style="gap:6px">
            <button class="btn btn-sm" @click="copyText(reportPath)">复制路径</button>
            <button class="btn btn-sm" @click="download(detail.record.id, 'html')" :disabled="!!downloading">
              <span v-if="isDownloading(detail.record.id, 'html')" class="spinner"></span>下载 HTML
            </button>
            <button class="btn btn-sm" @click="download(detail.record.id, 'csv')" :disabled="!!downloading">
              <span v-if="isDownloading(detail.record.id, 'csv')" class="spinner"></span>下载 CSV
            </button>
          </div>
        </div>
      </div>
      <template #footer>
        <button class="btn btn-danger" v-if="detail.record" @click="askDelete(detail.record)">删除该任务</button>
        <button class="btn" v-if="detail.record" @click="askRerun(detail.record)">复跑</button>
        <button class="btn btn-primary" @click="detail.open = false">关闭</button>
      </template>
    </Drawer>


    <ConfirmDialog v-if="delState.open" title="删除压测任务" danger :loading="delState.loading" confirm-text="确认删除"
      :message="'确定删除该压测任务及其时间序列与报告记录吗？删除后无法恢复。'"
      @cancel="delState.open = false" @confirm="confirmDelete" />

    <ConfirmDialog v-if="rerunState.open" title="复跑任务" :loading="rerunState.loading" confirm-text="确认复跑"
      :message="'将按该任务的原配置立即重新启动压测；若当前已有任务运行，后端会拒绝启动。'"
      @cancel="rerunState.open = false" @confirm="confirmRerun" />
  </div>`},{ref:u1,reactive:d1,computed:f1,onMounted:p1,onBeforeUnmount:m1,watch:h1,nextTick:g1}=window.Vue,_1=[{key:`1h`,label:`1 小时`},{key:`24h`,label:`24 小时`},{key:`7d`,label:`7 天`},{key:`30d`,label:`30 天`},{key:`90d`,label:`90 天`}],e0={healthy:{label:`健康`,cls:`badge-success`},degraded:{label:`亚健康`,cls:`badge-warning`},abnormal:{label:`异常`,cls:`badge-danger`},offline:{label:`离线`,cls:`badge-danger`},learning:{label:`学习中`,cls:`badge-info`}},t0={critical:{label:`严重`,cls:`badge-danger`,color:`#dc2626`},warning:{label:`警告`,cls:`badge-warning`,color:`#d97706`},info:{label:`提示`,cls:`badge-info`,color:`#2563eb`}},n0={width:`76px`,height:`76px`,borderRadius:`50%`,background:`#fff`,display:`flex`,flexDirection:`column`,alignItems:`center`,justifyContent:`center`,gap:`1px`};function r0(e){return e0[e]||{label:`未监测`,cls:`badge-muted`}}function i0(e){return e!=null&&e!==``}var a0={components:{ConfirmDialog:an,ChartBox:sn,EmptyState:cn,LoadingBlock:ln,MetricHelp:nn,StBadge:lr,Kpi:ur,PageHead:dr,SectionHead:$,Callout:pr},props:{query:{type:Object,default:()=>({})}},setup(e){let t=u1(!0),n=u1(``),r=u1([]),i=u1(null),a=u1([]),o=u1(typeof e.query?.target==`string`?e.query.target:``),s=!!e.query?.target,c=u1([`1h`,`24h`,`7d`].includes(String(e.query?.range))?String(e.query.range):`24h`),l=u1(String(e.query?.event||``)),u=u1(!1),d=``,f=u1([]),p=u1(!1),m=u1(``),h=u1([]),g=u1(0),_=[{v:``,label:`全部类型`},{v:`offline`,label:`目标离线`},{v:`status`,label:`健康状态`},{v:`threshold_kv`,label:`阈值 · KV`},{v:`threshold_queue`,label:`阈值 · 排队`},{v:`recover`,label:`恢复记录`}],v=[{v:``,label:`全部状态`},{v:`open`,label:`进行中`},{v:`closed`,label:`已恢复`}],y=[{v:``,label:`全部级别`},{v:`critical`,label:`严重`},{v:`warning`,label:`警告`}],b=String(e.query?.ekind||``),x=String(e.query?.estatus||``),S=String(e.query?.eseverity||``),C=u1(_.some(e=>e.v===b)?b:``),w=u1(v.some(e=>e.v===x)?x:``),T=u1(y.some(e=>e.v===S)?S:``),E=Number(e.query?.epage),D=u1(Number.isFinite(E)&&E>=1?Math.floor(E):1),O=u1(null),k=f1(()=>Math.max(1,Math.ceil((g.value||0)/50))),A=u1(null),j=u1(``),M=d1({open:!1,action:`start`,loading:!1}),N=null,P=f1(()=>!!(i.value&&i.value.configured_targets&&i.value.configured_targets.length));async function F(){t.value=!0,n.value=``;try{let[t,n,s]=await Promise.all([K.get(`/api/targets`),K.get(`/api/monitor/status`),K.get(`/api/monitor/overview`)]);r.value=t.items||[],i.value=n,a.value=s.items||[];let c=o.value,l=e.query&&e.query.target?String(e.query.target):``;!c&&l&&a.value.some(e=>e.target_id===l)&&(o.value=l),!c&&!o.value&&a.value.length&&(o.value=a.value[0].target_id),c&&c===o.value&&await R(!0)}catch(e){n.value=Z(e)}finally{t.value=!1}}async function I(){try{let[e,t]=await Promise.all([K.get(`/api/monitor/status`),K.get(`/api/monitor/overview`)]);i.value=e,a.value=t.items||[]}catch{}}async function L(){await I(),o.value&&await R(!0)}async function R(e=!1){if(!o.value)return;e||(p.value=!0),m.value=``;let t=c.value===`1h`||c.value===`24h`?`raw`:`minute`,n=encodeURIComponent(o.value);try{let[e,r,i]=await Promise.all([K.get(`/api/monitor/history?target_id=`+n+`&range=`+c.value+`&downsample=`+t),K.get(z()),K.get(`/api/monitor/thresholds/`+n)]);f.value=e.items||[],h.value=r.items||[],g.value=r.total||0,await B(),A.value=i||null}catch(t){m.value=Z(t),e||J(Z(t),`error`)}finally{e||(p.value=!1)}}function z(){let e=new URLSearchParams;e.set(`target_id`,o.value),e.set(`limit`,`50`);let t=(D.value-1)*50;return t>0&&e.set(`offset`,String(t)),C.value&&e.set(`kind`,C.value),w.value&&e.set(`status`,w.value),T.value&&e.set(`severity`,T.value),`/api/monitor/events?`+e.toString()}async function B(){let e=l.value;if(O.value=null,!e)u.value=!1;else if(h.value.some(t=>String(t.id)===e))u.value=!1,d!==e&&(d=e,g1(()=>{let t=document.getElementById(`monitor-event-`+e);t&&t.scrollIntoView&&t.scrollIntoView({block:`center`})}));else try{let t=await K.get(`/api/monitor/events/`+encodeURIComponent(e));O.value=t&&t.id?t:null,u.value=!O.value}catch{O.value=null,u.value=!0}}async function V(){if(o.value)try{let e=await K.get(z());h.value=e.items||[],g.value=e.total||0,await B()}catch{}}let H=f1(()=>a.value.map(e=>{let t=e.score_detail||{},n=e.latest_sample||null,r=n&&n.metrics?n.metrics:{},i=(t.dimensions||[]).map(e=>({key:e.key,label:e.label,weight:e.weight,score:e.score,missing:e.score===null||e.score===void 0,detail:function(e){let t=function(e){let t=e.value;if(t==null)return`—`;if(typeof t==`boolean`)return t?`可用`:`不可用`;if(typeof t==`object`){if(e.key===`pressure`){let e=t.kv_cache_usage_perc,n=t.num_requests_waiting;return`KV Cache `+(i0(e)?(Number(e)*100).toFixed(1)+`%`:`未提供`)+` / 排队 `+(i0(n)?n:`未提供`)}return`—`}return String(typeof t==`number`?Math.round(Number(t)*100)/100:t)}(e),n=e.note?String(e.note):``;return n?!t||t===`—`?n:t+` · `+n:t}(e)})),a=t.score,o=a!=null,s=!!t.learning,c=r0(e.status),l=n&&n.derived?n.derived:{},u=l.load_state||``,d=i0(l.generation_tps)?Number(l.generation_tps):null,f=i0(l.request_qps)?Number(l.request_qps):null,p=i0(r.avg_generation_throughput_toks_per_s)?Number(r.avg_generation_throughput_toks_per_s):null,m=u===`active`?`QPS ${f==null?`—`:X(f,3)} · 生成 ${d==null?`—`:X(d,1)} tok/s`:u===`idle`?`空闲（窗口内无新增调用）`:`负载未知（首次采样或计数器缺失）`,h=n?`采样未返回该指标（或目标未开启 metrics）`:`尚未采样`;return{id:e.target_id,name:e.target_name,model:e.model,gpuCount:e.gpu_count,monitoring:!!e.monitoring,status:e.status,badge:{label:e.status_label||c.label,cls:c.cls},score:a,hasScore:o,learning:s,dims:i,openCount:(e.open_events||[]).length,lastSampleAt:n?n.ts:``,timeSlot:n?n.time_slot:``,kvText:i0(r.kv_cache_usage_perc)?un(Number(r.kv_cache_usage_perc)*100,1):`—`,queueText:i0(r.num_requests_waiting)?String(r.num_requests_waiting):`—`,missingMetricsText:h,latencyText:n&&n.health_ok!==!1&&i0(n.health_latency_ms)?Y(n.health_latency_ms):`—`,throughputText:p==null?d==null?`—`:X(d,1):X(p,1),inferenceText:n&&n.inference_ok!==null&&n.inference_ok!==void 0?n.inference_ok?`成功`:`失败`:`未探活`,loadState:u,loadText:m,serverSnap:l.server||null,latestMetrics:r}})),ee=f1(()=>H.value.find(e=>e.id===o.value)||null),te=f1(()=>{let e=ee.value;if(!e)return null;let t=e.serverSnap||{},n=e.latestMetrics||{},r=t.histograms||{},i=t.groups||{},a=t.families_other||t.families||{},o=t.process||{},s=t.http||{},c=t.cache_config||{},l=e=>i0(e)?Y(Number(e)*1e3):`—`,u=r.time_to_first_token_seconds||{},d=r.inter_token_latency_seconds||{},f=r.e2e_request_latency_seconds||{},p=i0(n.prefix_cache_hit_rate_pct)?X(n.prefix_cache_hit_rate_pct,2)+`%`:`—`,m=[{label:`运行中 / 排队`,value:`${X(n.num_requests_running,0)} / ${X(n.num_requests_waiting,0)}`},{label:`KV Cache`,value:i0(n.kv_cache_usage_perc)?un(Number(n.kv_cache_usage_perc)*100,1):`—`},{label:`TTFT 均值 / P95`,value:`${l(u.avg??n.ttft_avg_s)} / ${l(u.p95)}`},{label:`ITL 均值 / P95`,value:`${l(d.avg??n.itl_avg_s)} / ${l(d.p95)}`},{label:`E2E 均值 / P95`,value:`${l(f.avg??n.e2e_latency_avg_s)} / ${l(f.p95)}`},{label:`每输出 Token 耗时`,value:l(n.time_per_output_token_avg_s??n.request_time_per_output_token_avg_s)},{label:`平均输入 / 输出 tokens`,value:`${X(n.request_prompt_tokens_avg,1)} / ${X(n.request_generation_tokens_avg,1)}`},{label:`每迭代平均 tokens`,value:X(n.iteration_tokens_avg,1)},{label:`前缀缓存命中率`,value:p},{label:`成功请求累计`,value:X(n.request_success_total,0)},{label:`抢占累计`,value:X(n.num_preemptions_total,0)},{label:`外部 / 多模态缓存命中`,value:`${X(n.external_prefix_cache_hits_total,0)} / ${X(n.mm_cache_hits_total,0)}`},{label:`block_size（服务端）`,value:X(n.cache_block_size,0)},{label:`引擎休眠状态`,value:X(n.engine_sleep_state,0)},{label:`HTTP 请求累计 / 平均耗时`,value:`${X(n.http_requests_total,0)} / ${l(s.request_duration_avg_s)}`},{label:`进程 RSS / FD`,value:`${i0(o.resident_memory_bytes)?X(Number(o.resident_memory_bytes)/1048576,0)+` MB`:`—`} / ${X(o.open_fds,0)}`}],h=Object.entries(r).map(([e,t])=>({name:e,avg:t.avg,p50:t.p50,p95:t.p95,p99:t.p99,count:t.count})),g=[];[[`request_success_by_reason`,`完成原因`],[`http_requests_by_status`,`HTTP 状态`],[`http_requests_by_handler`,`HTTP 接口`]].forEach(([e,t])=>{let n=i[e]||{},r=Object.entries(n).map(([e,t])=>e+`: `+X(t,0)).join(`、`);r&&g.push({label:t,text:r})}),(i.engines||[]).length&&g.push({label:`引擎`,text:i.engines.join(`、`)});let _=Object.entries(a).map(([e,t])=>({name:e,type:t.type,samples:t.samples,sum:t.sum,avg:t.avg,max:t.max})),v=[`block_size`,`enable_prefix_caching`,`cache_dtype`,`gpu_memory_utilization`].filter(e=>c[e]!==void 0&&c[e]!==null&&c[e]!==``).map(e=>e+`=`+c[e]).join(` · `);return{available:!!t.available||Object.keys(n).length>0,keyMetrics:m,histRows:h,groupRows:g,familyRows:_,cacheConfigText:v,metricNamesCount:t.metric_names_count||(t.metric_names_found||[]).length||0}});function ne(){l.value=``,u.value=!1,O.value=null,d=``}let re=f1(()=>U.value.find(e=>String(e.id)===l.value)||null);h1([o,c,l,C,w,T,D],function(){if((window.location.hash||``).split(`?`)[0]!==`#/monitor`)return;let e=new URLSearchParams;s&&o.value&&e.set(`target`,o.value),c.value!==`24h`&&e.set(`range`,c.value),l.value&&e.set(`event`,l.value),C.value&&e.set(`ekind`,C.value),w.value&&e.set(`estatus`,w.value),T.value&&e.set(`eseverity`,T.value),D.value>1&&e.set(`epage`,String(D.value));let t=e.toString()?`#/monitor?${e.toString()}`:`#/monitor`;window.location.hash!==t&&window.history.replaceState(null,``,t)}),h1([C,w,T],()=>{D.value===1?V():D.value=1}),h1(D,()=>V());let ie=f1(()=>{let e=f.value.filter(e=>e.score!==null&&e.score!==void 0).map(e=>[e.ts,e.score]);if(!e.length)return null;let t=f.value.filter(e=>e.status===`learning`);return{tooltip:{trigger:`axis`,valueFormatter:e=>X(e,1)+` 分`},legend:{top:0,icon:`roundRect`,itemWidth:10,itemHeight:10,textStyle:{color:`#64748b`,fontSize:12}},grid:{left:12,right:20,top:38,bottom:10,containLabel:!0},xAxis:{type:`time`,axisLine:{lineStyle:{color:`#e2e8f0`}},axisLabel:{color:`#94a3b8`,fontSize:11,hideOverlap:!0},splitLine:{show:!1}},yAxis:{type:`value`,name:`健康分`,min:0,max:100,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}},series:[{name:`健康分`,type:`line`,smooth:!0,symbol:`circle`,symbolSize:5,lineStyle:{width:2.4},areaStyle:{opacity:.07},color:`#2563eb`,data:e,markLine:{silent:!0,symbol:`none`,lineStyle:{type:`dashed`,color:`#f59e0b`,width:1.2},label:{color:`#b45309`,fontSize:11,position:`insideEndTop`},data:[{yAxis:80,label:{formatter:`健康 80`}},{yAxis:60,label:{formatter:`异常 60`}}]},markArea:t.length?{silent:!0,itemStyle:{color:`rgba(37, 99, 235, .06)`},label:{show:!0,position:`insideTop`,formatter:`学习期`,color:`#2563eb`,fontSize:11},data:[[{xAxis:t[0].ts},{xAxis:t[t.length-1].ts}]]}:void 0}]}}),ae=f1(()=>{let e=f.value.filter(e=>e.kv_cache_usage_perc!==null&&e.kv_cache_usage_perc!==void 0).map(e=>[e.ts,Math.round(Number(e.kv_cache_usage_perc)*1e3)/10]),t=f.value.filter(e=>e.num_requests_waiting!==null&&e.num_requests_waiting!==void 0).map(e=>[e.ts,e.num_requests_waiting]);return!e.length&&!t.length?null:{tooltip:{trigger:`axis`},legend:{top:0,icon:`roundRect`,itemWidth:10,itemHeight:10,textStyle:{color:`#64748b`,fontSize:12}},grid:{left:12,right:18,top:38,bottom:10,containLabel:!0},xAxis:{type:`time`,axisLine:{lineStyle:{color:`#e2e8f0`}},axisLabel:{color:`#94a3b8`,fontSize:11,hideOverlap:!0},splitLine:{show:!1}},yAxis:[{type:`value`,name:`KV Cache %`,min:0,max:100,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}},{type:`value`,name:`排队请求`,minInterval:1,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!1}}],series:[{name:`KV Cache 使用率`,type:`line`,smooth:!0,symbol:`circle`,symbolSize:5,color:`#0d9488`,data:e},{name:`排队请求数`,type:`line`,smooth:!0,symbol:`circle`,symbolSize:5,color:`#d97706`,yAxisIndex:1,data:t}]}}),U=f1(()=>h.value.map(e=>{let t=t0[e.severity]||{label:e.severity||`提示`,cls:`badge-muted`,color:`#94a3b8`};return{id:e.id,title:e.title||e.kind||`事件`,sevLabel:t.label,sevCls:t.cls,color:t.color,statusLabel:e.status===`open`?`进行中`:`已恢复`,startedAt:e.started_at,endedAt:e.ended_at,durText:e.ended_at?hn(e.duration_sec):`持续中`,timeSlot:e.time_slot||``,incidentId:e.incident_id||``}})),W=f1(()=>{let e=A.value;return e&&e.note||`阈值为 SLO 固定参考值`}),G=f1(()=>{let e=A.value;return!e||!e.rows?[]:e.rows.map(e=>{let t=e.key===`kv_cache_usage_perc`,n=String(e.key).indexOf(`_ms`)>0,r=e=>e==null?`未提供`:t?un(Number(e)*100,1):n?X(e,1)+` ms`:X(e,2),i=`—`;if(e.diff!==null&&e.diff!==void 0){let r=t?Number(e.diff)*100:Number(e.diff);i=(r>0?`+`:``)+(t?X(r,1)+` pp`:n?X(r,1)+` ms`:X(r,2))}let a=e.state===`exceeded`?{label:`超限`,cls:`badge-danger`}:e.state===`ok`?{label:`正常`,cls:`badge-success`}:{label:`未提供`,cls:`badge-muted`};return{key:e.key,label:e.label,valueText:r(e.value),thresholdText:r(e.threshold),diffText:i,stateLabel:a.label,cls:a.cls}})}),oe=f1(()=>{let e=i.value||{};return M.action===`start`?`即将对 `+(e.configured_targets?e.configured_targets.length:0)+` 个目标按 `+(e.interval_sec||`—`)+` 秒间隔持续采样目标健康与指标，
采样会周期性请求目标服务（推理探活间隔 `+(e.inference_probe_sec==null?`—`:e.inference_probe_sec)+` 秒，0 表示关闭）。
确认开始监测？`:`停止后将结束全部正在运行的目标监测循环，已采集的历史样本会保留。
停止期间不会产生新的健康分与异常事件。
确认停止监测？`});h1(()=>[o.value,c.value],()=>R()),p1(async()=>{await F(),N=setInterval(L,15e3)}),m1(()=>{N&&clearInterval(N)});let se=f1(()=>{let e=ee.value;return e?e.dims.map(e=>{let t=Number(e.weight)||0,n=e.missing?null:Number(e.score),r=n===null||!t?null:Math.max(0,Math.min(1,n/t));return{key:e.key,label:e.label,weight:t,score:n,ratio:r,ratioText:r===null?`—`:un(r*100,0),missing:e.missing,detail:e.detail||(e.missing?`未提供`:``),tone:r===null?``:r>=.8?`ok`:r>=.5?`warn`:`bad`}}):[]}),ce=f1(()=>se.value.filter(e=>e.missing).map(e=>e.label)),le=f1(()=>{let e=ee.value;if(!e||!e.hasScore)return``;let t=Number(e.score);return t>=80?`ok`:t>=60?`warn`:`bad`});return{loading:t,error:n,targets:r,status:i,overview:a,selectedId:o,range:c,history:f,detailLoading:p,detailError:m,events:h,eventsTotal:g,thresholds:A,samplingId:j,confirm:M,focusEventId:l,eventFocusMissing:u,clearEventFocus:ne,focusEvent:re,openIncident:function(e){e&&e.incidentId&&(window.location.hash=`#/monitor-alerts?id=`+encodeURIComponent(e.incidentId))},openTargetIncidents:function(){let e=o.value;window.location.hash=e?`#/monitor-alerts?target_id=`+encodeURIComponent(e):`#/monitor-alerts`},eventKind:C,eventStatus:w,eventPage:D,eventTotalPages:k,focusedEvent:O,changeEventPage:function(e){let t=D.value+e;t<1||t>k.value||(D.value=t)},eventSeverity:T,exportEvents:async function(){let e=new URLSearchParams;o.value&&e.set(`target_id`,o.value),C.value&&e.set(`kind`,C.value),w.value&&e.set(`status`,w.value),T.value&&e.set(`severity`,T.value);try{J(`已导出：${await K.download(`/api/monitor/events.csv`+(e.toString()?`?`+e.toString():``),{fallbackName:`monitor-events.csv`})}`)}catch(e){J(Z(e),`error`)}},EVENT_KINDS:_,EVENT_STATUSES:v,EVENT_SEVERITIES:y,EVENT_PAGE_SIZE:50,RANGES:_1,RING_INNER:n0,configured:P,cards:H,selectedCard:ee,serverDetail:te,scoreOption:ie,kvOption:ae,eventRows:U,thresholdsNote:W,thresholdRows:G,confirmMessage:oe,load:F,loadDetail:R,askStart:function(){M.action=`start`,M.open=!0},askStop:function(){M.action=`stop`,M.open=!0},confirmAction:async function(){M.loading=!0;try{if(M.action===`start`){let e=await K.post(`/api/monitor/start`,{});J(`监测已启动，新增采样目标 `+(e&&e.started?e.started.length:0)+` 个`)}else{let e=await K.post(`/api/monitor/stop`,{});J(`监测已停止`+(e&&e.stopped&&e.stopped.length?`（`+e.stopped.length+` 个目标）`:``))}M.open=!1,await F()}catch(e){J(Z(e),`error`,6e3)}finally{M.loading=!1}},sampleNow:async function(e){if(e&&!j.value){j.value=e;try{let t=await K.post(`/api/monitor/sample/`+e,{}),n=r0(t?t.status:``),r=t&&i0(t.score)?`，健康分 `+X(t.score,1):``;J(`采样完成：`+n.label+r),await L()}catch(e){J(Z(e),`error`,6e3)}finally{j.value=``}}},ringStyle:function(e){let t=e.hasScore?Math.max(0,Math.min(100,Number(e.score))):0;return{width:`92px`,height:`92px`,borderRadius:`50%`,flexShrink:0,background:`conic-gradient(`+(e.hasScore?t>=80?`#16a34a`:t>=60?`#d97706`:`#dc2626`:`#cbd5e1`)+` `+t*3.6+`deg, #eef2f7 0deg)`,display:`flex`,alignItems:`center`,justifyContent:`center`}},cardStyle:function(e){let t=e.id===o.value;return{padding:`16px 17px`,cursor:`pointer`,borderColor:t?`#93c5fd`:``,boxShadow:t?`0 0 0 3px rgba(37, 99, 235, .12)`:`none`}},selectTarget:function(e){e!==o.value&&(ne(),D.value=1),o.value=e,s=!0},go:function(e){window.location.hash=e},fmtMs:Y,fmtNum:X,fmtPct:un,fmtTime:pn,fmtDuration:hn,slotBadgeClass:gn,metricHelp:Q,badgeStatus:function(e){return{healthy:`healthy`,degraded:`degraded`,abnormal:`unhealthy`,offline:`offline`,learning:`running`}[e]||`unknown`},badgeLabel:function(e,t){return t||{healthy:`健康`,degraded:`亚健康`,abnormal:`异常`,offline:`离线`,learning:`学习中`}[e]||`未监测`},dimRows:se,missingDims:ce,scoreTone:le,selectedKpis:f1(()=>{let e=ee.value;return e?[{label:`健康分`,value:e.hasScore?X(e.score,1):null,unit:`分`,tip:`由可用性 25、延迟 25、服务端压力 20、错误 15、吞吐稳定性 15 加权；缺失维度归一化并在依据中标注。`,sub:e.learning||!e.hasScore?`学习期，暂不评分`:ce.value.length?`缺失维度：`+ce.value.join(`、`):`五维全部参与评分`,tone:le.value},{label:`探活延迟`,value:e.latencyText===`—`?null:e.latencyText,unit:``,tip:`最近一次 /health 探活耗时。`,sub:e.latencyText===`—`?`未提供`:`最近一次采样`,tone:``},{label:`KV Cache`,value:e.kvText===`—`?null:e.kvText,unit:``,tip:`来自目标 /metrics 的 kv_cache_usage_perc。`,sub:e.kvText===`—`?e.missingMetricsText:`服务端压力依据`,tone:``},{label:`排队请求`,value:e.queueText===`—`?null:e.queueText,unit:`个`,tip:`来自目标 /metrics 的 num_requests_waiting。`,sub:e.queueText===`—`?e.missingMetricsText:`服务端压力依据`,tone:``}]:[]})}},template:`
  <div class="fade-in">
    <PageHead title="监测总览" desc="常态健康分、采样历史与事件时间线（仅监测数据）；轮询 /health 与 /metrics，结合推理探活、KV Cache、排队与吞吐评分。">
      <template #actions>
        <StBadge :status="status && status.running ? 'running' : 'offline'" :label="status && status.running ? '监测运行中' : '监测已停止'" />
        <StBadge :status="status && status.in_active_window ? 'ok' : 'unknown'" :label="status && status.in_active_window ? '活跃时段内' : '活跃时段外'" />
        <button class="btn btn-sm btn-ghost" @click="go('#/monitor-alerts')">监测告警</button>
        <button class="btn btn-sm btn-ghost" @click="go('#/monitor-settings')">监测设置</button>
        <button class="btn btn-sm btn-primary" @click="askStart" :disabled="!configured || (status && status.running)">开始监测</button>
        <button class="btn btn-sm btn-danger" @click="askStop" :disabled="!(status && status.running)">停止监测</button>
      </template>
    </PageHead>

    <div v-if="error" class="card card-pad mb16">
      <Callout tone="bad" title="监测数据加载失败">
        原因：{{ error }}。建议：确认平台进程仍在运行且端口 8765 可访问后重试。
        <div style="margin-top:8px"><button class="btn btn-sm" @click="load()">重试</button></div>
      </Callout>
    </div>
    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="4" /></div>

    <template v-else>
      <div class="card card-pad mb16">
        <SectionHead title="监测配置摘要" desc="采样参数与监测目标统一在「监测设置」维护，此处仅展示当前配置">
          <template #actions>
            <button class="btn btn-sm" @click="go('#/monitor-settings')">修改监测配置</button>
          </template>
        </SectionHead>
        <div class="grid g4" style="gap:10px">
          <div class="tm">
            <div class="tm-label">活跃时段</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.active_window ? status.active_window : '—' }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">采样间隔</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.interval_sec != null ? status.interval_sec + ' 秒' : '—' }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">推理探活</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.inference_probe_sec != null ? status.inference_probe_sec + ' 秒' : '—' }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">学习期样本</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.learning_samples != null ? status.learning_samples + ' 条' : '—' }}</div>
          </div>
          <div class="tm">
            <div class="tm-label">配置目标数</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.configured_targets ? status.configured_targets.length : 0 }} 个</div>
          </div>
          <div class="tm">
            <div class="tm-label">运行中目标</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.running_targets ? status.running_targets.length : 0 }} 个</div>
          </div>
          <div class="tm">
            <div class="tm-label">启动时间</div>
            <div class="tm-value" style="font-size:13px">{{ status && status.started_at ? fmtTime(status.started_at) : '未启动' }}</div>
          </div>
        </div>

        <Callout v-if="!configured" tone="warn" title="尚未配置监测目标" class="mt12">
          请先前往「监测设置」选择需要持续观察的目标并保存配置，然后回到本页点击「开始监测」。
          <div style="margin-top:8px"><button class="btn btn-sm" @click="go('#/monitor-settings')">去监测设置</button></div>
        </Callout>
      </div>

      <div v-if="!targets.length" class="card card-pad">
        <EmptyState title="还没有模型目标" desc="先登记 OpenAI 兼容模型服务的地址与模型，才能开始常态健康监测。">
          <button class="btn btn-primary" @click="go('#/targets')">去新增目标</button>
        </EmptyState>
      </div>

      <div v-else class="grid mb16" style="grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:14px">
        <div v-for="c in cards" :key="c.id" class="card lift" :style="cardStyle(c)" @click="selectTarget(c.id)">
          <div class="target-card-head">
            <div style="min-width:0">
              <div class="target-name">{{ c.name }}</div>
              <div class="target-model">{{ c.model }}</div>
            </div>
            <div class="flex flex-wrap" style="gap:5px;justify-content:flex-end">
              <StBadge :status="badgeStatus(c.status)" :label="badgeLabel(c.status, c.badge.label)" />
              <StBadge v-if="!c.monitoring" status="unknown" label="未采样" />
            </div>
          </div>

          <div class="flex" style="gap:14px;align-items:center">
            <div :style="ringStyle(c)">
              <div :style="RING_INNER">
                <div style="font-size:22px;font-weight:600;line-height:1.1">{{ c.hasScore ? fmtNum(c.score, 0) : '—' }}</div>
                <div class="muted" style="font-size:11px">健康分</div>
              </div>
            </div>
            <div style="min-width:0;flex:1">
              <div class="small muted" v-if="c.learning || !c.hasScore">数据积累中，暂不评分</div>
              <div class="small muted" v-else>最近一次评分依据见下方维度</div>
              <div class="flex flex-wrap" style="gap:5px;margin-top:6px">
                <StBadge v-if="c.openCount" status="error" :label="'未恢复事件 ' + c.openCount" />
                <span class="small muted" v-if="c.timeSlot">{{ c.timeSlot }}</span>
              </div>
              <div class="small muted" style="margin-top:6px">最新采样 {{ c.lastSampleAt ? fmtTime(c.lastSampleAt) : '暂无' }}</div>
            </div>
          </div>

          <div class="target-metrics">
            <div class="tm"><div class="tm-label">KV Cache</div><div class="tm-value">{{ c.kvText }}</div></div>
            <div class="tm"><div class="tm-label">排队</div><div class="tm-value">{{ c.queueText }}</div></div>
            <div class="tm"><div class="tm-label">探活延迟</div><div class="tm-value">{{ c.latencyText }}</div></div>
          </div>

          <div class="flex between" style="gap:8px">
            <span class="small muted truncate" style="min-width:0;flex:1" :title="'吞吐 ' + c.throughputText + ' tok/s · ' + c.loadText + ' · 推理探活 ' + c.inferenceText">吞吐 {{ c.throughputText }} tok/s · {{ c.loadText }} · 推理探活 {{ c.inferenceText }}</span>
            <button class="btn btn-sm btn-ghost" style="flex-shrink:0" @click.stop="sampleNow(c.id)" :disabled="!!samplingId">
              <span v-if="samplingId === c.id" class="spinner"></span>{{ samplingId === c.id ? '采样中' : '立即采样' }}
            </button>
          </div>

          <details class="adv monitor-dimensions">
            <summary>查看五维评分依据</summary>
            <div class="flex-col" style="gap:5px;margin-top:8px">
              <div v-for="d in c.dims" :key="d.key" class="small" style="border-top:1px dashed #eef2f7;padding-top:5px">
                <div class="flex between" style="gap:8px">
                  <span class="muted">{{ d.label }}（权重 {{ d.weight }}）</span>
                  <span class="mono" :class="d.missing ? 'muted' : ''">{{ d.missing ? '— 未提供' : (fmtNum(d.score, 1) + ' / ' + d.weight) }}</span>
                </div>
                <div class="muted" style="font-size:11px;margin-top:2px;line-height:1.5">{{ d.detail || (d.missing ? '未提供' : '') }}</div>
              </div>
            </div>
          </details>
        </div>
      </div>

      <div v-if="selectedCard" class="card card-pad mb16">
        <SectionHead :title="'健康分与五维依据 · ' + selectedCard.name"
          :desc="selectedCard.model + ' · 最新采样 ' + (selectedCard.lastSampleAt ? fmtTime(selectedCard.lastSampleAt) + '（本地时间）' : '暂无')">
          <template #actions>
            <StBadge :status="badgeStatus(selectedCard.status)" :label="badgeLabel(selectedCard.status, selectedCard.badge.label)" />
            <StBadge v-if="selectedCard.openCount" status="error" :label="'未恢复事件 ' + selectedCard.openCount" />
          </template>
        </SectionHead>
        <div class="kpi-grid">
          <Kpi v-for="k in selectedKpis" :key="k.label" :label="k.label" :value="k.value" :unit="k.unit" :sub="k.sub" :tone="k.tone" :tip="k.tip" />
        </div>
        <div class="table-wrap mt12">
          <table class="table dense">
            <thead><tr><th>维度</th><th class="num">权重</th><th class="num">得分</th><th class="num">达成率</th><th>依据</th></tr></thead>
            <tbody>
              <tr v-for="d in dimRows" :key="d.key">
                <td class="nowrap">{{ d.label }}</td>
                <td class="num">{{ d.weight }}</td>
                <td class="num">{{ d.score === null ? '—' : fmtNum(d.score, 1) }}</td>
                <td class="num">{{ d.ratioText }}</td>
                <td class="small muted">{{ d.detail || '未提供' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <Callout v-if="missingDims.length" tone="warn" title="部分维度未参与评分" class="mt12">
          {{ missingDims.join('、') }} 数据不足，已从评分中剔除并按可用维度归一化；这不会拉低健康分，但结论覆盖面受限。
        </Callout>
      </div>

      <div v-if="selectedCard" class="grid monitor-split">
        <div class="flex-col" style="gap:16px">
          <div class="card card-pad">
            <SectionHead :title="'健康分趋势 · ' + selectedCard.name" desc="按采样时间展示，超过 24 小时自动使用 1 分钟聚合口径；黄色虚线为参考线（80 健康 / 60 异常），浅色区为学习期">
              <template #actions>
                <div class="segmented">
                  <button v-for="r in RANGES" :key="r.key" :class="{ active: range === r.key }" @click="range = r.key">{{ r.label }}</button>
                </div>
                <button class="btn btn-sm" @click="loadDetail(false)" :disabled="detailLoading">刷新</button>
                <button class="btn btn-sm btn-primary" @click="sampleNow(selectedId)" :disabled="!!samplingId">立即采样</button>
              </template>
            </SectionHead>
            <Callout v-if="detailError" tone="bad" title="趋势数据加载失败" class="mb12">
              原因：{{ detailError }}。建议：确认平台进程仍在运行后点击「刷新」重试。
              <div style="margin-top:8px"><button class="btn btn-sm" @click="loadDetail(false)">重试</button></div>
            </Callout>
            <div v-if="detailLoading" class="skeleton" style="height:250px"></div>
            <ChartBox v-else-if="scoreOption" :option="scoreOption" height="250px" />
            <EmptyState v-else title="暂无评分样本" desc="启动监测并积累样本后，这里会显示健康分变化曲线。" />
          </div>

          <div class="card card-pad">
            <SectionHead title="KV Cache 与排队趋势" desc="来自目标 /metrics：左轴 KV Cache 使用率，右轴等待中的请求数；服务端压力维度得分的直接依据" />
            <div v-if="detailLoading" class="skeleton" style="height:230px"></div>
            <ChartBox v-else-if="kvOption" :option="kvOption" height="230px" />
            <EmptyState v-else title="暂无服务端指标" desc="目标未开启 metrics，或当前范围内尚未采集到 KV Cache / 排队数据。" />
          </div>

          <div class="card card-pad">
            <details class="adv">
              <summary>明细 · 服务端指标全览（默认折叠；实例级口径，可能包含其他业务流量）</summary>
              <div class="adv-body">
                <div class="flex between mb8">
                  <span class="small muted">调用量：{{ selectedCard.loadText }}</span>
                  <StBadge :status="serverDetail && serverDetail.available ? 'ok' : 'unknown'" :label="serverDetail && serverDetail.available ? '已解析' : '不可用'" />
                </div>
                <template v-if="serverDetail && serverDetail.available">
                  <div class="grid g4" style="gap:10px">
                    <div class="tm" v-for="m in serverDetail.keyMetrics" :key="m.label">
                      <div class="tm-label">{{ m.label }}</div>
                      <div class="tm-value" style="font-size:13px">{{ m.value }}</div>
                    </div>
                  </div>
                  <details class="adv mt12" v-if="serverDetail.histRows.length || serverDetail.groupRows.length || serverDetail.familyRows.length">
                    <summary>全量指标明细（直方图分位数、分组与指标族）</summary>
                    <div class="adv-body flex-col" style="gap:12px">
                      <div v-if="serverDetail.cacheConfigText" class="small muted">cache_config：{{ serverDetail.cacheConfigText }}</div>
                      <div v-for="(g, i) in serverDetail.groupRows" :key="i" class="small"><b>{{ g.label }}：</b>{{ g.text }}</div>
                      <div v-if="serverDetail.histRows.length" class="table-wrap">
                        <table class="table dense">
                          <thead><tr><th>直方图（采样时刻）</th><th class="num">均值</th><th class="num">P50</th><th class="num">P95</th><th class="num">P99</th><th class="num">样本</th></tr></thead>
                          <tbody>
                            <tr v-for="h in serverDetail.histRows" :key="h.name">
                              <td class="mono small">{{ h.name }}</td>
                              <td class="num">{{ fmtNum(h.avg, 4) }}</td>
                              <td class="num">{{ fmtNum(h.p50, 4) }}</td>
                              <td class="num">{{ fmtNum(h.p95, 4) }}</td>
                              <td class="num">{{ fmtNum(h.p99, 4) }}</td>
                              <td class="num">{{ fmtNum(h.count, 0) }}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div v-if="serverDetail.familyRows.length" class="table-wrap" style="max-height:240px;overflow-y:auto">
                        <table class="table dense">
                          <thead><tr><th>其余指标族</th><th>类型</th><th class="num">样本</th><th class="num">合计</th><th class="num">均值</th><th class="num">最大</th></tr></thead>
                          <tbody>
                            <tr v-for="f in serverDetail.familyRows" :key="f.name">
                              <td class="mono small">{{ f.name }}</td>
                              <td class="small">{{ f.type || '—' }}</td>
                              <td class="num">{{ fmtNum(f.samples, 0) }}</td>
                              <td class="num">{{ fmtNum(f.sum, 2) }}</td>
                              <td class="num">{{ fmtNum(f.avg, 2) }}</td>
                              <td class="num">{{ fmtNum(f.max, 2) }}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div class="small muted">以上为服务端 /metrics 原样解析结果（实例级口径，可能包含其他业务流量）；缺失项显示 —。</div>
                    </div>
                  </details>
                </template>
                <Callout v-else tone="info" title="暂无服务端快照">
                  目标未开启 metrics，或当前还没有采样样本。建议：确认目标服务暴露 /metrics 后点击「立即采样」。
                </Callout>
              </div>
            </details>
          </div>
        </div>

        <div class="flex-col" style="gap:16px">
          <div class="card card-pad">
            <SectionHead title="阈值对比" :desc="thresholdsNote" />
            <EmptyState v-if="!thresholdRows.length" title="暂无阈值数据" desc="当前目标尚未产生可对比的采样值，或阈值接口暂不可用。" />
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>指标</th><th class="num">当前值</th><th class="num">阈值</th><th class="num">差值</th><th>状态</th></tr></thead>
                <tbody>
                  <tr v-for="row in thresholdRows" :key="row.key">
                    <td class="small">{{ row.label }}</td>
                    <td class="num mono small">{{ row.valueText }}</td>
                    <td class="num mono small">{{ row.thresholdText }}</td>
                    <td class="num mono small">{{ row.diffText }}</td>
                    <td><StBadge :status="row.stateLabel === '超限' ? 'error' : (row.stateLabel === '正常' ? 'ok' : 'unknown')" :label="row.stateLabel" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="异常事件时间线" :desc="'共 ' + eventsTotal + ' 条 · 每页 ' + EVENT_PAGE_SIZE + ' 条 · 支持按类型与状态筛选'" />
            <div class="filter-bar mb8 flex flex-wrap" style="gap:8px;align-items:center">
              <select class="input" style="width:auto" aria-label="按事件状态筛选" v-model="eventStatus">
                <option v-for="s in EVENT_STATUSES" :key="s.v" :value="s.v">{{ s.label }}</option>
              </select>
              <select class="input" style="width:auto" aria-label="按事件类型筛选" v-model="eventKind">
                <option v-for="k in EVENT_KINDS" :key="k.v" :value="k.v">{{ k.label }}</option>
              </select>
              <select class="input" style="width:auto" aria-label="按事件级别筛选" v-model="eventSeverity">
                <option v-for="s in EVENT_SEVERITIES" :key="s.v" :value="s.v">{{ s.label }}</option>
              </select>
              <button class="btn btn-sm" @click="exportEvents">导出 CSV</button>
              <span class="small muted" v-if="eventTotalPages > 1">第 {{ eventPage }} / {{ eventTotalPages }} 页</span>
              <div class="flex" style="gap:6px;margin-left:auto" v-if="eventTotalPages > 1 || eventPage > 1">
                <button class="btn btn-sm" :disabled="eventPage <= 1" @click="changeEventPage(-1)">上一页</button>
                <button class="btn btn-sm" :disabled="eventPage >= eventTotalPages" @click="changeEventPage(1)">下一页</button>
              </div>
            </div>
            <Callout v-if="focusEventId" class="mb8" :tone="eventFocusMissing ? 'warn' : 'info'"
              :title="eventFocusMissing ? '找不到通知指向的事件' : (focusedEvent ? '该事件不在当前页，已单独展示' : '已定位到通知里的事件')">
              <div class="small flex between" style="gap:10px">
                <span v-if="eventFocusMissing">该事件可能已被清理；可切换到对应目标，或到「异常处置」查看完整时间线与处置建议。</span>
                <span v-else-if="focusedEvent">它不在当前筛选结果内（可能被类型/状态筛掉或早于当前页），已在下方单独展示，可据此调整筛选。</span>
                <span v-else>高亮条目即通知中的事件，滚动已定位到该条，其余事件仍按时间线完整展示。</span>
                <div class="flex" style="gap:6px">
                  <button v-if="!eventFocusMissing && !focusedEvent && focusEvent && focusEvent.incidentId" class="btn btn-sm btn-primary" @click="openIncident(focusEvent)">在异常处置查看</button>
                  <button v-else-if="eventFocusMissing" class="btn btn-sm" @click="openTargetIncidents">查看该目标的异常</button>
                  <button class="btn btn-sm btn-ghost" @click="clearEventFocus">取消定位</button>
                </div>
              </div>
            </Callout>
            <div v-if="focusedEvent" class="card card-pad mb8 event-focus" :id="'monitor-event-' + focusedEvent.id">
              <div class="flex between" style="gap:8px">
                <div class="small" style="font-weight:600">{{ focusedEvent.title || focusedEvent.kind || '事件' }}</div>
                <StBadge :status="focusedEvent.severity === 'critical' ? 'error' : 'warn'" :label="focusedEvent.severity === 'critical' ? '严重' : '警告'" />
              </div>
              <div class="small muted" style="margin-top:2px">
                {{ focusedEvent.target_name || '' }} · {{ fmtTime(focusedEvent.started_at) }} → {{ focusedEvent.ended_at ? fmtTime(focusedEvent.ended_at) : '持续中' }}
              </div>
              <div class="flex flex-wrap" style="gap:5px;margin-top:4px">
                <StBadge :status="focusedEvent.status === 'open' ? 'error' : 'ok'" :label="focusedEvent.status === 'open' ? '进行中' : '已恢复'" />
                <button v-if="focusedEvent.incident_id" class="btn btn-sm btn-ghost" style="margin-left:auto" @click="openIncident({ incidentId: focusedEvent.incident_id })">在异常处置查看</button>
              </div>
            </div>
            <EmptyState v-if="!eventRows.length" title="暂无异常事件" desc="当前筛选条件下没有事件；可切回「全部类型 / 全部状态」或翻页查看。" />
            <div v-if="!eventRows.length && eventPage > 1" class="small muted" style="text-align:center;margin-top:6px">
              当前页没有事件，可用右上方「上一页」返回或调整筛选条件。
            </div>
            <div v-else class="flex-col" style="gap:9px;max-height:430px;overflow-y:auto">
              <div v-for="e in eventRows" :key="e.id" :id="'monitor-event-' + e.id"
                   :class="{ 'event-focus': String(e.id) === focusEventId }"
                   :style="{ borderLeft: '3px solid ' + e.color, padding: '2px 0 2px 10px' }">
                <div class="flex between" style="gap:8px">
                  <div class="small" style="font-weight:600">{{ e.title }}</div>
                  <StBadge :status="e.sevLabel === '严重' ? 'error' : (e.sevLabel === '警告' ? 'warn' : 'unknown')" :label="e.sevLabel" />
                </div>
                <div class="small muted" style="margin-top:2px">
                  {{ fmtTime(e.startedAt) }} → {{ e.endedAt ? fmtTime(e.endedAt) : '持续中' }} · 持续 {{ e.durText }}
                </div>
                <div class="flex flex-wrap" style="gap:5px;margin-top:4px">
                  <StBadge :status="e.statusLabel === '进行中' ? 'error' : 'ok'" :label="e.statusLabel" />
                  <span class="badge" :class="slotBadgeClass(e.timeSlot)" v-if="e.timeSlot">{{ e.timeSlot }}</span>
                  <button v-if="e.incidentId" class="btn btn-sm btn-ghost" style="margin-left:auto" @click="openIncident(e)">在异常处置查看</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <ConfirmDialog v-if="confirm.open" :title="confirm.action === 'start' ? '开始常态监测' : '停止常态监测'"
      :danger="confirm.action === 'stop'" :confirm-text="confirm.action === 'start' ? '确认开始' : '确认停止'"
      :loading="confirm.loading" :message="confirmMessage"
      @cancel="confirm.open = false" @confirm="confirmAction" />
  </div>`},o0={class:`fade-in`},s0={key:0,class:`card card-pad`},c0={key:0,class:`card card-pad chat-sessions`},l0={key:0},u0={key:3,class:`chat-session-list`},d0=[`onClick`],f0={class:`chat-session-main`},p0=[`title`],m0={class:`chat-session-meta`},h0={class:`card card-pad chat-main`},g0={class:`chat-toolbar-row`},_0={class:`chat-field chat-field-target`},ev={class:`chat-field chat-field-num`},tv={class:`chat-field chat-field-num`},nv={class:`chat-toolbar-status`},rv=[`title`],iv={key:0,class:`empty chat-empty`},av={class:`chat-quick-prompts`},ov={class:`chat-msg-head`},sv={key:0,class:`chat-msg-time`},cv={class:`chat-msg-content`},lv={key:0,class:`chat-msg-image`},uv={key:1,class:`alert alert-warn chat-msg-error`},dv={key:2,class:`chat-msg-metrics`},fv={class:`chat-msg-actions`},pv={class:`chat-composer`},mv={class:`chat-attach-row`},hv=[`disabled`],gv={key:0,class:`chat-attach-hint`},_v={key:1,class:`chat-attach-hint`},ey={class:`chat-input-row`},ty={class:`chat-send-col`},ny={key:1,class:`card card-pad chat-metrics`},ry={class:`kpi-grid chat-metrics-grid`},iy={class:`chat-metrics-scroll`},ay={class:`table-wrap`},oy={class:`table dense`},sy={class:`mono`},cy={class:`small muted mono`},ly={class:`num`},uy={class:`num`},dy={class:`num`},fy={class:`num`},py={class:`num mono nowrap`},my={key:0,class:`muted small`,title:`目标未返回 usage`},hy={key:1},gy={key:2,class:`badge badge-muted`,style:{"margin-left":`4px`}},_y={class:`num`},e2=f({__name:`Chat`,setup(e){function t(){return`${location.protocol===`https:`?`wss`:`ws`}://${location.host}/api/ws?token=${encodeURIComponent(le)}`}let n=f({props:{value:{type:[Number,String],default:null},kind:{type:String,default:`ms`},digits:{type:Number,default:1},why:{type:String,default:`目标未提供该指标`}},setup(e){return()=>{let t=e.value===null||e.value===void 0||e.value===``||isNaN(Number(e.value)),n=`—`;return t||(n=e.kind===`ms`?Y(e.value):e.kind===`pct`?un(e.value,e.digits):e.kind===`num`?X(e.value,e.digits):String(e.value)),v(`span`,{class:`nowrap`,title:t?e.why:``},[n,t?v(`span`,{class:`muted`,style:`font-size:11px`},` 未提供`):null])}}});function r(e){return e?typeof e==`string`?e:e.message?e.message:String(e):``}function a(e){return e.length?e.reduce((e,t)=>e+t,0)/e.length:null}let s=T(!0),_=T(``),y=T(!0),O=T(``),A=T([]),j=T([]),N=T([]),P=u({id:``,target_id:``,title:``,messages:[]}),R=u({target_id:``,text:``,image_id:``,max_tokens:256,temperature:.7}),z=T(!1),B=T(!1),V=T(!0),H=T(!0),ee=T(null),ne=T(null),re=T(null),ie=T(`connecting`),U=null,W=null,G=null,se=null,ce=``,ue=null,de=null,fe=null,pe=!1,me=L(()=>A.value.map(e=>({label:`${e.name}（${e.model}）`,value:e.id}))),he=L(()=>[{label:`不附带图片`,value:``},...N.value.map(e=>({label:e.filename,value:e.id}))]);function ge(e){if(ue&&=(ue.streaming=!1,e&&(ue.error=e),null),z.value=!1,U=null,ce=``,fe&&=(clearTimeout(fe),null),de){let e=de;de=null,e()}}function _e(){if(!pe&&(!G||G.readyState!==WebSocket.OPEN&&G.readyState!==WebSocket.CONNECTING)){ie.value=`connecting`;try{G=new WebSocket(t())}catch{ie.value=`closed`;return}G.onopen=()=>{ie.value=`open`,G.send(JSON.stringify({type:`subscribe`,channels:[`*`]}))},G.onmessage=e=>{let t=null;try{t=JSON.parse(e.data)}catch{return}t&&t.type===`chat_event`&&function(e,t){ue&&e===ce&&(t.type===`meta`?(P.id=t.session_id,ft()):t.type===`delta`?(ue.content+=t.content,ft()):t.type===`done`?ue.metrics=t.metrics:t.type===`error`?ue.error=t.message||`请求失败`:t.type===`complete`?(t.metrics&&(ue.metrics=t.metrics),t.error&&!ue.error&&(ue.error=t.error.message||`请求失败`),ge(),at()):t.type===`aborted`&&ge(`已停止输出（已保留已生成内容）`))}(t.request_id,t.event||{})},G.onclose=()=>{ie.value=`closed`,ue&&ge(`实时通道已断开，请重试或刷新页面`),pe||(clearTimeout(se),se=setTimeout(_e,2e3))},G.onerror=()=>{}}}function et(){if(clearTimeout(se),G){try{G.onclose=null,G.close()}catch{}G=null}_e()}let q=L(()=>ie.value===`open`?`已连接`:ie.value===`connecting`?`连接中`:`已断开`);L(()=>A.value.find(e=>e.id===R.target_id)||null);let tt=L(()=>!!R.target_id&&(R.text.trim()||R.image_id)&&!z.value),nt=L(()=>P.messages||[]);async function rt(){s.value=!0,_.value=``,y.value=!0;try{let[e,t]=await Promise.all([K.get(`/api/targets`),K.get(`/api/chat/sessions?limit=50`)]);A.value=e.items||[],j.value=t.items||[],O.value=``,!R.target_id&&A.value.length&&(R.target_id=A.value[0].id),await Promise.all([it(),at()])}catch(e){_.value=Z(e)}finally{s.value=!1,y.value=!1}}async function it(){try{let e=await K.get(`/api/images`);N.value=e.items||[]}catch{N.value=[]}}async function at(){try{let e=await K.get(`/api/chat/sessions?limit=50`);j.value=e.items||[],O.value=``}catch(e){O.value=Z(e)}finally{y.value=!1}}function ot(){P.id=``,P.target_id=R.target_id,P.title=``,P.messages.splice(0,P.messages.length)}async function st(e){if(z.value)return J(`当前对话正在输出，请先停止`,`warn`);try{let t=await K.get(`/api/chat/sessions/`+e.id);P.id=t.id,P.target_id=t.target_id,P.title=t.title,R.target_id=t.target_id,P.messages.splice(0,P.messages.length,...t.messages||[]),ft()}catch(e){J(Z(e),`error`)}}async function ct(){if(ee.value)try{await K.del(`/api/chat/sessions/`+ee.value.id),J(`会话已删除`),P.id===ee.value.id&&ot(),ee.value=null,await at()}catch(e){J(Z(e),`error`)}}async function lt(e){let t=e.target,n=t.files&&t.files[0];if(n){B.value=!0;try{let e=new FormData;e.append(`file`,n);let t=await K.postForm(`/api/images`,e);await it(),R.image_id=t.id,J(`图片已上传并选中：`+t.filename)}catch(e){J(Z(e),`error`,5e3)}finally{B.value=!1,t.value=``}}}function ut(){re.value&&re.value.click()}function dt(e){e.ctrlKey&&e.key===`Enter`&&(e.preventDefault(),pt())}function ft(){te(()=>{ne.value&&(ne.value.scrollTop=ne.value.scrollHeight)})}async function pt(){if(!tt.value)return;let e=R.text.trim(),t=R.image_id,n=R.target_id;P.id&&P.target_id&&P.target_id!==n&&(J(`切换目标后将开始新会话`,`warn`),ot()),P.target_id=n;let r=N.value.find(e=>e.id===t)||null;P.messages.push({role:`user`,content:e,image_id:t||null,image_name:r?r.filename:null,created_at:new Date().toISOString().slice(0,19)});let i=u({role:`assistant`,content:``,metrics:null,error:null,streaming:!0,started_at:Date.now(),created_at:new Date().toISOString().slice(0,19)});if(P.messages.push(i),R.text=``,R.image_id=``,z.value=!0,ft(),!G||G.readyState!==WebSocket.OPEN)i.streaming=!1,i.error=`实时通道未连接，请稍后重试。`,z.value=!1,J(`实时通道未连接，请稍后重试`,`error`);else{ue=i,ce=window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():String(Date.now())+Math.random(),U={abort:()=>{G&&G.readyState===WebSocket.OPEN&&ce&&G.send(JSON.stringify({type:`chat_cancel`,request_id:ce}))}};try{G.send(JSON.stringify({type:`chat_start`,request_id:ce,payload:{target_id:n,session_id:P.id||null,message:e,image_id:t||null,max_tokens:Number(R.max_tokens),temperature:Number(R.temperature)}})),await new Promise(e=>{de=e,fe&&clearTimeout(fe),fe=setTimeout(()=>{if(fe=null,de){if(ue&&(ue.streaming=!1,ue.error=`等待响应超时（180 秒未收到结束事件），已停止等待。可重试或检查目标服务。`),G&&G.readyState===WebSocket.OPEN&&ce)try{G.send(JSON.stringify({type:`chat_cancel`,request_id:ce}))}catch{}ge()}},18e4)}),!i.content&&!i.error&&(i.error=`响应为空，请检查目标服务。`)}catch(e){i.streaming=!1,i.error=Z(e),J(Z(e),`error`,5e3)}finally{fe&&=(clearTimeout(fe),null),z.value=!1,U=null,ft()}}}function mt(){U&&U.abort()}async function ht(){if(z.value)return;let e=[...P.messages].map(e=>e.role).lastIndexOf(`user`);if(e<0)return;let t=P.messages[e];P.messages.splice(e),R.text=t.content||``,R.image_id=t.image_id||``,await pt()}function gt(){z.value&&mt(),ot(),V.value=!0,J(`已开始新会话`)}async function _t(e){try{await navigator.clipboard.writeText(e||``),J(`已复制`)}catch{J(`复制失败，请手动选择文本`,`warn`)}}let en=L(()=>{let e=[],t=0;return nt.value.forEach(n=>{if(n.role!==`assistant`)return;t+=1;let i=n.metrics||null;e.push({no:t,time:n.created_at?pn(n.created_at):n.streaming?`生成中`:`—`,streaming:!!n.streaming,hasMetrics:!!i,ttft:i?i.ttft_ms:null,tpot:i?i.tpot_ms:null,tps:i?i.tps:null,e2e:i?i.e2e_ms:null,prompt:i?i.prompt_tokens:null,completion:i?i.completion_tokens:null,cached:i?i.cached_tokens:null,hit:i&&i.prompt_tokens&&i.cached_tokens!=null?i.cached_tokens/i.prompt_tokens*100:null,source:i?i.token_source:``,error:r(n.error)})}),e}),tn=L(()=>{let e=en.value.filter(e=>e.hasMetrics),t=e.filter(e=>typeof e.ttft==`number`).map(e=>e.ttft),n=e.filter(e=>typeof e.tps==`number`).map(e=>e.tps),r=e.filter(e=>typeof e.hit==`number`).map(e=>e.hit),i=a(t),o=a(n),s=a(r);return[{label:`已完成轮次`,value:e.length,unit:`轮`,sub:`当前会话共 `+en.value.length+` 轮`,tone:``,tip:`已返回逐轮指标的模型回复数量；正在生成的轮次不计入。`},{label:`平均 TTFT`,value:i===null?null:Y(i),unit:``,sub:i===null?`未提供（暂无流式样本）`:`样本 `+t.length+` 轮`,tone:``,tip:`各轮首 Token 延迟的算术平均；仅统计流式且非空样本。`},{label:`平均 TPS`,value:o===null?null:X(o,2),unit:`token/s`,sub:o===null?`未提供（输出不足 2 Token）`:`样本 `+n.length+` 轮`,tone:``,tip:`各轮输出速度的算术平均；TPS = 1000 / TPOT。`},{label:`平均命中率`,value:s===null?null:X(s,1),unit:`%`,sub:s===null?`未提供（目标未返回缓存命中数据）`:`样本 `+r.length+` 轮`,tone:``,tip:`各轮 缓存命中 Token ÷ 输入 Token 的算术平均。`}]});return c(async()=>{_e(),await rt(),W=setInterval(at,2e4)}),S(()=>{if(pe=!0,G&&G.readyState===WebSocket.OPEN&&ce)try{G.send(JSON.stringify({type:`chat_cancel`,request_id:ce}))}catch{}if(de){let e=de;de=null,e()}se&&clearTimeout(se),W&&clearInterval(W),G&&G.close()}),(e,t)=>(x(),m(`div`,o0,[l(w(dr),{title:`模型体验`,desc:`文本多轮 + 单图，流式输出；逐轮展示 TTFT/TPOT/TPS 与 Token 指标。体验对话不计入拨测与压测统计。`},{actions:d(()=>[l(w(D),{onClick:t[0]||=e=>V.value=!V.value},{default:d(()=>[o(b(V.value?`收起会话`:`会话历史`),1)]),_:1}),l(w(D),{onClick:t[1]||=e=>H.value=!H.value},{default:d(()=>[o(b(H.value?`收起指标`:`逐轮指标`),1)]),_:1}),l(w(D),{type:`primary`,onClick:gt},{default:d(()=>[...t[11]||=[o(`新会话`,-1)]]),_:1})]),_:1}),s.value?(x(),m(`div`,s0,[l(w(ln),{rows:5})])):_.value?(x(),I(w(pr),{key:1,tone:`bad`,title:`模型体验数据加载失败`},{default:d(()=>[k(`div`,null,b(_.value),1),t[13]||=k(`div`,{class:`mt8`},`建议：确认本机服务仍在运行后重试；若目标列表为空请先到「模型目标」页登记目标。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:rt},{default:d(()=>[...t[12]||=[o(`重试`,-1)]]),_:1})]),_:1})):(x(),m(h,{key:2},[ie.value===`open`?p(``,!0):(x(),I(w(pr),{key:0,tone:`warn`,title:`实时通道未连接`,class:`mb16`},{default:d(()=>[k(`div`,null,`流式输出依赖 WebSocket 通道，当前状态：`+b(q.value)+`。连接恢复前无法发送消息。`,1),l(w(D),{size:`small`,class:`mt8`,onClick:et},{default:d(()=>[...t[14]||=[o(`重新连接`,-1)]]),_:1})]),_:1})),k(`div`,{class:E([`chat-layout`,{"has-sessions":V.value,"has-metrics":H.value}])},[V.value?(x(),m(`aside`,c0,[l(w($),{title:`会话历史`,desc:j.value.length+` 个会话`},null,8,[`desc`]),y.value&&!j.value.length?(x(),m(`div`,l0,[l(w(ln),{rows:3})])):O.value?(x(),I(w(pr),{key:1,tone:`bad`,title:`会话列表加载失败`},{default:d(()=>[k(`div`,null,b(O.value),1),l(w(D),{size:`small`,class:`mt8`,onClick:at},{default:d(()=>[...t[15]||=[o(`重试`,-1)]]),_:1})]),_:1})):j.value.length?(x(),m(`div`,u0,[(x(!0),m(h,null,C(j.value,e=>(x(),m(`div`,{key:e.id,class:E([`chat-session`,{"is-active":P.id===e.id}]),onClick:t=>st(e)},[k(`div`,f0,[k(`div`,{class:`chat-session-title`,title:e.title},b(e.title||`未命名会话`),9,p0),k(`div`,m0,b(e.target_name)+` · `+b(e.message_count)+` 条 · `+b(w(pn)(e.updated_at)),1)]),l(w(D),{class:`chat-session-del`,size:`tiny`,text:``,type:`error`,onClick:i(t=>ee.value=e,[`stop`]),title:`删除会话`,"aria-label":`删除会话`},{default:d(()=>[...t[16]||=[o(`×`,-1)]]),_:1},8,[`onClick`])],10,d0))),128))])):(x(),I(w(cn),{key:2,title:`暂无会话`,desc:`发送第一条消息即可开始。`}))])):p(``,!0),k(`section`,h0,[k(`div`,g0,[k(`div`,_0,[t[17]||=k(`label`,{class:`chat-field-label`},`模型目标`,-1),l(w(M),{value:R.target_id,"onUpdate:value":t[2]||=e=>R.target_id=e,options:me.value,disabled:z.value,"aria-label":`选择模型目标`},null,8,[`value`,`options`,`disabled`])]),k(`div`,ev,[t[18]||=k(`label`,{class:`chat-field-label`},`max_tokens`,-1),l(w(F),{value:R.max_tokens,"onUpdate:value":t[3]||=e=>R.max_tokens=e,min:1,max:8192,disabled:z.value,"input-props":{"aria-label":`最大输出 tokens`}},null,8,[`value`,`disabled`])]),k(`div`,tv,[t[19]||=k(`label`,{class:`chat-field-label`},`temperature`,-1),l(w(F),{value:R.temperature,"onUpdate:value":t[4]||=e=>R.temperature=e,step:.1,min:0,max:2,disabled:z.value,"input-props":{"aria-label":`采样温度`}},null,8,[`value`,`disabled`])]),k(`div`,nv,[P.id?(x(),m(`span`,{key:0,class:`chat-session-chip`,title:P.title||P.id},`当前会话 · `+b(P.title||P.id.slice(0,8)),9,rv)):p(``,!0),l(w(lr),{status:ie.value===`open`?`ok`:ie.value===`connecting`?`running`:`offline`,label:`通道`+q.value},null,8,[`status`,`label`])])]),k(`div`,{ref_key:`scroller`,ref:ne,class:E([`chat-scroll`,{"is-empty":!nt.value.length}])},[nt.value.length?p(``,!0):(x(),m(`div`,iv,[t[23]||=g(`<div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"></path></svg></div><div class="empty-title">开始与模型对话</div><div class="empty-desc">输入文本，或附加一张图片（jpg/png/webp/bmp）一起提问；支持流式输出与逐轮指标。</div>`,3),k(`div`,av,[l(w(D),{size:`small`,onClick:t[5]||=e=>R.text=`用三句话解释 KV Cache 对推理延迟的影响`},{default:d(()=>[...t[20]||=[o(`解释 KV Cache`,-1)]]),_:1}),l(w(D),{size:`small`,onClick:t[6]||=e=>R.text=`如何判断一次压测已经达到模型的稳定吞吐？`},{default:d(()=>[...t[21]||=[o(`判断稳定吞吐`,-1)]]),_:1}),l(w(D),{size:`small`,onClick:t[7]||=e=>R.text=`请给出一份推理服务上线前的健康检查清单`},{default:d(()=>[...t[22]||=[o(`生成检查清单`,-1)]]),_:1})])])),(x(!0),m(h,null,C(nt.value,(e,n)=>{var i;return x(),m(`div`,{key:n,class:E([`chat-row`,e.role])},[k(`div`,{class:E([`chat-bubble`,e.role])},[k(`div`,ov,[k(`span`,{class:E([`chat-role`,e.role])},b(e.role===`user`?`你`:`模型`),3),e.created_at?(x(),m(`span`,sv,b(w(pn)(e.created_at)),1)):p(``,!0)]),k(`div`,cv,b(e.content||(e.streaming?`正在生成…`:`（空）`)),1),e.image_name?(x(),m(`div`,lv,`附带图片：`+b(e.image_name),1)):p(``,!0),r(e.error)?(x(),m(`div`,uv,[t[24]||=k(`span`,null,`!`,-1),k(`span`,null,b(r(e.error)),1)])):p(``,!0),e.metrics?(x(),m(`div`,dv,[(x(!0),m(h,null,C((i=e.metrics)?[[`TTFT`,Y(i.ttft_ms)],[`TPOT`,Y(i.tpot_ms)],[`TPS`,i.tps?X(i.tps,2)+` token/s`:`—`],[`E2E`,Y(i.e2e_ms)],[`输入 Token`,i.prompt_tokens==null?`—`:i.prompt_tokens],[`输出 Token`,i.completion_tokens==null?`—`:i.completion_tokens],[`缓存命中 Token`,i.cached_tokens==null?i.cached_tokens_present?`0`:`未提供`:i.cached_tokens],[`实际命中率`,i.prompt_tokens&&i.cached_tokens!=null?un(i.cached_tokens/i.prompt_tokens*100):`—`],[`Token 来源`,i.token_source===`estimated`?`估算`:`usage`]]:[],e=>(x(),m(`span`,{key:e[0],class:`chat-metric-chip`},[o(b(e[0]),1),k(`b`,null,b(e[1]),1)]))),128))])):p(``,!0),k(`div`,fv,[l(w(D),{class:`chat-msg-action`,size:`tiny`,text:``,onClick:t=>_t(e.content)},{default:d(()=>[...t[25]||=[o(`复制`,-1)]]),_:1},8,[`onClick`]),e.role===`assistant`&&!e.streaming?(x(),I(w(D),{key:0,class:`chat-msg-action`,size:`tiny`,text:``,onClick:ht},{default:d(()=>[...t[26]||=[o(`重试`,-1)]]),_:1})):p(``,!0)])],2)],2)}),128))],2),k(`div`,pv,[k(`div`,mv,[k(`input`,{ref_key:`fileInput`,ref:re,type:`file`,accept:`.jpg,.jpeg,.png,.webp,.bmp`,style:{display:`none`},onChange:lt,disabled:B.value,"aria-label":`上传对话图片`},null,40,hv),l(w(D),{class:`chat-attach-btn`,size:`small`,loading:B.value,disabled:B.value,onClick:ut},{default:d(()=>[o(b(B.value?`上传中…`:`上传图片`),1)]),_:1},8,[`loading`,`disabled`]),l(w(M),{class:`chat-image-select`,value:R.image_id,"onUpdate:value":t[8]||=e=>R.image_id=e,options:he.value,disabled:z.value,"aria-label":`选择附带图片`},null,8,[`value`,`options`,`disabled`]),R.image_id?(x(),m(`span`,gv,`将附带 1 张图片`)):(x(),m(`span`,_v,`可选附加单张图片（jpg / png / webp / bmp）`))]),k(`div`,ey,[l(w(ae),{class:`chat-textarea`,type:`textarea`,rows:3,placeholder:`输入消息，Ctrl+Enter 发送`,value:R.text,"onUpdate:value":t[9]||=e=>R.text=e,disabled:z.value,"input-props":{"aria-label":`消息输入框`,style:`min-height: 76px`,onKeydown:dt}},null,8,[`value`,`disabled`,`input-props`]),k(`div`,ty,[l(w(D),{type:`primary`,class:`chat-send-btn`,onClick:pt,disabled:!tt.value,loading:z.value},{default:d(()=>[o(b(z.value?`输出中`:`发送`),1)]),_:1},8,[`disabled`,`loading`]),z.value?(x(),I(w(D),{key:0,class:`chat-stop-btn`,onClick:mt},{default:d(()=>[...t[27]||=[o(`停止`,-1)]]),_:1})):p(``,!0)])]),t[28]||=k(`div`,{class:`chat-composer-hint`},`Ctrl + Enter 发送 · 停止后仍会保留已生成内容，错误时输入与已选图片不丢失`,-1)])]),H.value?(x(),m(`aside`,ny,[l(w($),{title:`逐轮指标`,desc:`当前会话每轮模型回复的延迟与 Token`}),k(`div`,ry,[(x(!0),m(h,null,C(tn.value,e=>(x(),I(w(ur),oe({key:e.label},{ref_for:!0},e),null,16))),128))]),en.value.length?(x(),m(h,{key:1},[k(`div`,iy,[k(`div`,ay,[k(`table`,oy,[t[29]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`轮次`),k(`th`,{class:`num`},`TTFT`),k(`th`,{class:`num`},`TPOT`),k(`th`,{class:`num`},`TPS`),k(`th`,{class:`num`},`E2E`),k(`th`,{class:`num`},`Token 入/出`),k(`th`,{class:`num`},`命中`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(en.value,e=>(x(),m(`tr`,{key:e.no},[k(`td`,null,[k(`div`,sy,`#`+b(e.no),1),k(`div`,cy,b(e.time),1)]),k(`td`,ly,[l(w(n),{value:e.ttft,why:`该轮未返回 TTFT（可能非流式或未产出内容）`},null,8,[`value`])]),k(`td`,uy,[l(w(n),{value:e.tpot,why:`该轮未返回 TPOT（输出不足 2 Token）`},null,8,[`value`])]),k(`td`,dy,[l(w(n),{value:e.tps,kind:`num`,digits:2,why:`该轮未返回 TPS（输出不足 2 Token）`},null,8,[`value`])]),k(`td`,fy,[l(w(n),{value:e.e2e,why:`该轮未返回 E2E`},null,8,[`value`])]),k(`td`,py,[e.prompt==null&&e.completion==null?(x(),m(`span`,my,`— 未提供`)):(x(),m(`span`,hy,b(e.prompt==null?`—`:e.prompt)+` / `+b(e.completion==null?`—`:e.completion),1)),e.source===`estimated`?(x(),m(`span`,gy,`估算`)):p(``,!0)]),k(`td`,_y,[l(w(n),{value:e.hit,kind:`pct`,why:`目标未返回缓存命中数据`},null,8,[`value`])])]))),128))])])])]),t[30]||=k(`div`,{class:`chat-metrics-note`},`「— 未提供」表示目标未返回该指标，不等于 0；Token 来源标注「估算」表示按输出文本估算而非响应 usage。`,-1)],64)):(x(),I(w(cn),{key:0,title:`暂无轮次`,desc:`发送一条消息后，这里会列出每一轮的指标。`}))])):p(``,!0)],2)],64)),ee.value?(x(),I(w(an),{key:3,title:`删除会话`,message:`确定删除会话「`+ee.value.title+`」？删除后不可恢复。`,"confirm-text":`删除`,danger:``,onConfirm:ct,onCancel:t[10]||=e=>ee.value=null},null,8,[`message`])):p(``,!0)]))}}),t2={class:`fade-in`},n2={class:`kpi-grid mb8`},r2={class:`card card-pad mb16`},i2={key:0},a2={class:`card card-pad`},o2={key:0,class:`badge badge-muted`},s2={key:1},c2={class:`table-wrap history-table-scroll`},l2={class:`table dense`},u2=[`onClick`],d2={class:`nowrap`},f2={class:`mono small`},p2=[`title`],m2=[`title`],h2=[`title`],g2={class:`small`},_2={class:`small muted`},e4={class:`num`},t4={class:`num`},n4={class:`num`},r4={class:`num`},i4={class:`num`},a4={class:`mono`},o4={class:`mono`,style:{color:`var(--primary-600)`,"font-weight":`600`}},s4={class:`num`},c4={key:1,class:`muted small nowrap`,title:`缺少理论或实际命中率，无法计算偏差`},l4={class:`flex between mt12`},u4={class:`flex`},d4={class:`small muted`,style:{padding:`0 8px`}},f4={key:0},p4=50,m4=f({__name:`History`,props:{query:{}},setup(e){let t=e,n=[{key:`1h`,label:`1 小时`},{key:`24h`,label:`24 小时`},{key:`7d`,label:`7 天`},{key:`all`,label:`全部`}],r=[{key:`ttft`,label:`TTFT P95`,field:`ttft_p95_ms`,axis:`ms`,color:`#2563eb`,help:Q.ttft},{key:`tpot`,label:`TPOT P95`,field:`tpot_p95_ms`,axis:`ms`,color:`#7c3aed`,help:Q.tpot},{key:`e2e`,label:`E2E P95`,field:`e2e_p95_ms`,axis:`ms`,color:`#0ea5e9`,help:Q.e2e},{key:`success`,label:`成功率`,field:`success_rate`,axis:`%`,color:`#15803d`,help:Q.successRate},{key:`theory`,label:`理论命中率`,field:`theoretical_hit_rate`,axis:`%`,color:`#b45309`,help:Q.hitTheory},{key:`actual`,label:`实际命中率`,field:`actual_hit_rate`,axis:`%`,color:`#0d9488`,help:Q.hitActual}],g=r.reduce((e,t)=>(e[t.key]=t,e),{});function y(e,t){return e.filter(e=>typeof e[t]==`number`&&isFinite(e[t])).map(e=>e[t])}function S(e){return e.length?e.reduce((e,t)=>e+t,0)/e.length:null}let O=f({props:{value:{type:[Number,String],default:null},kind:{type:String,default:`ms`},digits:{type:Number,default:1},why:{type:String,default:`目标未提供该指标`}},setup(e){return()=>{let t=e.value===null||e.value===void 0||e.value===``||isNaN(Number(e.value)),n=`—`;return t||(n=e.kind===`ms`?Y(e.value):e.kind===`pct`?un(e.value,e.digits):e.kind===`num`?X(e.value,e.digits):String(e.value)),v(`span`,{class:`nowrap`,title:t?e.why:``},[n,t?v(`span`,{class:`muted`,style:`font-size:11px`},` 未提供`):null])}}}),A=T([]),j=T([]),P=T(0),F=T(0),R=T(!0),z=T(!0),B=T(``),V=T(``),H=T([]),te=T(`24h`),ne=T([`ttft`]),re=T(``),ie=T(!0),U=u({target_id:``,time_slot:``,status:``}),W=u({open:!1,loading:!1,error:``,id:``,record:null}),G=u({open:!1,record:null,loading:!1}),se=!1,ce=L(()=>[{label:`全部目标`,value:``},...A.value.map(e=>({label:e.name,value:e.id}))]),le=[{label:`全部时段`,value:``},{label:`工作时段`,value:`工作时段`},{label:`非工作时段`,value:`非工作时段`},{label:`节假日`,value:`节假日`},{label:`特殊工作日`,value:`特殊工作日`}],ue=[{label:`全部状态`,value:``},{label:`成功`,value:`success`},{label:`部分成功`,value:`partial`},{label:`失败`,value:`failed`},{label:`已中断`,value:`interrupted`}];async function de(){try{let e=await K.get(`/api/targets`);A.value=e.items||[]}catch{}}function fe(){let e=new URLSearchParams;return e.set(`limit`,String(p4)),e.set(`offset`,String(F.value*p4)),e.set(`view`,`summary`),U.target_id&&e.set(`target_id`,U.target_id),U.time_slot&&e.set(`time_slot`,U.time_slot),U.status&&e.set(`status`,U.status),re.value&&String(re.value).trim()&&e.set(`keyword`,String(re.value).trim()),e.toString()}async function pe(){R.value=!0,B.value=``;try{let e=await K.get(`/api/dials?`+fe());j.value=e.items||[],P.value=e.total||0}catch(e){B.value=Z(e)}finally{R.value=!1}}async function me(){z.value=!0,V.value=``;try{let e=new URLSearchParams;e.set(`range`,te.value),e.set(`limit`,`1000`),U.target_id&&e.set(`target_id`,U.target_id),U.time_slot&&e.set(`time_slot`,U.time_slot),U.status&&e.set(`status`,U.status),re.value&&String(re.value).trim()&&e.set(`keyword`,String(re.value).trim());let t=await K.get(`/api/dials/trend?`+e.toString());H.value=t.items||[]}catch(e){H.value=[],V.value=Z(e)}finally{z.value=!1}}async function he(){await Promise.all([pe(),me()])}async function ge(){let e=new URLSearchParams;U.target_id&&e.set(`target_id`,U.target_id),U.time_slot&&e.set(`time_slot`,U.time_slot),U.status&&e.set(`status`,U.status);let t=String(re.value||``).trim();t&&e.set(`keyword`,t);try{J(`已导出：${await K.download(`/api/dials.csv`+(e.toString()?`?`+e.toString():``),{fallbackName:`dial-records.csv`})}`)}catch(e){J(Z(e),`error`)}}function _e(){if(!se)return;let e=new URLSearchParams;U.target_id&&e.set(`target_id`,U.target_id),U.time_slot&&e.set(`time_slot`,U.time_slot),U.status&&e.set(`status`,U.status);let t=String(re.value||``).trim();t&&e.set(`keyword`,t),F.value>0&&e.set(`page`,String(F.value+1)),W.open&&W.id&&e.set(`open`,String(W.id));let n=`#/history${e.toString()?`?`+e.toString():``}`;(window.location.hash||``).split(`?`)[0]===`#/history`&&window.location.hash!==n&&window.history.replaceState(null,``,n)}function et(){F.value=0,he(),_e()}s(()=>[U.target_id,U.time_slot,U.status],()=>{se&&et()});let q=null;s(re,()=>{se&&(q&&clearTimeout(q),q=setTimeout(()=>et(),300))});function tt(){U.target_id=``,U.time_slot=``,U.status=``,re.value=``,et()}function nt(){(F.value+1)*p4<P.value&&(F.value++,pe(),_e())}function rt(){F.value>0&&(F.value--,pe(),_e())}function it(e){let t=ne.value.slice(),n=t.indexOf(e);if(n>=0){if(t.length===1)return;t.splice(n,1)}else t.push(e);ne.value=r.filter(e=>t.includes(e.key)).map(e=>e.key)}async function at(e){W.open=!0,W.loading=!0,W.error=``,W.id=e,W.record=null,_e();try{W.record=await K.get(`/api/dials/`+e)}catch(e){W.error=Z(e)}finally{W.loading=!1}}function ot(){W.open=!1,W.record=null,W.error=``,_e()}function st(e){G.open=!0,G.record=e}async function ct(){if(G.record){G.loading=!0;try{await K.del(`/api/dials/`+G.record.id),J(`拨测记录已删除`),G.open=!1,W.open&&W.record&&W.record.id===G.record.id&&ot(),await he()}catch(e){J(Z(e),`error`)}finally{G.loading=!1}}}let lt=L(()=>A.value.find(e=>e.id===U.target_id)||null),ut=L(()=>Math.max(1,Math.ceil(P.value/p4))),dt=L(()=>(n.find(e=>e.key===te.value)||{label:te.value}).label),ft=L(()=>lt.value?lt.value.name:`全部目标`),pt=L(()=>j.value),mt=L(()=>ne.value.map(e=>g[e].label+`：`+g[e].help).join(`
`)),ht=L(()=>{let e=H.value,t=y(e,`success_rate`),n=S(t),r=t.length?Math.min(...t):null,i=e.filter(e=>e.status===`failed`||e.status===`interrupted`).length,a=y(e,`ttft_p95_ms`),o=a.length?Math.max(...a):null,s=function(e){if(!e.length)return null;let t=e.slice().sort((e,t)=>e-t),n=Math.floor(t.length/2);return t.length%2?t[n]:(t[n-1]+t[n])/2}(a),c=y(e,`actual_hit_rate`),l=y(e,`theoretical_hit_rate`),u=S(c),d=S(l),f=lt.value&&lt.value.slo?Number(lt.value.slo.ttft_p95_ms):0,p=u!==null&&d!==null?u-d:null;return[{label:`样本量（拨测轮次）`,value:e.length,unit:`轮`,sub:dt.value+` · `+ft.value,tone:``,tip:`当前筛选与时间范围内的拨测轮次总数；下方趋势与指标均基于同一批样本计算。`},{label:`成功率均值`,value:n===null?null:X(n,1),unit:`%`,sub:n===null?`未提供（所选范围内没有成功率样本）`:`最低 `+X(r,1)+`% · 异常 `+i+` 轮`,tone:n===null?``:n>=99?`ok`:n>=95?`warn`:`bad`,tip:`各轮成功率的算术平均；低于默认 SLO 95% 标红，95%–99% 标黄。`+Q.successRate},{label:`最差 TTFT P95`,value:o===null?null:Y(o),unit:``,sub:o===null?`未提供（所选范围内没有流式样本）`:`中位 `+Y(s)+` · `+a.length+` 轮有值`+(f>0?` · SLO `+f+` ms`:``),tone:o===null?``:f>0?o>f?`bad`:`ok`:``,tip:`所选范围内各轮 TTFT P95 的最大值（最差轮），仅统计流式且非空样本。`+(f>0?`已按所选目标的 SLO 阈值着色。`:`选择单个目标后可按其 SLO 阈值着色。`)},{label:`实际命中率均值`,value:u===null?null:X(u,1),unit:`%`,sub:u===null?`未提供（目标未返回缓存命中数据）`:d===null?`理论命中率未提供`:`理论均值 `+X(d,1)+`% · 偏差 `+((p??0)>0?`+`:``)+X(p,1)+` pp`,tone:``,tip:Q.hitActual}]}),gt=L(()=>{let e=H.value;if(!e.length)return null;let t=ne.value,n=t.some(e=>g[e].axis===`ms`),r=t.some(e=>g[e].axis===`%`),i=[];if(t.forEach(r=>{let a=g[r],o=e.filter(e=>e[a.field]!==null&&e[a.field]!==void 0).map(e=>[e.created_at,e[a.field]]);if(!o.length)return;let s={name:a.label,type:`line`,smooth:!0,symbol:`circle`,symbolSize:5,lineStyle:{width:2.2},color:a.color,yAxisIndex:a.axis===`%`?+!!n:0,data:o,tooltip:{valueFormatter:e=>a.axis===`%`?Number(e).toFixed(1)+`%`:Y(e)}};t.length===1&&(s.areaStyle={opacity:.07}),i.push(s)}),!i.length)return null;if(t.length===1&&n){let e=lt.value,n=e&&e.slo?Number(e.slo[g[t[0]].field]):0;n>0&&(i[0].markLine={silent:!0,symbol:`none`,lineStyle:{type:`dashed`,color:`#f59e0b`,width:1.2},label:{formatter:`SLO `+n+` ms`,color:`#b45309`,fontSize:11,position:`insideEndTop`},data:[{yAxis:n}]})}let a=[];return n&&a.push({type:`value`,name:`ms`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{lineStyle:{color:`#eef2f7`}}}),r&&a.push({type:`value`,name:`%`,nameTextStyle:{color:`#94a3b8`,fontSize:11},axisLabel:{color:`#94a3b8`,fontSize:11},splitLine:{show:!n,lineStyle:{color:`#eef2f7`}},min:0,max:100}),{tooltip:{trigger:`axis`},legend:{top:0,icon:`roundRect`,itemWidth:10,itemHeight:10,textStyle:{color:`#64748b`,fontSize:12}},grid:{left:12,right:20,top:38,bottom:48,containLabel:!0},dataZoom:[{type:`inside`,throttle:80},{type:`slider`,height:20,bottom:8,brushSelect:!1,borderColor:`transparent`,fillerColor:`rgba(37, 99, 235, .12)`,handleStyle:{color:`#2563eb`},textStyle:{color:`#94a3b8`,fontSize:10}}],xAxis:{type:`time`,axisLine:{lineStyle:{color:`#e2e8f0`}},axisLabel:{color:`#94a3b8`,fontSize:11,hideOverlap:!0},splitLine:{show:!1}},yAxis:a,series:i}});s(()=>te.value,()=>me());let _t=()=>{window.location.hash=`#/dial`},en=()=>{window.location.hash=`#/dial-alerts`},tn=()=>{window.location.hash=`#/dial-settings`};return c(async()=>{let e=t.query||{};e.target_id&&(U.target_id=String(e.target_id)),e.time_slot&&(U.time_slot=String(e.time_slot)),e.status&&(U.status=String(e.status)),e.keyword&&(re.value=String(e.keyword));let n=Number(e.page);Number.isFinite(n)&&n>1&&(F.value=Math.floor(n)-1),await de(),await he(),se=!0,e.open&&at(String(e.open))}),(e,t)=>(x(),m(`div`,t2,[l(w(dr),{title:`拨测总览`,desc:`拨测 KPI 总览、指标趋势与历史记录查询（仅拨测数据）；按目标、时间标签与状态检索，先看结论再明细。`},{actions:d(()=>[l(w(D),{onClick:he},{default:d(()=>[...t[10]||=[o(`刷新`,-1)]]),_:1}),l(w(D),{onClick:ge},{default:d(()=>[...t[11]||=[o(`导出 CSV`,-1)]]),_:1}),l(w(D),{onClick:en},{default:d(()=>[...t[12]||=[o(`拨测告警`,-1)]]),_:1}),l(w(D),{onClick:tn},{default:d(()=>[...t[13]||=[o(`拨测设置`,-1)]]),_:1}),l(w(D),{type:`primary`,onClick:_t},{default:d(()=>[...t[14]||=[o(`发起拨测`,-1)]]),_:1})]),_:1}),k(`div`,n2,[(x(!0),m(h,null,C(ht.value,e=>(x(),I(w(ur),oe({key:e.label},{ref_for:!0},e),null,16))),128))]),t[40]||=k(`div`,{class:`small muted mb16`},`口径：以上指标基于当前筛选与时间范围内的拨测轮次计算；「—」表示目标未提供该指标，不等于 0。`,-1),l(w(fr),null,{default:d(()=>[t[17]||=k(`span`,{class:`filter-label`},`目标`,-1),l(w(M),{style:{width:`200px`},value:U.target_id,"onUpdate:value":t[0]||=e=>U.target_id=e,options:ce.value,"aria-label":`按模型目标筛选历史`},null,8,[`value`,`options`]),t[18]||=k(`span`,{class:`filter-label`},`时段`,-1),l(w(M),{style:{width:`130px`},value:U.time_slot,"onUpdate:value":t[1]||=e=>U.time_slot=e,options:le,"aria-label":`按时间标签筛选历史`},null,8,[`value`]),t[19]||=k(`span`,{class:`filter-label`},`状态`,-1),l(w(M),{style:{width:`120px`},value:U.status,"onUpdate:value":t[2]||=e=>U.status=e,options:ue,"aria-label":`按拨测状态筛选历史`},null,8,[`value`]),l(w(ae),{class:`filter-grow`,value:re.value,"onUpdate:value":t[3]||=e=>re.value=e,placeholder:`检索目标 / 模型`,clearable:``},null,8,[`value`]),l(w(D),{onClick:et},{default:d(()=>[...t[15]||=[o(`查询`,-1)]]),_:1}),l(w(D),{quaternary:``,onClick:tt},{default:d(()=>[...t[16]||=[o(`重置`,-1)]]),_:1})]),_:1}),k(`div`,r2,[l(w($),{title:`指标趋势`,desc:(lt.value?`目标：`+lt.value.name+`；单序列时显示 SLO 阈值参考线`:`全部目标；选择单个目标后单序列可显示 SLO 阈值参考线`)+` · 样本 `+H.value.length+` 轮`},{title:d(()=>[t[20]||=k(`span`,null,`指标趋势`,-1),l(w(nn),{text:mt.value},null,8,[`text`])]),actions:d(()=>[l(w(N),{size:`small`,"aria-label":`叠加序列`},{default:d(()=>[(x(),m(h,null,C(r,e=>l(w(D),{key:e.key,type:ne.value.includes(e.key)?`primary`:`default`,onClick:t=>it(e.key)},{default:d(()=>[o(b(e.label),1)]),_:2},1032,[`type`,`onClick`])),64))]),_:1}),l(w(N),{size:`small`,"aria-label":`时间范围`},{default:d(()=>[(x(),m(h,null,C(n,e=>l(w(D),{key:e.key,type:te.value===e.key?`primary`:`default`,onClick:t=>te.value=e.key},{default:d(()=>[o(b(e.label),1)]),_:2},1032,[`type`,`onClick`])),64))]),_:1})]),_:1},8,[`desc`]),z.value?(x(),m(`div`,i2,[l(w(ln),{rows:3})])):V.value?(x(),I(w(pr),{key:1,tone:`bad`,title:`趋势数据加载失败`},{default:d(()=>[k(`div`,null,b(V.value),1),t[22]||=k(`div`,{class:`mt8`},`建议：确认本机服务仍在运行后重试；若持续失败请缩短时间范围或减少筛选条件。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:me},{default:d(()=>[...t[21]||=[o(`重试`,-1)]]),_:1})]),_:1})):gt.value?(x(),m(h,{key:2},[l(w(sn),{option:gt.value,height:`280px`},null,8,[`option`]),t[23]||=k(`div`,{class:`small muted mt8`},`可多选序列叠加（ms 与 % 分属左右纵轴）；拖动底部滑块或在图上滚轮可缩放区间。`,-1)],64)):(x(),I(w(cn),{key:3,title:`暂无可绘制的趋势数据`,desc:`所选范围或筛选条件下尚无对应指标的非空记录。`},{default:d(()=>[l(w(D),{onClick:tt},{default:d(()=>[...t[24]||=[o(`重置筛选`,-1)]]),_:1})]),_:1}))]),k(`div`,a2,[l(w($),{title:`拨测记录明细`,desc:`共 `+P.value+` 条 · 第 `+(F.value+1)+` / `+ut.value+` 页 · 点击任意行查看完整指标、逐请求明细与服务端快照`},{actions:d(()=>[U.time_slot?(x(),m(`span`,o2,`时间标签：`+b(U.time_slot),1)):p(``,!0),l(w(D),{size:`small`,onClick:t[4]||=e=>ie.value=!ie.value},{default:d(()=>[o(b(ie.value?`收起明细`:`展开明细`),1)]),_:1})]),_:1},8,[`desc`]),ee(k(`div`,null,[B.value?(x(),I(w(pr),{key:0,tone:`bad`,title:`拨测记录加载失败`,class:`mb12`},{default:d(()=>[k(`div`,null,b(B.value),1),t[26]||=k(`div`,{class:`mt8`},`建议：确认本机服务仍在运行后重试；若为筛选条件问题可先重置筛选。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:pe},{default:d(()=>[...t[25]||=[o(`重试`,-1)]]),_:1})]),_:1})):p(``,!0),R.value?(x(),m(`div`,s2,[l(w(ln),{rows:4})])):j.value.length?pt.value.length?(x(),m(h,{key:4},[k(`div`,c2,[k(`table`,l2,[t[32]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`时间 / 时段`),k(`th`,null,`目标 / 模型`),k(`th`,{class:`nowrap`},`模式 / 场景`),k(`th`,null,`状态`),k(`th`,{class:`num`},`成功率`),k(`th`,{class:`num`},`TTFT P95`),k(`th`,{class:`num`},`TPOT P95`),k(`th`,{class:`num`},`E2E P95`),k(`th`,{class:`num`},`理论 / 实际命中`),k(`th`,{class:`num`},`偏差`),k(`th`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(pt.value,e=>(x(),m(`tr`,{key:e.id,class:`table-click`,onClick:t=>at(e.id)},[k(`td`,d2,[k(`div`,f2,b(w(pn)(e.created_at)),1),k(`span`,{class:E([`badge`,w(gn)(e.time_slot)]),style:{"margin-top":`2px`}},b(e.time_slot||`—`),3)]),k(`td`,null,[k(`div`,{class:`cell-strong truncate`,title:e.target_name},b(e.target_name),9,p2),k(`div`,{class:`small muted mono truncate`,title:e.model_name},b(e.model_name),9,m2)]),k(`td`,{class:`nowrap`,title:(e.stream?`流式`:`非流式`)+` · 并发 `+e.concurrency+` · `+w(er)(e.cache_scenario)+(e.cache_scenario===`target`?` `+e.target_hit_rate+`%`:``)+` · `+w(nr)(e.trigger_source)},[k(`div`,g2,b(e.stream?`流式`:`非流式`)+` · 并发 `+b(e.concurrency),1),k(`div`,_2,[o(b(w(er)(e.cache_scenario)),1),e.cache_scenario===`target`?(x(),m(h,{key:0},[o(b(e.target_hit_rate)+`%`,1)],64)):p(``,!0),o(` · `+b(w(nr)(e.trigger_source)),1)])],8,h2),k(`td`,null,[l(w(lr),{status:e.status},null,8,[`status`])]),k(`td`,e4,[l(w(O),{value:e.success_rate,kind:`pct`,why:`该轮未返回成功率`},null,8,[`value`])]),k(`td`,t4,[l(w(O),{value:e.stream?e.ttft_p95_ms:null,why:e.stream?`目标未返回 TTFT`:`非流式模式不测量 TTFT`},null,8,[`value`,`why`])]),k(`td`,n4,[l(w(O),{value:e.stream?e.tpot_p95_ms:null,why:e.stream?`目标未返回 TPOT`:`非流式模式不测量 TPOT`},null,8,[`value`,`why`])]),k(`td`,r4,[l(w(O),{value:e.e2e_p95_ms,why:`目标未返回 E2E`},null,8,[`value`])]),k(`td`,i4,[k(`span`,a4,b(w(un)(e.theoretical_hit_rate,1)),1),t[29]||=k(`span`,{class:`muted`},` / `,-1),k(`span`,o4,b(w(un)(e.actual_hit_rate,1)),1)]),k(`td`,s4,[e.deviation_pp!==null&&e.deviation_pp!==void 0?(x(),m(`span`,{key:0,class:`mono`,style:_({color:Math.abs(e.deviation_pp)>5?`var(--st-warn)`:`var(--text-2)`,fontWeight:Math.abs(e.deviation_pp)>5?700:400})},b(e.deviation_pp>0?`+`:``)+b(w(X)(e.deviation_pp,1))+`pp`,5)):(x(),m(`span`,c4,`— 未提供`))]),k(`td`,null,[k(`div`,{class:`flex`,style:{gap:`4px`,"justify-content":`flex-end`},onClick:t[6]||=i(()=>{},[`stop`])},[l(w(D),{size:`small`,quaternary:``,onClick:t=>at(e.id)},{default:d(()=>[...t[30]||=[o(`详情`,-1)]]),_:1},8,[`onClick`]),l(w(D),{size:`small`,quaternary:``,type:`error`,onClick:t=>st(e)},{default:d(()=>[...t[31]||=[o(`删除`,-1)]]),_:1},8,[`onClick`])])])],8,u2))),128))])])]),t[35]||=k(`div`,{class:`small muted mt8`},`「— 未提供」表示目标未返回该指标或当前模式不测量，不等于 0；偏差绝对值大于 5 个百分点会高亮。`,-1),k(`div`,l4,[k(`span`,{class:`small muted`},`每页 `+b(p4)+` 条`),k(`div`,u4,[l(w(D),{size:`small`,disabled:F.value===0,onClick:rt},{default:d(()=>[...t[33]||=[o(`上一页`,-1)]]),_:1},8,[`disabled`]),k(`span`,d4,b(F.value+1)+` / `+b(ut.value),1),l(w(D),{size:`small`,disabled:(F.value+1)*p4>=P.value,onClick:nt},{default:d(()=>[...t[34]||=[o(`下一页`,-1)]]),_:1},8,[`disabled`])])])],64)):(x(),I(w(cn),{key:3,title:`没有匹配的拨测记录`,desc:`可清除关键词、放宽状态或时段筛选，再继续查找。`},{default:d(()=>[l(w(D),{onClick:t[5]||=e=>re.value=``},{default:d(()=>[...t[28]||=[o(`清除关键词`,-1)]]),_:1})]),_:1})):(x(),I(w(cn),{key:2,title:`暂无拨测记录`,desc:`到「拨测策略」页选择目标发起一轮拨测，结果会自动出现在这里。`},{default:d(()=>[l(w(D),{type:`primary`,onClick:_t},{default:d(()=>[...t[27]||=[o(`去拨测`,-1)]]),_:1})]),_:1}))],512),[[a,ie.value]])]),W.open?(x(),I(w(mr),{key:0,title:`拨测详情`,size:`wide`,subtitle:W.record?W.record.target_name+` · `+W.record.created_at+`（本地时间）`:W.loading?`加载中…`:`记录不可用`,onClose:ot},{footer:d(()=>[W.record?(x(),I(w(D),{key:0,type:`error`,onClick:t[8]||=e=>function(e){ot(),st(e)}(W.record)},{default:d(()=>[...t[38]||=[o(`删除该记录`,-1)]]),_:1})):p(``,!0),l(w(D),{type:`primary`,onClick:ot},{default:d(()=>[...t[39]||=[o(`关闭`,-1)]]),_:1})]),default:d(()=>[W.loading?(x(),m(`div`,f4,[l(w(ln),{rows:5})])):W.error?(x(),I(w(pr),{key:1,tone:`bad`,title:`记录详情加载失败`},{default:d(()=>[k(`div`,null,b(W.error),1),t[37]||=k(`div`,{class:`mt8`},`建议：确认该记录未被删除后重试；若持续失败请刷新页面。`,-1),l(w(D),{size:`small`,class:`mt8`,onClick:t[7]||=e=>at(W.id)},{default:d(()=>[...t[36]||=[o(`重试`,-1)]]),_:1})]),_:1})):W.record?(x(),I(w(tu),{key:2,record:W.record},null,8,[`record`])):(x(),I(w(cn),{key:3,title:`未找到该记录`,desc:`记录可能已被删除，可返回列表刷新后重试。`}))]),_:1},8,[`subtitle`])):p(``,!0),G.open?(x(),I(w(an),{key:1,title:`删除拨测记录`,danger:``,loading:G.loading,"confirm-text":`确认删除`,message:`确定删除这条拨测记录吗？删除后无法恢复。`,onCancel:t[9]||=e=>G.open=!1,onConfirm:ct},null,8,[`loading`])):p(``,!0)]))}}),{ref:h4,reactive:g4,computed:_4,onMounted:e3,onUnmounted:t3}=window.Vue,n3=[{id:`set-work`,label:`工作时间`},{id:`set-limits`,label:`通用限制`},{id:`set-notify`,label:`告警通知`},{id:`set-backup`,label:`备份恢复`},{id:`set-cleanup`,label:`数据清理`},{id:`set-audit`,label:`操作留痕`},{id:`set-system`,label:`系统信息`}],r3=[{v:0,label:`周一`},{v:1,label:`周二`},{v:2,label:`周三`},{v:3,label:`周四`},{v:4,label:`周五`},{v:5,label:`周六`},{v:6,label:`周日`}],i3=[{v:`dials`,label:`拨测记录`},{v:`stress`,label:`压测任务`},{v:`plan_runs`,label:`计划执行历史`},{v:`chat`,label:`体验会话`},{v:`reports`,label:`报告文件`},{v:`monitor`,label:`监测样本`},{v:`monitor_events`,label:`已恢复事件`}],a3={"settings.update":`保存设置`,"target.create":`新建模型目标`,"target.update":`修改模型目标`,"target.delete":`删除模型目标`,"target.clone":`复制模型目标`,"target.import_create":`导入新建目标`,"target.import_update":`导入覆盖目标`,"plan.create":`新建拨测计划`,"plan.update":`修改拨测计划`,"plan.delete":`删除拨测计划`,"plan.pause":`暂停拨测计划`,"plan.resume":`恢复拨测计划`,"plan.run_now":`立即执行计划`,"plan.cancel":`取消计划轮次`,"strategy.create":`新建拨测策略`,"strategy.update":`修改拨测策略`,"strategy.delete":`删除拨测策略`,"system.export":`导出整包数据`,"system.restore":`导入恢复数据`,"system.cleanup":`清理历史数据`,"incident.create":`新建异常`,"incident.ack":`认领异常`,"incident.status":`变更异常状态`,"incident.verify":`验证异常`,"incident.silence":`静默异常`,"notify_channels.save":`保存告警渠道`,"notify_escalation.save":`保存告警升级`,"usage.feedback":`提交使用反馈`},o3={target:`模型目标`,plan:`拨测计划`,strategy:`拨测策略`,settings:`平台设置`,system:`数据维护`,incident:`异常`,notify_channel:`告警渠道`,usage:`使用分析`},s3={components:{ConfirmDialog:an,EmptyState:cn,LoadingBlock:ln,MetricHelp:nn,StBadge:lr,Kpi:ur,PageHead:dr,SectionHead:$,Callout:pr},setup(){let e=h4(!0),t=h4(``),n=h4(!1),r=h4(!1),i=h4(!1),a=h4(!1),o=h4(!1),s=h4(null),c=h4(null),l=h4([]),u=h4(null),d=h4([]),f=h4(null),p=h4(null),m=h4(!1),h=h4(!1),g=g4({days:30,scopes:[`dials`,`stress`,`plan_runs`,`chat`,`reports`,`monitor_events`]}),_=g4({max_image_size_mb:10,max_images_per_request:4,work_start:`09:00`,work_end:`18:00`,workdays:[0,1,2,3,4]});async function v(){e.value=!0,t.value=``;try{let[e,t,n,r,i]=await Promise.all([K.get(`/api/settings`),K.get(`/api/system/info`),K.get(`/api/system/backups`),K.get(`/api/system/time`),K.get(`/api/audit?limit=10`).catch(()=>null)]);s.value=t,c.value=t.disk_usage||null,l.value=n.items||[],u.value=r,d.value=i&&i.items||[],Object.assign(_,{max_image_size_mb:e.max_image_size_mb,max_images_per_request:e.max_images_per_request,work_start:e.work_start,work_end:e.work_end,workdays:[...e.workdays||[0,1,2,3,4]]})}catch(e){t.value=Z(e)}finally{e.value=!1,setTimeout(I,0)}}let y=_4(()=>{let e=l.value.filter(e=>e.created_at);return e.length?e.slice().sort((e,t)=>String(t.created_at).localeCompare(String(e.created_at)))[0]:null}),b=_4(()=>{let e=s.value,t=c.value,n=y.value;return[{label:`运行时长`,value:e?hn(e.uptime_sec):null,unit:``,sub:e?`schema v`+e.schema_version+` · `+e.host+`:`+e.port:`未提供（系统信息未加载）`,tone:``,tip:`本机服务进程自启动以来的运行时长。`},{label:`数据占用`,value:e?fn(e.data_usage_bytes):null,unit:``,sub:t?`数据库 `+fn(t.db_bytes)+` · 图片 `+fn(t.images_bytes):`未提供（占用明细不可用）`,tone:``,tip:`数据目录总占用；明细包含数据库、图片、报告与备份。`},{label:`备份文件`,value:l.value.length,unit:`个`,sub:n?`最近 `+mn(n.created_at):`未提供（暂无备份文件）`,tone:``,tip:`数据目录中保留的数据库备份文件数量。`},{label:`运行中监测目标`,value:e?(e.monitor_running||[]).length:null,unit:`个`,sub:e?`拨测计划 `+(e.plans_count||0)+` 个 · 运行中计划拨测 `+(e.running_plans??0)+` 个`:`未提供（系统信息未加载）`,tone:``,tip:`当前处于监测运行状态的目标数量。`}]}),x=h4([]),S=h4([]),C=g4({name:``,type:`wecom`,url:``}),w={wecom:{title:`企业微信：群机器人`,text:`值班群右上角「…」→「群机器人」→「添加机器人」→ 复制 Webhook 地址（域名 qyapi.weixin.qq.com，末尾带 key 参数）。企业微信不需要额外安全设置。`},dingtalk:{title:`钉钉：自定义机器人`,text:`群设置 →「智能群助手」→「添加机器人」→「自定义」→ 安全设置选「自定义关键词」并填写「异常」。若勾选「加签」，平台无法生成签名，推送会返回 HTTP 403。`},feishu:{title:`飞书：自定义机器人`,text:`群设置 →「群机器人」→「添加机器人」→「自定义机器人」→ 复制 Webhook 地址；安全设置选「自定义关键词」时请包含「异常」，否则飞书会拒收消息。`},generic:{title:`通用 Webhook`,text:`任何接受 JSON POST 的地址都可以：正文为 {"msgtype":"text","text":{"content":"…"}}，平台按 2xx 判定成功。自建接收端常用于本机验证。`}},T=_4(()=>w[C.type]||w.generic),E={wecom:`企业微信`,dingtalk:`钉钉`,feishu:`飞书`,generic:`通用 Webhook`},D=e=>E[e]||e||`—`,O=h4(null),k=[{value:`critical`,label:`严重`},{value:`warning`,label:`警告`},{value:`info`,label:`提示`}],A=g4({enabled:!1,after_minutes:15,repeat_max:2,severities:[`critical`],second_after_minutes:30,second_channel_ids:[]}),j=h4(!1);async function M(){try{let[e,t,n]=await Promise.all([K.get(`/api/notify/channels`),K.get(`/api/notify/deliveries`),K.get(`/api/notify/escalation`).catch(()=>null)]);x.value=e.items||[],S.value=t.items||[],n&&(A.enabled=!!n.enabled,A.after_minutes=Number(n.after_minutes)||15,A.repeat_max=Number(n.repeat_max)||0,A.severities=(n.severities||[`critical`]).slice(),A.second_after_minutes=Number(n.second_after_minutes)||30,A.second_channel_ids=(n.second_channel_ids||[]).slice())}catch{}}async function N(e){try{let t=await K.put(`/api/notify/channels`,{channels:e});return x.value=t.items||[],!0}catch(e){return J(Z(e),`warn`),!1}}function P(e){let t=String(e||``).toUpperCase();return t.includes(`403`)?`对方拒绝了这次推送：钉钉/飞书若开启「加签」或关键词不匹配会返回 403，请把安全设置改成「自定义关键词」并包含「异常」。`:t.includes(`404`)?`地址路径不对：请确认复制的是完整 Webhook 地址（含 key 或 token 部分），不要漏掉尾部参数。`:t.includes(`400`)?`对方拒收消息格式：多为关键词或安全设置不匹配，请在机器人安全设置里加入关键词「异常」。`:t.includes(`TIMEOUT`)||t.includes(`CONNECT`)?`连不上对方服务器：本机可能断网，或该地址需要代理（平台固定不走系统代理）。`:t?`对方返回 ${e}，请核对地址与机器人的安全设置。`:`没有收到响应，请核对 Webhook 地址是否完整。`}let F=h4(n3[0].id);function I(){if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-4){F.value=n3[n3.length-1].id;return}let e=n3[0].id;for(let t of n3){let n=document.getElementById(t.id);if(n){if(n.getBoundingClientRect().top<=140)e=t.id;else break}}F.value=e}return e3(()=>{v(),M(),window.addEventListener(`scroll`,I,{passive:!0}),I()}),t3(()=>{window.removeEventListener(`scroll`,I)}),{SETTING_SECTIONS:n3,activeSection:F,jumpSection:function(e){let t=document.getElementById(e);t&&(F.value=e,t.scrollIntoView({behavior:`smooth`,block:`start`}))},loading:e,loadError:t,saving:n,backing:r,exporting:i,restoring:a,cleaning:o,info:s,usage:c,backups:l,timeInfo:u,auditItems:d,actionLabel:function(e){let t=String(e||``);return a3[t]||t||`—`},objectLabel:function(e){let t=String(e||``);return o3[t]||t||`—`},fmtAuditTime:function(e){return e?mn(e.created_at||e.ts||``):`—`},restoreFile:f,restoreInput:p,pendingRestore:m,pendingCleanup:h,cleanupForm:g,form:_,WEEKDAYS:r3,CLEANUP_SCOPES:i3,sysKpis:b,latestBackup:y,load:v,save:async function(){if(!_.workdays.length)return J(`至少选择一个工作日`,`warn`);n.value=!0;try{let e={max_image_size_mb:Number(_.max_image_size_mb),max_images_per_request:Number(_.max_images_per_request),work_start:_.work_start,work_end:_.work_end,workdays:[..._.workdays]};await K.put(`/api/settings`,e),J(`系统设置已保存并即时生效`),await v()}catch(e){J(Z(e),`error`,5e3)}finally{n.value=!1}},backupNow:async function(){r.value=!0;try{let e=await K.post(`/api/system/backup`);J(`已生成备份：${e.backup.name}（${fn(e.backup.size_bytes)}）`),l.value=e.items||[];let t=await K.get(`/api/system/info`);s.value=t,c.value=t.disk_usage||null}catch(e){J(Z(e),`error`)}finally{r.value=!1}},exportArchive:async function(){i.value=!0;try{J(`已导出备份包：`+await K.download(`/api/system/export?include_images=true`,{fallbackName:`platform-backup.zip`}))}catch(e){J(Z(e),`error`,5e3)}finally{i.value=!1}},pickRestore:function(e){let t=e.target.files&&e.target.files[0];f.value=t||null,t&&(m.value=!0)},confirmRestore:async function(){if(f.value){a.value=!0;try{let e=new FormData;e.append(`file`,f.value);let t=await K.postForm(`/api/system/restore`,e);J(`恢复完成：来自 schema v`+t.restored_from_version+`，已恢复图片 `+t.images_restored+` 个`,`success`,6e3),m.value=!1,f.value=null,await v(),setTimeout(()=>window.location.reload(),1200)}catch(e){J(Z(e),`error`,8e3)}finally{a.value=!1,p.value&&(p.value.value=``)}}},confirmCleanup:async function(){o.value=!0;try{let e=await K.post(`/api/system/cleanup`,{days:Number(g.days),scopes:[...g.scopes]}),t=Object.entries(e.deleted||{}).map(([e,t])=>`${e}: ${t}`).join(`，`);J(`清理完成（${e.days} 天前）：${t}`,`success`,6e3),h.value=!1,await v()}catch(e){J(Z(e),`error`,6e3)}finally{o.value=!1}},toggleWorkday:function(e){let t=_.workdays.indexOf(e);t>=0?_.workdays.splice(t,1):_.workdays.push(e),_.workdays.sort()},fmtBytes:fn,fmtDateTime:mn,fmtDuration:hn,slotBadgeClass:gn,metricHelp:Q,channels:x,deliveries:S,channelDraft:C,addChannel:async function(){let e=String(C.name||``).trim(),t=String(C.url||``).trim();if(!e||!t)return J(`请填写渠道名称与 Webhook 地址`,`warn`);await N([...x.value.map(e=>({...e})),{name:e,type:C.type,url:t,enabled:!0,events:[]}])&&(C.name=``,C.url=``,J(`通知渠道已保存`))},removeChannel:async function(e){await N(x.value.filter(t=>t.id!==e).map(e=>({...e})))&&J(`渠道已移除`)},toggleChannel:async function(e){await N(x.value.map(t=>({...t,enabled:t.id===e.id?!t.enabled:t.enabled})))},testChannel:async function(e){let t=x.value.find(t=>t.id===e),n=t?t.name:e;try{let t=await K.post(`/api/notify/test`,{channel_id:e});O.value=t.ok?{name:n,ok:!0,text:`测试消息已送达，该渠道可用。`}:{name:n,ok:!1,text:P(t.error)},J(t.ok?`测试消息已投递`:`投递失败，下方有原因与建议`,t.ok?`ok`:`warn`),await M()}catch(e){O.value={name:n,ok:!1,text:Z(e)},J(Z(e),`warn`)}},loadNotify:M,channelGuide:T,lastTest:O,channelTypeText:D,ESCALATION_SEVERITIES:k,escalation:A,savingEscalation:j,saveEscalation:async function(){j.value=!0;try{let e=await K.put(`/api/notify/escalation`,{enabled:A.enabled,after_minutes:A.after_minutes,repeat_max:A.repeat_max,severities:A.severities.slice(),second_after_minutes:A.second_after_minutes,second_channel_ids:A.second_channel_ids.slice()});A.enabled=!!e.enabled,A.after_minutes=Number(e.after_minutes)||15,A.repeat_max=Number(e.repeat_max)||0,A.severities=(e.severities||[]).slice(),A.second_after_minutes=Number(e.second_after_minutes)||30,A.second_channel_ids=(e.second_channel_ids||[]).slice(),J(`升级配置已保存`)}catch(e){J(Z(e),`warn`)}finally{j.value=!1}}}},template:`
  <div class="fade-in settings-page">
    <PageHead title="系统设置" desc="平台共性配置：工作时间、通用限制、告警通知、备份恢复、数据清理、操作留痕与系统信息；拨测/压测/监测专属设置已移至各模块设置。">
      <template #actions>
        <button class="btn" @click="load" :disabled="saving || loading">重新加载</button>
        <button class="btn btn-primary" @click="save" :disabled="saving || loading">
          <span v-if="saving" class="spinner"></span>{{ saving ? '保存中' : '保存系统设置' }}
        </button>
      </template>
    </PageHead>

    <div v-if="loading" class="card card-pad"><LoadingBlock :rows="5" /></div>
    <Callout v-else-if="loadError" tone="bad" title="设置加载失败">
      <div>{{ loadError }}</div>
      <div class="mt8">建议：确认本机服务仍在运行后重试；若持续失败请刷新页面。</div>
      <button class="btn btn-sm mt8" @click="load">重试</button>
    </Callout>
    <template v-else>
      <div class="kpi-grid mb8">
        <Kpi v-for="k in sysKpis" :key="k.label" v-bind="k" />
      </div>
      <div class="small muted mb16">口径：以上为本机服务实时状态；「—」表示该项暂不可用，不等于 0。</div>

      <div class="settings-layout">
        <aside class="settings-toc" aria-label="设置分区导航">
          <div class="settings-toc-title">设置分区</div>
          <button v-for="s in SETTING_SECTIONS" :key="s.id" type="button" class="settings-toc-item"
            :class="{ active: activeSection === s.id }" :aria-current="activeSection === s.id ? 'true' : null"
            @click="jumpSection(s.id)">
            <span class="settings-toc-dot"></span><span>{{ s.label }}</span>
          </button>
          <div class="settings-toc-hint">共 {{ SETTING_SECTIONS.length }} 组 · 点击跳转</div>
        </aside>
      <div class="settings-body">

      <SectionHead id="set-work" title="工作时间与日历" desc="平台统一的工作时段与工作日判定：节假日 → 特殊工作日/调休 → 工作日+工作时段 → 非工作时段" />
      <div class="card card-pad mb16">
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-work-start">工作时段开始</label><input id="settings-work-start" class="input" type="time" aria-label="工作时段开始" v-model="form.work_start" /></div>
          <div class="form-row"><label for="settings-work-end">工作时段结束</label><input id="settings-work-end" class="input" type="time" aria-label="工作时段结束" v-model="form.work_end" /></div>
          <div class="form-row span-2">
            <label>当前时间标签</label>
            <div style="min-height:38px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span v-if="timeInfo" class="badge" :class="slotBadgeClass(timeInfo.time_slot)">{{ timeInfo.time_slot }}</span>
              <span v-if="timeInfo" class="small muted">下次切换 {{ fmtDuration(timeInfo.next_switch_in_sec) }} 后</span>
              <span v-else class="muted small">— 未提供</span>
            </div>
          </div>
          <div class="form-row span-2">
            <label>工作日</label>
            <div class="flex flex-wrap" style="gap:10px;min-height:38px;align-items:center">
              <label v-for="d in WEEKDAYS" :key="d.v" class="flex" style="cursor:pointer;gap:5px">
                <input type="checkbox" :aria-label="'工作日：' + d.label" :value="d.v" :checked="form.workdays.includes(d.v)" @change="toggleWorkday(d.v)" />{{ d.label }}
              </label>
            </div>
          </div>
        </div>
        <Callout class="mt12" tone="info" title="节假日与调休">
          <div>节假日与特殊工作日请在 <a href="#/calendar">时间日历</a> 页面维护；拨测计划、监测活跃时段与报告时间标签都会引用该工作时间。</div>
        </Callout>
      </div>

      <SectionHead id="set-limits" title="通用限制" desc="平台级输入限制：图片输入大小与数量，作用于模型体验与图片附件" />
      <div class="card card-pad mb16">
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-max-image-size">单张图片上限（MB）</label><input id="settings-max-image-size" class="input" type="number" min="1" max="100" aria-label="单张图片上限（MB）" v-model.number="form.max_image_size_mb" /></div>
          <div class="form-row"><label for="settings-max-images-request">单请求图片数上限</label><input id="settings-max-images-request" class="input" type="number" min="1" max="4" aria-label="单请求图片数上限" v-model.number="form.max_images_per_request" /></div>
        </div>
        <Callout class="mt12" tone="info" title="模块专属设置已独立">
          <div>拨测默认值、SLO 阈值与保留在 <a href="#/dial-settings">拨测设置</a>；压测上限、任务模板与对比阈值在 <a href="#/stress-settings">压测设置</a>；监测采样、健康阈值与保留在 <a href="#/monitor-settings">监测设置</a>。</div>
        </Callout>
      </div>

      <SectionHead id="set-notify" title="告警通知" desc="平台共用：拨测告警与监测告警共用 Webhook 渠道（企业微信/钉钉/飞书/通用）；地址含密钥页面仅显示掩码，告警认领与状态变更时自动推送">
        <template #actions>
          <button class="btn btn-sm btn-ghost" @click="loadNotify">刷新投递记录</button>
        </template>
      </SectionHead>
      <div class="card card-pad mb16">
        <EmptyState v-if="!channels.length" title="尚未配置通知渠道" desc="添加一个 Webhook 地址后，异常认领与状态变更会自动推送到值班群。" />
        <div v-else class="table-wrap mb12">
          <table class="table dense">
            <thead><tr><th>渠道</th><th>类型</th><th>地址</th><th>状态</th><th class="num">操作</th></tr></thead>
            <tbody>
              <tr v-for="c in channels" :key="c.id">
                <td class="cell-strong">{{ c.name }}</td>
                <td class="small">{{ channelTypeText(c.type) }}</td>
                <td class="small mono">{{ c.url }}</td>
                <td><StBadge :status="c.enabled ? 'ok' : 'idle'" :label="c.enabled ? '启用' : '停用'" /></td>
                <td class="num nowrap">
                  <button class="btn btn-sm" @click="testChannel(c.id)">测试</button>
                  <button class="btn btn-sm" @click="toggleChannel(c)">{{ c.enabled ? '停用' : '启用' }}</button>
                  <button class="btn btn-sm" @click="removeChannel(c.id)">删除</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="form-grid g2">
          <div class="form-row"><label for="notify-name">渠道名称</label><input id="notify-name" class="input" v-model="channelDraft.name" placeholder="如：值班群" /></div>
          <div class="form-row"><label for="notify-type">渠道类型</label><select id="notify-type" class="input" v-model="channelDraft.type"><option value="wecom">企业微信</option><option value="dingtalk">钉钉</option><option value="feishu">飞书</option><option value="generic">通用 Webhook</option></select></div>
          <div class="form-row span-2"><label for="notify-url">Webhook 地址（仅支持 http 或 https）</label><input id="notify-url" class="input mono" v-model="channelDraft.url" placeholder="填入机器人 Webhook 地址" /></div>
          <div class="form-row span-2"><Callout :title="channelGuide.title">{{ channelGuide.text }}</Callout></div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end"><button class="btn btn-primary btn-sm" @click="addChannel">添加渠道</button></div>
        </div>
        <div v-if="lastTest" class="small" style="margin-top:8px">
          <StBadge :status="lastTest.ok ? 'ok' : 'warn'" :label="lastTest.ok ? '测试成功' : '测试失败'" />
          <span class="muted"> {{ lastTest.name }}：{{ lastTest.text }}</span>
        </div>
        <div v-if="deliveries.length" class="small muted" style="margin-top:8px">
          <div>最近投递（最新在上）：</div>
          <div v-for="d in deliveries.slice(0, 3)" :key="d.at + d.channel_name + d.event">
            {{ fmtDateTime(d.at) }} · {{ d.channel_name }} · {{ d.event }} · {{ d.ok ? '成功' : '失败：' + (d.error || '未知原因') }}
          </div>
        </div>

        <div class="section-head" style="margin-top:16px">
          <div>
            <div class="section-title">超时升级</div>
            <div class="section-desc">未认领的异常超过设定时长后自动再次推送；默认关闭，已认领、进行中与静默中的异常不升级。</div>
          </div>
        </div>
        <div class="form-grid g2">
          <div class="form-row" style="justify-content:flex-end">
            <label for="notify-escalation-enabled">开启超时升级</label>
            <label class="switch">
              <input id="notify-escalation-enabled" type="checkbox" aria-label="开启超时升级" v-model="escalation.enabled" />
              <span class="switch-track"></span><span class="small muted">{{ escalation.enabled ? '开启' : '关闭' }}</span>
            </label>
          </div>
          <div class="form-row"><label for="notify-escalation-after">超时时长（分钟）</label><input id="notify-escalation-after" class="input" type="number" min="5" max="1440" aria-label="超时时长（分钟）" v-model.number="escalation.after_minutes" /></div>
          <div class="form-row"><label for="notify-escalation-repeat">最多升级次数</label><input id="notify-escalation-repeat" class="input" type="number" min="0" max="5" aria-label="最多升级次数" v-model.number="escalation.repeat_max" /></div>
          <div class="form-row">
            <label>升级的严重度</label>
            <div class="flex flex-wrap" style="gap:12px;align-items:center;min-height:38px">
              <label v-for="s in ESCALATION_SEVERITIES" :key="s.value" class="small flex" style="gap:6px;align-items:center">
                <input type="checkbox" :value="s.value" v-model="escalation.severities" />{{ s.label }}
              </label>
            </div>
          </div>
          <div class="form-row"><label for="notify-escalation-second-after">第二级等待（分钟）</label><input id="notify-escalation-second-after" class="input" type="number" min="5" max="2880" aria-label="第二级等待（分钟）" v-model.number="escalation.second_after_minutes" /></div>
          <div class="form-row">
            <label>第二级升级渠道</label>
            <div class="flex flex-wrap" style="gap:12px;align-items:center;min-height:38px">
              <label v-for="c in channels" :key="c.id" class="small flex" style="gap:6px;align-items:center">
                <input type="checkbox" :value="c.id" v-model="escalation.second_channel_ids" />{{ c.name }}
              </label>
              <span v-if="!channels.length" class="small muted">先在上方添加渠道后才能选择</span>
            </div>
          </div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end">
            <button class="btn btn-primary btn-sm" @click="saveEscalation" :disabled="savingEscalation">
              <span v-if="savingEscalation" class="spinner"></span>保存升级配置
            </button>
          </div>
        </div>
        <div class="small muted mt8">一级升级沿用「新开告警」订阅；开启第二级后，仍未认领的异常到点会只推送到你勾选的渠道（建议填负责人/值班长），且只推一次。投递记录中事件显示为 escalate / escalate2。</div>
      </div>

      <SectionHead id="set-backup" title="备份恢复" desc="备份使用 SQLite Online Backup API；整包导出包含数据库与图片库，可在同版本平台导入恢复" />
      <div class="card card-pad mb16">
        <div class="flex between flex-wrap mb12" style="gap:10px">
          <div class="flex flex-wrap" style="gap:10px">
            <button class="btn btn-sm btn-primary" @click="backupNow" :disabled="backing"><span v-if="backing" class="spinner"></span>{{ backing ? '备份中' : '立即备份' }}</button>
            <button class="btn btn-sm" @click="exportArchive" :disabled="exporting"><span v-if="exporting" class="spinner"></span>{{ exporting ? '导出中' : '导出整包（DB+图片）' }}</button>
          </div>
          <span class="small muted" v-if="restoreFile">已选择：{{ restoreFile.name }}</span>
        </div>

        <Callout v-if="info && info.startup_backup && info.startup_backup.error" tone="warn" title="启动自动备份失败" class="mb12">{{ info.startup_backup.error }}</Callout>
        <Callout v-else-if="info && info.startup_backup && info.startup_backup.created && info.startup_backup.created.length" tone="info" title="本次启动已自动备份" class="mb12">{{ info.startup_backup.created.join('、') }}</Callout>

        <div class="table-wrap" style="max-height:210px;overflow-y:auto" v-if="backups.length">
          <table class="table dense">
            <thead><tr><th>文件名</th><th class="num">大小</th><th>时间</th></tr></thead>
            <tbody>
              <tr v-for="b in backups" :key="b.name">
                <td class="mono small">{{ b.name }}</td>
                <td class="num small">{{ fmtBytes(b.size_bytes) }}</td>
                <td class="small muted nowrap">{{ fmtDateTime(b.created_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <EmptyState v-else title="暂无备份文件" desc="点击「立即备份」生成一份数据库备份。" />

        <div style="margin-top:16px;padding:14px;border:1px solid var(--st-bad-line);border-radius:12px;background:var(--st-bad-bg)">
          <div class="flex between flex-wrap" style="gap:10px;align-items:center">
            <div style="min-width:0">
              <div style="font-weight:700;color:var(--st-bad)">导入恢复（危险操作）</div>
              <div class="small" style="color:#7f1d1d;line-height:1.6">将使用备份包覆盖当前数据库与图片库，恢复前会自动生成 pre-restore 备份；需确保没有运行中的压测、监测或计划任务。</div>
            </div>
            <label class="btn btn-sm btn-danger-solid" style="cursor:pointer">
              <input ref="restoreInput" type="file" accept=".zip" aria-label="选择导入恢复备份包" style="display:none" @change="pickRestore" />
              导入恢复…
            </label>
          </div>
        </div>
      </div>

      <SectionHead id="set-cleanup" title="清理" desc="清理前自动备份；监测原始样本与 1 分钟聚合按各自保留期清理，未过期事件保留" />
      <div class="card card-pad mb16" style="border-color:var(--st-bad-line)">
        <Callout tone="bad" title="危险操作：删除的数据无法恢复" class="mb12">
          将删除所选范围内指定天数之前的数据，并在清理前自动备份；执行前请确认范围与天数。
        </Callout>
        <div class="form-grid g2">
          <div class="form-row"><label for="settings-cleanup-days">清理该天数之前的数据</label><input id="settings-cleanup-days" class="input" type="number" min="1" max="3650" aria-label="清理该天数之前的数据" v-model.number="cleanupForm.days" /></div>
          <div class="form-row span-2">
            <label>清理范围</label>
            <div class="flex flex-wrap" style="gap:12px;min-height:38px;align-items:center">
              <label v-for="s in CLEANUP_SCOPES" :key="s.v" class="flex" style="gap:5px;cursor:pointer"><input type="checkbox" :aria-label="'清理范围：' + s.label" :value="s.v" v-model="cleanupForm.scopes" />{{ s.label }}</label>
            </div>
          </div>
          <div class="form-row span-2" style="flex-direction:row;justify-content:flex-end">
            <button class="btn btn-danger-solid btn-sm" @click="pendingCleanup = true" :disabled="cleaning || !cleanupForm.scopes.length">
              <span v-if="cleaning" class="spinner"></span>执行清理
            </button>
          </div>
        </div>
      </div>

      <SectionHead id="set-audit" title="最近操作留痕" desc="记录设置保存、模型目标与拨测计划变更、数据导出/恢复/清理等关键动作；只保存在本机数据库">
        <template #actions><span class="small muted">最近 {{ auditItems.length }} 条</span></template>
      </SectionHead>
      <div class="card card-pad mb16">
        <EmptyState v-if="!auditItems.length" title="暂无操作记录" desc="保存设置、修改拨测计划或执行数据维护后，会在这里留下记录。" />
        <div v-else class="table-wrap">
          <table class="table dense">
            <thead><tr><th>时间</th><th>操作</th><th>对象</th><th>操作者</th></tr></thead>
            <tbody>
              <tr v-for="a in auditItems" :key="a.id">
                <td class="num nowrap small">{{ fmtAuditTime(a) }}</td>
                <td class="cell-strong">{{ actionLabel(a.action) }}</td>
                <td class="small">{{ objectLabel(a.object_type) }}<span class="muted" v-if="a.object_id"> · {{ a.object_id }}</span></td>
                <td class="small muted">{{ a.actor || 'local' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <SectionHead id="set-system" title="系统信息" desc="本机服务状态、数据目录与离线约束" />
      <div class="grid g2" style="align-items:start">
        <div class="card card-pad">
          <SectionHead title="运行信息" desc="本机服务状态与数据目录">
            <template #actions>
              <StBadge status="ok" label="运行中" />
            </template>
          </SectionHead>
          <div class="kv-list" style="grid-template-columns:1fr" v-if="info">
            <div class="kv"><span class="kv-k">版本</span><span class="kv-v mono">{{ info.version }}</span></div>
            <div class="kv"><span class="kv-k">监听地址</span><span class="kv-v mono">{{ info.host }}:{{ info.port }}（仅回环）</span></div>
            <div class="kv"><span class="kv-k">数据目录</span><span class="kv-v mono" style="white-space:normal;word-break:break-all">{{ info.data_dir }}</span></div>
            <div class="kv"><span class="kv-k">数据结构版本</span><span class="kv-v mono">schema v{{ info.schema_version }}</span></div>
            <div class="kv"><span class="kv-k">数据占用</span><span class="kv-v mono">{{ fmtBytes(info.data_usage_bytes) }}</span></div>
            <div class="kv" v-if="usage"><span class="kv-k">占用明细</span><span class="kv-v small mono" style="white-space:normal">数据库 {{ fmtBytes(usage.db_bytes) }} · 图片 {{ fmtBytes(usage.images_bytes) }} · 报告 {{ fmtBytes(usage.reports_bytes) }} · 备份 {{ fmtBytes(usage.backups_bytes) }}</span></div>
            <div class="kv"><span class="kv-k">运行时长</span><span class="kv-v mono">{{ fmtDuration(info.uptime_sec) }}</span></div>
            <div class="kv"><span class="kv-k">运行中监测目标</span><span class="kv-v mono">{{ (info.monitor_running || []).length }} 个</span></div>
            <div class="kv"><span class="kv-k">拨测计划</span><span class="kv-v mono">{{ info.plans_count || 0 }} 个</span></div>
            <div class="kv"><span class="kv-k">运行中计划拨测</span><span class="kv-v mono">{{ info.running_plans ?? 0 }} 个</span></div>
            <div class="kv"><span class="kv-k">实例标识</span><span class="kv-v mono">{{ info.instance_id }}</span></div>
          </div>
          <EmptyState v-else title="暂无系统信息" desc="系统信息加载失败或暂不可用，可点击「重新加载」重试。" />
        </div>

        <div class="card card-pad">
          <SectionHead title="本机安全与离线约束" desc="面向内网单机部署的轻量防护" />
          <div class="flex-col" style="gap:9px">
            <Callout tone="info">仅监听 <b>127.0.0.1</b>；配置为非回环地址将启动失败。所有请求校验 Host 头（仅允许 127.0.0.1 / localhost），写操作需携带启动时生成的本地令牌。</Callout>
            <Callout tone="info">前端资源、字体、图表库全部本地打包，运行期无 CDN / 遥测 / 外部接口请求；访问目标服务忽略 HTTP_PROXY。</Callout>
            <Callout tone="info">时间戳统一以本地时间（naive ISO8601）存储；API Key 仅保存在本机 SQLite，展示、日志、报告与导出默认脱敏。</Callout>
            <Callout tone="warn" title="单进程运行约束">单进程单 worker 运行（压测互斥、周期调度与熔断状态保存在进程内存）；请勿使用多 worker 或 reload 模式启动。</Callout>
          </div>
        </div>
      </div>

      </div>
      </div>
      <div class="save-bar"><div class="small muted">修改后点击保存，参数即时生效</div><div class="save-bar-actions"><button class="btn" @click="load" :disabled="saving || loading">重新加载</button><button class="btn btn-primary" @click="save" :disabled="saving || loading">{{ saving ? '保存中' : '保存系统设置' }}</button></div></div>
    </template>

    <ConfirmDialog
      v-if="pendingRestore"
      title="导入恢复数据库"
      :message="'将使用备份包「' + (restoreFile ? restoreFile.name : '') + '」覆盖当前数据库与图片库。恢复前会自动生成 pre-restore 备份，但仍建议先导出当前整包。需确保没有运行中的压测、监测或计划任务。'"
      confirm-text="确认恢复"
      danger
      :loading="restoring"
      @confirm="confirmRestore"
      @cancel="pendingRestore = false"
    />
    <ConfirmDialog
      v-if="pendingCleanup"
      title="执行数据清理"
      :message="'将删除 ' + cleanupForm.days + ' 天前的所选范围数据（' + cleanupForm.scopes.join('、') + '），并在清理前自动备份。此操作不可撤销，是否继续？'"
      confirm-text="确认清理"
      danger
      :loading="cleaning"
      @confirm="confirmCleanup"
      @cancel="pendingCleanup = false"
    />
  </div>`},{ref:c3,reactive:l3,computed:u3,onMounted:d3,onBeforeUnmount:f3,watch:p3}=window.Vue,m3={open:{label:`待处理`,badge:`failed`,order:0},acknowledged:{label:`已确认`,badge:`warn`,order:1},in_progress:{label:`处理中`,badge:`running`,order:2},resolved:{label:`已解决`,badge:`ok`,order:4},ignored:{label:`已忽略`,badge:`cancelled`,order:5},false_positive:{label:`误报`,badge:`cancelled`,order:6}},h3=[{v:``,label:`全部状态`},{v:`open`,label:`待处理`},{v:`acknowledged`,label:`已确认`},{v:`in_progress`,label:`处理中`},{v:`resolved`,label:`已解决`},{v:`ignored`,label:`已忽略`},{v:`false_positive`,label:`误报`}],g3={critical:{label:`严重`,badge:`failed`,rank:0},high:{label:`高`,badge:`failed`,rank:1},medium:{label:`警告`,badge:`warn`,rank:2},low:{label:`低`,badge:`idle`,rank:3},unknown:{label:`未分级`,badge:`unknown`,rank:4}},_3=[{v:``,label:`全部级别`},{v:`critical`,label:`严重`},{v:`high`,label:`高`},{v:`medium`,label:`警告`},{v:`low`,label:`提示`},{v:`unknown`,label:`未分级`}],e6=[`resolved`,`ignored`,`false_positive`],t6=[{key:`in_progress`,label:`标记处理中`},{key:`resolved`,label:`标记已解决`},{key:`ignored`,label:`忽略`},{key:`false_positive`,label:`标记误报`}],n6=[{key:`actions`,label:`处置`},{key:`evidence`,label:`证据与建议`},{key:`baseline`,label:`基线与变更`},{key:`timeline`,label:`事件时间线`}];function r6(e){return Array.isArray(e)?e:e&&Array.isArray(e.items)?e.items:e&&Array.isArray(e.data)?e.data:e&&Array.isArray(e.events)?e.events:[]}function i6(e){return e!=null&&e!==``&&!Number.isNaN(Number(e))}function a6(e){if(e==null||e===``)return`—`;if(typeof e==`boolean`)return e?`是`:`否`;if(typeof e==`object`)try{let t=JSON.stringify(e);return t.length>160?`${t.slice(0,157)}…`:t}catch{return`—`}return String(e)}function o6(e){if(!e)return`—`;let t=String(e);return t.length>=19?t.slice(0,19).replace(`T`,` `):t.replace(`T`,` `)}function s6(e){let t=String(e||``).toLowerCase();return t===`critical`||t===`fatal`||t===`p0`?`critical`:t===`high`||t===`error`||t===`p1`?`high`:t===`warning`||t===`warn`||t===`medium`||t===`p2`?`medium`:t===`low`||t===`info`||t===`p3`?`low`:`unknown`}function c6(e){return m3[String(e||``).toLowerCase()]||{label:e?String(e):`未知`,badge:`unknown`,order:9}}function l6(e){if(!e||typeof e!=`object`)return null;let t=e.baseline&&typeof e.baseline==`object`?e.baseline:e,n=[],r=(e,t)=>{t!=null&&(typeof t==`object`&&!Array.isArray(t)?n.push({label:String(e),baseline:t.baseline===void 0?t.expected===void 0?t.p50:t.expected:t.baseline,current:t.current===void 0?t.value:t.current,delta:t.delta===void 0?t.deviation:t.delta,unit:t.unit||``,note:t.note||t.source||``}):n.push({label:String(e),baseline:t,current:null,delta:null,unit:``,note:``}))},i=t.metrics||e.metrics;Array.isArray(i)?i.forEach(e=>r(e&&(e.metric||e.key||e.name),e)):i&&typeof i==`object`&&Object.entries(i).forEach(([e,t])=>r(e,t));let a=t.items||e.items;return Array.isArray(a)&&a.forEach(e=>{e&&typeof e==`object`&&n.push({label:String(e.metric||e.key||e.name||`指标`),baseline:e.baseline===void 0?e.expected:e.baseline,current:e.current===void 0?e.value:e.current,delta:e.delta===void 0?e.deviation:e.delta,unit:e.unit||``,note:e.note||``})}),{days:e.days||t.days||7,sample:e.sample_count===void 0?t.sample_count===void 0?e.samples:t.sample_count:e.sample_count,sufficient:e.sufficient===void 0?e.sample_sufficient===void 0?t.sufficient:e.sample_sufficient:e.sufficient,rows:n}}function u6(e){return r6(e).map((e,t)=>!e||typeof e!=`object`?null:{id:String(e.id||t),ts:e.ts||e.changed_at||e.created_at||e.time||``,field:String(e.field||e.path||e.key||e.name||`变更`),oldValue:a6(e.old_value===void 0?e.before:e.old_value),newValue:a6(e.new_value===void 0?e.after:e.new_value),source:String(e.source||e.actor||e.origin||``)}).filter(Boolean)}function d6(e){return r6(e).map((e,t)=>!e||typeof e!=`object`?null:{id:String(e.id||t),ts:e.ts||e.created_at||e.time||e.at||``,kind:String(e.kind||e.type||e.event||`事件`),title:String(e.title||e.message||e.kind||`事件`),detail:String(e.detail||e.message||e.note||``),actor:String(e.actor||e.owner||e.user||``)}).filter(Boolean)}function f6(e){return r6(e).map((e,t)=>!e||typeof e!=`object`?null:{id:String(e.id||t),ts:e.ts||e.created_at||e.time||``,action:String(e.action||e.operation||e.kind||`操作`),actor:String(e.actor||e.owner||e.user||``),detail:a6(e.detail===void 0?e.note===void 0?e.payload:e.note:e.detail)}).filter(Boolean)}var p6=[15,60,240];function m6(e){return e===60?`1 小时`:e===240?`4 小时`:`${e} 分钟`}function h6(e){let t=new Date(Date.now()+e*6e4),n=e=>String(e).padStart(2,`0`);return`${t.getFullYear()}-${n(t.getMonth()+1)}-${n(t.getDate())}T${n(t.getHours())}:${n(t.getMinutes())}:${n(t.getSeconds())}`}var g6={components:{EmptyState:cn,LoadingBlock:ln,StBadge:lr,Kpi:ur,PageHead:dr,SectionHead:$,FilterBar:fr,Callout:pr,Drawer:mr},props:{query:{type:Object,default:()=>({})},lockedSource:{type:String,default:``}},setup(e){let t=!0;f3(()=>{t=!1});let n=u3(()=>e.lockedSource===`dial`||e.lockedSource===`monitor`?e.lockedSource:``),r=u3(()=>n.value===`dial`?`#/dial-alerts`:n.value===`monitor`?`#/monitor-alerts`:`#/incidents`),i=u3(()=>n.value===`dial`?`拨测告警`:n.value===`monitor`?`监测告警`:`告警中心`),a=u3(()=>n.value===`dial`?`拨测 SLO 告警闭环：连续未达标自动产生告警，支持确认、处理、关闭、静默与关闭后验证。`:n.value===`monitor`?`监测事件告警闭环：离线、状态异常与 KV/排队阈值触发告警，支持确认、处理、关闭、静默与验证采样。`:`按来源分开处置：监测告警（离线/状态/阈值）与拨测告警（SLO 看门狗）；确认、处理、关闭、静默与验证都会写入事件时间线。`),o=c3(!0),s=c3(!1),c=c3(``),l=c3([]),u=c3(0),d=c3([]),f=c3([]),p=l3({status:``,target_id:``,severity:``,source:n.value===`dial`?`dial`:`monitor`,limit:20,offset:0}),m=c3(!1),h=c3(``),g=c3(`actions`),_=c3(!1),v=c3(``),y=c3(null),b=c3([]),x=c3(``),S=c3([]),C=c3(``),w=c3(null),T=c3(``),E=c3([]),D=c3(``),O=c3(``),k=l3({busy:!1,error:``,result:null}),A=l3({owner:``,note:``,close_reason:``,until:``}),j=l3({owner:``,close_reason:``,until:``}),M=c3([]),N=l3({step:``,busy:!1,done:0,total:0}),P=u3(()=>{let e={};return f.value.forEach(t=>{e[t.id]=t.name||t.id}),e});function F(e){let t=String(e.silenced_until||e.silence_until||``);if(!t)return!1;let n=Date.parse(t.replace(` `,`T`));return Number.isFinite(n)?n>Date.now():!1}function I(e){let t=String(e.status||`open`).toLowerCase(),n=s6(e.severity||e.level);return{id:String(e.id),title:String(e.title||e.summary||e.kind||`未命名异常`),status:t,statusMeta:c6(t),severity:n,severityMeta:g3[n],targetId:e.target_id||e.target&&e.target.id||``,targetName:function(e){if(!e)return`—`;if(e.target_name)return String(e.target_name);let t=e.target_id||e.target&&e.target.id;return t?P.value[t]||String(t):`—`}(e),owner:e.owner?String(e.owner):``,firstSeen:e.first_seen_at||e.created_at||e.started_at||``,lastSeen:e.last_seen_at||e.updated_at||e.created_at||``,silencedUntil:e.silenced_until||e.silence_until||``,silenced:F(e),recurrenceCount:i6((e.evidence||{}).recurrence_count)?Number(e.evidence.recurrence_count):0,closeReason:e.close_reason?String(e.close_reason):``,selectable:![`resolved`,`ignored`,`false_positive`].includes(t),raw:e}}let L=u3(()=>{let e=l.value.map(I);return p.severity&&(e=e.filter(e=>e.severity===p.severity)),e.slice().sort((e,t)=>e.severityMeta.rank===t.severityMeta.rank?String(t.lastSeen).localeCompare(String(e.lastSeen)):e.severityMeta.rank-t.severityMeta.rank)}),R=u3(()=>{let e={open:0,in_progress:0,silenced:0,total:d.value.length};return d.value.forEach(t=>{let n=String(t.status||`open`).toLowerCase();n===`open`?e.open+=1:n===`in_progress`&&(e.in_progress+=1),F(t)&&n!==`resolved`&&n!==`ignored`&&n!==`false_positive`&&(e.silenced+=1)}),e});async function z(){try{let e=await K.get(`/api/targets`);f.value=r6(e)}catch{f.value=[]}}async function B(){try{let e=await K.get(`/api/incidents?limit=200&source=${p.source}`);d.value=r6(e)}catch{d.value=[]}}async function V(e=!1){e||(o.value=!0),s.value=!0,c.value=``;try{let e=new URLSearchParams;p.status&&e.set(`status`,p.status),p.target_id&&e.set(`target_id`,p.target_id),p.severity&&e.set(`severity`,p.severity),e.set(`source`,p.source),e.set(`limit`,String(p.limit)),e.set(`offset`,String(p.offset));let t=await K.get(`/api/incidents?${e.toString()}`),n=r6(t);l.value=n,u.value=t&&i6(t.total)?Number(t.total):n.length}catch(e){c.value=Z(e),l.value=[],u.value=0}finally{o.value=!1,s.value=!1}}function H(){p.offset=0,V(!0)}function ee(){if(!t||(window.location.hash||``).split(`?`)[0]!==r.value.split(`?`)[0])return;let e=new URLSearchParams;p.status&&e.set(`status`,p.status),p.target_id&&e.set(`target_id`,p.target_id),p.severity&&e.set(`severity`,p.severity),!n.value&&p.source!==`monitor`&&e.set(`source`,p.source),p.offset>0&&e.set(`offset`,String(p.offset)),m.value&&h.value&&e.set(`id`,h.value);let i=`${r.value}${e.toString()?`?`+e.toString():``}`;window.location.hash!==i&&window.history.replaceState(null,``,i)}let te=!1;p3(()=>[p.status,p.target_id,p.severity],()=>{te&&(H(),ee())}),p3(()=>p.source,()=>{te&&(p.offset=0,V(!0),B(),ee())});let ne=u3(()=>L.value.filter(e=>e.selectable)),re=u3(()=>ne.value.filter(e=>M.value.includes(e.id))),ie=u3(()=>ne.value.length>0&&re.value.length===ne.value.length);p3(L,e=>{let t=new Set(e.filter(e=>e.selectable).map(e=>e.id)),n=M.value.filter(e=>t.has(e));n.length!==M.value.length&&(M.value=n),!n.length&&N.step&&(N.step=``)});async function ae(e,t,n){let r=[],i=[];N.done=0,N.total=t.length;let a=0,o=async()=>{for(;a<t.length;){let o=t[a++];try{e===`ack`?await K.post(`/api/incidents/${encodeURIComponent(o)}/ack`,n):await K.post(`/api/incidents/${encodeURIComponent(o)}/silence`,n),r.push(o)}catch(e){i.push({id:o,msg:Z(e)})}finally{N.done+=1}}};await Promise.all(Array.from({length:Math.min(4,t.length)},()=>o()));let s=new Map(t.map((e,t)=>[e,t]));return r.sort((e,t)=>s.get(e)-s.get(t)),i.sort((e,t)=>s.get(e.id)-s.get(t.id)),{ok:r,failed:i}}let U=u3(()=>{let e=y.value;return e&&(e.target_id||e.target&&e.target.id)||``}),W=u3(()=>{let e=y.value;if(!e)return``;if(e.target_name)return String(e.target_name);let t=U.value;return t?P.value[t]||String(t):``}),G=u3(()=>c6(y.value&&y.value.status)),oe=u3(()=>g3[s6(y.value&&(y.value.severity||y.value.level))]),se=u3(()=>String(y.value&&y.value.source_event_id||``)),ce=c3(null),le=c3(!1),ue=``;async function de(){let e=se.value;if(e&&ue!==e){ue=e,le.value=!0;try{ce.value=await K.get(`/api/monitor/events/`+encodeURIComponent(e))}catch{ce.value=null}finally{le.value=!1}}}p3(se,()=>{ce.value=null,ue=``,de()},{immediate:!0});let fe=u3(()=>ce.value?ir(ce.value.detail,``):``),pe=u3(()=>{let e=ce.value;if(!e)return``;if(e.ended_at)return`持续 ${hn(e.duration_sec||0)}`;let t=Date.parse(e.started_at);return Number.isFinite(t)?`已持续 ${hn(Math.max(0,(Date.now()-t)/1e3))}`:`尚未恢复`}),me=u3(()=>{let e=ce.value&&ce.value.trigger_sample;if(!e)return``;let t={healthy:`健康`,degraded:`亚健康`,abnormal:`异常`,unhealthy:`异常`,offline:`离线`,learning:`学习期`,unknown:`未知`},n=[];return e.score!==null&&e.score!==void 0?n.push(`健康分 ${Math.round(Number(e.score))}${e.status?`（`+(t[e.status]||e.status)+`）`:``}`):e.status&&n.push(`状态 ${t[e.status]||e.status}`),e.health_ok===!1&&n.push(`健康检查失败`),e.health_ok!==!1&&e.health_latency_ms!==null&&e.health_latency_ms!==void 0&&n.push(`健康检查 ${Math.round(Number(e.health_latency_ms))}ms`),e.kv_cache_usage_perc!==null&&e.kv_cache_usage_perc!==void 0&&n.push(`KV ${(Number(e.kv_cache_usage_perc)*100).toFixed(1)}%`),e.num_requests_waiting!==null&&e.num_requests_waiting!==void 0&&n.push(`排队 ${e.num_requests_waiting} / 运行 ${e.num_requests_running===null||e.num_requests_running===void 0?0:e.num_requests_running}`),e.ttft_avg_s!==null&&e.ttft_avg_s!==void 0&&n.push(`TTFT ${(Number(e.ttft_avg_s)*1e3).toFixed(0)}ms`),e.avg_generation_throughput_toks_per_s!==null&&e.avg_generation_throughput_toks_per_s!==void 0&&n.push(`吞吐 ${Number(e.avg_generation_throughput_toks_per_s).toFixed(1)} token/s`),n.length?`${n.join(` · `)}（采样于 ${o6(e.ts)}）`:``}),he=u3(()=>{var e=y.value&&(y.value.evidence||y.value.evidences);return e==null||e===``?{kind:`none`,rows:[],text:``}:typeof e==`string`?{kind:`text`,rows:[],text:e}:Array.isArray(e)?{kind:`rows`,rows:e.map(e=>e==null?null:typeof e==`object`?{label:String(e.label||e.name||e.key||e.metric||`证据`),value:a6(e.value===void 0?e.current:e.value),unit:e.unit?String(e.unit):``,note:e.note||e.source||e.detail||``}:{label:`证据`,value:a6(e),unit:``,note:``}).filter(Boolean),text:``}:typeof e==`object`?{kind:`rows`,rows:Object.entries(e).map(([e,t])=>({label:e,value:a6(t),unit:``,note:``})),text:``}:{kind:`text`,rows:[],text:String(e)}}),ge=u3(()=>{var e=y.value&&(y.value.suggestions||y.value.recommendations||y.value.advice);return e?(Array.isArray(e)?e:[e]).map(e=>e==null?null:typeof e==`object`?{title:String(e.title||e.label||e.name||`建议`),detail:String(e.detail||e.description||e.message||``),action:String(e.action||e.command||``)}:{title:String(e),detail:``,action:``}).filter(Boolean):[]}),_e=u3(()=>G.value.order>=4),et=u3(()=>{let e=y.value&&y.value.evidence||{};return!e||!e.previous_incident_id?null:{previousId:String(e.previous_incident_id),count:i6(e.recurrence_count)?Number(e.recurrence_count):null,reason:e.previous_close_reason?String(e.previous_close_reason):``,at:e.previous_resolved_at||``}}),tt=u3(()=>y.value?String(y.value.title||y.value.summary||`异常详情`):`异常详情`),nt=u3(()=>y.value?[W.value||`未关联目标`,G.value.label,oe.value.label].filter(Boolean).join(` · `):``);async function rt(e){x.value=``;try{let t=await K.get(`/api/incidents/${encodeURIComponent(e)}/events`);b.value=d6(t)}catch(e){b.value=[],x.value=Z(e)}}async function it(e){C.value=``;try{let t=await K.get(`/api/audit?object_type=incident&object_id=${encodeURIComponent(e)}&limit=50&offset=0`);S.value=f6(t)}catch(e){S.value=[],C.value=Z(e)}}async function at(e){T.value=``;try{let t=await K.get(`/api/targets/${encodeURIComponent(e)}/baseline?days=7`);w.value=l6(t)}catch(e){w.value=null,T.value=Z(e)}}async function ot(e){D.value=``;try{let t=await K.get(`/api/targets/${encodeURIComponent(e)}/changes`);E.value=u6(t)}catch(e){E.value=[],D.value=Z(e)}}async function ct(e){if(!e||!t)return;h.value=String(e),m.value=!0,g.value=`actions`,ee(),_.value=!0,v.value=``,y.value=null,b.value=[],S.value=[],w.value=null,E.value=[];try{let t=await K.get(`/api/incidents/${encodeURIComponent(e)}`);y.value=t&&t.incident?t.incident:t}catch(e){v.value=Z(e)}finally{_.value=!1}if(!t)return;let n=U.value,r=String(y.value&&y.value.kind||``)===`slo`;T.value=``,n&&r&&(T.value=`拨测告警不展示监测基线`),await Promise.all([rt(String(e)),it(String(e)),n&&!r?at(n):Promise.resolve(),n?ot(n):Promise.resolve()])}function lt(e,t){j[e]=t,J(t,`warn`)}async function ut(e){await Promise.all([V(!0),B(),rt(e),it(e)]);try{let t=await K.get(`/api/incidents/${encodeURIComponent(e)}`);y.value=t&&t.incident?t.incident:t}catch{}}let dt={healthy:`健康`,degraded:`亚健康`,abnormal:`异常`,offline:`离线`,unknown:`未知`};async function ft(e){if(e){k.busy=!0,k.error=``,k.result=null;try{let t=await K.post(`/api/incidents/${encodeURIComponent(e)}/verify`,{}),n=t&&t.sample||{};k.result={status:n.status?String(n.status):`unknown`,score:n.score===void 0?null:n.score,healthOk:n.health_ok,latency:n.health_latency_ms===void 0?null:n.health_latency_ms,ts:n.ts||``,recovered:n.status===`healthy`||n.status===`degraded`};let r=dt[k.result.status]||k.result.status;k.result.recovered?J(`关闭后验证：`+r):J(`关闭后验证：`+r+`，问题可能仍存在，已按「复发」规则处理`,`warn`,6e3)}catch(e){k.error=Z(e),J(`关闭后验证失败：`+k.error,`warn`,5e3)}finally{k.busy=!1,await ut(e)}}}return d3(async()=>{let t=e.query||{};t.status&&(p.status=String(t.status)),t.target_id&&(p.target_id=String(t.target_id)),t.severity&&(p.severity=String(t.severity)),n.value?p.source=n.value:(t.source===`dial`||t.source===`monitor`)&&(p.source=t.source);let r=Number(t.offset);Number.isFinite(r)&&r>0&&(p.offset=Math.floor(r)),A.until=function(){let e=new Date(Date.now()+36e5),t=e=>String(e).padStart(2,`0`);return`${e.getFullYear()}-${t(e.getMonth()+1)}-${t(e.getDate())}T${t(e.getHours())}:${t(e.getMinutes())}`}(),await Promise.all([z(),V(),B()]),te=!0,t.id&&ct(String(t.id))}),{loading:o,refreshing:s,listError:c,items:l,total:u,allItems:d,targets:f,filters:p,visibleItems:L,statusCounts:R,STATUS_OPTIONS:h3,SEVERITY_OPTIONS:_3,STATUS_ACTIONS:t6,TABS:n6,CLOSING_STATUSES:e6,drawerOpen:m,selectedId:h,activeTab:g,detailLoading:_,detailError:v,detail:y,events:b,eventsNote:x,audit:S,auditNote:C,baseline:w,baselineNote:T,changes:E,changesNote:D,submitting:O,form:A,errors:j,verify:k,SAMPLE_STATUS_LABEL:dt,detailTargetId:U,detailTargetName:W,detailStatus:G,detailSeverity:oe,evidence:he,suggestions:ge,isClosed:_e,recurrence:et,sourceEventId:se,openSourceEvent:function(){let e=se.value;if(!e)return;let t=new URLSearchParams,n=U.value;n&&t.set(`target`,n),t.set(`event`,e),window.location.hash=`#/monitor?`+t.toString()},sourceEvent:ce,sourceEventLoading:le,sourceEventText:fe,sourceEventDuration:pe,triggerText:me,drawerTitle:tt,drawerSub:nt,loadList:V,applyFilters:H,resetFilters:function(){p.status=``,p.target_id=``,p.severity=``,p.offset=0,V(!0)},switchSource:function(e){if(n.value)return;let t=e===`dial`?`dial`:`monitor`;p.source!==t&&(p.source=t)},showResolvedIncidents:function(){p.status=`resolved`,p.target_id=``,p.severity=``,p.offset=0,V(!0)},changePage:function(e){let t=p.offset+e*p.limit;t<0||e>0&&p.offset+p.limit>=u.value||(p.offset=t,V(!0),ee())},openDetail:ct,closeDetail:function(){m.value=!1,h.value=``,ee()},submit:async function(e){let t=h.value;if(!t||O.value)return;j.owner=``,j.close_reason=``,j.until=``;let n=``,r={},i=``;if(e===`ack`){if(!A.owner.trim())return lt(`owner`,`确认人不能为空`);n=`/api/incidents/${encodeURIComponent(t)}/ack`,r={owner:A.owner.trim(),note:A.note.trim()},i=`已确认`}else if(e===`silence`){if(!A.until)return lt(`until`,`请选择静默截止时间`);n=`/api/incidents/${encodeURIComponent(t)}/silence`,r={until:A.until.length===16?`${A.until}:00`:A.until,note:A.note.trim()},i=`已静默`}else{if(e6.includes(e)&&!A.close_reason.trim())return lt(`close_reason`,`关闭原因必填`);n=`/api/incidents/${encodeURIComponent(t)}/status`,r={status:e,note:A.note.trim(),close_reason:A.close_reason.trim()?A.close_reason.trim():null},i=e===`open`?`已重新打开`:c6(e).label}O.value=e;try{await K.post(n,r),J(`已提交：${i}`),A.note=``,e6.includes(e)&&(A.close_reason=``),e===`silence`&&(A.until=``),await ut(t),e6.includes(e)&&await ft(t)}catch(e){J(Z(e),`error`,5e3)}finally{O.value=``}},selectedIds:M,selectableItems:ne,selectedItems:re,allSelected:ie,toggleOne:function(e){M.value.includes(e)?M.value=M.value.filter(t=>t!==e):M.value=M.value.concat([e]),N.step=``},toggleAll:function(){M.value=ie.value?[]:ne.value.map(e=>e.id),N.step=``},clearSelection:function(){M.value=[],N.step=``},batch:N,runBatchAck:async function(){let e=re.value.map(e=>e.id);if(e.length&&!N.busy){N.busy=!0;try{let{ok:t,failed:n}=await ae(`ack`,e,{owner:`本机值班`,note:`异常工作台批量接手`,actor:`批量操作`});n.length?(J(`已接手 ${t.length} 条，失败 ${n.length} 条：${n[0].msg}`,`warn`,6e3),M.value=n.map(e=>e.id)):(J(`已接手 ${t.length} 条（负责人：本机值班）`),M.value=[]),N.step=``,await Promise.all([V(!0),B()])}finally{N.busy=!1}}},runBatchSilence:async function(e){let t=re.value.map(e=>e.id);if(!t.length||N.busy)return;let n=p6.includes(Number(e))?Number(e):60;N.busy=!0;try{let{ok:e,failed:r}=await ae(`silence`,t,{until:h6(n),note:`异常工作台批量静默 ${m6(n)}`,actor:`批量操作`});e.length&&st(n),r.length?(J(`已静默 ${e.length} 条，失败 ${r.length} 条：${r[0].msg}`,`warn`,6e3),M.value=r.map(e=>e.id)):(J(`已静默 ${e.length} 条（${m6(n)}），到期自动恢复提醒`),M.value=[]),N.step=``,await Promise.all([V(!0),B()])}finally{N.busy=!1}},SILENCE_OPTIONS:p6,silenceLabel:m6,store:q,goVerifyDial:function(){let e=U.value,t=new URLSearchParams;t.set(`tab`,`strategies`),e&&t.set(`target`,e),window.location.hash=`#/dial-management?${t.toString()}`},goSampling:function(){window.location.hash=`#/monitor`},sampleNow:async function(){let e=U.value;if(e&&!k.busy){k.busy=!0,k.error=``,k.result=null;try{let t=await K.post(`/api/monitor/sample/${encodeURIComponent(e)}`,{});k.result={status:t&&t.status?String(t.status):`unknown`,score:t&&t.score!==void 0?t.score:null,healthOk:t&&t.health_ok,latency:t&&t.health_latency_ms!==void 0?t.health_latency_ms:null,ts:t&&t.ts||``},J(`采样完成：`+(dt[k.result.status]||k.result.status)),await ut(h.value)}catch(e){k.error=Z(e),J(k.error,`error`,5e3)}finally{k.busy=!1}}},hasNum:i6,fmtValue:a6,fmtTime:o6,lockedSource:n,pageTitle:i,pageDesc:a}},template:`
  <div class="fade-in incidents-page">
    <PageHead :title="pageTitle" :desc="pageDesc">
      <template #actions>
        <div v-if="!lockedSource" class="segmented" role="group" aria-label="告警来源切换">
          <button type="button" :class="{ active: filters.source === 'monitor' }" :aria-pressed="filters.source === 'monitor' ? 'true' : 'false'"
                  @click="switchSource('monitor')">监测告警</button>
          <button type="button" :class="{ active: filters.source === 'dial' }" :aria-pressed="filters.source === 'dial' ? 'true' : 'false'"
                  @click="switchSource('dial')">拨测告警</button>
        </div>
        <button class="btn" @click="loadList(true)" :disabled="refreshing"><span v-if="refreshing" class="spinner"></span>刷新</button>
      </template>
    </PageHead>

    <div class="kpi-grid mb16">
      <Kpi label="待处理" :value="loading ? null : statusCounts.open" unit="个" :tone="statusCounts.open > 0 ? 'bad' : 'ok'"
        tip="最近 200 条异常中状态为「待处理」的数量。" :sub="'样本 ' + statusCounts.total + ' 条'" />
      <Kpi label="处理中" :value="loading ? null : statusCounts.in_progress" unit="个" tone=""
        tip="已被认领并处于处理中的异常数量。" sub="含已确认后进入处理流程的异常" />
      <Kpi label="已静默" :value="loading ? null : statusCounts.silenced" unit="个" tone=""
        tip="处于静默期内、暂不告警的异常数量。" sub="静默到期后自动恢复告警" />
      <Kpi label="当前页结果" :value="loading ? null : visibleItems.length" unit="条" tone=""
        tip="当前筛选条件下本页返回的异常条数；分页由服务端 limit/offset 控制。" :sub="'共 ' + total + ' 条 · 每页 ' + filters.limit" />
    </div>

    <div class="card card-pad">
      <SectionHead :title="filters.source === 'dial' ? '拨测告警列表' : '监测告警列表'" :desc="(filters.source === 'dial' ? '来自拨测 SLO 看守' : '来自监测事件') + '；按级别排序，状态 / 目标 / 级别 / 来源筛选均由服务端生效'">
        <template #actions>
          <span class="small muted">共 {{ visibleItems.length }} / {{ total }} 条</span>
        </template>
      </SectionHead>

      <FilterBar>
        <span class="filter-label">筛选</span>
        <select class="input" v-model="filters.status" aria-label="按状态筛选异常">
          <option v-for="o in STATUS_OPTIONS" :key="'s-' + o.v" :value="o.v">{{ o.label }}</option>
        </select>
        <select class="input" v-model="filters.target_id" aria-label="按目标筛选异常">
          <option value="">全部目标</option>
          <option v-for="t in targets" :key="t.id" :value="t.id">{{ t.name || t.id }}</option>
        </select>
        <select class="input" v-model="filters.severity" aria-label="按级别筛选异常">
          <option v-for="o in SEVERITY_OPTIONS" :key="'v-' + o.v" :value="o.v">{{ o.label }}</option>
        </select>
        <button class="btn btn-sm btn-ghost" @click="resetFilters">重置</button>
      </FilterBar>

      <Callout v-if="listError" tone="bad" title="异常列表加载失败">
        <div>原因：{{ listError }}</div>
        <div>建议：确认本机平台进程仍在运行后重试。</div>
        <div class="mt8"><button class="btn btn-sm" @click="loadList()">重试</button></div>
      </Callout>

      <div v-if="selectedItems.length" class="flex flex-wrap" style="gap:8px;align-items:center;margin-bottom:12px">
        <span class="small">已选 {{ selectedItems.length }} / {{ selectableItems.length }} 条可处置异常</span>
        <template v-if="batch.step === ''">
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = 'ack'">批量接手</button>
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = 'silence'">批量静默</button>
          <button class="btn btn-sm btn-ghost" :disabled="batch.busy" @click="clearSelection">取消选择</button>
        </template>
        <template v-else-if="batch.step === 'ack'">
          <span class="small">确认将 {{ selectedItems.length }} 条异常接手（负责人：本机值班）？</span>
          <button class="btn btn-sm btn-primary" :disabled="batch.busy" @click="runBatchAck">{{ batch.busy ? ('处理中 ' + batch.done + ' / ' + batch.total + '…') : '确认接手' }}</button>
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = ''">取消</button>
        </template>
        <template v-else-if="batch.step === 'silence'">
          <span class="small">静默时长（{{ selectedItems.length }} 条）：</span>
          <button v-for="m in SILENCE_OPTIONS" :key="m" class="btn btn-sm"
            :class="store.silenceMinutes === m ? 'btn-primary' : ''" :disabled="batch.busy"
            :aria-label="'批量静默 ' + silenceLabel(m)" @click="runBatchSilence(m)">{{ silenceLabel(m) }}</button>
          <span v-if="batch.busy" class="small muted">处理中 {{ batch.done }} / {{ batch.total }}…</span>
          <button class="btn btn-sm" :disabled="batch.busy" @click="batch.step = ''">取消</button>
        </template>
      </div>

      <div v-if="loading" class="card-pad"><LoadingBlock :rows="4" /></div>
      <EmptyState v-else-if="!visibleItems.length"
        title="没有符合条件的异常"
        desc="当前目标可能全部健康。可放宽筛选，或查看历史已处置案例熟悉处置流程。">
        <button class="btn" @click="resetFilters">重置筛选</button>
        <button class="btn btn-sm" @click="showResolvedIncidents">查看历史已处置异常</button>
      </EmptyState>
      <div v-else class="table-wrap">
        <table class="table dense">
          <thead>
            <tr>
              <th>
                <input type="checkbox" :checked="allSelected" :disabled="!selectableItems.length"
                  aria-label="全选当前页可处置异常" @change="toggleAll" />
              </th>
              <th>级别</th>
              <th>异常</th>
              <th>目标</th>
              <th>状态</th>
              <th>负责人</th>
              <th class="num">首次发现</th>
              <th class="num">最近更新</th>
              <th class="num actions-col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="it in visibleItems" :key="it.id" class="table-click" @click="openDetail(it.id)">
              <td @click.stop>
                <input type="checkbox" :checked="selectedIds.includes(it.id)" :disabled="!it.selectable"
                  :aria-label="'选择异常：' + it.title" @change="toggleOne(it.id)" />
              </td>
              <td><StBadge :status="it.severityMeta.badge" :label="it.severityMeta.label" /></td>
              <td>
                <div class="cell-strong">{{ it.title }}</div>
                <div class="small muted" v-if="it.closeReason">关闭原因：{{ it.closeReason }}</div>
                <div class="small muted" v-if="it.silenced">已静默至 {{ fmtTime(it.silencedUntil) }}</div>
                <div class="small muted" v-if="it.recurrenceCount">复发第 {{ it.recurrenceCount }} 次（同目标同类型此前已关闭）</div>
              </td>
              <td class="small"><div class="truncate" style="max-width:168px" :title="it.targetName">{{ it.targetName }}</div></td>
              <td><StBadge :status="it.statusMeta.badge" :label="it.statusMeta.label" /></td>
              <td class="small">{{ it.owner || '—' }}</td>
              <td class="num nowrap small">{{ fmtTime(it.firstSeen) }}</td>
              <td class="num nowrap small">{{ fmtTime(it.lastSeen) }}</td>
              <td class="num actions-col">
                <button class="btn btn-sm btn-primary" :aria-label="'处置异常：' + it.title" @click.stop="openDetail(it.id)">处置</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex between mt12" v-if="!loading && total > filters.limit">
        <span class="small muted">第 {{ Math.floor(filters.offset / filters.limit) + 1 }} 页 · 每页 {{ filters.limit }} 条</span>
        <div class="flex" style="gap:6px">
          <button class="btn btn-sm" @click="changePage(-1)" :disabled="filters.offset <= 0">上一页</button>
          <button class="btn btn-sm" @click="changePage(1)" :disabled="filters.offset + filters.limit >= total">下一页</button>
        </div>
      </div>
    </div>

    <Drawer v-if="drawerOpen" :title="drawerTitle" :subtitle="drawerSub" size="wide" @close="closeDetail">
      <div v-if="detailLoading" class="card-pad"><LoadingBlock :rows="4" /></div>
      <Callout v-else-if="detailError" tone="bad" title="异常详情加载失败">
        <div>原因：{{ detailError }}</div>
        <div class="mt8"><button class="btn btn-sm" @click="openDetail(selectedId)">重试</button></div>
      </Callout>
      <template v-else-if="detail">
        <div class="kv-list mb12">
          <div class="kv"><span class="kv-k">状态</span><span class="kv-v"><StBadge :status="detailStatus.badge" :label="detailStatus.label" /></span></div>
          <div class="kv"><span class="kv-k">级别</span><span class="kv-v"><StBadge :status="detailSeverity.badge" :label="detailSeverity.label" /></span></div>
          <div class="kv"><span class="kv-k">目标</span><span class="kv-v">{{ detailTargetName || '—' }}</span></div>
          <div class="kv" v-if="sourceEventId"><span class="kv-k">来源事件</span><span class="kv-v"><button class="btn btn-sm btn-ghost" @click="openSourceEvent">在监测时间线查看</button></span></div>
          <div class="kv"><span class="kv-k">负责人</span><span class="kv-v">{{ detail.owner || '—' }}</span></div>
          <div class="kv"><span class="kv-k">首次发现</span><span class="kv-v mono">{{ fmtTime(detail.first_seen_at || detail.created_at || detail.started_at) }}</span></div>
          <div class="kv"><span class="kv-k">最近更新</span><span class="kv-v mono">{{ fmtTime(detail.last_seen_at || detail.updated_at) }}</span></div>
          <div class="kv" v-if="detail.silenced_until || detail.silence_until"><span class="kv-k">静默至</span><span class="kv-v mono">{{ fmtTime(detail.silenced_until || detail.silence_until) }}</span></div>
          <div class="kv" v-if="detail.close_reason"><span class="kv-k">关闭原因</span><span class="kv-v">{{ detail.close_reason }}</span></div>
        </div>

        <div class="card card-pad mb12" v-if="sourceEventId">
          <div class="flex between" style="gap:8px">
            <div style="font-weight:600;font-size:13px">来源事件现场</div>
            <span class="small muted" v-if="sourceEventLoading">读取中…</span>
          </div>
          <template v-if="sourceEvent">
            <div class="small flex flex-wrap" style="gap:6px;margin-top:4px;align-items:center">
              <span style="font-weight:600">{{ sourceEvent.title || sourceEvent.kind || '监测事件' }}</span>
              <StBadge :status="sourceEvent.severity === 'critical' ? 'error' : 'warn'" :label="sourceEvent.severity === 'critical' ? '严重' : '警告'" />
              <StBadge :status="sourceEvent.status === 'open' ? 'error' : 'ok'" :label="sourceEvent.status === 'open' ? '进行中' : '已恢复'" />
            </div>
            <div class="small muted" style="margin-top:2px">
              {{ sourceEvent.target_name || detailTargetName || '目标' }} · 开始 {{ fmtTime(sourceEvent.started_at) }}
              · {{ sourceEvent.ended_at ? '结束 ' + fmtTime(sourceEvent.ended_at) : '尚未恢复' }} · {{ sourceEventDuration }}
            </div>
            <div class="small" v-if="sourceEventText" style="margin-top:4px">现场数据：{{ sourceEventText }}</div>
            <div class="small" v-if="triggerText" style="margin-top:4px">触发时采样：{{ triggerText }}</div>
            <div class="mt8"><button class="btn btn-sm" @click="openSourceEvent">查看监测时间线</button></div>
          </template>
          <div v-else-if="!sourceEventLoading" class="small muted" style="margin-top:4px">该事件详情已被清理，仅保留编号 {{ sourceEventId }}。</div>
        </div>

        <Callout v-if="recurrence" tone="warn" title="该异常为复发">
          <div>
            此前已被人工关闭<template v-if="recurrence.count"> {{ recurrence.count }} 次</template><template v-if="recurrence.at">，最近一次关闭于 {{ fmtTime(recurrence.at) }}</template>。
            若同一问题反复出现，建议从「基线与变更」核对是否有持续存在的配置或容量问题。
          </div>
          <div v-if="recurrence.reason">上次关闭原因：{{ recurrence.reason }}</div>
          <div class="mt8"><button class="btn btn-sm" @click="openDetail(recurrence.previousId)">查看上次异常</button></div>
        </Callout>

        <div class="page-tabs-bar">
          <div class="segmented page-tabs" role="tablist" aria-label="异常详情页签">
            <button v-for="t in TABS" :key="t.key" type="button" role="tab"
                    :id="'inc-tab-' + t.key" :aria-controls="'inc-panel-' + t.key"
                    :aria-selected="activeTab === t.key" :class="{ active: activeTab === t.key }"
                    @click="activeTab = t.key">{{ t.label }}</button>
          </div>
        </div>

        <div v-if="activeTab === 'actions'" id="inc-panel-actions" role="tabpanel" aria-labelledby="inc-tab-actions">
          <div v-if="isClosed" class="card card-pad mb12">
            <SectionHead title="该异常已关闭" desc="关闭时监测事件已同步收尾；若问题仍然存在，下一轮采样会作为「复发」重新建立异常。">
              <template #actions>
                <button class="btn btn-sm" @click="submit('open')" :disabled="!!submitting">重新打开</button>
              </template>
            </SectionHead>
            <div class="small muted">
              关闭原因：{{ detail.close_reason || '—' }}<template v-if="detail.closed_by"> · 处理人 {{ detail.closed_by }}</template>
            </div>
          </div>
          <div v-else class="card card-pad mb12">
            <SectionHead title="处置动作" desc="确认、处理中、解决、忽略与误报；解决/忽略/误报必须填写关闭原因" />
            <div class="form-grid g2">
              <div class="form-row">
                <label for="inc-owner">确认人（确认时必填）</label>
                <input id="inc-owner" class="input" aria-label="确认人" v-model="form.owner" placeholder="如：张三 / 值班运维"
                       :aria-invalid="errors.owner ? 'true' : 'false'" />
                <div class="field-error" v-if="errors.owner" role="alert">{{ errors.owner }}</div>
              </div>
              <div class="form-row">
                <label for="inc-until">静默截止时间（静默时必填）</label>
                <input id="inc-until" class="input" type="datetime-local" aria-label="静默截止时间" v-model="form.until"
                       :aria-invalid="errors.until ? 'true' : 'false'" />
                <div class="field-error" v-if="errors.until" role="alert">{{ errors.until }}</div>
              </div>
              <div class="form-row span-2">
                <label for="inc-note">处置备注</label>
                <textarea id="inc-note" class="input" rows="2" aria-label="处置备注" v-model="form.note" placeholder="记录判断依据、验证结论或后续动作"></textarea>
              </div>
              <div class="form-row span-2">
                <label for="inc-close-reason">关闭原因（解决 / 忽略 / 误报必填）</label>
                <textarea id="inc-close-reason" class="input" rows="2" aria-label="关闭原因" v-model="form.close_reason"
                          placeholder="如：已验证拨测恢复正常 / 阈值过敏感，非真实故障"
                          :aria-invalid="errors.close_reason ? 'true' : 'false'"></textarea>
                <div class="field-error" v-if="errors.close_reason" role="alert">{{ errors.close_reason }}</div>
              </div>
            </div>
            <div class="flex flex-wrap mt12" style="gap:8px">
              <button class="btn btn-primary" @click="submit('ack')" :disabled="!!submitting">确认接手</button>
              <button v-for="a in STATUS_ACTIONS" :key="a.key" class="btn" @click="submit(a.key)" :disabled="!!submitting">{{ a.label }}</button>
              <button class="btn btn-ghost" @click="submit('silence')" :disabled="!!submitting">静默</button>
            </div>
          </div>

          <div class="card card-pad">
            <SectionHead title="验证与采样" desc="处置前后建议各做一次验证：拨测确认服务可用，监测采样确认指标恢复">
              <template #actions>
                <button class="btn btn-sm btn-primary" @click="sampleNow()" :disabled="verify.busy || !detailTargetId">
                  <span v-if="verify.busy" class="spinner"></span>{{ verify.busy ? '采样中' : '立即采样验证' }}
                </button>
                <button class="btn btn-sm" @click="goVerifyDial">发起验证拨测</button>
                <button class="btn btn-sm" @click="goSampling">查看监测采样</button>
              </template>
            </SectionHead>
            <Callout v-if="verify.error" tone="bad" title="采样验证失败">
              <div>原因：{{ verify.error }}</div>
              <div class="mt8"><button class="btn btn-sm" @click="sampleNow()">重试</button></div>
            </Callout>
            <div v-else-if="verify.result" class="small">
              最近一次采样：状态 {{ SAMPLE_STATUS_LABEL[verify.result.status] || verify.result.status }}
              <template v-if="verify.result.score !== null && verify.result.score !== undefined"> · 健康分 {{ verify.result.score }}</template>
              <template v-if="verify.result.healthOk !== false && verify.result.latency !== null && verify.result.latency !== undefined"> · 探活延迟 {{ verify.result.latency }} ms</template>
              <template v-if="verify.result.ts"> · {{ fmtTime(verify.result.ts) }}</template>
            </div>
            <div class="small muted" v-else>验证拨测将在「拨测任务 · 拨测策略」打开；若未自动选中目标，请手动选择「{{ detailTargetName || '该目标' }}」。验证结论可写入上方处置备注。</div>
          </div>

        </div>

        <div v-else-if="activeTab === 'evidence'" id="inc-panel-evidence" role="tabpanel" aria-labelledby="inc-tab-evidence">
          <div class="card card-pad mb12">
            <SectionHead title="证据" desc="触发该异常时的观测值与来源" />
            <EmptyState v-if="evidence.kind === 'none'" title="暂无证据" desc="该异常未附带证据数据。" />
            <div v-else-if="evidence.kind === 'text'" class="small">{{ evidence.text }}</div>
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>指标</th><th>观测值</th><th>来源 / 说明</th></tr></thead>
                <tbody>
                  <tr v-for="(row, idx) in evidence.rows" :key="'ev-' + idx">
                    <td class="cell-strong">{{ row.label }}</td>
                    <td class="mono">{{ row.value }}<template v-if="row.unit"> {{ row.unit }}</template></td>
                    <td class="small muted">{{ row.note || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div class="card card-pad">
            <SectionHead title="处置建议" desc="平台根据证据与基线给出的建议动作，仅供参考" />
            <EmptyState v-if="!suggestions.length" title="暂无建议" desc="该异常未附带处置建议。" />
            <ul class="advice-list" v-else>
              <li v-for="(s, idx) in suggestions" :key="'sg-' + idx">
                <div class="cell-strong">{{ s.title }}</div>
                <div class="small muted" v-if="s.detail">{{ s.detail }}</div>
                <div class="small mono" v-if="s.action">{{ s.action }}</div>
              </li>
            </ul>
          </div>
        </div>

        <div v-else-if="activeTab === 'baseline'" id="inc-panel-baseline" role="tabpanel" aria-labelledby="inc-tab-baseline">
          <div class="card card-pad mb12">
            <SectionHead title="目标基线（近 7 天）" desc="当前值与基线的偏离用于判断是否为真实异常">
              <template #actions>
                <span class="small muted" v-if="baseline">样本 {{ baseline.sample === null || baseline.sample === undefined ? '—' : baseline.sample }}</span>
              </template>
            </SectionHead>
            <EmptyState v-if="!baseline || !baseline.rows.length" :title="baselineNote ? '基线暂不可用' : '暂无基线数据'"
              :desc="baselineNote ? ('原因：' + baselineNote) : '该目标尚未积累足够的基线样本。'" />
            <template v-else>
              <div class="small muted mb8" v-if="baseline.sufficient === false">样本量不足，基线仅供参考。</div>
              <div class="table-wrap">
                <table class="table dense">
                  <thead><tr><th>指标</th><th class="num">基线</th><th class="num">当前</th><th class="num">偏离</th><th>说明</th></tr></thead>
                  <tbody>
                    <tr v-for="(row, idx) in baseline.rows" :key="'bl-' + idx">
                      <td class="cell-strong">{{ row.label }}</td>
                      <td class="num mono">{{ fmtValue(row.baseline) }}<template v-if="row.unit"> {{ row.unit }}</template></td>
                      <td class="num mono">{{ fmtValue(row.current) }}</td>
                      <td class="num mono">{{ fmtValue(row.delta) }}</td>
                      <td class="small muted">{{ row.note || '—' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </div>

          <div class="card card-pad">
            <SectionHead title="变更时间线" desc="目标配置或环境变更记录，用于定位异常诱因" />
            <EmptyState v-if="!changes.length" :title="changesNote ? '变更记录暂不可用' : '暂无变更记录'"
              :desc="changesNote ? ('原因：' + changesNote) : '该目标近期没有配置或环境变更。'" />
            <ol class="timeline" v-else>
              <li v-for="c in changes" :key="'ch-' + c.id" class="timeline-item">
                <div class="timeline-time mono">{{ fmtTime(c.ts) }}</div>
                <div class="timeline-body">
                  <div class="cell-strong">{{ c.field }}</div>
                  <div class="small">{{ c.oldValue }} → {{ c.newValue }}</div>
                  <div class="small muted" v-if="c.source">来源：{{ c.source }}</div>
                </div>
              </li>
            </ol>
          </div>
        </div>

        <div v-else id="inc-panel-timeline" role="tabpanel" aria-labelledby="inc-tab-timeline">
          <div class="card card-pad mb12">
            <SectionHead title="事件时间线" desc="异常从发现到关闭的完整过程" />
            <EmptyState v-if="!events.length" :title="eventsNote ? '事件暂不可用' : '暂无事件记录'"
              :desc="eventsNote ? ('原因：' + eventsNote) : '该异常尚未产生事件。'" />
            <ol class="timeline" v-else>
              <li v-for="e in events" :key="'evt-' + e.id" class="timeline-item">
                <div class="timeline-time mono">{{ fmtTime(e.ts) }}</div>
                <div class="timeline-body">
                  <div class="cell-strong">{{ e.title }}</div>
                  <div class="small" v-if="e.detail">{{ e.detail }}</div>
                  <div class="small muted">{{ e.kind }}<template v-if="e.actor"> · {{ e.actor }}</template></div>
                </div>
              </li>
            </ol>
          </div>
          <div class="card card-pad">
            <SectionHead title="操作审计" desc="对该异常执行过的写操作记录" />
            <EmptyState v-if="!audit.length" :title="auditNote ? '审计记录暂不可用' : '暂无审计记录'"
              :desc="auditNote ? ('原因：' + auditNote) : '尚未对该异常执行写操作。'" />
            <div v-else class="table-wrap">
              <table class="table dense">
                <thead><tr><th>时间</th><th>动作</th><th>操作人</th><th>详情</th></tr></thead>
                <tbody>
                  <tr v-for="a in audit" :key="'au-' + a.id">
                    <td class="nowrap small mono">{{ fmtTime(a.ts) }}</td>
                    <td class="cell-strong">{{ a.action }}</td>
                    <td class="small">{{ a.actor || '—' }}</td>
                    <td class="small muted truncate">{{ a.detail }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <button class="btn" @click="closeDetail">关闭</button>
      </template>
    </Drawer>
  </div>`},_6=f({__name:`DialAlerts`,props:{query:{}},setup(e){let t=e;return(e,n)=>(x(),I(w(g6),{query:t.query,"locked-source":`dial`},null,8,[`query`]))}}),eb=f({__name:`MonitorAlerts`,props:{query:{}},setup(e){let t=e;return(e,n)=>(x(),I(w(g6),{query:t.query,"locked-source":`monitor`},null,8,[`query`]))}}),tb={key:0,class:`card card-pad`},nb={key:2,class:`settings-layout`},rb={class:`settings-toc`,"aria-label":`设置分区导航`},ib=[`aria-current`,`onClick`],ab={class:`settings-toc-hint`},ob={class:`settings-body`},sb={class:`card card-pad mb16`},cb={class:`form-grid g2`},lb={class:`form-row`},ub={class:`form-row`},db={for:`settings-default-concurrency`},fb={class:`form-row`},pb={class:`form-row`},mb={class:`form-row`},hb={class:`form-row`},gb={class:`form-row`},_b={for:`settings-min-dial-sample`},e8={class:`form-row`},t8={class:`form-row`,style:{"justify-content":`flex-end`}},n8={class:`switch`},r8={class:`small muted`},i8={class:`card card-pad mb16`},a8={class:`form-grid g2`},o8={class:`form-row`},s8={class:`form-row`},c8={class:`form-row`},l8={class:`form-row`},u8={class:`form-row`},d8={class:`card card-pad mb16`},f8={class:`form-grid g2`},p8={class:`form-row`},m8={class:`card card-pad mb16`},h8={class:`form-grid g2`},g8={class:`form-row`},_8={class:`form-row`},ex={class:`form-row`},tx={class:`form-row`},nx={class:`card card-pad mb16`},rx={class:`form-grid g2`},ix={class:`form-row`},ax={class:`form-row`},ox={class:`form-row`},sx={class:`card card-pad mb16`},cx={class:`form-grid g2`},lx={class:`form-row`},ux={class:`form-row`},dx={class:`form-row`},fx={class:`form-row`},px={class:`card card-pad mb16`},mx={key:0,class:`flex-col`,style:{gap:`8px`}},hx={style:{"min-width":`0`}},gx={class:`small`,style:{"font-weight":`600`}},_x={class:`badge badge-muted`},e5={key:0,class:`badge badge-info`},t5={class:`small muted`},n5={class:`form-grid g2 mt16`},r5={class:`form-row`},i5={class:`form-row`},a5={class:`form-row`},o5={class:`form-row span-2`},s5={class:`form-row span-2`,style:{"flex-direction":`row`,"justify-content":`flex-end`}},c5={class:`card card-pad mb16`},l5={class:`form-grid g2`},u5={class:`form-row`},d5={class:`form-row`},f5={class:`form-row`},p5={class:`form-row`},m5={class:`flex`,style:{gap:`8px`,"align-items":`center`}},h5={class:`form-row`,style:{"justify-content":`flex-end`}},g5={class:`switch`},_5={class:`small muted`},e7={class:`card card-pad mb16`},t7={class:`form-grid g2`},n7={class:`form-row`},r7={class:`form-row`},i7={class:`card card-pad mb16`},a7={class:`form-grid g2`},o7={class:`form-row`},s7={class:`form-row`},c7={class:`card card-pad mb16`},l7={key:1,class:`monitor-target-grid`},u7={class:`monitor-target-name`},d7={class:`small muted mono`},f7=f({__name:`ModuleSettings`,props:{moduleKey:{}},setup(e){let t={dial:{title:`拨测设置`,desc:`拨测默认参数、并发上限、SLO 阈值与记录保留；保存后立即生效，拨测告警由这里的 SLO 规则驱动。`,saveLabel:`保存拨测设置`,alertHash:`#/dial-alerts`,alertLabel:`拨测告警`,overviewHash:`#/history`,overviewLabel:`拨测总览`,sections:[{id:`set-dial-default`,label:`默认参数`},{id:`set-dial-slo`,label:`SLO 与告警阈值`},{id:`set-dial-retention`,label:`数据保留`}]},stress:{title:`压测设置`,desc:`压测上限、样本与任务组规则、对比分析阈值、报告保留与任务模板；仅作用于压测模块。`,saveLabel:`保存压测设置`,alertHash:`#/stress-compare`,alertLabel:`压测对比`,overviewHash:`#/reports`,overviewLabel:`压测总览`,sections:[{id:`set-stress-limit`,label:`上限与样本`},{id:`set-stress-group`,label:`任务组规则`},{id:`set-stress-compare`,label:`对比阈值`},{id:`set-templates`,label:`任务模板`}]},monitor:{title:`监测设置`,desc:`监测采样、活跃时段、学习期、KV/排队阈值与数据保留；监测告警由这些阈值与采样状态驱动。`,saveLabel:`保存监测设置`,alertHash:`#/monitor-alerts`,alertLabel:`监测告警`,overviewHash:`#/monitor`,overviewLabel:`监测总览`,sections:[{id:`set-monitor-run`,label:`采样与时段`},{id:`set-monitor-threshold`,label:`健康阈值`},{id:`set-monitor-retention`,label:`数据保留`},{id:`set-monitor-targets`,label:`监测目标`}]}},n={default_dial_max_tokens:32,dial_interval_min_sec:5,default_dial_concurrency:1,max_dial_concurrency:50,default_ignore_eos:!0,default_block_size:16,default_warmup_requests:1,min_dial_sample:30,max_inmemory_samples:2e5,dial_retention_days:180,max_stress_concurrency:200,max_stress_requests:1e5,stress_min_sample:30,stress_group_max_children:50,stress_min_group_requests:100,stress_min_group_sec:30,stress_default_duration_sec:30,compare_diff_pct:5,compare_success_pp:.5,compare_hit_pp:1,report_retention_days:90,monitoring_interval_sec:15,raw_retention_days:7,rollup_retention_days:90,monitor_inference_probe_sec:30,monitor_learning_samples:10,monitor_auto_start:!1,monitor_active_start:`00:00`,monitor_active_end:`23:59`,monitor_targets:[],slo:{success_rate_min:95,ttft_p95_ms:3e3,tpot_p95_ms:120,e2e_p95_ms:15e3,kv_cache_usage_max:.9,queue_max:10,consecutive_fail_threshold:3}},r=e.moduleKey,i=t[r],a=T(!0),s=T(``),f=T(!1),g=u(JSON.parse(JSON.stringify(n))),_=T([]),v=u({name:``,kind:`single`,description:``,config:`{
  "concurrency": 1,
  "input_tokens": 512,
  "max_tokens": 32,
  "duration_sec": 15
}`}),y=[{label:`单任务`,value:`single`},{label:`任务组`,value:`group`}],S=T(null),O=T([]),A=T(i.sections[0].id);function N(e){Object.keys(n).forEach(t=>{t!==`slo`&&e[t]!==void 0&&e[t]!==null&&!(Array.isArray(e[t])&&t!==`monitor_targets`)&&(Array.isArray(e[t])?g[t]=[...e[t]]:g[t]=e[t])}),g.monitor_targets=Array.isArray(e.monitor_targets)?[...e.monitor_targets]:[],Object.keys(n.slo).forEach(t=>{e.default_slo&&e.default_slo[t]!==void 0&&(g.slo[t]=e.default_slo[t])})}async function P(){if(r===`stress`)try{let e=await K.get(`/api/templates`);_.value=e&&e.items||[]}catch{_.value=[]}}async function R(){a.value=!0,s.value=``;try{let e=[K.get(`/api/settings`)];r===`monitor`&&e.push(K.get(`/api/targets`)),r===`stress`&&e.push(K.get(`/api/templates`));let t=await Promise.allSettled(e);if(t[0].status!==`fulfilled`)throw t[0].reason;N(t[0].value||{}),r===`monitor`&&t[1]&&t[1].status===`fulfilled`&&(O.value=t[1].value&&t[1].value.items||[]),r===`stress`&&t[1]&&t[1].status===`fulfilled`&&(_.value=t[1].value&&t[1].value.items||[])}catch(e){s.value=Z(e)}finally{a.value=!1}}c(R);async function V(){let e=r===`dial`?Number(g.default_dial_concurrency)>Number(g.max_dial_concurrency)?(J(`默认单轮并发不能大于最大并发上限`,`warn`),null):{default_dial_max_tokens:Number(g.default_dial_max_tokens),dial_interval_min_sec:Number(g.dial_interval_min_sec),default_dial_concurrency:Number(g.default_dial_concurrency),max_dial_concurrency:Number(g.max_dial_concurrency),default_ignore_eos:!!g.default_ignore_eos,default_block_size:Number(g.default_block_size),default_warmup_requests:Number(g.default_warmup_requests),min_dial_sample:Number(g.min_dial_sample),max_inmemory_samples:Number(g.max_inmemory_samples),dial_retention_days:Number(g.dial_retention_days),default_slo:{success_rate_min:Number(g.slo.success_rate_min),ttft_p95_ms:Number(g.slo.ttft_p95_ms),tpot_p95_ms:Number(g.slo.tpot_p95_ms),e2e_p95_ms:Number(g.slo.e2e_p95_ms),consecutive_fail_threshold:Number(g.slo.consecutive_fail_threshold)}}:r===`stress`?{max_stress_concurrency:Number(g.max_stress_concurrency),max_stress_requests:Number(g.max_stress_requests),stress_min_sample:Number(g.stress_min_sample),stress_group_max_children:Number(g.stress_group_max_children),stress_min_group_requests:Number(g.stress_min_group_requests),stress_min_group_sec:Number(g.stress_min_group_sec),stress_default_duration_sec:Number(g.stress_default_duration_sec),compare_diff_pct:Number(g.compare_diff_pct),compare_success_pp:Number(g.compare_success_pp),compare_hit_pp:Number(g.compare_hit_pp),report_retention_days:Number(g.report_retention_days)}:Number(g.raw_retention_days)>Number(g.rollup_retention_days)?(J(`原始样本保留天数不应大于降采样保留天数`,`warn`),null):{monitoring_interval_sec:Number(g.monitoring_interval_sec),raw_retention_days:Number(g.raw_retention_days),rollup_retention_days:Number(g.rollup_retention_days),monitor_inference_probe_sec:Number(g.monitor_inference_probe_sec),monitor_learning_samples:Number(g.monitor_learning_samples),monitor_auto_start:!!g.monitor_auto_start,monitor_active_start:g.monitor_active_start,monitor_active_end:g.monitor_active_end,monitor_targets:[...g.monitor_targets],default_slo:{kv_cache_usage_max:Number(g.slo.kv_cache_usage_max),queue_max:Number(g.slo.queue_max)}};if(e){f.value=!0;try{N(await K.put(`/api/settings`,e)||{}),J(`${i.title}已保存`)}catch(e){J(Z(e),`error`,6e3)}finally{f.value=!1}}}async function H(){let e=null;try{e=JSON.parse(v.config)}catch{return J(`模板配置不是合法 JSON`,`error`)}if(!v.name.trim())return J(`请填写模板名称`,`warn`);try{await K.post(`/api/templates`,{name:v.name.trim(),kind:v.kind,description:v.description,config:e}),J(`模板已保存`),v.name=``,v.description=``,await P()}catch(e){J(Z(e),`error`,5e3)}}async function ee(){let e=S.value;if(e){S.value=null;try{await K.del(`/api/templates/`+e.id),J(`模板已删除`),await P()}catch(e){J(Z(e),`error`)}}}function te(e){window.location.hash=e}let ne=L(()=>O.value.map(e=>({id:e.id,name:e.name||e.id,model:e.model||``})));return(e,t)=>(x(),m(`div`,{class:E([`fade-in settings-page module-settings-page`,`module-settings-`+w(i).title])},[l(w(dr),{title:w(i).title,desc:w(i).desc},{actions:d(()=>[l(w(D),{quaternary:``,onClick:t[0]||=e=>te(w(i).overviewHash)},{default:d(()=>[o(b(w(i).overviewLabel),1)]),_:1}),l(w(D),{quaternary:``,onClick:t[1]||=e=>te(w(i).alertHash)},{default:d(()=>[o(b(w(i).alertLabel),1)]),_:1}),l(w(D),{disabled:f.value||a.value,onClick:R},{default:d(()=>[...t[43]||=[o(`重新加载`,-1)]]),_:1},8,[`disabled`]),l(w(D),{type:`primary`,loading:f.value,disabled:a.value,onClick:V},{default:d(()=>[o(b(f.value?`保存中`:w(i).saveLabel),1)]),_:1},8,[`loading`,`disabled`])]),_:1},8,[`title`,`desc`]),a.value?(x(),m(`div`,tb,[l(w(ln),{rows:5})])):s.value?(x(),I(w(pr),{key:1,tone:`bad`,title:`设置加载失败`},{default:d(()=>[k(`div`,null,b(s.value),1),l(w(D),{size:`small`,class:`mt8`,onClick:R},{default:d(()=>[...t[44]||=[o(`重试`,-1)]]),_:1})]),_:1})):(x(),m(`div`,nb,[k(`aside`,rb,[t[46]||=k(`div`,{class:`settings-toc-title`},`设置分区`,-1),(x(!0),m(h,null,C(w(i).sections,e=>(x(),m(`button`,{key:e.id,type:`button`,class:E([`settings-toc-item`,{active:A.value===e.id}]),"aria-current":A.value===e.id?`true`:void 0,onClick:t=>function(e){A.value=e;let t=document.getElementById(e);t&&t.scrollIntoView&&t.scrollIntoView({behavior:`smooth`,block:`start`})}(e.id)},[t[45]||=k(`span`,{class:`settings-toc-dot`},null,-1),k(`span`,null,b(e.label),1)],10,ib))),128)),k(`div`,ab,`仅作用于`+b(w(i).title.replace(`设置`,``))+`模块`,1)]),k(`div`,ob,[w(i).title===`拨测设置`?(x(),m(h,{key:0},[l(w($),{id:`set-dial-default`,title:`默认参数`,desc:`新增拨测任务时的初始值与并发上限`}),k(`div`,sb,[k(`div`,cb,[k(`div`,lb,[t[47]||=k(`label`,{for:`settings-default-max-tokens`},`默认 max_tokens`,-1),l(w(F),{value:g.default_dial_max_tokens,"onUpdate:value":t[2]||=e=>g.default_dial_max_tokens=e,min:1,max:8192,"input-props":{id:`settings-default-max-tokens`,"aria-label":`默认 max_tokens`}},null,8,[`value`])]),k(`div`,ub,[k(`label`,db,[t[48]||=o(`默认单轮并发 `,-1),l(w(nn),{text:w(Q).concurrency},null,8,[`text`])]),l(w(F),{value:g.default_dial_concurrency,"onUpdate:value":t[3]||=e=>g.default_dial_concurrency=e,min:1,max:50,"input-props":{id:`settings-default-concurrency`,"aria-label":`默认单轮并发`}},null,8,[`value`])]),k(`div`,fb,[t[49]||=k(`label`,{for:`settings-max-concurrency`},`最大单轮并发`,-1),l(w(F),{value:g.max_dial_concurrency,"onUpdate:value":t[4]||=e=>g.max_dial_concurrency=e,min:1,max:50,"input-props":{id:`settings-max-concurrency`,"aria-label":`最大单轮并发`}},null,8,[`value`])]),k(`div`,pb,[t[50]||=k(`label`,{for:`settings-dial-interval`},`周期间隔下限（秒）`,-1),l(w(F),{value:g.dial_interval_min_sec,"onUpdate:value":t[5]||=e=>g.dial_interval_min_sec=e,min:5,"input-props":{id:`settings-dial-interval`,"aria-label":`周期间隔下限（秒）`}},null,8,[`value`])]),k(`div`,mb,[t[51]||=k(`label`,{for:`settings-default-block-size`},`默认 block 大小`,-1),l(w(F),{value:g.default_block_size,"onUpdate:value":t[6]||=e=>g.default_block_size=e,min:1,max:256,"input-props":{id:`settings-default-block-size`,"aria-label":`默认 block 大小`}},null,8,[`value`])]),k(`div`,hb,[t[52]||=k(`label`,{for:`settings-default-warmup`},`默认预热请求数`,-1),l(w(F),{value:g.default_warmup_requests,"onUpdate:value":t[7]||=e=>g.default_warmup_requests=e,min:0,max:20,"input-props":{id:`settings-default-warmup`,"aria-label":`默认预热请求数`}},null,8,[`value`])]),k(`div`,gb,[k(`label`,_b,[t[53]||=o(`最小样本量提醒 `,-1),l(w(nn),{text:`单任务请求数低于该值时标注「样本量不足，分位数仅供参考」；默认 30。`})]),l(w(F),{value:g.min_dial_sample,"onUpdate:value":t[8]||=e=>g.min_dial_sample=e,min:1,"input-props":{id:`settings-min-dial-sample`,"aria-label":`最小样本量提醒`}},null,8,[`value`])]),k(`div`,e8,[t[54]||=k(`label`,{for:`settings-max-inmemory-samples`},`全量样本内存上限`,-1),l(w(F),{value:g.max_inmemory_samples,"onUpdate:value":t[9]||=e=>g.max_inmemory_samples=e,min:100,"input-props":{id:`settings-max-inmemory-samples`,"aria-label":`全量样本内存上限`}},null,8,[`value`])]),k(`div`,t8,[t[55]||=k(`label`,{for:`settings-default-ignore-eos`},`默认 ignore_eos`,-1),k(`span`,n8,[l(w(B),{value:g.default_ignore_eos,"onUpdate:value":t[10]||=e=>g.default_ignore_eos=e,"aria-label":`默认 ignore_eos`},null,8,[`value`]),k(`span`,r8,b(g.default_ignore_eos?`开启`:`关闭`),1)])])])]),l(w($),{id:`set-dial-slo`,title:`SLO 与拨测告警阈值`,desc:`拨测达标判定与告警触发条件；连续 3 次未达标会自动生成拨测告警`}),k(`div`,i8,[k(`div`,a8,[k(`div`,o8,[t[56]||=k(`label`,{for:`settings-slo-success-rate`},`成功率下限（%）`,-1),l(w(F),{value:g.slo.success_rate_min,"onUpdate:value":t[11]||=e=>g.slo.success_rate_min=e,step:.1,"input-props":{id:`settings-slo-success-rate`,"aria-label":`成功率下限（%）`}},null,8,[`value`])]),k(`div`,s8,[t[57]||=k(`label`,{for:`settings-slo-ttft`},`TTFT P95 上限（ms）`,-1),l(w(F),{value:g.slo.ttft_p95_ms,"onUpdate:value":t[12]||=e=>g.slo.ttft_p95_ms=e,"input-props":{id:`settings-slo-ttft`,"aria-label":`TTFT P95 上限（ms）`}},null,8,[`value`])]),k(`div`,c8,[t[58]||=k(`label`,{for:`settings-slo-tpot`},`TPOT P95 上限（ms/token）`,-1),l(w(F),{value:g.slo.tpot_p95_ms,"onUpdate:value":t[13]||=e=>g.slo.tpot_p95_ms=e,"input-props":{id:`settings-slo-tpot`,"aria-label":`TPOT P95 上限（ms/token）`}},null,8,[`value`])]),k(`div`,l8,[t[59]||=k(`label`,{for:`settings-slo-e2e`},`E2E P95 上限（ms）`,-1),l(w(F),{value:g.slo.e2e_p95_ms,"onUpdate:value":t[14]||=e=>g.slo.e2e_p95_ms=e,"input-props":{id:`settings-slo-e2e`,"aria-label":`E2E P95 上限（ms）`}},null,8,[`value`])]),k(`div`,u8,[t[60]||=k(`label`,{for:`settings-slo-fail-threshold`},`连续未达标阈值（次）`,-1),l(w(F),{value:g.slo.consecutive_fail_threshold,"onUpdate:value":t[15]||=e=>g.slo.consecutive_fail_threshold=e,min:1,"input-props":{id:`settings-slo-fail-threshold`,"aria-label":`连续失败阈值`}},null,8,[`value`])])]),l(w(pr),{class:`mt12`,tone:`info`,title:`拨测告警`},{default:d(()=>[...t[61]||=[k(`div`,null,[o(`拨测任务连续未达到上述 SLO 时会在 `),k(`a`,{href:`#/dial-alerts`},`拨测告警`),o(` 中生成告警；确认、处理、关闭与静默均在拨测模块内闭环，不影响监测告警。`)],-1)]]),_:1})]),l(w($),{id:`set-dial-retention`,title:`数据保留`,desc:`历史拨测记录的保留天数；超期数据可在系统设置的数据清理中按范围清理`}),k(`div`,d8,[k(`div`,f8,[k(`div`,p8,[t[62]||=k(`label`,{for:`settings-dial-retention`},`拨测记录保留（天）`,-1),l(w(F),{value:g.dial_retention_days,"onUpdate:value":t[16]||=e=>g.dial_retention_days=e,min:1,max:3650,"input-props":{id:`settings-dial-retention`,"aria-label":`拨测记录保留（天）`}},null,8,[`value`])])])])],64)):p(``,!0),w(i).title===`压测设置`?(x(),m(h,{key:1},[l(w($),{id:`set-stress-limit`,title:`压测上限与样本`,desc:`保护被测服务不被压垮，同时保证分位数与吞吐统计有意义`}),k(`div`,m8,[k(`div`,h8,[k(`div`,g8,[t[63]||=k(`label`,{for:`settings-max-stress-concurrency`},`压测最大并发`,-1),l(w(F),{value:g.max_stress_concurrency,"onUpdate:value":t[17]||=e=>g.max_stress_concurrency=e,min:1,max:200,"input-props":{id:`settings-max-stress-concurrency`,"aria-label":`压测最大并发`}},null,8,[`value`])]),k(`div`,_8,[t[64]||=k(`label`,{for:`settings-max-stress-requests`},`单任务最大请求数`,-1),l(w(F),{value:g.max_stress_requests,"onUpdate:value":t[18]||=e=>g.max_stress_requests=e,min:1,max:1e5,"input-props":{id:`settings-max-stress-requests`,"aria-label":`单任务最大请求数`}},null,8,[`value`])]),k(`div`,ex,[t[65]||=k(`label`,{for:`settings-stress-min-sample`},`单任务最小样本量`,-1),l(w(F),{value:g.stress_min_sample,"onUpdate:value":t[19]||=e=>g.stress_min_sample=e,min:1,"input-props":{id:`settings-stress-min-sample`,"aria-label":`单任务最小样本量`}},null,8,[`value`])]),k(`div`,tx,[t[66]||=k(`label`,{for:`settings-stress-duration`},`压测默认时长（秒）`,-1),l(w(F),{value:g.stress_default_duration_sec,"onUpdate:value":t[20]||=e=>g.stress_default_duration_sec=e,min:1,"input-props":{id:`settings-stress-duration`,"aria-label":`压测默认时长（秒）`}},null,8,[`value`])])])]),l(w($),{id:`set-stress-group`,title:`任务组规则`,desc:`参数矩阵（并发 × 输入长度）任务组的子任务数量与最小样本约束`}),k(`div`,nx,[k(`div`,rx,[k(`div`,ix,[t[67]||=k(`label`,{for:`settings-stress-group-children`},`任务组最大子任务数`,-1),l(w(F),{value:g.stress_group_max_children,"onUpdate:value":t[21]||=e=>g.stress_group_max_children=e,min:1,max:200,"input-props":{id:`settings-stress-group-children`,"aria-label":`任务组最大子任务数`}},null,8,[`value`])]),k(`div`,ax,[t[68]||=k(`label`,{for:`settings-stress-group-requests`},`任务组最小请求数`,-1),l(w(F),{value:g.stress_min_group_requests,"onUpdate:value":t[22]||=e=>g.stress_min_group_requests=e,min:1,"input-props":{id:`settings-stress-group-requests`,"aria-label":`任务组最小请求数`}},null,8,[`value`])]),k(`div`,ox,[t[69]||=k(`label`,{for:`settings-stress-group-seconds`},`任务组最小样本秒数`,-1),l(w(F),{value:g.stress_min_group_sec,"onUpdate:value":t[23]||=e=>g.stress_min_group_sec=e,min:1,"input-props":{id:`settings-stress-group-seconds`,"aria-label":`任务组最小样本秒数`}},null,8,[`value`])])])]),l(w($),{id:`set-stress-compare`,title:`对比分析阈值`,desc:`压测对比页据此给出「差异明显 / 基本持平」结论；调大阈值可减少噪声误报`}),k(`div`,sx,[k(`div`,cx,[k(`div`,lx,[t[70]||=k(`label`,{for:`settings-compare-diff-pct`},`对比相对差异阈值（%）`,-1),l(w(F),{value:g.compare_diff_pct,"onUpdate:value":t[24]||=e=>g.compare_diff_pct=e,min:.5,max:100,step:.5,"input-props":{id:`settings-compare-diff-pct`,"aria-label":`对比相对差异阈值（%）`}},null,8,[`value`])]),k(`div`,ux,[t[71]||=k(`label`,{for:`settings-compare-success-pp`},`对比成功率差异阈值（百分点）`,-1),l(w(F),{value:g.compare_success_pp,"onUpdate:value":t[25]||=e=>g.compare_success_pp=e,min:.1,max:100,step:.1,"input-props":{id:`settings-compare-success-pp`,"aria-label":`对比成功率差异阈值（百分点）`}},null,8,[`value`])]),k(`div`,dx,[t[72]||=k(`label`,{for:`settings-compare-hit-pp`},`对比命中率差异阈值（百分点）`,-1),l(w(F),{value:g.compare_hit_pp,"onUpdate:value":t[26]||=e=>g.compare_hit_pp=e,min:.1,max:100,step:.1,"input-props":{id:`settings-compare-hit-pp`,"aria-label":`对比命中率差异阈值（百分点）`}},null,8,[`value`])]),k(`div`,fx,[t[73]||=k(`label`,{for:`settings-report-retention`},`报告文件保留（天）`,-1),l(w(F),{value:g.report_retention_days,"onUpdate:value":t[27]||=e=>g.report_retention_days=e,min:1,max:3650,"input-props":{id:`settings-report-retention`,"aria-label":`报告文件保留（天）`}},null,8,[`value`])])]),l(w(pr),{class:`mt12`,tone:`info`,title:`对比分析入口`},{default:d(()=>[...t[74]||=[k(`div`,null,[o(`在 `),k(`a`,{href:`#/stress-compare`},`压测对比`),o(` 页勾选 2–4 个任务即可查看结论、指标差异与配置差异，并导出 CSV。`)],-1)]]),_:1})]),l(w($),{id:`set-templates`,title:`任务模板`,desc:`内置快速体检 / 容量评估矩阵 / 缓存命中率验证 / 基线对比；自定义模板可在压测页直接套用`}),k(`div`,px,[_.value.length?(x(),m(`div`,mx,[(x(!0),m(h,null,C(_.value,e=>(x(),m(`div`,{key:e.id,class:`flex between`,style:{gap:`10px`,"border-bottom":`1px solid var(--border)`,"padding-bottom":`6px`}},[k(`div`,hx,[k(`div`,gx,[o(b(e.name)+` `,1),k(`span`,_x,b(e.kind===`group`?`任务组`:`单任务`),1),t[75]||=o(` `,-1),e.builtin?(x(),m(`span`,e5,`内置`)):p(``,!0)]),k(`div`,t5,b(e.description||`无说明`),1)]),e.builtin?p(``,!0):(x(),I(w(D),{key:0,size:`small`,type:`error`,onClick:t=>S.value=e},{default:d(()=>[...t[76]||=[o(`删除`,-1)]]),_:1},8,[`onClick`]))]))),128))])):(x(),I(w(cn),{key:1,title:`暂无模板`,desc:`可在此创建自定义模板，创建后可在压测页直接套用。`})),k(`div`,n5,[k(`div`,r5,[t[77]||=k(`label`,{for:`settings-template-name`},`模板名称`,-1),l(w(ae),{value:v.name,"onUpdate:value":t[28]||=e=>v.name=e,placeholder:`如：夜间容量基线`,"input-props":{id:`settings-template-name`,"aria-label":`模板名称`}},null,8,[`value`])]),k(`div`,i5,[t[78]||=k(`label`,{for:`settings-template-kind`},`类型`,-1),l(w(M),{value:v.kind,"onUpdate:value":t[29]||=e=>v.kind=e,options:y,"input-props":{id:`settings-template-kind`,"aria-label":`模板类型`}},null,8,[`value`])]),k(`div`,a5,[t[79]||=k(`label`,{for:`settings-template-description`},`说明`,-1),l(w(ae),{value:v.description,"onUpdate:value":t[30]||=e=>v.description=e,placeholder:`可选`,"input-props":{id:`settings-template-description`,"aria-label":`模板说明`}},null,8,[`value`])]),k(`div`,o5,[t[80]||=k(`label`,{for:`settings-template-config`},`配置 JSON`,-1),l(w(ae),{type:`textarea`,rows:5,value:v.config,"onUpdate:value":t[31]||=e=>v.config=e,"input-props":{id:`settings-template-config`,"aria-label":`模板配置 JSON`,style:`font-family: Consolas, monospace`}},null,8,[`value`])]),k(`div`,s5,[l(w(D),{type:`primary`,size:`small`,onClick:H},{default:d(()=>[...t[81]||=[o(`保存自定义模板`,-1)]]),_:1})])])])],64)):p(``,!0),w(i).title===`监测设置`?(x(),m(h,{key:2},[l(w($),{id:`set-monitor-run`,title:`采样与运行`,desc:`监测采样间隔、活跃时段与学习期；仅在活跃时段内按间隔采样`}),k(`div`,c5,[k(`div`,l5,[k(`div`,u5,[t[82]||=k(`label`,{for:`settings-monitor-interval`},`监测采样间隔（秒）`,-1),l(w(F),{value:g.monitoring_interval_sec,"onUpdate:value":t[32]||=e=>g.monitoring_interval_sec=e,min:5,"input-props":{id:`settings-monitor-interval`,"aria-label":`监测采样间隔（秒）`}},null,8,[`value`])]),k(`div`,d5,[t[83]||=k(`label`,{for:`settings-monitor-probe`},`监测推理探活间隔（秒，0=关闭）`,-1),l(w(F),{value:g.monitor_inference_probe_sec,"onUpdate:value":t[33]||=e=>g.monitor_inference_probe_sec=e,min:0,"input-props":{id:`settings-monitor-probe`,"aria-label":`监测推理探活间隔（秒，0=关闭）`}},null,8,[`value`])]),k(`div`,f5,[t[84]||=k(`label`,{for:`settings-monitor-learning`},`监测学习期样本数`,-1),l(w(F),{value:g.monitor_learning_samples,"onUpdate:value":t[34]||=e=>g.monitor_learning_samples=e,min:1,max:1e3,"input-props":{id:`settings-monitor-learning`,"aria-label":`监测学习期样本数`}},null,8,[`value`])]),k(`div`,p5,[t[86]||=k(`label`,null,`监测活跃时段`,-1),k(`div`,m5,[l(w(j),{"formatted-value":g.monitor_active_start,"onUpdate:formattedValue":t[35]||=e=>g.monitor_active_start=e,"value-format":`HH:mm`,format:`HH:mm`,"aria-label":`监测活跃时段开始`},null,8,[`formatted-value`]),t[85]||=k(`span`,{class:`muted`},`至`,-1),l(w(j),{"formatted-value":g.monitor_active_end,"onUpdate:formattedValue":t[36]||=e=>g.monitor_active_end=e,"value-format":`HH:mm`,format:`HH:mm`,"aria-label":`监测活跃时段结束`},null,8,[`formatted-value`])])]),k(`div`,h5,[t[87]||=k(`label`,{for:`settings-monitor-auto-start`},`监测自动启动`,-1),k(`span`,g5,[l(w(B),{value:g.monitor_auto_start,"onUpdate:value":t[37]||=e=>g.monitor_auto_start=e,"aria-label":`监测自动启动`},null,8,[`value`]),k(`span`,_5,b(g.monitor_auto_start?`开启`:`关闭`),1)])])])]),l(w($),{id:`set-monitor-threshold`,title:`健康阈值`,desc:`监测采样超过阈值时产生监测告警；延迟 SLO 阈值沿用拨测设置`}),k(`div`,e7,[k(`div`,t7,[k(`div`,n7,[t[88]||=k(`label`,{for:`settings-slo-kv-cache`},`KV Cache 上限（0–1）`,-1),l(w(F),{value:g.slo.kv_cache_usage_max,"onUpdate:value":t[38]||=e=>g.slo.kv_cache_usage_max=e,step:.05,min:0,max:1,"input-props":{id:`settings-slo-kv-cache`,"aria-label":`KV Cache 上限（0–1）`}},null,8,[`value`])]),k(`div`,r7,[t[89]||=k(`label`,{for:`settings-slo-queue`},`队列长度上限`,-1),l(w(F),{value:g.slo.queue_max,"onUpdate:value":t[39]||=e=>g.slo.queue_max=e,min:0,"input-props":{id:`settings-slo-queue`,"aria-label":`队列长度上限`}},null,8,[`value`])])]),l(w(pr),{class:`mt12`,tone:`info`,title:`监测告警`},{default:d(()=>[...t[90]||=[k(`div`,null,[o(`离线、状态异常与 KV/排队阈值超限会在 `),k(`a`,{href:`#/monitor-alerts`},`监测告警`),o(` 中生成告警；拨测 SLO 告警在 `),k(`a`,{href:`#/dial-alerts`},`拨测告警`),o(` 中独立处置。`)],-1)]]),_:1})]),l(w($),{id:`set-monitor-retention`,title:`数据保留`,desc:`原始样本与 1 分钟聚合样本的保留天数`}),k(`div`,i7,[k(`div`,a7,[k(`div`,o7,[t[91]||=k(`label`,{for:`settings-raw-retention`},`监测原始样本保留（天）`,-1),l(w(F),{value:g.raw_retention_days,"onUpdate:value":t[40]||=e=>g.raw_retention_days=e,min:1,"input-props":{id:`settings-raw-retention`,"aria-label":`监测原始样本保留（天）`}},null,8,[`value`])]),k(`div`,s7,[t[92]||=k(`label`,{for:`settings-rollup-retention`},`1 分钟聚合保留（天）`,-1),l(w(F),{value:g.rollup_retention_days,"onUpdate:value":t[41]||=e=>g.rollup_retention_days=e,min:1,"input-props":{id:`settings-rollup-retention`,"aria-label":`1 分钟聚合保留（天）`}},null,8,[`value`])])])]),l(w($),{id:`set-monitor-targets`,title:`监测目标`,desc:`勾选需要常态监测的模型目标；启停监测请到监测总览操作`}),k(`div`,c7,[ne.value.length?(x(),m(`div`,l7,[(x(!0),m(h,null,C(ne.value,e=>(x(),m(`label`,{key:e.id,class:`monitor-target-option`},[l(w(z),{checked:g.monitor_targets.includes(e.id),"onUpdate:checked":t=>function(e,t){let n=g.monitor_targets.indexOf(e);t&&n<0&&g.monitor_targets.push(e),!t&&n>=0&&g.monitor_targets.splice(n,1)}(e.id,t),"aria-label":`监测目标：`+e.name},null,8,[`checked`,`onUpdate:checked`,`aria-label`]),k(`span`,u7,b(e.name),1),k(`span`,d7,b(e.model),1)]))),128))])):(x(),I(w(cn),{key:0,title:`暂无模型目标`,desc:`先到模型目标页登记服务，再回来选择监测目标。`}))])],64)):p(``,!0)])])),S.value?(x(),I(w(an),{key:3,title:`删除自定义模板`,message:`确认删除模板「`+S.value.name+`」？已使用该模板创建的任务不受影响。`,"confirm-text":`删除`,danger:``,onConfirm:ee,onCancel:t[42]||=e=>S.value=null},null,8,[`message`])):p(``,!0)],2))}}),p7={class:`fade-in stress-compare-page`},m7={class:`card card-pad mb16`},h7={class:`small muted`},g7={class:`flex mb12`,style:{gap:`8px`,"flex-wrap":`wrap`}},_7={class:`small muted`,style:{"align-self":`center`}},e9={key:0,class:`card card-pad`},t9={key:3,class:`table-wrap compare-picker`},n9={class:`table dense`},r9={class:`cell-strong`},i9={class:`small muted mono`},a9={class:`small`},o9={class:`small`},s9={class:`num`},c9={class:`small muted nowrap`},l9={class:`num nowrap`},u9={key:0,class:`card card-pad`},d9={key:3,class:`flex-col`,style:{gap:`16px`}},f9={key:0,class:`compare-headline`},p9={key:1,class:`small`,style:{margin:`6px 0 0 18px`,padding:`0`}},m9={class:`small muted mt8`},h9={key:0,class:`card card-pad`},g9={class:`table-wrap`},_9={class:`table dense`},eS={class:`nowrap`},tS={class:`small`},nS={class:`muted`,style:{"margin-left":`6px`}},rS={key:1,class:`muted`},iS={class:`card card-pad`},aS={class:`table-wrap`},oS={class:`table dense`},sS={class:`card card-pad`},cS={key:0,class:`table-wrap`},lS={class:`table dense`},uS={class:`nowrap`},dS={class:`mono small`},fS={class:`small muted`},pS={class:`card card-pad`},mS={class:`table-wrap`},hS={class:`table dense`},gS={class:`nowrap`},_S={key:1,class:`card card-pad`},eC={class:`adv`},tC={class:`adv-body`},nC={class:`table-wrap`},rC={class:`table dense`},iC={class:`nowrap`},aC=f({__name:`StressCompare`,props:{query:{}},setup(e){let t=e,n={concurrency:[`并发`,`并发不同会直接改变排队与吞吐，指标差异不可归因于时段。`],input_tokens:[`输入长度`,`输入长度影响 Prefill 耗时与 TTFT。`],max_tokens:[`输出长度`,`输出长度影响 Decode 耗时、TPOT 与总吞吐。`],hit_rate:[`理论命中率`,`命中率档位不同会改变缓存命中与 TTFT。`],stream:[`流式`,`流式与非流式的 TTFT/TPOT 口径不同，不可直接比较。`],qps_limit:[`QPS 上限`,`限速会限制实际并发压力。`],ramp_up_sec:[`斜坡升温`,`斜坡会改变前段样本的负载水平。`],warmup_count:[`预热请求数`,`预热影响缓存就绪状态与前段命中率。`],block_size:[`Block 大小`,`block 大小影响理论命中率计算口径。`]},r={success:`成功`,partial:`部分成功`,failed:`失败`,cancelled:`已取消`,interrupted:`已中断`,circuit_open:`已熔断`,running:`运行中`,queued:`排队中`,skipped:`已跳过`,unknown:`未知`};function i(e){let t=n[e];return t?t[0]:e}function a(e){return r[e]||e||`未知`}function f(e){try{let t=document.createElement(`textarea`);t.value=e,document.body.appendChild(t),t.select(),document.execCommand(`copy`),t.remove(),J(`已复制到剪贴板`)}catch{J(`复制失败，请手动选择文本`,`warn`)}}let _=T(!0),v=T(``),y=T([]),S=T(``),O=T([]),A=T(``),j=u({loading:!1,error:``,data:null}),M=!1,N=L(()=>{let e=String(S.value||``).trim().toLowerCase();return y.value.filter(t=>!e||`${t.name} ${t.target_name||``} ${t.id}`.toLowerCase().includes(e)).map(e=>({id:String(e.id),raw:e,name:e.name||e.id,targetName:e.target_name||`—`,kind:e.kind===`group`?`任务组`:`单任务`,status:e.status||`unknown`,statusLabel:a(e.status),concurrency:e.config&&e.config.concurrency!==void 0?e.config.concurrency:`—`,createdAt:e.created_at||``,selectable:e.status!==`running`&&e.status!==`queued`}))});function P(){if(!M)return;let e=new URLSearchParams;O.value.length&&e.set(`ids`,O.value.join(`,`));let t=`#/stress-compare${e.toString()?`?`+e.toString():``}`;(window.location.hash||``).split(`?`)[0]===`#/stress-compare`&&window.location.hash!==t&&window.history.replaceState(null,``,t)}function F(){O.value=[],j.data=null,j.error=``,P()}async function R(){_.value=!0,v.value=``;try{let e=await K.get(`/api/stress/tasks?limit=100`);y.value=e&&e.items||[]}catch(e){v.value=Z(e),y.value=[]}finally{_.value=!1}}async function B(){let e=O.value.filter(Boolean);if(e.length<2)J(`请至少勾选 2 个已完成任务`,`warn`);else{j.loading=!0,j.error=``,j.data=null;try{j.data=await K.get(`/api/stress/compare?ids=`+e.map(encodeURIComponent).join(`,`)),P()}catch(e){j.error=Z(e)}finally{j.loading=!1}}}async function V(e){if(!A.value){A.value=e.id;try{let t=await K.get(`/api/stress/tasks/${encodeURIComponent(e.id)}/similar`),n=t&&t.peer;if(!n||!n.id){J(t&&t.reason||`没有找到同配置的已完成任务，可手动勾选对比`,`warn`);return}if(O.value=[e.id,String(n.id)],t.exact)J(`已匹配同配置任务：${n.name}`);else{let e=(t.config_diffs||[]).map(e=>i(e)).join(`、`);J(`未找到完全同配置，已选最接近的「${n.name}」（差异：${e}）`,`warn`)}await B()}catch(e){J(Z(e),`error`)}finally{A.value=``}}}async function H(){let e=(j.data&&j.data.tasks||[]).map(e=>e.id).filter(Boolean);if(!(e.length<2))try{J(`已导出：${await K.download(`/api/stress/compare.csv?ids=`+encodeURIComponent(e.join(`,`)),{fallbackName:`stress-compare.csv`})}`)}catch(e){J(Z(e),`error`)}}function ee(e){return e==null||e===``?`—`:typeof e==`boolean`?e?`是`:`否`:typeof e==`number`?Number.isInteger(e)?String(e):X(e,2):String(e)}let te=L(()=>{let e=j.data&&j.data.verdict||null;if(!e)return{comparable:!0,headline:``,notes:[],highlights:[],tone:`info`,thresholds:null};let t=e.notes||[],n=t.map(e=>e.level),r=e.comparable===!1||n.includes(`bad`)?`bad`:n.includes(`warn`)?`warn`:`info`;return{...e,notes:t,highlights:e.highlights||[],tone:r}}),ne=L(()=>{let e=te.value.thresholds||{};return`相对差异 ≥ ${e.diff_pct===void 0?5:e.diff_pct}%（QPS/吞吐/三项 P95）、成功率 ≥ ${e.success_pp===void 0?.5:e.success_pp} 个百分点、命中率 ≥ ${e.hit_pp===void 0?1:e.hit_pp} 个百分点；归因按配置差异对齐`}),re=L(()=>(j.data&&j.data.config_diffs||[]).map(e=>({key:e.key,label:i(e.key),note:function(e){let t=n[e];return t?t[1]:`该配置存在差异，指标差异可能由配置而非时段造成。`}(e.key),text:(e.values||[]).map(e=>ee(e)).join(` / `)}))),ie=L(()=>{let e=j.data;if(!e)return``;let t=[];return t.push(`压测任务对比（生成于 ${pn(e.generated_at)}）`),(e.tasks||[]).forEach((e,n)=>{t.push(`#${n+1} ${e.name} · ${e.target_name} · ${e.kind===`group`?`任务组`:`单任务`} · ${a(e.status)} · ${e.gpu_count||1} 卡`)}),e.verdict&&e.verdict.headline&&(t.push(`结论：${e.verdict.headline}`),(e.verdict.notes||[]).forEach(e=>t.push(`  · ${e.text}`)),(e.verdict.highlights||[]).forEach(e=>t.push(`  - ${e.label}：${e.text}（${e.note}）`))),t.push(`指标对比：`),(e.metrics||[]).forEach(e=>{t.push(`  ${e.label}：`+(e.values||[]).map(e=>ee(e)).join(` / `))}),(e.server_metrics||[]).length&&(t.push(`服务端指标（请求后）：`),e.server_metrics.forEach(e=>{t.push(`  ${e.label}：`+(e.values||[]).map(e=>ee(e)).join(` / `))})),(e.config_diffs||[]).length?(t.push(`配置差异：`),e.config_diffs.forEach(e=>{t.push(`  ${e.key}：`+(e.values||[]).map(e=>ee(e)).join(` / `))})):t.push(`配置差异：无显著差异`),t.join(`
`)});function U(e){window.location.hash=e}function W(){{let e=ie.value,t=String(e??``);t?navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(t).then(()=>J(`已复制到剪贴板`)).catch(()=>f(t)):f(t):J(`暂无可复制内容`,`warn`)}}return c(async()=>{let e=t.query||{},n=String(e.ids||e.compare||``).split(`,`).map(e=>e.trim()).filter(Boolean);O.value=Array.from(new Set(n)).slice(0,4),await R(),M=!0,O.value.length>=2&&await B()}),s(O,()=>{j.loading||P()},{deep:!0}),(e,t)=>(x(),m(`div`,p7,[l(w(dr),{title:`压测对比`,desc:`勾选 2–4 个压测任务，自动对齐配置差异、对比关键指标并给出结论；支持复制结论与导出 CSV。`},{actions:d(()=>[l(w(D),{quaternary:``,onClick:t[0]||=e=>U(`#/stress`)},{default:d(()=>[...t[4]||=[o(`发起压测`,-1)]]),_:1}),l(w(D),{quaternary:``,onClick:t[1]||=e=>U(`#/stress-settings`)},{default:d(()=>[...t[5]||=[o(`对比阈值`,-1)]]),_:1}),l(w(D),{loading:_.value,onClick:R},{default:d(()=>[...t[6]||=[o(`刷新任务`,-1)]]),_:1},8,[`loading`]),l(w(D),{disabled:!j.data,onClick:W},{default:d(()=>[...t[7]||=[o(`复制结论`,-1)]]),_:1},8,[`disabled`]),l(w(D),{type:`primary`,disabled:!j.data,onClick:H},{default:d(()=>[...t[8]||=[o(`导出 CSV`,-1)]]),_:1},8,[`disabled`])]),_:1}),t[27]||=g(`<div class="compare-flow mb16"><div class="compare-step"><span class="compare-step-num">1</span><div><strong>选择任务</strong><span>勾选 2–4 个已完成任务，自动记住选择</span></div></div><div class="compare-step"><span class="compare-step-num">2</span><div><strong>开始对比</strong><span>按阈值对齐指标并识别配置差异</span></div></div><div class="compare-step"><span class="compare-step-num">3</span><div><strong>查看结论</strong><span>复制归因结论或导出 CSV 复盘</span></div></div></div>`,1),k(`div`,m7,[l(w($),{title:`选择对比任务`,desc:`仅列出非运行中任务；也可点击「同配置对比」自动匹配最接近的历史任务`},{actions:d(()=>[k(`span`,h7,`已选 `+b(O.value.length)+` / 4`,1),O.value.length?(x(),I(w(D),{key:0,size:`small`,quaternary:``,onClick:F},{default:d(()=>[...t[9]||=[o(`清空`,-1)]]),_:1})):p(``,!0),l(w(D),{size:`small`,type:`primary`,disabled:O.value.length<2,loading:j.loading,onClick:B},{default:d(()=>[o(` 开始对比（`+b(O.value.length)+`） `,1)]),_:1},8,[`disabled`,`loading`])]),_:1}),k(`div`,g7,[l(w(ae),{class:`compare-search`,value:S.value,"onUpdate:value":t[2]||=e=>S.value=e,placeholder:`搜索任务名 / 目标 / ID`,"aria-label":`搜索压测任务`,clearable:``},null,8,[`value`]),k(`span`,_7,`共 `+b(N.value.length)+` 个任务可选（最多显示最近 100 个）`,1)]),_.value?(x(),m(`div`,e9,[l(w(ln),{rows:4})])):v.value?(x(),I(w(pr),{key:1,tone:`bad`,title:`任务列表加载失败`},{default:d(()=>[k(`div`,null,b(v.value),1),l(w(D),{size:`small`,class:`mt8`,onClick:R},{default:d(()=>[...t[10]||=[o(`重试`,-1)]]),_:1})]),_:1})):N.value.length?(x(),m(`div`,t9,[k(`table`,n9,[t[13]||=k(`thead`,null,[k(`tr`,null,[k(`th`,{style:{width:`36px`}}),k(`th`,null,`任务`),k(`th`,null,`目标`),k(`th`,null,`类型`),k(`th`,null,`并发`),k(`th`,null,`状态`),k(`th`,null,`创建时间`),k(`th`,{class:`num`},`操作`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(N.value,e=>(x(),m(`tr`,{key:e.id,class:E({selected:O.value.includes(e.id)})},[k(`td`,null,[l(w(z),{checked:O.value.includes(e.id),disabled:!e.selectable,"aria-label":`选择压测任务 `+e.name,"onUpdate:checked":t=>function(e,t,n){if(n){if(t){if(O.value.includes(e))return;if(O.value.length>=4){J(`最多选择 4 个任务进行对比`,`warn`);return}O.value.push(e)}else{let t=O.value.indexOf(e);t>=0&&O.value.splice(t,1)}P()}}(e.id,t,e.selectable)},null,8,[`checked`,`disabled`,`aria-label`,`onUpdate:checked`])]),k(`td`,null,[k(`div`,r9,b(e.name),1),k(`div`,i9,b(e.id),1)]),k(`td`,a9,b(e.targetName),1),k(`td`,o9,b(e.kind),1),k(`td`,s9,b(e.concurrency),1),k(`td`,null,[l(w(lr),{status:e.status===`success`?`ok`:e.status===`failed`?`error`:e.status,label:e.statusLabel},null,8,[`status`,`label`])]),k(`td`,c9,b(e.createdAt?w(pn)(e.createdAt):`—`),1),k(`td`,l9,[l(w(D),{size:`small`,quaternary:``,disabled:!e.selectable||!!A.value,loading:A.value===e.id,onClick:t=>V(e)},{default:d(()=>[...t[12]||=[o(` 同配置对比 `,-1)]]),_:1},8,[`disabled`,`loading`,`onClick`])])],2))),128))])])])):(x(),I(w(cn),{key:2,title:`暂无可对比的压测任务`,desc:`先到压测任务页发起一次压测，完成后再回来对比。`},{default:d(()=>[l(w(D),{type:`primary`,size:`small`,onClick:t[3]||=e=>U(`#/stress`)},{default:d(()=>[...t[11]||=[o(`前往压测任务`,-1)]]),_:1})]),_:1}))]),j.loading?(x(),m(`div`,u9,[l(w(ln),{rows:5})])):j.error?(x(),I(w(pr),{key:1,tone:`bad`,title:`对比数据加载失败`},{default:d(()=>[k(`div`,null,`原因：`+b(j.error)+`。建议：确认所选任务仍然存在且未被删除，然后重新勾选 2–4 个任务再试。`,1),l(w(D),{size:`small`,class:`mt8`,onClick:B},{default:d(()=>[...t[14]||=[o(`重试`,-1)]]),_:1})]),_:1})):!j.data&&N.value.length?(x(),I(w(cn),{key:2,title:`还没有对比结果`,desc:`在上方勾选 2–4 个任务后点击「开始对比」，即可查看关键指标差异、配置归因与结论。`})):j.data?(x(),m(`div`,d9,[l(w(pr),{tone:te.value.tone,title:`对比结论`},{default:d(()=>[te.value.headline?(x(),m(`div`,f9,b(te.value.headline),1)):p(``,!0),te.value.notes.length?(x(),m(`ul`,p9,[(x(!0),m(h,null,C(te.value.notes,(e,t)=>(x(),m(`li`,{key:t},b(e.text),1))),128))])):p(``,!0),k(`div`,m9,`生成于 `+b(w(pn)(j.data.generated_at))+` · 阈值：`+b(ne.value),1)]),_:1},8,[`tone`]),te.value.highlights.length?(x(),m(`div`,h9,[l(w($),{title:`关键差异与归因`,desc:ne.value},null,8,[`desc`]),k(`div`,g9,[k(`table`,_9,[k(`thead`,null,[k(`tr`,null,[t[15]||=k(`th`,null,`指标`,-1),(x(!0),m(h,null,C(j.data.tasks,(e,t)=>(x(),m(`th`,{key:e.id},`#`+b(Number(t)+1),1))),128)),t[16]||=k(`th`,null,`归因`,-1)])]),k(`tbody`,null,[(x(!0),m(h,null,C(te.value.highlights,e=>(x(),m(`tr`,{key:e.key},[k(`td`,eS,b(e.label),1),(x(!0),m(h,null,C(e.values,(e,t)=>(x(),m(`td`,{key:t,class:`num`},b(ee(e)),1))),128)),k(`td`,tS,[e.level===`warn`?(x(),m(h,{key:0},[l(w(lr),{status:`warn`,label:`与配置差异相关`}),k(`span`,nS,b(e.note),1)],64)):(x(),m(`span`,rS,`配置无关 · `+b(e.note),1))])]))),128))])])])])):p(``,!0),k(`div`,iS,[l(w($),{title:`参与对比的任务`,desc:`按勾选顺序编号；每卡归一化指标按任务创建时的卡数快照计算`}),k(`div`,aS,[k(`table`,oS,[k(`thead`,null,[k(`tr`,null,[t[17]||=k(`th`,null,`任务`,-1),(x(!0),m(h,null,C(j.data.tasks,(e,t)=>(x(),m(`th`,{key:e.id},`#`+b(Number(t)+1),1))),128))])]),k(`tbody`,null,[k(`tr`,null,[t[18]||=k(`td`,null,`名称`,-1),(x(!0),m(h,null,C(j.data.tasks,e=>(x(),m(`td`,{key:e.id},b(e.name),1))),128))]),k(`tr`,null,[t[19]||=k(`td`,null,`目标`,-1),(x(!0),m(h,null,C(j.data.tasks,e=>(x(),m(`td`,{key:e.id},b(e.target_name),1))),128))]),k(`tr`,null,[t[20]||=k(`td`,null,`类型 / 状态`,-1),(x(!0),m(h,null,C(j.data.tasks,e=>(x(),m(`td`,{key:e.id},b(e.kind===`group`?`任务组`:`单任务`)+` · `+b(a(e.status)),1))),128))]),k(`tr`,null,[t[21]||=k(`td`,null,`GPU 卡数`,-1),(x(!0),m(h,null,C(j.data.tasks,e=>(x(),m(`td`,{key:e.id},b(e.gpu_count||1),1))),128))])])])])]),k(`div`,sS,[l(w($),{title:`配置差异`,desc:`高亮项表示各任务配置不同，指标差异不可直接归因于时段`}),re.value.length?(x(),m(`div`,cS,[k(`table`,lS,[t[22]||=k(`thead`,null,[k(`tr`,null,[k(`th`,null,`配置项`),k(`th`,null,`各任务取值`),k(`th`,null,`差异说明`)])],-1),k(`tbody`,null,[(x(!0),m(h,null,C(re.value,e=>(x(),m(`tr`,{key:e.key,class:`selected`},[k(`td`,uS,[l(w(lr),{status:`warn`,label:e.label},null,8,[`label`])]),k(`td`,dS,b(e.text),1),k(`td`,fS,b(e.note),1)]))),128))])])])):(x(),I(w(pr),{key:1,tone:`info`,title:`无显著配置差异`},{default:d(()=>[...t[23]||=[o(` 参与对比的任务关键配置一致，指标差异可主要归因于运行时段与负载。 `,-1)]]),_:1}))]),k(`div`,pS,[l(w($),{title:`指标并列`,desc:`每卡归一化指标按任务创建时的卡数快照计算`}),k(`div`,mS,[k(`table`,hS,[k(`thead`,null,[k(`tr`,null,[t[24]||=k(`th`,null,`指标`,-1),(x(!0),m(h,null,C(j.data.tasks,(e,t)=>(x(),m(`th`,{key:e.id},`#`+b(Number(t)+1),1))),128))])]),k(`tbody`,null,[(x(!0),m(h,null,C(j.data.metrics,e=>(x(),m(`tr`,{key:e.key},[k(`td`,gS,b(e.label),1),(x(!0),m(h,null,C(e.values,(e,t)=>(x(),m(`td`,{key:t,class:`num`},b(ee(e)),1))),128))]))),128))])])])]),j.data.server_metrics&&j.data.server_metrics.length?(x(),m(`div`,_S,[k(`details`,eC,[t[26]||=k(`summary`,null,`明细 · 服务端指标（请求后快照）`,-1),k(`div`,tC,[k(`div`,nC,[k(`table`,rC,[k(`thead`,null,[k(`tr`,null,[t[25]||=k(`th`,null,`指标`,-1),(x(!0),m(h,null,C(j.data.tasks,(e,t)=>(x(),m(`th`,{key:e.id},`#`+b(Number(t)+1),1))),128))])]),k(`tbody`,null,[(x(!0),m(h,null,C(j.data.server_metrics,e=>(x(),m(`tr`,{key:e.key},[k(`td`,iC,b(e.label),1),(x(!0),m(h,null,C(e.values,(e,t)=>(x(),m(`td`,{key:t,class:`num`},b(ee(e)),1))),128))]))),128))])])])])])])):p(``,!0)])):p(``,!0)]))}}),{ref:oC,reactive:sC,computed:cC,watch:lC,onMounted:uC,onBeforeUnmount:dC,h:fC}=window.Vue,pC={render:()=>fC(f7,{moduleKey:`dial`})},mC={render:()=>fC(f7,{moduleKey:`stress`})},hC={render:()=>fC(f7,{moduleKey:`monitor`})},gC={alert:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9 16H3z"/><path d="M12 9v5"/><circle cx="12" cy="16.6" r="1" fill="currentColor"/></svg>`,sliders:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>`},_C=[{key:`dashboard`,label:`工作台`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>`},{key:`targets`,label:`模型目标`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1.1" fill="currentColor"/><circle cx="7" cy="17" r="1.1" fill="currentColor"/></svg>`},{key:`chat`,label:`模型体验`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z"/></svg>`},{key:`history`,label:`拨测总览`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 20V10M9 20V4M15 20v-7M21 20V7"/></svg>`},{key:`dial-management`,label:`拨测任务`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 12h4l2.5-6 4 12 2.5-6H20"/></svg>`},{key:`dial-alerts`,label:`拨测告警`,icon:gC.alert},{key:`dial-settings`,label:`拨测设置`,icon:gC.sliders,hidden:!0},{key:`reports`,label:`压测总览`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg>`},{key:`stress`,label:`压测任务`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l4-6 3 3 4-7 3 4 4-6"/><path d="M3 21h18"/></svg>`},{key:`stress-compare`,label:`压测对比`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h7M4 12h7M4 18h7M20 6h-7M20 12h-7M20 18h-7" opacity=".45"/><path d="M12 3v18"/><path d="M7 9l-3 3 3 3M17 9l3 3-3 3"/></svg>`,hidden:!0},{key:`stress-settings`,label:`压测设置`,icon:gC.sliders,hidden:!0},{key:`monitor`,label:`监测总览`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12h4l2-5 3 10 2-5h7"/></svg>`},{key:`monitor-alerts`,label:`监测告警`,icon:gC.alert},{key:`monitor-settings`,label:`监测设置`,icon:gC.sliders,hidden:!0},{key:`operations`,label:`运营报告`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 16v-4M12 16V8M17 16v-6"/></svg>`},{key:`calendar`,label:`时间日历`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`},{key:`settings`,label:`系统设置`,icon:`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 8.5 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 2 2 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 8.5a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 2 2 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.1a2 2 0 0 0 1 1.5 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06-.06A1.7 1.7 0 0 0 19.4 9c.1.36.32.68.6.92.3.24.69.38 1.1.4H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 2 1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 .6 2 2 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.06 1.7z"/></svg>`},{key:`incidents`,label:`告警中心`,icon:gC.alert}],ew=[{title:`总览`,keys:[`dashboard`,`targets`,`chat`]},{title:`拨测`,keys:[`history`,`dial-management`,`dial-alerts`,`dial-settings`]},{title:`压测`,keys:[`reports`,`stress`,`stress-compare`,`stress-settings`]},{title:`监测`,keys:[`monitor`,`monitor-alerts`,`monitor-settings`]},{title:`系统`,keys:[`operations`,`calendar`,`settings`]}],tw={dashboard:[`工作台`,`今日运营待办：待处置告警、监测待关注目标、最近失败拨测与运营状态`],targets:[`模型目标`,`登记与探测 OpenAI 兼容模型服务（vLLM / SGLang / Ollama / OpenAI / DeepSeek 等），管理硬件信息与连接配置`],"dial-management":[`拨测任务`,`管理拨测策略与定时计划，按生效时段自动执行；拨测设置与告警同属拨测模块`],"dial-alerts":[`拨测告警`,`拨测 SLO 告警闭环：确认、处理、关闭、静默与关闭后验证`],"dial-settings":[`拨测设置`,`拨测默认参数、并发上限、SLO 阈值与记录保留`],stress:[`压测任务`,`单任务压测、参数矩阵寻找容量边界与最佳并发`],reports:[`压测总览`,`压测任务总览、历史查询、报告导出与横向对比`],"stress-compare":[`压测对比`,`勾选 2–4 个压测任务，对比指标差异、配置归因与结论，支持复制与导出 CSV`],"stress-settings":[`压测设置`,`压测上限、样本与任务组规则、对比分析阈值、报告保留与任务模板`],monitor:[`监测总览`,`常态健康分、维度依据、采样历史与事件时间线`],"monitor-alerts":[`监测告警`,`监测事件告警闭环：离线、状态异常与 KV/排队阈值告警的处置`],"monitor-settings":[`监测设置`,`监测采样、活跃时段、学习期、健康阈值与数据保留`],incidents:[`告警中心`,`监测告警与拨测告警分栏处置：证据、基线、状态流转与静默验证`],chat:[`模型体验`,`多轮对话与单图输入，逐轮查看延迟与 Token 指标`],history:[`拨测总览`,`拨测 KPI、指标趋势与历史记录查询`],operations:[`运营报告`,`SLA 达成、可用性、容量摘要、模型版本对比与周报月报导出`],calendar:[`时间日历`,`维护节假日与调休，查看工作时段、时段切换与未来 14 天时间标签`],settings:[`系统设置`,`平台共性配置：工作时间、告警通知、备份恢复、数据清理、操作留痕与系统信息`]},nw={dashboard:uo,operations:al,targets:eu,"dial-management":hm,"dial-alerts":_6,"dial-settings":pC,stress:g_,reports:l1,"stress-compare":aC,"stress-settings":mC,monitor:a0,"monitor-alerts":eb,"monitor-settings":hC,incidents:g6,chat:e2,history:m4,calendar:o_,settings:s3};function rw(){let[e,t]=(window.location.hash||`#/dashboard`).replace(/^#\/?/,``).split(`?`),n={};if(t&&new URLSearchParams(t).forEach((e,t)=>{n[t]=e}),e===`dial-management`&&n.tab===`calendar`)return{name:`calendar`,query:{},alias:!0};let r={dial:{name:`dial-management`,query:{tab:`strategies`}}}[e],i=r?r.name:e&&nw[e]?e:`dashboard`;return r&&!n.tab&&Object.assign(n,r.query),{name:i,query:n,alias:!!r}}var iw={components:{ToastStack:on,CommandPalette:si,NotificationCenter:ci,TaskBar:li,GlossaryDrawer:gr},setup(){let e=rw(),t=sC({name:e.name,query:e.query,key:0}),n=!1,r=oC(null),i=oC(null),a=oC(!0),o=oC(null),s=oC(``),c=oC(!1),l=oC([]),u=oC([]),d=null,f=null,p=null,m=null,h=null,g={strategies:`拨测策略`,plans:`拨测计划`,group:`任务组`};function _(){let{name:e,query:r,alias:i}=rw(),a=new URLSearchParams(r||``).toString();i&&window.history.replaceState(null,``,`#/`+e+(a?`?`+a:``)),function(e){if(!e||typeof e.hash!=`string`||!e.hash.startsWith(`#/`))return;let t=q.recent.filter(t=>t.hash!==e.hash);t.unshift({hash:e.hash,route:e.route||``,label:e.label||e.hash,hint:e.hint||``,ts:Date.now()}),q.recent=t.slice(0,ft)}({hash:`#/`+e+(a?`?`+a:``),route:e,label:function(e,t){let n=(tw[e]||tw.dashboard)[0],r=new URLSearchParams(t||``),i=[],a=r.get(`open`),o=r.get(`id`),s=r.get(`focus`),c=r.get(`target`),l=r.get(`event`);if(a&&i.push(`记录 ${String(a).slice(0,8)}`),o&&i.push(`异常 ${String(o).slice(0,12)}`),s){let t=e===`dial-management`?`计划`:e===`targets`?`目标`:`对象`;i.push(`${t} ${String(s).slice(0,12)}`)}c&&i.push(`目标 ${String(c).slice(0,12)}`),l&&i.push(`事件 ${String(l).slice(0,12)}`);let u=r.get(`tab`);return!i.length&&u&&g[u]&&i.push(g[u]),i.length?`${n} · ${i.join(` / `)}`:n}(e,a)}),t.name=e,t.query=r,n?t.key++:n=!0,window.scrollTo({top:0,behavior:`instant`});let o=tw[e]||tw.dashboard;document.title=`${o[0]} · 模型运营组件`}function v(){let e=new Date,t=e=>String(e).padStart(2,`0`);s.value=`${e.getFullYear()}-${t(e.getMonth()+1)}-${t(e.getDate())} ${t(e.getHours())}:${t(e.getMinutes())}:${t(e.getSeconds())}`}async function y(){try{let[e,t,n]=await Promise.all([K.get(`/api/system/time`),K.get(`/api/health`),K.get(`/api/running`).catch(()=>null)]);r.value=e,i.value=t,o.value=n,a.value=!0}catch{a.value=!1}}function b(e,t){let n=t?`?${new URLSearchParams(t).toString()}`:``;window.location.hash=`#/${e}${n}`}function x(){t.key++,y(),oi(),c.value=!1,clearTimeout(m),requestAnimationFrame(()=>{c.value=!0}),m=setTimeout(()=>{c.value=!1},620)}let S=cC(()=>nw[t.name]||uo),C=cC(()=>tw[t.name]||tw.dashboard),w=cC(()=>{let e=ew.find(e=>e.keys.includes(t.name));return e?e.title:ew[0].title}),T=cC(()=>`外观：${nt[q.theme]||`跟随系统`}（点击切换为${{system:`浅色`,light:`深色`,dark:`跟随系统`}[q.theme]||`浅色`}）`),E=cC(()=>{var e;return r.value?`topbar-chip `+((e=r.value.time_slot)===`工作时段`?`work`:e===`节假日`||e===`特殊工作日`?`holiday`:`off`):`topbar-chip`}),D=cC(()=>r.value?`${r.value.next_switch_label||`时段切换`} ${hn(r.value.next_switch_in_sec)}后`:``),O=cC(()=>ew.map(e=>({title:e.title,items:e.keys.map(e=>_C.find(t=>t.key===e)).filter(e=>e&&!e.hidden)}))),k=cC(()=>q.favorites.map(e=>_C.find(t=>t.key===e)).filter(Boolean)),A=cC(()=>!!(o.value&&o.value.stress&&o.value.stress.active)),j=cC(()=>((o.value&&o.value.plans||{}).running||[]).length),M=cC(()=>+!!A.value+j.value),N=cC(()=>!o.value||!o.value.monitor?0:(o.value.monitor.running_targets||[]).length),P=cC(()=>M.value>0||N.value>0),F=cC(()=>A.value?`stress`:j.value>0?`dial-management?tab=plans`:N.value>0?`monitor`:`stress`);lC(P,e=>{document.body.classList.toggle(`has-taskbar`,!!e)},{immediate:!0});let I={finished:`已完成`,stopped:`已停止`,queued:`排队中`,circuit_open:`已熔断`,open:`待处理`,acknowledged:`已确认`,in_progress:`处理中`,resolved:`已解决`,ignored:`已忽略`,false_positive:`误报`};function L(e){return I[e]||_n(e).label}function R(e){return String(e||``).slice(0,8)}function z(e){let t=String(e.created_at||``).replace(`T`,` `).slice(5,16);return{id:`rec:dial:${e.id}`,group:`拨测记录`,label:`${e.target_name||`拨测记录`}${t?` · `+t:``}`,keywords:`${e.id} ${e.model_name||``} ${e.status||``}`,hint:`${L(e.status)} · #${R(e.id)}`,icon:_C.find(e=>e.key===`history`).icon,run:()=>b(`history`,{open:e.id})}}function B(e){let t=String(e.created_at||e.started_at||``).replace(`T`,` `).slice(5,16);return{id:`rec:task:${e.id}`,group:`压测任务`,label:`${e.name||`压测任务`}${t?` · `+t:``}`,keywords:`${e.id} ${e.target_name||``} ${e.status||``}`,hint:`${L(e.status)} · #${R(e.id)}`,icon:_C.find(e=>e.key===`stress`).icon,run:()=>b(`reports`,{open:e.id})}}function V(e){let t=e.target_name?` · ${e.target_name}`:``,n=e.source===`dial`?`dial-alerts`:`monitor-alerts`;return{id:`rec:incident:${e.id}`,group:`异常记录`,label:`${e.title||`异常记录`}${t}`,keywords:`${e.id} ${e.summary||``} ${e.kind||``} ${e.status||``}`,hint:`${L(e.status)} · #${R(e.id)}`,icon:_C.find(e=>e.key===n).icon,run:()=>b(n,{id:e.id})}}async function H(){try{let[e,t]=await Promise.all([K.get(`/api/targets`).catch(()=>[]),K.get(`/api/plans`).catch(()=>[])]);l.value=Array.isArray(e)?e:e.items||[],u.value=Array.isArray(t)?t:t.items||[]}catch{}}function ee(){q.cmdkOpen=!0,H()}let te=cC(()=>{let e=[];return q.recent.slice(0,5).forEach(t=>{let n=_C.find(e=>e.key===t.route)||_C[0];e.push({id:`recent:${t.hash}`,group:`最近访问`,label:t.label||t.hash,keywords:`最近访问 刚才看过`,hint:function(e){let t=Date.now()-Number(e);if(!Number.isFinite(t)||t<0)return``;let n=Math.floor(t/6e4);if(n<1)return`刚刚`;if(n<60)return`${n} 分钟前`;let r=Math.floor(n/60);return r<24?`${r} 小时前`:`${Math.floor(r/24)} 天前`}(t.ts),icon:n.icon,recentOnly:!0,run:()=>{window.location.hash===t.hash?x():window.location.hash=t.hash}})}),_C.forEach(t=>{e.push({id:`nav:${t.key}`,group:`页面`,label:`打开 ${t.label}`,keywords:`${t.label} ${t.key}`,icon:t.icon,hint:tw[t.key][0],run:()=>b(t.key)})}),e.push({id:`act:dial`,group:`操作`,label:`发起一次单轮拨测`,keywords:`拨测 测试 探测`,hint:`拨测策略`,run:()=>b(`dial-management`,{tab:`strategies`})},{id:`act:plan`,group:`操作`,label:`新建拨测计划`,keywords:`拨测 计划 调度 定时`,hint:`拨测计划`,run:()=>b(`dial-management`,{tab:`plans`})},{id:`act:stress`,group:`操作`,label:`新建压测任务`,keywords:`压测 并发 容量`,hint:`压测与任务组`,run:()=>b(`stress`)},{id:`act:group`,group:`操作`,label:`新建任务组（参数矩阵）`,keywords:`任务组 矩阵 最佳并发`,hint:`压测与任务组`,run:()=>b(`stress`,{tab:`group`})},{id:`act:monitor`,group:`操作`,label:`查看健康监测与异常事件`,keywords:`健康 监测 异常 事件`,hint:`健康监测`,run:()=>b(`monitor`)},{id:`act:dial-alerts`,group:`操作`,label:`查看拨测告警`,keywords:`拨测 告警 SLO 确认 静默 异常 处置 待处理`,hint:`拨测告警`,run:()=>b(`dial-alerts`)},{id:`act:monitor-alerts`,group:`操作`,label:`查看监测告警`,keywords:`监测 告警 离线 阈值 确认 静默 异常 处置 待处理`,hint:`监测告警`,run:()=>b(`monitor-alerts`)},{id:`act:reports`,group:`操作`,label:`打开压测总览与报告`,keywords:`报告 导出 压测`,hint:`压测总览`,run:()=>b(`reports`)},{id:`act:compare`,group:`操作`,label:`压测对比分析`,keywords:`对比 分析 归因 配置差异 压测`,hint:`压测对比`,run:()=>b(`stress-compare`)},{id:`act:operations`,group:`操作`,label:`打开运营报告`,keywords:`运营 报告 SLA 可用性 容量 周报`,hint:`运营报告`,run:()=>b(`operations`)},{id:`act:refresh`,group:`操作`,label:`刷新当前页面与状态`,keywords:`刷新 reload`,hint:`F5 亦可`,run:()=>x()},{id:`act:help`,group:`操作`,label:`打开术语与口径速查`,keywords:`术语 口径 帮助 说明`,hint:`帮助`,run:()=>{q.helpOpen=!0}},{id:`act:theme`,group:`操作`,label:`切换外观主题（当前：${nt[q.theme]||`跟随系统`}）`,keywords:`外观 主题 暗黑 深色 浅色 跟随系统 dark light theme`,hint:`切换`,run:()=>ot()}),l.value.slice(0,20).forEach(t=>{e.push({id:`target:${t.id}`,group:`模型目标`,label:t.name||t.id,keywords:`${t.model||``} ${t.base_url||``}`,hint:t.model||``,icon:_C[1].icon,run:()=>b(`targets`,{focus:t.id})})}),u.value.slice(0,20).forEach(t=>{e.push({id:`plan:${t.id}`,group:`拨测计划`,label:t.name||t.id,keywords:t.name||``,hint:t.enabled===!1?`已暂停`:`计划`,icon:_C.find(e=>e.key===`dial-management`).icon,run:()=>b(`dial-management`,{tab:`plans`,focus:t.id})})}),e});function ne(e){(e.ctrlKey||e.metaKey)&&(e.key===`k`||e.key===`K`)&&(e.preventDefault(),q.cmdkOpen?q.cmdkOpen=!1:ee())}function re(){let e=document.getElementById(`main-content`);e&&e.querySelectorAll(`.table-wrap:not([tabindex])`).forEach(e=>{e.setAttribute(`tabindex`,`0`),e.setAttribute(`role`,`region`),e.setAttribute(`aria-label`,`数据表格，可横向滚动`)})}return uC(()=>{window.location.hash||window.history.replaceState(null,``,`#/dashboard`),_(),v(),d=setInterval(v,1e3),y(),oi(),f=setInterval(y,3e4),p=setInterval(oi,3e4),re(),h=new MutationObserver(()=>re());let e=document.getElementById(`main-content`);e&&h.observe(e,{childList:!0,subtree:!0}),window.addEventListener(`hashchange`,_),window.addEventListener(`keydown`,ne)}),dC(()=>{clearInterval(d),clearInterval(f),clearInterval(p),clearTimeout(m),h&&h.disconnect(),window.removeEventListener(`hashchange`,_),window.removeEventListener(`keydown`,ne)}),{navGroups:O,favItems:k,route:t,timeInfo:r,health:i,healthy:a,clock:s,refreshing:c,currentView:S,meta:C,currentGroup:w,slotChipClass:E,nextSwitchText:D,running:o,runningCount:M,monitorCount:N,runningHash:F,isNavRunning:function(e){return e.key===`stress`?A.value:e.key===`dial-management`&&j.value>0},go:b,refreshView:x,themeTitle:T,cycleTheme:ot,store:q,isFavorite:ut,toggleFavorite:dt,openPalette:ee,paletteItems:te,searchRecords:async function(e){let t=String(e||``).trim();if(t.length<2)return[];let n=t.toLowerCase(),r=/^[0-9a-f]{8,32}$/i.test(t),i=[];r?(i.push(K.get(`/api/dials/${t}`).then(e=>e&&e.id?[z(e)]:[]).catch(()=>[])),i.push(K.get(`/api/stress/tasks/${t}`).then(e=>e&&e.id?[B(e)]:[]).catch(()=>[])),i.push(K.get(`/api/incidents/${t}`).then(e=>e&&e.id?[V(e)]:[]).catch(()=>[]))):(i.push(K.get(`/api/dials?keyword=${encodeURIComponent(t)}&limit=6&view=summary`).then(e=>(e&&e.items||[]).map(z)).catch(()=>[])),i.push(K.get(`/api/stress/tasks?keyword=${encodeURIComponent(t)}&limit=6`).then(e=>(Array.isArray(e)?e:e&&e.items||[]).map(B)).catch(()=>[])),i.push(K.get(`/api/incidents?limit=100`).then(e=>(e&&e.items||[]).filter(e=>`${e.id} ${e.title||``} ${e.summary||``} ${e.target_name||``} ${e.kind||``}`.toLowerCase().includes(n)).slice(0,6).map(V)).catch(()=>[])));let a=await Promise.all(i),o=[],s=new Set;return a.forEach(e=>e.forEach(e=>{s.has(e.id)||(s.add(e.id),o.push(e))})),o},runPaletteItem:function(e){q.cmdkOpen=!1,e&&typeof e.run==`function`&&e.run()},skipToContent:function(){let e=document.getElementById(`main-content`);e&&e.focus()}}},template:`
  <a class="skip-link" href="#main-content" @click.prevent="skipToContent">跳到主要内容</a>
  <div class="app-shell">
    <aside class="sidebar" :class="{ collapsed: store.sidebarCollapsed }">
      <div class="brand">
        <div class="brand-logo">
          <svg viewBox="0 0 24 24" fill="none"><path d="M4 17 L9 10 L13 13 L20 5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="4" cy="17" r="1.8" fill="#a7f3d0"/></svg>
        </div>
        <div>
          <div class="brand-title">模型运营组件</div>
          <div class="brand-sub">LLM OPS WORKBENCH</div>
        </div>
      </div>
      <button class="sidebar-toggle" @click="store.sidebarCollapsed = !store.sidebarCollapsed"
              :title="store.sidebarCollapsed ? '展开侧栏' : '收起侧栏'" aria-label="收起或展开侧栏">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      </button>

      <template v-if="favItems.length">
        <div class="nav-group-title nav-fav-title">收藏</div>
        <nav class="nav">
          <div v-for="n in favItems" :key="'fav-' + n.key" class="nav-item fav" :class="{ active: route.name === n.key, running: isNavRunning(n) }"
               :title="n.label" role="button" tabindex="0" @click="go(n.key)" @keydown.enter="go(n.key)" @keydown.space.prevent="go(n.key)">
            <span v-html="n.icon"></span>
            <span class="nav-label">{{ n.label }}</span>
            <span class="nav-star" title="取消收藏" @click.stop="toggleFavorite(n.key)">★</span>
            <span class="nav-dot"></span>
          </div>
        </nav>
      </template>

      <template v-for="(g, gi) in navGroups" :key="g.title">
        <div class="nav-group-title" :class="{ 'nav-group-title-gap': gi > 0 || favItems.length }">{{ g.title }}</div>
        <nav class="nav">
          <div v-for="n in g.items" :key="n.key" class="nav-item" :class="{ active: route.name === n.key, running: isNavRunning(n), fav: isFavorite(n.key) }"
               :title="n.label" role="button" tabindex="0" :aria-current="route.name === n.key ? 'page' : null"
               @click="go(n.key)" @keydown.enter="go(n.key)" @keydown.space.prevent="go(n.key)">
            <span v-html="n.icon"></span>
            <span class="nav-label">{{ n.label }}</span>
            <span class="nav-star" :title="isFavorite(n.key) ? '取消收藏' : '收藏到顶部'" @click.stop="toggleFavorite(n.key)">{{ isFavorite(n.key) ? '★' : '☆' }}</span>
            <span class="nav-dot"></span>
          </div>
        </nav>
      </template>
      <div class="sidebar-footer">
        <div class="sidebar-pill" role="button" tabindex="0" title="查看健康监测中心"
             @click="go('monitor')" @keydown.enter="go('monitor')" @keydown.space.prevent="go('monitor')">
          <span class="pulse-dot"></span>
          <span>{{ healthy ? '本机服务运行中' : '服务连接异常' }}</span>
        </div>
        <div class="sidebar-meta">
          <div class="mono">{{ clock }}</div>
          <div>仅监听 127.0.0.1 · 离线运行</div>
          <div>版本 {{ health ? health.version : '0.2.0' }} · 数据本地保存</div>
        </div>
      </div>
    </aside>

    <div class="main-wrap">
      <header class="topbar">
        <div class="topbar-heading">
          <div class="topbar-eyebrow">{{ currentGroup }}</div>
        </div>
        <div class="topbar-spacer"></div>
        <div class="topbar-actions">
          <button class="icon-btn mobile-search" @click="openPalette" title="命令面板" aria-label="打开命令面板">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          </button>
          <div class="topbar-search" role="button" tabindex="0" title="命令面板（Ctrl + K）"
                @click="openPalette" @keydown.enter="openPalette" @keydown.space.prevent="openPalette">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
            <span class="grow">搜索页面、目标、记录…</span>
            <span class="kbd">Ctrl K</span>
          </div>
          <div v-if="!healthy" class="topbar-chip offline" title="无法连接本机平台服务，请确认平台进程仍在运行">
            <span class="pulse-dot"></span>
            <span>服务连接中断</span>
          </div>
          <div v-if="runningCount || monitorCount" class="topbar-chip interactive" style="cursor:pointer" title="查看运行中任务与监测" @click="go(runningHash)">
            <span class="pulse-dot"></span>
            <span v-if="runningCount">运行中 {{ runningCount }}</span>
            <span v-if="runningCount && monitorCount"> · </span>
            <span v-if="monitorCount">监测 {{ monitorCount }}</span>
          </div>
          <div :class="slotChipClass" v-if="timeInfo" :title="'下一次时段切换：' + nextSwitchText">
            <span class="pulse-dot" v-if="timeInfo.time_slot === '工作时段'"></span>
            <span>{{ timeInfo.time_slot }}</span>
            <span class="small">{{ nextSwitchText }}</span>
          </div>
          <span class="topbar-divider"></span>
          <NotificationCenter :go="go" />
          <button class="icon-btn theme-toggle" @click="cycleTheme" :title="themeTitle" :aria-label="themeTitle" :data-theme-mode="store.theme">
            <svg v-if="store.theme === 'dark'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>
            <svg v-else-if="store.theme === 'light'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/></svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M7 10a5 5 0 0 1 10 0"/></svg>
          </button>
          <button class="icon-btn" @click="store.helpOpen = true" title="术语与口径速查" aria-label="术语与口径速查">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7"/><path d="M12 17h.01"/></svg>
          </button>
        </div>
      </header>
      <main id="main-content" class="content" tabindex="-1">
        <component :is="currentView" :key="route.name + '-' + route.key" :query="route.query" />
      </main>
    </div>

    <TaskBar :running="running" :go="go" />
    <CommandPalette v-if="store.cmdkOpen" :items="paletteItems" :search-records="searchRecords" @run="runPaletteItem" @close="store.cmdkOpen = false" />
    <GlossaryDrawer :open="store.helpOpen" @close="store.helpOpen = false" />
    <ToastStack />
  </div>`},aw={hidden:``},ow=f({__name:`NaiveBridge`,setup(e){return function(e){he=e}(ne()),(e,t)=>(x(),m(`span`,aw))}});e(f({__name:`App`,setup(e){let t=L(()=>q.themeEffective===`dark`),n={common:{primaryColor:`#2f6fed`,primaryColorHover:`#4a82f5`,primaryColorPressed:`#245bcc`,borderRadius:`8px`}};return(e,r)=>(x(),I(w(H),{theme:t.value?w(re):null,"theme-overrides":n,locale:w(U),"date-locale":w(y)},{default:d(()=>[l(w(A),null,{default:d(()=>[l(ow),l(w(V),null,{default:d(()=>[l(w(R),null,{default:d(()=>[l(w(iw))]),_:1})]),_:1})]),_:1})]),_:1},8,[`theme`,`locale`,`date-locale`]))}})).mount(`#app`);