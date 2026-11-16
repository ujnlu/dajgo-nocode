import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { templateFile, tsxRuntimeTypeScript} from './paths.mjs';

const ts = tsxRuntimeTypeScript();
const runtime = ts ? {} : { skip: 'Sensitive UI runtime NOT VERIFIED: set NOCODE_TSX_RUNTIME.' };
const securityFile = await templateFile('client/src/business/sensitive-operation-security.tsx');
const recordsFile = await templateFile('client/src/business/records.ts');
const inputFile = await templateFile('client/src/business/transition-input.tsx');
const machines = [
  {entity:'Parcel',field:'category',transitions:[]},
  {entity:'Parcel',field:'phase',transitions:[{from:['open'],to:'done'}, {from:['done'],to:'void',reauth:{kind:'password'}}]},
  {entity:'Parcel',field:'approval',transitions:[{from:['pending'],to:'approved',reauth:{kind:'password'}}]},
];
const contract = {locale:'tr',entities:[],stateMachines:machines,actions:[
  {entity:'Parcel',id:'cancel',stateEffects:[{field:'phase',to:'void'}]},
  {entity:'Parcel',id:'explicit',reauth:{kind:'password'}},
  {entity:'Parcel',id:'plain',stateEffects:[{field:'phase',to:'done'}]},
]};
function runner() {
  const slots=[]; let cursor=0, effects=[], dirty=false;
  const react={
    createContext: value=>({value,Provider:'Provider'}), useContext:c=>c.value,
    useState(initial){const i=cursor++; if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial; return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;dirty=true;}];},
    useRef(initial){const i=cursor++;return slots[i]??={current:initial};},
    useCallback(fn){return fn;},useMemo(fn){return fn();},
    useEffect(fn,deps){const i=cursor++;if(!slots[i]||deps.some((v,j)=>v!==slots[i].deps[j]))effects.push(()=>{slots[i]?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
  };
  return {react,render(fn){let result;do{dirty=false;cursor=0;result=fn();const queue=effects;effects=[];queue.forEach(fn=>fn());}while(dirty);return result;},unmount(){slots.forEach(s=>s?.cleanup?.());}};
}
// 三处 `load()` 各自列一份 UI 桩会各自漂移 —— 抽成一处。
function uiStubs(){
  const out={};
  for(const [mod,names] of Object.entries({button:['Button'],input:['Input'],textarea:['Textarea'],label:['Label'],dialog:['Dialog','DialogContent','DialogHeader','DialogTitle','DialogDescription']}))
    out['@/components/ui/'+mod]=Object.fromEntries(names.map(n=>[n,n]));
  return out;
}
function load(file, externals) {
  assert.ok(existsSync(file),'Generic sensitive-operation confirmation is missing');
  const output=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};
    // 未知模块直接抛。原先是 `externals[name]??{}`,于是 `CONTRACT` 从 `@/contract` 搬到
  // `./localized-contract` 之后,这里拿到空对象、报 `reading 'locale'` —— 一条看起来指向
  // 产品的错,真相是桩表落后了。静默兜底把「桩表漂移」翻译成「产品有 bug」。
  const require_=name=>{
    if(!Object.hasOwn(externals,name))throw new Error(`桩表缺少 ${name} —— 被测文件新增或改名了一个导入,补进 externals`);
    return externals[name];
  };
  vm.runInNewContext(`(function(require,module,exports){${output}\n})`,{console,crypto:globalThis.crypto,Error,Promise,AbortController,setTimeout,clearTimeout,setInterval,clearInterval})(require_,module,module.exports);
  return module.exports;
}
function harness(locale='tr', inputMode=false) {
  const r=runner(), jsx=(type,props)=>({type,props:props??{}});
  const externals={react:r.react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'./localized-contract':{CONTRACT:{...contract,locale}},'./types':{}};
  Object.assign(externals,uiStubs());
  const mod=load(inputMode?inputFile:securityFile,externals);
  const h={mod,props:{accountKey:'0:member:a',allowed:true},generation:0};
  h.props.getSessionGeneration=()=>h.generation;
  h.render=()=>r.render(()=>(inputMode?mod.TransitionInputProvider:mod.SensitiveOperationSecurity)({...h.props,children:null}));
  h.nodes=(pred,tree=h.render())=>!tree||typeof tree!=='object'?[]:Array.isArray(tree)?tree.flatMap(n=>h.nodes(pred,n)):tree.type==='Dialog'&&!tree.props.open?[]:[...(pred(tree)?[tree]:[]),...h.nodes(pred,tree.props.children??null)];
  h.one=pred=>{const found=h.nodes(pred);assert.equal(found.length,1);return found[0];};
  h.api=()=>h.one(n=>n.type==='Provider').props.value;
  h.fill=value=>h.one(n=>n.type==='Input').props.onChange({target:{value}});
  h.submit=()=>h.one(n=>n.type==='form').props.onSubmit({preventDefault(){}});
  h.cancel=()=>h.one(n=>n.type==='Dialog').props.onOpenChange(false);
  h.unmount=()=>r.unmount();
  return h;
}
test('target-conservative metadata covers auxiliary machines and action state effects',runtime,()=>{
  const h=harness();
  assert.equal(h.mod.transitionNeedsPassword(contract,'Parcel','void'),true);
  assert.equal(h.mod.transitionNeedsPassword(contract,'Parcel','approved'),true);
  assert.equal(h.mod.transitionNeedsPassword(contract,'Parcel','done'),false);
  assert.equal(h.mod.transitionNeedsPassword(contract,'Other','void'),false);
  for(const id of ['cancel','explicit'])assert.equal(h.mod.actionNeedsPassword(contract,'Parcel',id),true);
  assert.equal(h.mod.actionNeedsPassword(contract,'Parcel','plain'),false);
});
test('cancel, unsupported account and unmount end confirmation without transport',runtime,async()=>{
  for(const close of ['cancel','unmount','account','logout']){
    const h=harness();let calls=0;const result=h.api().execute(async()=>{calls++;}).catch(e=>e);
    h.fill(' secret ');
    if(close==='cancel')h.cancel();else if(close==='unmount')h.unmount();else {h.props.accountKey='1:member:b';h.generation++;if(close==='logout')h.props.allowed=false;h.render();}
    assert.ok(await result instanceof Error);assert.equal(calls,0);
  }
  const h=harness();h.props.allowed=false;await assert.rejects(h.api().execute(async()=>assert.fail('must not submit')));
});
test('length validation, no trimming, double submit guard and immediate secret cleanup',runtime,async()=>{
  const h=harness();let calls=0,resolve;
  const result=h.api().execute(password=>{calls++;assert.equal(password,' x ');return new Promise(r=>resolve=r);});
  for(const password of ['', 'x'.repeat(201)]){h.fill(password);await h.submit();assert.equal(calls,0);}
  h.fill(' x ');const handler=h.one(n=>n.type==='form').props.onSubmit;
  const first=handler({preventDefault(){}});await handler({preventDefault(){}});assert.equal(calls,1);
  assert.equal(h.one(n=>n.type==='Input').props.value,'');
  resolve({ok:true});await first;assert.deepEqual(await result,{ok:true});
});
test('wrong password exposes only safe failure and a fresh confirmation can succeed',runtime,async()=>{
  const h=harness();const result=h.api().execute(async()=>{throw {message:'secret-sentinel',data:{code:'FORBIDDEN'}};}).catch(e=>e);
  h.fill('secret-sentinel');await h.submit();const error=await result;assert.ok(error instanceof Error);assert.ok(!JSON.stringify(error).includes('secret-sentinel'));
  const retry=h.api().execute(async()=>({ok:true}));h.fill('right');await h.submit();assert.deepEqual(await retry,{ok:true});
});
test('synchronous transport error clears the secret and permits retry',runtime,async()=>{
  const h=harness();const result=h.api().execute(()=>{throw new Error('private-secret');}).catch(e=>e);
  h.fill('private-secret');await h.submit();assert.ok(!(await result).message.includes('private-secret'));
  const next=h.api().execute(async()=>({ok:true}));assert.equal(h.one(n=>n.type==='Input').props.value,'');h.fill('a');await h.submit();assert.deepEqual(await next,{ok:true});
});
test('same-role new identity ignores an old server outcome and clears confirmation',runtime,async()=>{
  const h=harness();let resolve;const old=h.api().execute(()=>new Promise(r=>resolve=r)).catch(e=>e);h.fill('old');const submit=h.submit();
  h.generation++;h.props.accountKey='1:member:b';h.render();assert.ok(await old instanceof Error);
  const next=h.api().execute(async()=>({account:'b'}));h.fill('new');resolve({account:'a'});await submit;
  assert.equal(h.one(n=>n.type==='Input').props.value,'new');await h.submit();assert.deepEqual(await next,{account:'b'});
});
test('generation changes synchronously fail closed before React rerenders',runtime,async()=>{
  const h=harness();const result=h.api().execute(async()=>assert.fail('stale session must not send')).catch(e=>e);h.fill('secret');h.generation++;await h.submit();assert.ok(await result instanceof Error);
});
test('all supported locales have distinct localized titles',runtime,()=>{
  const titles=new Set();for(const locale of ['en','zh','tr','ar','de','es','fr','it','pt','ja','ko','ru']){const h=harness(locale);h.api().execute(async()=>{}).catch(()=>{});titles.add(h.one(n=>n.type==='DialogTitle').props.children);h.cancel();}assert.equal(titles.size,12);
});
function hookHarness(kind, policy=contract, entity='Parcel') {
  const r=runner(),h={direct:[],cached:[],invalidations:0,receipts:[],fingerprints:[],confirmations:0,generation:0};
  let password=' sensitive sentinel ';
  const transport=input=>{h.direct.push(input);return h.delayed?new Promise((resolve,reject)=>{h.resolve=resolve;h.reject=reject;}):h.failure?Promise.reject(h.failure):Promise.resolve({id:'p',version:2});};
  const mutation={isPending:false,error:null,reset(){},mutateAsync:async input=>{h.cached.push(input);return {id:'p',version:2};}};
  const confirmation={execute:async (work,options)=>{h.confirmations++;if(h.provider)return h.provider.api().execute(work,options);if(h.cancel)throw new Error('cancelled');return work(password);},getSessionGeneration:()=>h.generation};
  const security=load(securityFile,{react:{...r.react,useContext:()=>confirmation},'react/jsx-runtime':{jsx:(type,props)=>({type,props:props??{}}),jsxs:(type,props)=>({type,props:props??{}}),Fragment:'Fragment'},'./types':{},'./localized-contract':{CONTRACT:contract},...uiStubs()});
  const collector={collect:(fields,signal)=>h.inputProvider.api().collect(fields,signal),getSessionGeneration:()=>h.generation};
  const input=load(inputFile,{react:{...r.react,useContext:()=>collector},'react/jsx-runtime':{jsx:(type,props)=>({type,props:props??{}}),jsxs:(type,props)=>({type,props:props??{}}),Fragment:'Fragment'},'./types':{},'./localized-contract':{CONTRACT:policy},...uiStubs()});
  // 失效的 procedure 名单用 Proxy 而不是一张写死的表：`records.ts` 每多失效一个查询，
  // 写死的表就会在**测试结束之后**抛 `reading 'invalidate'`，变成一条 uncaughtException ——
  // 子测试全绿、文件级红，最难读的一种失败。这里对任何名字都成立，计数照旧。
  const externals={react:r.react,'./localized-contract':{CONTRACT:policy},'./sensitive-operation-security':security,
    // `records.ts` 逐条列全 —— 缺一个就抛，不再退化成一个空对象。
    './types':{},'./update-scope':{narrowUpdatePayload:v=>v,updatableFieldsOf:()=>true},
    './available-commands':{availableTransitions:()=>[],availableActions:()=>[]},
    './initial-password':{initialPasswordFor:()=>null},
    './relation-display':{relationDisplayValue:v=>v},
    './relation-graph':{relationTargetsOf:()=>[],relationFieldsOf:()=>[]},
    './transition-input':input,'./actor':{usePermissions:()=>({canRead:true,readableFields:true,updatableFields:true})},
    './operation-idempotency':{businessOperationKeys:{for:fp=>{h.fingerprints.push(fp);return 'stable-key';},settle(){}},definitiveOperationFailure:()=>true},
    './declared-state':{transitionReceiptFor:()=>({title:'receipt'})},'./transition-receipt':{publishTransitionReceipt:(...args)=>h.receipts.push(args)},
    '@/lib/trpc':{trpc:{useUtils:()=>({client:{manusDomain:{transition:{mutate:transport},action:{mutate:transport}}},manusDomain:new Proxy({},{get:(_,n)=>({invalidate:async()=>{h.invalidations++;if(n==='history'&&h.historyRefresh)return h.historyRefresh();}})})}),manusDomain:{transition:{useMutation:options=>({...mutation,mutateAsync:async input=>{const result=await mutation.mutateAsync(input);await options.onSuccess();return result;}})},action:{useMutation:options=>({...mutation,mutateAsync:async input=>{const result=await mutation.mutateAsync(input);await options.onSuccess();return result;}})}}}},
  };
  const mod=load(recordsFile,externals);h.render=()=>r.render(()=>kind==='transition'?mod.useTransitionRecord(entity):mod.useRunAction(entity));h.unmount=()=>r.unmount();
  h.invoke=(target)=>kind==='transition'?h.render().transition({id:'p',version:1},target,{note:'business'}):h.render().run({id:'p',version:1},target);
  return h;
}
// 一次成功的变更同步失效 8 个查询命名空间:`list` `get` `query` `history`(原有四个),
// 加上 `report` `document` `activity` `trash` —— 后四个是 `94544cc0`「同页两套数对不上」
// 补的:报表数和列表数在同一页各刷各的,于是同一个业务对象在两处显示不同的数。
// 八个是八个**不同**的命名空间,不是同一个键被打了八次。第 233 行的 `outbox` 走 1500ms
// 延时,所以同步断言里数到的是 8 而不是 9。
//
// 这个数字曾经是 4,而 `94544cc0` 改了行为却没改它 —— 两天没人看见,因为这个文件门在
// `NOCODE_TSX_RUNTIME` 上,仓库形态下整片 skip。改期望值去迁就行为通常是个陷阱,这次
// 不是:四个新键逐个对得上那次提交要修的症状,且互不重复。
test('real hooks route sensitive operations through direct transport and preserve result/invalidation/receipt',runtime,async()=>{
  for(const [kind,target] of [['transition','void'],['transition','approved'],['action','cancel'],['action','explicit']]){
    const h=hookHarness(kind);await h.invoke(target);assert.equal(h.confirmations,1);assert.equal(h.cached.length,0);assert.equal(h.direct.length,1);assert.equal(h.direct[0].reauth.password,' sensitive sentinel ');assert.equal(h.direct[0].idempotencyKey,'stable-key');assert.equal(h.invalidations,8);assert.equal(h.receipts.length,kind==='transition'?1:0);assert.ok(!JSON.stringify(h.fingerprints).includes('sentinel'));
  }
});
test('ordinary and sensitive hooks await history before returning or publishing receipts',runtime,async()=>{
  for(const [kind,target] of [['transition','done'],['transition','void'],['action','plain'],['action','explicit']]){
    const h=hookHarness(kind);let resolveHistory,finished=false;
    h.historyRefresh=()=>new Promise(resolve=>{resolveHistory=resolve;});
    const pending=h.invoke(target).then(result=>{finished=true;return result;});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.invalidations,8);assert.equal(finished,false);assert.equal(h.receipts.length,0);
    resolveHistory();assert.equal((await pending).version,2);assert.equal(finished,true);
    assert.equal(h.receipts.length,kind==='transition'?1:0);
  }
});
// This exercises rejection of the invalidate promise, not React Query's default
// refetch-error policy (which can resolve invalidation despite a failed network read).
test('history invalidation promise rejection rejects ordinary and sensitive hooks without a success receipt',runtime,async()=>{
  for(const [kind,target] of [['transition','done'],['transition','void'],['action','plain'],['action','explicit']]){
    const h=hookHarness(kind);h.historyRefresh=async()=>{throw new Error('history unavailable');};
    await assert.rejects(h.invoke(target));assert.equal(h.receipts.length,0);assert.equal(h.invalidations,8);
  }
});
test('ordinary hooks remain on existing mutations, and cancelled sensitive hooks never submit',runtime,async()=>{
  for(const [kind,plain,sensitive] of [['transition','done','void'],['action','plain','explicit']]){
    const h=hookHarness(kind);await h.invoke(plain);assert.equal(h.confirmations,0);assert.equal(h.cached.length,1);
    h.cancel=true;await assert.rejects(h.invoke(sensitive));assert.equal(h.direct.length,0);assert.equal(h.render().isPending,false);
  }
});
test('sensitive hook failure is safe, reset clears error, and pending rejects duplicate callers',runtime,async()=>{
  const h=hookHarness('transition');h.delayed=true;const pending=h.invoke('void');
  assert.equal(h.render().isPending,true);await assert.rejects(h.invoke('void'));assert.equal(h.direct.length,1);
  h.reject({message:' sensitive sentinel ',data:{code:'FORBIDDEN'}});await assert.rejects(pending);
  assert.equal(h.render().isPending,false);assert.ok(!h.render().error.message.includes('sentinel'));
  h.render().reset();assert.equal(h.render().error,null);
});
test('old hook response cannot invalidate or publish a receipt for a new identity',runtime,async()=>{
  const h=hookHarness('transition');h.delayed=true;const pending=h.invoke('void');h.generation++;h.render();
  h.resolve({id:'p',version:2});await assert.rejects(pending);assert.equal(h.invalidations,0);assert.equal(h.receipts.length,0);assert.equal(h.render().isPending,false);
});
test('unmounting the originating hook cancels the shared dialog before transport',runtime,async()=>{
  const h=hookHarness('transition');h.provider=harness();const result=h.invoke('void').catch(e=>e);
  h.provider.fill('secret');h.unmount();
  assert.equal(h.provider.nodes(n=>n.type==='Input').length,0);
  assert.ok(await result instanceof Error);assert.equal(h.direct.length,0);
});
test('shared confirmation identifies the action and record being submitted',runtime,async()=>{
  const h=hookHarness('action');h.provider=harness();const result=h.invoke('explicit').catch(e=>e);
  const context=h.provider.one(n=>n.props['data-sensitive-operation-target']===true).props.children;
  assert.match(context,/Parcel/u);assert.match(context,/explicit/u);assert.match(context,/p/u);
  h.provider.cancel();await result;
});
test('a stale hook callback cannot open a confirmation for the newer session',runtime,async()=>{
  const h=hookHarness('transition');const old=h.render().transition;h.generation++;
  await assert.rejects(old({id:'p',version:1},'void'));assert.equal(h.confirmations,0);
});
test('required transition inputs follow the server origin/target order, preserve zero and false, and deny private fields',runtime,()=>{
  const mod=load(inputFile,{react:runner().react,'react/jsx-runtime':{jsx:(type,props)=>({type,props:props??{}}),jsxs:(type,props)=>({type,props:props??{}}),Fragment:'Fragment'},'./types':{},'./localized-contract':{CONTRACT:contract},...uiStubs()});
  const fields=[{name:'reason',label:'Reason',type:'longText'},{name:'count',label:'Count',type:'number'},{name:'flag',label:'Flag',type:'boolean'}];
  const policy={entities:[{name:'Parcel',fields}],stateMachines:[
    {entity:'Parcel',field:'phase',transitions:[{from:['closed'],to:'void',requireFields:['reason','count','flag']}]},
    {entity:'Parcel',field:'approval',transitions:[{from:['pending'],to:'void',requireFields:['unreachable']}]},
  ]};
  const permission={canRead:true,readableFields:true,updatableFields:true};
  const plan=mod.requiredTransitionInputs(policy,'Parcel',{phase:'closed',approval:'pending',count:0,flag:false},'void',{},permission);
  assert.deepEqual(JSON.parse(JSON.stringify(plan)).map(f=>f.name),['reason']);
  assert.equal(mod.requiredTransitionInputs(policy,'Parcel',{phase:'closed',reason:'existing',count:0,flag:false},'void',{},permission).length,0);
  assert.equal(mod.requiredTransitionInputs(policy,'Parcel',{phase:'closed',count:0,flag:false},'void',{reason:'provided'},permission).length,0);
  for(const change of [{readableFields:[]},{updatableFields:[]},{secretFields:['reason']},{boundRelationFields:['reason']}])
    assert.throws(()=>mod.requiredTransitionInputs(policy,'Parcel',{phase:'closed',count:0,flag:false},'void',{}, {...permission,...change}),e=>!e.message.includes('reason'));
  assert.throws(()=>mod.requiredTransitionInputs(policy,'Parcel',{phase:'closed',count:0,flag:false},'void',{reason:'forged'}, {...permission,updatableFields:[]}),e=>!e.message.includes('reason'));
});
test('real transition hook collects labeled typed inputs once and sends only one atomic transition',runtime,async()=>{
  for(const [entity,reason] of [['Parcel','reason'],['Invoice','explanation']]) {
    const policy={...contract,entities:[{name:entity,fields:[{name:reason,label:'Business explanation',type:'longText'},{name:'count',label:'Count',type:'number'},{name:'flag',label:'Flag',type:'boolean'}]}],stateMachines:[{entity,field:'phase',transitions:[{from:['closed'],to:'void',requireFields:[reason,'count','flag']}]}]};
    const h=hookHarness('transition',policy,entity);h.inputProvider=harness('tr',true);
    const record={id:'p',version:1,phase:'closed'};
    const pending=h.render().transition(record,'void');
    assert.equal(h.direct.length+h.cached.length,0);assert.equal(h.render().isPending,true);
    assert.equal(h.inputProvider.one(n=>n.type==='Label'&&n.props.children==='Business explanation').props.htmlFor,`transition-input-${reason}`);
    h.inputProvider.one(n=>n.type==='Textarea').props.onChange({target:{value:'Approved reason'}});
    h.inputProvider.one(n=>n.type==='Input').props.onChange({target:{value:'0'}});
    h.inputProvider.one(n=>n.type==='select').props.onChange({target:{value:'false'}});
    await h.inputProvider.submit();await pending;
    assert.equal(h.cached.length,1);assert.deepEqual(JSON.parse(JSON.stringify(h.cached[0].data)),{[reason]:'Approved reason',count:0,flag:false});
    assert.equal(h.direct.length,0);assert.equal(record.phase,'closed');
  }
});
test('input cancellation, account change and origin unmount never submit or request a password',runtime,async()=>{
  for(const close of ['cancel','account','unmount','provider-unmount','generation']) {
    const policy={...contract,entities:[{name:'Parcel',fields:[{name:'why',label:'Why',type:'text'}]}],stateMachines:[{entity:'Parcel',field:'phase',transitions:[{from:['closed'],to:'void',requireFields:['why']}]}]};
    const h=hookHarness('transition',policy);h.inputProvider=harness('tr',true);
    const result=h.render().transition({id:'p',version:1,phase:'closed'},'void').catch(e=>e);
    h.inputProvider.fill('business');
    if(close==='cancel')h.inputProvider.cancel();
    else if(close==='unmount')h.unmount();
    else if(close==='provider-unmount')h.inputProvider.unmount();
    else if(close==='account'){h.generation++;h.inputProvider.generation++;h.inputProvider.props.accountKey='next';h.inputProvider.render();}
    else {h.generation++;await h.inputProvider.submit();}
    assert.equal((await result).name,'AbortError');assert.equal(h.direct.length+h.cached.length,0);assert.equal(h.confirmations,0);
  }
});
test('required data precedes password confirmation and never enters transport until both are confirmed',runtime,async()=>{
  const policy={...contract,entities:[{name:'Parcel',fields:[{name:'why',label:'Why',type:'text'}]}],stateMachines:[{entity:'Parcel',field:'phase',transitions:[{from:['closed'],to:'void',requireFields:['why'],reauth:{kind:'password'}}]}]};
  const h=hookHarness('transition',policy);h.inputProvider=harness('tr',true);h.provider=harness();
  const result=h.render().transition({id:'p',version:1,phase:'closed'},'void');
  assert.equal(h.confirmations,0);h.inputProvider.fill('business reason');await h.inputProvider.submit();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.confirmations,1);assert.equal(h.direct.length+h.cached.length,0);
  h.provider.fill('password sentinel');await h.provider.submit();await result;
  assert.equal(h.direct.length,1);assert.equal(h.direct[0].data.why,'business reason');assert.equal(h.cached.length,0);
  assert.ok(!JSON.stringify(h.fingerprints).includes('password sentinel'));
});
test('ordinary required-input sends nothing if account or source expires between collection and transport',runtime,async()=>{
  for(const entity of ['Parcel','Invoice']) for(const close of ['account','unmount']) for(let offset=0;offset<8;offset++) {
    const policy={...contract,entities:[{name:entity,fields:[{name:'why',label:'Why',type:'text'}]}],stateMachines:[{entity,field:'phase',transitions:[{from:['closed'],to:'void',requireFields:['why']}]}]};
    const h=hookHarness('transition',policy,entity);h.inputProvider=harness('tr',true);
    const result=h.render().transition({id:'p',version:1,phase:'closed'},'void').catch(error=>error);
    h.inputProvider.fill('business');h.inputProvider.submit();
    let sentAtClose;
    let task=()=>{sentAtClose=h.cached.length;if(close==='account'){h.generation++;h.render();}else h.unmount();};
    for(let n=0;n<offset;n++){const next=task;task=()=>queueMicrotask(next);}
    queueMicrotask(task);await result;
    if(sentAtClose===0)assert.equal(h.cached.length,0,`${entity}/${close}/offset${offset} must not send stale data`);
  }
});
test('business refusals and cancellation never tell the user the password was wrong',runtime,async()=>{
  const h=harness('tr');
  const result=h.api().execute(async()=>{throw {message:'secret-sentinel',data:{code:'FORBIDDEN'}};}).catch(e=>e);
  h.fill('right');await h.submit();assert.ok(!(await result).message.includes('Parolanızı kontrol'));
  const k=hookHarness('transition');k.provider=harness();const cancelled=k.invoke('void').catch(e=>e);k.provider.cancel();
  const error=await cancelled;assert.equal(error.name,'AbortError');assert.ok(!error.message.includes('Parolanızı kontrol'));
});
