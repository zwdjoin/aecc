import {useEffect, useRef, useState} from 'react';
import {Activity, ListTodo, RefreshCw} from 'lucide-react';

type Task={id:string;projectId:string;status:string;aggregateVersion:number;versionNo:number;title:string;description:string;priority:string;goalLinks:{goalId:string;relation:string}[];requirementLinks:{requirementId:string;relation:string}[];updatedAt:string};
type Run={id:string;projectId:string;taskId:string;planId:string;status:string;aggregateVersion:number;createdAt:string;updatedAt:string};
type Page<T>={tasks?:T[];runs?:T[];total:number;nextOffset:number|null};
async function get<T>(path:string):Promise<T>{const response=await fetch(path);if(!response.ok){const body=await response.json().catch(()=>null);throw Error(body?.error?.message||`请求失败 (${response.status})`)}return response.json()}
const time=(value:string)=>new Date(value).toLocaleString('zh-CN');

export default function TaskRunBoard({projectId}:{projectId:string}){
 const [tasks,setTasks]=useState<Task[]>([]),[runs,setRuns]=useState<Run[]>([]),[taskTotal,setTaskTotal]=useState(0),[runTotal,setRunTotal]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const generation=useRef(0);
 async function refresh(){const request=++generation.current;setBusy(true);setError('');try{const [taskPage,runPage]=await Promise.all([get<Page<Task>>(`/api/v1/projects/${encodeURIComponent(projectId)}/tasks?limit=100`),get<Page<Run>>(`/api/v1/projects/${encodeURIComponent(projectId)}/runs?limit=100`)]);if(request!==generation.current)return;if((taskPage.tasks||[]).some(item=>item.projectId!==projectId)||(runPage.runs||[]).some(item=>item.projectId!==projectId))throw Error('Core 响应项目身份不匹配');setTasks(taskPage.tasks||[]);setRuns(runPage.runs||[]);setTaskTotal(taskPage.total);setRunTotal(runPage.total)}catch(reason){if(request===generation.current)setError((reason as Error).message)}finally{if(request===generation.current)setBusy(false)}}
 useEffect(()=>{void refresh();return()=>{generation.current++}},[projectId]);
 const taskById=new Map(tasks.map(task=>[task.id,task]));
 return <section className="task-list" aria-label="AECC Task 与 Run">
  <div className="actions" style={{justifyContent:'space-between'}}><p className="muted">读取 AECC Core 项目范围的 Task 与 Run 历史。Task 状态不代表 Goal 已验收。</p><button className="btn" onClick={()=>void refresh()}><RefreshCw size={15} className={busy?'spin':''}/>刷新</button></div>
  {error&&<div className="notice error" role="alert">Task / Run 读取失败：{error}</div>}
  {busy&&!tasks.length&&!runs.length&&!error&&<div className="empty" role="status">正在读取 Task 与 Run…</div>}
  {!busy&&!error&&!tasks.length&&!runs.length&&<div className="empty">此项目还没有 AECC Task 或 Run 记录。</div>}
  <div className="section-title"><h2><ListTodo size={18}/> Tasks <span>{tasks.length}</span></h2><span className="muted tiny">显示 {tasks.length} / {taskTotal} 项 · Run {runs.length} / {runTotal} 项</span></div>
  {tasks.length?<div className="task-list">{tasks.map(task=><article className="task" key={task.id}><span className="state-dot"/><div><span className="muted tiny">{task.id} · {task.status} · v{task.aggregateVersion}</span><strong>{task.title}</strong><div className="tags"><span>优先级：{task.priority}</span><span>Goal：{task.goalLinks.length}</span><span>Requirement：{task.requirementLinks.length}</span></div></div></article>)}</div>:!busy&&!error?<p className="muted">暂无 Task。</p>:null}
  <div className="section-title"><h2><Activity size={18}/> Runs <span>{runs.length}</span></h2><span className="muted tiny">执行状态与 Task 分开展示</span></div>
  {runs.length?<div className="activity-list">{runs.map(run=><article key={run.id}><Activity size={17}/><div><h3>{taskById.get(run.taskId)?.title||'Task 不在当前返回页'}</h3><p>{run.status} · Run {run.id} · version {run.aggregateVersion}</p><small className="muted">更新于 {time(run.updatedAt)}</small></div></article>)}</div>:!busy&&!error?<p className="muted">暂无 Run。</p>:null}
  <div className="notice warning">本视图只读。Run/Task 创建、取消及执行调度继续等待可信身份与授权集成。</div>
 </section>
}
