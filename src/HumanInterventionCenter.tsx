import {useEffect,useRef,useState} from 'react';
import {Activity,ChevronRight,RefreshCw,X} from 'lucide-react';
import './human-intervention.css';

type Intervention={id:string;projectId:string;taskId:string|null;status:'open'|'resolved'|'dismissed';aggregateVersion:number;currentVersionId:string;versionNo:number;category:string;priority:string;title:string;description:string;requestedDecision:string;evidence:{evidenceId:string;versionNo:number;relation:string}[];contentHash:string;createdAt:string;updatedAt:string;decisions:{aggregateVersion:number;outcome:'resolved'|'dismissed';rationale:string;actorId:string;decidedAt:string}[]};
type InterventionPage={interventions:Intervention[];total:number;nextOffset:number|null};
async function getPage(path:string):Promise<InterventionPage>{const response=await fetch(path);if(!response.ok){const body=await response.json().catch(()=>null);throw Error(body?.error?.message||`请求失败 (${response.status})`)}return response.json()}
const time=(value:string)=>new Date(value).toLocaleString('zh-CN');
const statusLabel:Record<Intervention['status'],string>={open:'待处理',resolved:'已解决',dismissed:'已忽略'};
const priorityLabel:Record<string,string>={low:'低',normal:'普通',high:'高',urgent:'紧急'};
const categoryLabel:Record<string,string>={decision:'决策',input:'补充信息',authorization:'授权',review:'评审',risk:'风险',other:'其他'};

export default function HumanInterventionCenter({projectId}:{projectId:string}){
 const [items,setItems]=useState<Intervention[]>([]),[total,setTotal]=useState(0),[nextOffset,setNextOffset]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[detail,setDetail]=useState<Intervention|null>(null);
 const generation=useRef(0);
 async function load(offset=0,append=false){const request=++generation.current;setBusy(true);setError('');try{const result=await getPage(`/api/v1/projects/${encodeURIComponent(projectId)}/interventions?offset=${offset}&limit=100`);if(request!==generation.current)return;if(result.interventions.some(item=>item.projectId!==projectId))throw Error('Core 响应项目身份不匹配');setItems(current=>append?[...current,...result.interventions]:result.interventions);setTotal(result.total);setNextOffset(result.nextOffset)}catch(reason){if(request===generation.current)setError((reason as Error).message)}finally{if(request===generation.current)setBusy(false)}}
 useEffect(()=>{void load();return()=>{generation.current++}},[projectId]);
 const openCount=items.filter(item=>item.status==='open').length;
 return <section className="intervention-center" aria-label="Human Intervention Center">
  <div className="actions intervention-toolbar"><p className="muted">项目范围内待处理请求、阻塞、证据和处理历史。此列表不代表已授权任何执行操作。</p><button className="btn" onClick={()=>void load()}><RefreshCw size={15} className={busy?'spin':''}/>刷新</button></div>
  {error&&<div className="notice error" role="alert">介入记录读取失败：{error}</div>}
  {busy&&!items.length&&!error&&<div className="empty" role="status">正在读取 Human Intervention…</div>}
  {!busy&&!error&&!items.length&&<div className="empty">此项目没有已记录的介入请求。</div>}
  <div className="section-title"><h2><Activity size={18}/> 介入队列 <span>{total}</span></h2><span className="muted tiny">当前页待处理 {openCount} 项 · 显示 {items.length} / {total} 项</span></div>
  {items.length?<div className="intervention-list">{items.map(item=><button className="intervention-card" key={item.id} onClick={()=>setDetail(item)}><div className="intervention-card-heading"><span className={`intervention-status ${item.status}`}>{statusLabel[item.status]}</span><span className={`intervention-priority ${item.priority}`}>{priorityLabel[item.priority]||item.priority}</span><span className="muted tiny">{categoryLabel[item.category]||item.category} · v{item.aggregateVersion}</span></div><strong>{item.title}</strong><p>{item.requestedDecision}</p><small className="muted">{item.taskId?`Task ${item.taskId} · `:''}更新于 {time(item.updatedAt)}</small><ChevronRight size={16}/></button>)}</div>:null}
  {busy&&items.length>0&&<p className="muted" role="status">正在读取下一页…</p>}
  {nextOffset!==null&&<button className="btn" onClick={()=>void load(nextOffset,true)} disabled={busy}>加载更多</button>}
  <div className="notice warning">只读视图。创建、解决或忽略请求仍须通过服务端可信身份和 `intervention:write` 授权；当前 UI 不发送写入命令。</div>
  {detail&&<div className="overlay" onClick={()=>setDetail(null)}><section className="detail intervention-detail" role="dialog" aria-modal="true" aria-label="介入请求详情" onClick={event=>event.stopPropagation()}><button className="close btn" onClick={()=>setDetail(null)}><X size={16}/>关闭</button><div className="eyebrow">INTERVENTION / {detail.id}</div><h2>{detail.title}</h2><div className="tags"><span>{statusLabel[detail.status]}</span><span>{categoryLabel[detail.category]||detail.category}</span><span>优先级：{priorityLabel[detail.priority]||detail.priority}</span><span>版本 {detail.aggregateVersion}</span></div><p className="intervention-description">{detail.description}</p><h3>请求的决定或输入</h3><p>{detail.requestedDecision}</p><dl className="intervention-facts"><div><dt>关联 Task</dt><dd>{detail.taskId||'未关联'}</dd></div><div><dt>内容版本</dt><dd>{detail.versionNo} · {detail.currentVersionId}</dd></div><div><dt>创建时间</dt><dd>{time(detail.createdAt)}</dd></div><div><dt>更新时间</dt><dd>{time(detail.updatedAt)}</dd></div></dl><h3>Evidence 固定版本</h3>{detail.evidence.length?<div className="activity-list">{detail.evidence.map((item,index)=><article key={`${item.evidenceId}:${item.versionNo}:${index}`}><Activity size={16}/><div><strong>{item.evidenceId} · v{item.versionNo}</strong><p>{item.relation}</p></div></article>)}</div>:<p className="muted">未关联 Evidence。</p>}<h3>处理历史</h3>{detail.decisions.length?<div className="activity-list">{detail.decisions.map(event=><article key={`${event.aggregateVersion}:${event.outcome}`}><Activity size={16}/><div><strong>{statusLabel[event.outcome]} · v{event.aggregateVersion}</strong><p>{event.rationale}</p><small className="muted">{event.actorId} · {time(event.decidedAt)}</small></div></article>)}</div>:<p className="muted">尚无处理记录。</p>}</section></div>}
 </section>
}
